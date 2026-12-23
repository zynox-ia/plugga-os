import { randomUUID } from "node:crypto";

import { Inject, Injectable, Logger } from "@nestjs/common";
import {
  alcancaTela,
  EVIDENCIA_DE_TAREFA_MAX_BYTES,
  SEMANAS_A_FRENTE_DAS_TAREFAS,
  checklistCabe,
  colunasDoKanbanDeTarefas,
  listarTarefasRespostaSchema,
  ocorrenciaDeTarefaSchema,
  opcoesDeTarefasRespostaSchema,
  periodosDeTarefas,
  semanaDe,
  semanaPermitida,
  tarefaSchema,
  tiposDeEvidenciaDeTarefa,
  type AutomacaoDeTarefa,
  type ConcluirOcorrencia,
  type CriarTarefa,
  type DepartamentoComTarefas,
  type ListarTarefasQuery,
  type ListarTarefasResposta,
  type OcorrenciaDeTarefa,
  type OpcoesDeTarefasResposta,
  type Tarefa,
  type TrocarResponsavelResposta,
} from "@plugga/shared";

import { AcessoNegado, ArquivoRecusado, EstadoInvalido, LimiteExcedido, RequisicaoInvalida, TipoNaoPermitido } from "../common/errors/dominio";
import { diaEmManaus } from "../compras/dias-uteis";
import type { AuthPrincipal } from "../core/auth/auth.types";
import { ArmazenamentoDeDocumentos } from "../lead-documentos/armazenamento-de-documentos";
import { detectarTipo } from "../lead-documentos/deteccao-de-tipo";
import { nomeSeguro } from "../lead-documentos/lead-documentos.rules";
import { PrismaTarefasRepository, type ArquivoGuardado } from "./prisma-tarefas.repository";
import { paraOcorrencia, paraTarefa } from "./tarefas.mapeamento";
import { acoesPermitidas, conferirConclusao, exigenciasDaConclusao, gerenteDoDepartamento, mexeNoDepartamento, problemaDoDesfazer, noDepartamento, noPeriodo, vinculoDoAtalho } from "./tarefas.rules";

export const RELOGIO_DAS_TAREFAS = Symbol("RELOGIO_DAS_TAREFAS");
export type Relogio = () => Date;

export type ArquivoRecebido = { buffer: Buffer; nomeOriginal: string };
export type ArquivoParaBaixar = { arquivo: ArquivoGuardado; stream: NodeJS.ReadableStream; encerrar: () => void };

/**
 * Tarefas dos departamentos (PLU-349, PLU-340): um só serviço para Financeiro,
 * Engenharia e Energia. Cada departamento respeita o próprio portão; quem é do
 * departamento vê, cria e conclui; encerrar é de quem criou ou do gerente.
 */
@Injectable()
export class TarefasService {
  private readonly logger = new Logger(TarefasService.name);

  constructor(
    @Inject(PrismaTarefasRepository) private readonly repositorio: PrismaTarefasRepository,
    @Inject(ArmazenamentoDeDocumentos) private readonly armazenamento: ArmazenamentoDeDocumentos,
    @Inject(RELOGIO_DAS_TAREFAS) private readonly agora: Relogio,
  ) {}

  async listar(departamento: DepartamentoComTarefas, query: ListarTarefasQuery, principal: AuthPrincipal): Promise<ListarTarefasResposta> {
    this.exigir(departamento, principal);
    const agora = this.agora();
    const hoje = diaEmManaus(agora);
    // A semana longe demais é recusada antes de gerar qualquer ocorrência.
    if (query.semana && !semanaPermitida(query.semana, hoje)) {
      throw new RequisicaoInvalida("Essa semana está longe demais.", [{ campo: "semana", problema: `Só dá para ver até ${SEMANAS_A_FRENTE_DAS_TAREFAS} semanas à frente.` }]);
    }
    const { linhas, pessoas } = await this.repositorio.lista(departamento, query, agora);
    // O chip do card: uma consulta agregada por tipo de atalho para a lista inteira, só para o que está aberto.
    const comAtalho = new Set(linhas.filter((l) => l.concluidaEm === null && l.tarefa.atalho).map((l) => l.tarefa.atalho!));
    const agregados = await this.repositorio.agregadosDosAtalhos(comAtalho);
    const alcance = { saidas: alcancaTela(principal.acesso, "financeiro.pagar"), entradas: alcancaTela(principal.acesso, "financeiro.receber"), conciliacao: alcancaTela(principal.acesso, "financeiro.conciliacao") };
    const todas = linhas.map((l) => paraOcorrencia(l, pessoas, principal.acesso, principal.id, agora, l.tarefa.atalho ? vinculoDoAtalho(l.tarefa.atalho, l.tarefa.empresa, agregados, alcance) : null));
    const no = (periodo: (typeof periodosDeTarefas)[number]) => todas.filter((o) => noPeriodo(periodo, o.dia, o.situacao, hoje));
    const daSemana = query.semana ? semanaDe(query.semana) : null;
    const itens = daSemana ? todas.filter((o) => o.dia >= daSemana.inicio && o.dia <= daSemana.fim) : no(query.periodo);
    const porColuna = Object.fromEntries(colunasDoKanbanDeTarefas.map((c) => [c, itens.filter((o) => o.coluna === c).length])) as Record<(typeof colunasDoKanbanDeTarefas)[number], number>;
    return listarTarefasRespostaSchema.parse({
      hoje,
      itens,
      progresso: { concluidas: porColuna.concluidas, total: itens.length },
      contagens: {
        periodos: Object.fromEntries(periodosDeTarefas.map((p) => [p, no(p).length])),
        colunas: porColuna,
      },
    });
  }

