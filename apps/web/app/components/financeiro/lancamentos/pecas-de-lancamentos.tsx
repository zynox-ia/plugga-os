"use client";

import type { CompanyKey, TipoDeLancamento } from "@plugga/shared";
import { ArrowDown, ArrowUp } from "lucide-react";

/** "Waze", não "Waze Energia": o nome curto das duas empresas nas telas de Lançamentos. */
export const ROTULO_CURTO_DA_EMPRESA: Record<CompanyKey, string> = { plugga: "Plugga", waze: "Waze" };

/** A seta do tipo: para cima a saída (despesa), para baixo a entrada (receita). */
export function SetaDoTipo({ tipo, tamanho = 16 }: { tipo: TipoDeLancamento; tamanho?: number }) {
  const Seta = tipo === "saida" ? ArrowUp : ArrowDown;
  return <Seta size={tamanho} strokeWidth={1.3} absoluteStrokeWidth aria-hidden="true" />;
}
