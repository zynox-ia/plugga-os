"use client";

import * as SelectPrimitive from "@radix-ui/react-select";
import { Calendar as IconeCalendario, Check, ChevronDown, type LucideIcon } from "lucide-react";
import { useId, useRef, useState, type HTMLInputTypeAttribute } from "react";

import { dateInputError, dateValue, displayDate, maskDateInput, parseDate, parseDateInput, valorDigitado } from "../ui/date-value";
import { Calendar } from "../ui/shadcn/calendar";
import { Popover, PopoverContent, PopoverTrigger } from "../ui/shadcn/popover";
import estilos from "./campos-solar.module.css";

/** Plugga/Campo (46:309): rótulo 14/20 600, caixa de 46 px, borda 1 #AFC2C2, raio 12, padding 12 16, ícone de 20 px. */
function Estrutura({ id, rotulo, erro, children }: { id: string; rotulo: string; erro?: string; children: React.ReactNode }) {
  return (
    <div className={estilos.campo}>
      <label id={`${id}-rotulo`} htmlFor={id} className={estilos.rotulo}>{rotulo}</label>
      {children}
      {erro ? <p id={`${id}-erro`} className={estilos.erro} role="alert">{erro}</p> : null}
    </div>
  );
}

export function CampoSolar({ rotulo, icone: Icone, valor, aoAlterar, sufixo, tipo = "text", erro, desabilitado = false, somenteLeitura = false, maxLength, placeholder, inputMode, autoFocus }: {
  rotulo: string; icone?: LucideIcon; valor: string; aoAlterar?: (valor: string) => void; sufixo?: string;
  tipo?: HTMLInputTypeAttribute; erro?: string; desabilitado?: boolean; somenteLeitura?: boolean; maxLength?: number;
  placeholder?: string; inputMode?: "text" | "numeric" | "decimal" | "email" | "search"; autoFocus?: boolean;
}) {
  const id = useId();
  const entrada = useRef<HTMLInputElement>(null);
  return (
    <Estrutura id={id} rotulo={rotulo} erro={erro}>
      <div className={estilos.caixa} data-invalido={erro ? "true" : undefined} data-desabilitado={desabilitado || undefined}
        onMouseDown={(evento) => { if (evento.target !== entrada.current && !desabilitado) { evento.preventDefault(); entrada.current?.focus(); } }}>
        {Icone ? <Icone size={20} strokeWidth={1.3} absoluteStrokeWidth aria-hidden="true" className={estilos.icone} /> : null}
        <input ref={entrada} id={id} className={estilos.entrada} data-com-sufixo={sufixo ? "true" : undefined} type={tipo} value={valor} disabled={desabilitado} readOnly={somenteLeitura}
          maxLength={maxLength} placeholder={placeholder} inputMode={inputMode} autoFocus={autoFocus} autoComplete="off"
          aria-invalid={erro ? true : undefined} aria-describedby={erro ? `${id}-erro` : undefined}
          onChange={(evento) => aoAlterar?.(evento.target.value)} />
        {sufixo ? <span className={estilos.sufixo} aria-hidden="true">{sufixo}</span> : null}
      </div>
    </Estrutura>
  );
}

export type OpcaoSolar = { value: string; label: string; disabled?: boolean };

/** Seleção com o menu no padrão do Menu de ações (343:276920). O menu sobe dentro do <dialog>. */
export function SelecaoSolar({ rotulo, icone: Icone, valor, aoAlterar, opcoes, placeholder = "Selecione", erro, desabilitado = false, fixo = false }: {
  rotulo: string; icone?: LucideIcon; valor?: string; aoAlterar: (valor: string) => void; opcoes: readonly OpcaoSolar[];
  placeholder?: string; erro?: string; desabilitado?: boolean;
  /** Mostra o valor como um select comum, mas sem abrir o menu (campo só de leitura). */
  fixo?: boolean;
}) {
  const id = useId();
  const gatilho = useRef<HTMLButtonElement>(null);
  const [container, setContainer] = useState<HTMLElement | null>(null);
  return (
    <Estrutura id={id} rotulo={rotulo} erro={erro}>
      <SelectPrimitive.Root value={valor || undefined} onValueChange={aoAlterar} disabled={desabilitado} {...(fixo ? { open: false } : {})}
        onOpenChange={(aberto) => { if (aberto) setContainer(gatilho.current?.closest("dialog") ?? null); }}>
        <SelectPrimitive.Trigger ref={gatilho} id={id} className={estilos.caixa} data-tipo="selecao" data-invalido={erro ? "true" : undefined}
          aria-labelledby={`${id}-rotulo`} aria-invalid={erro ? true : undefined} aria-describedby={erro ? `${id}-erro` : undefined}>
          {Icone ? <Icone size={20} strokeWidth={1.3} absoluteStrokeWidth aria-hidden="true" className={estilos.icone} /> : null}
          <span className={estilos.valorDaSelecao}><SelectPrimitive.Value placeholder={<span className={estilos.placeholder}>{placeholder}</span>} /></span>
          <SelectPrimitive.Icon asChild><ChevronDown size={20} strokeWidth={1.3} absoluteStrokeWidth aria-hidden="true" className={estilos.icone} /></SelectPrimitive.Icon>
        </SelectPrimitive.Trigger>
        <SelectPrimitive.Portal container={container}>
          <SelectPrimitive.Content className={estilos.menu} position="popper" align="start" sideOffset={6} collisionPadding={8} aria-labelledby={`${id}-rotulo`}>
            <SelectPrimitive.Viewport className={estilos.menuViewport}>
              {opcoes.map((opcao) => (
                <SelectPrimitive.Item key={opcao.value} value={opcao.value} disabled={opcao.disabled} className={estilos.item}>
                  <SelectPrimitive.ItemText>{opcao.label}</SelectPrimitive.ItemText>
                  <SelectPrimitive.ItemIndicator className={estilos.itemMarca}><Check size={16} strokeWidth={1.4} absoluteStrokeWidth aria-hidden="true" /></SelectPrimitive.ItemIndicator>
                </SelectPrimitive.Item>
              ))}
              {opcoes.length === 0 ? <p className={estilos.menuVazio}>Nenhuma opção disponível.</p> : null}
            </SelectPrimitive.Viewport>
          </SelectPrimitive.Content>
        </SelectPrimitive.Portal>
      </SelectPrimitive.Root>
    </Estrutura>
  );
}

