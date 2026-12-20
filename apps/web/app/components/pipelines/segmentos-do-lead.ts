import { Target } from "lucide-react";
import type { OpcaoDoSeletor } from "./campos-da-ficha";

/**
 * Segmentos escolhíveis no Perfil (Figma 321:293731: "Segmento / interesse principal" é um seletor).
 * A API ainda não expõe o catálogo de segmentos; quando expuser, troque só esta lista pelo retorno dela.
 * Enquanto isso o seletor mostra o segmento já gravado no lead e a opção "Não informado".
 */
export const SEGMENTOS_DO_LEAD: readonly string[] = [];

export const SEGMENTO_NAO_INFORMADO = "nao-informado";

export function opcoesDeSegmento(atual: string | null | undefined): OpcaoDoSeletor[] {
  const valores = new Set(SEGMENTOS_DO_LEAD);
  if (atual) valores.add(atual);
  return [
    { valor: SEGMENTO_NAO_INFORMADO, rotulo: "Não informado", icone: Target },
    ...[...valores].map((segmento) => ({ valor: segmento, rotulo: segmento, icone: Target })),
  ];
}
