import { Controller, Get, Inject, Param, ParseUUIDPipe, Query, UseGuards } from "@nestjs/common";
import {
  completoDoRelatorioQuerySchema,
  completoDoRelatorioSalvoQuerySchema,
  hojeDaLeituraSchema,
  type CompletoDoRelatorioQuery,
  type CompletoDoRelatorioSalvoQuery,
  type RelatorioCompleto,
} from "@plugga/shared";

import { ZodValidationPipe } from "../common/zod-validation.pipe";
import { Departamento, Tela } from "../core/auth/acesso.decorator";
import { AcessoGuard } from "../core/auth/acesso.guard";
import { SessionAuthGuard } from "../core/auth/session-auth.guard";
import { RelatoriosCompletoService } from "./relatorios-completo.service";

/**
 * O relatório completo para folhear (Entrega 7, 07O), da tela `financeiro.relatorios`: o relatório inteiro em páginas, como
 * dados, as mesmas páginas do PDF. Só leitura, no mesmo motor do resultado e da exportação.
 */
@Controller("financeiro/relatorios")
@UseGuards(SessionAuthGuard, AcessoGuard)
@Departamento("financeiro")
@Tela("financeiro.relatorios")
export class RelatoriosCompletoController {
  constructor(@Inject(RelatoriosCompletoService) private readonly servico: RelatoriosCompletoService) {}

  /** Um relatório salvo: `?pagina=apresentacao|a4` (padrão `apresentacao`). */
  @Get("salvos/:id/completo")
  doSalvo(
    @Param("id", ParseUUIDPipe) id: string,
    @Query(new ZodValidationPipe(completoDoRelatorioSalvoQuerySchema)) query: CompletoDoRelatorioSalvoQuery,
  ): Promise<RelatorioCompleto> {
    return this.servico.doSalvo(id, query.pagina);
  }

  /** Um relatório ainda não salvo: a definição vai na query, a mesma do `/resultado`, mais `pagina` e `nome`. */
  @Get("completo")
  completo(
    @Query(new ZodValidationPipe(completoDoRelatorioQuerySchema)) query: CompletoDoRelatorioQuery,
    @Query("hoje", new ZodValidationPipe(hojeDaLeituraSchema)) hoje?: string,
  ): Promise<RelatorioCompleto> {
    return this.servico.completo(query.definicao, { pagina: query.pagina, nome: query.nome, hoje });
  }
}
