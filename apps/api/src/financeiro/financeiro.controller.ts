import { Body, Controller, Get, HttpCode, Inject, Param, ParseUUIDPipe, Patch, Post, Query, Res, UploadedFile, UseGuards, UseInterceptors, type PipeTransform } from "@nestjs/common";
import type { Response } from "express";
import { ThrottlerGuard } from "@nestjs/throttler";
import {
  ANEXO_DO_LANCAMENTO_MAX_BYTES,
  acaoDoLancamentoCorpoSchema,
  acaoEmLoteSchema,
  ARQUIVO_DA_NOTA_MAX_BYTES,
  baixarComprovantesDosIdsQuerySchema,
  baixarComprovantesQuerySchema,
  caixaDiaADiaQuerySchema,
  type CaixaDiaADia,
  type CaixaDiaADiaQuery,
  buscarClientesDoFinanceiroQuerySchema,
  criarCobrancaCorpoSchema,
  sugestaoDeCobrancaQuerySchema,
  type AcaoEmLote,
  type BaixarComprovantesDosIdsQuery,
  type BaixarComprovantesQuery,
  type BuscarClientesDoFinanceiroQuery,
  type CobrancasDoCliente,
  type ClientesDoFinanceiroResposta,
  type CriarCobranca,
  type SugestaoDeCobrancaQuery,
  type SugestaoDeCobrancaResposta,
  enviarAnexoSchema,
  type EnviarAnexo,
  criarContaAPagarCorpoSchema,
  editarLancamentoSchema,
  listarLancamentosQuerySchema,
  quadroFinanceiroQuerySchema,
  resumoDosLancamentosQuerySchema,
  type AcaoDoLancamento,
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
  type ResumoDosLancamentosQuery,
  type ResumoDosLancamentosResposta,
} from "@plugga/shared";

import { UmArquivo } from "../common/upload";
import { ZodValidationPipe } from "../common/zod-validation.pipe";
import { Departamento, Tela } from "../core/auth/acesso.decorator";
import { AcessoGuard } from "../core/auth/acesso.guard";
import type { AuthPrincipal } from "../core/auth/auth.types";
import { CurrentPrincipal } from "../core/auth/current-principal.decorator";
import { OriginCheckGuard } from "../core/auth/origin-check.guard";
import { SessionAuthGuard } from "../core/auth/session-auth.guard";
import { cabecalhoDisposicao } from "../lead-documentos/lead-documentos.rules";
import { FinanceiroService, type ArquivoParaBaixar } from "./financeiro.service";

const COM_ARQUIVO = UmArquivo("arquivo", ANEXO_DO_LANCAMENTO_MAX_BYTES * 2);
/** O arquivo da NF (registrar_nf, multipart): o buffer não passa do maior limite real da nota (25 MB + 1 byte). */
const COM_ARQUIVO_DA_NF = UmArquivo("arquivo", ARQUIVO_DA_NOTA_MAX_BYTES + 1);

/** O .zip de comprovantes tem duas consultas: `ids` (os escolhidos na lista) ou o período; cada uma valida pelo seu contrato. */
const PEDIDO_POR_IDS = new ZodValidationPipe(baixarComprovantesDosIdsQuerySchema);
const PEDIDO_POR_PERIODO = new ZodValidationPipe(baixarComprovantesQuerySchema);
const CONSULTA_DO_ZIP: PipeTransform<unknown, BaixarComprovantesDosIdsQuery | BaixarComprovantesQuery> = {
  transform: (valor) => (typeof valor === "object" && valor !== null && "ids" in valor ? PEDIDO_POR_IDS.transform(valor) : PEDIDO_POR_PERIODO.transform(valor)),
};

/**
 * Financeiro (PLU-336). Os Lançamentos são de quem tem Contas a pagar ou Contas
 * a receber; cada um vê só o seu tipo (o serviço e o RLS recortam).
 */
@Controller("financeiro")
@UseGuards(SessionAuthGuard, AcessoGuard)
@Departamento("financeiro")
@Tela("financeiro.pagar", "financeiro.receber")
export class FinanceiroController {
  constructor(@Inject(FinanceiroService) private readonly financeiro: FinanceiroService) {}

  @Get("lancamentos")
  listar(
    @Query(new ZodValidationPipe(listarLancamentosQuerySchema)) query: ListarLancamentosQuery,
    @CurrentPrincipal() principal: AuthPrincipal,
  ): Promise<ListarLancamentosResposta> {
    return this.financeiro.listar(query, principal);
  }

