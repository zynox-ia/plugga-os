"use client";

import type { Activity, PipelinePerson } from "@plugga/shared";
import { CalendarDays, Flag, ListTodo, MapPin, Mail, Phone, Plus, Save, Users } from "lucide-react";
import { useEffect, useId, useState } from "react";
import { horarioDeManaus, instanteEmManaus, validarHorarioDaAtividade, type DadosAgendamento } from "../../lib/agendamento-atividade";
import type { ErroDoFormulario } from "../../lib/clientes";
import { SeletorDePessoa, SeletorDaTarefa, PrazoDaTarefa, type OpcaoDaTarefa } from "./campos-da-atividade";
import { AreaDeTexto, CaixaDeTexto, CampoDaFicha } from "./campos-da-ficha";
import { IconeWhatsapp } from "./icone-whatsapp";
import { ModalDaAtividade, RodapeDaAtividade } from "./modal-da-atividade";
import estilos from "./atividades-do-negocio.module.css";

/** Nome do tipo nos cartões. */
export const TIPOS_ATIVIDADE = { task: "Tarefa", call: "Ligação", meeting: "Reunião", visit: "Visita" } as const;

/** Tipos do Figma 321:297746. WhatsApp e e-mail aparecem desabilitados: a API só tem visita, ligação, reunião e tarefa. */
const OPCOES_DE_TIPO: OpcaoDaTarefa[] = [
  { valor: "visit", rotulo: "Visita", icone: MapPin },
  { valor: "call", rotulo: "Ligação", icone: Phone },
  { valor: "meeting", rotulo: "Reunião", icone: Users },
  { valor: "whatsapp", rotulo: "WhatsApp", icone: IconeWhatsapp, desabilitada: true },
  { valor: "email", rotulo: "E-mail", icone: Mail, desabilitada: true },
  { valor: "task", rotulo: "Tarefa interna", icone: ListTodo },
];

const OPCOES_DE_PRIORIDADE: OpcaoDaTarefa[] = [
  { valor: "normal", rotulo: "Normal", icone: Flag },
  { valor: "medio", rotulo: "Médio", icone: Flag },
  { valor: "urgente", rotulo: "Urgente", icone: Flag },
];

/** Na criação, o início é o próprio prazo (o Figma só tem o campo Prazo); na edição o início já gravado é preservado. */
export function agendamentoInicial(ownerId: string, atividade?: Activity): DadosAgendamento {
  if (atividade) {
    return {
      type: atividade.type, title: atividade.title, notes: atividade.notes, priority: atividade.priority,
      ownerId: atividade.currentRound.ownerId, startsAt: horarioDeManaus(atividade.currentRound.startsAt), dueAt: horarioDeManaus(atividade.currentRound.dueAt),
    };
  }
  const agora = horarioDeManaus(new Date().toISOString());
  return { type: "task", title: "", notes: "", priority: "normal", ownerId, startsAt: agora, dueAt: agora };
}

export function validarAgendamento(dados: DadosAgendamento, pessoas: PipelinePerson[]): Record<string, string> {
  const erros: Record<string, string> = { ...validarHorarioDaAtividade(dados.startsAt, dados.dueAt) };
  // O prazo é obrigatório: sem ele o início derivado também some, e a mensagem fica no campo Prazo.
  if (!dados.dueAt) { erros.dueAt = "Informe o prazo com data e horário válidos."; delete erros.startsAt; }
  if (!dados.title.trim()) erros.title = "Informe o título.";
  else if (dados.title.trim().length > 120) erros.title = "Use até 120 caracteres.";
  if (dados.notes.trim().length > 2000) erros.notes = "Use até 2.000 caracteres.";
  if (!pessoas.some((pessoa) => pessoa.id === dados.ownerId)) erros.ownerId = "Selecione um responsável disponível.";
  return erros;
}

export function agendamentoParaEnvio(dados: DadosAgendamento): DadosAgendamento {
  return { ...dados, title: dados.title.trim(), notes: dados.notes.trim(), startsAt: instanteEmManaus(dados.startsAt)!, dueAt: instanteEmManaus(dados.dueAt || dados.startsAt)! };
}

