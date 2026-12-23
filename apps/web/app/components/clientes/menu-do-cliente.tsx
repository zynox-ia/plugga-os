"use client";

import type { ClientListItem } from "@plugga/shared";
import { Ellipsis, Eye, UserCheck, UserX } from "lucide-react";
import { useRef, useState } from "react";

import { Popover, PopoverContent, PopoverTrigger } from "../ui/shadcn/popover";
import styles from "./tela-de-clientes.module.css";

/** Plugga/Menu de ações (Figma 343:276920) da linha de cliente: Ver ficha e Inativar/Ativar. */
export function MenuDoCliente({ cliente, salvando, podeEditar, aoAbrir, aoMudarSituacao }: { cliente: ClientListItem; salvando: boolean; podeEditar: boolean; aoAbrir: () => void; aoMudarSituacao: () => void }) {
  const [aberto, setAberto] = useState(false);
  const menu = useRef<HTMLDivElement>(null);

  function escolher(acao: () => void) {
    setAberto(false);
    acao();
  }

  return <Popover open={aberto} onOpenChange={setAberto}>
    <PopoverTrigger asChild>
      <button type="button" className={styles.botaoMais} disabled={salvando} aria-label={`Ações de ${cliente.name}`} aria-haspopup="menu" onClick={(evento) => evento.stopPropagation()}>
        <Ellipsis size={18} strokeWidth={1.3} absoluteStrokeWidth aria-hidden="true" />
      </button>
    </PopoverTrigger>
    <PopoverContent ref={menu} className={styles.menu} align="end" sideOffset={6} role="menu" aria-label={`Ações de ${cliente.name}`}
      onClick={(evento) => evento.stopPropagation()}
      onOpenAutoFocus={(evento) => { evento.preventDefault(); menu.current?.querySelector<HTMLButtonElement>("button")?.focus(); }}
      onKeyDown={(evento) => {
        const opcoes = Array.from(evento.currentTarget.querySelectorAll<HTMLButtonElement>('[role="menuitem"]:not(:disabled)'));
        const atual = opcoes.indexOf(document.activeElement as HTMLButtonElement);
        const proximo = evento.key === "ArrowDown" ? (atual + 1) % opcoes.length : evento.key === "ArrowUp" ? (atual + opcoes.length - 1) % opcoes.length : evento.key === "Home" ? 0 : evento.key === "End" ? opcoes.length - 1 : -1;
        if (proximo >= 0) { evento.preventDefault(); opcoes[proximo]?.focus(); }
        if (evento.key === "Tab") setAberto(false);
      }}>
      <button type="button" role="menuitem" className={styles.menuItem} onClick={() => escolher(aoAbrir)}><Eye size={18} strokeWidth={1.3} absoluteStrokeWidth aria-hidden="true" />Ver ficha</button>
      {podeEditar ? <>
        <span className={styles.menuDivisor} role="separator" />
        <button type="button" role="menuitem" disabled={salvando} className={`${styles.menuItem} ${cliente.active ? styles.menuPerigo : ""}`} onClick={() => escolher(aoMudarSituacao)}>
          {cliente.active ? <UserX size={18} strokeWidth={1.3} absoluteStrokeWidth aria-hidden="true" /> : <UserCheck size={18} strokeWidth={1.3} absoluteStrokeWidth aria-hidden="true" />}
          {cliente.active ? "Inativar cliente" : "Ativar cliente"}
        </button>
      </> : null}
    </PopoverContent>
  </Popover>;
}
