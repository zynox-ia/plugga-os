"use client";

import type { CreateActivityRequest, PipelinePerson } from "@plugga/shared";
import { Target } from "lucide-react";
import { useState } from "react";

import type { DadosAgendamento } from "../../lib/agendamento-atividade";
import type { ErroDoFormulario } from "../../lib/clientes";
import { AgendamentoAtividadeModal } from "../pipelines/agendamento-atividade-form";
import { CampoDeMenu, type OpcaoDoMenu } from "../suprimentos/menu-com-busca";
import { alvoDaOpcao } from "./agenda-de-atividades";

const semRascunho = () => {};

/** "Nova tarefa" da agenda: o formulário da ficha do lead, com a escolha do lead ou cliente antes dos campos. */
export function NovaTarefaDaAgenda({ opcoes, pessoas, ownerId, salvando, erro, aoCriar, aoFechar }: {
  opcoes: OpcaoDoMenu[]; pessoas: PipelinePerson[]; ownerId: string; salvando: boolean; erro: ErroDoFormulario | null;
  aoCriar: (dados: Omit<CreateActivityRequest, keyof DadosAgendamento> & DadosAgendamento) => Promise<boolean>; aoFechar: () => void;
}) {
  const [alvo, setAlvo] = useState("");
  const [faltaAlvo, setFaltaAlvo] = useState(false);
  return <AgendamentoAtividadeModal pessoas={pessoas} ownerId={ownerId} salvando={salvando} erro={erro} aoAlterarRascunho={semRascunho} aoFechar={aoFechar}
    antes={<CampoDeMenu label="Lead ou cliente" icon={<Target size={16} aria-hidden="true" />} options={opcoes} value={alvo} disabled={salvando} sempreComBusca
      error={faltaAlvo ? "Escolha o lead ou o cliente." : undefined} onChange={(valor) => { setAlvo(valor); setFaltaAlvo(false); }} />}
    validarAntes={() => { setFaltaAlvo(!alvo); return !!alvo; }}
    aoSalvar={async (dados, requestId) => {
      const target = alvoDaOpcao(alvo);
      return !!target && await aoCriar({ ...dados, requestId, target });
    }} />;
}
