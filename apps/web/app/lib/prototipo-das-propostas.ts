/**
 * Propostas de energia solar (PLU-315), protótipo visual: a tela existe só no
 * desenvolvimento (o localhost do André) e nos testes unitários, com dados de
 * exemplo, para o André aprovar o desenho antes do cadastro real (modelo, API e
 * banco). O mesmo critério do protótipo das Notas fiscais (PLU-361).
 *
 * Não tem variável que o ligue: nenhum build de produção o abre (o `next build`
 * roda com `NODE_ENV` `production`). Fechado, o item do menu fica em breve e a
 * rota responde 404. Sem `NODE_ENV` conhecido, fica fechado (falha fechada).
 */
export type AmbienteDoPrototipo = { NODE_ENV?: string };

export const ROTA_DAS_PROPOSTAS = "/comercial/propostas";

export function prototipoDasPropostas(ambiente: AmbienteDoPrototipo = { NODE_ENV: process.env.NODE_ENV }): boolean {
  return ambiente.NODE_ENV === "development" || ambiente.NODE_ENV === "test";
}

/** Rota e status do item "Propostas" no menu do CRM. */
export function itemDasPropostas(ambiente?: AmbienteDoPrototipo): { rota: string; status: "parcial" } | { status: "em-breve" } {
  return prototipoDasPropostas(ambiente) ? { rota: ROTA_DAS_PROPOSTAS, status: "parcial" } : { status: "em-breve" };
}
