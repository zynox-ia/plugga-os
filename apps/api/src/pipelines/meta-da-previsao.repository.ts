import type { CompanyKey, ForecastGoal, ListForecastGoalsResponse, SetForecastGoalRequest } from "@plugga/shared";

import type { AuthPrincipal } from "../core/auth/auth.types";

export abstract class MetaDaPrevisaoRepository {
  abstract list(principal: AuthPrincipal): Promise<ListForecastGoalsResponse>;
  abstract set(companyId: CompanyKey, input: SetForecastGoalRequest, principal: AuthPrincipal): Promise<ForecastGoal>;
}
