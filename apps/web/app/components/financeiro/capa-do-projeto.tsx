import Link from "next/link";
import type { ReactNode } from "react";

import { ROTULO_DA_EMPRESA } from "../../lib/compras";
import { dataCurta, ROTULO_DA_CLASSE, type Projeto } from "../../lib/prototipo-centro-de-custo";
import { iconeDoProjeto, SeloDaSituacao } from "./centro-de-custo-partes";
import styles from "./capa-do-projeto.module.css";
import { AvatarDoCliente } from "./ilustracoes-do-projeto";
import { ROTA_DA_ORIGEM, type TelasDeOrigem } from "./registros-do-projeto";

/** Identidade do projeto, com o avatar do cliente, a situação e os controles da ficha. */
export function CapaDoProjeto({ projeto: p, abre, acoes, nivel = "h2", idDoTitulo }: {
  projeto: Projeto;
  abre: TelasDeOrigem;
  acoes: ReactNode;
  nivel?: "h1" | "h2";
  idDoTitulo?: string;
}) {
  const Titulo = nivel;
  const Icone = iconeDoProjeto(p);
  return <header className={styles.capa}>
    <AvatarDoCliente cliente={p.cliente} tamanho={52} className={styles.avatar} />
    <div className={styles.nome}>
      <span className={styles.tipo}><Icone size={13} aria-hidden="true" />{p.tipo}<span aria-hidden="true">·</span>{ROTULO_DA_CLASSE[p.classe]}</span>
      <div className={styles.linhaDoTitulo}>
        <Titulo id={idDoTitulo} className={styles.titulo}>{p.nome}</Titulo>
        <SeloDaSituacao situacao={p.situacao} pequeno />
      </div>
      <p className={styles.meta}>
        {abre.clientes ? <Link href={ROTA_DA_ORIGEM.clientes.href} className={styles.cliente} title={`Abrir ${p.cliente.nome} em Clientes`}>{p.cliente.nome}</Link> : <span className={styles.cliente}>{p.cliente.nome}</span>}
        <span className={`${styles.empresa} ${p.empresa === "waze" ? styles.waze : ""}`}>{ROTULO_DA_EMPRESA[p.empresa]}</span>
        {p.inicio ? <span className={styles.inicio}>Início {dataCurta(p.inicio)}</span> : null}
      </p>
    </div>
    {acoes ? <div className={styles.acoes}>{acoes}</div> : null}
  </header>;
}

type PropsDoBotao = { icone: ReactNode; rotulo: string; curto?: string; tom?: "entrada" | "saida"; redondo?: boolean };

/** Controle da capa. Com `href`, renderiza um link. */
export function BotaoDaCapa({ icone, rotulo, curto, tom, redondo, href, onClick }: PropsDoBotao & ({ href: string; onClick?: never } | { onClick: () => void; href?: never })) {
  const classe = `${styles.botao} ${redondo ? styles.redondo : ""} ${tom ? styles[tom] : ""}`;
  const conteudo = <>
    <span className={styles.botaoIcone} aria-hidden="true">{icone}</span>
    {redondo ? null : <><span className={curto ? styles.longo : undefined}>{rotulo}</span>{curto ? <span className={styles.curto} aria-hidden="true">{curto}</span> : null}</>}
  </>;
  const nome = redondo || curto ? { "aria-label": rotulo, title: rotulo } : {};
  if (href) return <Link href={href} className={classe} {...nome}>{conteudo}</Link>;
  return <button type="button" className={`${classe} plg-pressiona`} onClick={onClick} {...nome}>{conteudo}</button>;
}
