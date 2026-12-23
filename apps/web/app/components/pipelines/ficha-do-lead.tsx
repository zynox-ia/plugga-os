"use client";

import { useId, type Dispatch, type ReactNode, type SetStateAction } from "react";
import type { RascunhoLead } from "../../lib/rascunho-lead";
import styles from "./detalhes-do-lead-modal.module.css";

export function CampoDoLead({ rotulo, erro, children }: { rotulo: string; erro?: string; children: ReactNode }) {
  const id = useId();
  return <label className={styles.campoEditavel}>
    <span>{rotulo}</span>
    {children}
    {erro ? <small id={id} className={styles.erroCampo}>{erro}</small> : null}
  </label>;
}

export type PropsEdicaoLead = {
  rascunho: RascunhoLead;
  aoAlterar: Dispatch<SetStateAction<RascunhoLead | null>>;
  erros: Record<string, string>;
};
