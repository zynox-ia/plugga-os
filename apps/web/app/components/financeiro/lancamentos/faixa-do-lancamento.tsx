"use client";

import type { Lancamento } from "@plugga/shared";

import { valorEmReais } from "../../../lib/compras";
import { textosDaFaixa } from "../../../lib/lancamentos-receita";
import estilos from "./faixa-do-lancamento.module.css";

/**
 * A faixa clara do topo das janelas de formulário da receita (Figma 02J, 02K, 02L e 02N): o cliente, "Gestão dez/2026 · vence em 10 jan"
 * e o valor da cobrança em Zalando. No celular o valor vai para baixo do texto.
 */
export function FaixaDoLancamento({ lancamento: l }: { lancamento: Pick<Lancamento, "favorecido" | "descricao" | "competencia" | "tipo" | "vencimento" | "valor"> }) {
  const { cliente, apoio } = textosDaFaixa(l);
  return (
    <div className={estilos.faixa}>
      <div className={estilos.texto}>
        <strong>{cliente}</strong>
        {apoio ? <span>{apoio}</span> : null}
      </div>
      <p className={estilos.valor}><span className="sr-only">Valor: </span>{valorEmReais(l.valor)}</p>
    </div>
  );
}
