import { randomUUID } from "node:crypto";

import { Inject, Injectable, Logger } from "@nestjs/common";
import {
  cobrancasDoClienteSchema,
  lancamentoSchema,
  listarLancamentosRespostaSchema,
  opcoesDoFinanceiroSchema,
  quadroFinanceiroSchema,
  resultadoDoLoteSchema,
  caixaDiaADiaSchema,
  resumoDosLancamentosRespostaSchema,
  type AcaoDoLancamento,
  type AcaoEmLote,
  type CobrancasDoCliente,
  type CriarContaAPagar,
  type EditarLancamento,
  type Lancamento,
  type RespostaDaAcao,
  type ResultadoDoLote,
  type ListarLancamentosQuery,
  type ListarLancamentosResposta,
  type OpcoesDoFinanceiro,
  type QuadroFinanceiro,
  type QuadroFinanceiroQuery,
  type CaixaDiaADia,
  type CaixaDiaADiaQuery,
  type ResumoDosLancamentosQuery,
  type ResumoDosLancamentosResposta,
} from "@plugga/shared";

import {
  ANEXO_DO_LANCAMENTO_MAX_BYTES,
  LIMITE_DE_COMPROVANTES_NO_ZIP,
  clientesDoFinanceiroRespostaSchema,
  sugestaoDeCobrancaRespostaSchema,
  type BaixarComprovantesDosIdsQuery,
  type BaixarComprovantesQuery,
  type ClientesDoFinanceiroResposta,
  type CriarCobranca,
  type SugestaoDeCobrancaQuery,
  type SugestaoDeCobrancaResposta,
  type TipoDeAnexo,
  type EnviarAnexo,
  podeNoRecurso,
} from "@plugga/shared";
import type { Writable } from "node:stream";

import { AcessoNegado, ArquivoRecusado, EstadoInvalido, LimiteExcedido, RequisicaoInvalida, TipoNaoPermitido } from "../common/errors/dominio";
import { ArmazenamentoDeDocumentos } from "../lead-documentos/armazenamento-de-documentos";
import { detectarTipo } from "../lead-documentos/deteccao-de-tipo";
import { nomeSeguro } from "../lead-documentos/lead-documentos.rules";
import type { AuthPrincipal } from "../core/auth/auth.types";
import { papelNoFinanceiro, planejarCriacao, resumirCobrancasDoCliente, tiposVisiveis, type PapelNoFinanceiro } from "./financeiro.rules";
import { LIMITE_DO_ZIP_BYTES, escreverZip } from "./zip-armazenado";
import { NotasFiscaisService } from "./notas-fiscais.service";
import { RELOGIO_DO_FINANCEIRO, type Relogio } from "./relogio-do-financeiro";
import { PrismaFinanceiroRepository, type ArquivoDoLancamento, type NascimentoDoLancamento } from "./prisma-financeiro.repository";

export type ArquivoRecebido = { buffer: Buffer; nomeOriginal: string };
export type ArquivoParaBaixar = { arquivo: ArquivoDoLancamento; stream: NodeJS.ReadableStream; encerrar: () => void };
const TIPOS_ACEITOS = ["application/pdf", "image/jpeg", "image/png"];

export { RELOGIO_DO_FINANCEIRO, type Relogio };

/** Lançamentos do Financeiro (PLU-336). O acesso por tipo sai do papel; o RLS confere de novo no banco. */
@Injectable()
export class FinanceiroService {
  private readonly logger = new Logger(FinanceiroService.name);

  constructor(
    @Inject(PrismaFinanceiroRepository) private readonly repositorio: PrismaFinanceiroRepository,
    @Inject(RELOGIO_DO_FINANCEIRO) private readonly agora: Relogio,
    @Inject(ArmazenamentoDeDocumentos) private readonly armazenamento: ArmazenamentoDeDocumentos,
    @Inject(NotasFiscaisService) private readonly notas: NotasFiscaisService,
  ) {}

  async listar(query: ListarLancamentosQuery, principal: AuthPrincipal): Promise<ListarLancamentosResposta> {
    const papel = this.papel(principal);
    return listarLancamentosRespostaSchema.parse(await this.repositorio.listar(query, papel, this.agora()));
  }

  async quadro(query: QuadroFinanceiroQuery, principal: AuthPrincipal): Promise<QuadroFinanceiro> {
    const papel = this.papel(principal);
    return quadroFinanceiroSchema.parse(await this.repositorio.quadro(query, papel, this.agora()));
  }

