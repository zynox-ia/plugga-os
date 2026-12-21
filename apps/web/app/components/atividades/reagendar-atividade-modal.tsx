"use client";

import type { Activity, PipelinePerson, UpdateActivityRequest } from "@plugga/shared";
import { CalendarDays, MapPin, MessageCircle, User } from "lucide-react";
import { useState } from "react";

import { horarioDaPessoa, instanteDaPessoa } from "../../lib/agendamento-atividade";
import type { ErroDoFormulario } from "../../lib/clientes";
import { CampoDeData, CampoDeEscolha, CampoDeHorario, CampoDeTexto } from "./campos-de-atividade";
import estilos from "./modal-de-atividade.module.css";
import { Interruptor } from "./interruptor";
import { ModalDeFormulario } from "./modal-de-formulario";

export type DadosParaAtualizar = Omit<UpdateActivityRequest, "version">;

/** Responsáveis possíveis, sempre com o atual (mesmo que a API de pessoas não o liste). */
export function opcoesDePessoas(pessoas: readonly PipelinePerson[], atualId: string, nomeDe: (id: string) => string) {
  const lista = pessoas.map((pessoa) => ({ valor: pessoa.id, rotulo: pessoa.name }));
  return lista.some((opcao) => opcao.valor === atualId) ? lista : [{ valor: atualId, rotulo: nomeDe(atualId) }, ...lista];
}

/** 10F · Reagendar visita: nova data, horário e responsável; a duração da atividade se mantém. */
export function ReagendarAtividadeModal({ atividade, pessoas, nomeDe, salvando, erro, aoSalvar, aoFechar }: {
  atividade: Activity; pessoas: readonly PipelinePerson[]; nomeDe: (id: string) => string; salvando: boolean; erro: ErroDoFormulario | null;
  aoSalvar: (dados: DadosParaAtualizar) => Promise<boolean>; aoFechar: () => void;
}) {
  const inicio = horarioDaPessoa(atividade.currentRound.startsAt);
  const [data, setData] = useState(inicio.slice(0, 10));
  const [hora, setHora] = useState(inicio.slice(11, 16));
  const [responsavel, setResponsavel] = useState(atividade.currentRound.ownerId);
  const [local, setLocal] = useState(atividade.location ?? "");
  // A API ainda não guarda o motivo do reagendamento: fica só na tela e não vai no envio.
  const [motivo, setMotivo] = useState("");
  const [erros, setErros] = useState<{ data?: string; hora?: string }>({});
  const visita = atividade.type === "visit";

  async function salvar() {
    const novoInicio = data && hora ? instanteDaPessoa(`${data}T${hora}`) : null;
    const validacao = { ...(data ? {} : { data: "Escolha a nova data." }), ...(novoInicio ? {} : hora ? {} : { hora: "Informe o horário." }) };
    setErros(validacao);
    if (!novoInicio || Object.keys(validacao).length) return;
    const dados: DadosParaAtualizar = { startsAt: novoInicio };
    // Mantém a duração; sem prazo, continua sem prazo.
    if (atividade.currentRound.dueAt) {
      const duracao = new Date(atividade.currentRound.dueAt).getTime() - new Date(atividade.currentRound.startsAt).getTime();
      dados.dueAt = new Date(new Date(novoInicio).getTime() + Math.max(0, duracao)).toISOString();
    }
    if (responsavel !== atividade.currentRound.ownerId) dados.ownerId = responsavel;
    const novoLocal = local.trim() || null;
    if (novoLocal !== (atividade.location?.trim() || null)) dados.location = novoLocal;
    if (await aoSalvar(dados)) aoFechar();
  }

  return (
    <ModalDeFormulario icone={CalendarDays} titulo={visita ? "Reagendar visita" : "Reagendar atividade"} subtitulo={visita ? "Escolha o novo dia e horário da visita." : "Escolha o novo dia e horário da atividade."}
      aoFechar={() => { if (!salvando) aoFechar(); }} aoEnviar={() => void salvar()}
      rodape={<>
        <button type="button" className={estilos.textoDoRodape} onClick={aoFechar} disabled={salvando}>Cancelar</button>
        <button type="submit" className={estilos.primario} disabled={salvando}><CalendarDays size={16} strokeWidth={1.4} absoluteStrokeWidth aria-hidden="true" />{salvando ? "Reagendando…" : "Reagendar"}</button>
      </>}>
      {erro ? <p className={estilos.aviso} role="alert">{erro.mensagem}</p> : null}
      <CampoDeData rotulo="Nova data" valor={data} aoMudar={setData} erro={erros.data} />
      <div className={estilos.linhaDeCampos}>
        <CampoDeHorario rotulo="Horário" valor={hora} aoMudar={setHora} erro={erros.hora} />
        <CampoDeTexto rotulo="Local" icone={MapPin} valor={local} aoMudar={setLocal} maximo={200} />
      </div>
      <div className={estilos.linhaDeCampos}>
        <CampoDeEscolha rotulo="Responsável" icone={User} valor={responsavel} opcoes={opcoesDePessoas(pessoas, atividade.currentRound.ownerId, nomeDe)} aoEscolher={setResponsavel} />
        <CampoDeTexto rotulo="Motivo" icone={MessageCircle} valor={motivo} aoMudar={setMotivo} />
      </div>
      <Interruptor titulo="Avisar o cliente" descricao="Envia o novo horário por WhatsApp." />
    </ModalDeFormulario>
  );
}
