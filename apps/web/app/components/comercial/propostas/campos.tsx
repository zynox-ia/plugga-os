"use client";

import { ChevronDown } from "lucide-react";
import { useEffect, useId, useRef, useState, type InputHTMLAttributes, type ReactNode } from "react";

import { formatarDecimal, lerDecimal } from "../../../lib/propostas-solar";
import { MenuSuspenso, type OpcaoDoMenu } from "./menu-suspenso";
import styles from "./campos.module.css";

/** O campo do Figma (Plugga/Campo 46:309): rótulo 14/20 600, caixa de 46 px com borda #AFC2C2, raio 12 e ícone de 20 px. */
type Base = { rotulo: string; icone?: ReactNode; erro?: string | undefined; className?: string; /** "plano": a caixa de 44 px do Figma dos pop-ups e do Dimensionamento (borda #CADCDB, raio 11). */ variante?: "plano" };

export function CampoDeSelecao({ rotulo, icone, valor, opcoes, aoMudar, erro, desabilitado = false, marcador, variante, className = "" }: Base & {
  valor: string; opcoes: readonly OpcaoDoMenu[]; aoMudar: (valor: string) => void; desabilitado?: boolean; marcador?: string;
}) {
  const id = useId();
  const atual = opcoes.find((o) => o.value === valor);
  return <div className={`${styles.campo} ${className}`} data-variante={variante}>
    <label id={id} className={styles.rotulo}>{rotulo}</label>
    <MenuSuspenso rotulo={rotulo} opcoes={opcoes.map((o) => ({ ...o, icone: o.icone ?? icone }))} valor={valor} aoEscolher={aoMudar} noDialogo classeDoPainel={styles.painel}
      gatilho={(props, aberto) => <button {...props} disabled={desabilitado} aria-labelledby={`${id}-valor ${id}`} aria-invalid={erro ? true : undefined} className={styles.caixa} data-aberto={aberto || undefined}>
        {icone ? <span className={styles.icone} aria-hidden="true">{icone}</span> : null}
        <span id={`${id}-valor`} className={styles.valor} data-vazio={atual ? undefined : true}>{atual?.label ?? marcador ?? "Selecione"}</span>
        <ChevronDown className={styles.seta} size={20} strokeWidth={1.3} absoluteStrokeWidth aria-hidden="true" />
      </button>} />
    {erro ? <p className={styles.erro} role="alert">{erro}</p> : null}
  </div>;
}

export function CampoDeTexto({ rotulo, icone, erro, className = "", variante, sufixo, prefixo, ...resto }: Base & { sufixo?: string; prefixo?: string } & Omit<InputHTMLAttributes<HTMLInputElement>, "className">) {
  const id = useId();
  return <div className={`${styles.campo} ${className}`} data-variante={variante}>
    <label htmlFor={id} className={styles.rotulo}>{rotulo}</label>
    <div className={styles.caixa} data-erro={erro ? true : undefined} data-leitura={resto.readOnly || resto.disabled ? true : undefined}>
      {icone ? <span className={styles.icone} aria-hidden="true">{icone}</span> : null}
      {prefixo ? <span className={styles.afixo}>{prefixo}</span> : null}
      <input id={id} className={styles.entrada} aria-invalid={erro ? true : undefined} {...resto} />
      {sufixo ? <span className={styles.afixo}>{sufixo}</span> : null}
    </div>
    {erro ? <p className={styles.erro} role="alert">{erro}</p> : null}
  </div>;
}

const TETO = 1_000_000_000;

/**
 * Campo de número em pt-BR (digita "0,80" ou "1.250"): o que não é número mostra o erro e não vai adiante; vazio vale zero.
 * `escala` mostra o valor numa unidade diferente da guardada (83,3 na tela, 0,167 na conta). Ao sair, volta ao formato com as casas.
 */
export function CampoDeNumero({ rotulo, valor, aoMudar, casas = 0, escala = 1, max = TETO, aparar = false, erro, ...resto }: Base & {
  /** Tira os zeros à direita ("25" em vez de "25,0"). */
  aparar?: boolean;
  valor: number; aoMudar: (valor: number) => void; casas?: number; escala?: number; max?: number; sufixo?: string; prefixo?: string; semRotulo?: boolean; disabled?: boolean; readOnly?: boolean; placeholder?: string;
}) {
  const mostrar = (n: number) => { const v = Math.round(n * escala * 10 ** casas) / 10 ** casas; return aparar ? v.toLocaleString("pt-BR", { maximumFractionDigits: casas }) : formatarDecimal(v, casas); };
  const [texto, setTexto] = useState(() => mostrar(valor));
  const emitido = useRef(valor);
  useEffect(() => { if (valor !== emitido.current) { emitido.current = valor; setTexto(mostrar(valor)); } }, [valor]);
  const lido = texto.trim() === "" ? 0 : lerDecimal(texto);
  const acima = lido !== null && lido > max;
  const invalido = lido === null ? "Use só números, como 0,80." : acima ? `O máximo é ${formatarDecimal(max, casas)}.` : undefined;
  const { semRotulo, ...campo } = resto;
  return <CampoDeTexto rotulo={rotulo} type="text" inputMode="decimal" autoComplete="off" value={texto} erro={erro ?? invalido} {...(semRotulo ? { "aria-label": rotulo } : {})} {...campo}
    onChange={(e) => {
      setTexto(e.target.value);
      const n = e.target.value.trim() === "" ? 0 : lerDecimal(e.target.value);
      if (n === null || n > max) return;
      emitido.current = n / escala;
      aoMudar(n / escala);
    }}
    onBlur={() => { if (lido !== null && !acima) setTexto(mostrar(emitido.current)); }} />;
}
