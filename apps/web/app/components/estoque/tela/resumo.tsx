"use client";

import { rotulosDaCategoriaDeItemDeEstoque, type ItemDeEstoqueNaLista } from "@plugga/shared";
import { ClipboardList } from "lucide-react";

import { qtd } from "../../../lib/estoque";
import { BARRAS_POR_CATEGORIA, paraRepor, prateleira, resumoDoEstoque } from "../../../lib/estoque-tela";
import { dinheiro } from "../../compras/tela/formato";
import { ICONE } from "../../compras/tela/pecas";
import estilos from "./resumo.module.css";

/** "Valor em estoque" e "Para repor" (Figma 03A): os itens ativos da empresa escolhida, sem busca nem situação. */
export function ResumoDoEstoque({ itens, aoAbrir, aoPedir }: { itens: ItemDeEstoqueNaLista[]; aoAbrir: (item: ItemDeEstoqueNaLista) => void; aoPedir?: () => void }) {
  const { valor, normais, baixos, zerados } = resumoDoEstoque(itens);
  const faltando = paraRepor(itens);
  const grupos = prateleira(itens);
  const mostrados = grupos.reduce((soma, g) => soma + g.barras.length, 0);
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
      <div className={estilos.prateleira}>
        {grupos.map((g) => <div key={g.categoria} className={estilos.grupo} style={{ flexGrow: g.barras.length }}>
          <div className={estilos.barras} role="img" aria-label={`${rotulosDaCategoriaDeItemDeEstoque[g.categoria]}: ${g.barras.length < g.total ? `${g.barras.length} de ${g.total}` : g.total} ${g.total === 1 ? "item" : "itens"}`}>
            {g.barras.map((b) => <span key={b.id} title={b.texto} data-situacao={b.situacao}><i style={{ height: `${b.altura}%` }} /></span>)}
          </div>
          <small>{rotulosDaCategoriaDeItemDeEstoque[g.categoria]}</small>
        </div>)}
      </div>
      {mostrados < itens.length ? <p className={estilos.corte}>{mostrados} de {itens.length} itens: até {BARRAS_POR_CATEGORIA} por categoria, os que mais pedem atenção</p> : null}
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
      {aoPedir && faltando.length ? <button type="button" className={estilos.pedir} onClick={aoPedir}><ClipboardList size={16} {...ICONE} />{faltando.length === 1 ? "Pedir compra" : `Pedir compra dos ${faltando.length}`}</button> : null}
    </section>
  </div>;
}
