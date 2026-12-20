"use client";

import type { Activity } from "@plugga/shared";
import { X } from "lucide-react";

import type { ErroDoFormulario } from "../../lib/clientes";
import { PopupDeConfirmacao } from "../ui/popup-de-confirmacao";
import estilos from "./modal-de-atividade.module.css";
import { atrasoPorExtenso, estadoDaAtividade, horaDoInstante } from "./agenda-de-atividades";

/** Motivo registrado quando a pessoa cancela pela agenda: o Figma (10H) não pede o motivo e a API o exige (3 a 500 caracteres). */
export const MOTIVO_PADRAO = "Cancelada pela agenda de atividades.";

/** 10H · Cancelar atividade (Plugga/Pop-up de confirmação, tom perigo), sem campo além do desenho. */
export function CancelarAtividadePopup({ atividade, nomeDoAlvo, nomeDoResponsavel, agora, salvando, erro, aoCancelar, aoVoltar }: {
  atividade: Activity; nomeDoAlvo: string; nomeDoResponsavel: string; agora: Date; salvando: boolean; erro: ErroDoFormulario | null;
  aoCancelar: (motivo: string) => Promise<boolean>; aoVoltar: () => void;
}) {
  const situacao = estadoDaAtividade(atividade, agora) === "atrasada" ? atrasoPorExtenso(atividade.currentRound.dueAt ?? atividade.currentRound.startsAt, agora) : "Pendente";
  async function confirmar() { if (await aoCancelar(MOTIVO_PADRAO)) aoVoltar(); }
  return (
    <PopupDeConfirmacao tom="perigo" icone={X} titulo="Cancelar esta atividade?" mensagem={<>A atividade deixa de aparecer na agenda.<br />O histórico do negócio é mantido.</>}
      item={`${atividade.title} · ${nomeDoAlvo}`} detalheDoItem={`${horaDoInstante(atividade.currentRound.startsAt)} · ${situacao} · ${nomeDoResponsavel}`}
      rotuloDaAcao={salvando ? "Cancelando…" : "Cancelar atividade"} iconeDaAcao={X} acaoDesabilitada={salvando}
      aoConfirmar={() => void confirmar()} aoVoltar={() => { if (!salvando) aoVoltar(); }}>
      {erro ? <p className={estilos.erroDoPopup} role="alert">{erro.mensagem}</p> : null}
    </PopupDeConfirmacao>
  );
}
