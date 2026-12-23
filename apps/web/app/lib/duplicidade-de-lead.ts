import type { DuplicateLeadMatch, DuplicateLeadQuery } from "@plugga/shared";

import { enviar } from "./clientes";

/**
 * Possível duplicidade ao criar lead (API: GET /leads/duplicidade). Procura negócios fora do arquivo com o
 * mesmo e-mail, telefone ou CPF/CNPJ no lead ou nos contatos. Aceita os valores como foram digitados
 * (com máscara); campo incompleto é ignorado pela API. Só avisa: erro de rede ou de acesso vira lista vazia,
 * porque o aviso nunca pode impedir o cadastro.
 */
export async function buscarPossiveisDuplicidades(consulta: DuplicateLeadQuery, signal?: AbortSignal): Promise<DuplicateLeadMatch[]> {
  const parametros = new URLSearchParams();
  for (const [chave, valor] of Object.entries(consulta)) if (typeof valor === "string" && valor.trim()) parametros.set(chave, valor.trim());
  if (!parametros.size) return [];
  const resposta = await enviar<{ matches: DuplicateLeadMatch[] }>(`/api/leads/duplicidade?${parametros.toString()}`, "GET", undefined, signal);
  return resposta.ok ? resposta.dados.matches : [];
}
