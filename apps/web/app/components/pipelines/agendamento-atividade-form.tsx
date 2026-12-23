"use client";

import type { Activity, PipelinePerson } from "@plugga/shared";
import { CalendarDays, Flag, ListTodo, MapPin, Mail, Phone, Plus, Save, Users } from "lucide-react";
import { useEffect, useId, useState, type ReactNode } from "react";
import { horarioDaPessoa, instanteDaPessoa, validarHorarioDaAtividade, type DadosAgendamento, type DadosDoFormulario } from "../../lib/agendamento-atividade";
import type { ErroDoFormulario } from "../../lib/clientes";
import { DIA_INVALIDO, SeletorDePessoa, SeletorDaTarefa, PrazoDaTarefa, type OpcaoDaTarefa } from "./campos-da-atividade";
import { AreaDeTexto, CaixaDeTexto, CampoDaFicha } from "./campos-da-ficha";
import { IconeWhatsapp } from "./icone-whatsapp";
import { ModalDaAtividade, RodapeDaAtividade } from "./modal-da-atividade";
import { HORARIO_PADRAO_DO_PRAZO, TIPO_NA_API } from "./tarefas-contrato";
import estilos from "./atividades-do-negocio.module.css";

/** Nome do tipo nos cartões. */
export const TIPOS_ATIVIDADE: Record<string, string> = { task: "Tarefa", internal_task: "Tarefa interna", call: "Ligação", meeting: "Reunião", visit: "Visita", whatsapp: "WhatsApp", email: "E-mail" };

/** Tipos do Figma 321:297746. WhatsApp e e-mail dependem de API (ver tarefas-contrato.ts). */
const OPCOES_DE_TIPO: OpcaoDaTarefa[] = [
  { valor: "visit", rotulo: "Visita", icone: MapPin },
  { valor: "call", rotulo: "Ligação", icone: Phone },
  { valor: "meeting", rotulo: "Reunião", icone: Users },
  { valor: "whatsapp", rotulo: "WhatsApp", icone: IconeWhatsapp },
  { valor: "email", rotulo: "E-mail", icone: Mail },
  { valor: "internal_task", rotulo: "Tarefa interna", icone: ListTodo },
];

const OPCOES_DE_PRIORIDADE: OpcaoDaTarefa[] = [
  { valor: "normal", rotulo: "Normal", icone: Flag },
  { valor: "medio", rotulo: "Médio", icone: Flag },
  { valor: "urgente", rotulo: "Urgente", icone: Flag },
];

/** Sem prazo por padrão (o Figma só tem o campo Prazo, só a data). O início fica no instante de abrir o formulário e só segue o prazo quando há um. */
export function agendamentoInicial(ownerId: string, atividade?: Activity): DadosDoFormulario {
  if (atividade) {
    return {
      type: atividade.type, title: atividade.title, notes: atividade.notes, priority: atividade.priority,
      ownerId: atividade.currentRound.ownerId, startsAt: horarioDaPessoa(atividade.currentRound.startsAt),
      dueAt: atividade.currentRound.dueAt ? horarioDaPessoa(atividade.currentRound.dueAt) : "",
    };
  }
  return { type: "internal_task", title: "", notes: "", priority: "normal", ownerId, startsAt: horarioDaPessoa(new Date().toISOString()), dueAt: "" };
}

export function validarAgendamento(dados: DadosDoFormulario, pessoas: PipelinePerson[]): Record<string, string> {
  const erros: Record<string, string> = { ...validarHorarioDaAtividade(dados.startsAt, dados.dueAt) };
  if (!dados.title.trim()) erros.title = "Informe o título.";
  else if (dados.title.trim().length > 120) erros.title = "Use até 120 caracteres.";
  if (dados.notes.trim().length > 2000) erros.notes = "Use até 2.000 caracteres.";
  if (!pessoas.some((pessoa) => pessoa.id === dados.ownerId)) erros.ownerId = "Selecione um responsável disponível.";
  return erros;
}

export function agendamentoParaEnvio({ dueAt, ...dados }: DadosDoFormulario): DadosAgendamento {
  return {
    ...dados, type: TIPO_NA_API[dados.type] ?? dados.type, title: dados.title.trim(), notes: dados.notes.trim(), startsAt: instanteDaPessoa(dados.startsAt)!,
    ...(dueAt ? { dueAt: instanteDaPessoa(dueAt)! } : {}),
  };
}

