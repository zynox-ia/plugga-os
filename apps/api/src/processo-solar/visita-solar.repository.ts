import type { CriarVisitaSolar, VisitaSolarCriada } from "@plugga/shared";
import type { AuthPrincipal } from "../core/auth/auth.types";

export abstract class VisitaSolarRepository {
  abstract tecnicos(principal: AuthPrincipal): Promise<{ tecnicos: { id: string; nome: string }[] }>;
  abstract criar(dealId: string, input: CriarVisitaSolar, principal: AuthPrincipal): Promise<VisitaSolarCriada>;
}
