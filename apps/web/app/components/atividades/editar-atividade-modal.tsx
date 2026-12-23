"use client";

import type { Activity, PipelinePerson } from "@plugga/shared";
import { Briefcase, FileText, Pencil, User } from "lucide-react";
import { useState } from "react";

import { horarioDaPessoa, instanteDaPessoa } from "../../lib/agendamento-atividade";
import type { ErroDoFormulario } from "../../lib/clientes";
import { TIPOS_DA_AGENDA } from "./agenda-de-atividades";
import { CampoDeEscolha, CampoDePrazo, CampoDeTexto } from "./campos-de-atividade";
import estilos from "./modal-de-atividade.module.css";
import { Interruptor } from "./interruptor";
import { ModalDeFormulario } from "./modal-de-formulario";
import { ICONE_DO_TIPO } from "./pecas";
import { opcoesDePessoas, type DadosParaAtualizar } from "./reagendar-atividade-modal";

/** 10E · Editar atividade: título, prazo e responsável. Negócio e tipo ficam só para leitura (a API não os altera). */
export function EditarAtividadeModal({ atividade, nomeDoAlvo, pessoas, nomeDe, salvando, erro, aoSalvar, aoFechar }: {
  atividade: Activity; nomeDoAlvo: string; pessoas: readonly PipelinePerson[]; nomeDe: (id: string) => string; salvando: boolean; erro: ErroDoFormulario | null;
  aoSalvar: (dados: DadosParaAtualizar) => Promise<boolean>; aoFechar: () => void;
}) {
  const inicio = horarioDaPessoa(atividade.currentRound.startsAt);
  const [titulo, setTitulo] = useState(atividade.title);
  const [data, setData] = useState(inicio.slice(0, 10));
  const [hora, setHora] = useState(inicio.slice(11, 16));
  const [responsavel, setResponsavel] = useState(atividade.currentRound.ownerId);
  const [erros, setErros] = useState<{ titulo?: string; prazo?: string }>({});
  const doProcesso = atividade.origin === "process";

  async function salvar() {
    const novoInicio = data && hora ? instanteDaPessoa(`${data}T${hora}`) : null;
    const validacao = { ...(titulo.trim() ? {} : { titulo: "Informe o título." }), ...(doProcesso || novoInicio ? {} : { prazo: "Informe data e horário válidos." }) };
    setErros(validacao);
    if (Object.keys(validacao).length) return;
    const dados: DadosParaAtualizar = {};
    if (titulo.trim() !== atividade.title) dados.title = titulo.trim();
    if (!doProcesso) {
      if (responsavel !== atividade.currentRound.ownerId) dados.ownerId = responsavel;
      if (novoInicio && novoInicio !== new Date(atividade.currentRound.startsAt).toISOString()) {
        dados.startsAt = novoInicio;
        // Mantém a duração; sem prazo, continua sem prazo.
        if (atividade.currentRound.dueAt) {
          const duracao = new Date(atividade.currentRound.dueAt).getTime() - new Date(atividade.currentRound.startsAt).getTime();
          dados.dueAt = new Date(new Date(novoInicio).getTime() + Math.max(0, duracao)).toISOString();
        }
      }
    }
    if (Object.keys(dados).length === 0) { aoFechar(); return; }
    if (await aoSalvar(dados)) aoFechar();
  }

  return (
    <ModalDeFormulario icone={Pencil} titulo="Editar atividade" subtitulo="Atualize prazo, responsável e negócio."
      aoFechar={() => { if (!salvando) aoFechar(); }} aoEnviar={() => void salvar()}
      rodape={<>
        <button type="button" className={estilos.textoDoRodape} onClick={aoFechar} disabled={salvando}>Cancelar</button>
        <button type="submit" className={estilos.primario} disabled={salvando}>{salvando ? "Salvando…" : "Salvar alterações"}</button>
      </>}>
      {erro ? <p className={estilos.aviso} role="alert">{erro.mensagem}</p> : null}
      <CampoDeTexto rotulo="Título" icone={FileText} valor={titulo} aoMudar={setTitulo} maximo={120} erro={erros.titulo} />
      <div className={estilos.linhaDeCampos}>
        <CampoDeTexto rotulo="Negócio" icone={Briefcase} valor={nomeDoAlvo} desabilitado />
        <CampoDeTexto rotulo="Tipo" icone={ICONE_DO_TIPO[atividade.type]} valor={TIPOS_DA_AGENDA[atividade.type]} desabilitado />
      </div>
      <div className={estilos.linhaDeCampos}>
        <CampoDePrazo rotulo="Prazo" data={data} hora={hora} aoMudar={(d, h) => { setData(d); setHora(h); }} desabilitado={doProcesso} erro={erros.prazo} />
        <CampoDeEscolha rotulo="Responsável" icone={User} valor={responsavel} opcoes={opcoesDePessoas(pessoas, atividade.currentRound.ownerId, nomeDe)} aoEscolher={setResponsavel} desabilitado={doProcesso} />
      </div>
      <Interruptor titulo="Avisar o responsável" descricao="Envia um lembrete 1 hora antes." />
    </ModalDeFormulario>
  );
}
