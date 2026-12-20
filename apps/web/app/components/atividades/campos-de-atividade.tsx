"use client";

import { Check, ChevronDown, Clock, Calendar as IconeDeCalendario, type LucideIcon } from "lucide-react";
import { useId, useRef, useState, type ReactNode } from "react";

import { dateValue, parseDate } from "../ui/date-value";
import { Calendar } from "../ui/shadcn/calendar";
import { Popover, PopoverContent, PopoverTrigger } from "../ui/shadcn/popover";
import estilos from "./modal-de-atividade.module.css";

/** Plugga/Campo (Figma 46:309): rótulo 14/20 600 e caixa de 46 px com ícone de 20 px. */
export function Campo({ id, rotulo, erro, children }: { id: string; rotulo: string; erro?: string; children: ReactNode }) {
  return (
    <div className={estilos.campo}>
      <label htmlFor={id}>{rotulo}</label>
      {children}
      {erro ? <p className={estilos.erro} role="alert">{erro}</p> : null}
    </div>
  );
}

export function CampoDeTexto({ rotulo, icone: Icone, valor, aoMudar, maximo, erro, desabilitado = false, obrigatorio = false }: {
  rotulo: string; icone: LucideIcon; valor: string; aoMudar?: (valor: string) => void; maximo?: number; erro?: string; desabilitado?: boolean; obrigatorio?: boolean;
}) {
  const id = useId();
  return (
    <Campo id={id} rotulo={rotulo} erro={erro}>
      <div className={estilos.caixa} data-desabilitado={desabilitado || undefined} data-erro={erro ? "" : undefined}>
        <Icone size={20} strokeWidth={1.3} absoluteStrokeWidth aria-hidden="true" />
        <input id={id} type="text" value={valor} maxLength={maximo} disabled={desabilitado} required={obrigatorio} aria-invalid={erro ? true : undefined} onChange={(evento) => aoMudar?.(evento.target.value)} />
      </div>
    </Campo>
  );
}

export type OpcaoDoCampo = { valor: string; rotulo: string };

/** Campo que abre uma lista (Plugga/Campo com seta). A lista abre dentro do <dialog> para ficar na frente do modal. */
export function CampoDeEscolha({ rotulo, icone: Icone, valor, opcoes, aoEscolher, desabilitado = false, erro }: {
  rotulo: string; icone: LucideIcon; valor: string; opcoes: readonly OpcaoDoCampo[]; aoEscolher: (valor: string) => void; desabilitado?: boolean; erro?: string;
}) {
  const id = useId();
  const gatilho = useRef<HTMLButtonElement>(null);
  const [aberto, setAberto] = useState(false);
  const [recipiente, setRecipiente] = useState<HTMLElement | null>(null);
  const escolhida = opcoes.find((opcao) => opcao.valor === valor);
  return (
    <Campo id={id} rotulo={rotulo} erro={erro}>
      <Popover open={aberto && !desabilitado} onOpenChange={(proximo) => { if (proximo) setRecipiente(gatilho.current?.closest("dialog") ?? null); setAberto(proximo); }}>
        <PopoverTrigger asChild>
          <button ref={gatilho} id={id} type="button" className={estilos.caixa} data-botao="" data-desabilitado={desabilitado || undefined} data-erro={erro ? "" : undefined} disabled={desabilitado} aria-haspopup="listbox" aria-expanded={aberto}>
            <Icone size={20} strokeWidth={1.3} absoluteStrokeWidth aria-hidden="true" />
            <span className={estilos.valor} data-vazio={escolhida ? undefined : ""}>{escolhida?.rotulo ?? "Selecione"}</span>
            <ChevronDown size={20} strokeWidth={1.3} absoluteStrokeWidth aria-hidden="true" />
          </button>
        </PopoverTrigger>
        {aberto ? (
          <PopoverContent container={recipiente} align="start" sideOffset={6} className={estilos.lista} aria-label={rotulo} onOpenAutoFocus={(evento) => evento.preventDefault()}>
            <div role="listbox" aria-label={rotulo}>
              {opcoes.map((opcao) => (
                <button key={opcao.valor} type="button" role="option" aria-selected={opcao.valor === valor} className={estilos.item} onClick={() => { aoEscolher(opcao.valor); setAberto(false); }}>
                  <span>{opcao.rotulo}</span>
                  {opcao.valor === valor ? <Check size={16} strokeWidth={1.3} absoluteStrokeWidth aria-hidden="true" /> : null}
                </button>
              ))}
            </div>
          </PopoverContent>
        ) : null}
      </Popover>
    </Campo>
  );
}

const MESES_CURTOS = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];
/** "2026-12-22" → "22 dez 2026". */
export function dataPorExtenso(valor: string): string {
  const data = parseDate(valor);
  return data ? `${data.getDate()} ${MESES_CURTOS[data.getMonth()]} ${data.getFullYear()}` : "";
}

