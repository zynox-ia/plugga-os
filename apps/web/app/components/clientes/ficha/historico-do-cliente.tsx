"use client";

import type { ClientHistoryEvent, ClientHistoryResponse } from "@plugga/shared";
import { ChevronDown, ClipboardList, FileText, type LucideIcon } from "lucide-react";
import { useEffect, useState } from "react";

import { enviar } from "../../../lib/clientes";
import { formatadorNoFuso } from "../../../lib/fuso";
import estilos from "./perfil.module.css";

const LIMITE_INICIAL = 3;
const formatoDoEvento = formatadorNoFuso("pt-BR", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" });

const ICONE_DO_EVENTO: Record<ClientHistoryEvent["source"], LucideIcon> = { contrato: FileText, proposta: ClipboardList, atividade: ClipboardList };

/** `10/12/2026 às 15:42` */
function quandoDoEvento(iso: string): string {
  const data = new Date(iso);
  return Number.isNaN(data.getTime()) ? "—" : formatoDoEvento.format(data).replace(", ", " às ");
}

/** Linha do tempo do cliente (`GET /api/clientes/:id/historico`): contratos, propostas e atividades, do mais recente ao mais antigo. */
export function useHistoricoDoCliente(clienteId: string) {
  const [estado, setEstado] = useState<{ situacao: "carregando" } | { situacao: "erro" } | { situacao: "pronto"; eventos: ClientHistoryEvent[] }>({ situacao: "carregando" });
  useEffect(() => {
    const controle = new AbortController();
    void (async () => {
      const resposta = await enviar<ClientHistoryResponse>(`/api/clientes/${encodeURIComponent(clienteId)}/historico`, "GET", undefined, controle.signal);
      if (controle.signal.aborted) return;
      setEstado(resposta.ok ? { situacao: "pronto", eventos: resposta.dados.events } : { situacao: "erro" });
    })();
    return () => controle.abort();
  }, [clienteId]);
  return estado;
}

/** Histórico do cliente (Figma 330:321385): 3 eventos em linha e "Ver mais N eventos". */
export function HistoricoDoCliente({ clienteId }: { clienteId: string }) {
  const historico = useHistoricoDoCliente(clienteId);
  const [expandido, setExpandido] = useState(false);
  const eventos = historico.situacao === "pronto" ? historico.eventos : [];
  const visiveis = expandido ? eventos : eventos.slice(0, LIMITE_INICIAL);
  const restantes = eventos.length - LIMITE_INICIAL;

  return (
    <section className={estilos.historico} aria-labelledby="perfil-historico">
      <h3 id="perfil-historico" className={estilos.titulo}>Histórico do cliente</h3>
      <div className={estilos.historicoCaixa}>
        {eventos.length === 0 ? (
          <p className={estilos.semEventos} role={historico.situacao === "carregando" ? "status" : historico.situacao === "erro" ? "alert" : undefined}>
            {historico.situacao === "carregando" ? "Carregando histórico…" : historico.situacao === "erro" ? "Não foi possível carregar o histórico." : "Ainda não há eventos registrados para este cliente."}
          </p>
        ) : (
          <ol className={estilos.eventos}>
            {visiveis.map((evento) => {
              const Icone = ICONE_DO_EVENTO[evento.source];
              return <li key={evento.id} className={estilos.evento}>
                <span className={estilos.marcador} aria-hidden="true"><span className={estilos.eventoIcone}><Icone size={16} strokeWidth={1.3} absoluteStrokeWidth /></span><span className={estilos.eventoLinha} /></span>
                <strong className={estilos.eventoTitulo}>{evento.title}</strong>
                <span className={estilos.eventoQuando}>{evento.author ? `${evento.author.name} · ` : ""}{quandoDoEvento(evento.occurredAt)}</span>
              </li>;
            })}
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
