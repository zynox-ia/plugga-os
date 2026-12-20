import { tecnicosVisitaSolarSchema, visitaSolarCriadaSchema, type CriarVisitaSolar } from "@plugga/shared";
import { lerErro } from "./clientes.ts";

export class FalhaVisita extends Error {
  readonly incerta: boolean;
  constructor(mensagem: string, incerta: boolean) { super(mensagem); this.incerta = incerta; }
}

export async function carregarTecnicosVisita(signal?: AbortSignal) {
  const resposta = await fetch("/api/processo-solar/tecnicos-visita", { signal, cache: "no-store" });
  const corpo: unknown = await resposta.json();
  if (!resposta.ok) throw new Error(lerErro(corpo, "Não foi possível carregar a equipe.").mensagem);
  const validado = tecnicosVisitaSolarSchema.safeParse(corpo);
  if (!validado.success) throw new Error("Resposta incompleta ao carregar a equipe.");
  return validado.data.tecnicos;
}

/** Repetir o mesmo requestId com os mesmos dados é seguro mesmo após falha de rede. */
export async function solicitarVisitaSolar(dealId: string, dados: CriarVisitaSolar) {
  let resposta: Response;
  try {
    resposta = await fetch(`/api/leads/${dealId}/visitas-solares`, {
      method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(dados),
    });
  } catch { throw new FalhaVisita("Não foi possível confirmar a solicitação. Tente novamente com os mesmos dados.", true); }
  let corpo: unknown;
  try { corpo = await resposta.json(); }
  catch { throw new FalhaVisita("Não foi possível confirmar a solicitação. Tente novamente com os mesmos dados.", true); }
  if (!resposta.ok) throw new FalhaVisita(lerErro(corpo, "Não foi possível solicitar a visita.").mensagem, resposta.status >= 500);
  const validado = visitaSolarCriadaSchema.safeParse(corpo);
  if (!validado.success || validado.data.dealId !== dealId) throw new FalhaVisita("Não foi possível confirmar a visita. Tente novamente com os mesmos dados.", true);
  return validado.data;
}