  /** Os números para o Dashboard, sem carregar as linhas: as atrasadas e o progresso das ocorrências de hoje, como em "Equipe hoje". */
  async contarDoDia(departamento: DepartamentoComTarefas, principal: AuthPrincipal): Promise<{ atrasadas: number; concluidasHoje: number; totalDeHoje: number }> {
    this.exigir(departamento, principal);
    return this.repositorio.contarDoDia(departamento, this.agora());
  }

  async opcoes(departamento: DepartamentoComTarefas, principal: AuthPrincipal): Promise<OpcoesDeTarefasResposta> {
    this.exigir(departamento, principal);
    return opcoesDeTarefasRespostaSchema.parse({ ...(await this.repositorio.opcoes(departamento)), podeCriar: mexeNoDepartamento(principal.acesso, departamento) });
  }

  async obter(departamento: DepartamentoComTarefas, id: string, principal: AuthPrincipal): Promise<Tarefa> {
    this.exigir(departamento, principal);
    const { linha, pessoas } = await this.repositorio.tarefa(departamento, id);
    return tarefaSchema.parse(paraTarefa(linha, pessoas, this.agora()));
  }

  async criar(departamento: DepartamentoComTarefas, input: CriarTarefa, principal: AuthPrincipal): Promise<Tarefa> {
    this.exigirOperacao(departamento, principal);
    return this.obter(departamento, await this.repositorio.criar(departamento, input, principal, this.agora()), principal);
  }

  async encerrar(departamento: DepartamentoComTarefas, id: string, motivo: string | undefined, principal: AuthPrincipal): Promise<Tarefa> {
    this.exigirOperacao(departamento, principal);
    // O Financeiro encerra sem motivo (decisão do André, 21/12/2026); a Engenharia e a Energia seguem pedindo.
    if (departamento !== "financeiro" && !motivo) throw new RequisicaoInvalida("Informe o motivo.", [{ campo: "motivo", problema: "informe o motivo" }]);
    const { linha } = await this.repositorio.tarefa(departamento, id);
    const acoes = acoesPermitidas({
      departamento,
      acesso: principal.acesso,
      principalId: principal.id,
      hoje: diaEmManaus(this.agora()),
      tarefa: { origem: linha.origem, criadoPorId: linha.criadoPorId, encerrada: linha.encerradaEm !== null, automacao: linha.automacao },
    });
    if (linha.encerradaEm) throw new EstadoInvalido("A tarefa já foi encerrada.");
    if (!acoes.includes("encerrar")) throw new AcessoNegado("Encerrar é de quem criou a tarefa ou do gerente do departamento.");
    await this.repositorio.encerrar(departamento, id, motivo, principal, this.agora());
    return this.obter(departamento, id, principal);
  }

