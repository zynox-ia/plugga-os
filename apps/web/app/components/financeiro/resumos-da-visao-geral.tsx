import { ArrowRight, Boxes, ShoppingCart, type LucideIcon } from "lucide-react";
import type { ReactNode } from "react";

import { reais, resumoDoProjeto, totalDaSaidaDoEstoque, type Projeto } from "../../lib/prototipo-centro-de-custo";
import styles from "./registros-do-projeto.module.css";

/** As linhas mais relevantes de cada bloco da Visão geral. */
const LINHAS_NO_RESUMO = 3;

type Linha = { id: string; nome: string; detalhe: string; valor: number | null };

function ResumoDeUmLado({ id, titulo, icone: Icone, total, contagem, linhas, vazio, rotuloDoLink, aoVerTodos }: {
  id: string;
  titulo: string;
  icone: LucideIcon;
  total: number;
  contagem: string;
  linhas: Linha[];
  vazio: string;
  rotuloDoLink: string;
  aoVerTodos: () => void;
}): ReactNode {
  return <section className={styles.resumoDoLado} aria-labelledby={`${id}-titulo`}>
    <header className={styles.resumoTopo}>
      <span className={styles.resumoIcone} aria-hidden="true"><Icone size={16} /></span>
      <h3 id={`${id}-titulo`}>{titulo}</h3>
      {linhas.length ? <span className={styles.resumoTotal}><strong>{reais(total)}</strong><small>{contagem}</small></span> : null}
    </header>
    {linhas.length ? <>
      <ul className={styles.resumoLinhas}>{linhas.map((l) => <li key={l.id}>
        <span className={styles.resumoNome}><span>{l.nome}</span><small>{l.detalhe}</small></span>
        <span className={styles.resumoValor}>{l.valor === null ? "—" : reais(l.valor)}</span>
      </li>)}</ul>
      <button type="button" className={styles.verTodos} onClick={aoVerTodos}>{rotuloDoLink}<ArrowRight size={14} aria-hidden="true" /></button>
    </> : <p className={styles.resumoVazio}>{vazio}</p>}
  </section>;
}

/**
 * Material do estoque e Compras do projeto na Visão geral da ficha: dois blocos compactos lado a lado, cada um
 * com o total, as três linhas de maior valor e o atalho "Ver todos" para a aba correspondente.
 */
export function ResumosDaVisaoGeral({ projeto: p, id, aoVerTodos }: { projeto: Projeto; id: string; aoVerTodos: (aba: "material" | "compras") => void }) {
  if (!p.material.length && !p.compras.length) return null;
  const r = resumoDoProjeto(p);
  const material: Linha[] = p.material
    .map((m) => ({ id: m.id, nome: m.nome, detalhe: `${m.item} · ${m.quantidade.toLocaleString("pt-BR")} ${m.unidade}`, valor: totalDaSaidaDoEstoque(m) }))
    .sort((a, b) => b.valor - a.valor).slice(0, LINHAS_NO_RESUMO);
  const compras: Linha[] = [...p.compras]
    .sort((a, b) => (b.valor ?? -1) - (a.valor ?? -1)).slice(0, LINHAS_NO_RESUMO)
    .map((c) => ({ id: c.id, nome: c.titulo, detalhe: `${c.codigo} · ${c.etapa}`, valor: c.valor }));
  const totalDasCompras = p.compras.reduce((soma, c) => soma + (c.valor ?? 0), 0);
  return <div className={styles.resumosDoLado}><div className={styles.resumosGrade}>
    <ResumoDeUmLado id={`${id}-material`} titulo="Material do estoque" icone={Boxes} total={r.material}
      contagem={p.material.length === 1 ? "1 item" : `${p.material.length} itens`} linhas={material}
      vazio="Nenhum material saiu do estoque para este projeto." rotuloDoLink={`Ver todos (${p.material.length})`} aoVerTodos={() => aoVerTodos("material")} />
    <ResumoDeUmLado id={`${id}-compras`} titulo="Compras do projeto" icone={ShoppingCart} total={totalDasCompras}
      contagem={p.compras.length === 1 ? "1 pedido" : `${p.compras.length} pedidos`} linhas={compras}
      vazio="Nenhum pedido de compra para este projeto." rotuloDoLink={`Ver todos (${p.compras.length})`} aoVerTodos={() => aoVerTodos("compras")} />
  </div></div>;
}
