import { Body, Controller, Delete, Get, HttpCode, Inject, Param, ParseUUIDPipe, Patch, Post, Query, UseGuards } from "@nestjs/common";
import { ThrottlerGuard } from "@nestjs/throttler";
import {
  clientContactInputSchema,
  clientSelectionQuerySchema,
  type ClientSelectionQuery,
  type ClientSelectionResponse,
  createClientNoteRequestSchema,
  createClientRequestSchema,
  duplicateCandidatesQuerySchema,
  inactivateClientRequestSchema,
  listClientsQuerySchema,
  updateClientContactRequestSchema,
  updateClientRequestSchema,
  type ClientContactInput,
  type ClientDealsResponse,
  type ClientDetail,
  type ClientDocumentsResponse,
  type ClientHistoryResponse,
  type ClientNote,
  type ClientDuplicateCandidatesResponse,
  type ClientOwnersResponse,
  type CreateClientNoteRequest,
  type CreateClientRequest,
  type CreateClientResponse,
  type DuplicateCandidatesQuery,
  type InactivateClientRequest,
  type ListClientNotesResponse,
  type ListClientsQuery,
  type ListClientsResponse,
  type UpdateClientContactRequest,
  type UpdateClientRequest,
} from "@plugga/shared";

import { ZodValidationPipe } from "../common/zod-validation.pipe";
import type { AuthPrincipal } from "../core/auth/auth.types";
import { CurrentPrincipal } from "../core/auth/current-principal.decorator";
import { SessionAuthGuard } from "../core/auth/session-auth.guard";
import { OriginCheckGuard } from "../core/auth/origin-check.guard";
import { Acao, Departamento, Tela } from "../core/auth/acesso.decorator";
import { AcessoGuard } from "../core/auth/acesso.guard";
import { ClientesService } from "./clientes.service";

/**
 * Cadastro único de clientes (PLU-268). Leitura para quem trabalha com clientes
 * em qualquer empresa (ADR-0013: o cadastro não tem empresa dona). O cadastro
 * completo exige a tela Clientes; uma tela relacionada não concede essa leitura.
 */
@Controller("clientes")
@UseGuards(SessionAuthGuard, AcessoGuard)
@Departamento("crm")
@Tela("crm.clientes")
export class ClientesController {
  constructor(@Inject(ClientesService) private readonly service: ClientesService) {}

  @Get()
  list(@Query(new ZodValidationPipe(listClientsQuerySchema)) query: ListClientsQuery, @CurrentPrincipal() principal: AuthPrincipal): Promise<ListClientsResponse> {
    return this.service.list(query, principal);
  }

  @Get("duplicates")
  duplicateCandidates(@Query(new ZodValidationPipe(duplicateCandidatesQuerySchema)) query: DuplicateCandidatesQuery, @CurrentPrincipal() principal: AuthPrincipal): Promise<ClientDuplicateCandidatesResponse> {
    return this.service.duplicateCandidates(query, principal);
  }

  /** Quem pode ser responsável por um cliente: só id e nome. Antes de `:id`, que validaria "responsaveis" como UUID. */
  @Get("responsaveis")
  @Tela("crm.clientes")
  owners(@CurrentPrincipal() principal: AuthPrincipal): Promise<ClientOwnersResponse> {
    return this.service.owners(principal);
  }

  /** Seleção do negócio: entrega só o resumo necessário, sem abrir o cadastro completo. */
  @Get("selecao-negocio")
  @Departamento("crm")
  @Tela("crm.clientes")
  selecaoNegocio(@Query(new ZodValidationPipe(clientSelectionQuerySchema)) query: ClientSelectionQuery, @CurrentPrincipal() principal: AuthPrincipal): Promise<ClientSelectionResponse> {
    return this.service.selecaoNegocio(query, principal);
  }

  @Get(":id")
  get(@Param("id", ParseUUIDPipe) id: string, @CurrentPrincipal() principal: AuthPrincipal): Promise<ClientDetail> {
    return this.service.get(id, principal);
  }

  /** Negócios do cliente (só leitura, filtrados no banco por cliente): alimenta as abas Projetos e Propostas da ficha. */
  @Get(":id/negocios")
  deals(@Param("id", ParseUUIDPipe) id: string, @CurrentPrincipal() principal: AuthPrincipal): Promise<ClientDealsResponse> {
    return this.service.deals(id, principal);
  }

  /** Linha do tempo do cliente (item 54): contratos, propostas e atividades, do mais recente ao mais antigo. */
  @Get(":id/historico")
  history(@Param("id", ParseUUIDPipe) id: string, @CurrentPrincipal() principal: AuthPrincipal): Promise<ClientHistoryResponse> {
    return this.service.history(id, principal);
  }

