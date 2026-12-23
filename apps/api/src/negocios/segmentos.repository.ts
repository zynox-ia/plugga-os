import type { CreateLeadSegmentRequest, LeadSegment, ListLeadSegmentsResponse } from "@plugga/shared";

import type { AuthPrincipal } from "../core/auth/auth.types";

export abstract class SegmentosRepository {
  abstract list(principal: AuthPrincipal): Promise<ListLeadSegmentsResponse>;
  abstract create(input: CreateLeadSegmentRequest, principal: AuthPrincipal): Promise<LeadSegment>;
}
