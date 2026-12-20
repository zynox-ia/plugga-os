"use client";

import { SOLAR_PROCESS_TASKS, type Activity, type LeadProposal } from "@plugga/shared";
import { Calendar, FileText } from "lucide-react";
import { createPortal } from "react-dom";
import { codigoProposta } from "../../lib/propostas-lead";
import { LinhaSolar, ListaSolar, ModalSolar } from "./modal-solar";

/**
 * Cotações e proposta — Figma 245:117076 (desktop) / 245:117161 (mobile).
 * A linha "Cotação vencedora" não tem dado no negócio e fica de fora; a proposta mostra os dados reais.
 */
export function CotacoesPropostaModal({ proposta, atividade, aoFechar, aoSolicitar }: {
  proposta: LeadProposal; atividade?: Activity; aoFechar: () => void; aoSolicitar: () => void;
}) {
  const concluida = atividade?.currentRound.status === "done";
  const atrasada = !!atividade && !concluida && !!atividade.currentRound.dueAt && new Date(atividade.currentRound.dueAt).getTime() < Date.now();
  return typeof document === "undefined" ? null : createPortal(
    <ModalSolar titulo="Cotações e proposta" descricao={"Cotação e proposta estão prontas.\nAgora é hora de agendar a visita."} icone={FileText} aoFechar={aoFechar}
      rotuloDaAcao="Solicitar visita" iconeDaAcao={Calendar} aoConfirmar={aoSolicitar}>
      <ListaSolar>
        <LinhaSolar titulo={`Proposta ${codigoProposta(proposta)}${proposta.version ? ` · v${proposta.version}` : ""}`} detalhe={proposta.content.title}
          selo={{ texto: proposta.status === "generated" ? "Gerada" : "Rascunho", tom: proposta.status === "generated" ? "verde" : "ambar" }} />
        <LinhaSolar titulo="Prazo da proposta" detalhe={`${SOLAR_PROCESS_TASKS.proposta.businessDays} dias úteis, até 18h`}
          selo={atividade ? { texto: concluida ? "Concluída" : atrasada ? "Atrasada" : "Em dia", tom: atrasada ? "vermelho" : "verde" } : undefined} />
      </ListaSolar>
    </ModalSolar>, document.body);
}
