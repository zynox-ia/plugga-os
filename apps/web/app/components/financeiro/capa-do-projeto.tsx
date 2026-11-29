import { Check } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";

import { dataCurta, ROTULO_DA_CLASSE, ROTULO_DA_SITUACAO, type Projeto } from "../../lib/prototipo-centro-de-custo";
import { ROTULO_DA_EMPRESA } from "../../lib/compras";
import styles from "./capa-do-projeto.module.css";
import { AvatarDoCliente, CenaDaCapa, IlustracaoDoTipo } from "./ilustracoes-do-projeto";
import { ROTA_DA_ORIGEM, type TelasDeOrigem } from "./registros-do-projeto";

/**
 * A capa da ficha do projeto (PLU-362, direção B): marinho, com o avatar do cliente, o tipo do projeto em
 * selo ilustrado, o nome e a situação. A cena da usina fica à direita, NA FAIXA DE BAIXO: a de cima é das
 * ações (situação, Nova entrada, Nova saída, página inteira, fechar), que nunca ficam sobre a ilustração.
 * No celular, as ações descem para uma faixa própria e a cena fica atrás do nome, esmaecida.
 */
export function CapaDoProjeto({ projeto: p, abre, acoes, nivel = "h2", idDoTitulo }: {
  projeto: Projeto;
  abre: TelasDeOrigem;
  acoes: ReactNode;
  nivel?: "h1" | "h2";
  idDoTitulo?: string;
}) {
  const Titulo = nivel;
  return <header className={styles.capa}>
    <span className={styles.tipo}><span className={styles.tipoIcone}><IlustracaoDoTipo projeto={p} /></span>{p.tipo}<span className={styles.classe}>{ROTULO_DA_CLASSE[p.classe]}</span></span>
    <SeloNaCapa projeto={p} />
    <div className={styles.acoes}>{acoes}</div>
    <div className={styles.identidade}>
      <AvatarDoCliente cliente={p.cliente} tamanho={60} className={styles.avatar} />
      <div className={styles.nome}>
        <Titulo id={idDoTitulo} className={styles.titulo}>{p.nome}</Titulo>
        <p className={styles.meta}>
          {abre.clientes ? <Link href={ROTA_DA_ORIGEM.clientes.href} className={styles.cliente} title={`Abrir ${p.cliente.nome} em Clientes`}>{p.cliente.nome}</Link> : <span className={styles.cliente}>{p.cliente.nome}</span>}
          <span className={`${styles.empresa} ${p.empresa === "waze" ? styles.waze : ""}`}>{ROTULO_DA_EMPRESA[p.empresa]}</span>
          {p.inicio ? <span className={styles.inicio}>Início {dataCurta(p.inicio)}</span> : null}
        </p>
      </div>
    </div>
    <CenaDaCapa className={styles.cena} />
  </header>;
}

function SeloNaCapa({ projeto: p }: { projeto: Projeto }) {
  return <span className={`${styles.situacao} ${styles[`situacao_${p.situacao}`]}`}>
    {p.situacao === "concluido" ? <Check size={13} strokeWidth={2.4} aria-hidden="true" /> : <span className={styles.ponto} aria-hidden="true" />}
    {ROTULO_DA_SITUACAO[p.situacao]}
  </span>;
}

type PropsDoBotao = { icone: ReactNode; rotulo: string; curto?: string; tom?: "entrada" | "saida"; redondo?: boolean };

/** Um botão da capa: contorno claro sobre o marinho; o de ícone é um círculo de verdade. Com `href`, um link. */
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
