"use client";

import type { Activity } from "@plugga/shared";
import { ArrowRight, ArrowUpRight, Bell, Briefcase, Check, Clock, FileText, MapPin, User } from "lucide-react";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";

import {
  diaDaSemanaLongo, diaDoMes, duracaoPorExtenso, estadoDaAtividade, eventosDoHistorico, horaDoInstante, inicioRelativo, instanteDoHistorico, mesAbreviadoMaiusculo, TIPOS_DA_AGENDA,
  type EventoDoHistorico,
} from "./agenda-de-atividades";
import estilos from "./modal-de-atividade.module.css";
import { BotaoFechar } from "./modal-de-formulario";
import { Modal } from "../modal";
import { podeCancelar, podeConcluir, podeReagendar } from "./menu-da-atividade";
import { ICONE_DO_TIPO, SeloDeEstado } from "./pecas";

/** 10D · Detalhes da atividade: negócio, responsável, local (com "Ver no mapa"), observações e histórico. Lembrete aparece com "—": a API não o guarda. */
export function DetalhesDaAtividadeModal({ atividade, podeEditar, agora, nomeDoAlvo, hrefDoNegocio, nomeDaPessoa, carregarHistorico, aoReagendar, aoConcluir, aoCancelar, aoFechar }: {
  atividade: Activity; podeEditar: boolean; agora: Date; nomeDoAlvo: string; hrefDoNegocio: string | null; nomeDaPessoa: (id: string | null) => string;
  carregarHistorico: (id: string, sinal: AbortSignal) => Promise<Parameters<typeof eventosDoHistorico>[0] | null>;
  aoReagendar: () => void; aoConcluir: () => void; aoCancelar: () => void; aoFechar: () => void;
}) {
  const [entradas, setEntradas] = useState<Parameters<typeof eventosDoHistorico>[0] | null>(null);
  const carregar = useRef(carregarHistorico);
  carregar.current = carregarHistorico;
  useEffect(() => {
    const controle = new AbortController();
    void carregar.current(atividade.id, controle.signal).then((recebidas) => { if (!controle.signal.aborted) setEntradas(recebidas ?? []); });
    return () => controle.abort();
  }, [atividade.id, atividade.version]);
  const eventos: EventoDoHistorico[] | null = entradas ? eventosDoHistorico(entradas, nomeDaPessoa) : null;

  const estado = estadoDaAtividade(atividade, agora);
  const inicio = atividade.currentRound.startsAt;
  const fim = atividade.currentRound.dueAt;
  const Icone = ICONE_DO_TIPO[atividade.type];
  const local = atividade.location?.trim() || null;
  return (
    <Modal rotulo={atividade.title} aoFechar={aoFechar} className={`${estilos.dialogo} ${estilos.larga}`}>
      <header className={estilos.hero}>
        <div className={estilos.heroTopo}>
          <SeloDeEstado estado={estado} />
          <span className={estilos.tipo}>{TIPOS_DA_AGENDA[atividade.type]}</span>
          <BotaoFechar aoFechar={aoFechar} />
        </div>
        <div className={estilos.heroTitulo}>
          <span className={estilos.heroIcone} aria-hidden="true"><Icone size={26} strokeWidth={1.3} absoluteStrokeWidth /></span>
          <div className={estilos.heroTexto}><h2>{atividade.title}</h2><p>{nomeDoAlvo}</p></div>
        </div>
        <div className={estilos.quando}>
          <div className={estilos.quandoData}><span>{mesAbreviadoMaiusculo(inicio)}</span><strong>{diaDoMes(inicio)}</strong></div>
          <span className={estilos.quandoDivisor} aria-hidden="true" />
          <div className={estilos.quandoTexto}>
            <strong>{diaDaSemanaLongo(inicio)} · {horaDoInstante(inicio)}{fim ? ` – ${horaDoInstante(fim)}` : ""}</strong>
            <span className={estilos.quandoDuracao}><Clock size={14} strokeWidth={1.3} absoluteStrokeWidth aria-hidden="true" />{fim ? duracaoPorExtenso(inicio, fim) : "Sem prazo"}{estado === "concluida" || estado === "cancelada" ? "" : ` · ${inicioRelativo(inicio, agora)}`}</span>
          </div>
        </div>
      </header>

      <div className={estilos.linhas}>
        <div className={estilos.linhaDeDado}>
          <Briefcase size={18} strokeWidth={1.3} absoluteStrokeWidth aria-hidden="true" />
          <span className={estilos.rotuloDoDado}>Negócio</span>
          <span className={estilos.valorDoDado}><span>{nomeDoAlvo}</span>
            {hrefDoNegocio ? <Link href={hrefDoNegocio} className={estilos.linkDoNegocio} aria-label={`Abrir ${nomeDoAlvo}`}><ArrowRight size={16} strokeWidth={1.3} absoluteStrokeWidth aria-hidden="true" /></Link> : null}
          </span>
        </div>
        <div className={estilos.linhaDeDado}>
          <User size={18} strokeWidth={1.3} absoluteStrokeWidth aria-hidden="true" />
          <span className={estilos.rotuloDoDado}>Responsável</span>
          <span className={estilos.valorDoDado}>
            <span className={estilos.avatarPequeno} aria-hidden="true"><User size={14} strokeWidth={1.3} absoluteStrokeWidth /></span>
            <span>{nomeDaPessoa(atividade.currentRound.ownerId)}</span>
          </span>
        </div>
        <div className={estilos.linhaDeDado}>
          <MapPin size={18} strokeWidth={1.3} absoluteStrokeWidth aria-hidden="true" />
          <span className={estilos.rotuloDoDado}>Local</span>
          <span className={estilos.valorDoDado}><span>{local ?? "—"}</span>
            {local ? (
              <a className={estilos.localDoDetalhe} href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(local)}`} target="_blank" rel="noopener noreferrer">Ver no mapa<ArrowUpRight size={14} strokeWidth={1.3} absoluteStrokeWidth aria-hidden="true" /></a>
            ) : (
              <button type="button" className={estilos.localDoDetalhe} disabled>Ver no mapa<ArrowUpRight size={14} strokeWidth={1.3} absoluteStrokeWidth aria-hidden="true" /></button>
            )}
          </span>
        </div>
        <div className={estilos.linhaDeDado}>
          <Bell size={18} strokeWidth={1.3} absoluteStrokeWidth aria-hidden="true" />
          <span className={estilos.rotuloDoDado}>Lembrete</span>
          <span className={estilos.valorDoDado}><span>—</span></span>
        </div>
      </div>

      <section className={estilos.observacoes} aria-label="Observações">
        <h3 className={estilos.observacoesTitulo}><FileText size={14} strokeWidth={1.3} absoluteStrokeWidth aria-hidden="true" />Observações</h3>
        <p>{atividade.notes.trim() || "—"}</p>
      </section>

      {eventos && eventos.length > 0 ? (
        <section className={estilos.historico} aria-label="Histórico">
          <h3 className={estilos.historicoTitulo}>Histórico</h3>
          {eventos.map((evento) => (
            <div key={evento.id} className={estilos.evento} data-cor={evento.cor}>
              <i aria-hidden="true" /><span>{evento.texto}</span><time dateTime={evento.quando}>{instanteDoHistorico(evento.quando)}</time>
            </div>
          ))}
        </section>
      ) : null}

      <footer className={estilos.rodapeDeDetalhes}>
        {podeEditar && podeCancelar(atividade) ? <button type="button" className={estilos.perigoTexto} onClick={aoCancelar}>Cancelar atividade</button> : null}
        <div className={estilos.acoesDireita}>
          {podeEditar && podeReagendar(atividade) ? <button type="button" className={estilos.textoDoRodape} onClick={aoReagendar}>Reagendar</button> : null}
          {podeEditar && podeConcluir(atividade) ? <button type="button" className={estilos.primario} onClick={aoConcluir}><Check size={16} strokeWidth={1.4} absoluteStrokeWidth aria-hidden="true" />Concluir</button> : null}
        </div>
      </footer>
    </Modal>
  );
}
