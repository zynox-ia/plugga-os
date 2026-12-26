"use client";

import type { ResumoDoAnoDosFornecedores } from "@plugga/shared";
import { ArrowUpRight } from "lucide-react";

import { nomeDoFornecedor } from "../../../lib/fornecedores";
import { resumoDoAno, textoDeVitorias } from "../../../lib/fornecedores-tela";
import { dinheiro } from "../../compras/tela/formato";
import { ICONE, ICONE_DA_CATEGORIA } from "../../compras/tela/pecas";
import { Quadradinhos, rotuloDaCategoria } from "./pecas";
import estilos from "./resumo.module.css";

/** As cores da barra, da categoria que mais comprou para a que menos comprou. */
const CORES = ["#007c5f", "#00af88", "#6fd0b4", "#91cac9", "#c3e2e1", "#ddebea"];

/** "Comprado em 2026" e "Mais comprado do ano" (Figma 02A): sempre sobre o cadastro inteiro, sem os filtros. */
export function ResumoDoAno({ somas, ano, aoAbrir }: { somas: ResumoDoAnoDosFornecedores; ano: string; aoAbrir: (id: string) => void }) {
  const { total, porCategoria, maisComprado } = resumoDoAno(somas);
  const destaque = maisComprado?.fornecedor;
  const Icone = destaque ? ICONE_DA_CATEGORIA[destaque.categoria] : null;
  const vitorias = destaque ? textoDeVitorias(destaque.vitorias, destaque.cotacoes) : null;

  return <div className={estilos.resumo}>
    <section className={estilos.total} aria-label={`Comprado em ${ano}`}>
      <div>
        <p>Comprado em {ano}</p>
        {total === null
          ? <span className={estilos.semCompra}>Nenhuma compra concluída em {ano}.</span>
          : <strong>{dinheiro(total)}</strong>}
      </div>
      {porCategoria.length ? <>
        <div className={estilos.barra} aria-hidden="true">
          {porCategoria.map((c, i) => <i key={c.categoria} style={{ flexGrow: c.valor, background: CORES[i] }} />)}
        </div>
        <ul className={estilos.legenda}>
          {porCategoria.map((c, i) => <li key={c.categoria}>
            <span><i style={{ background: CORES[i] }} aria-hidden="true" />{rotuloDaCategoria(c.categoria)}</span>
            <b>{c.percentual}%</b>
          </li>)}
        </ul>
      </> : null}
    </section>

    {destaque && maisComprado && Icone ? <section className={estilos.destaque} aria-label="Mais comprado do ano">
      <button type="button" className={estilos.abrir} onClick={() => aoAbrir(destaque.id)}>
        <span className={estilos.icone} aria-hidden="true"><Icone size={20} {...ICONE} /></span>
        <span className={estilos.nome}><small>Mais comprado do ano</small><b>{nomeDoFornecedor(destaque)}</b></span>
        <ArrowUpRight size={18} {...ICONE} />
      </button>
      <div>
        <strong>{dinheiro(destaque.compradoNoAno)}</strong>
        <p>{maisComprado.percentual}% de tudo que compramos</p>
      </div>
      <div className={estilos.cotacoes}>
        <Quadradinhos resultados={destaque.cotacoesRecentes} tamanho="destaque" />
        {vitorias ? <span>{vitorias}</span> : null}
      </div>
    </section> : null}
  </div>;
}