  async resumo(query: ResumoDosLancamentosQuery, principal: AuthPrincipal): Promise<ResumoDosLancamentosResposta> {
    const papel = this.papel(principal);
    return resumoDosLancamentosRespostaSchema.parse({
      resumo: await this.repositorio.resumo(papel, query.empresa, this.agora()),
      alcance: { saidas: papel.saidas, entradas: papel.entradas },
    });
  }

  /** O gráfico "Caixa dia a dia" da Visão geral: só o que a pessoa alcança (o papel recorta na consulta e na montagem). */
  async caixaDiaADia(query: CaixaDiaADiaQuery, principal: AuthPrincipal): Promise<CaixaDiaADia> {
    return caixaDiaADiaSchema.parse(await this.repositorio.caixaDiaADia(this.papel(principal), query.empresa, this.agora()));
  }

  async obter(id: string, principal: AuthPrincipal): Promise<Lancamento> {
    const papel = this.papel(principal);
    return lancamentoSchema.parse(await this.repositorio.obter(id, papel, this.agora()));
  }

  async opcoes(principal: AuthPrincipal): Promise<OpcoesDoFinanceiro> {
    return opcoesDoFinanceiroSchema.parse(await this.repositorio.opcoes(this.papel(principal)));
  }

  async criarContaAPagar(input: CriarContaAPagar, principal: AuthPrincipal, arquivo?: ArquivoRecebido): Promise<Lancamento> {
    if (!podeNoRecurso(principal.acesso, "financeiro.pagar", "criar")) throw new AcessoNegado("Conta a pagar é de quem tem a tela Contas a pagar.");
    const id = randomUUID();
    const nascimento = await this.prepararNascimento("saida", input, principal, arquivo, id);
    try {
      await this.repositorio.criarContaAPagar(input, principal, nascimento.opcoes);
    } catch (erro) {
      await this.descartar(nascimento.comprovante);
      throw erro;
    }
    return this.obter(id, principal);
  }

  /**
   * O que o lançamento novo leva além dos campos: o comprovante (conferido e guardado antes da transação, e descartado se ela falhar)
   * e se ele já nasce liquidado. A regra do "Pago" é `planejarCriacao`: recusa antes de guardar qualquer arquivo.
   */
  private async prepararNascimento(
    tipo: "saida" | "entrada",
    input: { status?: "pendente" | "pago" | undefined; contaCorrenteId?: string | null | undefined },
    principal: AuthPrincipal,
    arquivo: ArquivoRecebido | undefined,
    id: string,
  ): Promise<{ comprovante: ArquivoDoLancamento | null; opcoes: NascimentoDoLancamento }> {
    const plano = planejarCriacao(tipo, this.papel(principal), { status: input.status, temComprovante: Boolean(arquivo), contaCorrenteId: input.contaCorrenteId });
    if ("codigo" in plano) {
      const detalhes = plano.campo ? [{ campo: plano.campo, problema: plano.mensagem }] : undefined;
      if (plano.codigo === "ACESSO_NEGADO") throw new AcessoNegado(plano.mensagem);
      throw new RequisicaoInvalida(plano.mensagem, detalhes);
    }
    let comprovante: ArquivoDoLancamento | null = null;
    if (arquivo) {
      const { nome, tipo: mime } = this.conferirArquivoDoAnexo(arquivo);
      comprovante = { chave: `financeiro/lancamentos/${id}/comprovante/${randomUUID()}-${nomeSeguro(nome)}`, nome, tamanho: arquivo.buffer.length, tipo: mime };
      await this.armazenamento.enviar(comprovante.chave, arquivo.buffer, comprovante.tipo);
    }
    return { comprovante, opcoes: { id, comprovante, jaLiquidado: plano.jaLiquidado, agora: this.agora() } };
  }

  private async descartar(arquivo: ArquivoDoLancamento | null): Promise<void> {
    if (!arquivo) return;
    try {
      await this.armazenamento.excluir(arquivo.chave);
    } catch {
      this.logger.warn("anexo do lançamento não pôde ser removido do armazenamento");
    }
  }

