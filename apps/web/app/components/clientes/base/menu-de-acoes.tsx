"use client";

import type { LucideIcon } from "lucide-react";
import { useRef, useState, type ReactElement } from "react";

import { Popover, PopoverAnchor, PopoverContent, PopoverTrigger } from "../../ui/shadcn/popover";
import estilos from "./menu-de-acoes.module.css";

export type ItemDoMenu = { rotulo: string; icone: LucideIcon; aoEscolher: () => void; perigo?: boolean; desabilitado?: boolean; divisorAntes?: boolean;
  /** Segunda linha (o rótulo vira a primeira, com reticências), valor à direita e chave quando o rótulo pode repetir. */
  detalhe?: string; valor?: string; chave?: string };

/**
 * Plugga/Menu de ações (Figma 343:276920). `gatilho` é o botão (um elemento que aceita ref e onClick, como `<button>`);
 * os itens têm role="menuitem", setas/Home/End navegam e Esc/Tab fecham. Use `container` quando o menu abrir dentro de um modal.
 * `ancora` é o seletor de um ancestral do gatilho: o menu abre sob ele e com a largura dele.
 */
export function MenuDeAcoes({ gatilho, itens, rotulo, alinhar = "end", container, ancora }: { gatilho: ReactElement; itens: ItemDoMenu[]; rotulo: string; alinhar?: "start" | "end"; container?: HTMLElement | null; ancora?: string }) {
  const [aberto, setAberto] = useState(false);
  const menu = useRef<HTMLDivElement>(null);
  const botao = useRef<HTMLButtonElement>(null);
  const alvo = useRef({ getBoundingClientRect: () => ((ancora && botao.current?.closest(ancora)) || botao.current)?.getBoundingClientRect() ?? new DOMRect() });
  return <Popover open={aberto} onOpenChange={setAberto}>
    <PopoverTrigger asChild ref={botao}>{gatilho}</PopoverTrigger>
    {ancora ? <PopoverAnchor virtualRef={alvo} /> : null}
    <PopoverContent ref={menu} container={container} className={`${estilos.menu} ${ancora ? estilos.naAncora : ""}`} align={alinhar} sideOffset={6} role="menu" aria-label={rotulo}
      onOpenAutoFocus={(evento) => { evento.preventDefault(); menu.current?.querySelector<HTMLButtonElement>("button")?.focus(); }}
      onKeyDown={(evento) => {
        const opcoes = Array.from(evento.currentTarget.querySelectorAll<HTMLButtonElement>('[role="menuitem"]:not(:disabled)'));
        const atual = opcoes.indexOf(document.activeElement as HTMLButtonElement);
        const proximo = evento.key === "ArrowDown" ? (atual + 1) % opcoes.length : evento.key === "ArrowUp" ? (atual + opcoes.length - 1) % opcoes.length : evento.key === "Home" ? 0 : evento.key === "End" ? opcoes.length - 1 : -1;
        if (proximo >= 0) { evento.preventDefault(); opcoes[proximo]?.focus(); }
        if (evento.key === "Tab") setAberto(false);
      }}>
      {itens.map((item) => <div key={item.chave ?? item.rotulo} style={{ display: "contents" }}>
        {item.divisorAntes ? <span className={estilos.divisor} role="separator" /> : null}
        <button type="button" role="menuitem" disabled={item.desabilitado} className={`${estilos.item} ${item.perigo ? estilos.perigo : ""}`} onClick={() => { setAberto(false); item.aoEscolher(); }}>
          <item.icone size={18} strokeWidth={1.3} absoluteStrokeWidth aria-hidden="true" />
          {item.detalhe ? <span className={estilos.textos}><span title={item.rotulo}>{item.rotulo}</span><small>{item.detalhe}</small></span> : item.rotulo}
          {item.valor ? <span className={estilos.valor}>{item.valor}</span> : null}
        </button>
      </div>)}
    </PopoverContent>
  </Popover>;
}
