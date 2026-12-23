"use client";

import { reais } from "./detalhes-do-projeto";
import estilos from "./faixa-de-contas.module.css";
import { RiscosEmBarras } from "./riscos-em-barras";

export type ParteDaFaixa = { rotulo: string; valor: number; cor: string };

/**
 * A faixa de cima das abas Entradas e Saídas (Figma 06F e 06G): o total em destaque com a nota embaixo e, ao lado, o gráfico em riscos
 * com a legenda de cada parte (Recebido e A receber; Material, Mão de obra, Serviços, Locação…).
 */
export function FaixaDeContas({ rotulo, total, apoio, partes, rotuloDoGrafico }: { rotulo: string; total: number; apoio: string; partes: readonly ParteDaFaixa[]; rotuloDoGrafico: string }) {
  return <section className={estilos.faixa} aria-label={rotulo}>
    <div className={estilos.total}>
      <span>{rotulo}</span>
      <strong>{reais(total)}</strong>
      <small>{apoio}</small>
    </div>
    <div className={estilos.divisao}>
      <RiscosEmBarras partes={partes} rotulo={rotuloDoGrafico} />
      <ul className={estilos.legenda}>
        {partes.map((p) => <li key={p.rotulo}>
          <span className={estilos.rotulo}><i style={{ background: p.cor }} aria-hidden="true" />{p.rotulo}</span>
          <b>{reais(p.valor)}</b>
        </li>)}
      </ul>
    </div>
  </section>;
}
