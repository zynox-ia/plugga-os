import { Inject, Injectable } from "@nestjs/common";
import type { CriarVisitaSolar } from "@plugga/shared";
import type { AuthPrincipal } from "../core/auth/auth.types";
import { VisitaSolarRepository } from "./visita-solar.repository";

@Injectable()
export class VisitaSolarService {
  constructor(@Inject(VisitaSolarRepository) private readonly repository: VisitaSolarRepository) {}
  tecnicos(principal: AuthPrincipal) { return this.repository.tecnicos(principal); }
  criar(dealId: string, input: CriarVisitaSolar, principal: AuthPrincipal) { return this.repository.criar(dealId, input, principal); }
}