  async concluir(departamento: DepartamentoComTarefas, id: string, dados: ConcluirOcorrencia, arquivo: ArquivoRecebido | undefined, principal: AuthPrincipal): Promise<OcorrenciaDeTarefa> {
    this.exigirOperacao(departamento, principal);
    const agora = this.agora();
    const { linha } = await this.repositorio.ocorrencia(departamento, id);
    // Confere antes de subir o arquivo; o repositório confere de novo com a ocorrência travada.
    const conferir = (atual: typeof linha) => {
      const acoes = acoesPermitidas({
        departamento,
        acesso: principal.acesso,
        principalId: principal.id,
        hoje: diaEmManaus(agora),
        tarefa: { origem: atual.tarefa.origem, criadoPorId: atual.tarefa.criadoPorId, encerrada: atual.tarefa.encerradaEm !== null, automacao: atual.tarefa.automacao },
        ocorrencia: { dia: diaEmManaus(atual.dia), concluida: atual.concluidaEm !== null, cancelada: atual.canceladaEm !== null },
      });
      if (atual.concluidaEm) throw new EstadoInvalido("A tarefa já foi concluída.");
      if (atual.tarefa.automacao) throw new EstadoInvalido("Esta tarefa se conclui sozinha quando o trabalho é feito na tela dela.");
      if (!acoes.includes("concluir")) throw new EstadoInvalido("Esta tarefa ainda não pode ser concluída.");
      conferirConclusao(exigenciasDaConclusao(departamento, { exigeEvidencia: atual.tarefa.exigeEvidencia, exigeResultado: atual.tarefa.exigeResultado, instrucoes: atual.tarefa.instrucoes.length }),
        { resultado: dados.resultado ?? null, temEvidencia: arquivo !== undefined, checklist: dados.checklist });
    };
    conferir(linha);
    // No Financeiro a conclusão é um clique: não grava resultado nem evidência e vale o checklist como está salvo.
    const umClique = departamento === "financeiro";
    const evidencia = arquivo && !umClique ? await this.guardar(departamento, linha.tarefaId, id, arquivo) : null;
    try {
      await this.repositorio.concluir(departamento, id, { resultado: umClique ? null : dados.resultado ?? null, checklist: umClique ? undefined : dados.checklist, manterChecklist: umClique, evidencia }, principal, agora, conferir);
    } catch (erro) {
      if (evidencia) await this.descartar(evidencia.chave);
      throw erro;
    }
    const atual = await this.repositorio.ocorrencia(departamento, id);
    return ocorrenciaDeTarefaSchema.parse(paraOcorrencia(atual.linha, atual.pessoas, principal.acesso, principal.id, agora));
  }

  /** Reabre a ocorrência concluída (o "Desfazer" do aviso de conclusão): só no Financeiro, quem concluiu ou o gerente, até 2 minutos. */
  async desfazerConclusao(departamento: DepartamentoComTarefas, id: string, principal: AuthPrincipal): Promise<OcorrenciaDeTarefa> {
    this.exigirOperacao(departamento, principal);
    const agora = this.agora();
    const conferir = (atual: Awaited<ReturnType<PrismaTarefasRepository["ocorrencia"]>>["linha"]) => {
      const problema = problemaDoDesfazer({
        departamento,
        gerente: gerenteDoDepartamento(principal.acesso, departamento),
        principalId: principal.id,
        agora,
        ocorrencia: { concluidaEm: atual.concluidaEm, concluidaPorId: atual.concluidaPorId, canceladaEm: atual.canceladaEm, automatica: atual.automatica },
      });
      if (problema?.tipo === "acesso") throw new AcessoNegado(problema.mensagem);
      if (problema) throw new EstadoInvalido(problema.mensagem);
    };
    const { linha } = await this.repositorio.ocorrencia(departamento, id);
    conferir(linha);
    await this.repositorio.desfazerConclusao(departamento, id, principal, conferir);
    const atual = await this.repositorio.ocorrencia(departamento, id);
    return ocorrenciaDeTarefaSchema.parse(paraOcorrencia(atual.linha, atual.pessoas, principal.acesso, principal.id, agora));
  }

  /** Troca o responsável da tarefa de cada ocorrência (decisão do André, 21/12/2026): de quem pode criar tarefas, e a pessoa é do departamento. */
  async trocarResponsavel(departamento: DepartamentoComTarefas, ocorrenciaIds: string[], responsavelId: string, principal: AuthPrincipal): Promise<TrocarResponsavelResposta> {
    this.exigirOperacao(departamento, principal);
    return { tarefasAlteradas: await this.repositorio.trocarResponsavel(departamento, ocorrenciaIds, responsavelId, principal) };
  }

