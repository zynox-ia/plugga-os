"use client";

import { formatosDeExportacaoDoCentro, type FormatoDeExportacaoDoCentro } from "@plugga/shared";
import { Trigger as TriggerDoSelect } from "@radix-ui/react-select";
import { Check, ChevronDown, Download, SquareCheckBig, X } from "lucide-react";
import { useState } from "react";

import { estilosDoModal as m } from "../../clientes/base/modal-padrao";
import { Select, SelectContent, SelectItem, SelectValue } from "../../ui/shadcn/select";
import estilos from "./barra-de-exportacao.module.css";
import { reais, textoDaSelecao } from "./detalhes-do-projeto";

const ICONE = { strokeWidth: 1.3, absoluteStrokeWidth: true, "aria-hidden": true } as const;
const ROTULO_DO_FORMATO: Readonly<Record<FormatoDeExportacaoDoCentro, string>> = { pdf: "PDF", csv: "CSV" };

/**
 * A barra das contas marcadas (Figma 06J): quantas e quanto somam, a ação ("Exportar contas"), o formato (PDF ou CSV) e Aplicar.
 * Flutua sobre o fim da lista, dentro da janela; quem exporta é a aba. `container` é a janela, para os menus abrirem por cima dela.
 */
export function BarraDeExportacao({ quantidade, soma, exportando, container, aoLimpar, aoAplicar }: {
  quantidade: number;
  soma: number;
  exportando: boolean;
  container: HTMLElement | null;
  aoLimpar: () => void;
  aoAplicar: (formato: FormatoDeExportacaoDoCentro) => void;
}) {
  const [formato, setFormato] = useState<FormatoDeExportacaoDoCentro>("pdf");
  return <div className={estilos.barra} role="region" aria-label="Ações em lote">
    <span className={estilos.conta} role="status" aria-label={`${textoDaSelecao(quantidade)}, ${reais(soma)}`}>
      <SquareCheckBig size={18} {...ICONE} />{textoDaSelecao(quantidade)}<span className={estilos.soma}> · {reais(soma)}</span>
    </span>
    <button type="button" className={estilos.limpar} onClick={aoLimpar}><X size={16} {...ICONE} /><span>Limpar<span className={estilos.resto}> seleção</span></span></button>
    <div className={estilos.escolhas}>
      <Select value="exportar">
        <TriggerDoSelect aria-label="Ação em lote" className={estilos.gatilho}><SelectValue /><ChevronDown size={16} {...ICONE} /></TriggerDoSelect>
        <SelectContent align="start" container={container} className={`${m.menu} ${estilos.menu}`}>
          <SelectItem value="exportar" className={m.opcao} icone={<span className={m.opcaoIcone}><Download size={16} {...ICONE} /></span>}>Exportar contas</SelectItem>
        </SelectContent>
      </Select>
      <Select value={formato} onValueChange={(v) => setFormato(v as FormatoDeExportacaoDoCentro)}>
        <TriggerDoSelect aria-label="Formato do arquivo" className={`${estilos.gatilho} ${estilos.formato}`}><i className={estilos.ponto} aria-hidden="true" /><SelectValue /><ChevronDown size={16} {...ICONE} /></TriggerDoSelect>
        <SelectContent align="start" container={container} className={`${m.menu} ${estilos.menu}`}>
          {formatosDeExportacaoDoCentro.map((f) => <SelectItem key={f} value={f} className={m.opcao}>{ROTULO_DO_FORMATO[f]}</SelectItem>)}
        </SelectContent>
      </Select>
      <button type="button" className={estilos.aplicar} disabled={exportando || quantidade === 0} onClick={() => aoAplicar(formato)}>
        <Check size={16} strokeWidth={1.4} absoluteStrokeWidth aria-hidden="true" />{exportando ? "Exportando…" : "Aplicar"}
      </button>
    </div>
  </div>;
}
