"use client";

import type { ComponentProps } from "react";

import { maskCurrencyTyping, parsePasteWithCents } from "../ui/currency-value";

type Props = Omit<ComponentProps<"input">, "value" | "onChange" | "onPaste" | "type" | "inputMode" | "prefix"> & {
  /** Como a pessoa vê, sem o "R$": "4.280,00". Vazio é uma string vazia. */
  valor: string;
  aoMudar: (valor: string) => void;
  /** O "R$" dentro do campo, para quem não o mostra ao lado. */
  prefixo?: boolean;
  /** A tecla "-" alterna o sinal, como no saldo de uma conta. */
  permitirNegativo?: boolean;
};

/** O campo de dinheiro do Financeiro: os algarismos entram pelos centavos, e o valor colado com centavos troca o que estava. */
export function EntradaDeDinheiro({ valor, aoMudar, prefixo = false, permitirNegativo = false, ...props }: Props) {
  return <input {...props} type="text" inputMode={permitirNegativo ? "decimal" : "numeric"} autoComplete="off"
    value={prefixo && valor ? `R$ ${valor}` : valor}
    onChange={(e) => aoMudar(maskCurrencyTyping(e.target.value, valor, permitirNegativo, 14).text)}
    onPaste={(e) => {
      const colado = parsePasteWithCents(e.clipboardData.getData("text"), permitirNegativo, 14);
      if (!colado || props.disabled) return;
      e.preventDefault();
      aoMudar(colado.text);
    }} />;
}
