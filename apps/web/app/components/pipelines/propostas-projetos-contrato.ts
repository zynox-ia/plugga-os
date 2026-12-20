import type { LeadProposal, LeadSolarProject } from "@plugga/shared";
import { tituloDoProjetoSolar } from "../../lib/projetos-solares-lead";

/**
 * O que as abas Propostas e Projetos da ficha pedem à API além do contrato atual. Único lugar para trocar
 * quando a API entregar os campos (as telas só leem daqui).
 *
 * PENDENTE DE API (03D, 234:113371): código da proposta no formato `PROP-0148-03`.
 * A proposta só tem `number` (global, `PC-0001`). Hoje o código é montado aqui: número do negócio + ordem da
 * proposta dentro dele pela data de criação. A ordem muda se uma proposta for removida; a API deve gravar o
 * código (`code`) com a sequência por negócio no momento da criação.
 */
export function codigoDaProposta(numeroDoNegocio: number, proposta: LeadProposal, todas: LeadProposal[]) {
  const ordem = [...todas].sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.number - b.number).findIndex((item) => item.id === proposta.id) + 1;
  return `PROP-${String(numeroDoNegocio).padStart(4, "0")}-${String(ordem).padStart(2, "0")}`;
}

/**
 * PENDENTE DE API (03E, 234:114237): nome do projeto no cartão ("Usina no telhado · Blocos A e B").
 * O projeto não tem nome e o assistente do Figma (234:131520) também não tem campo de nome. Hoje o cartão mostra
 * "Tipo · UC" derivado dos dados. Se o nome passar a existir, ler `projeto.name` aqui.
 */
export function nomeDoProjeto(projeto: LeadSolarProject) {
  return tituloDoProjetoSolar(projeto);
}

/*
 * PENDENTE DE API (03E, 315:254181): o Figma desenha a UC beneficiária só com o código e a lixeira. A API
 * (`validarBeneficiarias`) ainda exige o consumo médio de toda UC beneficiária nova e recusa o projeto sem ele
 * ("Informe o consumo da unidade beneficiária."). Para o desenho funcionar, o consumo da beneficiária precisa
 * ser opcional na API e na validação do formulário.
 */