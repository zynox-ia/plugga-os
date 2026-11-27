import { randomUUID } from "node:crypto";

import { Inject, Injectable, Logger } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import {
  listaDasNotasSchema,
  notaFiscalDetalhadaSchema,
  opcoesDasNotasSchema,
  type CancelarNota,
  type CompanyKey,
  type CriarNota,
  type EditarNota,
  type ExcluirNota,
  type ListaDasNotas,
  type ListarNotasQuery,
  type NotaFiscalDetalhada,
  type OpcoesDasNotas,
  type OpcoesDasNotasQuery,
} from "@plugga/shared";

import { AcessoNegado, ArquivoRecusado, Conflito, ErroDeDominio, EstadoInvalido, LimiteExcedido, RequisicaoInvalida, TipoNaoPermitido } from "../common/errors/dominio";
import type { AuthPrincipal } from "../core/auth/auth.types";
import { ArmazenamentoDeDocumentos } from "../lead-documentos/armazenamento-de-documentos";
import { nomeSeguro } from "../lead-documentos/lead-documentos.rules";
import { RELOGIO_DO_FINANCEIRO, type Relogio } from "./relogio-do-financeiro";
import { avisosDoXml, conferirArquivoDaNota, cruzarComANota, papelNasNotas, registraLado, type PapelNasNotas } from "./notas-fiscais.rules";
import { PrismaNotasFiscaisRepository, type ArquivoGuardadoDaNota, type TrocaDeArquivo } from "./prisma-notas-fiscais.repository";

export type ArquivoRecebido = { buffer: Buffer; nomeOriginal: string };
export type ArquivoDaNotaParaBaixar = { arquivo: ArquivoGuardadoDaNota; stream: NodeJS.ReadableStream; encerrar: () => void };

/** Notas fiscais do Financeiro (PLU-361): o acesso por lado sai do papel; o RLS confere de novo no banco. */
@Injectable()
export class NotasFiscaisService {
  private readonly logger = new Logger(NotasFiscaisService.name);

  constructor(
    @Inject(PrismaNotasFiscaisRepository) private readonly repositorio: PrismaNotasFiscaisRepository,
    @Inject(ArmazenamentoDeDocumentos) private readonly armazenamento: ArmazenamentoDeDocumentos,
    @Inject(RELOGIO_DO_FINANCEIRO) private readonly agora: Relogio,
  ) {}

  private papel(principal: AuthPrincipal): PapelNasNotas {
    return papelNasNotas(principal.acesso);
  }

  async listar(query: ListarNotasQuery, principal: AuthPrincipal): Promise<ListaDasNotas> {
    return listaDasNotasSchema.parse(await this.repositorio.listar(query, this.papel(principal)));
  }

  async obter(id: string, principal: AuthPrincipal): Promise<NotaFiscalDetalhada> {
    return notaFiscalDetalhadaSchema.parse(await this.repositorio.obter(id, this.papel(principal)));
  }

  async opcoes(query: OpcoesDasNotasQuery, principal: AuthPrincipal): Promise<OpcoesDasNotas> {
    return opcoesDasNotasSchema.parse(await this.repositorio.opcoes(query, this.papel(principal)));
  }

  /**
   * Registra a nota, com o arquivo (PDF ou XML) se veio. O arquivo é conferido pelo conteúdo e, sendo XML de NF-e, cruzado
   * com o número, a série e a chave informados, antes de ir ao armazenamento; se a gravação falhar, o arquivo recém-enviado
   * sai de lá.
   */
  async registrar(dados: CriarNota, arquivo: ArquivoRecebido | undefined, principal: AuthPrincipal): Promise<NotaFiscalDetalhada> {
    const papel = this.papel(principal);
    if (!registraLado(papel, dados.tipo)) throw new AcessoNegado(dados.tipo === "entrada" ? "Registrar nota de entrada é de quem tem a tela Fiscal ou Contas a receber." : "Registrar nota de saída é de quem tem a tela Fiscal.");
    const id = randomUUID();
    const preparado = arquivo ? await this.guardarArquivoDaNovaNota({ tipo: dados.tipo, empresa: dados.empresa, notaId: id, numero: dados.numero, serie: dados.serie ?? null, chaveDeAcesso: dados.chaveDeAcesso ?? null }, arquivo) : null;
    const guardado = preparado?.arquivo ?? null;
    const avisos = preparado?.avisos ?? [];
    try {
      await this.repositorio.criar(id, dados, guardado, avisos, principal, papel, this.agora());
    } catch (erro) {
      await this.compensarArquivo(guardado, id, erro);
      throw traduzir(erro);
    }
    return this.obter(id, principal);
  }

