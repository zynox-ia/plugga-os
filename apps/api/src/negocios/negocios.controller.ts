import { Body, Controller, Get, HttpCode, Inject, Param, ParseUUIDPipe, Patch, Post, Query, UseGuards } from "@nestjs/common";
import { ThrottlerGuard } from "@nestjs/throttler";
import {
  archiveDealRequestSchema,
  bulkDealsRequestSchema,
  convertLeadRequestSchema,
  createDealRequestSchema,
  duplicateLeadQuerySchema,
  duplicateDealRequestSchema,
  listDealsQuerySchema,
  loseDealRequestSchema,
  moveDealStageRequestSchema,
  reopenDealRequestSchema,
  restoreDealRequestSchema,
  setDealPriorityRequestSchema,
  transferDealRequestSchema,
  winDealRequestSchema,
  type ArchiveDealRequest,
  type BulkDealsRequest,
  type ConvertLeadRequest,
  type ConvertLeadResponse,
  type CreateDealRequest,
  type DuplicateDealRequest,
  type DuplicateLeadQuery,
  type DuplicateLeadResponse,
  type Deal,
  type DealClientOptionsResponse,
  type ListDealsQuery,
  type ListDealsResponse,
  type LoseDealRequest,
  type MoveDealStageRequest,
  type ReopenDealRequest,
  type RestoreDealRequest,
  type SetDealPriorityRequest,
  type TransferDealRequest,
  type WinDealRequest,
} from "@plugga/shared";

import { ZodValidationPipe } from "../common/zod-validation.pipe";
import type { AuthPrincipal } from "../core/auth/auth.types";
import { CurrentPrincipal } from "../core/auth/current-principal.decorator";
import { OriginCheckGuard } from "../core/auth/origin-check.guard";
import { Acao, Departamento, Tela } from "../core/auth/acesso.decorator";
import { AcessoGuard } from "../core/auth/acesso.guard";
import { SessionAuthGuard } from "../core/auth/session-auth.guard";
import { NegociosService } from "./negocios.service";

/**
 * Leads no quadro do pipeline (PLU-271). A tela concede acesso aos seus leads,
 * sem limitar pelo responsável. Lead tem dados
 * próprios; só vira cliente por conversão (manual, ao ganhar ou ao transferir).
 */
@Controller("leads")
@UseGuards(SessionAuthGuard, AcessoGuard)
@Departamento("crm")
@Tela("crm.pipelines")
export class NegociosController {
  constructor(@Inject(NegociosService) private readonly service: NegociosService) {}

  @Get()
  list(@Query(new ZodValidationPipe(listDealsQuerySchema)) query: ListDealsQuery, @CurrentPrincipal() principal: AuthPrincipal): Promise<ListDealsResponse> {
    return this.service.list(query, principal);
  }

  /** Aviso de possível duplicidade ao criar lead: negócios com o mesmo e-mail, telefone ou CPF/CNPJ. Nunca bloqueia. */
  @Get("duplicidade")
  duplicates(@Query(new ZodValidationPipe(duplicateLeadQuerySchema)) query: DuplicateLeadQuery, @CurrentPrincipal() principal: AuthPrincipal): Promise<DuplicateLeadResponse> {
    return this.service.duplicates(query, principal);
  }

  /** Contatos do cliente já vinculado, para o formulário do negócio. */
  @Get("clientes/:clientId/opcoes")
  @Tela("crm.clientes")
  clientOptions(@Param("clientId", ParseUUIDPipe) clientId: string, @CurrentPrincipal() principal: AuthPrincipal): Promise<DealClientOptionsResponse> {
    return this.service.clientOptions(clientId, principal);
  }

  @Post()
  @HttpCode(201)
  @UseGuards(OriginCheckGuard, ThrottlerGuard)
  create(@Body(new ZodValidationPipe(createDealRequestSchema)) input: CreateDealRequest, @CurrentPrincipal() principal: AuthPrincipal): Promise<Deal> {
    return this.service.create(input, principal);
  }

  @Post("lote")
  @Acao("editar")
  @HttpCode(200)
  @UseGuards(OriginCheckGuard, ThrottlerGuard)
  bulk(@Body(new ZodValidationPipe(bulkDealsRequestSchema)) input: BulkDealsRequest, @CurrentPrincipal() principal: AuthPrincipal): Promise<ListDealsResponse> {
    return this.service.bulk(input, principal);
  }

  /** Vincula a um cliente já cadastrado (documento igual ou escolha explícita) ou cria um novo. Idempotente. */
  @Post(":id/converter")
  @HttpCode(200)
  @UseGuards(OriginCheckGuard, ThrottlerGuard)
  convert(
    @Param("id", ParseUUIDPipe) id: string,
    @Body(new ZodValidationPipe(convertLeadRequestSchema)) input: ConvertLeadRequest,
    @CurrentPrincipal() principal: AuthPrincipal,
  ): Promise<ConvertLeadResponse> {
    return this.service.convert(id, input, principal);
  }

