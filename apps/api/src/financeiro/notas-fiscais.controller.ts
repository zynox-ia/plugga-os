import { Body, Controller, Get, HttpCode, Inject, Param, ParseUUIDPipe, Patch, Post, Query, Res, UploadedFile, UseGuards, UseInterceptors } from "@nestjs/common";
import { ThrottlerGuard } from "@nestjs/throttler";
import type { Response } from "express";
import {
  ARQUIVO_DA_NOTA_MAX_BYTES,
  baixarArquivosDasNotasSchema,
  cancelarNotaSchema,
  editarNotaCorpoSchema,
  excluirNotaSchema,
  listarNotasQuerySchema,
  opcoesDasNotasQuerySchema,
  registrarNotaCorpoSchema,
  type BaixarArquivosDasNotas,
  type CancelarNota,
  type EditarNotaCorpo,
  type ExcluirNota,
  type ListaDasNotas,
  type ListarNotasQuery,
  type NotaFiscalDetalhada,
  type OpcoesDasNotas,
  type OpcoesDasNotasQuery,
  type RegistrarNotaCorpo,
} from "@plugga/shared";

import { UmArquivo } from "../common/upload";
import { ZodValidationPipe } from "../common/zod-validation.pipe";
import { Acao, Departamento, Tela } from "../core/auth/acesso.decorator";
import { AcessoGuard } from "../core/auth/acesso.guard";
import type { AuthPrincipal } from "../core/auth/auth.types";
import { CurrentPrincipal } from "../core/auth/current-principal.decorator";
import { OriginCheckGuard } from "../core/auth/origin-check.guard";
import { SessionAuthGuard } from "../core/auth/session-auth.guard";
import { cabecalhoDisposicao } from "../lead-documentos/lead-documentos.rules";
import { NotasFiscaisService, type ArquivoDaNotaParaBaixar } from "./notas-fiscais.service";

/**
 * O buffer do multipart não passa do maior limite real (o PDF, 25 MB) mais 1 byte: um arquivo maior é recusado pelo multer
 * como "arquivo grande demais" e nunca ocupa a memória. O limite do XML (2 MB) é conferido pelo serviço, com a mensagem certa.
 */
const COM_ARQUIVO = UmArquivo("arquivo", ARQUIVO_DA_NOTA_MAX_BYTES + 1);

/**
 * A política do download do arquivo (PDF inline, XML anexo). A rota da web que o repassa não passa pelo middleware (o corpo do upload
 * passaria truncado), então a CSP com nonce de lá não vale: o arquivo traz a sua, estática e a mais restritiva que ainda deixa o visualizador
 * de PDF do navegador abrir o arquivo (conferido no Chromium): nada carrega, só a própria origem pode enquadrá-lo, tudo em sandbox.
 */
export const CSP_DO_ARQUIVO_DA_NOTA = "default-src 'none'; frame-ancestors 'self'; sandbox";

/** O nome do .zip dos arquivos das notas escolhidas. */
export const NOME_DO_ZIP_DAS_NOTAS = "notas-fiscais.zip";

/**
 * Notas fiscais do Financeiro (PLU-361). A tela Fiscal vê e registra as duas listas; Contas a receber e
 * Contas a pagar leem o lado delas (o serviço e o RLS recortam). Corrigir, cancelar e excluir são da
 * gerência do Financeiro.
 */
@Controller("financeiro/notas-fiscais")
@UseGuards(SessionAuthGuard, AcessoGuard)
@Departamento("financeiro")
@Tela("financeiro.fiscal", "financeiro.receber", "financeiro.pagar")
export class NotasFiscaisController {
  constructor(@Inject(NotasFiscaisService) private readonly notas: NotasFiscaisService) {}

  @Get()
  listar(@Query(new ZodValidationPipe(listarNotasQuerySchema)) query: ListarNotasQuery, @CurrentPrincipal() principal: AuthPrincipal): Promise<ListaDasNotas> {
    return this.notas.listar(query, principal);
  }

  /** O cliente ou fornecedor e os lançamentos que o formulário oferece. */
  @Get("opcoes")
  opcoes(@Query(new ZodValidationPipe(opcoesDasNotasQuerySchema)) query: OpcoesDasNotasQuery, @CurrentPrincipal() principal: AuthPrincipal): Promise<OpcoesDasNotas> {
    return this.notas.opcoes(query, principal);
  }

  /** "Baixar arquivos" da seleção: o .zip dos arquivos (PDF, XML ou os dois) das notas escolhidas. É um POST só pelos ids no corpo: lê, como o download individual. */
  @Post("arquivos")
  @Acao("ver")
  @HttpCode(200)
  @UseGuards(OriginCheckGuard, ThrottlerGuard)
  async baixarArquivos(
    @Body(new ZodValidationPipe(baixarArquivosDasNotasSchema)) pedido: BaixarArquivosDasNotas,
    @CurrentPrincipal() principal: AuthPrincipal,
    @Res() res: Response,
  ): Promise<void> {
    const zip = await this.notas.prepararZipDosArquivos(pedido, principal);
    res.status(200);
    res.setHeader("Content-Type", "application/zip");
    res.setHeader("Content-Disposition", cabecalhoDisposicao("attachment", NOME_DO_ZIP_DAS_NOTAS));
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Cache-Control", "no-store");
    try {
      await zip.escrever(res);
      res.end();
    } catch {
      // O cabeçalho já saiu: corta a resposta para o arquivo chegar incompleto e não parecer válido.
      res.destroy();
    }
  }

