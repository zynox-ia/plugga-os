"use client";

import { useEffect, useRef, useState } from "react";

import { formatarDecimal, lerDecimal } from "../../../lib/propostas-solar";
import { TextField } from "../../ui";

/** O teto de um campo sem teto próprio: nenhum valor infinito nem absurdo entra nas contas. */
const TETO_PADRAO = 1_000_000_000;

/**
 * Campo de número em pt-BR para as premissas e quantidades da proposta: a pessoa digita
 * "0,80" ou "1.250"; o que não é número (letra, vírgula dupla) mostra o erro e não vai
 * adiante; vazio vale zero. `escala` mostra o valor numa unidade diferente da guardada
 * (80 na tela, 0,8 na conta). Ao sair do campo, o texto volta ao formato com as casas pedidas.
 */
export function CampoNumerico({ label, valor, aoMudar, casas = 0, escala = 1, max = TETO_PADRAO, prefixo, sufixo, erro, semRotulo = false, ...resto }: {
  label: string;
  valor: number;
  aoMudar: (valor: number) => void;
  casas?: number;
  escala?: number;
  max?: number;
  prefixo?: string;
  sufixo?: string;
  erro?: string;
  /** O rótulo só para leitor de tela (a coluna ou o cabeçalho já dizem o que é). */
  semRotulo?: boolean;
  required?: boolean;
  disabled?: boolean;
  className?: string;
}) {
  const mostrar = (n: number) => formatarDecimal(Math.round(n * escala * 10 ** casas) / 10 ** casas, casas);
  const [rascunho, setRascunho] = useState(() => mostrar(valor));
  const emitido = useRef(valor);
  useEffect(() => {
    if (valor !== emitido.current) { emitido.current = valor; setRascunho(mostrar(valor)); }
  }, [valor]);
  const lido = rascunho.trim() === "" ? 0 : lerDecimal(rascunho);
  const acima = lido !== null && max !== undefined && lido > max;
  const invalido = lido === null ? "Use só números, como 0,80." : acima ? `O máximo é ${formatarDecimal(max!, casas)}.` : undefined;
  return <TextField {...resto} {...(semRotulo ? { "aria-label": label } : { label })} type="text" inputMode="decimal" autoComplete="off" value={rascunho} {...(prefixo ? { prefix: prefixo } : {})} {...(sufixo ? { suffix: sufixo } : {})}
    {...(erro ?? invalido ? { error: (erro ?? invalido)! } : {})}
    onChange={(e) => {
      setRascunho(e.target.value);
      const n = e.target.value.trim() === "" ? 0 : lerDecimal(e.target.value);
      if (n === null || (max !== undefined && n > max)) return;
      const guardado = n / escala;
      emitido.current = guardado;
      aoMudar(guardado);
    }}
    onBlur={() => { if (lido !== null && !acima) setRascunho(mostrar(emitido.current)); }} />;
}