  /** PDF, JPEG ou PNG de até 25 MiB, conferido pelo conteúdo e nunca pela extensão. */
  private conferirArquivoDoAnexo(arquivo: ArquivoRecebido): { nome: string; tipo: ArquivoDoLancamento["tipo"] } {
    if (arquivo.buffer.length === 0) throw new TipoNaoPermitido("O arquivo está vazio.");
    if (arquivo.buffer.length > ANEXO_DO_LANCAMENTO_MAX_BYTES) throw new LimiteExcedido("O arquivo é maior que o limite de 25 MiB.", "ARQUIVO_GRANDE_DEMAIS");
    const deteccao = detectarTipo(arquivo.buffer);
    if (deteccao.status === "arquivo_recusado") throw new ArquivoRecusado("O arquivo está corrompido ou truncado.");
    if (deteccao.status !== "aceito" || !TIPOS_ACEITOS.includes(deteccao.tipo)) throw new TipoNaoPermitido("Envie um PDF, JPEG ou PNG.");
    return { nome: arquivo.nomeOriginal.trim().slice(0, 200) || "arquivo", tipo: deteccao.tipo };
  }

  async editar(id: string, input: EditarLancamento, principal: AuthPrincipal): Promise<Lancamento> {
    await this.repositorio.editar(id, input, principal, this.papel(principal));
    return this.obter(id, principal);
  }

  /**
   * Uma ação da etapa. "Registrar NF" pode levar o arquivo da nota (PDF ou XML) na mesma requisição: ele é o arquivo DA NOTA, conferido
   * e gravado no armazenamento antes da transação e, se a ação falhar (número repetido, etapa errada), o objeto novo, que nenhuma
   * nota referencia, sai de lá. Nenhuma outra ação leva arquivo.
   */
  async executarAcao(id: string, acao: AcaoDoLancamento, principal: AuthPrincipal, arquivo?: ArquivoRecebido): Promise<RespostaDaAcao> {
    const papel = this.papel(principal);
    if (!arquivo) {
      const { notaFiscalCriada } = await this.repositorio.executarAcao(id, acao, principal, papel, this.agora());
      return this.respostaDaAcao(id, principal, notaFiscalCriada);
    }
    if (acao.acao !== "registrar_nf") throw new RequisicaoInvalida("Só o registro da NF leva arquivo.", [{ campo: "arquivo", problema: "Esta ação não leva arquivo." }]);
    const lancamento = await this.repositorio.obter(id, papel, this.agora());
    const notaId = randomUUID();
    const preparado = await this.notas.guardarArquivoDaNovaNota(
      { tipo: "entrada", empresa: lancamento.empresa, notaId, numero: acao.numero, serie: acao.serie ?? null, chaveDeAcesso: acao.chaveDeAcesso ?? null },
      arquivo,
    );
    let criada: { id: string } | null;
    try {
      ({ notaFiscalCriada: criada } = await this.repositorio.executarAcao(id, acao, principal, papel, this.agora(), { id: notaId, arquivo: preparado.arquivo, avisos: preparado.avisos }));
    } catch (erro) {
      await this.notas.compensarArquivo(preparado.arquivo, notaId, erro);
      throw erro;
    }
    return this.respostaDaAcao(id, principal, criada);
  }

  /**
   * A ficha de agora e, só quando a ação criou uma nota (`registrar_nf`), o id dela como o INSERT da transação o devolveu. A ficha lida depois
   * do commit mostra a nota viva ATUAL, que pode já ser outra: o id da nota criada nunca é deduzido dela.
   */
  private async respostaDaAcao(id: string, principal: AuthPrincipal, criada: { id: string } | null): Promise<RespostaDaAcao> {
    const ficha = await this.obter(id, principal);
    return criada ? { ...ficha, notaFiscalCriada: { id: criada.id } } : ficha;
  }


  /** A mesma ação em vários lançamentos da lista: cada um à parte, e o que falha não desfaz o que passou (ver o repositório). */
  async executarEmLote(lote: AcaoEmLote, principal: AuthPrincipal): Promise<ResultadoDoLote> {
    return resultadoDoLoteSchema.parse(await this.repositorio.executarLote(lote, principal, this.papel(principal), this.agora()));
  }

