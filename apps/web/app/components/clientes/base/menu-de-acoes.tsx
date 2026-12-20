"use client";

import type { LucideIcon } from "lucide-react";
import { useRef, useState, type ReactElement } from "react";

import { Popover, PopoverContent, PopoverTrigger } from "../../ui/shadcn/popover";
import estilos from "./menu-de-acoes.module.css";

export type ItemDoMenu = { rotulo: string; icone: LucideIcon; aoEscolher: () => void; perigo?: boolean; desabilitado?: boolean; divisorAntes?: boolean };

/**
 * Plugga/Menu de ações (Figma 343:276920). `gatilho` é o botão (um elemento que aceita ref e onClick, como `<button>`);
 * os itens têm role="menuitem", setas/Home/End navegam e Esc/Tab fecham. Use `container` quando o menu abrir dentro de um modal.
 */
export function MenuDeAcoes({ gatilho, itens, rotulo, alinhar = "end", container }: { gatilho: ReactElement; itens: ItemDoMenu[]; rotulo: string; alinhar?: "start" | "end"; container?: HTMLElement | null }) {
  const [aberto, setAberto] = useState(false);
  const menu = useRef<HTMLDivElement>(null);
  return <Popover open={aberto} onOpenChange={setAberto}>
    <PopoverTrigger asChild>{gatilho}</PopoverTrigger>
    <PopoverContent ref={menu} container={container} className={estilos.menu} align={alinhar} sideOffset={6} role="menu" aria-label={rotulo}
      onOpenAutoFocus={(evento) => { evento.preventDefault(); menu.current?.querySelector<HTMLButtonElement>("button")?.focus(); }}
      onKeyDown={(evento) => {
        const opcoes = Array.from(evento.currentTarget.querySelectorAll<HTMLButtonElement>('[role="menuitem"]:not(:disabled)'));
        const atual = opcoes.indexOf(document.activeElement as HTMLButtonElement);
        const proximo = evento.key === "ArrowDown" ? (atual + 1) % opcoes.length : evento.key === "ArrowUp" ? (atual + opcoes.length - 1) % opcoes.length : evento.key === "Home" ? 0 : evento.key === "End" ? opcoes.length - 1 : -1;
        if (proximo >= 0) { evento.preventDefault(); opcoes[proximo]?.focus(); }
        if (evento.key === "Tab") setAberto(false);
      }}>
      {itens.map((item) => <div key={item.rotulo} style={{ display: "contents" }}>
        {item.divisorAntes ? <span className={estilos.divisor} role="separator" /> : null}
        <button type="button" role="menuitem" disabled={item.desabilitado} className={`${estilos.item} ${item.perigo ? estilos.perigo : ""}`} onClick={() => { setAberto(false); item.aoEscolher(); }}>
          <item.icone size={18} strokeWidth={1.3} absoluteStrokeWidth aria-hidden="true" />{item.rotulo}
        </button>
      </div>)}
    </PopoverContent>
  </Popover>;
}
