import { Controller, Get, Inject, Param, ParseUUIDPipe, Query, Res, UseGuards } from "@nestjs/common";
import {
  exportarRelatorioQuerySchema,
  exportarRelatorioSalvoQuerySchema,
  type ExportarRelatorioQuery,
  type ExportarRelatorioSalvoQuery,
} from "@plugga/shared";
import type { Response } from "express";

import { ZodValidationPipe } from "../common/zod-validation.pipe";
import { Departamento, Tela } from "../core/auth/acesso.decorator";
import { AcessoGuard } from "../core/auth/acesso.guard";
import { SessionAuthGuard } from "../core/auth/session-auth.guard";
import { cabecalhoDisposicao } from "../lead-documentos/lead-documentos.rules";
import { FinanceiroHabilitadoGuard } from "./financeiro-habilitado.guard";
import { RelatoriosExportacaoService, type ArquivoExportado } from "./relatorios-exportacao.service";

/**
 * A exportação dos Relatórios do Financeiro (PLU-360, R5), da tela `financeiro.relatorios`: PDF (o resumo), Excel e CSV
 * (todos os lançamentos). Só leitura, no mesmo motor e com as mesmas funções de leitura do resultado. Atrás do portão
 * do Financeiro. O arquivo sai em memória, como anexo, sem cache.
 */
@Controller("financeiro/relatorios")
@UseGuards(FinanceiroHabilitadoGuard, SessionAuthGuard, AcessoGuard)
@Departamento("financeiro")
@Tela("financeiro.relatorios")
export class RelatoriosExportacaoController {
  constructor(@Inject(RelatoriosExportacaoService) private readonly servico: RelatoriosExportacaoService) {}

  /** Um relatório salvo: `?formato=pdf|xlsx|csv`. */
  @Get("salvos/:id/exportar")
  async exportarSalvo(
    @Param("id", ParseUUIDPipe) id: string,
    @Query(new ZodValidationPipe(exportarRelatorioSalvoQuerySchema)) query: ExportarRelatorioSalvoQuery,
    @Res() res: Response,
  ): Promise<void> {
    enviar(res, await this.servico.exportarSalvo(id, query.formato));
  }

  /** Um relatório ainda não salvo: a definição vai na query, a mesma do `/resultado`, mais `formato`. */
  @Get("exportar")
  async exportar(@Query(new ZodValidationPipe(exportarRelatorioQuerySchema)) query: ExportarRelatorioQuery, @Res() res: Response): Promise<void> {
    enviar(res, await this.servico.exportar(query.definicao, query.formato, query.nome));
  }
}

function enviar(res: Response, arquivo: ArquivoExportado): void {
  res.status(200);
  res.setHeader("Content-Type", arquivo.tipo);
  res.setHeader("Content-Disposition", cabecalhoDisposicao("attachment", arquivo.nome));
  res.setHeader("Content-Length", String(arquivo.conteudo.length));
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("Cache-Control", "no-store");
  res.end(arquivo.conteudo);
}
