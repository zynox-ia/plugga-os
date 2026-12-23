"use client";

import {
  activityHistoryResponseSchema, listActivitiesResponseSchema,
  type Activity, type ActivityHistoryEntry, type CreateActivityRequest, type CompleteActivityResponse, type CreateActivitiesBatchRequest, type CreateActivitiesBatchResponse, type UpdateActivityRequest,
} from "@plugga/shared";
import { useCallback, useEffect, useRef, useState } from "react";
import type { DadosAgendamento } from "../../lib/agendamento-atividade";
import { enviar, lerErro, type ErroDoFormulario } from "../../lib/clientes";

export type EscopoDaAgenda = "team" | "mine";

type Balde = "all" | "cancelled";

async function carregarTodas(escopo: EscopoDaAgenda, balde: Balde, sinal: AbortSignal): Promise<{ ok: true; atividades: Activity[] } | { ok: false; status: number; erro: ErroDoFormulario }> {
  const registros = new Map<string, Activity>();
  const cursores = new Set<string>();
  let cursor: string | null = null;
  do {
    const consulta = new URLSearchParams({ scope: escopo, bucket: balde, limit: "100" });
    if (cursor) consulta.set("cursor", cursor);
    const resposta = await fetch(`/api/atividades?${consulta}`, { cache: "no-store", signal: sinal });
    const dados: unknown = await resposta.json().catch(() => null);
    if (!resposta.ok) return { ok: false, status: resposta.status, erro: lerErro(dados, "Não foi possível carregar as atividades.") };
    const pagina = listActivitiesResponseSchema.safeParse(dados);
    if (!pagina.success) return { ok: false, status: 200, erro: { mensagem: "Não foi possível interpretar a lista de atividades. Recarregue e tente novamente.", porCampo: {} } };
    for (const atividade of pagina.data.activities) registros.set(atividade.id, atividade);
    cursor = pagina.data.nextCursor;
    if (cursor && cursores.has(cursor)) return { ok: false, status: 200, erro: { mensagem: "Não foi possível completar a lista de atividades. Recarregue e tente novamente.", porCampo: {} } };
    if (cursor) cursores.add(cursor);
  } while (cursor);
  return { ok: true, atividades: [...registros.values()] };
}

/**
 * Atividades da agenda: a equipe inteira para quem gerencia o CRM e, se a API
 * recusar o escopo da equipe (403), só as da própria pessoa. Pagina a API até o
 * fim; filtros e páginas da tela são aplicados no cliente sobre essa lista.
 */