  /** A correção, com motivo e, se vier, o arquivo novo (PDF ou XML) junto: o XML tem de bater com a nota como ela ficará. */
  async corrigir(id: string, dados: EditarNota, arquivo: ArquivoRecebido | undefined, principal: AuthPrincipal): Promise<NotaFiscalDetalhada> {
    const papel = this.papel(principal);
    if (!papel.gerencia) throw new AcessoNegado("Só a gerência do Financeiro corrige uma nota fiscal.");
    const troca = arquivo ? await this.prepararTroca(id, arquivo, principal) : null;
    try {
      await this.repositorio.corrigir(id, dados, principal, papel, this.agora(), troca?.troca);
    } catch (erro) {
      await this.compensarArquivo(troca?.troca.arquivo ?? null, id, erro);
      throw traduzir(erro);
    }
    return this.obter(id, principal);
  }

  async cancelar(id: string, dados: CancelarNota, principal: AuthPrincipal): Promise<NotaFiscalDetalhada> {
    try {
      await this.repositorio.cancelar(id, dados.motivo, principal, this.papel(principal), this.agora());
    } catch (erro) {
      throw traduzir(erro);
    }
    return this.obter(id, principal);
  }

  /** Depois de excluída, a nota some da lista e da ficha: a resposta é só o aviso de que deu certo. */
  async excluir(id: string, dados: ExcluirNota, principal: AuthPrincipal): Promise<void> {
    try {
      await this.repositorio.excluir(id, dados.motivo, principal, this.papel(principal), this.agora());
    } catch (erro) {
      throw traduzir(erro);
    }
  }

  /** Troca o arquivo da nota (ou põe o primeiro). O XML de NF-e é cruzado com a nota sob o lock, na gravação. */
  async trocarArquivo(id: string, arquivo: ArquivoRecebido | undefined, principal: AuthPrincipal): Promise<NotaFiscalDetalhada> {
    const papel = this.papel(principal);
    if (!papel.gerencia) throw new AcessoNegado("Só a gerência do Financeiro troca o arquivo de uma nota fiscal.");
    if (!arquivo) throw new RequisicaoInvalida("Envie o arquivo.", [{ campo: "arquivo", problema: "Anexe o PDF ou o XML da nota." }]);
    const { troca } = await this.prepararTroca(id, arquivo, principal);
    try {
      await this.repositorio.trocarArquivo(id, troca, principal, papel, this.agora());
    } catch (erro) {
      await this.compensarArquivo(troca.arquivo, id, erro);
      throw erro;
    }
    return this.obter(id, principal);
  }

  async baixarArquivo(id: string, principal: AuthPrincipal): Promise<ArquivoDaNotaParaBaixar> {
    const arquivo = await this.repositorio.arquivoDaNota(id, this.papel(principal));
    const { objeto, cliente } = await this.armazenamento.ler(arquivo.chave);
    return { arquivo, stream: objeto.corpo, encerrar: () => cliente.destroy() };
  }

  // ------------------------------------------------------------ apoio

