"use client";

import type { Activity } from "@plugga/shared";
import { X } from "lucide-react";

import { PopupDeConfirmacao } from "../ui/popup-de-confirmacao";
import { atrasoPorExtenso, estadoDaAtividade, horaDoInstante } from "./agenda-de-atividades";

/**
 * 10H · Cancelar atividade (Plugga/Pop-up de confirmação, tom perigo). A API ainda não tem
 * cancelamento de atividade: o pop-up existe como no Figma e a ação fica desabilitada.
 */
export function CancelarAtividadePopup({ atividade, nomeDoAlvo, nomeDoResponsavel, agora, aoVoltar }: {
  atividade: Activity; nomeDoAlvo: string; nomeDoResponsavel: string; agora: Date; aoVoltar: () => void;
}) {
  const situacao = estadoDaAtividade(atividade, agora) === "atrasada" ? atrasoPorExtenso(atividade.currentRound.dueAt, agora) : "Pendente";
  return (
    <PopupDeConfirmacao tom="perigo" icone={X} titulo="Cancelar esta atividade?" mensagem={<>A atividade deixa de aparecer no agenda.<br />O histórico do negócio é mantido.</>}
      item={`${atividade.title} · ${nomeDoAlvo}`} detalheDoItem={`${horaDoInstante(atividade.currentRound.startsAt)} · ${situacao} · ${nomeDoResponsavel}`}
      rotuloDaAcao="Cancelar atividade" iconeDaAcao={X} acaoDesabilitada aoConfirmar={() => undefined} aoVoltar={aoVoltar} />
  );
}