  /** Documentos não arquivados de todos os negócios do cliente (aba Documentos da ficha). */
  @Get(":id/documentos")
  documents(@Param("id", ParseUUIDPipe) id: string, @CurrentPrincipal() principal: AuthPrincipal): Promise<ClientDocumentsResponse> {
    return this.service.documents(id, principal);
  }

  /** Anotações do cliente (item 55): só leitura e criação, com autor e data. As 200 mais recentes. */
  @Get(":id/anotacoes")
  notes(@Param("id", ParseUUIDPipe) id: string, @CurrentPrincipal() principal: AuthPrincipal): Promise<ListClientNotesResponse> {
    return this.service.listNotes(id, principal);
  }

  @Post(":id/anotacoes")
  @HttpCode(201)
  @UseGuards(OriginCheckGuard, ThrottlerGuard)
  @Departamento("crm")
  @Tela("crm.clientes")
  addNote(@Param("id", ParseUUIDPipe) id: string, @Body(new ZodValidationPipe(createClientNoteRequestSchema)) input: CreateClientNoteRequest, @CurrentPrincipal() principal: AuthPrincipal): Promise<ClientNote> {
    return this.service.addNote(id, input, principal);
  }

  @Post()
  @HttpCode(201)
  @UseGuards(OriginCheckGuard, ThrottlerGuard)
  @Departamento("crm")
  @Tela("crm.clientes")
  create(@Body(new ZodValidationPipe(createClientRequestSchema)) input: CreateClientRequest, @CurrentPrincipal() principal: AuthPrincipal): Promise<CreateClientResponse> {
    return this.service.create(input, principal);
  }

  @Patch(":id")
  @HttpCode(200)
  @UseGuards(OriginCheckGuard, ThrottlerGuard)
  @Departamento("crm")
  @Tela("crm.clientes")
  update(@Param("id", ParseUUIDPipe) id: string, @Body(new ZodValidationPipe(updateClientRequestSchema)) input: UpdateClientRequest, @CurrentPrincipal() principal: AuthPrincipal): Promise<ClientDetail> {
    return this.service.update(id, input, principal);
  }

  @Post(":id/activate")
  @HttpCode(200)
  @UseGuards(OriginCheckGuard, ThrottlerGuard)
  @Departamento("crm")
  @Tela("crm.clientes")
  activate(@Param("id", ParseUUIDPipe) id: string, @CurrentPrincipal() principal: AuthPrincipal): Promise<ClientDetail> {
    return this.service.activate(id, principal);
  }

  @Post(":id/inactivate")
  @HttpCode(200)
  @UseGuards(OriginCheckGuard, ThrottlerGuard)
  @Departamento("crm")
  @Tela("crm.clientes")
  inactivate(@Param("id", ParseUUIDPipe) id: string, @Body(new ZodValidationPipe(inactivateClientRequestSchema)) input: InactivateClientRequest, @CurrentPrincipal() principal: AuthPrincipal): Promise<ClientDetail> {
    return this.service.inactivate(id, input, principal);
  }

  @Post(":id/contatos")
  @HttpCode(201)
  @UseGuards(OriginCheckGuard, ThrottlerGuard)
  @Departamento("crm")
  @Tela("crm.clientes")
  addContact(@Param("id", ParseUUIDPipe) id: string, @Body(new ZodValidationPipe(clientContactInputSchema)) input: ClientContactInput, @CurrentPrincipal() principal: AuthPrincipal): Promise<ClientDetail> {
    return this.service.addContact(id, input, principal);
  }

  @Patch(":id/contatos/:contatoId")
  @HttpCode(200)
  @UseGuards(OriginCheckGuard, ThrottlerGuard)
  @Departamento("crm")
  @Tela("crm.clientes")
  updateContact(
    @Param("id", ParseUUIDPipe) id: string,
    @Param("contatoId", ParseUUIDPipe) contatoId: string,
    @Body(new ZodValidationPipe(updateClientContactRequestSchema)) input: UpdateClientContactRequest,
    @CurrentPrincipal() principal: AuthPrincipal,
  ): Promise<ClientDetail> {
    return this.service.updateContact(id, contatoId, input, principal);
  }

  @Delete(":id/contatos/:contatoId")
  @Acao("editar")
  @HttpCode(200)
  @UseGuards(OriginCheckGuard, ThrottlerGuard)
  @Departamento("crm")
  @Tela("crm.clientes")
  removeContact(@Param("id", ParseUUIDPipe) id: string, @Param("contatoId", ParseUUIDPipe) contatoId: string, @CurrentPrincipal() principal: AuthPrincipal): Promise<ClientDetail> {
    return this.service.removeContact(id, contatoId, principal);
  }
}