  /**
   * Anexo do lançamento (PLU-337): PDF, JPEG ou PNG conferido pelo conteúdo, nunca
   * pela extensão; guardado em `financeiro/lancamentos/<id>/`. Se a gravação falhar,
   * o arquivo recém-enviado sai do armazenamento; um anexo registrado nunca sai.
   */
  async enviarAnexo(id: string, tipo: TipoDeAnexo, arquivo: ArquivoRecebido | undefined, principal: AuthPrincipal, baixa?: Omit<EnviarAnexo, "tipo">): Promise<Lancamento> {
    const papel = this.papel(principal);
    // A NF é o arquivo da nota (PLU-361): vai com o registro da NF ou pela tela de Notas fiscais. O anexo antigo segue lido, mas não recebe NF nova.
    if (tipo === "nf") throw new RequisicaoInvalida("A NF é o arquivo da nota fiscal: envie-a junto com o registro da NF, ou pela tela de Notas fiscais.", [{ campo: "tipo", problema: "A NF não é mais anexada ao lançamento." }]);
    if (!arquivo) throw new RequisicaoInvalida("Envie o arquivo.", [{ campo: "arquivo", problema: "Anexe um PDF ou uma imagem." }]);
    const { nome, tipo: mime } = this.conferirArquivoDoAnexo(arquivo);
    // Antes de subir o arquivo: o lançamento existe para a pessoa e não está cancelado.
    const antes = await this.repositorio.obter(id, papel, this.agora());
    if (antes.cancelado) throw new EstadoInvalido("O lançamento está cancelado.");
    const guardado: ArquivoDoLancamento = { chave: `financeiro/lancamentos/${id}/${tipo}/${randomUUID()}-${nomeSeguro(nome)}`, nome, tamanho: arquivo.buffer.length, tipo: mime };
    await this.armazenamento.enviar(guardado.chave, arquivo.buffer, guardado.tipo);
    try {
      await this.repositorio.registrarAnexo(id, tipo, guardado, principal, papel, this.agora(), baixa);
    } catch (erro) {
      try {
        await this.armazenamento.excluir(guardado.chave);
      } catch {
        this.logger.warn("anexo do lançamento não pôde ser removido do armazenamento");
      }
      throw erro;
    }
    return this.obter(id, principal);
  }

  async baixarAnexo(id: string, anexoId: string, principal: AuthPrincipal): Promise<ArquivoParaBaixar> {
    const arquivo = await this.repositorio.arquivoDoAnexo(id, anexoId, this.papel(principal));
    const { objeto, cliente } = await this.armazenamento.ler(arquivo.chave);
    return { arquivo, stream: objeto.corpo, encerrar: () => cliente.destroy() };
  }

  /** Cobrança manual (A7): só quem tem Contas a receber. */
  async criarCobranca(input: CriarCobranca, principal: AuthPrincipal, arquivo?: ArquivoRecebido): Promise<Lancamento> {
    if (!podeNoRecurso(principal.acesso, "financeiro.receber", "criar")) throw new AcessoNegado("Cobrança é de quem tem a tela Contas a receber.");
    const id = randomUUID();
    const nascimento = await this.prepararNascimento("entrada", input, principal, arquivo, id);
    try {
      await this.repositorio.criarCobranca(input, principal, nascimento.opcoes);
    } catch (erro) {
      await this.descartar(nascimento.comprovante);
      throw erro;
    }
    return this.obter(id, principal);
  }

  async buscarClientes(busca: string, principal: AuthPrincipal): Promise<ClientesDoFinanceiroResposta> {
    if (!this.papel(principal).entradas) throw new AcessoNegado("A busca de clientes é de quem tem a tela Contas a receber.");
    return clientesDoFinanceiroRespostaSchema.parse({ itens: await this.repositorio.buscarClientesComUcs(busca) });
  }

  /** Valor em aberto e vencidas de um cliente, para a ficha do CRM: é leitura de entradas, de quem tem Contas a receber. */
  async cobrancasDoCliente(clientId: string, principal: AuthPrincipal): Promise<CobrancasDoCliente> {
    if (!this.papel(principal).entradas) throw new AcessoNegado("As cobranças do cliente são de quem tem a tela Contas a receber.");
    return cobrancasDoClienteSchema.parse(resumirCobrancasDoCliente(await this.repositorio.cobrancasDoCliente(clientId), this.agora()));
  }

  async sugestaoDeCobranca(query: SugestaoDeCobrancaQuery, principal: AuthPrincipal): Promise<SugestaoDeCobrancaResposta> {
    if (!this.papel(principal).entradas) throw new AcessoNegado("A sugestão é de quem tem a tela Contas a receber.");
    return sugestaoDeCobrancaRespostaSchema.parse(await this.repositorio.sugestaoDeCobranca(query.empresa, query.clientId, query.competencia));
  }

