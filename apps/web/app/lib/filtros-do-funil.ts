import type { Deal } from "@plugga/shared";

import { hojeNoFuso } from "./negocios.ts";

/** Filtros do modal "Filtros do funil" (Figma 245:100428). Texto vazio = sem filtro. */
export type FiltrosDoFunil = {
  responsavel: string;
  origem: string;
  etapa: string;
  etiqueta: string;
  /** Data de chegada do negócio, "AAAA-MM-DD" (provisório: o Figma não diz a qual data se refere). */
  desde: string;
  ate: string;
};

export const FILTROS_DO_FUNIL_INICIAIS: FiltrosDoFunil = { responsavel: "", origem: "", etapa: "", etiqueta: "", desde: "", ate: "" };

export function filtrosDoFunilAtivos(filtros: FiltrosDoFunil): number {
  return Object.values(filtros).filter(Boolean).length;
}

/** Origens que existem nos negócios do funil, sem repetir e em ordem alfabética. */
export function origensDosNegocios(negocios: readonly Deal[]): string[] {
  const origens = new Set<string>();
  for (const negocio of negocios) {
    const origem = negocio.lead.origin?.trim();
    if (origem) origens.add(origem);
  }
  return [...origens].sort((a, b) => a.localeCompare(b, "pt-BR"));
}

export function aplicarFiltrosDoFunil(negocios: readonly Deal[], filtros: FiltrosDoFunil): Deal[] {
  if (filtrosDoFunilAtivos(filtros) === 0) return [...negocios];
  return negocios.filter((negocio) => {
    if (filtros.responsavel && negocio.owner.id !== filtros.responsavel) return false;
    if (filtros.origem && negocio.lead.origin?.trim() !== filtros.origem) return false;
    if (filtros.etapa && negocio.stageId !== filtros.etapa) return false;
    if (filtros.etiqueta && !negocio.tags.some((tag) => tag.id === filtros.etiqueta)) return false;
    if (filtros.desde || filtros.ate) {
      const chegada = hojeNoFuso(new Date(negocio.createdAt));
      if (filtros.desde && chegada < filtros.desde) return false;
      if (filtros.ate && chegada > filtros.ate) return false;
    }
    return true;
  });
}
