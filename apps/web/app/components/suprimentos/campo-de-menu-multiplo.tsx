"use client";

import { ChevronDown } from "lucide-react";
import { useId, useMemo, useRef, useState, type KeyboardEvent, type ReactElement } from "react";

import { Popover, PopoverContent, PopoverTrigger } from "../ui/shadcn/popover";
import { focarAoAbrir, ListaDoMenu, type OpcaoDoMenu } from "./menu-com-busca";
import estilos from "./menu-com-busca.module.css";
import styles from "./suprimentos.module.css";

/**
 * Campo de formulário que escolhe VÁRIAS opções: o mesmo gatilho e o mesmo painel do `CampoDeMenu`, com a caixa de
 * seleção em cada opção e a busca de sempre. O menu segue aberto a cada toque; o gatilho mostra o resumo ("Todos",
 * o nome da opção ou "3 clientes"), e "Limpar" tira todas as marcas. Com `aoBuscar`, a busca é do servidor.
 */
export function CampoDeMenuMultiplo({ label, options, values, onChange, resumo, icon, disabled, aoBuscar, buscando }: {
  label: string; options: readonly OpcaoDoMenu[]; values: readonly string[]; onChange: (valores: string[]) => void;
  /** O que o gatilho mostra: calculado por quem usa, que conhece os nomes (inclusive os de opções que a busca escondeu). */
  resumo: string; icon: ReactElement; disabled?: boolean;
  aoBuscar?: (texto: string) => void; buscando?: boolean;
}) {
  const campo = useId();
  const [aberto, setAberto] = useState(false);
  const [container, setContainer] = useState<HTMLElement | null>(null);
  const gatilho = useRef<HTMLButtonElement>(null);
  const marcados = useMemo(() => new Set(values), [values]);
  const dialogo = `${campo}-dialogo`;
  const comBusca = aoBuscar !== undefined;
  const alternar = (valor: string) => onChange(marcados.has(valor) ? values.filter((v) => v !== valor) : [...values, valor]);
  const abrir = () => { setContainer(gatilho.current?.closest("dialog") ?? null); setAberto(true); };

  return <div className="ui-field">
    <label id={`${campo}-rotulo`} htmlFor={campo}>{label}</label>
    <Popover open={aberto && !disabled} onOpenChange={(abrindo) => { if (abrindo) abrir(); else setAberto(false); }}>
      <PopoverTrigger asChild>
        <button ref={gatilho} id={campo} type="button" className={`ui-input ui-field-trigger ${styles.gatilhoCampo}`} disabled={disabled}
          role="combobox" aria-haspopup={comBusca ? "dialog" : "listbox"} aria-expanded={aberto} aria-controls={aberto ? (comBusca ? dialogo : `${campo}-lista`) : undefined}
          aria-labelledby={`${campo}-rotulo ${campo}`} data-placeholder={values.length ? undefined : ""} data-state={aberto ? "open" : "closed"}
          onKeyDown={(e) => { if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); abrir(); } }}>
          <span className="ui-option-label"><span className="ui-option-icon" aria-hidden="true">{icon}</span><span>{resumo}</span></span>
          <ChevronDown size={16} aria-hidden="true" className={styles.seta} />
        </button>
      </PopoverTrigger>
      <PopoverContent container={container} align="start" sideOffset={6} className={`ui-select-content ${styles.painel}`}
        {...(comBusca ? { id: dialogo, "aria-labelledby": `${campo}-rotulo`, onKeyDown: (e: KeyboardEvent) => { if (e.key === "Tab") e.stopPropagation(); } } : {})}
        onOpenAutoFocus={(e) => focarAoAbrir(e, undefined)} onCloseAutoFocus={(e) => { e.preventDefault(); gatilho.current?.focus(); }}>
        <ListaDoMenu id={campo} rotulo={label} opcoes={options} valor={undefined} marcados={marcados} aoEscolher={alternar}
          aoFechar={() => setAberto(false)} variante="campo" iconePadrao={icon} sempreComBusca={comBusca} aoBuscar={aoBuscar} buscando={buscando} />
        {values.length ? <div className={estilos.rodape}>
          <button type="button" className={estilos.limpar} onClick={() => onChange([])}>Limpar</button>
        </div> : null}
      </PopoverContent>
    </Popover>
  </div>;
}
