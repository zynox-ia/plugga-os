"use client";

import { ChevronDown, Search } from "lucide-react";
import { useState } from "react";
import { estilosDoModal as m } from "../../clientes/base/modal-padrao";
import { LogoDaConta } from "../../financeiro/lancamentos/logo-do-banco";
import { Popover, PopoverContent, PopoverTrigger } from "../../ui/shadcn/popover";
import { ICONE } from "./pecas";
import s from "./bancos-do-pedido.module.css";

type Conta = { id: string; nome: string };

export function BancosDoPedido({ contas, empresa, valor, escolher, bloqueado, erro }: {
  contas: Conta[]; empresa: string; valor: string; escolher: (id: string) => void; bloqueado: boolean; erro?: string | undefined;
}) {
  const [dialogo, setDialogo] = useState<HTMLElement | null>(null);
  const [aberto, abrir] = useState(false);
  const [busca, buscar] = useState("");
  const outras = contas.slice(3);
  const outra = outras.find((c) => c.id === valor);
  const filtradas = outras.filter((c) => c.nome.toLocaleLowerCase("pt-BR").includes(busca.toLocaleLowerCase("pt-BR").trim()));
  const rotulo = (c?: Conta) => <>
    <LogoDaConta conta={c ?? { nome: "" }} />
    <span><strong>{c?.nome ?? "Outro"}</strong><small>{c ? empresa : "ver contas"}</small></span>
  </>;
  return <div className={m.campo} ref={(el) => setDialogo(el?.closest("dialog") ?? null)}>
    <span className={m.rotulo}>Banco</span>
    <div className={s.grade} role="group" aria-label="Banco">
      {contas.slice(0, 3).map((c) => <button type="button" key={c.id} className={s.banco} aria-pressed={valor === c.id}
        disabled={bloqueado} title={c.nome} onClick={() => escolher(c.id)}>{rotulo(c)}</button>)}
      {outras.length > 0 && <Popover open={aberto} onOpenChange={(abrirLista) => { abrir(abrirLista); buscar(""); }}>
        <PopoverTrigger asChild>
          <button type="button" aria-label={outra ? "Outro banco, " + outra.nome : "Outro banco"} aria-pressed={Boolean(outra)}
            className={s.banco} disabled={bloqueado}>{rotulo(outra)}<ChevronDown size={14} {...ICONE} /></button>
        </PopoverTrigger>
        <PopoverContent container={dialogo} align="end" className={s.menu} aria-label="Outro banco"
          onEscapeKeyDown={(e) => e.stopPropagation()}>
          <label><Search size={16} {...ICONE} /><input aria-label="Buscar conta" placeholder="Buscar conta…" value={busca} onChange={(e) => buscar(e.target.value)}
            onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); if (filtradas[0]) { escolher(filtradas[0].id); abrir(false); } } }} /></label>
          {filtradas.map((c) => <button type="button" key={c.id} className={s.banco} aria-pressed={valor === c.id}
            onClick={() => { escolher(c.id); abrir(false); }}>{rotulo(c)}</button>)}
          {!filtradas.length && <p role="status">Nenhuma conta encontrada.</p>}
        </PopoverContent>
      </Popover>}
    </div>
    {erro && <span className={m.erro} role="alert">{erro}</span>}
  </div>;
}
