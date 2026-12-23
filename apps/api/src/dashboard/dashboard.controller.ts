import { Controller, Get, Inject, UseGuards } from "@nestjs/common";
import type { Dashboard } from "@plugga/shared";

import { Authenticated } from "../core/auth/access.decorators";
import type { AuthPrincipal } from "../core/auth/auth.types";
import { CurrentPrincipal } from "../core/auth/current-principal.decorator";
import { SessionAuthGuard } from "../core/auth/session-auth.guard";
import { DashboardService } from "./dashboard.service";

/** Todo mundo abre o Dashboard; o que cada um recebe é decidido bloco a bloco pelo acesso. */
@Controller("dashboard")
@UseGuards(SessionAuthGuard)
@Authenticated()
export class DashboardController {
  constructor(@Inject(DashboardService) private readonly service: DashboardService) {}

  @Get()
  obter(@CurrentPrincipal() principal: AuthPrincipal): Promise<Dashboard> {
    return this.service.obter(principal);
  }
}
