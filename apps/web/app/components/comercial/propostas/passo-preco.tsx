"use client";

import { descricaoDaCondicao } from "../../../lib/propostas";
import { comMargem, margemDosItens, trocarTipoDeCondicao } from "../../../lib/propostas-rascunho";
import type { CondicaoDePagamento } from "../../../lib/propostas-solar";
import { CampoDeNumero, CampoDeSelecao, CampoDeTexto } from "./campos";
import { CartoesDeNumeros } from "./cartoes-de-numeros";
import { reaisCompactos } from "./formatos";
import styles from "./passos.module.css";
import type { PropsDoPasso } from "./tipos-do-assistente";

const FORMAS: readonly { value: CondicaoDePagamento["tipo"]; label: string }[] = [
  { value: "avista", label: "À vista" },
  { value: "parcelado", label: "Entrada + saldo" },
  { value: "financiamento", label: "Financiamento" },
];

/**
 * 6. Preço e condições (Figma 07J, 245:77776): kit cotado, instalação e outros custos; margem, desconto e validade; a forma de pagamento
 * e a condição negociada. O desconto só existe no pagamento à vista, e a entrada, as parcelas e a taxa aparecem quando a forma pede.
 */
export function PassoPreco({ r, mudar, entradas, resultado }: PropsDoPasso) {
  const preco = resultado.preco;
  const vencedora = entradas.cotacoes.find((c) => c.id === entradas.cotacaoVencedoraId);
  const custoTotal = preco.custo + preco.itens.filter((i) => i.tipo !== "percentual-do-preco").reduce((s, i) => s + i.montante, 0);
  const margemBp = margemDosItens(r.itensDePreco);
  const c = r.condicao;
  const erroDaMargem = preco.erro ?? (margemBp >= 10_000 ? `A margem precisa ficar abaixo de 100%.` : undefined);
  return <div className={styles.passo}>
    <h4 className={styles.titulo}>{vencedora ? `Cotação escolhida · ${vencedora.fornecedor}` : "Composição comercial"}</h4>
    <div className={`${styles.campos} ${styles.campos3}`}>
      <CampoDeTexto variante="plano" rotulo="Kit cotado" value={reaisCompactoInteiro(preco.custoDoKit)} readOnly />
      <CampoDeNumero variante="plano" rotulo="Instalação" valor={entradas.maoDeObra} escala={0.01} prefixo="R$" max={100_000_000} aoMudar={(maoDeObra) => mudar({ maoDeObra: Math.round(maoDeObra) })} />
      <CampoDeNumero variante="plano" rotulo="Outros custos" valor={r.outrosCustos} escala={0.01} prefixo="R$" max={100_000_000} aoMudar={(outrosCustos) => mudar({ outrosCustos: Math.round(outrosCustos) })} />
    </div>
    <div className={`${styles.campos} ${styles.campos3}`}>
      <div data-campo="itens"><CampoDeNumero variante="plano" rotulo="Margem sobre a venda" aparar valor={margemBp} escala={0.01} casas={1} sufixo="%" max={99.9} {...(erroDaMargem ? { erro: erroDaMargem } : {})}
        aoMudar={(bp) => mudar({ itensDePreco: comMargem(r.itensDePreco, bp) })} /></div>
      {c.tipo === "avista"
        ? <CampoDeNumero variante="plano" rotulo="Desconto à vista" aparar valor={c.descontoBp} escala={0.01} casas={1} sufixo="%" max={100} aoMudar={(descontoBp) => mudar({ condicao: { ...c, descontoBp: Math.round(descontoBp) } })} />
        : <CampoDeTexto variante="plano" rotulo="Desconto à vista" value="Só no pagamento à vista" readOnly />}
      <CampoDeNumero variante="plano" rotulo="Validade" valor={r.validadeDias} sufixo="dias" max={365} aoMudar={(validadeDias) => mudar({ validadeDias: Math.max(1, Math.round(validadeDias)) })} />
    </div>
    <div className={styles.campos}>
      <CampoDeSelecao variante="plano" rotulo="Pagamento" valor={c.tipo} opcoes={FORMAS} aoMudar={(tipo) => mudar({ condicao: trocarTipoDeCondicao(tipo as CondicaoDePagamento["tipo"]) })} />
      <CampoDeTexto variante="plano" rotulo="Condição negociada" value={descricaoDaCondicao(c, resultado.plano)} readOnly title={descricaoDaCondicao(c, resultado.plano)} />
    </div>
    {c.tipo !== "avista" ? <div className={`${styles.campos} ${styles.campos3}`}>
      <CampoDeNumero variante="plano" rotulo="Entrada" aparar valor={c.entradaBp} escala={0.01} casas={1} sufixo="%" max={100} aoMudar={(entradaBp) => mudar({ condicao: { ...c, entradaBp: Math.round(entradaBp) } })} />
      <CampoDeNumero variante="plano" rotulo="Parcelas" valor={c.parcelas} sufixo="x" max={120} aoMudar={(parcelas) => mudar({ condicao: { ...c, parcelas: Math.max(1, Math.round(parcelas)) } })} />
      {c.tipo === "financiamento" ? <CampoDeNumero variante="plano" rotulo="Taxa ao mês" aparar valor={c.taxaMensalBp} escala={0.01} casas={2} sufixo="%" max={20} aoMudar={(taxaMensalBp) => mudar({ condicao: { ...c, taxaMensalBp: Math.round(taxaMensalBp) } })} /> : null}
    </div> : null}
    <CartoesDeNumeros rotulo="Resumo do preço" itens={[
      { rotulo: "Custo", valor: reaisCompactos(custoTotal) },
      { rotulo: "Margem", valor: reaisCompactos(preco.valor - custoTotal) },
      { rotulo: "Total", valor: reaisCompactos(preco.valor) },
    ]} />
  </div>;
}

/** "R$ 104.200" (sem centavos), o valor do campo de leitura. */
function reaisCompactoInteiro(centavos: number) {
  return new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL", maximumFractionDigits: 0 }).format(centavos / 100);
}
