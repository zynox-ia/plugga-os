"use client";

import type { Activity } from "@plugga/shared";
import { Check } from "lucide-react";

import type { ErroDoFormulario } from "../../lib/clientes";
import { PopupDeConfirmacao } from "../ui/popup-de-confirmacao";
import { prazoComAno } from "./agenda-de-atividades";
import estilos from "./modal-de-atividade.module.css";

/** 10G · Concluir atividade (Plugga/Pop-up de confirmação, tom sucesso), sem campo além do desenho. */
export function ConcluirAtividadePopup({ atividade, nomeDoAlvo, nomeDoResponsavel, salvando, erro, aoConcluir, aoVoltar }: {
  atividade: Activity; nomeDoAlvo: string; nomeDoResponsavel: string; salvando: boolean; erro: ErroDoFormulario | null;
  aoConcluir: () => Promise<boolean>; aoVoltar: () => void;
}) {
  async function confirmar() { if (await aoConcluir()) aoVoltar(); }
  return (
    <PopupDeConfirmacao tom="sucesso" titulo="Concluir esta atividade?" mensagem="A atividade sai das pendentes e fica registrada no histórico do negócio."
      item={`${atividade.title} · ${nomeDoAlvo}`} detalheDoItem={`${prazoComAno(atividade.currentRound.startsAt)} · ${nomeDoResponsavel}`}
      rotuloDaAcao={salvando ? "Concluindo…" : "Concluir"} iconeDaAcao={Check} acaoDesabilitada={salvando} aoConfirmar={() => void confirmar()} aoVoltar={() => { if (!salvando) aoVoltar(); }}>
      {erro ? <p className={estilos.erroDoPopup} role="alert">{erro.mensagem}</p> : null}
    </PopupDeConfirmacao>
  );
}
