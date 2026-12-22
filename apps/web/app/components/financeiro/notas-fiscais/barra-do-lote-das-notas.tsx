"use client";

import type { NotaFiscal } from "@plugga/shared";
import { Trigger as TriggerDoSelect } from "@radix-ui/react-select";
import { Check, ChevronDown, Download, SquareCheckBig, X } from "lucide-react";
import { useState } from "react";

import { contagemDaSelecao, formatosDoLote, ROTULO_DO_FORMATO, somaDaSelecao, somaEmTexto, textoDaSelecao, type FormatoDoLote } from "../../../lib/notas-fiscais-tela";
import { estilosDoModal as m } from "../../clientes/base/modal-padrao";
import { Select, SelectContent, SelectItem, SelectValue } from "../../ui/shadcn/select";
import estilos from "./barra-do-lote-das-notas.module.css";

const ICONE = { strokeWidth: 1.3, absoluteStrokeWidth: true, "aria-hidden": true } as const;

/**
 * A barra das notas marcadas (Figma 05C): quantas e quanto somam (a nota cancelada não entra no total), a ação (só "Baixar arquivos"), o formato do
 * arquivo e Aplicar. Quem baixa o .zip é a tela.
 */
export function BarraDoLoteDasNotas({ marcadas, baixando, aoLimpar, aoAplicar }: {
  marcadas: readonly NotaFiscal[];
  baixando: boolean;
  aoLimpar: () => void;
  aoAplicar: (formato: FormatoDoLote) => void;
}) {
  const [formato, setFormato] = useState<FormatoDoLote>("todos");
  const soma = somaDaSelecao(marcadas);
  return <div className={estilos.barra} role="region" aria-label="Ações em lote">
    <span className={estilos.conta} role="status" aria-label={textoDaSelecao(marcadas.length, soma)}><SquareCheckBig size={18} {...ICONE} />{contagemDaSelecao(marcadas.length)}<span className={estilos.soma}> · {somaEmTexto(soma)}</span></span>
    <div className={estilos.escolhas}>
      <Select value="baixar">
        <TriggerDoSelect aria-label="Ação em lote" className={estilos.gatilho}><SelectValue /><ChevronDown size={16} {...ICONE} /></TriggerDoSelect>
        <SelectContent align="start" className={`${m.menu} ${estilos.menu}`}>
          <SelectItem value="baixar" className={m.opcao} icone={<span className={m.opcaoIcone}><Download size={16} {...ICONE} /></span>}>Baixar arquivos</SelectItem>
        </SelectContent>
      </Select>
      <Select value={formato} onValueChange={(v) => setFormato(v as FormatoDoLote)}>
        <TriggerDoSelect aria-label="Formato dos arquivos" className={estilos.gatilho}><i className={estilos.ponto} aria-hidden="true" /><SelectValue /><ChevronDown size={16} {...ICONE} /></TriggerDoSelect>
        <SelectContent align="start" className={`${m.menu} ${estilos.menu}`}>{formatosDoLote.map((f) => <SelectItem key={f} value={f} className={m.opcao}>{ROTULO_DO_FORMATO[f]}</SelectItem>)}</SelectContent>
      </Select>
      <button type="button" className={estilos.aplicar} disabled={baixando || marcadas.length === 0} onClick={() => aoAplicar(formato)}>
        <Check size={16} strokeWidth={1.4} absoluteStrokeWidth aria-hidden="true" />{baixando ? "Baixando…" : "Aplicar"}
      </button>
    </div>
    <button type="button" className={estilos.limpar} onClick={aoLimpar}><X size={16} {...ICONE} /><span>Limpar<span className={estilos.resto}> seleção</span></span></button>
  </div>;
}