  @Get("lancamentos/quadro")
  quadro(
    @Query(new ZodValidationPipe(quadroFinanceiroQuerySchema)) query: QuadroFinanceiroQuery,
    @CurrentPrincipal() principal: AuthPrincipal,
  ): Promise<QuadroFinanceiro> {
    return this.financeiro.quadro(query, principal);
  }

  /** Só os metric cards, para o quadro não buscar a lista inteira. */
  @Get("lancamentos/resumo")
  resumo(
    @Query(new ZodValidationPipe(resumoDosLancamentosQuerySchema)) query: ResumoDosLancamentosQuery,
    @CurrentPrincipal() principal: AuthPrincipal,
  ): Promise<ResumoDosLancamentosResposta> {
    return this.financeiro.resumo(query, principal);
  }

  /** O gráfico da Visão geral: o que vence em aberto, dia a dia, até o fim do mês. */
  @Get("caixa-dia-a-dia")
  caixaDiaADia(
    @Query(new ZodValidationPipe(caixaDiaADiaQuerySchema)) query: CaixaDiaADiaQuery,
    @CurrentPrincipal() principal: AuthPrincipal,
  ): Promise<CaixaDiaADia> {
    return this.financeiro.caixaDiaADia(query, principal);
  }

  @Get("lancamentos/:id")
  obter(@Param("id", ParseUUIDPipe) id: string, @CurrentPrincipal() principal: AuthPrincipal): Promise<Lancamento> {
    return this.financeiro.obter(id, principal);
  }

  @Post("lancamentos")
  @HttpCode(201)
  @UseGuards(OriginCheckGuard, ThrottlerGuard)
  @UseInterceptors(COM_ARQUIVO)
  criar(
    @Body(new ZodValidationPipe(criarContaAPagarCorpoSchema)) input: CriarContaAPagar,
    @UploadedFile() arquivo: Express.Multer.File | undefined,
    @CurrentPrincipal() principal: AuthPrincipal,
  ): Promise<Lancamento> {
    return this.financeiro.criarContaAPagar(input, principal, arquivo && { buffer: arquivo.buffer, nomeOriginal: arquivo.originalname });
  }

  @Patch("lancamentos/:id")
  @HttpCode(200)
  @UseGuards(OriginCheckGuard, ThrottlerGuard)
  editar(
    @Param("id", ParseUUIDPipe) id: string,
    @Body(new ZodValidationPipe(editarLancamentoSchema)) input: EditarLancamento,
    @CurrentPrincipal() principal: AuthPrincipal,
  ): Promise<Lancamento> {
    return this.financeiro.editar(id, input, principal);
  }

  /** A mesma ação em vários lançamentos da lista (aprovar, pagar, mudar o responsável): cada um à parte, e a resposta diz um a um. */
  @Post("lancamentos/lote")
  @HttpCode(200)
  @UseGuards(OriginCheckGuard, ThrottlerGuard)
  executarEmLote(
    @Body(new ZodValidationPipe(acaoEmLoteSchema)) lote: AcaoEmLote,
    @CurrentPrincipal() principal: AuthPrincipal,
  ): Promise<ResultadoDoLote> {
    return this.financeiro.executarEmLote(lote, principal);
  }

  @Post("lancamentos/:id/acoes")
  @HttpCode(200)
  @UseGuards(OriginCheckGuard, ThrottlerGuard)
  @UseInterceptors(COM_ARQUIVO_DA_NF)
  executarAcao(
    @Param("id", ParseUUIDPipe) id: string,
    @Body(new ZodValidationPipe(acaoDoLancamentoCorpoSchema)) acao: AcaoDoLancamento,
    @UploadedFile() arquivo: Express.Multer.File | undefined,
    @CurrentPrincipal() principal: AuthPrincipal,
  ): Promise<RespostaDaAcao> {
    return this.financeiro.executarAcao(id, acao, principal, arquivo && { buffer: arquivo.buffer, nomeOriginal: arquivo.originalname });
  }

  /** Anexo novo (multipart: `arquivo` e `tipo`); comprovante, NF e boleto substituem o atual. */
  @Post("lancamentos/:id/anexos")
  @HttpCode(201)
  @UseGuards(OriginCheckGuard, ThrottlerGuard)
  @UseInterceptors(COM_ARQUIVO)
  enviarAnexo(
    @Param("id", ParseUUIDPipe) id: string,
    @Body(new ZodValidationPipe(enviarAnexoSchema)) dados: EnviarAnexo,
    @UploadedFile() arquivo: Express.Multer.File | undefined,
    @CurrentPrincipal() principal: AuthPrincipal,
  ): Promise<Lancamento> {
    return this.financeiro.enviarAnexo(id, dados.tipo, arquivo && { buffer: arquivo.buffer, nomeOriginal: arquivo.originalname }, principal, dados);
  }