/** Data digitada (dd/mm/aaaa) ou escolhida no calendário; o valor é aaaa-mm-dd. */
export function DataSolar({ rotulo, valor, aoAlterar, min, max, erro, desabilitado = false }: {
  rotulo: string; valor: string; aoAlterar: (valor: string) => void; min?: string; max?: string; erro?: string; desabilitado?: boolean;
}) {
  const id = useId();
  const gatilho = useRef<HTMLButtonElement>(null);
  const [rascunho, setRascunho] = useState(() => displayDate(valor));
  const [tocado, setTocado] = useState(false);
  const [aberto, setAberto] = useState(false);
  const [mes, setMes] = useState<Date>();
  const [container, setContainer] = useState<HTMLElement | null>(null);
  const emitido = useRef<string | undefined>(undefined);
  if (valor !== emitido.current && displayDate(valor) !== rascunho) { emitido.current = valor; setRascunho(displayDate(valor)); }
  const problema = dateInputError(rascunho, { min, max });
  const mensagem = erro ?? (tocado ? problema : undefined);
  const data = parseDateInput(rascunho);
  const escolher = (nova?: Date) => {
    const texto = nova ? dateValue(nova) : "";
    emitido.current = texto; setRascunho(displayDate(texto)); setTocado(false); setAberto(false); aoAlterar(texto);
  };
  const minData = min ? parseDate(min) : undefined;
  const maxData = max ? parseDate(max) : undefined;
  return (
    <Estrutura id={id} rotulo={rotulo} erro={mensagem}>
      <Popover open={aberto && !desabilitado} onOpenChange={(proximo) => {
        if (proximo) { setMes(data ?? new Date()); setContainer(gatilho.current?.closest("dialog") ?? null); }
        setAberto(proximo);
      }}>
        <div className={estilos.caixa} data-invalido={mensagem ? "true" : undefined} data-desabilitado={desabilitado || undefined}>
          <PopoverTrigger asChild>
            <button ref={gatilho} type="button" className={estilos.gatilhoDaData} disabled={desabilitado} aria-label={`Abrir calendário de ${rotulo}`}>
              <IconeCalendario size={20} strokeWidth={1.3} absoluteStrokeWidth aria-hidden="true" />
            </button>
          </PopoverTrigger>
          <input id={id} className={estilos.entrada} type="text" inputMode="numeric" autoComplete="off" placeholder="dd/mm/aaaa" maxLength={10}
            value={rascunho} disabled={desabilitado} aria-invalid={mensagem ? true : undefined} aria-describedby={mensagem ? `${id}-erro` : undefined}
            onBlur={() => setTocado(true)}
            onChange={(evento) => {
              const proximo = maskDateInput(evento.target.value);
              setRascunho(proximo); setTocado(false);
              const { valor: novo } = valorDigitado(proximo, { min, max });
              emitido.current = novo; aoAlterar(novo);
            }} />
        </div>
        <PopoverContent container={container} aria-label={`Calendário de ${rotulo}`} className="ui-date-popover" align="start" sideOffset={8} onOpenAutoFocus={(evento) => evento.preventDefault()}>
          <Calendar mode="single" required selected={problema ? undefined : data} onSelect={escolher} month={mes} onMonthChange={setMes}
            startMonth={minData} endMonth={maxData} disabled={[...(minData ? [{ before: minData }] : []), ...(maxData ? [{ after: maxData }] : [])]} autoFocus />
          <div className="ui-calendar-footer"><button type="button" onClick={() => escolher(new Date())}>Hoje</button><button type="button" onClick={() => escolher()}>Limpar</button></div>
        </PopoverContent>
      </Popover>
    </Estrutura>
  );
}
