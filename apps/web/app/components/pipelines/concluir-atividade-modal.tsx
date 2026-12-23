"use client";

import type { Activity, CompleteActivityRequest, PipelinePerson } from "@plugga/shared";
import { Check, CircleCheck } from "lucide-react";
import { useEffect, useId, useState } from "react";
import type { DadosAgendamento } from "../../lib/agendamento-atividade";
import type { ErroDoFormulario } from "../../lib/clientes";
import { agendamentoInicial, agendamentoParaEnvio, CamposAgendamento, validarAgendamento } from "./agendamento-atividade-form";
import { AreaDeTexto, CampoDaFicha } from "./campos-da-ficha";
import { ModalDaAtividade, RodapeDaAtividade } from "./modal-da-atividade";
import estilos from "./atividades-do-negocio.module.css";

export function ConcluirAtividadeModal({ atividade, pessoas, podeCriar, salvando, erro, aoConcluir, aoAlterarRascunho, aoFechar }: {
  atividade: Activity; pessoas: PipelinePerson[]; podeCriar: boolean; salvando: boolean; erro: ErroDoFormulario | null;
  aoConcluir: (dados: Omit<CompleteActivityRequest, "version" | "roundId" | "nextAction"> & { nextAction?: DadosAgendamento }) => Promise<boolean>; aoFechar: () => void;
  aoAlterarRascunho: (alterado: boolean) => void;
}) {
  const prefixo = useId();
  const [resultado, setResultado] = useState("");
  const [agendarProxima, setAgendarProxima] = useState(false);
  const [baseDaProxima] = useState(() => agendamentoInicial(atividade.currentRound.ownerId));
  const [proxima, setProxima] = useState(baseDaProxima);
  const [erros, setErros] = useState<Record<string, string>>({});
  useEffect(() => { aoAlterarRascunho(resultado !== "" || agendarProxima); }, [resultado, agendarProxima, aoAlterarRascunho]);
  useEffect(() => () => aoAlterarRascunho(false), [aoAlterarRascunho]);
  const errosProxima = Object.fromEntries(Object.entries(erro?.porCampo ?? {}).filter(([campo]) => campo.startsWith("nextAction.")).map(([campo, mensagem]) => [campo.slice(11), mensagem]));
  const erroDoResultado = erros.summary ?? erro?.porCampo["outcome.summary"];
  return <ModalDaAtividade icone={CircleCheck} titulo="Concluir tarefa" subtitulo={atividade.title} animarSaida={!salvando}
    aoFechar={() => { if (!salvando) aoFechar(); }}
    rodape={<RodapeDaAtividade rotulo={salvando ? "Concluindo…" : "Concluir tarefa"} icone={Check} ocupado={salvando} />}
    aoEnviar={async () => {
      const validacao = agendarProxima ? validarAgendamento(proxima, pessoas) : {};
      if (!resultado.trim()) validacao.summary = "Registre o resultado e a evidência da tarefa.";
      setErros(validacao);
      if (Object.keys(validacao).length) return;
      if (await aoConcluir({ outcome: { summary: resultado.trim(), documentIds: [] }, ...(agendarProxima ? { nextAction: agendamentoParaEnvio(proxima) } : {}) })) aoFechar();
    }}>
    {erro ? <p className={estilos.alerta} role="alert">{erro.mensagem}{erro.codigo === "CONFLITO_ESTADO" ? " Feche este formulário e recarregue as tarefas para conferir a versão atual." : ""}</p> : null}
    <CampoDaFicha id={`${prefixo}-resultado`} rotulo="Resultado e evidência" obrigatorio erro={erroDoResultado}>
      <AreaDeTexto id={`${prefixo}-resultado`} maxLength={2000} required disabled={salvando} value={resultado} invalido={!!erroDoResultado} onChange={(evento) => setResultado(evento.target.value)} />
    </CampoDaFicha>
    {podeCriar ? <label className={estilos.checagem}>
      <input type="checkbox" checked={agendarProxima} disabled={salvando} onChange={(evento) => setAgendarProxima(evento.target.checked)} />
      <span>Agendar a próxima tarefa</span>
    </label> : null}
    {agendarProxima ? <section className={estilos.secao} aria-label="Próxima tarefa">
      <h3>Próxima tarefa</h3>
      <CamposAgendamento dados={proxima} aoAlterar={setProxima} base={baseDaProxima} pessoas={pessoas} erros={{ ...errosProxima, ...erros }} bloqueado={salvando} />
    </section> : null}
  </ModalDaAtividade>;
}
