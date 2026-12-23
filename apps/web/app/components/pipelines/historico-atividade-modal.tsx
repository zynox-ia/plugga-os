"use client";

import { activityHistoryResponseSchema, type Activity, type ActivityHistoryEntry, type PipelinePerson } from "@plugga/shared";
import { History, X } from "lucide-react";
import { useEffect, useState } from "react";
import { lerErro } from "../../lib/clientes";
import { FecharModal, Modal } from "../modal";
import { formatarDataHoraCurta } from "../../lib/format";
import estilos from "./atividades-do-negocio.module.css";

const ROTULO = { created: "Criada", updated: "Atualizada", completed: "Concluída", reopened: "Reaberta", cancelled: "Cancelada" } as const;

export function HistoricoAtividadeModal({ atividade, pessoas, aoFechar }: { atividade: Activity; pessoas: PipelinePerson[]; aoFechar: () => void }) {
  const [entradas, setEntradas] = useState<ActivityHistoryEntry[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [pagina, setPagina] = useState<string | undefined>();
  const [tentativa, setTentativa] = useState(0);
  const [carregando, setCarregando] = useState(true);
  const [erro, setErro] = useState<string | null>(null);
  useEffect(() => {
    const controller = new AbortController();
    setCarregando(true); setErro(null);
    async function carregar() {
      try {
        const query = new URLSearchParams({ limit: "30" }); if (pagina) query.set("cursor", pagina);
        const resposta = await fetch(`/api/atividades/${atividade.id}/historico?${query}`, { cache: "no-store", signal: controller.signal });
        const dados: unknown = await resposta.json().catch(() => null);
        if (!resposta.ok) { if (!controller.signal.aborted) setErro(lerErro(dados, "Não foi possível carregar o histórico.").mensagem); return; }
        const historico = activityHistoryResponseSchema.safeParse(dados);
        if (!historico.success) { setErro("Não foi possível interpretar o histórico."); return; }
        if (!controller.signal.aborted) {
          setEntradas((anteriores) => [...new Map([...anteriores, ...historico.data.entries].map((entrada) => [entrada.id, entrada])).values()]);
          setCursor(historico.data.nextCursor);
        }
      } catch { if (!controller.signal.aborted) setErro("Sem conexão para carregar o histórico."); }
      finally { if (!controller.signal.aborted) setCarregando(false); }
    }
    void carregar(); return () => controller.abort();
  }, [atividade.id, pagina, tentativa]);
  const nome = (id: string | null, padrao: string) => pessoas.find((pessoa) => pessoa.id === id)?.name ?? padrao;
  return <Modal rotulo="Histórico da tarefa" aoFechar={aoFechar} className={estilos.dialogo}>
    <div className={estilos.formulario}>
      <header className={estilos.cabecalho}>
        <span className={estilos.icone} aria-hidden="true"><History size={22} strokeWidth={1.3} absoluteStrokeWidth /></span>
        <div className={estilos.titulos}><h2>Histórico da tarefa</h2><p>{atividade.title} · horários de Manaus</p></div>
        <FecharModal>{(fechar) => <button type="button" className={estilos.fechar} aria-label="Fechar" onClick={fechar}><X size={18} strokeWidth={1.3} absoluteStrokeWidth aria-hidden="true" /></button>}</FecharModal>
      </header>
      <div className={estilos.corpo}>
        {erro ? <div className={estilos.alerta} role="alert"><p>{erro}</p><button type="button" className={estilos.secundario} onClick={() => setTentativa((valor) => valor + 1)}>Tentar novamente</button></div> : null}
        <ol className={estilos.historico}>{entradas.map((entrada) => <li key={entrada.id} className={estilos.entrada}>
          <strong>{ROTULO[entrada.kind]} · rodada {entrada.snapshot.currentRound.number}</strong>
          <span>{formatarDataHoraCurta(entrada.occurredAt)} · {nome(entrada.actor.id, "Autor indisponível")}</span>
          <span>Responsável: {nome(entrada.snapshot.currentRound.ownerId, "Pessoa indisponível")} · Prazo: {formatarDataHoraCurta(entrada.snapshot.currentRound.dueAt)}</span>
          {entrada.snapshot.currentRound.outcome ? <p className={estilos.resultado}>{entrada.snapshot.currentRound.outcome.summary}</p> : null}
        </li>)}</ol>
        {carregando ? <p className={estilos.estadoDoHistorico} role="status">Carregando histórico…</p>
          : cursor ? <button type="button" className={estilos.secundario} onClick={() => setPagina(cursor)}>Carregar mais</button>
          : !entradas.length && !erro ? <p className={estilos.estadoDoHistorico}>Sem registros disponíveis.</p> : null}
      </div>
    </div>
  </Modal>;
}
