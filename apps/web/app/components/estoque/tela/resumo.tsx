"use client";

import { rotulosDaCategoriaDeItemDeEstoque, type ItemDeEstoqueNaLista } from "@plugga/shared";

import { qtd } from "../../../lib/estoque";
import { paraRepor, prateleira, resumoDoEstoque } from "../../../lib/estoque-tela";
import { dinheiro } from "../../compras/tela/formato";
import estilos from "./resumo.module.css";

/** "Valor em estoque" e "Para repor" (Figma 03A): os itens ativos da empresa escolhida, sem busca nem situação. */
export function ResumoDoEstoque({ itens, aoAbrir }: { itens: ItemDeEstoqueNaLista[]; aoAbrir: (item: ItemDeEstoqueNaLista) => void }) {
  const { valor, normais, baixos, zerados } = resumoDoEstoque(itens);
  const faltando = paraRepor(itens);
  const contagens = [
    { situacao: "normal", texto: `${normais} ${normais === 1 ? "normal" : "normais"}` },
    { situacao: "abaixo_do_minimo", texto: `${baixos} ${baixos === 1 ? "baixo" : "baixos"}` },
    { situacao: "zerado", texto: `${zerados} ${zerados === 1 ? "zerado" : "zerados"}` },
  ];

  return <div className={estilos.resumo}>
    <section className={estilos.cartao} aria-label="Valor em estoque">
      <div className={estilos.topo}>
        <div>
          <p>Valor em estoque</p>
          <strong>{dinheiro(valor)}</strong>
        </div>
        <ul>{contagens.map((c) => <li key={c.situacao} data-situacao={c.situacao}>{c.texto}</li>)}</ul>
      </div>
      <div className={estilos.prateleira} data-densa={itens.length > 40 ? "true" : undefined}>
        {prateleira(itens).map((g) => <div key={g.categoria} className={estilos.grupo} style={{ flexGrow: g.barras.length }}>
          <div className={estilos.barras} role="img" aria-label={`${rotulosDaCategoriaDeItemDeEstoque[g.categoria]}: ${g.barras.length} ${g.barras.length === 1 ? "item" : "itens"}`}>
            {g.barras.map((b) => <span key={b.id} title={b.texto} data-situacao={b.situacao}><i style={{ height: `${b.altura}%` }} /></span>)}
          </div>
          <small>{rotulosDaCategoriaDeItemDeEstoque[g.categoria]}</small>
        </div>)}
      </div>
      <p className={estilos.legenda}>Linha tracejada: estoque mínimo</p>
    </section>

    <section className={`${estilos.cartao} ${estilos.repor}`} aria-label="Para repor">
      <div className={estilos.reporTopo}>
        <h2>Para repor</h2>
        <span>{faltando.length === 1 ? "1 item" : `${faltando.length} itens`}</span>
      </div>
      {faltando.length ? <ul>
        {faltando.slice(0, 3).map((i) => <li key={i.id}>
          <button type="button" data-situacao={i.saldo.situacao} onClick={() => aoAbrir(i)}>
            <span>{i.nome}</span>
            <small>{Number(i.saldo.faltaParaOMinimo) > 0 ? `faltam ${qtd(i.saldo.faltaParaOMinimo, i.unidade)}` : "sem saldo"}</small>
          </button>
        </li>)}
      </ul> : <p className={estilos.nada}>Nada abaixo do mínimo.</p>}
    </section>
  </div>;
}