  /**
   * O arquivo (PDF ou XML) de uma nota que vai nascer, por quem a registra (a tela de Notas fiscais, ou a ficha da cobrança): conferido
   * pelo conteúdo e cruzado com o que se informou, gravado no armazenamento ANTES da transação e devolvido com a identidade do XML e os
   * avisos. Quem chama grava a nota e, se a gravação falhar, chama `descartarArquivo`: o objeto novo ainda não é de nota nenhuma.
   */
  async guardarArquivoDaNovaNota(
    nota: { tipo: "entrada" | "saida"; empresa: CompanyKey; notaId: string; numero: string; serie: string | null; chaveDeAcesso: string | null },
    arquivo: ArquivoRecebido,
  ): Promise<{ arquivo: ArquivoGuardadoDaNota; avisos: string[] }> {
    const c = this.conferir(arquivo, { numero: nota.numero, serie: nota.serie, chaveDeAcesso: nota.chaveDeAcesso });
    const avisos = [...c.avisos, ...avisosDoXml(c.dados, nota.tipo, await this.repositorio.cnpjDaEmpresa(nota.empresa))];
    return { arquivo: { ...(await this.guardar(nota.empresa, nota.notaId, arquivo, c.tipo)), identidade: c.identidade }, avisos };
  }

  /**
   * O que fazer com o objeto recém-gravado quando a gravação da nota falhou. Só se apaga com o ROLLBACK COMPROVADO (`rollbackConfirmado`,
   * lista explícita). Em qualquer resultado ambíguo o objeto FICA, mesmo que a releitura não ache nota: o COMMIT original pode ainda estar
   * em curso e terminar depois do SELECT, e uma nota que referencia um objeto apagado é pior que um órfão. O que ficou vai ao log
   * (`arquivo_de_nota_com_destino_incerto`: id, chave, quando e o que a releitura viu) para a rotina de limpeza de órfãos, que é
   * pendência separada.
   */
  async compensarArquivo(guardado: ArquivoGuardadoDaNota | null, notaId: string, erro: unknown): Promise<void> {
    if (!guardado) return;
    if (rollbackConfirmado(erro)) {
      await this.descartar(guardado);
      return;
    }
    let releitura: "referenciado" | "sem_referencia" | "falhou";
    try {
      releitura = (await this.repositorio.arquivoEstaNaNota(notaId, guardado.chave)) ? "referenciado" : "sem_referencia";
    } catch {
      releitura = "falhou";
    }
    this.logger.error(JSON.stringify({ evento: "arquivo_de_nota_com_destino_incerto", notaId, chave: guardado.chave, quando: this.agora().toISOString(), releitura }));
  }

  /** Confere o arquivo (conteúdo, tamanho, legibilidade) e o guarda; o cruzamento com a nota fica para a gravação, sob o lock. */
  private async prepararTroca(id: string, arquivo: ArquivoRecebido, principal: AuthPrincipal): Promise<{ troca: TrocaDeArquivo }> {
    const nota = await this.repositorio.obter(id, this.papel(principal));
    const c = this.conferir(arquivo, null);
    const guardado = { ...(await this.guardar(nota.empresa, id, arquivo, c.tipo)), identidade: c.identidade };
    const troca: TrocaDeArquivo = {
      arquivo: guardado,
      avisos: c.avisos,
      conferir: (naNota) => {
        if (!c.identidade) return;
        const problemas = cruzarComANota(c.identidade, naNota);
        if (problemas.length) throw new ArquivoRecusado(problemas.map((p) => p.problema).join(" "), problemas);
      },
    };
    return { troca };
  }

