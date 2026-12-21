import { Inject, Injectable } from "@nestjs/common";
import type { CompanyKey, ForecastGoal, ListForecastGoalsResponse, SetForecastGoalRequest } from "@plugga/shared";

import type { AuthPrincipal } from "../core/auth/auth.types";
import { MetaDaPrevisaoRepository } from "./meta-da-previsao.repository";

/**
 * Meta do trimestre de cada empresa, usada pela Previsão. Ler vale para quem alcança os pipelines;
 * definir é da gestão do CRM da empresa (a mesma regra de configurar pipelines) e fica na auditoria.
 */
@Injectable()
export class MetaDaPrevisaoService {
  constructor(@Inject(MetaDaPrevisaoRepository) private readonly repository: MetaDaPrevisaoRepository) {}

  list(principal: AuthPrincipal): Promise<ListForecastGoalsResponse> { return this.repository.list(principal); }
  set(companyId: CompanyKey, input: SetForecastGoalRequest, principal: AuthPrincipal): Promise<ForecastGoal> { return this.repository.set(companyId, input, principal); }
}