export function CamposAgendamento({ dados, aoAlterar, pessoas, erros, inicioGravado, editando = false, agendaFixa = false, bloqueado = false }: {
  dados: DadosAgendamento; aoAlterar: (dados: DadosAgendamento) => void; pessoas: PipelinePerson[]; erros: Record<string, string>;
  /** Início já gravado da atividade em edição: o prazo só o puxa para trás se vier antes dele. */
  inicioGravado?: string; editando?: boolean; agendaFixa?: boolean; bloqueado?: boolean;
}) {
  const prefixo = useId();
  const id = (nome: string) => `${prefixo}-${nome}`;
  function alterar<K extends keyof DadosAgendamento>(campo: K, valor: DadosAgendamento[K]) { aoAlterar({ ...dados, [campo]: valor }); }
  function alterarPrazo(prazo: string) {
    const base = editando ? inicioGravado ?? dados.startsAt : "";
    aoAlterar({ ...dados, dueAt: prazo, startsAt: editando ? (prazo && prazo < base ? prazo : base) : prazo });
  }
  const erroDoPrazo = erros.dueAt ?? erros.startsAt;
  return <fieldset className={estilos.campos} disabled={bloqueado}>
    <div className={estilos.par}>
      <CampoDaFicha id={id("tipo")} rotulo="Tipo de tarefa">
        <SeletorDaTarefa id={id("tipo")} valor={dados.type} aoMudar={(valor) => alterar("type", valor as DadosAgendamento["type"])} icone={ListTodo} opcoes={OPCOES_DE_TIPO} desabilitado={editando || bloqueado} />
      </CampoDaFicha>
      <CampoDaFicha id={id("prioridade")} rotulo="Prioridade">
        <SeletorDaTarefa id={id("prioridade")} valor={dados.priority} aoMudar={(valor) => alterar("priority", valor as DadosAgendamento["priority"])} icone={Flag} opcoes={OPCOES_DE_PRIORIDADE} desabilitado={bloqueado} />
      </CampoDaFicha>
    </div>
    <CampoDaFicha id={id("titulo")} rotulo="Título da tarefa" erro={erros.title}>
      <CaixaDeTexto id={id("titulo")} icone={ListTodo} maxLength={120} required value={dados.title} invalido={!!erros.title} onChange={(evento) => alterar("title", evento.target.value)} />
    </CampoDaFicha>
    <div className={`${estilos.par} ${estilos.parPrazo}`}>
      <CampoDaFicha id={id("responsavel")} rotulo="Responsável" erro={erros.ownerId}>
        <SeletorDePessoa id={id("responsavel")} valor={dados.ownerId} aoMudar={(valor) => alterar("ownerId", valor)} pessoas={pessoas} desabilitado={agendaFixa || bloqueado} invalido={!!erros.ownerId} />
      </CampoDaFicha>
      <CampoDaFicha id={id("prazo")} rotulo="Prazo" erro={erroDoPrazo}>
        <PrazoDaTarefa id={id("prazo")} valor={dados.dueAt} aoMudar={alterarPrazo} desabilitado={agendaFixa || bloqueado} invalido={!!erroDoPrazo} />
      </CampoDaFicha>
    </div>
    <CampoDaFicha id={id("notas")} rotulo="Notas" erro={erros.notes}>
      <AreaDeTexto id={id("notas")} maxLength={2000} value={dados.notes} invalido={!!erros.notes} onChange={(evento) => alterar("notes", evento.target.value)} />
    </CampoDaFicha>
  </fieldset>;
}

export function AgendamentoAtividadeModal({ atividade, pessoas, ownerId, salvando, erro, aoSalvar, aoAlterarRascunho, aoFechar }: {
  atividade?: Activity; pessoas: PipelinePerson[]; ownerId: string; salvando: boolean; erro: ErroDoFormulario | null;
  aoSalvar: (dados: DadosAgendamento, requestId: string) => Promise<boolean>; aoFechar: () => void;
  aoAlterarRascunho: (alterado: boolean) => void;
}) {
  const [inicial] = useState(() => agendamentoInicial(ownerId, atividade));
  const [dados, setDados] = useState(inicial);
  const [requestId] = useState(() => crypto.randomUUID());
  const [erros, setErros] = useState<Record<string, string>>({});
  useEffect(() => { aoAlterarRascunho(JSON.stringify(dados) !== JSON.stringify(inicial)); }, [dados, inicial, aoAlterarRascunho]);
  useEffect(() => () => aoAlterarRascunho(false), [aoAlterarRascunho]);
  const fechar = () => { if (!salvando) aoFechar(); };
  return <ModalDaAtividade icone={CalendarDays} titulo={atividade ? "Editar tarefa" : "Nova tarefa"} subtitulo={atividade ? "Atualize o responsável e o prazo." : "Defina o responsável e o prazo."}
    aoFechar={fechar} animarSaida={!salvando}
    rodape={<RodapeDaAtividade rotulo={salvando ? "Salvando…" : atividade ? "Salvar tarefa" : "Criar tarefa"} icone={atividade ? Save : Plus} ocupado={salvando} />}
    aoEnviar={async () => {
      const validacao = validarAgendamento(dados, pessoas); setErros(validacao);
      if (!Object.keys(validacao).length && await aoSalvar(agendamentoParaEnvio(dados), requestId)) aoFechar();
    }}>
    {erro ? <p className={estilos.alerta} role="alert">{erro.mensagem}{erro.codigo === "CONFLITO_ESTADO" ? " Feche este formulário e recarregue as tarefas para conferir a versão atual." : ""}</p> : null}
    <CamposAgendamento dados={dados} aoAlterar={setDados} pessoas={pessoas} erros={{ ...erro?.porCampo, ...erros }} editando={!!atividade} inicioGravado={inicial.startsAt}
      agendaFixa={atividade?.origin === "process"} bloqueado={salvando} />
  </ModalDaAtividade>;
}