export function CamposAgendamento({ dados, aoAlterar, pessoas, erros, base, editando = false, agendaFixa = false, bloqueado = false }: {
  dados: DadosDoFormulario; aoAlterar: (dados: DadosDoFormulario) => void; pessoas: PipelinePerson[]; erros: Record<string, string>;
  /** Valores com que o formulário abriu: o início só segue o prazo quando há um, e na edição o horário gravado é preservado. */
  base: DadosDoFormulario; editando?: boolean; agendaFixa?: boolean; bloqueado?: boolean;
}) {
  const prefixo = useId();
  const id = (nome: string) => `${prefixo}-${nome}`;
  function alterar<K extends keyof DadosDoFormulario>(campo: K, valor: DadosDoFormulario[K]) { aoAlterar({ ...dados, [campo]: valor }); }
  /** O Figma só tem a data: o horário é o já gravado (edição) ou o padrão interno. */
  function alterarPrazo(dia: string) {
    if (dia === "" || dia === DIA_INVALIDO) { aoAlterar({ ...dados, dueAt: dia, startsAt: base.startsAt }); return; }
    const hora = base.dueAt.slice(11, 16) || HORARIO_PADRAO_DO_PRAZO;
    const prazo = `${dia}T${hora}`;
    aoAlterar({ ...dados, dueAt: prazo, startsAt: editando ? (prazo < base.startsAt ? prazo : base.startsAt) : prazo });
  }
  const erroDoPrazo = erros.dueAt ?? erros.startsAt;
  return <fieldset className={estilos.campos} disabled={bloqueado}>
    <div className={estilos.par}>
      <CampoDaFicha id={id("tipo")} rotulo="Tipo de tarefa">
        <SeletorDaTarefa id={id("tipo")} valor={dados.type === "task" ? "internal_task" : dados.type} aoMudar={(valor) => alterar("type", valor as DadosDoFormulario["type"])} icone={ListTodo} opcoes={OPCOES_DE_TIPO} desabilitado={editando || bloqueado} />
      </CampoDaFicha>
      <CampoDaFicha id={id("prioridade")} rotulo="Prioridade">
        <SeletorDaTarefa id={id("prioridade")} valor={dados.priority} aoMudar={(valor) => alterar("priority", valor as DadosDoFormulario["priority"])} icone={Flag} opcoes={OPCOES_DE_PRIORIDADE} desabilitado={bloqueado} />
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
        <PrazoDaTarefa id={id("prazo")} valor={dados.dueAt === DIA_INVALIDO ? DIA_INVALIDO : dados.dueAt.slice(0, 10)} aoMudar={alterarPrazo} desabilitado={agendaFixa || bloqueado} invalido={!!erroDoPrazo} />
      </CampoDaFicha>
    </div>
    <CampoDaFicha id={id("notas")} rotulo="Notas" erro={erros.notes}>
      <AreaDeTexto id={id("notas")} maxLength={2000} value={dados.notes} invalido={!!erros.notes} onChange={(evento) => alterar("notes", evento.target.value)} />
    </CampoDaFicha>
  </fieldset>;
}

export function AgendamentoAtividadeModal({ atividade, pessoas, ownerId, salvando, erro, aoSalvar, aoAlterarRascunho, aoFechar, antes, validarAntes }: {
  /** Campo que vem antes dos da tarefa (a agenda escolhe o lead ou cliente) e a sua conferência, junto das outras. */
  antes?: ReactNode; validarAntes?: () => boolean;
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
      const antesOk = validarAntes?.() ?? true;
      if (antesOk && !Object.keys(validacao).length && await aoSalvar(agendamentoParaEnvio(dados), requestId)) aoFechar();
    }}>
    {erro ? <p className={estilos.alerta} role="alert">{erro.mensagem}{erro.codigo === "CONFLITO_ESTADO" ? " Feche este formulário e recarregue as tarefas para conferir a versão atual." : ""}</p> : null}
    {antes}
    <CamposAgendamento dados={dados} aoAlterar={setDados} pessoas={pessoas} erros={{ ...erro?.porCampo, ...erros }} editando={!!atividade} base={inicial}
      agendaFixa={atividade?.origin === "process"} bloqueado={salvando} />
  </ModalDaAtividade>;
}
