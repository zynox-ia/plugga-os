import { ArrowDownToLine, ArrowLeft, ArrowUpFromLine, Boxes, LayoutGrid, PanelsTopLeft, ShoppingCart } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";

import { hojeEmManaus } from "../../lib/compras";
import { hrefDosProjetos, projetoVazio, ROTA_DO_CENTRO_DE_CUSTO, type Projeto } from "../../lib/prototipo-centro-de-custo";
import estilosClientes from "../clientes/tela-clientes.module.css";
import { CapaDoProjeto } from "./capa-do-projeto";
import styles from "./capa-do-projeto.module.css";
import { ComprasDoProjeto, EntradasDoProjeto, MaterialDoProjeto, SaidasDoProjeto, type TelasDeOrigem } from "./registros-do-projeto";
import { VisaoGeralDoProjeto } from "./visao-geral-do-projeto";

export type { TelasDeOrigem };

/**
 * O centro de custo de um projeto em página inteira (PLU-362), na mesma direção B da ficha em modal: a
 * capa, a Visão geral e as quatro salas uma embaixo da outra, com as pílulas levando a cada uma. Fica para
 * o André comparar com a ficha, que abre da lista. `acao`: os botões da capa (Nova saída, Nova entrada).
 */
export function ProjetoDoCentroDeCusto({ projeto: p, outros, abre, acao, aviso, hrefDe }: { projeto: Projeto; outros: readonly Projeto[]; abre: TelasDeOrigem; acao?: ReactNode; aviso?: ReactNode; hrefDe: (id: string) => string }) {
  const vazio = projetoVazio(p);
  const secoes = [
    { id: "geral", rotulo: "Visão geral", icone: <LayoutGrid aria-hidden="true" />, classe: "" },
    { id: "entradas", rotulo: "Entradas", n: p.entradas.length, icone: <ArrowDownToLine aria-hidden="true" />, classe: styles.abaEntradas },
    { id: "saidas", rotulo: "Saídas", n: p.saidas.length, icone: <ArrowUpFromLine aria-hidden="true" />, classe: styles.abaSaidas },
    { id: "material", rotulo: "Material do estoque", n: p.material.length, icone: <Boxes aria-hidden="true" />, classe: styles.abaMaterial },
    { id: "compras", rotulo: "Compras", n: p.compras.length, icone: <ShoppingCart aria-hidden="true" />, classe: styles.abaCompras },
  ];

  return <div className={estilosClientes.pagina}>
    <nav className={styles.voltar} aria-label="Voltar">
      <Link href={ROTA_DO_CENTRO_DE_CUSTO}><ArrowLeft size={14} aria-hidden="true" />Centro de custo</Link>
      <Link href={hrefDosProjetos({ visao: "cards" }, p.id)}><PanelsTopLeft size={14} aria-hidden="true" />Ver como ficha</Link>
    </nav>
    <article className={styles.pagina}>
      <CapaDoProjeto projeto={p} abre={abre} acoes={acao} nivel="h1" />
      {vazio ? null : <nav aria-label="Seções do centro de custo" className={`${styles.abas} ${styles.paginaAbas}`}>
        {secoes.map((s) => <a key={s.id} href={`#${s.id}`} className={`${styles.aba} ${s.classe}`}>{s.icone}{s.rotulo}{s.n !== undefined ? <span className={styles.conta}>{s.n}</span> : null}</a>)}
      </nav>}
      {aviso ? <div className={styles.aviso}>{aviso}</div> : null}
      <div className={styles.painel} id="geral">
        <VisaoGeralDoProjeto projeto={p} outros={outros} abre={abre} hrefDe={hrefDe} hoje={hojeEmManaus()} vazio={vazio} />
        {vazio ? null : <>
          <EntradasDoProjeto projeto={p} abre={abre} />
          <SaidasDoProjeto projeto={p} abre={abre} />
          <MaterialDoProjeto projeto={p} abre={abre} />
          <ComprasDoProjeto projeto={p} abre={abre} />
        </>}
      </div>
    </article>
  </div>;
}
