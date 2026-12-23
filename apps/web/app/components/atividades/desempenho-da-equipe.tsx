"use client";

import type { Activity } from "@plugga/shared";
import { useMemo, useState } from "react";

import { atividadesPorResponsavel, concluidasPorSemana, entregasNoPrazo } from "./agenda-de-atividades";
import estilos from "./atividades.module.css";
import { SeletorDeResponsavel, type OpcaoDeResponsavel } from "./seletor-de-responsavel";

const RAIO = 56.5;
const CIRCUNFERENCIA = 2 * Math.PI * RAIO;

/**
 * Desempenho da equipe (Figma 341:139271), calculado sobre as atividades já carregadas:
 * por responsável (30 dias), entregas no prazo das concluídas e concluídas por semana.
 * As entregas contam concluídas no prazo, concluídas depois do prazo e canceladas.
 */
export function DesempenhoDaEquipe({ atividades, agora, nomeDaPessoa }: { atividades: readonly Activity[]; agora: Date; nomeDaPessoa: (id: string) => string }) {
  const [responsavelId, setResponsavelId] = useState("todos");
  const opcoes: OpcaoDeResponsavel[] = useMemo(() => {
    const quantidades = new Map<string, number>();
    for (const atividade of atividades) quantidades.set(atividade.currentRound.ownerId, (quantidades.get(atividade.currentRound.ownerId) ?? 0) + 1);
    return [...quantidades.entries()].map(([id, quantidade]) => ({ id, nome: nomeDaPessoa(id), quantidade })).sort((a, b) => a.nome.localeCompare(b.nome, "pt-BR"));
  }, [atividades, nomeDaPessoa]);
  const doFiltro = useMemo(() => (responsavelId === "todos" ? atividades : atividades.filter((atividade) => atividade.currentRound.ownerId === responsavelId)), [atividades, responsavelId]);

  const linhas = useMemo(() => atividadesPorResponsavel(doFiltro, agora).slice(0, 6), [doFiltro, agora]);
  const maior = Math.max(1, ...linhas.map((linha) => linha.total));
  const entregas = entregasNoPrazo(doFiltro);
  const parte = (quantidade: number) => (entregas.total ? (quantidade / entregas.total) * 100 : 0);
  const percentualNoPrazo = Math.round(parte(entregas.noPrazo));
  const percentualCanceladas = Math.round(parte(entregas.canceladas));
  const percentualAtrasadas = entregas.total ? Math.max(0, 100 - percentualNoPrazo - percentualCanceladas) : 0;
  const semanas = concluidasPorSemana(doFiltro, agora);
  const maiorSemana = Math.max(1, ...semanas);
  const escopo = responsavelId === "todos" ? "Time inteiro" : nomeDaPessoa(responsavelId);
  const arco = (percentual: number) => (percentual / 100) * CIRCUNFERENCIA;

  return (
    <section className={estilos.desempenho} aria-label="Desempenho da equipe">
      <div className={estilos.desempenhoTopo}>
        <h2 className={estilos.desempenhoTitulo}>Desempenho da equipe</h2>
        <SeletorDeResponsavel compacto opcoes={opcoes} total={atividades.length} valor={responsavelId} aoEscolher={setResponsavelId} />
      </div>
      <div className={estilos.graficos}>
        <article className={estilos.grafico} aria-label="Atividades por responsável">
          <div className={estilos.graficoTitulo}><h3>Atividades por responsável</h3><span>Últimos 30 dias</span></div>
          <div className={estilos.legenda} aria-hidden="true">
            <span><i style={{ background: "#00af88" }} />Concluídas</span>
            <span><i style={{ background: "#f5a524" }} />Pendentes</span>
            <span><i style={{ background: "#e5484d" }} />Atrasadas</span>
          </div>
          {linhas.length ? (
            <div className={estilos.barras}>
              {linhas.map((linha) => (
                <div key={linha.responsavelId} className={estilos.barraLinha}>
                  <span className={estilos.barraNome}>{nomeDaPessoa(linha.responsavelId)}</span>
                  <div className={estilos.barraTrilha}>
                    <div className={estilos.barra} style={{ width: `${(linha.total / maior) * 100}%` }} role="img" aria-label={`${linha.concluidas} concluídas, ${linha.pendentes} pendentes, ${linha.atrasadas} atrasadas`}>
                      <i style={{ flex: linha.concluidas, background: "#00af88" }} />
                      <i style={{ flex: linha.pendentes, background: "#f5a524" }} />
                      <i style={{ flex: linha.atrasadas, background: "#e5484d" }} />
                    </div>
                  </div>
                  <span className={estilos.barraTotal}>{linha.total}</span>
                </div>
              ))}
            </div>
          ) : <p className={estilos.semDados}>Sem atividades nos últimos 30 dias.</p>}
        </article>

        <article className={estilos.grafico} aria-label="Entregas no prazo">
          <div className={estilos.graficoTitulo}><h3>Entregas no prazo</h3><span>Atividades concluídas</span></div>
          <div className={estilos.donutLinha}>
            <div className={estilos.donut}>
              <svg width="135" height="135" viewBox="0 0 135 135" aria-hidden="true">
                <circle cx="67.5" cy="67.5" r={RAIO} fill="none" stroke="#e3eceb" strokeWidth="22" />
                {entregas.total ? <circle cx="67.5" cy="67.5" r={RAIO} fill="none" stroke="#00af88" strokeWidth="22" strokeDasharray={`${arco(percentualNoPrazo)} ${CIRCUNFERENCIA}`} /> : null}
                {percentualAtrasadas ? <circle cx="67.5" cy="67.5" r={RAIO} fill="none" stroke="#e5484d" strokeWidth="22" strokeDasharray={`${arco(percentualAtrasadas)} ${CIRCUNFERENCIA}`} strokeDashoffset={-arco(percentualNoPrazo)} /> : null}
                {percentualCanceladas ? <circle cx="67.5" cy="67.5" r={RAIO} fill="none" stroke="#afc2c2" strokeWidth="22" strokeDasharray={`${arco(percentualCanceladas)} ${CIRCUNFERENCIA}`} strokeDashoffset={-arco(percentualNoPrazo + percentualAtrasadas)} /> : null}
              </svg>
              <div className={estilos.donutCentro}><strong>{entregas.total ? `${percentualNoPrazo}%` : "—"}</strong><span>no prazo</span></div>
            </div>
            <div className={estilos.legendaDonut}>
              <div><i style={{ background: "#00af88" }} />No prazo<strong>{entregas.total ? `${percentualNoPrazo}%` : "—"}</strong></div>
              <div><i style={{ background: "#e5484d" }} />Atrasadas<strong>{entregas.total ? `${percentualAtrasadas}%` : "—"}</strong></div>
              <div><i style={{ background: "#afc2c2" }} />Canceladas<strong>{entregas.total ? `${percentualCanceladas}%` : "—"}</strong></div>
            </div>
          </div>
        </article>

        <article className={estilos.grafico} aria-label="Concluídas por semana">
          <div className={estilos.graficoTitulo}><h3>Concluídas por semana</h3><span>{escopo} · {semanas.length} semanas</span></div>
          <div className={estilos.colunas}>
            {semanas.map((quantidade, indice) => (
              <div key={indice} className={estilos.coluna} data-atual={indice === semanas.length - 1 || undefined}>
                <strong>{quantidade}</strong>
                <i style={{ height: Math.max(3, Math.round((quantidade / maiorSemana) * 122)) }} />
                <span>S{indice + 1}</span>
              </div>
            ))}
          </div>
        </article>
      </div>
    </section>
  );
}
