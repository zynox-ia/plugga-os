import { ArrowLeft, PanelsTopLeft } from "lucide-react";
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

export function ProjetoDoCentroDeCusto({ projeto: p, outros, abre, acaoEntrada, acaoSaida, aviso, hrefDe }: { projeto: Projeto; outros: readonly Projeto[]; abre: TelasDeOrigem; acaoEntrada?: ReactNode; acaoSaida?: ReactNode; aviso?: ReactNode; hrefDe: (id: string) => string }) {
  return <div className={estilosClientes.pagina}>
    <nav className={styles.voltar} aria-label="Voltar">
      <Link href={ROTA_DO_CENTRO_DE_CUSTO}><ArrowLeft size={14} aria-hidden="true" />Centro de custo</Link>
      <Link href={hrefDosProjetos({ visao: "cards" }, p.id)}><PanelsTopLeft size={14} aria-hidden="true" />Ver como ficha</Link>
    </nav>
    <article className={styles.pagina}>
      <CapaDoProjeto projeto={p} abre={abre} acoes={null} nivel="h1" />
      {aviso ? <div className={styles.aviso}>{aviso}</div> : null}
      <div className={styles.painel}>
        <section className={styles.visaoNaPagina} aria-labelledby="geral-titulo">
          <h2 id="geral-titulo">Visão geral</h2>
          <VisaoGeralDoProjeto projeto={p} outros={outros} abre={abre} hrefDe={hrefDe} hoje={hojeEmManaus()} vazio={projetoVazio(p)} />
        </section>
        <EntradasDoProjeto projeto={p} abre={abre} acao={acaoEntrada} />
        <SaidasDoProjeto projeto={p} abre={abre} acao={acaoSaida} />
        <MaterialDoProjeto projeto={p} abre={abre} />
        <ComprasDoProjeto projeto={p} abre={abre} />
      </div>
    </article>
  </div>;
}
