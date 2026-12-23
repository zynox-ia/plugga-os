"use client";

import { Check, ChevronDown, Download, SquareCheck, X } from "lucide-react";
import { useState } from "react";

import { Popover, PopoverContent, PopoverTrigger } from "../ui/shadcn/popover";
import styles from "./tela-de-clientes.module.css";

export type AcaoEmLote = "inativar" | "ativar";

const ROTULO: Record<AcaoEmLote, string> = { inativar: "Inativar clientes", ativar: "Ativar clientes" };

/** Barra flutuante da seleção (Figma "Ações em lote" 327:314187): contagem, ação, Aplicar, Exportar, Limpar. */
export function BarraEmLote({ quantidade, ocupado, podeEditar, aoAplicar, aoExportar, aoLimpar }: { quantidade: number; ocupado: boolean; podeEditar: boolean; aoAplicar: (acao: AcaoEmLote) => void; aoExportar: () => void; aoLimpar: () => void }) {
  const [acao, setAcao] = useState<AcaoEmLote>("inativar");
  const [aberto, setAberto] = useState(false);
  return <div className={styles.lote} role="region" aria-label="Clientes selecionados">
    <span className={styles.loteContagem} role="status"><SquareCheck size={18} strokeWidth={1.3} absoluteStrokeWidth aria-hidden="true" />{quantidade === 1 ? "1 cliente selecionado" : `${quantidade} clientes selecionados`}</span>
    {podeEditar ? <><Popover open={aberto} onOpenChange={setAberto}>
      <PopoverTrigger asChild><button type="button" className={styles.loteAcao} aria-label="Ação em lote" aria-haspopup="menu">{ROTULO[acao]}<ChevronDown size={16} strokeWidth={1.3} absoluteStrokeWidth aria-hidden="true" /></button></PopoverTrigger>
      <PopoverContent className={styles.menu} align="start" side="top" sideOffset={6} role="menu" aria-label="Ação em lote">
        {(["inativar", "ativar"] as const).map((valor) => <button key={valor} type="button" role="menuitemradio" aria-checked={acao === valor} className={styles.menuItem} onClick={() => { setAcao(valor); setAberto(false); }}>
          {acao === valor ? <Check size={18} strokeWidth={1.3} absoluteStrokeWidth aria-hidden="true" /> : <span style={{ width: 18 }} aria-hidden="true" />}{ROTULO[valor]}
        </button>)}
      </PopoverContent>
    </Popover>
    <button type="button" className={styles.botaoPrimario} disabled={ocupado} onClick={() => aoAplicar(acao)}><Check size={16} strokeWidth={1.4} absoluteStrokeWidth aria-hidden="true" />Aplicar</button></> : null}
    <button type="button" className={styles.botaoSecundario} onClick={aoExportar}><Download size={16} strokeWidth={1.4} absoluteStrokeWidth aria-hidden="true" />Exportar</button>
    <button type="button" className={`${styles.loteTexto} ${styles.loteTextoLimpar}`} aria-label="Limpar seleção" onClick={aoLimpar}><X size={20} strokeWidth={1.4} absoluteStrokeWidth aria-hidden="true" /><span>Limpar<span className={styles.soNoDesktop}> seleção</span></span></button>
  </div>;
}