  @Post(":id/etapa")
  @HttpCode(200)
  @UseGuards(OriginCheckGuard, ThrottlerGuard)
  moveStage(
    @Param("id", ParseUUIDPipe) id: string,
    @Body(new ZodValidationPipe(moveDealStageRequestSchema)) input: MoveDealStageRequest,
    @CurrentPrincipal() principal: AuthPrincipal,
  ): Promise<Deal> {
    return this.service.moveStage(id, input, principal);
  }

  @Post(":id/ganho")
  @HttpCode(200)
  @UseGuards(OriginCheckGuard, ThrottlerGuard)
  win(
    @Param("id", ParseUUIDPipe) id: string,
    @Body(new ZodValidationPipe(winDealRequestSchema)) input: WinDealRequest,
    @CurrentPrincipal() principal: AuthPrincipal,
  ): Promise<Deal> {
    return this.service.win(id, input, principal);
  }

  @Patch(":id/prioridade")
  @UseGuards(OriginCheckGuard, ThrottlerGuard)
  setPriority(@Param("id", ParseUUIDPipe) id: string, @Body(new ZodValidationPipe(setDealPriorityRequestSchema)) input: SetDealPriorityRequest, @CurrentPrincipal() principal: AuthPrincipal): Promise<Deal> {
    return this.service.setPriority(id, input, principal);
  }

  @Post(":id/perda")
  @HttpCode(200)
  @UseGuards(OriginCheckGuard, ThrottlerGuard)
  lose(@Param("id", ParseUUIDPipe) id: string, @Body(new ZodValidationPipe(loseDealRequestSchema)) input: LoseDealRequest, @CurrentPrincipal() principal: AuthPrincipal): Promise<Deal> {
    return this.service.lose(id, input, principal);
  }

  @Post(":id/transferencia")
  @HttpCode(200)
  @UseGuards(OriginCheckGuard, ThrottlerGuard)
  transfer(
    @Param("id", ParseUUIDPipe) id: string,
    @Body(new ZodValidationPipe(transferDealRequestSchema)) input: TransferDealRequest,
    @CurrentPrincipal() principal: AuthPrincipal,
  ): Promise<Deal> {
    return this.service.transfer(id, input, principal);
  }

  /** Tira o negócio do quadro sem apagar nada; ganho e perdido também podem ser arquivados. */
  @Post(":id/arquivar")
  @Acao("excluir")
  @HttpCode(200)
  @UseGuards(OriginCheckGuard, ThrottlerGuard)
  archive(@Param("id", ParseUUIDPipe) id: string, @Body(new ZodValidationPipe(archiveDealRequestSchema)) input: ArchiveDealRequest, @CurrentPrincipal() principal: AuthPrincipal): Promise<Deal> {
    return this.service.archive(id, input, principal);
  }

  /** Devolve o negócio arquivado à mesma etapa e posição. */
  @Post(":id/restaurar")
  @HttpCode(200)
  @UseGuards(OriginCheckGuard, ThrottlerGuard)
  restore(@Param("id", ParseUUIDPipe) id: string, @Body(new ZodValidationPipe(restoreDealRequestSchema)) input: RestoreDealRequest, @CurrentPrincipal() principal: AuthPrincipal): Promise<Deal> {
    return this.service.restore(id, input, principal);
  }

  /** Devolve ao quadro um negócio ganho ou perdido, na etapa em que foi encerrado ou na escolhida. */
  @Post(":id/reabertura")
  @HttpCode(200)
  @UseGuards(OriginCheckGuard, ThrottlerGuard)
  reopen(@Param("id", ParseUUIDPipe) id: string, @Body(new ZodValidationPipe(reopenDealRequestSchema)) input: ReopenDealRequest, @CurrentPrincipal() principal: AuthPrincipal): Promise<Deal> {
    return this.service.reopen(id, input, principal);
  }

  /** Cria um negócio novo e aberto com os dados deste, sem atividades, documentos nem histórico. */
  @Post(":id/duplicar")
  @Acao("criar")
  @HttpCode(201)
  @UseGuards(OriginCheckGuard, ThrottlerGuard)
  duplicate(@Param("id", ParseUUIDPipe) id: string, @Body(new ZodValidationPipe(duplicateDealRequestSchema)) _input: DuplicateDealRequest, @CurrentPrincipal() principal: AuthPrincipal): Promise<Deal> {
    return this.service.duplicate(id, principal);
  }
}
