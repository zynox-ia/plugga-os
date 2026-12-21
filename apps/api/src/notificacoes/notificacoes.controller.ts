import { Body, Controller, Get, Header, HttpCode, Inject, Post, Put, UseGuards } from "@nestjs/common";
import { ThrottlerGuard } from "@nestjs/throttler";
import {
  edicaoDePreferenciasSchema, marcarLidasSchema,
  type CaixaDeNotificacoes, type EdicaoDePreferencias, type MarcarLidas, type PreferenciasDeNotificacao,
} from "@plugga/shared";

import { ZodValidationPipe } from "../common/zod-validation.pipe";
import { Authenticated } from "../core/auth/access.decorators";
import type { AuthPrincipal } from "../core/auth/auth.types";
import { CurrentPrincipal } from "../core/auth/current-principal.decorator";
import { OriginCheckGuard } from "../core/auth/origin-check.guard";
import { SessionAuthGuard } from "../core/auth/session-auth.guard";
import { NotificacoesService } from "./notificacoes.service";

/** O sino e as preferências de quem está logado. Nenhuma rota aceita o id de outra pessoa. */
@Controller("notificacoes")
@Authenticated()
@UseGuards(SessionAuthGuard)
export class NotificacoesController {
  constructor(@Inject(NotificacoesService) private readonly service: NotificacoesService) {}

  @Get()
  @Header("Cache-Control", "no-store")
  caixa(@CurrentPrincipal() principal: AuthPrincipal): Promise<CaixaDeNotificacoes> {
    return this.service.caixa(principal);
  }

  @Post("lidas")
  @HttpCode(200)
  @UseGuards(OriginCheckGuard, ThrottlerGuard)
  marcarLidas(@CurrentPrincipal() principal: AuthPrincipal, @Body(new ZodValidationPipe(marcarLidasSchema)) dados: MarcarLidas): Promise<CaixaDeNotificacoes> {
    return this.service.marcarLidas(principal, dados);
  }

  @Get("preferencias")
  @Header("Cache-Control", "no-store")
  preferencias(@CurrentPrincipal() principal: AuthPrincipal): Promise<PreferenciasDeNotificacao> {
    return this.service.preferencias(principal);
  }

  @Put("preferencias")
  @UseGuards(OriginCheckGuard, ThrottlerGuard)
  gravar(@CurrentPrincipal() principal: AuthPrincipal, @Body(new ZodValidationPipe(edicaoDePreferenciasSchema)) dados: EdicaoDePreferencias): Promise<PreferenciasDeNotificacao> {
    return this.service.gravar(principal, dados);
  }
}
