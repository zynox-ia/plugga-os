import type { ClientDuplicateCandidate, SolarPendency } from "@plugga/shared";
import type { ErroDoFormulario } from "./clientes.ts";

/** "Criar cliente" recusado porque o documento já tem cadastro: o cliente a oferecer no passo "Vincular". */
export function clientesDoMesmoDocumento(erro: ErroDoFormulario): ClientDuplicateCandidate[] {
  return erro.candidatos?.filter((candidato) => candidato.matchedOn.includes("document")) ?? [];
}

/**
 * A segunda linha do cliente no passo "Vincular". O dono do documento (a recusa não traz o documento dele,
 * que é o do próprio lead) nunca aparece como "Sem documento".
 */
export function detalheDoCandidato(c: {
  city: string | null; primaryContactName?: string | null; documentDisplay?: string | null; matchedOn?: readonly string[];
}): string {
  if (c.matchedOn?.includes("document")) return [c.documentDisplay ?? "Mesmo documento do lead", c.city].filter(Boolean).join(" · ");
  return [c.primaryContactName, c.city].filter(Boolean).join(" · ") || c.documentDisplay || "Sem documento";
}

/** A mensagem da pendência que o servidor já sabe que barra o Ganho (etapa de Visita), ou null. */
export function bloqueioDoGanho(pendencias: readonly SolarPendency[]): string | null {
  return pendencias.find((pendencia) => pendencia.code === "visita.vistoria")?.message ?? null;
}

/** Só pipeline com processo tem tarefa a retomar no retorno. */
export function descricaoDoRetorno(comProcesso: boolean): string {
  return comProcesso
    ? "A tarefa original será retomada\ncom seu histórico e evidências."
    : "O negócio volta à etapa escolhida\ne o motivo fica no histórico.";
}
