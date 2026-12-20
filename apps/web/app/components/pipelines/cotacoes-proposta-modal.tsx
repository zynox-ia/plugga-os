"use client";

import type { Activity, LeadProposal } from "@plugga/shared";
import { Calendar, FileText } from "lucide-react";
import { createPortal } from "react-dom";
import { formatarDataHoraCurta } from "../../lib/format";
import { codigoProposta } from "../../lib/propostas-lead";
import { Button, Dialog } from "../ui";
import styles from "./atendimento-inicial.module.css";
import resumo from "./cotacoes-proposta.module.css";

export function CotacoesPropostaModal({ proposta, atividade, aoFechar, aoSolicitar }: {
  proposta: LeadProposal; atividade?: Activity; aoFechar: () => void; aoSolicitar: () => void;
}) {
  const atrasada = atividade && atividade.currentRound.status !== "done" && new Date(atividade.currentRound.dueAt).getTime() < Date.now();
  return typeof document === "undefined" ? null : createPortal(<Dialog title="Cotações e proposta" description="Confira a proposta e solicite a visita técnica." icon={<FileText />} size="estreita" className={`${styles.dialogo} ${resumo.dialogo}`} onClose={aoFechar}
    footer={<Button icon={<Calendar />} onClick={aoSolicitar}>Solicitar visita</Button>}>
    <div className={resumo.lista}>
      <div className={resumo.linha}><div><strong>Cotação comercial</strong><span>Não há cotação vinculada no CRM</span></div><span className={resumo.selo}>Não informada</span></div>
      <div className={resumo.linha}><div><strong>Proposta {codigoProposta(proposta)}{proposta.version ? ` · v${proposta.version}` : ""}</strong><span>{proposta.content.title}</span></div><span className={resumo.selo}>{proposta.status === "generated" ? "Gerada" : "Rascunho"}</span></div>
      <div className={resumo.linha}><div><strong>Prazo da proposta</strong><span>{atividade ? formatarDataHoraCurta(atividade.currentRound.dueAt) : "Prazo não informado"}</span></div>{atividade ? <span className={resumo.selo}>{atividade.currentRound.status === "done" ? "Concluída" : atrasada ? "Atrasada" : "Em dia"}</span> : null}</div>
    </div>
  </Dialog>, document.body);
}
