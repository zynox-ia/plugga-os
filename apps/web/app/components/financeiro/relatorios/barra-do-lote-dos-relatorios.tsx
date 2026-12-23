"use client";

import { Trigger as TriggerDoSelect } from "@radix-ui/react-select";
import { Check, ChevronDown, FileDown, SquareCheckBig, X } from "lucide-react";
import { useState } from "react";

import { contagemDaSelecao, formatosDoLote, ROTULO_DO_FORMATO_DO_LOTE, type FormatoDoLote } from "../../../lib/relatorios-tela";
import { estilosDoModal as m } from "../../clientes/base/modal-padrao";
import { Select, SelectContent, SelectItem, SelectValue } from "../../ui/shadcn/select";
import estilos from "./barra-do-lote-dos-relatorios.module.css";

const ICONE = { strokeWidth: 1.3, absoluteStrokeWidth: true, "aria-hidden": true } as const;

/**
 * A barra dos relatórios marcados (Figma 07C): quantos, a ação (só "Exportar"), o formato do arquivo (PDF ou CSV) e Aplicar. Com mais de um
 * relatório o arquivo é um .zip; quem baixa é a tela.
 */
export function BarraDoLoteDosRelatorios({ quantos, exportando, aoLimpar, aoAplicar }: {
  quantos: number;
  exportando: boolean;
  aoLimpar: () => void;
  aoAplicar: (formato: FormatoDoLote) => void;
}) {
  const [formato, setFormato] = useState<FormatoDoLote>("pdf");
  return <div className={estilos.barra} role="region" aria-label="Ações em lote">
    <span className={estilos.conta} role="status"><SquareCheckBig size={18} {...ICONE} />{contagemDaSelecao(quantos)}</span>
    <div className={estilos.escolhas}>
      <Select value="exportar">
        <TriggerDoSelect aria-label="Ação em lote" className={estilos.gatilho}><SelectValue /><ChevronDown size={16} {...ICONE} /></TriggerDoSelect>
        <SelectContent align="start" className={`${m.menu} ${estilos.menu}`}>
          <SelectItem value="exportar" className={m.opcao} icone={<span className={m.opcaoIcone}><FileDown size={16} {...ICONE} /></span>}>Exportar</SelectItem>
        </SelectContent>
      </Select>
      <Select value={formato} onValueChange={(v) => setFormato(v as FormatoDoLote)}>
        <TriggerDoSelect aria-label="Formato do arquivo" className={estilos.gatilho}><i className={estilos.ponto} aria-hidden="true" /><SelectValue /><ChevronDown size={16} {...ICONE} /></TriggerDoSelect>
        <SelectContent align="start" className={`${m.menu} ${estilos.menu}`}>{formatosDoLote.map((f) => <SelectItem key={f} value={f} className={m.opcao}>{ROTULO_DO_FORMATO_DO_LOTE[f]}</SelectItem>)}</SelectContent>
      </Select>
      <button type="button" className={estilos.aplicar} disabled={exportando || quantos === 0} onClick={() => aoAplicar(formato)}>
        <Check size={16} strokeWidth={1.4} absoluteStrokeWidth aria-hidden="true" />{exportando ? "Exportando…" : "Aplicar"}
      </button>
    </div>
    <button type="button" className={estilos.limpar} onClick={aoLimpar}><X size={16} {...ICONE} /><span>Limpar<span className={estilos.resto}> seleção</span></span></button>
  </div>;
}
