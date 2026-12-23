import { Body, Controller, Get, HttpCode, Inject, Post, UseGuards } from "@nestjs/common";
import { ThrottlerGuard } from "@nestjs/throttler";
import { createLeadSegmentRequestSchema, type CreateLeadSegmentRequest, type LeadSegment, type ListLeadSegmentsResponse } from "@plugga/shared";

import { ZodValidationPipe } from "../common/zod-validation.pipe";
import { Departamento, Recurso, Tela } from "../core/auth/acesso.decorator";
import { AcessoGuard } from "../core/auth/acesso.guard";
import type { AuthPrincipal } from "../core/auth/auth.types";
import { CurrentPrincipal } from "../core/auth/current-principal.decorator";
import { OriginCheckGuard } from "../core/auth/origin-check.guard";
import { SessionAuthGuard } from "../core/auth/session-auth.guard";
import { SegmentosService } from "./segmentos.service";

/**
 * Catálogo de segmentos do lead. Precisa vir ANTES de `DetalhesNegocioController` no módulo, senão
 * `GET /leads/:id` capturaria "segmentos".
 */
@Controller("leads/segmentos")
@UseGuards(SessionAuthGuard, AcessoGuard)
@Departamento("crm")
@Tela("crm.pipelines")
export class SegmentosController {
  constructor(@Inject(SegmentosService) private readonly service: SegmentosService) {}

  @Get()
  list(@CurrentPrincipal() principal: AuthPrincipal): Promise<ListLeadSegmentsResponse> {
    return this.service.list(principal);
  }

  /** Só a gestão do CRM. Nome repetido (sem diferenciar maiúsculas) responde 409. */
  @Post()
  @Recurso("crm.configuracao")
  @HttpCode(201)
  @UseGuards(OriginCheckGuard, ThrottlerGuard)
  create(@Body(new ZodValidationPipe(createLeadSegmentRequestSchema)) input: CreateLeadSegmentRequest, @CurrentPrincipal() principal: AuthPrincipal): Promise<LeadSegment> {
    return this.service.create(input, principal);
  }
}