  @Get("lancamentos/:id/anexos/:anexoId")
  async baixarAnexo(
    @Param("id", ParseUUIDPipe) id: string,
    @Param("anexoId", ParseUUIDPipe) anexoId: string,
    @CurrentPrincipal() principal: AuthPrincipal,
    @Res() res: Response,
  ): Promise<void> {
    this.enviarArquivo(res, await this.financeiro.baixarAnexo(id, anexoId, principal));
  }

  /** Cobrança manual (A7): uma por cliente, empresa e competência. */
  @Post("cobrancas")
  @HttpCode(201)
  @UseGuards(OriginCheckGuard, ThrottlerGuard)
  @UseInterceptors(COM_ARQUIVO)
  criarCobranca(
    @Body(new ZodValidationPipe(criarCobrancaCorpoSchema)) input: CriarCobranca,
    @UploadedFile() arquivo: Express.Multer.File | undefined,
    @CurrentPrincipal() principal: AuthPrincipal,
  ): Promise<Lancamento> {
    return this.financeiro.criarCobranca(input, principal, arquivo && { buffer: arquivo.buffer, nomeOriginal: arquivo.originalname });
  }

  /** F4: o valor da competência anterior, para a tela sugerir. Antes de `:id` não há conflito: é outro prefixo. */
  @Get("cobrancas/sugestao")
  sugestao(@Query(new ZodValidationPipe(sugestaoDeCobrancaQuerySchema)) query: SugestaoDeCobrancaQuery, @CurrentPrincipal() principal: AuthPrincipal): Promise<SugestaoDeCobrancaResposta> {
    return this.financeiro.sugestaoDeCobranca(query, principal);
  }

  @Get("clientes")
  @Tela("financeiro.receber")
  buscarClientes(@Query(new ZodValidationPipe(buscarClientesDoFinanceiroQuerySchema)) query: BuscarClientesDoFinanceiroQuery, @CurrentPrincipal() principal: AuthPrincipal): Promise<ClientesDoFinanceiroResposta> {
    return this.financeiro.buscarClientes(query.busca, principal);
  }

  /** Cobranças do cliente (valor em aberto e vencidas) para a ficha do CRM. Rota mais específica que `clientes`, sem conflito. */
  @Get("clientes/:id/cobrancas")
  @Tela("financeiro.receber")
  cobrancasDoCliente(@Param("id", ParseUUIDPipe) id: string, @CurrentPrincipal() principal: AuthPrincipal): Promise<CobrancasDoCliente> {
    return this.financeiro.cobrancasDoCliente(id, principal);
  }

  /** "Baixar comprovantes": os comprovantes atuais do período (`de` e `ate`) ou dos lançamentos escolhidos (`ids`), com o nome padronizado. */
  @Get("comprovantes.zip")
  async baixarComprovantes(@Query(CONSULTA_DO_ZIP) query: BaixarComprovantesDosIdsQuery | BaixarComprovantesQuery, @CurrentPrincipal() principal: AuthPrincipal, @Res() res: Response): Promise<void> {
    const porIds = "ids" in query;
    const zip = porIds ? await this.financeiro.prepararZipDosComprovantesDosIds(query, principal) : await this.financeiro.prepararZipDeComprovantes(query, principal);
    res.status(200);
    res.setHeader("Content-Type", "application/zip");
    res.setHeader("Content-Disposition", cabecalhoDisposicao("attachment", porIds ? "comprovantes selecionados.zip" : `comprovantes ${query.de} a ${query.ate}.zip`));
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

  /** Menus dos formulários e filtros: vale para qualquer tela do Financeiro. */
  @Get("opcoes")
  @Tela("financeiro.pagar", "financeiro.receber", "financeiro.conciliacao", "financeiro.fiscal")
  opcoes(@CurrentPrincipal() principal: AuthPrincipal): Promise<OpcoesDoFinanceiro> {
    return this.financeiro.opcoes(principal);
  }

  /** PDF e imagem abrem no navegador; o tipo é o detectado no envio, e `nosniff` impede reinterpretação. */
  private enviarArquivo(res: Response, { arquivo, stream, encerrar }: ArquivoParaBaixar): void {
    stream.once("close", encerrar);
    stream.once("error", encerrar);
    res.status(200);
    res.setHeader("Content-Type", arquivo.tipo);
    res.setHeader("Content-Disposition", cabecalhoDisposicao("inline", arquivo.nome));
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Cache-Control", "no-store");
    stream.pipe(res);
  }
}
