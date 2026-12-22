"use client";

import { useId } from "react";

import { arcosDoMeioCirculo, contagemDeItens, reais, type FatiaDoMaterial } from "./detalhes-do-projeto";
import estilos from "./meio-circulo-do-material.module.css";

/** As cores das fatias, da maior à menor (Figma 06H): a primeira em degradê, as outras da paleta. */
export const CORES_DO_MATERIAL = ["url(#gradiente)", "#91cac9", "#b4e4d2", "#ddf0ef"] as const;
/** A mesma cor para a barrinha da legenda (CSS comum, sem referência ao SVG). */
export const FUNDO_DA_LEGENDA = ["linear-gradient(90deg, #0b4040, #00cc9c)", "#91cac9", "#b4e4d2", "#ddf0ef"] as const;

const RAIO_EXTERNO = 150;
const RAIO_INTERNO = 106;

/** O meio círculo do material (Figma "Meio círculo", 300 × 154): um arco por item, do maior ao menor, com o total no vão do anel. */
export function MeioCirculoDoMaterial({ fatias, total, itens }: { fatias: readonly FatiaDoMaterial[]; total: number; itens: number }) {
  const gradiente = useId();
  const arcos = arcosDoMeioCirculo(fatias.map((f) => f.valor), RAIO_EXTERNO, RAIO_INTERNO);
  const descricao = `Material do estoque: ${reais(total)} em ${contagemDeItens(itens)}. ${fatias.map((f) => `${f.nome} ${f.percentual}%`).join(", ")}.`;
  return <div className={estilos.raiz} role="img" aria-label={descricao}>
    <svg viewBox="0 0 300 154" aria-hidden="true">
      <defs>
        <linearGradient id={gradiente} gradientUnits="userSpaceOnUse" x1="0" y1="0" x2="300" y2="0"><stop offset="0" stopColor="#0b4040" /><stop offset="1" stopColor="#00cc9c" /></linearGradient>
      </defs>
      {arcos.map((a) => <path key={a.indice} d={a.d} fill={a.indice === 0 ? `url(#${gradiente})` : CORES_DO_MATERIAL[Math.min(a.indice, CORES_DO_MATERIAL.length - 1)]} />)}
    </svg>
    <div className={estilos.total} data-longo={reais(total).length > 10 ? "true" : undefined} aria-hidden="true">
      <span>Material do estoque</span>
      <strong>{reais(total)}</strong>
      <small>{contagemDeItens(itens)}</small>
    </div>
  </div>;
}
