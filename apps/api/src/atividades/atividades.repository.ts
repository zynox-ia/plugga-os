import type {
  Activity, ActivityHistoryResponse, CancelActivityRequest, CompleteActivityRequest, CompleteActivityResponse, CreateActivitiesBatchRequest, CreateActivitiesBatchResponse, CreateActivityRequest,
  ListActivitiesQuery, ListActivitiesResponse, ListActivityHistoryQuery, ListStalledDealsQuery, ListStalledDealsResponse, UpdateActivityRequest,
} from "@plugga/shared";
import type { AuthPrincipal } from "../core/auth/auth.types";

export abstract class AtividadesRepository {
  abstract create(input: CreateActivityRequest, principal: AuthPrincipal): Promise<Activity>;
  abstract get(id: string, principal: AuthPrincipal): Promise<Activity>;
  abstract list(query: ListActivitiesQuery, principal: AuthPrincipal): Promise<ListActivitiesResponse>;
  abstract update(id: string, input: UpdateActivityRequest, principal: AuthPrincipal): Promise<Activity>;
  abstract complete(id: string, input: CompleteActivityRequest, principal: AuthPrincipal): Promise<CompleteActivityResponse>;
  abstract cancel(id: string, input: CancelActivityRequest, principal: AuthPrincipal): Promise<Activity>;
  abstract stalledDeals(query: ListStalledDealsQuery, principal: AuthPrincipal): Promise<ListStalledDealsResponse>;
  abstract createBatch(input: CreateActivitiesBatchRequest, principal: AuthPrincipal): Promise<CreateActivitiesBatchResponse>;
  abstract history(id: string, query: ListActivityHistoryQuery, principal: AuthPrincipal): Promise<ActivityHistoryResponse>;
}