  @Get(":id")
  obter(@Param("id", ParseUUIDPipe) id: string, @CurrentPrincipal() principal: AuthPrincipal): Promise<NotaFiscalDetalhada> {
    return this.notas.obter(id, principal);
  }

  /** Registra a nota (multipart: `dados` em JSON e, se houver, `arquivo`). */
  @Post()
  @HttpCode(201)
  @UseGuards(OriginCheckGuard, ThrottlerGuard)
  @UseInterceptors(COM_ARQUIVO)
  registrar(
    @Body(new ZodValidationPipe(registrarNotaCorpoSchema)) corpo: RegistrarNotaCorpo,
    @UploadedFile() arquivo: Express.Multer.File | undefined,
    @CurrentPrincipal() principal: AuthPrincipal,
  ): Promise<NotaFiscalDetalhada> {
    return this.notas.registrar(corpo.dados, arquivo && { buffer: arquivo.buffer, nomeOriginal: arquivo.originalname }, principal);
  }

  /** A correção, com motivo (multipart: `dados` em JSON e, se houver, o `arquivo` novo); o antes e o depois ficam no histórico. */
  @Patch(":id")
  @UseGuards(OriginCheckGuard, ThrottlerGuard)
  @UseInterceptors(COM_ARQUIVO)
  corrigir(
    @Param("id", ParseUUIDPipe) id: string,
    @Body(new ZodValidationPipe(editarNotaCorpoSchema)) corpo: EditarNotaCorpo,
    @UploadedFile() arquivo: Express.Multer.File | undefined,
    @CurrentPrincipal() principal: AuthPrincipal,
  ): Promise<NotaFiscalDetalhada> {
    return this.notas.corrigir(id, corpo.dados, arquivo && { buffer: arquivo.buffer, nomeOriginal: arquivo.originalname }, principal);
  }

  @Post(":id/cancelar")
  @HttpCode(200)
  @UseGuards(OriginCheckGuard, ThrottlerGuard)
  cancelar(
    @Param("id", ParseUUIDPipe) id: string,
    @Body(new ZodValidationPipe(cancelarNotaSchema)) dados: CancelarNota,
    @CurrentPrincipal() principal: AuthPrincipal,
  ): Promise<NotaFiscalDetalhada> {
    return this.notas.cancelar(id, dados, principal);
  }

  /** Só para a nota registrada por engano: some da lista e fica no histórico. */
  @Post(":id/excluir")
  @HttpCode(204)
  @UseGuards(OriginCheckGuard, ThrottlerGuard)
  excluir(
    @Param("id", ParseUUIDPipe) id: string,
    @Body(new ZodValidationPipe(excluirNotaSchema)) dados: ExcluirNota,
    @CurrentPrincipal() principal: AuthPrincipal,
  ): Promise<void> {
    return this.notas.excluir(id, dados, principal);
  }

  /** O arquivo novo da nota (multipart: `arquivo`); o antigo fica guardado. */
  @Post(":id/arquivo")
  @HttpCode(200)
  @UseGuards(OriginCheckGuard, ThrottlerGuard)
  @UseInterceptors(COM_ARQUIVO)
  trocarArquivo(
    @Param("id", ParseUUIDPipe) id: string,
    @UploadedFile() arquivo: Express.Multer.File | undefined,
    @CurrentPrincipal() principal: AuthPrincipal,
  ): Promise<NotaFiscalDetalhada> {
    return this.notas.trocarArquivo(id, arquivo && { buffer: arquivo.buffer, nomeOriginal: arquivo.originalname }, principal);
  }

  /** PDF abre no navegador e XML baixa: o tipo é o detectado no envio e `nosniff` impede reinterpretação. */
  @Get(":id/arquivo")
  async baixarArquivo(@Param("id", ParseUUIDPipe) id: string, @Res() res: Response, @CurrentPrincipal() principal: AuthPrincipal): Promise<void> {
    const { arquivo, stream, encerrar }: ArquivoDaNotaParaBaixar = await this.notas.baixarArquivo(id, principal);
    stream.once("close", encerrar);
    stream.once("error", encerrar);
    res.status(200);
    res.setHeader("Content-Type", arquivo.tipo);
    res.setHeader("Content-Disposition", cabecalhoDisposicao(arquivo.tipo === "application/pdf" ? "inline" : "attachment", arquivo.nome));
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Content-Security-Policy", CSP_DO_ARQUIVO_DA_NOTA);
    res.setHeader("Cache-Control", "no-store");
    stream.pipe(res);
  }
}
