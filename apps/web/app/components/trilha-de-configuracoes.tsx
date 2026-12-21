"use client";

import { useSearchParams } from "next/navigation";
import { Suspense } from "react";

import { CONFIGURACOES } from "../lib/organizacao";

/** A seção aberta em Configurações, para o fim da trilha do topo ("Configurações / Integrações", Figma 268:352455). */
export function SecaoNaTrilha() {
  return <Suspense fallback={CONFIGURACOES[0]!.label}><Secao /></Suspense>;
}

function Secao() {
  const aba = useSearchParams().get("aba");
  const id = aba === "desenvolvedor" ? "integracoes" : aba;
  return (CONFIGURACOES.find((secao) => secao.id === id) ?? CONFIGURACOES[0]!).label;
}
