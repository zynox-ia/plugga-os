"use client";

import type { Activity } from "@plugga/shared";
import { Check } from "lucide-react";
import { useId, useState } from "react";

import type { ErroDoFormulario } from "../../lib/clientes";
import { CampoDoPopup, PopupDeConfirmacao } from "../ui/popup-de-confirmacao";
import { prazoComAno } from "./agenda-de-atividades";
import estilos from "./modal-de-atividade.module.css";

/**
 * 10G · Concluir atividade (Plugga/Pop-up de confirmação, tom sucesso).
 * A API exige o resultado da atividade ao concluir; o campo "Resultado" é o único acréscimo ao desenho.
 */
export function ConcluirAtividadePopup({ atividade, nomeDoAlvo, nomeDoResponsavel, salvando, erro, aoConcluir, aoVoltar }: {
  atividade: Activity; nomeDoAlvo: string; nomeDoResponsavel: string; salvando: boolean; erro: ErroDoFormulario | null;
  aoConcluir: (resultado: string) => Promise<boolean>; aoVoltar: () => void;
}) {
  const id = useId();
  const [resultado, setResultado] = useState("");
  const [vazio, setVazio] = useState(false);
  async function confirmar() {
    if (!resultado.trim()) { setVazio(true); return; }
    if (await aoConcluir(resultado.trim())) aoVoltar();
  }
  return (
    <PopupDeConfirmacao tom="sucesso" titulo="Concluir esta atividade?" mensagem="A atividade sai das pendentes e fica registrada no histórico do negócio."
      item={`${atividade.title} · ${nomeDoAlvo}`} detalheDoItem={`${prazoComAno(atividade.currentRound.startsAt)} · ${nomeDoResponsavel}`}
      rotuloDaAcao={salvando ? "Concluindo…" : "Concluir"} iconeDaAcao={Check} acaoDesabilitada={salvando} aoConfirmar={() => void confirmar()} aoVoltar={() => { if (!salvando) aoVoltar(); }}>
      <CampoDoPopup id={id} rotulo="Resultado">
        <textarea id={id} className={estilos.resultado} maxLength={2000} placeholder="O que aconteceu nesta atividade?" value={resultado} aria-invalid={vazio || undefined}
          onChange={(evento) => { setResultado(evento.target.value); setVazio(false); }} />
        {vazio ? <p className={estilos.erro} role="alert">Registre o resultado da atividade.</p> : null}
        {erro ? <p className={estilos.erro} role="alert">{erro.mensagem}</p> : null}
      </CampoDoPopup>
    </PopupDeConfirmacao>
  );
}
