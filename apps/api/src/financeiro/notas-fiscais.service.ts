import { randomUUID } from "node:crypto";

import { Inject, Injectable, Logger } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import {
  listaDasNotasSchema,
  notaFiscalDetalhadaSchema,
  opcoesDasNotasSchema,
  type CancelarNota,
  type CriarNota,
  type EditarNota,
  type ExcluirNota,
  type ListaDasNotas,
  type ListarNotasQuery,
  type NotaFiscalDetalhada,
  type OpcoesDasNotas,
  type OpcoesDasNotasQuery,
} from "@plugga/shared";

import { AcessoNegado, ArquivoRecusado, Conflito, LimiteExcedido, RequisicaoInvalida, TipoNaoPermitido } from "../common/errors/dominio";
import type { AuthPrincipal } from "../core/auth/auth.types";
import { ArmazenamentoDeDocumentos } from "../lead-documentos/armazenamento-de-documentos";
import { nomeSeguro } from "../lead-documentos/lead-documentos.rules";
import { RELOGIO_DO_FINANCEIRO, type Relogio } from "./financeiro.service";
import { avisosDoXml, conferirArquivoDaNota, papelNasNotas, registraLado, type PapelNasNotas } from "./notas-fiscais.rules";
import { PrismaNotasFiscaisRepository, type ArquivoGuardadoDaNota } from "./prisma-notas-fiscais.repository";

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
   * Registra a nota, com o arquivo (PDF ou XML) se veio. O arquivo é conferido pelo conteúdo e, sendo
   * XML de NF-e, cruzado com a chave e o número informados, antes de ir ao armazenamento; se a gravação
   * falhar, o arquivo recém-enviado sai de lá.
   */
  async registrar(dados: CriarNota, arquivo: ArquivoRecebido | undefined, principal: AuthPrincipal): Promise<NotaFiscalDetalhada> {
    const papel = this.papel(principal);
    if (!registraLado(papel, dados.tipo)) throw new AcessoNegado(dados.tipo === "entrada" ? "Registrar nota de entrada é de quem tem a tela Fiscal ou Contas a receber." : "Registrar nota de saída é de quem tem a tela Fiscal.");
    const id = randomUUID();
    let guardado: ArquivoGuardadoDaNota | null = null;
    let avisos: string[] = [];
    if (arquivo) {
      const conferido = this.conferir(arquivo, { numero: dados.numero, chaveDeAcesso: dados.chaveDeAcesso ?? null });
      avisos = avisosDoXml(conferido.dados, dados.tipo, await this.repositorio.cnpjDaEmpresa(dados.empresa));
      guardado = await this.guardar(id, arquivo, conferido.tipo);
    }
    try {
      await this.repositorio.criar(id, dados, guardado, avisos, principal, papel, this.agora());
    } catch (erro) {
      await this.descartar(guardado);
      throw traduzir(erro);
    }
    return this.obter(id, principal);
  }

  async corrigir(id: string, dados: EditarNota, principal: AuthPrincipal): Promise<NotaFiscalDetalhada> {
    try {
      await this.repositorio.corrigir(id, dados, principal, this.papel(principal), this.agora());
    } catch (erro) {
      throw traduzir(erro);
    }
    return this.obter(id, principal);
  }

  async cancelar(id: string, dados: CancelarNota, principal: AuthPrincipal): Promise<NotaFiscalDetalhada> {
    await this.repositorio.cancelar(id, dados.motivo, principal, this.papel(principal), this.agora());
    return this.obter(id, principal);
  }

  /** Depois de excluída, a nota some da lista e da ficha: a resposta é só o aviso de que deu certo. */
  async excluir(id: string, dados: ExcluirNota, principal: AuthPrincipal): Promise<void> {
    await this.repositorio.excluir(id, dados.motivo, principal, this.papel(principal), this.agora());
  }

  /** Troca o arquivo da nota (ou põe o primeiro). O XML de NF-e é cruzado com o número e a chave que a nota já tem. */
  async trocarArquivo(id: string, arquivo: ArquivoRecebido | undefined, principal: AuthPrincipal): Promise<NotaFiscalDetalhada> {
    const papel = this.papel(principal);
    if (!papel.gerencia) throw new AcessoNegado("Só a gerência do Financeiro troca o arquivo de uma nota fiscal.");
    if (!arquivo) throw new RequisicaoInvalida("Envie o arquivo.", [{ campo: "arquivo", problema: "Anexe o PDF ou o XML da nota." }]);
    const nota = await this.repositorio.obter(id, papel);
    const conferido = this.conferir(arquivo, { numero: nota.numero, chaveDeAcesso: nota.chaveDeAcesso });
    const guardado = await this.guardar(id, arquivo, conferido.tipo);
    try {
      await this.repositorio.trocarArquivo(id, guardado, principal, papel, this.agora());
    } catch (erro) {
      await this.descartar(guardado);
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

  private conferir(arquivo: ArquivoRecebido, informado: { numero: string; chaveDeAcesso: string | null }) {
    const c = conferirArquivoDaNota(arquivo.buffer, arquivo.nomeOriginal, informado);
    if (arquivo.buffer.length === 0) throw new TipoNaoPermitido("O arquivo está vazio.");
    if (c.grande) throw new LimiteExcedido("O arquivo passa de 25 MB.", "ARQUIVO_GRANDE_DEMAIS");
    if (c.formato === null || c.tipo === null) throw new TipoNaoPermitido("Anexe o PDF (DANFE) ou o XML da nota. Este arquivo não é nenhum dos dois.");
    if (c.problemas.length) throw new ArquivoRecusado(c.problemas.map((p) => p.problema).join(" "), c.problemas);
    return { ...c, tipo: c.tipo };
  }

  private async guardar(notaId: string, arquivo: ArquivoRecebido, tipo: ArquivoGuardadoDaNota["tipo"]): Promise<ArquivoGuardadoDaNota> {
    const nome = arquivo.nomeOriginal.trim().slice(0, 200) || "arquivo";
    const guardado: ArquivoGuardadoDaNota = { chave: `financeiro/notas-fiscais/${notaId}/${randomUUID()}-${nomeSeguro(nome)}`, nome, tamanho: arquivo.buffer.length, tipo };
    await this.armazenamento.enviar(guardado.chave, arquivo.buffer, tipo);
    return guardado;
  }

  private async descartar(guardado: ArquivoGuardadoDaNota | null): Promise<void> {
    if (!guardado) return;
    try {
      await this.armazenamento.excluir(guardado.chave);
    } catch {
      this.logger.warn("arquivo de nota não registrada não pôde ser removido do armazenamento");
    }
  }
}

/** Uma violação de unicidade que escapou da conferência (corrida entre duas gravações) vira o mesmo conflito claro. */
function traduzir(erro: unknown): unknown {
  if (erro instanceof Prisma.PrismaClientKnownRequestError && (erro.code === "P2002" || (erro.code === "P2010" && (erro.meta as { code?: string } | undefined)?.code === "23505"))) {
    return new Conflito("Esta nota já foi registrada (número, chave de acesso ou lançamento repetido).");
  }
  return erro;
}
