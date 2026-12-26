"use client";

import { Trigger } from "@radix-ui/react-select";
import { Check, ChevronDown, ClipboardList, SquareCheck, X } from "lucide-react";
import { useState } from "react";

import type { ModoDeReposicao } from "../../../lib/estoque-tela";
import { ICONE } from "../../compras/tela/pecas";
import { Select, SelectContent, SelectItem, SelectValue } from "../../ui/shadcn/select";
import estilos from "./barra.module.css";

/** A barra dos itens selecionados (Figma 03D). A única ação em lote é pedir compra. */
export function BarraDeSelecao({ quantos, aoAplicar, aoLimpar }: { quantos: number; aoAplicar: (modo: ModoDeReposicao) => void; aoLimpar: () => void }) {
  const [modo, setModo] = useState<ModoDeReposicao>("junto");
  return <div className={estilos.barra} role="region" aria-label="Ações dos itens selecionados">
    <span className={estilos.conta} role="status"><SquareCheck size={18} {...ICONE} />{quantos} {quantos === 1 ? "selecionado" : "selecionados"}</span>
    <div className={estilos.escolhas}>
      <span className={estilos.acao}><ClipboardList size={16} {...ICONE} />Pedir compra</span>
      <Select value={modo} onValueChange={(v) => setModo(v as ModoDeReposicao)}>
        <Trigger className={estilos.gatilho} aria-label="Como pedir">
          <i className={estilos.ponto} aria-hidden="true" />
          <span><SelectValue /></span>
          <ChevronDown size={16} {...ICONE} />
        </Trigger>
        <SelectContent className={estilos.menu} align="start" aria-label="Como pedir">
          <SelectItem value="junto" textValue="Num pedido só">Num pedido só</SelectItem>
          <SelectItem value="separado" textValue="Um pedido por item">Um pedido por item</SelectItem>
        </SelectContent>
      </Select>
      <button type="button" className={estilos.aplicar} disabled={quantos === 0} onClick={() => aoAplicar(modo)}><Check size={16} {...ICONE} />Aplicar</button>
    </div>
    <button type="button" className={estilos.limpar} onClick={aoLimpar}><X size={16} {...ICONE} /><span>Limpar<span className={estilos.resto}> seleção</span></span></button>
  </div>;
}