  /**
   * "Baixar comprovantes": confere o período antes de abrir a resposta (acima do teto,
   * 400 pedindo período menor) e devolve quem escreve o .zip no destino.
   */
  async prepararZipDeComprovantes(query: BaixarComprovantesQuery, principal: AuthPrincipal): Promise<{ arquivos: number; escrever: (destino: Writable) => Promise<void> }> {
    const tipos = tiposVisiveis(this.papel(principal), query.tipo);
    if (tipos.length === 0) throw new AcessoNegado("Você não alcança os lançamentos pedidos.");
    const { total, itens } = await this.repositorio.comprovantesDoPeriodo({ empresa: query.empresa, de: query.de, ate: query.ate, tipos }, LIMITE_DE_COMPROVANTES_NO_ZIP);
    if (total > LIMITE_DE_COMPROVANTES_NO_ZIP) {
      throw new RequisicaoInvalida(`São ${total} comprovantes no período; o limite é ${LIMITE_DE_COMPROVANTES_NO_ZIP}. Escolha um período menor.`, [{ campo: "ate", problema: "Período grande demais." }]);
    }
    if (itens.reduce((n, i) => n + i.tamanho, 0) > LIMITE_DO_ZIP_BYTES - 1_000_000) {
      throw new RequisicaoInvalida("Os comprovantes do período passam de 4 GiB. Escolha um período menor.", [{ campo: "ate", problema: "Período grande demais." }]);
    }
    return this.zipDe(itens);
  }

  /**
   * "Baixar comprovantes" do lote: os comprovantes atuais dos lançamentos escolhidos na lista. Valem as mesmas regras de alcance e de limite
   * do .zip do período. Lançamento sem comprovante, inexistente ou de tipo que a pessoa não alcança fica de fora; se nenhum sobrar, 400.
   */
  async prepararZipDosComprovantesDosIds(query: BaixarComprovantesDosIdsQuery, principal: AuthPrincipal): Promise<{ arquivos: number; escrever: (destino: Writable) => Promise<void> }> {
    const tipos = tiposVisiveis(this.papel(principal), "todos");
    if (tipos.length === 0) throw new AcessoNegado("Você não alcança os lançamentos pedidos.");
    const { total, itens } = await this.repositorio.comprovantesDosIds([...new Set(query.ids)], tipos, LIMITE_DE_COMPROVANTES_NO_ZIP);
    if (total > LIMITE_DE_COMPROVANTES_NO_ZIP) throw new RequisicaoInvalida(`São ${total} comprovantes; o limite é ${LIMITE_DE_COMPROVANTES_NO_ZIP}. Escolha menos lançamentos.`, [{ campo: "ids", problema: "Lançamentos demais." }]);
    if (itens.length === 0) throw new RequisicaoInvalida("Nenhum dos lançamentos escolhidos tem comprovante.", [{ campo: "ids", problema: "Sem comprovante." }]);
    if (itens.reduce((n, i) => n + i.tamanho, 0) > LIMITE_DO_ZIP_BYTES - 1_000_000) {
      throw new RequisicaoInvalida("Os comprovantes escolhidos passam de 4 GiB. Escolha menos lançamentos.", [{ campo: "ids", problema: "Lançamentos demais." }]);
    }
    return this.zipDe(itens);
  }

  /** Quem escreve o .zip no destino: cada comprovante é lido do armazenamento só na hora de entrar no arquivo. */
  private zipDe(itens: { chave: string; nomePadronizado: string; data: Date }[]): { arquivos: number; escrever: (destino: Writable) => Promise<void> } {
    return {
      arquivos: itens.length,
      escrever: async (destino) => {
        await escreverZip(destino, itens.map((i) => ({
          nome: i.nomePadronizado,
          data: i.data,
          abrir: async () => {
            const { objeto, cliente } = await this.armazenamento.ler(i.chave);
            const corpo = objeto.corpo as NodeJS.ReadableStream & import("node:stream").Readable;
            corpo.once("close", () => cliente.destroy());
            return corpo;
          },
        })));
      },
    };
  }

  private papel(principal: AuthPrincipal): PapelNoFinanceiro {
    return papelNoFinanceiro(principal.acesso);
  }
}