  /** Salva os itens marcados sem concluir: a ocorrência vira "Em andamento" com algum item marcado, e volta a "A fazer" sem nenhum. */
  async salvarChecklist(departamento: DepartamentoComTarefas, id: string, feitos: number[], principal: AuthPrincipal): Promise<OcorrenciaDeTarefa> {
    this.exigirOperacao(departamento, principal);
    const agora = this.agora();
    const conferir = (atual: Awaited<ReturnType<PrismaTarefasRepository["ocorrencia"]>>["linha"]) => {
      const acoes = acoesPermitidas({
        departamento,
        acesso: principal.acesso,
        principalId: principal.id,
        hoje: diaEmManaus(agora),
        tarefa: { origem: atual.tarefa.origem, criadoPorId: atual.tarefa.criadoPorId, encerrada: atual.tarefa.encerradaEm !== null, automacao: atual.tarefa.automacao },
        ocorrencia: { dia: diaEmManaus(atual.dia), concluida: atual.concluidaEm !== null, cancelada: atual.canceladaEm !== null },
      });
      if (atual.concluidaEm) throw new EstadoInvalido("A tarefa já foi concluída.");
      if (!acoes.includes("concluir")) throw new EstadoInvalido("Esta tarefa ainda não aceita marcas no checklist.");
      if (!checklistCabe(feitos, atual.tarefa.instrucoes.length)) throw new RequisicaoInvalida("O checklist não confere com as instruções da tarefa.", [{ campo: "feitos", problema: "Marque só os itens da tarefa." }]);
    };
    const { linha } = await this.repositorio.ocorrencia(departamento, id);
    conferir(linha);
    await this.repositorio.salvarChecklist(departamento, id, feitos, principal, conferir);
    const atual = await this.repositorio.ocorrencia(departamento, id);
    return ocorrenciaDeTarefaSchema.parse(paraOcorrencia(atual.linha, atual.pessoas, principal.acesso, principal.id, agora));
  }

  /** Para os outros módulos: conclui as ocorrências do dia da tarefa automática. */
  concluirAutomatica(departamento: DepartamentoComTarefas, automacao: AutomacaoDeTarefa, dia: string, principal: AuthPrincipal): Promise<number> {
    return this.repositorio.concluirAutomatica(departamento, automacao, dia, principal, this.agora());
  }

  async baixarEvidencia(departamento: DepartamentoComTarefas, ocorrenciaId: string, evidenciaId: string, principal: AuthPrincipal): Promise<ArquivoParaBaixar> {
    this.exigir(departamento, principal);
    const arquivo = await this.repositorio.evidencia(departamento, ocorrenciaId, evidenciaId);
    const { objeto, cliente } = await this.armazenamento.ler(arquivo.chave);
    return { arquivo, stream: objeto.corpo, encerrar: () => cliente.destroy() };
  }

  // ------------------------------------------------------------ apoio

  /** Acesso ao departamento. */
  private exigir(departamento: DepartamentoComTarefas, principal: AuthPrincipal): void {
    if (!noDepartamento(principal.acesso, departamento)) throw new AcessoNegado("Você não tem acesso às tarefas deste departamento.");
  }

  private exigirOperacao(departamento: DepartamentoComTarefas, principal: AuthPrincipal): void {
    this.exigir(departamento, principal);
    if (!mexeNoDepartamento(principal.acesso, departamento)) throw new AcessoNegado("Seu acesso a este departamento é só de leitura.");
  }

  /** Print, foto ou PDF, conferido pelo conteúdo. */
  private async guardar(departamento: DepartamentoComTarefas, tarefaId: string, ocorrenciaId: string, arquivo: ArquivoRecebido): Promise<ArquivoGuardado> {
    if (arquivo.buffer.length === 0) throw new TipoNaoPermitido("O arquivo está vazio.");
    if (arquivo.buffer.length > EVIDENCIA_DE_TAREFA_MAX_BYTES) throw new LimiteExcedido("O arquivo é maior que o limite de 25 MiB.", "ARQUIVO_GRANDE_DEMAIS");
    const deteccao = detectarTipo(arquivo.buffer);
    if (deteccao.status === "arquivo_recusado") throw new ArquivoRecusado("O arquivo está corrompido ou truncado.");
    if (deteccao.status !== "aceito" || !(tiposDeEvidenciaDeTarefa as readonly string[]).includes(deteccao.tipo)) throw new TipoNaoPermitido("Envie um PDF, JPEG ou PNG.");
    const nome = arquivo.nomeOriginal.trim().slice(0, 200) || "evidencia";
    const chave = `tarefas/${departamento}/${tarefaId}/${ocorrenciaId}/${randomUUID()}-${nomeSeguro(nome)}`;
    await this.armazenamento.enviar(chave, arquivo.buffer, deteccao.tipo);
    return { chave, nome, tamanho: arquivo.buffer.length, tipo: deteccao.tipo };
  }

  private async descartar(chave: string): Promise<void> {
    try {
      await this.armazenamento.excluir(chave);
    } catch {
      this.logger.warn("evidência da tarefa não pôde ser removida do armazenamento");
    }
  }
}
