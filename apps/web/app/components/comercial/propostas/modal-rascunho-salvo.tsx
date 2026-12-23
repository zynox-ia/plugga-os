"use client";

import { ArrowRight, FileText, X } from "lucide-react";

import type { EntradasDaProposta, ResultadoDaProposta } from "../../../lib/propostas-solar";
import { FecharModal, Modal } from "../../modal";
import styles from "./modal-rascunho-salvo.module.css";
import { ResumoDaProposta } from "./resumo-da-proposta";

/** "Rascunho salvo" (Figma 07P, 286:139961): o estado da proposta, os três números e o resumo do que foi escolhido, com "Ver propostas". */
export function ModalRascunhoSalvo({ projeto, empresa, entradas, resultado, aoVerPropostas }: {
  projeto: string;
  empresa: string;
  entradas: EntradasDaProposta;
  resultado: ResultadoDaProposta;
  aoVerPropostas: () => void;
}) {
  return <Modal rotulo="Rascunho salvo" aoFechar={aoVerPropostas} saidaAnimada={false} className={styles.dialogo}>
    <div className={styles.corpo}>
      <header className={styles.cabecalho}>
        <span className={styles.icone} aria-hidden="true"><FileText size={22} strokeWidth={1.3} absoluteStrokeWidth /></span>
        <div className={styles.titulos}><h2>Rascunho salvo</h2><p>{projeto} · {empresa}</p></div>
        <FecharModal>{() => <button type="button" className={styles.fechar} aria-label="Fechar" onClick={aoVerPropostas}><X size={18} strokeWidth={1.3} absoluteStrokeWidth aria-hidden="true" /></button>}</FecharModal>
      </header>
      <div className={styles.status}><strong>Status da proposta</strong><span>Rascunho · revise o PDF antes de enviar a proposta.</span></div>
      <ResumoDaProposta projeto={projeto} entradas={entradas} resultado={resultado} />
      <footer className={styles.rodape}>
        <button type="button" className={styles.ver} onClick={aoVerPropostas}><ArrowRight size={16} strokeWidth={1.4} absoluteStrokeWidth aria-hidden="true" />Ver propostas</button>
      </footer>
    </div>
  </Modal>;
}
