"use client";

import type { Activity } from "@plugga/shared";
import { CalendarDays, CircleCheck, Ellipsis, Eye, Pencil } from "lucide-react";
import { useState } from "react";

import { Popover, PopoverContent, PopoverTrigger } from "../ui/shadcn/popover";
import { estaEncerrada } from "./agenda-de-atividades";
import estilos from "./atividades.module.css";

export type AcoesDaAtividade = {
  aoVer: (atividade: Activity) => void;
  aoEditar: (atividade: Activity) => void;
  aoReagendar: (atividade: Activity) => void;
  aoConcluir: (atividade: Activity) => void;
  /** A permissão é a da tela do alvo: sem ela, a atividade só se vê. */
  podeEditar: (atividade: Activity) => boolean;
};

/** Se a atividade ainda aceita reagendar e concluir (aberta; a do processo tem o prazo fixado por ele). */
export function podeReagendar(atividade: Activity): boolean { return !estaEncerrada(atividade) && atividade.origin !== "process"; }
/** A tarefa que nasce de um processo não se cancela (a API recusa). */
export function podeCancelar(atividade: Activity): boolean { return !estaEncerrada(atividade) && atividade.origin !== "process"; }
export function podeConcluir(atividade: Activity): boolean { return !estaEncerrada(atividade); }

/** Plugga/Menu de ações (Figma 343:276920) da atividade: "…" que abre Ver detalhes, Reagendar e Concluir. */
export function MenuDaAtividade({ atividade, acoes, classe }: { atividade: Activity; acoes: AcoesDaAtividade; classe?: string }) {
  const [aberto, setAberto] = useState(false);
  const escolher = (acao: (atividade: Activity) => void) => () => { setAberto(false); acao(atividade); };
  return (
    <Popover open={aberto} onOpenChange={setAberto}>
      <PopoverTrigger asChild>
        <button type="button" className={`${estilos.maisAcoes} ${classe ?? ""}`} aria-label={`Mais ações de ${atividade.title}`}>
          <Ellipsis size={18} strokeWidth={1.3} absoluteStrokeWidth aria-hidden="true" />
        </button>
      </PopoverTrigger>
      {aberto ? (
        <PopoverContent align="end" sideOffset={6} className={estilos.menu} aria-label={`Ações de ${atividade.title}`}>
          <button type="button" className={estilos.menuItem} onClick={escolher(acoes.aoVer)}>
            <Eye size={18} strokeWidth={1.3} absoluteStrokeWidth aria-hidden="true" />Ver detalhes
          </button>
          {acoes.podeEditar(atividade) ? <>
          <button type="button" className={estilos.menuItem} disabled={!podeConcluir(atividade)} onClick={escolher(acoes.aoEditar)}>
            <Pencil size={18} strokeWidth={1.3} absoluteStrokeWidth aria-hidden="true" />Editar
          </button>
          <button type="button" className={estilos.menuItem} disabled={!podeReagendar(atividade)} onClick={escolher(acoes.aoReagendar)}>
            <CalendarDays size={18} strokeWidth={1.3} absoluteStrokeWidth aria-hidden="true" />Reagendar
          </button>
          <span className={estilos.menuDivisor} role="separator" />
          <button type="button" className={estilos.menuItem} disabled={!podeConcluir(atividade)} onClick={escolher(acoes.aoConcluir)}>
            <CircleCheck size={18} strokeWidth={1.3} absoluteStrokeWidth aria-hidden="true" />Concluir
          </button>
          </> : null}
        </PopoverContent>
      ) : null}
    </Popover>
  );
}
