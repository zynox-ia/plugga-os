"use client";

import { Trigger as TriggerDoSelect } from "@radix-ui/react-select";
import { Check, ChevronDown, FileDown, SquareCheckBig, X } from "lucide-react";
import { useState } from "react";

import { contagemDaSelecao, formatosDoResumo, ROTULO_DO_FORMATO_DO_RESUMO, textoDaSelecao, valorDoCentro, type FormatoDoResumo } from "../../../lib/centro-de-custo-tela";
import { estilosDoModal as m } from "../../clientes/base/modal-padrao";
import { Select, SelectContent, SelectItem, SelectValue } from "../../ui/shadcn/select";
import estilos from "./barra-do-lote-do-centro.module.css";

const ICONE = { strokeWidth: 1.3, absoluteStrokeWidth: true, "aria-hidden": true } as const;

/**
 * A barra dos projetos marcados (Figma 06D): quantos e quanto somam (a soma dos resultados), a ação (só "Exportar resumo"), o formato do arquivo
 * (PDF ou CSV) e Aplicar. Quem baixa o arquivo é a tela.
 */
export function BarraDoLoteDoCentro({ quantos, soma, exportando, aoLimpar, aoAplicar }: {
  quantos: number;
  /** A soma dos resultados dos projetos marcados, em centavos. */
  soma: number;
  exportando: boolean;
  aoLimpar: () => void;
  aoAplicar: (formato: FormatoDoResumo) => void;
}) {
  const [formato, setFormato] = useState<FormatoDoResumo>("pdf");
  return <div className={estilos.barra} role="region" aria-label="Ações em lote">
    <span className={estilos.conta} role="status" aria-label={textoDaSelecao(quantos, soma)}><SquareCheckBig size={18} {...ICONE} />{contagemDaSelecao(quantos)}<span className={estilos.soma}> · {valorDoCentro(soma)}</span></span>
    <div className={estilos.escolhas}>
      <Select value="exportar">
        <TriggerDoSelect aria-label="Ação em lote" className={estilos.gatilho}><SelectValue /><ChevronDown size={16} {...ICONE} /></TriggerDoSelect>
        <SelectContent align="start" className={`${m.menu} ${estilos.menu}`}>
          <SelectItem value="exportar" className={m.opcao} icone={<span className={m.opcaoIcone}><FileDown size={16} {...ICONE} /></span>}>Exportar resumo</SelectItem>
        </SelectContent>
      </Select>
      <Select value={formato} onValueChange={(v) => setFormato(v as FormatoDoResumo)}>
        <TriggerDoSelect aria-label="Formato do arquivo" className={estilos.gatilho}><i className={estilos.ponto} aria-hidden="true" /><SelectValue /><ChevronDown size={16} {...ICONE} /></TriggerDoSelect>
        <SelectContent align="start" className={`${m.menu} ${estilos.menu}`}>{formatosDoResumo.map((f) => <SelectItem key={f} value={f} className={m.opcao}>{ROTULO_DO_FORMATO_DO_RESUMO[f]}</SelectItem>)}</SelectContent>
      </Select>
      <button type="button" className={estilos.aplicar} disabled={exportando || quantos === 0} onClick={() => aoAplicar(formato)}>
        <Check size={16} strokeWidth={1.4} absoluteStrokeWidth aria-hidden="true" />{exportando ? "Exportando…" : "Aplicar"}
      </button>
    </div>
    <button type="button" className={estilos.limpar} onClick={aoLimpar}><X size={16} {...ICONE} /><span>Limpar<span className={estilos.resto}> seleção</span></span></button>
  </div>;
}
