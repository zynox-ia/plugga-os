"use client";

import { Check } from "lucide-react";
import { useState } from "react";

import { Popover, PopoverContent, PopoverTrigger } from "../ui/shadcn/popover";
import styles from "./cartao-de-negocio.module.css";

const OPCOES = [{ value: "urgente", label: "Urgente" }, { value: "medio", label: "Médio" }, { value: "normal", label: "Normal" }] as const;
export type PrioridadeVisual = "" | typeof OPCOES[number]["value"];

/**
 * Selo de prioridade do cartão (Plugga/Selo pequeno, Figma 191:25868). O Figma só desenha o selo em cartão
 * com prioridade; sem prioridade não há selo (nem fantasma ao apontar). Clicar no selo troca ou limpa a prioridade.
 */
export function SeletorBadgePrioridade({ nome, value, somenteLeitura = false, onChange }: {
  nome: string;
  value: PrioridadeVisual;
  somenteLeitura?: boolean;
  onChange: (value: PrioridadeVisual) => void;
}) {
  const [aberto, setAberto] = useState(false);
  const rotulo = OPCOES.find((opcao) => opcao.value === value)?.label;
  if (!rotulo) return null;
  if (somenteLeitura) return <span className={`${styles.selo} ${styles.seloPrioridade}`} data-prioridade={value}><span>{rotulo}</span></span>;

  return (
    <Popover open={aberto} onOpenChange={setAberto}>
      <PopoverTrigger asChild>
        <button type="button" className={`${styles.selo} ${styles.seloPrioridade}`} data-prioridade={value}
          aria-label={`Prioridade de ${nome}`}>
          <span>{rotulo}</span>
        </button>
      </PopoverTrigger>
      <PopoverContent align="end" className={styles.paletaPrioridade} aria-label="Escolher prioridade"
        onClick={(evento) => evento.stopPropagation()}>
        <p className={styles.paletaTitulo}>Prioridade</p>
        <div role="group" aria-label="Prioridade">
          {[{ value: "" as const, label: "Sem prioridade" }, ...OPCOES].map((opcao) => (
            <button key={opcao.value} type="button" className={styles.paletaOpcao}
              aria-pressed={value === opcao.value} onClick={() => { onChange(opcao.value); setAberto(false); }}>
              {value === opcao.value ? <Check size={18} strokeWidth={1.3} absoluteStrokeWidth aria-hidden="true" /> : <span className={styles.paletaVazio} aria-hidden="true" />}
              <span>{opcao.label}</span>
            </button>
          ))}
        </div>
      </PopoverContent>
    </Popover>
  );
}
