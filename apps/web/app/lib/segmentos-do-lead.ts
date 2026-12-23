import type { LeadSegment, ListLeadSegmentsResponse } from "@plugga/shared";

import { enviar, type RespostaDeEnvio } from "./clientes";

/**
 * Catálogo de segmentos do lead (API: GET e POST /leads/segmentos). Não há lista padrão: vem vazio até a
 * gestão cadastrar. O lead continua gravando o nome escolhido em `mainInterest`, como texto.
 */
export const listarSegmentosDoLead = (): Promise<RespostaDeEnvio<ListLeadSegmentsResponse>> =>
  enviar<ListLeadSegmentsResponse>("/api/leads/segmentos", "GET");

/** Só a gestão do CRM; nome já cadastrado (sem diferenciar maiúsculas) volta como erro. */
export const cadastrarSegmentoDoLead = (name: string): Promise<RespostaDeEnvio<LeadSegment>> =>
  enviar<LeadSegment>("/api/leads/segmentos", "POST", { name });
