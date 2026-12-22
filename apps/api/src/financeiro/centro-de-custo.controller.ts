import { Body, Controller, Get, HttpCode, Inject, Param, ParseUUIDPipe, Post, Query, Res, UseGuards } from "@nestjs/common";
import {
  exportarContasDoProjetoSchema,
  exportarResumoDosProjetosSchema,
  listarProjetosDoCentroQuerySchema,
  type ExportarContasDoProjeto,
  type ExportarResumoDosProjetos,
  type ListarProjetosDoCentroQuery,
  type ListarProjetosDoCentroResposta,
  type ProjetoDoCentroResposta,
  type VencimentosDoClienteResposta,
} from "@plugga/shared";
import type { Response } from "express";

import { ZodValidationPipe } from "../common/zod-validation.pipe";
import { Acao, Departamento, Tela } from "../core/auth/acesso.decorator";
import { AcessoGuard } from "../core/auth/acesso.guard";
import { SessionAuthGuard } from "../core/auth/session-auth.guard";
import { cabecalhoDisposicao } from "../lead-documentos/lead-documentos.rules";
import { CentroDeCustoExportacaoService, type ArquivoDoCentro } from "./centro-de-custo-exportacao.service";
import { CentroDeCustoService } from "./centro-de-custo.service";

/**
 * Centro de custo por projeto (PLU-362), da tela `financeiro.centro-de-custo`. Só leitura (as gravações, como cancelar e registrar
 * pagamento, são do Lançamentos, do Estoque e das Compras): a lista, a ficha, os próximos vencimentos do cliente e a exportação.
 * Quem tem a tela vê as entradas e as saídas dos projetos, mesmo sem Contas a pagar/receber (decisão B1): o banco libera só os
 * lançamentos com projeto, por políticas próprias da tela. Quem não tem a tela leva 403 em todas as rotas, inclusive nas de exportação.
 * As duas exportações são POST (levam os ids no corpo), mas só leem: valem como "ver" (quem só vê a tela também exporta).
 */
@Controller("financeiro/centro-de-custo")
@UseGuards(SessionAuthGuard, AcessoGuard)
@Departamento("financeiro")
@Tela("financeiro.centro-de-custo")
export class CentroDeCustoController {
  constructor(
    @Inject(CentroDeCustoService) private readonly servico: CentroDeCustoService,
    @Inject(CentroDeCustoExportacaoService) private readonly exportacao: CentroDeCustoExportacaoService,
  ) {}

  @Get()
  listar(@Query(new ZodValidationPipe(listarProjetosDoCentroQuerySchema)) query: ListarProjetosDoCentroQuery): Promise<ListarProjetosDoCentroResposta> {
    return this.servico.listar(query);
  }

  /** Os próximos vencimentos (até 4) a receber e a pagar dos projetos do cliente. */
  @Get("clientes/:clienteId/vencimentos")
  vencimentosDoCliente(@Param("clienteId", ParseUUIDPipe) clienteId: string): Promise<VencimentosDoClienteResposta> {
    return this.servico.vencimentosDoCliente(clienteId);
  }

  /** O resumo dos projetos escolhidos, em PDF ou CSV. */
  @Post("exportar")
  @Acao("ver")
  @HttpCode(200)
  async exportar(@Body(new ZodValidationPipe(exportarResumoDosProjetosSchema)) corpo: ExportarResumoDosProjetos, @Res() res: Response): Promise<void> {
    enviar(res, await this.exportacao.exportarResumo(corpo));
  }

  /** As entradas ou as saídas escolhidas de um projeto, em PDF ou CSV. */
  @Post(":projetoId/exportar-contas")
  @Acao("ver")
  @HttpCode(200)
  async exportarContas(
    @Param("projetoId", ParseUUIDPipe) projetoId: string,
    @Body(new ZodValidationPipe(exportarContasDoProjetoSchema)) corpo: ExportarContasDoProjeto,
    @Res() res: Response,
  ): Promise<void> {
    enviar(res, await this.exportacao.exportarContas(projetoId, corpo));
  }

  @Get(":projetoId")
  obter(@Param("projetoId", ParseUUIDPipe) projetoId: string): Promise<ProjetoDoCentroResposta> {
    return this.servico.obter(projetoId);
  }
}

function enviar(res: Response, arquivo: ArquivoDoCentro): void {
  res.status(200);
  res.setHeader("Content-Type", arquivo.tipo);
  res.setHeader("Content-Disposition", cabecalhoDisposicao("attachment", arquivo.nome));
  res.setHeader("Content-Length", String(arquivo.conteudo.length));
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("Cache-Control", "no-store");
  res.end(arquivo.conteudo);
}
