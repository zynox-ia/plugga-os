"use client";

import { useState } from "react";

import estilos from "./modal-de-atividade.module.css";

/**
 * Plugga/Interruptor num cartão (10E "Avisar o responsável", 10F "Avisar o cliente").
 * Aparece e responde como no Figma; a API ainda não guarda o aviso, então o valor não é enviado.
 */
export function Interruptor({ titulo, descricao }: { titulo: string; descricao: string }) {
  const [ligado, setLigado] = useState(false);
  return (
    <div className={estilos.interruptor}>
      <button type="button" role="switch" aria-checked={ligado} aria-label={titulo} data-ligado={ligado || undefined} onClick={() => setLigado(!ligado)} />
      <div><strong>{titulo}</strong><span>{descricao}</span></div>
    </div>
  );
}
