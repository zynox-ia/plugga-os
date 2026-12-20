import type { Deal, DealTransitionOrigin, ListDealsResponse, ReopenDealRequest } from "@plugga/shared";

import { enviar, type RespostaDeEnvio } from "./clientes";

/**
 * Arquivar, restaurar e duplicar negócio (API: POST /leads/:id/arquivar | restaurar | duplicar).
 * Arquivar tira o negócio do quadro sem apagar histórico; restaurar o devolve à mesma etapa;
 * duplicar cria um negócio novo e aberto, sem atividades nem documentos, com quem duplica como responsável.
 * `version` é opcional: sem ela a API não confere se o negócio mudou desde a leitura.
 */
export const arquivarNegocio = (id: string, opcoes: { version?: number; origin?: DealTransitionOrigin } = {}): Promise<RespostaDeEnvio<Deal>> =>
  enviar<Deal>(`/api/leads/${id}/arquivar`, "POST", opcoes);

export const restaurarNegocio = (id: string, opcoes: { version?: number; origin?: DealTransitionOrigin } = {}): Promise<RespostaDeEnvio<Deal>> =>
  enviar<Deal>(`/api/leads/${id}/restaurar`, "POST", opcoes);

export const duplicarNegocio = (id: string): Promise<RespostaDeEnvio<Deal>> => enviar<Deal>(`/api/leads/${id}/duplicar`, "POST", {});

/**
 * Reabrir negócio ganho ou perdido (API: POST /leads/:id/reabertura). Sem `stageId` volta à etapa em que
 * foi encerrado; sem `ownerId` mantém o responsável. `note` é o motivo da reabertura. A perda é desfeita.
 */
export const reabrirNegocio = (id: string, pedido: ReopenDealRequest = {}): Promise<RespostaDeEnvio<Deal>> =>
  enviar<Deal>(`/api/leads/${id}/reabertura`, "POST", pedido);

/** Só os arquivados do pipeline, em qualquer situação (aberto, ganho ou perdido). A lista normal não os traz. */
export async function listarNegociosArquivados(pipelineId: string): Promise<RespostaDeEnvio<ListDealsResponse>> {
  return enviar<ListDealsResponse>(`/api/leads?${new URLSearchParams({ pipelineId, status: "all", archived: "only" }).toString()}`, "GET");
}
