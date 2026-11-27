"use client";

import { formatarReais } from "../../../lib/propostas";
import { formatarDecimal } from "../../../lib/propostas-solar";
import type { LinhaDoAno } from "../../../lib/propostas-retorno";
import styles from "./resultado.module.css";

/** A tabela ano a ano: tarifa, produção, fatura sem e com solar, economia e o resultado acumulado do caixa. */
export function TabelaDeAnos({ anos }: { anos: readonly LinhaDoAno[] }) {
  return <details className={styles.tabela}>
    <summary>Tabela de {anos.length} anos</summary>
    <table>
      <caption className="sr-only">Projeção ano a ano: tarifa, produção, fatura sem solar, fatura com solar, economia e resultado acumulado</caption>
      <thead><tr><th scope="col">Ano</th><th scope="col">Tarifa</th><th scope="col">Produção</th><th scope="col">Fatura sem solar</th><th scope="col">Fatura com solar</th><th scope="col">Economia</th><th scope="col">Resultado acumulado</th></tr></thead>
      <tbody>{anos.map((a) => <tr key={a.ano}>
        <th scope="row" data-l="Ano">{a.ano}</th>
        <td data-l="Tarifa">R$ {formatarDecimal(a.tarifa, 2)}</td>
        <td data-l="Produção">{formatarDecimal(a.producaoKwh, 0)} kWh</td>
        <td data-l="Fatura sem solar">{formatarReais(a.faturaSemSolar, true)}</td>
        <td data-l="Fatura com solar">{formatarReais(a.faturaComSolar, true)}</td>
        <td data-l="Economia">{formatarReais(a.economia, true)}</td>
        <td data-l="Resultado acumulado" className={a.fluxoAcumulado < 0 ? styles.negativo : undefined}>{formatarReais(a.fluxoAcumulado, true)}</td>
      </tr>)}</tbody>
    </table>
  </details>;
}
