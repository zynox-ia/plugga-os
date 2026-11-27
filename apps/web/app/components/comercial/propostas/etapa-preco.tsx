"use client";

import { Banknote, CreditCard, Landmark, RotateCcw } from "lucide-react";

import { diaLegivel, formatarReais } from "../../../lib/propostas";
import { MAO_DE_OBRA_POR_KWP, trocarTipoDeCondicao } from "../../../lib/propostas-rascunho";
import { somarDias, type CondicaoDePagamento, type EntradasDaProposta, type ResultadoDaProposta } from "../../../lib/propostas-solar";
import { SeletorEmCartoes } from "../../financeiro/seletor-em-cartoes";
import { Button, CurrencyField } from "../../ui";
import visao from "../../pipelines/resumo-do-lead.module.css";
import { CampoNumerico } from "./campo-numerico";
import { ItensDePreco } from "./itens-de-preco";
import type { PropsDaEtapa } from "./etapa-lead";
import styles from "./nova-proposta.module.css";

const TIPOS = [
  { value: "avista" as const, titulo: "À vista", icone: <Banknote size={16} /> },
  { value: "parcelado" as const, titulo: "Parcelado", icone: <CreditCard size={16} /> },
  { value: "financiamento" as const, titulo: "Financiamento", icone: <Landmark size={16} /> },
];
const emReais = (centavos: number) => (centavos / 100).toFixed(2);
const paraCentavos = (reais: string) => Math.round(Number(reais || "0") * 100);

/** 5. Preço e condições: kit + mão de obra + margem = valor; como o cliente paga; até quando vale. */
export function EtapaPreco({ r, mudar, entradas, resultado, hoje }: PropsDaEtapa & { entradas: EntradasDaProposta; resultado: ResultadoDaProposta; hoje: string }) {
  const { preco, plano } = resultado;
  const c = r.condicao;
  const trocarCondicao = (parcial: Partial<CondicaoDePagamento>) => mudar({ condicao: { ...c, ...parcial } as CondicaoDePagamento });
  const pontos = (bp: number) => Math.round(bp);
  return <div className={visao.resumo}>
    <section className={visao.secao} aria-labelledby="etapa-valor">
      <h3 id="etapa-valor">Preço</h3>
      <div className={styles.campos}>
        <CurrencyField label="Mão de obra e instalação" mascaraDeCentavos maximoDeAlgarismos={10} value={emReais(entradas.maoDeObra)} onValueChange={(v) => mudar({ maoDeObra: paraCentavos(v) })} />
      </div>
      {r.maoDeObra !== null ? <div className={styles.acoesDaSecao}><Button variant="secondary" size="sm" icon={<RotateCcw size={14} />} onClick={() => mudar({ maoDeObra: null })}>Voltar à sugestão ({formatarReais(MAO_DE_OBRA_POR_KWP, true)} por kWp)</Button></div> : null}
      <dl className={`${visao.grade} ${styles.composicao}`}>
        <div><dt>Kit</dt><dd>{formatarReais(preco.custoDoKit)}</dd></div>
        <div><dt>Mão de obra</dt><dd>{formatarReais(preco.maoDeObra)}</dd></div>
        <div><dt>Custo total</dt><dd>{formatarReais(preco.custo)}</dd></div>
        <div><dt>Itens de preço</dt><dd>{formatarReais(preco.margem)}</dd></div>
        <div><dt>Comissão</dt><dd>{formatarReais(preco.comissao)}</dd></div>
        <div><dt>Lucro</dt><dd>{formatarReais(preco.lucro)}</dd></div>
        <div className={styles.valorFinal}><dt>Valor da proposta</dt><dd>{formatarReais(preco.valor)}</dd></div>
      </dl>
    </section>

    <section className={visao.secao} aria-labelledby="etapa-itens">
      <h3 id="etapa-itens">Itens do preço</h3>
      <ItensDePreco itens={r.itensDePreco} calculados={preco.itens} erroDoPreco={preco.erro} aoMudar={(itensDePreco) => mudar({ itensDePreco })} />
    </section>

    <section className={visao.secao} aria-labelledby="etapa-pagamento">
      <h3 id="etapa-pagamento">Condições de pagamento</h3>
      <div className={styles.tres}><SeletorEmCartoes legenda="Forma de pagamento" nome="forma-de-pagamento" valor={c.tipo} aoMudar={(tipo) => { if (tipo !== c.tipo) mudar({ condicao: trocarTipoDeCondicao(tipo) }); }} opcoes={TIPOS} /></div>
      <div className={styles.campos}>
        {c.tipo === "avista" ? <CampoNumerico label="Desconto à vista" sufixo="%" escala={0.01} casas={1} max={30} valor={c.descontoBp} aoMudar={(bp) => trocarCondicao({ descontoBp: pontos(bp) })} /> : null}
        {c.tipo !== "avista" ? <CampoNumerico label="Entrada" sufixo="%" escala={0.01} casas={0} max={90} valor={c.entradaBp} aoMudar={(bp) => trocarCondicao({ entradaBp: pontos(bp) })} /> : null}
        {c.tipo !== "avista" ? <CampoNumerico label="Parcelas" sufixo="x" valor={c.parcelas} max={120} aoMudar={(n) => trocarCondicao({ parcelas: Math.round(n) })} /> : null}
        {c.tipo === "financiamento" ? <CampoNumerico label="Taxa do financiamento" sufixo="% ao mês" escala={0.01} casas={2} max={10} valor={c.taxaMensalBp} aoMudar={(bp) => trocarCondicao({ taxaMensalBp: pontos(bp) })} /> : null}
        <CampoNumerico label="Validade da proposta" sufixo="dias" valor={r.validadeDias} max={90} aoMudar={(n) => mudar({ validadeDias: Math.round(n) })} />
      </div>
      <dl className={`${visao.grade} ${styles.composicao}`}>
        <div><dt>{plano.tipo === "avista" ? "À vista" : "Entrada"}</dt><dd>{formatarReais(plano.entrada)}</dd></div>
        {plano.parcelas > 0 ? <div><dt>{plano.parcelas} parcelas de</dt><dd>{formatarReais(plano.valorDaParcela)}</dd></div> : null}
        <div><dt>Total a pagar</dt><dd>{formatarReais(plano.totalAPagar)}</dd></div>
        <div><dt>Válida até</dt><dd>{diaLegivel(somarDias(hoje, r.validadeDias))}</dd></div>
      </dl>
    </section>
  </div>;
}
