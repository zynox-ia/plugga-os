"use client";

import type { Activity } from "@plugga/shared";
import { CircleAlert, Clock, MapPin, User } from "lucide-react";

import { agruparPorMes, chaveDoDia, diaDaSemanaCurto, diaDoMes, estadoDaAtividade, horaDoInstante } from "./agenda-de-atividades";
import estilos from "./atividades.module.css";
import { MenuDaAtividade } from "./menu-da-atividade";
import { SeloDeEstado } from "./pecas";
import type { ContextoDaLista } from "./lista-de-atividades";

/** 10B · Calendário: as próximas atividades por mês, um cartão por atividade. */
export function CalendarioDeAtividades({ atividades, contexto }: { atividades: readonly Activity[]; contexto: ContextoDaLista }) {
  const grupos = agruparPorMes(atividades);
  const hoje = chaveDoDia(contexto.agora);
  return (
    <div className={estilos.calendario}>
      {grupos.map((grupo) => (
        <section key={grupo.chave} className={estilos.grupoDoMes} aria-label={grupo.titulo}>
          <h2 className={estilos.tituloDoMes}>{grupo.titulo}</h2>
          {grupo.atividades.map((atividade) => {
            const estado = estadoDaAtividade(atividade, contexto.agora);
            const inicio = atividade.currentRound.startsAt;
            const destaque = estado === "pendente" && chaveDoDia(inicio) === hoje;
            const responsavel = contexto.nomeDaPessoa(atividade.currentRound.ownerId);
            return (
              <article key={atividade.id} className={estilos.cartao} data-estado={estado} data-destaque={destaque || undefined} data-testid="cartao-de-atividade">
                <div className={estilos.cartaoData}>
                  <span>{diaDaSemanaCurto(inicio)}</span>
                  <strong>{diaDoMes(inicio)}</strong>
                </div>
                <span className={estilos.cartaoDivisor} aria-hidden="true" />
                <div className={estilos.cartaoHorarioELocal}>
                  <div className={estilos.cartaoHorario}>
                    <Clock size={16} strokeWidth={1.3} absoluteStrokeWidth aria-hidden="true" />
                    <span>{horaDoInstante(inicio)}{atividade.currentRound.dueAt ? ` – ${horaDoInstante(atividade.currentRound.dueAt)}` : ""}</span>
                    {estado === "atrasada" ? <CircleAlert size={14} strokeWidth={1.3} absoluteStrokeWidth aria-label="Atrasada" role="img" /> : null}
                  </div>
                  <div className={estilos.cartaoLocal}>
                    <MapPin size={16} strokeWidth={1.3} absoluteStrokeWidth aria-hidden="true" />
                    <span>{atividade.location?.trim() || "—"}</span>
                  </div>
                </div>
                <div className={estilos.cartaoTitulo}>
                  <button type="button" onClick={() => contexto.acoes.aoVer(atividade)}>{atividade.title}</button>
                  <span>{contexto.nomeDoAlvo(atividade)}</span>
                </div>
                <div className={estilos.cartaoResponsavel}>
                  <span className={estilos.avatar} aria-hidden="true"><User size={15} strokeWidth={1.3} absoluteStrokeWidth /></span>
                  <span>{responsavel}</span>
                </div>
                <div className={estilos.cartaoEstado}><SeloDeEstado estado={estado} /></div>
                <MenuDaAtividade atividade={atividade} acoes={contexto.acoes} classe={estilos.maisNoCartao} />
              </article>
            );
          })}
        </section>
      ))}
    </div>
  );
}
