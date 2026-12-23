import { Inject, Injectable } from "@nestjs/common";
import type {
  ArchiveDealRequest,
  DuplicateLeadQuery,
  DuplicateLeadResponse,
  BulkDealsRequest,
  ConvertLeadRequest,
  ConvertLeadResponse,
  CreateDealRequest,
  Deal,
  DealDetail,
  ListDealHistoryQuery,
  ListDealHistoryResponse,
  DealClientOptionsResponse,
  ListDealsQuery,
  ListDealsResponse,
  LoseDealRequest,
  MoveDealStageRequest,
  SetDealPriorityRequest,
  TransferDealRequest,
  UpdateLeadRequest,
  ReopenDealRequest,
  RestoreDealRequest,
  WinDealRequest,
} from "@plugga/shared";

import type { AuthPrincipal } from "../core/auth/auth.types";
import { NegociosRepository } from "./negocios.repository";

@Injectable()
export class NegociosService {
  constructor(@Inject(NegociosRepository) private readonly repository: NegociosRepository) {}

  get(id: string, principal: AuthPrincipal): Promise<DealDetail> { return this.repository.get(id, principal); }
  history(id: string, query: ListDealHistoryQuery, principal: AuthPrincipal): Promise<ListDealHistoryResponse> { return this.repository.history(id, query, principal); }
  list(query: ListDealsQuery, principal: AuthPrincipal): Promise<ListDealsResponse> { return this.repository.list(query, principal); }
  clientOptions(clientId: string, principal: AuthPrincipal): Promise<DealClientOptionsResponse> { return this.repository.clientOptions(clientId, principal); }
  create(input: CreateDealRequest, principal: AuthPrincipal): Promise<Deal> { return this.repository.create(input, principal); }
  update(id: string, input: UpdateLeadRequest, principal: AuthPrincipal): Promise<DealDetail> { return this.repository.update(id, input, principal); }
  convert(id: string, input: ConvertLeadRequest, principal: AuthPrincipal): Promise<ConvertLeadResponse> { return this.repository.convert(id, input, principal); }
  moveStage(id: string, input: MoveDealStageRequest, principal: AuthPrincipal): Promise<Deal> { return this.repository.moveStage(id, input, principal); }
  setPriority(id: string, input: SetDealPriorityRequest, principal: AuthPrincipal): Promise<Deal> { return this.repository.setPriority(id, input, principal); }
  win(id: string, input: WinDealRequest, principal: AuthPrincipal): Promise<Deal> { return this.repository.win(id, input, principal); }
  lose(id: string, input: LoseDealRequest, principal: AuthPrincipal): Promise<Deal> { return this.repository.lose(id, input, principal); }
  transfer(id: string, input: TransferDealRequest, principal: AuthPrincipal): Promise<Deal> { return this.repository.transfer(id, input, principal); }
  duplicates(query: DuplicateLeadQuery, principal: AuthPrincipal): Promise<DuplicateLeadResponse> { return this.repository.duplicates(query, principal); }
  archive(id: string, input: ArchiveDealRequest, principal: AuthPrincipal): Promise<Deal> { return this.repository.archive(id, input, principal); }
  restore(id: string, input: RestoreDealRequest, principal: AuthPrincipal): Promise<Deal> { return this.repository.restore(id, input, principal); }
  reopen(id: string, input: ReopenDealRequest, principal: AuthPrincipal): Promise<Deal> { return this.repository.reopen(id, input, principal); }
  duplicate(id: string, principal: AuthPrincipal): Promise<Deal> { return this.repository.duplicate(id, principal); }
  bulk(input: BulkDealsRequest, principal: AuthPrincipal): Promise<ListDealsResponse> { return this.repository.bulk(input, principal); }
}
