"use client";

import { formatarReais } from "../../../lib/propostas";
import { formatarDecimal, type EntradasDaProposta, type ResultadoDaProposta } from "../../../lib/propostas-solar";
import { CartoesDeNumeros } from "./cartoes-de-numeros";
import { reaisCompactos } from "./formatos";
import styles from "./resumo-da-proposta.module.css";

/** "184 mil" (sem o R$, que já está no rótulo "Investimento (R$)"). */
const semMoeda = (centavos: number) => reaisCompactos(centavos).replace(/^R\$\s*/, "");

/** "4,5 mil/mês", "820/mês". */
export function economiaPorMes(centavos: number): string {
  const reais = centavos / 100;
  return reais >= 1000 ? `${formatarDecimal(Math.round(reais / 100) / 10, 1)} mil/mês` : `${formatarDecimal(Math.round(reais), 0)}/mês`;
}

/** "3,4 anos"; sem retorno em 25 anos, "—". */
export const retornoEmAnos = (meses: number | null) => (meses === null ? "—" : `${formatarDecimal(Math.round((meses / 12) * 10) / 10, 1)} ${Math.round((meses / 12) * 10) / 10 === 1 ? "ano" : "anos"}`);

/** Os três números e as duas linhas do Resultado (Figma 07M) e do Rascunho salvo (07P). */
export function ResumoDaProposta({ projeto, entradas, resultado }: { projeto: string; entradas: EntradasDaProposta; resultado: ResultadoDaProposta }) {
  const vencedora = entradas.cotacoes.find((c) => c.id === entradas.cotacaoVencedoraId);
  return <>
    <CartoesDeNumeros rotulo="Resumo da proposta" itens={[
      { rotulo: "Investimento (R$)", valor: semMoeda(resultado.preco.valor) },
      { rotulo: "Economia (R$)", valor: economiaPorMes(resultado.economiaMensal) },
      { rotulo: "Retorno", valor: retornoEmAnos(resultado.paybackMeses) },
    ]} />
    <ul className={styles.linhas}>
      <li>
        <div><strong>{projeto}</strong><small>{formatarDecimal(resultado.potenciaKwp, 1)} kWp · {entradas.kit.modulos} módulos de {entradas.premissas.potenciaDoModuloWp} Wp</small></div>
        <span>Revisado</span>
      </li>
      {vencedora ? <li>
        <div><strong>{vencedora.fornecedor}</strong><small>Cotação · {formatarReais(resultado.custoDoKit, true)}</small></div>
        <span>Vencedora</span>
      </li> : null}
    </ul>
  </>;
}
