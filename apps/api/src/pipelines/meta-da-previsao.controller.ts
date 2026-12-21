import { Body, Controller, Get, HttpCode, Inject, Param, Put, UseGuards } from "@nestjs/common";
import { ThrottlerGuard } from "@nestjs/throttler";
import {
  companyKeySchema,
  setForecastGoalRequestSchema,
  type CompanyKey,
  type ForecastGoal,
  type ListForecastGoalsResponse,
  type SetForecastGoalRequest,
} from "@plugga/shared";

import { ZodValidationPipe } from "../common/zod-validation.pipe";
import { Departamento, Recurso, Tela } from "../core/auth/acesso.decorator";
import { AcessoGuard } from "../core/auth/acesso.guard";
import type { AuthPrincipal } from "../core/auth/auth.types";
import { CurrentPrincipal } from "../core/auth/current-principal.decorator";
import { OriginCheckGuard } from "../core/auth/origin-check.guard";
import { SessionAuthGuard } from "../core/auth/session-auth.guard";
import { MetaDaPrevisaoService } from "./meta-da-previsao.service";

/** Meta do trimestre da Previsão, uma por empresa (sai a constante do código). */
@Controller("pipelines/meta-da-previsao")
@UseGuards(SessionAuthGuard, AcessoGuard)
@Departamento("crm")
@Tela("crm.pipelines")
@Recurso("crm.configuracao")
export class MetaDaPrevisaoController {
  constructor(@Inject(MetaDaPrevisaoService) private readonly service: MetaDaPrevisaoService) {}

  /** Uma entrada por empresa, com `quarterlyGoal` nulo enquanto a meta não foi definida. */
  @Get()
  list(@CurrentPrincipal() principal: AuthPrincipal): Promise<ListForecastGoalsResponse> {
    return this.service.list(principal);
  }

  /** Define a meta da empresa; `quarterlyGoal: null` a remove. Só a gestão do CRM da empresa. */
  @Put(":companyId")
  @HttpCode(200)
  @UseGuards(OriginCheckGuard, ThrottlerGuard)
  set(
    @Param("companyId", new ZodValidationPipe(companyKeySchema)) companyId: CompanyKey,
    @Body(new ZodValidationPipe(setForecastGoalRequestSchema)) input: SetForecastGoalRequest,
    @CurrentPrincipal() principal: AuthPrincipal,
  ): Promise<ForecastGoal> {
    return this.service.set(companyId, input, principal);
  }
}