export function useAgendaDeAtividades() {
  const [atividades, setAtividades] = useState<Activity[]>([]);
  const [escopo, setEscopo] = useState<EscopoDaAgenda>("team");
  const [carregando, setCarregando] = useState(true);
  const [erroDeCarga, setErroDeCarga] = useState<string | null>(null);
  const [salvando, setSalvando] = useState(false);
  const [erro, setErro] = useState<ErroDoFormulario | null>(null);
  const [revisao, setRevisao] = useState(0);
  const pendente = useRef(false);

  useEffect(() => {
    const controle = new AbortController();
    setCarregando(true); setErroDeCarga(null);
    (async () => {
      try {
        let resultado = await carregarTodas("team", "all", controle.signal);
        let usado: EscopoDaAgenda = "team";
        if (!resultado.ok && resultado.status === 403) { resultado = await carregarTodas("mine", "all", controle.signal); usado = "mine"; }
        if (controle.signal.aborted) return;
        if (!resultado.ok) { setErroDeCarga(resultado.erro.mensagem); return; }
        // As canceladas vêm num balde à parte; se só elas falharem, a agenda abre sem elas.
        const canceladas = await carregarTodas(usado, "cancelled", controle.signal);
        if (controle.signal.aborted) return;
        // "all" pode já trazer as canceladas: junta por id para nenhuma aparecer duas vezes.
        const porId = new Map(resultado.atividades.map((atividade) => [atividade.id, atividade]));
        if (canceladas.ok) for (const atividade of canceladas.atividades) porId.set(atividade.id, atividade);
        setAtividades([...porId.values()]);
        setEscopo(usado);
      } catch (falha) {
        if (!controle.signal.aborted) setErroDeCarga(falha instanceof Error && !(falha instanceof TypeError) ? falha.message : "Sem conexão para carregar as atividades.");
      } finally {
        if (!controle.signal.aborted) setCarregando(false);
      }
    })();
    return () => controle.abort();
  }, [revisao]);

  const aplicar = useCallback((recebidas: Activity[]) => setAtividades((atuais) => {
    const porId = new Map(atuais.map((atividade) => [atividade.id, atividade]));
    for (const atividade of recebidas) porId.set(atividade.id, atividade);
    return [...porId.values()];
  }), []);

  async function executar<T>(url: string, metodo: "POST" | "PATCH", dados: unknown): Promise<T | null> {
    if (pendente.current) return null;
    pendente.current = true; setSalvando(true); setErro(null);
    try {
      const resposta = await enviar<T>(url, metodo, dados);
      if (!resposta.ok) { setErro(resposta.erro); return null; }
      return resposta.dados;
    } finally { pendente.current = false; setSalvando(false); }
  }

  return {
    atividades, escopo, carregando, erroDeCarga, salvando, erro,
    recarregar: () => { if (!pendente.current) setRevisao((valor) => valor + 1); },
    limparErro: () => setErro(null),
    async criar(dados: Omit<CreateActivityRequest, keyof DadosAgendamento> & DadosAgendamento) {
      const criada = await executar<Activity>("/api/atividades", "POST", dados);
      if (criada) aplicar([criada]);
      return criada;
    },
    async atualizar(atividade: Activity, dados: Omit<UpdateActivityRequest, "version">) {
      const atualizada = await executar<Activity>(`/api/atividades/${atividade.id}`, "PATCH", { ...dados, version: atividade.version });
      if (atualizada) aplicar([atualizada]);
      return atualizada;
    },
    async concluir(atividade: Activity) {
      const resultado = await executar<CompleteActivityResponse>(`/api/atividades/${atividade.id}/conclusao`, "POST", {
        version: atividade.version, roundId: atividade.currentRound.id, outcome: {},
      });
      if (resultado) aplicar([resultado.activity, ...(resultado.nextActivity ? [resultado.nextActivity] : [])]);
      return resultado;
    },
    /** Cancela a atividade; a API devolve a atividade já cancelada, que continua na agenda com o selo Cancelada. */
    async cancelar(atividade: Activity) {
      const cancelada = await executar<Activity>(`/api/atividades/${atividade.id}/cancelamento`, "POST", {
        version: atividade.version, roundId: atividade.currentRound.id,
      });
      if (cancelada) aplicar([cancelada]);
      return cancelada;
    },
    /** "Criar atividades" (10I): uma por negócio, tudo ou nada. O mesmo `requestId` repetido devolve as mesmas. */
    async criarEmLote(dados: CreateActivitiesBatchRequest) {
      const criadas = await executar<CreateActivitiesBatchResponse>("/api/atividades/lote", "POST", dados);
      // Recarrega em vez de só acrescentar: uma carga ainda em andamento não pode sobrescrever as criadas.
      if (criadas) setRevisao((valor) => valor + 1);
      return criadas;
    },
    async historico(atividadeId: string, sinal?: AbortSignal): Promise<ActivityHistoryEntry[] | null> {
      try {
        const resposta = await fetch(`/api/atividades/${atividadeId}/historico?limit=100`, { cache: "no-store", signal: sinal });
        const dados: unknown = await resposta.json().catch(() => null);
        if (!resposta.ok) return null;
        const lido = activityHistoryResponseSchema.safeParse(dados);
        return lido.success ? lido.data.entries : null;
      } catch { return null; }
    },
  };
}

export type ControleDaAgenda = ReturnType<typeof useAgendaDeAtividades>;
