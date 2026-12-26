"use client";

import { Trigger } from "@radix-ui/react-select";
import { Check, ChevronDown, SquareCheck, User, UserRoundCog, X } from "lucide-react";
import { useState } from "react";

import { Select, SelectContent, SelectItem, SelectValue } from "../../ui/shadcn/select";
import estilos from "./barra-do-lote.module.css";
import { ICONE } from "./pecas";

/**
 * A barra dos pedidos selecionados (Figma 01D). A única ação em lote é mudar o
 * responsável; a escolha vale para cada pedido, um envio por vez.
 */
export function BarraDoLote({ quantos, pessoas, aplicando, aoAplicar, aoLimpar }: {
  quantos: number;
  pessoas: readonly { id: string; nome: string }[];
  aplicando: boolean;
  aoAplicar: (responsavelId: string) => void;
  aoLimpar: () => void;
}) {
  const [pessoa, setPessoa] = useState("");
  return <div className={estilos.barra} role="region" aria-label="Ações dos pedidos selecionados">
    <span className={estilos.conta} role="status"><SquareCheck size={18} {...ICONE} />{quantos} {quantos === 1 ? "selecionado" : "selecionados"}</span>
    <div className={estilos.escolhas}>
      <span className={estilos.acao}><UserRoundCog size={16} {...ICONE} />Mudar responsável</span>
      <Select value={pessoa} onValueChange={setPessoa} disabled={aplicando || quantos === 0}>
        <Trigger className={estilos.gatilho} aria-label="Novo responsável">
          <i className={estilos.ponto} aria-hidden="true" />
          <span><SelectValue placeholder="Escolher pessoa" /></span>
          <ChevronDown size={16} {...ICONE} />
        </Trigger>
        <SelectContent className={estilos.menu} align="start" aria-label="Novo responsável">
          {pessoas.map((p) => <SelectItem key={p.id} value={p.id} textValue={p.nome} icone={<User size={16} {...ICONE} />}>{p.nome}</SelectItem>)}
        </SelectContent>
      </Select>
      <button type="button" className={estilos.aplicar} disabled={!pessoa || quantos === 0 || aplicando} onClick={() => aoAplicar(pessoa)}>
        <Check size={16} {...ICONE} />{aplicando ? "Aplicando…" : "Aplicar"}
      </button>
    </div>
    <button type="button" className={estilos.limpar} disabled={aplicando} onClick={aoLimpar}><X size={16} {...ICONE} /><span>Limpar<span className={estilos.resto}> seleção</span></span></button>
  </div>;
}
