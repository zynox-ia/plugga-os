"use client";

import type { LeadProposal } from "@plugga/shared";
import { ArrowUpRight, CircleAlert, MessageSquare, SlidersHorizontal } from "lucide-react";
import { createPortal } from "react-dom";
import { Button, Dialog, SelectField, TextField } from "../ui";
import modal from "./atendimento-inicial.module.css";
import lista from "./cotacoes-proposta.module.css";

export function RevisaoPropostaModal({ proposta, aoFechar, aoRevisar }: { proposta: LeadProposal; aoFechar: () => void; aoRevisar: () => void }) {
  const revisao = proposta.visitReview;
  if (!revisao || typeof document === "undefined") return null;
  return createPortal(<Dialog title="Revisão após visita" description="A vistoria alterou o escopo. Volte à proposta para revisar a versão vigente." icon={<CircleAlert />} size="estreita" className={`${modal.dialogo} ${lista.dialogo} ${lista.revisao}`} onClose={aoFechar}
    footer={<Button icon={<ArrowUpRight />} onClick={aoRevisar}>Revisar proposta</Button>}>
    <div style={{ display: "grid", gap: 20 }}>
      <SelectField label="Alteração" value={revisao.change} disabled options={[{ value: revisao.change, label: revisao.change, icon: <SlidersHorizontal /> }]} />
      <TextField label="Justificativa" leadingIcon={<MessageSquare size={20} />} value={revisao.reason} readOnly />
      <div className={lista.lista}><div className={lista.linha}><div><strong>Proposta PC-{String(revisao.previousProposalNumber).padStart(4, "0")}{revisao.previousProposalVersion ? ` · v${revisao.previousProposalVersion}` : ""}</strong><span>Mantida no histórico</span></div><span className={lista.selo}>Revisar</span></div></div>
    </div>
  </Dialog>, document.body);
}
