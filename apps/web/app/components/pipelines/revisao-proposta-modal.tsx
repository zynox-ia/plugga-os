"use client";

import type { LeadProposal } from "@plugga/shared";
import { ArrowUpRight, CircleAlert, MessageSquare, SlidersHorizontal } from "lucide-react";
import { createPortal } from "react-dom";
import { CampoSolar, SelecaoSolar } from "./campos-solar";
import { LinhaSolar, ListaSolar, ModalSolar } from "./modal-solar";

/** Revisão após visita (lado comercial) — Figma 245:117660 (desktop) / 245:117747 (mobile). */
export function RevisaoPropostaModal({ proposta, aoFechar, aoRevisar }: { proposta: LeadProposal; aoFechar: () => void; aoRevisar: () => void }) {
  const revisao = proposta.visitReview;
  if (!revisao || typeof document === "undefined") return null;
  return createPortal(
    <ModalSolar titulo="Revisão após visita" descricao={"A vistoria alterou o escopo. Volte à\nproposta para revisar a versão vigente."} icone={CircleAlert} tom="aviso" aoFechar={aoFechar}
      rotuloDaAcao="Revisar proposta" iconeDaAcao={ArrowUpRight} aoConfirmar={aoRevisar}>
      <SelecaoSolar rotulo="Alteração" icone={SlidersHorizontal} valor={revisao.change} aoAlterar={() => undefined} fixo opcoes={[{ value: revisao.change, label: revisao.change }]} />
      <CampoSolar rotulo="Justificativa" icone={MessageSquare} valor={revisao.reason} somenteLeitura />
      <ListaSolar>
        <LinhaSolar titulo={`Proposta PR-${String(revisao.previousProposalNumber).padStart(4, "0")}${revisao.previousProposalVersion ? ` · v${revisao.previousProposalVersion}` : ""}`} detalhe="Manter no histórico" selo={{ texto: "Revisar", tom: "ambar" }} />
      </ListaSolar>
    </ModalSolar>, document.body);
}
