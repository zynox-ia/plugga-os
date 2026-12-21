import type { LeadSolarProject } from "@plugga/shared";
import { tituloDoProjetoSolar } from "../../lib/projetos-solares-lead.ts";

/**
 * Nome do cartão e dos detalhes do projeto (Figma 234:120683). Projetos sem nome mostram "Tipo · UC":
 * o assistente do Figma (234:131520) não tem campo de nome, então a ficha não o envia e a edição mantém o atual.
 */
export function nomeDoProjeto(projeto: LeadSolarProject) {
  return projeto.name?.trim() || tituloDoProjetoSolar(projeto);
}
