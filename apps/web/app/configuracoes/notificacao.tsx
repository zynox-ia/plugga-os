"use client";

import { Check, CircleAlert, X } from "lucide-react";
import { useEffect } from "react";
import { createPortal } from "react-dom";

import estilos from "./notificacao.module.css";

export type DadosDaNotificacao = { titulo: string; texto?: string; tom?: "erro" };

const TEMPO_NA_TELA_MS = 6_000;

/** Plugga/Notificação (Figma 262:336876): o resultado de uma ação, no canto da tela. Some sozinha; o erro fica até fechar. */
export function Notificacao({ dados, aoFechar }: { dados: DadosDaNotificacao | null; aoFechar: () => void }) {
  useEffect(() => {
    if (!dados || dados.tom === "erro") return;
    const prazo = window.setTimeout(aoFechar, TEMPO_NA_TELA_MS);
    return () => window.clearTimeout(prazo);
  }, [dados, aoFechar]);

  if (!dados) return null;
  const Icone = dados.tom === "erro" ? CircleAlert : Check;
  return createPortal(
    <div className={estilos.notificacao} data-tom={dados.tom} role={dados.tom === "erro" ? "alert" : "status"}>
      <span className={estilos.icone} aria-hidden="true"><Icone size={16} strokeWidth={1.4} absoluteStrokeWidth /></span>
      <div><strong>{dados.titulo}</strong>{dados.texto ? <span>{dados.texto}</span> : null}</div>
      <button type="button" aria-label="Fechar aviso" onClick={aoFechar}><X size={16} strokeWidth={1.3} absoluteStrokeWidth aria-hidden="true" /></button>
    </div>,
    document.body,
  );
}
