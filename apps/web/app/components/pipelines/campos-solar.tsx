"use client";

import * as SelectPrimitive from "@radix-ui/react-select";
import { Check, ChevronDown, type LucideIcon } from "lucide-react";
import { useId, useRef, useState, type HTMLInputTypeAttribute } from "react";

import { CampoDeData } from "../ui/campo-de-data";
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

export function CampoSolar({ rotulo, icone: Icone, valor, aoAlterar, sufixo, tipo = "text", erro, desabilitado = false, somenteLeitura = false, maxLength, placeholder, inputMode, autoFocus, quebraLinha }: {
  rotulo: string; icone?: LucideIcon; valor: string; aoAlterar?: (valor: string) => void; sufixo?: string;
  tipo?: HTMLInputTypeAttribute; erro?: string; desabilitado?: boolean; somenteLeitura?: boolean; maxLength?: number;
  placeholder?: string; inputMode?: "text" | "numeric" | "decimal" | "email" | "search"; autoFocus?: boolean;
  /** Só leitura com texto longo (razão social): quebra em linhas para ser lido inteiro. */
  quebraLinha?: boolean;
}) {
  const id = useId();
  const entrada = useRef<HTMLInputElement | HTMLTextAreaElement | null>(null);
  const ligar = (elemento: HTMLInputElement | HTMLTextAreaElement | null) => { entrada.current = elemento; };
  return (
    <Estrutura id={id} rotulo={rotulo} erro={erro}>
      <div className={estilos.caixa} data-multilinha={quebraLinha || undefined} data-invalido={erro ? "true" : undefined} data-desabilitado={desabilitado || undefined}
        onMouseDown={(evento) => { if (evento.target !== entrada.current && !desabilitado) { evento.preventDefault(); entrada.current?.focus(); } }}>
        {Icone ? <Icone size={20} strokeWidth={1.3} absoluteStrokeWidth aria-hidden="true" className={estilos.icone} /> : null}
        {quebraLinha && somenteLeitura
          ? <span className={estilos.multilinha} data-valor={valor}><textarea ref={ligar} id={id} className={estilos.entrada} rows={1} value={valor} readOnly /></span>
          : <input ref={ligar} id={id} className={estilos.entrada} data-com-sufixo={sufixo ? "true" : undefined} type={tipo} value={valor} disabled={desabilitado} readOnly={somenteLeitura}
          maxLength={maxLength} placeholder={placeholder} inputMode={inputMode} autoFocus={autoFocus} autoComplete="off"
          aria-invalid={erro ? true : undefined} aria-describedby={erro ? `${id}-erro` : undefined}
          onChange={(evento) => aoAlterar?.(evento.target.value)} />}
        {sufixo ? <span className={estilos.sufixo} aria-hidden="true">{sufixo}</span> : null}
      </div>
    </Estrutura>
  );
}

export type OpcaoSolar = { value: string; label: string; disabled?: boolean; icone?: LucideIcon };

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
              {opcoes.map(({ icone: IconeDaOpcao = Icone, ...opcao }) => (
                <SelectPrimitive.Item key={opcao.value} value={opcao.value} disabled={opcao.disabled} className={estilos.item}>
                  {IconeDaOpcao ? <span className={estilos.itemIcone}><IconeDaOpcao size={18} strokeWidth={1.3} absoluteStrokeWidth aria-hidden="true" /></span> : null}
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
  return (
    <Estrutura id={id} rotulo={rotulo} erro={erro}>
      <CampoDeData id={id} rotulo={rotulo} valor={valor} aoMudar={aoAlterar} min={min} max={max} desabilitado={desabilitado} invalido={!!erro} mostrarErro={!erro} />
    </Estrutura>
  );
}
