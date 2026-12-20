"use client";

import type { Activity, ClientDetail, ClientOwner, ListActivitiesResponse } from "@plugga/shared";
import { ChevronDown, ClipboardList, FileText, User, type LucideIcon } from "lucide-react";
import { useEffect, useMemo, useState } from "react";

import { enviar } from "../../../lib/clientes";
import { useContratosDoCliente } from "./contratos-dados";
import estilos from "./perfil.module.css";
import { useDadosComerciais } from "./projetos-dados";

const LIMITE_INICIAL = 3;
const formatoDoEvento = new Intl.DateTimeFormat("pt-BR", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit", timeZone: "America/Manaus" });

type Evento = { id: string; titulo: string; quando: Date; autor: string | null; icone: LucideIcon };

const dataValida = (valor: string | null | undefined): Date | null => {
  if (!valor) return null;
  const data = new Date(valor);
  return Number.isNaN(data.getTime()) ? null : data;
};

/** `10/12/2026 às 15:42` */
const quandoDoEvento = (data: Date) => formatoDoEvento.format(data).replace(", ", " às ");

/**
 * Histórico do cliente (Figma 330:321385): só eventos que existem nos registros reais do cliente — cadastro,
 * contratos (criação e assinatura), propostas (criação e geração) e atividades concluídas. Nada é inventado.
 */
export function HistoricoDoCliente({ cliente, responsaveis }: { cliente: ClientDetail; responsaveis: ClientOwner[] }) {
  const { dados } = useDadosComerciais(cliente.id);
  const { estado: contratos } = useContratosDoCliente(cliente.id);
  const [concluidas, setConcluidas] = useState<Activity[] | null>(null);
  const [expandido, setExpandido] = useState(false);

  useEffect(() => {
    const controle = new AbortController();
    void (async () => {
      const resposta = await enviar<ListActivitiesResponse>(`/api/atividades?scope=target&clientId=${encodeURIComponent(cliente.id)}&bucket=completed&limit=20`, "GET", undefined, controle.signal);
      if (!controle.signal.aborted) setConcluidas(resposta.ok ? resposta.dados.activities : []);
    })();
    return () => controle.abort();
  }, [cliente.id]);

  const carregando = dados.estado === "carregando" || contratos.situacao === "carregando" || concluidas === null;

  const eventos = useMemo(() => {
    const lista: Evento[] = [];
    const nome = (id: string | null | undefined) => (id ? responsaveis.find((responsavel) => responsavel.id === id)?.name ?? null : null);
    const cadastro = dataValida(cliente.createdAt);
    if (cadastro) lista.push({ id: "cadastro", titulo: "Cliente cadastrado", quando: cadastro, autor: null, icone: User });
    if (contratos.situacao === "pronto") {
      for (const contrato of contratos.contratos) {
        const criado = dataValida(contrato.createdAt);
        if (criado) lista.push({ id: `contrato-criado-${contrato.id}`, titulo: "Contrato criado", quando: criado, autor: contrato.ownerName, icone: FileText });
        const assinado = dataValida(contrato.signedAt);
        if (assinado) lista.push({ id: `contrato-assinado-${contrato.id}`, titulo: "Contrato assinado", quando: assinado, autor: contrato.ownerName, icone: FileText });
      }
    }
    if (dados.estado === "pronto") {
      for (const { proposta } of dados.propostas) {
        const criada = dataValida(proposta.createdAt);
        if (criada) lista.push({ id: `proposta-criada-${proposta.id}`, titulo: `Proposta nº ${proposta.number} criada`, quando: criada, autor: null, icone: ClipboardList });
        if (proposta.status === "generated") {
          const gerada = dataValida(proposta.updatedAt);
          if (gerada && criada && gerada.getTime() !== criada.getTime()) lista.push({ id: `proposta-gerada-${proposta.id}`, titulo: `Proposta nº ${proposta.number} gerada`, quando: gerada, autor: null, icone: ClipboardList });
        }
      }
    }
    for (const atividade of concluidas ?? []) {
      const feita = dataValida(atividade.currentRound.completedAt);
      if (feita) lista.push({ id: `atividade-${atividade.id}`, titulo: `Atividade concluída: ${atividade.title}`, quando: feita, autor: nome(atividade.currentRound.ownerId), icone: ClipboardList });
    }
    return lista.sort((a, b) => b.quando.getTime() - a.quando.getTime());
  }, [cliente.createdAt, contratos, dados, concluidas, responsaveis]);

  const visiveis = expandido ? eventos : eventos.slice(0, LIMITE_INICIAL);
  const restantes = eventos.length - LIMITE_INICIAL;

  return (
    <section className={estilos.historico} aria-labelledby="perfil-historico">
      <h3 id="perfil-historico" className={estilos.titulo}>Histórico do cliente</h3>
      <div className={estilos.historicoCaixa}>
        {eventos.length === 0 ? <p className={estilos.semEventos} role={carregando ? "status" : undefined}>{carregando ? "Carregando histórico…" : "Ainda não há eventos registrados para este cliente."}</p> : (
          <ol className={estilos.eventos}>
            {visiveis.map((evento) => <li key={evento.id} className={estilos.evento}>
              <span className={estilos.marcador} aria-hidden="true"><span className={estilos.eventoIcone}><evento.icone size={16} strokeWidth={1.3} absoluteStrokeWidth /></span><span className={estilos.eventoLinha} /></span>
              <strong className={estilos.eventoTitulo}>{evento.titulo}</strong>
              <span className={estilos.eventoQuando}>{evento.autor ? `${evento.autor} · ` : ""}{quandoDoEvento(evento.quando)}</span>
            </li>)}
          </ol>
        )}
        {restantes > 0 ? <>
          <hr className={estilos.divisor} />
          <button type="button" className={estilos.verMais} aria-expanded={expandido} onClick={() => setExpandido((valor) => !valor)}>
            {expandido ? "Ver menos eventos" : `Ver mais ${restantes} ${restantes === 1 ? "evento" : "eventos"}`}<ChevronDown size={16} strokeWidth={1.3} absoluteStrokeWidth aria-hidden="true" data-aberto={expandido ? "true" : undefined} />
          </button>
        </> : null}
      </div>
    </section>
  );
}
