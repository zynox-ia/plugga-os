import { Inject, Injectable } from "@nestjs/common";
import type { CreateLeadSegmentRequest, LeadSegment, ListLeadSegmentsResponse } from "@plugga/shared";

import type { AuthPrincipal } from "../core/auth/auth.types";
import { SegmentosRepository } from "./segmentos.repository";

@Injectable()
export class SegmentosService {
  constructor(@Inject(SegmentosRepository) private readonly repository: SegmentosRepository) {}

  list(principal: AuthPrincipal): Promise<ListLeadSegmentsResponse> { return this.repository.list(principal); }
  create(input: CreateLeadSegmentRequest, principal: AuthPrincipal): Promise<LeadSegment> { return this.repository.create(input, principal); }
}