/** Campo de data: mostra "22 dez 2026" e abre o calendário. Valor em AAAA-MM-DD. */
export function CampoDeData({ rotulo, valor, aoMudar, desabilitado = false, erro }: { rotulo: string; valor: string; aoMudar: (valor: string) => void; desabilitado?: boolean; erro?: string }) {
  const id = useId();
  const gatilho = useRef<HTMLButtonElement>(null);
  const [aberto, setAberto] = useState(false);
  const [recipiente, setRecipiente] = useState<HTMLElement | null>(null);
  const selecionada = parseDate(valor);
  return (
    <Campo id={id} rotulo={rotulo} erro={erro}>
      <Popover open={aberto && !desabilitado} onOpenChange={(proximo) => { if (proximo) setRecipiente(gatilho.current?.closest("dialog") ?? null); setAberto(proximo); }}>
        <PopoverTrigger asChild>
          <button ref={gatilho} id={id} type="button" className={estilos.caixa} data-botao="" data-desabilitado={desabilitado || undefined} data-erro={erro ? "" : undefined} disabled={desabilitado} aria-haspopup="dialog" aria-expanded={aberto}>
            <IconeDeCalendario size={20} strokeWidth={1.3} absoluteStrokeWidth aria-hidden="true" />
            <span className={estilos.valor} data-vazio={selecionada ? undefined : ""}>{selecionada ? dataPorExtenso(valor) : "Escolha a data"}</span>
          </button>
        </PopoverTrigger>
        {aberto ? (
          <PopoverContent container={recipiente} align="start" sideOffset={8} className={`ui-date-popover ${estilos.calendario}`} aria-label={`Calendário de ${rotulo}`} onOpenAutoFocus={(evento) => evento.preventDefault()}>
            <Calendar mode="single" required selected={selecionada} defaultMonth={selecionada} onSelect={(data) => { if (data) { aoMudar(dateValue(data)); setAberto(false); } }} autoFocus />
          </PopoverContent>
        ) : null}
      </Popover>
    </Campo>
  );
}

/** Campo de horário (HH:MM, 24 h, horário de Manaus). */
export function CampoDeHorario({ rotulo, valor, aoMudar, desabilitado = false, erro }: { rotulo: string; valor: string; aoMudar: (valor: string) => void; desabilitado?: boolean; erro?: string }) {
  const id = useId();
  return (
    <Campo id={id} rotulo={rotulo} erro={erro}>
      <div className={estilos.caixa} data-desabilitado={desabilitado || undefined} data-erro={erro ? "" : undefined}>
        <Clock size={20} strokeWidth={1.3} absoluteStrokeWidth aria-hidden="true" />
        <input id={id} type="time" value={valor} disabled={desabilitado} aria-invalid={erro ? true : undefined} onChange={(evento) => aoMudar(evento.target.value)} />
      </div>
    </Campo>
  );
}

/** Prazo (10E): "18 dez 2026 · 10:00" num só campo; o popover traz o calendário e o horário. */
export function CampoDePrazo({ rotulo, data, hora, aoMudar, desabilitado = false, erro }: {
  rotulo: string; data: string; hora: string; aoMudar: (data: string, hora: string) => void; desabilitado?: boolean; erro?: string;
}) {
  const id = useId();
  const gatilho = useRef<HTMLButtonElement>(null);
  const [aberto, setAberto] = useState(false);
  const [recipiente, setRecipiente] = useState<HTMLElement | null>(null);
  const selecionada = parseDate(data);
  return (
    <Campo id={id} rotulo={rotulo} erro={erro}>
      <Popover open={aberto && !desabilitado} onOpenChange={(proximo) => { if (proximo) setRecipiente(gatilho.current?.closest("dialog") ?? null); setAberto(proximo); }}>
        <PopoverTrigger asChild>
          <button ref={gatilho} id={id} type="button" className={estilos.caixa} data-botao="" data-desabilitado={desabilitado || undefined} data-erro={erro ? "" : undefined} disabled={desabilitado} aria-haspopup="dialog" aria-expanded={aberto}>
            <IconeDeCalendario size={20} strokeWidth={1.3} absoluteStrokeWidth aria-hidden="true" />
            <span className={estilos.valor} data-vazio={selecionada ? undefined : ""}>{selecionada ? `${dataPorExtenso(data)}${hora ? ` · ${hora}` : ""}` : "Escolha o prazo"}</span>
          </button>
        </PopoverTrigger>
        {aberto ? (
          <PopoverContent container={recipiente} align="start" sideOffset={8} className={`ui-date-popover ${estilos.calendario}`} aria-label={`Calendário de ${rotulo}`} onOpenAutoFocus={(evento) => evento.preventDefault()}>
            <Calendar mode="single" required selected={selecionada} defaultMonth={selecionada} onSelect={(dia) => { if (dia) aoMudar(dateValue(dia), hora); }} autoFocus />
            <label className={estilos.prazoHorario}>Horário<input type="time" value={hora} onChange={(evento) => aoMudar(data, evento.target.value)} /></label>
          </PopoverContent>
        ) : null}
      </Popover>
    </Campo>
  );
}
