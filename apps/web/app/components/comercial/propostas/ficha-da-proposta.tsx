"use client";
import type { Proposta } from "../../../lib/propostas";
export function FichaDaProposta({ proposta, aoFechar }: { proposta: Proposta; hoje: string; aoFechar: () => void; aoEnviar: () => void; aoCriarVersao: () => void }) {
  return <dialog open><button onClick={aoFechar}>{proposta.codigo}</button></dialog>;
}
