"use client";

import { X, type LucideIcon } from "lucide-react";
import type { ReactNode } from "react";

import { Modal } from "../modal";
import estilos from "./modal-de-atividade.module.css";

/** Botão "×" do modal (Plugga/Botão de ícone, 40 px). */
export function BotaoFechar({ aoFechar }: { aoFechar: () => void }) {
  return (
    <button type="button" className={estilos.fechar} aria-label="Fechar" onClick={aoFechar}>
      <X size={18} strokeWidth={1.3} absoluteStrokeWidth aria-hidden="true" />
    </button>
  );
}

/** Casca dos modais de formulário 512 px: ícone, título, subtítulo, corpo e rodapé (Figma 10C, 10E e 10F). */
export function ModalDeFormulario({ icone: Icone, titulo, subtitulo, aoFechar, aoEnviar, rodape, children, saidaAnimada = true }: {
  icone: LucideIcon; titulo: string; subtitulo: string; aoFechar: () => void; aoEnviar?: () => void; rodape: ReactNode; children: ReactNode; saidaAnimada?: boolean;
}) {
  return (
    <Modal rotulo={titulo} aoFechar={aoFechar} className={estilos.dialogo} saidaAnimada={saidaAnimada}>
      <form noValidate onSubmit={(evento) => { evento.preventDefault(); aoEnviar?.(); }} style={{ display: "contents" }}>
        <header className={estilos.cabecalho}>
          <span className={estilos.iconeDoTitulo} aria-hidden="true"><Icone size={22} strokeWidth={1.3} absoluteStrokeWidth /></span>
          <div className={estilos.titulos}>
            <h2 className={estilos.titulo}>{titulo}</h2>
            <p className={estilos.subtitulo}>{subtitulo}</p>
          </div>
          <BotaoFechar aoFechar={aoFechar} />
        </header>
        <div className={estilos.corpo}>{children}</div>
        <footer className={estilos.rodape}>{rodape}</footer>
      </form>
    </Modal>
  );
}
