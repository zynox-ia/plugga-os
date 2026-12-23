"use client";

import { X, type LucideIcon } from "lucide-react";
import type { FormEvent, ReactNode } from "react";
import { FecharModal, Modal } from "../modal";
import estilos from "./atividades-do-negocio.module.css";

/** Casca dos modais da aba Tarefas (Figma 03C Nova tarefa 209:55017): ícone, título, subtítulo, corpo e rodapé. */
export function ModalDaAtividade({ icone: Glifo, titulo, subtitulo, aoFechar, aoEnviar, animarSaida = true, rodape, children }: {
  icone: LucideIcon; titulo: string; subtitulo: string; aoFechar: () => void; aoEnviar?: (evento: FormEvent<HTMLFormElement>) => void;
  /** Falso quando o fechamento pode ser recusado (salvando): aí `aoFechar` roda direto, sem a saída animada. */
  animarSaida?: boolean; rodape: ReactNode; children: ReactNode;
}) {
  return <Modal rotulo={titulo} aoFechar={aoFechar} saidaAnimada={animarSaida} className={estilos.dialogo}>
    <form className={estilos.formulario} noValidate onSubmit={(evento) => { evento.preventDefault(); aoEnviar?.(evento); }}>
      <header className={estilos.cabecalho}>
        <span className={estilos.icone} aria-hidden="true"><Glifo size={22} strokeWidth={1.3} absoluteStrokeWidth /></span>
        <div className={estilos.titulos}><h2>{titulo}</h2><p>{subtitulo}</p></div>
        <FecharModal>{(fechar) => <button type="button" className={estilos.fechar} aria-label="Fechar" onClick={fechar}>
          <X size={18} strokeWidth={1.3} absoluteStrokeWidth aria-hidden="true" />
        </button>}</FecharModal>
      </header>
      <div className={estilos.corpo}>{children}</div>
      <footer className={estilos.rodape}>{rodape}</footer>
    </form>
  </Modal>;
}

/** Rodapé padrão: texto "Cancelar" (fecha com a saída animada) e o botão primário degradê. */
export function RodapeDaAtividade({ rotulo, icone: Glifo, ocupado, desabilitado }: {
  rotulo: string; icone: LucideIcon; ocupado: boolean; desabilitado?: boolean;
}) {
  return <>
    <FecharModal>{(fechar) => <button type="button" className={estilos.cancelar} disabled={ocupado} onClick={fechar}>Cancelar</button>}</FecharModal>
    <button type="submit" className={estilos.salvar} disabled={ocupado || desabilitado} aria-busy={ocupado || undefined}>
      <Glifo size={16} strokeWidth={1.4} absoluteStrokeWidth aria-hidden="true" />
      <span>{rotulo}</span>
    </button>
  </>;
}