  /** `informado` é o que a pessoa disse da nota no registro; sem ele (troca e correção), o cruzamento é feito sob o lock. */
  private conferir(arquivo: ArquivoRecebido, informado: { numero: string; serie: string | null; chaveDeAcesso: string | null } | null) {
    const c = conferirArquivoDaNota(arquivo.buffer, arquivo.nomeOriginal, informado);
    if (arquivo.buffer.length === 0) throw new TipoNaoPermitido("O arquivo está vazio.");
    if (c.grande) throw new LimiteExcedido("O arquivo passa de 25 MB.", "ARQUIVO_GRANDE_DEMAIS");
    if (c.formato === null || c.tipo === null) throw new TipoNaoPermitido("Anexe o PDF (DANFE) ou o XML da nota. Este arquivo não é nenhum dos dois.");
    if (c.xmlGrande) throw new LimiteExcedido("O XML passa de 2 MB. Envie o XML original da NF-e ou o PDF.", "ARQUIVO_GRANDE_DEMAIS");
    if (c.problemas.length) throw new ArquivoRecusado(c.problemas.map((p) => p.problema).join(" "), c.problemas);
    return { ...c, tipo: c.tipo };
  }

  private async guardar(empresa: CompanyKey, notaId: string, arquivo: ArquivoRecebido, tipo: ArquivoGuardadoDaNota["tipo"]): Promise<ArquivoGuardadoDaNota> {
    const nome = arquivo.nomeOriginal.trim().slice(0, 200) || "arquivo";
    // A chave é isolada por empresa, como a dos extratos da Conciliação.
    const guardado: ArquivoGuardadoDaNota = { chave: `financeiro/notas-fiscais/${empresa}/${notaId}/${randomUUID()}-${nomeSeguro(nome)}`, nome, tamanho: arquivo.buffer.length, tipo };
    await this.armazenamento.enviar(guardado.chave, arquivo.buffer, tipo);
    return guardado;
  }

  private async descartar(guardado: ArquivoGuardadoDaNota | null): Promise<void> {
    if (!guardado) return;
    try {
      await this.armazenamento.excluir(guardado.chave);
    } catch {
      this.logger.warn("arquivo de nota não gravada não pôde ser removido do armazenamento");
    }
  }
}

/**
 * O erro PROVA que a transação foi desfeita antes do COMMIT? Só pela lista explícita: um erro de domínio levantado pela aplicação, e os
 * erros que o Postgres devolve com a transação abortada nas classes 22 (dados), 23 (integridade, inclui a violação de unicidade P2002),
 * 42 (sintaxe e permissão), P0001 (raise_exception, os do gatilho), 40001 e 40P01 (serialização e deadlock). Todo o resto é AMBÍGUO:
 * 40003, as classes 08, 57, 58 e XX, P2028 (falha do COMMIT), erro sem SQLSTATE, erro de rede ou de tempo.
 */
export function rollbackConfirmado(erro: unknown): boolean {
  if (erro instanceof ErroDeDominio) return true;
  if (erro instanceof Prisma.PrismaClientKnownRequestError) {
    if (erro.code === "P2002") return true;
    if (erro.code === "P2010") {
      const sqlstate = (erro.meta as { code?: unknown } | undefined)?.code;
      return typeof sqlstate === "string" && /^(22|23|42)[0-9A-Z]{3}$|^(P0001|40001|40P01)$/.test(sqlstate);
    }
  }
  return false;
}

/** Uma violação de unicidade que escapou da conferência (corrida entre duas gravações) vira o mesmo conflito claro. */
function traduzir(erro: unknown): unknown {
  // O que o gatilho da cobrança recusa sob a trava (a cobrança mudou no meio do caminho).
  if (erro instanceof Prisma.PrismaClientKnownRequestError && erro.code === "P2010" && (erro.meta as { code?: string } | undefined)?.code === "23514") {
    if (/sustenta a cobran/.test(erro.message)) return new EstadoInvalido("A cobrança já passou da etapa da NF (boleto, envio ou recebimento): a nota não sai dela.");
    if (/cancelado não recebe nota/.test(erro.message)) return new EstadoInvalido("O lançamento foi cancelado: não recebe nota.");
  }
  if (erro instanceof Prisma.PrismaClientKnownRequestError && (erro.code === "P2002" || (erro.code === "P2010" && (erro.meta as { code?: string } | undefined)?.code === "23505"))) {
    return new Conflito("Esta nota já foi registrada (número, chave de acesso ou lançamento repetido).");
  }
  return erro;
}
