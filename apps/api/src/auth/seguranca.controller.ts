import { Body, Controller, Get, Header, Inject, Put, UseGuards } from "@nestjs/common";
import { ThrottlerGuard } from "@nestjs/throttler";
import { politicaDeDuasEtapasSchema, type PoliticaDeDuasEtapas, type SegurancaDaConta } from "@plugga/shared";

import { ZodValidationPipe } from "../common/zod-validation.pipe";
import { Authenticated } from "../core/auth/access.decorators";
import type { AuthPrincipal } from "../core/auth/auth.types";
import { CurrentPrincipal } from "../core/auth/current-principal.decorator";
import { OriginCheckGuard } from "../core/auth/origin-check.guard";
import { SessionAuthGuard } from "../core/auth/session-auth.guard";
import { SegurancaService } from "./seguranca.service";

@Controller("auth/seguranca")
@Authenticated()
@UseGuards(SessionAuthGuard)
export class SegurancaController {
  constructor(@Inject(SegurancaService) private readonly service: SegurancaService) {}

  @Get()
  @Header("Cache-Control", "no-store")
  ler(@CurrentPrincipal() principal: AuthPrincipal): Promise<SegurancaDaConta> {
    return this.service.ler(principal);
  }

  /** Só admin e desenvolvedor: a regra está no serviço. */
  @Put("politica")
  @Header("Cache-Control", "no-store")
  @UseGuards(OriginCheckGuard, ThrottlerGuard)
  gravarPolitica(@CurrentPrincipal() principal: AuthPrincipal, @Body(new ZodValidationPipe(politicaDeDuasEtapasSchema)) politica: PoliticaDeDuasEtapas): Promise<SegurancaDaConta> {
    return this.service.gravarPolitica(principal, politica);
  }
}
