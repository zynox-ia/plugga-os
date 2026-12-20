"use client";

import type { Activity } from "@plugga/shared";
import { Check } from "lucide-react";

import type { ErroDoFormulario } from "../../lib/clientes";
import { PopupDeConfirmacao } from "../ui/popup-de-confirmacao";
import { prazoComAno } from "./agenda-de-atividades";
import estilos from "./modal-de-atividade.module.css";

/** Resultado registrado quando a pessoa conclui pela agenda: o Figma (10G) não pede o resultado e a API hoje o exige. */
export const RESULTADO_PADRAO = "Concluída pela agenda de atividades.";

/** 10G · Concluir atividade (Plugga/Pop-up de confirmação, tom sucesso), sem campo além do desenho. */
export function ConcluirAtividadePopup({ atividade, nomeDoAlvo, nomeDoResponsavel, salvando, erro, aoConcluir, aoVoltar }: {
  atividade: Activity; nomeDoAlvo: string; nomeDoResponsavel: string; salvando: boolean; erro: ErroDoFormulario | null;
  aoConcluir: (resultado: string) => Promise<boolean>; aoVoltar: () => void;
}) {
  async function confirmar() { if (await aoConcluir(RESULTADO_PADRAO)) aoVoltar(); }
  return (
    <PopupDeConfirmacao tom="sucesso" titulo="Concluir esta atividade?" mensagem="A atividade sai das pendentes e fica registrada no histórico do negócio."
      item={`${atividade.title} · ${nomeDoAlvo}`} detalheDoItem={`${prazoComAno(atividade.currentRound.startsAt)} · ${nomeDoResponsavel}`}
      rotuloDaAcao={salvando ? "Concluindo…" : "Concluir"} iconeDaAcao={Check} acaoDesabilitada={salvando} aoConfirmar={() => void confirmar()} aoVoltar={() => { if (!salvando) aoVoltar(); }}>
      {erro ? <p className={estilos.erroDoPopup} role="alert">{erro.mensagem}</p> : null}
    </PopupDeConfirmacao>
  );
}
