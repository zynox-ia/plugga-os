import { Body, Controller, Delete, Get, HttpCode, Inject, Param, ParseUUIDPipe, Patch, Post, Query, UseGuards } from "@nestjs/common";
import {
  criarRelatorioSchema,
  editarRelatorioSchema,
  listarRelatoriosSalvosQuerySchema,
  type CriarRelatorio,
  type EditarRelatorio,
  type ListarRelatoriosSalvosQuery,
  type ListarRelatoriosSalvosResposta,
  type RelatorioSalvo,
} from "@plugga/shared";
import { ThrottlerGuard } from "@nestjs/throttler";

import { ZodValidationPipe } from "../common/zod-validation.pipe";
import { Departamento, Tela } from "../core/auth/acesso.decorator";
import { AcessoGuard } from "../core/auth/acesso.guard";
import type { AuthPrincipal } from "../core/auth/auth.types";
import { CurrentPrincipal } from "../core/auth/current-principal.decorator";
import { OriginCheckGuard } from "../core/auth/origin-check.guard";
import { SessionAuthGuard } from "../core/auth/session-auth.guard";
import { FinanceiroHabilitadoGuard } from "./financeiro-habilitado.guard";
import { RelatoriosSalvosService } from "./relatorios-salvos.service";

/**
 * Relatórios e modelos da equipe do Financeiro (PLU-360, R4), da tela `financeiro.relatorios`. Quem tem a tela vê e
 * usa todos, com o nome do autor; só o autor ou a gerência do Financeiro edita ou apaga (o RLS da tabela decide; o
 * serviço traduz a recusa em 403). Atrás do portão do Financeiro.
 */
@Controller("financeiro/relatorios/salvos")
@UseGuards(FinanceiroHabilitadoGuard, SessionAuthGuard, AcessoGuard)
@Departamento("financeiro")
@Tela("financeiro.relatorios")
export class RelatoriosSalvosController {
  constructor(@Inject(RelatoriosSalvosService) private readonly servico: RelatoriosSalvosService) {}

  /** `?especie=relatorio|modelo`: cada espécie com o próprio teto; os modelos vêm sem resumo. */
  @Get()
  listar(@Query(new ZodValidationPipe(listarRelatoriosSalvosQuerySchema)) query: ListarRelatoriosSalvosQuery): Promise<ListarRelatoriosSalvosResposta> {
    return this.servico.listar(query.especie);
  }

  @Get(":id")
  obter(@Param("id", ParseUUIDPipe) id: string): Promise<RelatorioSalvo> {
    return this.servico.obter(id);
  }

  @Post()
  @HttpCode(201)
  @UseGuards(OriginCheckGuard, ThrottlerGuard)
  criar(@Body(new ZodValidationPipe(criarRelatorioSchema)) input: CriarRelatorio, @CurrentPrincipal() principal: AuthPrincipal): Promise<RelatorioSalvo> {
    return this.servico.criar(input, principal);
  }

  @Patch(":id")
  @UseGuards(OriginCheckGuard, ThrottlerGuard)
  editar(
    @Param("id", ParseUUIDPipe) id: string,
    @Body(new ZodValidationPipe(editarRelatorioSchema)) input: EditarRelatorio,
    @CurrentPrincipal() principal: AuthPrincipal,
  ): Promise<RelatorioSalvo> {
    return this.servico.editar(id, input, principal);
  }

  @Delete(":id")
  @HttpCode(204)
  @UseGuards(OriginCheckGuard, ThrottlerGuard)
  apagar(@Param("id", ParseUUIDPipe) id: string, @CurrentPrincipal() principal: AuthPrincipal): Promise<void> {
    return this.servico.apagar(id, principal);
  }
}
