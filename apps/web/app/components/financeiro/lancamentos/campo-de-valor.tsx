"use client";

import { Banknote } from "lucide-react";

import { estilosDoModal as m } from "../../clientes/base/modal-padrao";
import { maskCurrencyTyping } from "../../ui/currency-value";

/** O campo de valor em reais das janelas da receita (Figma "Valor da nota" e "Valor recebido"): ícone de cédula, "R$ 4.280,00" e a máscara de app de banco. */
export function CampoDeValor({ id, rotulo, valor, aoMudar, erro, desabilitado = false }: {
  id: string;
  rotulo: string;
  /** Como a pessoa vê, sem o "R$": "4.280,00". */
  valor: string;
  aoMudar: (valor: string) => void;
  erro?: string | undefined;
  desabilitado?: boolean;
}) {
  return <div className={m.campo}>
    <label htmlFor={id}>{rotulo}</label>
    <div className={m.caixa} data-erro={erro ? "true" : undefined}>
      <span className={m.caixaIcone} aria-hidden="true"><Banknote size={20} strokeWidth={1.3} absoluteStrokeWidth /></span>
      <input id={id} className={m.entrada} type="text" inputMode="numeric" autoComplete="off" placeholder="R$ 0,00" disabled={desabilitado}
        value={valor ? `R$ ${valor}` : ""} aria-invalid={erro ? true : undefined}
        onChange={(e) => aoMudar(maskCurrencyTyping(e.target.value, valor, false, 14).text)} />
    </div>
    {erro ? <span className={m.erro} role="alert">{erro}</span> : null}
  </div>;
}
