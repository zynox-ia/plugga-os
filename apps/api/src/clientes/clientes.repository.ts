import type {
  ClientContactInput,
  ClientDealsResponse,
  ClientDetail,
  ClientDocumentsResponse,
  ClientHistoryResponse,
  ClientDuplicateCandidatesResponse,
  ClientNote,
  ClientOwnersResponse,
  ClientSelectionQuery,
  ClientSelectionResponse,
  CreateClientNoteRequest,
  CreateClientRequest,
  CreateClientResponse,
  DuplicateCandidatesQuery,
  InactivateClientRequest,
  ListClientsQuery,
  ListClientNotesResponse,
  ListClientsResponse,
  UpdateClientContactRequest,
  UpdateClientRequest,
} from "@plugga/shared";

import type { AuthPrincipal } from "../core/auth/auth.types";

export abstract class ClientesRepository {
  abstract list(query: ListClientsQuery, principal: AuthPrincipal): Promise<ListClientsResponse>;
  abstract selecaoNegocio(query: ClientSelectionQuery, principal: AuthPrincipal): Promise<ClientSelectionResponse>;
  abstract get(id: string, principal: AuthPrincipal): Promise<ClientDetail>;
  abstract deals(id: string, principal: AuthPrincipal): Promise<ClientDealsResponse>;
  abstract documents(clientId: string, principal: AuthPrincipal): Promise<ClientDocumentsResponse>;
  abstract history(clientId: string, principal: AuthPrincipal): Promise<ClientHistoryResponse>;
  abstract listNotes(clientId: string, principal: AuthPrincipal): Promise<ListClientNotesResponse>;
  abstract addNote(clientId: string, input: CreateClientNoteRequest, principal: AuthPrincipal): Promise<ClientNote>;
  abstract create(input: CreateClientRequest, principal: AuthPrincipal): Promise<CreateClientResponse>;
  abstract update(id: string, input: UpdateClientRequest, principal: AuthPrincipal): Promise<ClientDetail>;
  abstract activate(id: string, principal: AuthPrincipal): Promise<ClientDetail>;
  abstract inactivate(id: string, input: InactivateClientRequest, principal: AuthPrincipal): Promise<ClientDetail>;
  abstract duplicateCandidates(query: DuplicateCandidatesQuery, principal: AuthPrincipal): Promise<ClientDuplicateCandidatesResponse>;
  abstract owners(principal: AuthPrincipal): Promise<ClientOwnersResponse>;
  abstract addContact(clientId: string, input: ClientContactInput, principal: AuthPrincipal): Promise<ClientDetail>;
  abstract updateContact(clientId: string, contactId: string, input: UpdateClientContactRequest, principal: AuthPrincipal): Promise<ClientDetail>;
  abstract removeContact(clientId: string, contactId: string, principal: AuthPrincipal): Promise<ClientDetail>;
}
