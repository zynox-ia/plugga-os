"use client";

import { forwardRef, type ReactNode } from "react";

import { COR_DA_EMPRESA, ROTULO_DA_EMPRESA } from "../../../lib/compras";
import { diaLegivel, versaoVigente, type Proposta } from "../../../lib/propostas";
import type { ResultadoDaProposta } from "../../../lib/propostas-solar";
import { paginar } from "../../../lib/propostas-paginas";
import { avisoDoFioB } from "../../../lib/propostas-premissas";
import { QUEM_SOMOS, TERMOS_E_CONDICOES } from "../../../lib/propostas-textos";
import { ANOS_POR_FOLHA, CONTAS_NA_PRIMEIRA, CONTAS_POR_FOLHA, PaginaDaTabelaAnual, SecaoDasContas, PaginaDoDimensionamento, PaginaDoRetorno, PaginaDosProdutos, validadeEm, type DadosDaPrevia } from "./previa-paginas";
import styles from "./previa.module.css";

/** Uma folha A4 com o cabeçalho (empresa e número da proposta) e o rodapé (página). */
function Folha({ proposta: p, numero, total, aria, children }: { proposta: Proposta; numero: number; total: number; aria: string; children: ReactNode }) {
  return <article className={styles.folha} aria-label={`Prévia da proposta ${p.codigo}, página ${numero} de ${total}: ${aria}`}>
    {numero > 1 ? <header className={styles.cabecalho}>
      <span className={styles.marcaPequena}><span className={styles.ponto} style={{ background: COR_DA_EMPRESA[p.empresa] }} aria-hidden="true" />{ROTULO_DA_EMPRESA[p.empresa]}</span>
      <span>{p.codigo} · v{p.vigente} · {p.lead.nome}</span>
    </header> : null}
    <div className={styles.conteudo}>{children}</div>
    <footer className={styles.rodape}><span>{p.projeto} · {p.cidade}</span><span>Página {numero} de {total}</span></footer>
  </article>;
}

/**
 * A proposta em folhas A4, no padrão Waze Energia, em HTML (protótipo): capa e quem somos; contas consideradas,
 * dimensionamento e consumo × geração; a tabela ano a ano sem e com solar; produtos e formas de pagamento; retorno em
 * 25 anos com TIR, VPL e payback, e o impacto ambiental; e os termos e condições. Os tamanhos vão em `cqw` (largura da
 * folha), então ela encolhe inteira no celular e imprime do mesmo jeito (uma folha por página).
 * Mostrar ou imprimir a folha não envia nada ao cliente: o estado só muda em "Marcar como enviada".
 */
export const PreviaDaProposta = forwardRef<HTMLDivElement, { proposta: Proposta; resultado: ResultadoDaProposta }>(function PreviaDaProposta({ proposta: p, resultado }, ref) {
  const versao = versaoVigente(p);
  const dados: DadosDaPrevia = { entradas: versao.entradas, resultado, cidade: p.cidade, tipoDeTelhado: p.tipoDeTelhado, validade: validadeEm(versao.criadaEm, versao.validadeDias), criadaEm: versao.criadaEm };
  const empresa = ROTULO_DA_EMPRESA[p.empresa];
  // Tabelas que podem crescer (contas, anos) passam para folhas de continuação: nada é cortado em silêncio.
  const folhasDeContas = paginar(dados.entradas.contas, CONTAS_NA_PRIMEIRA, CONTAS_POR_FOLHA);
  const folhasDeAnos = paginar(resultado.anos, ANOS_POR_FOLHA, ANOS_POR_FOLHA);
  const paginas: { aria: string; corpo: ReactNode }[] = [
    { aria: "capa, quem somos e contas consideradas", corpo: <>
      <header className={styles.capa}>
        <div className={styles.marca}><span className={styles.ponto} style={{ background: COR_DA_EMPRESA[p.empresa] }} aria-hidden="true" />{empresa}</div>
        <div className={styles.numero}><span>Proposta comercial</span><strong>{p.codigo} · v{versao.numero}</strong><span>{diaLegivel(versao.criadaEm)}</span></div>
        <p className={styles.para}>Elaborada para</p>
        <h2>{p.lead.nome}</h2>
        <p>{p.projeto} · {p.cidade}</p>
        <p className={styles.validade}>Válida até {dados.validade}</p>
      </header>
      <section className={styles.bloco}>
        <h3>Quem somos</h3>
        <p className={styles.texto}>A {empresa} {QUEM_SOMOS.texto}</p>
        <div className={styles.duas}>
          <div><h4>Missão</h4><p>{QUEM_SOMOS.missao}</p></div>
          <div><h4>Visão</h4><p>{QUEM_SOMOS.visao}</p></div>
        </div>
        <h4>Valores</h4>
        <ul className={styles.kit}>{QUEM_SOMOS.valores.map((v) => <li key={v}>{v}</li>)}</ul>
      </section>
      <SecaoDasContas contas={folhasDeContas[0] ?? []} />
    </> },
    ...folhasDeContas.slice(1).map((contas, i) => ({ aria: `contas consideradas, continuação ${i + 1}`, corpo: <SecaoDasContas contas={contas} continuacao /> })),
    { aria: "dimensionamento, consumo × geração e impacto ambiental", corpo: <PaginaDoDimensionamento {...dados} /> },
    ...folhasDeAnos.map((anos, i) => ({ aria: i ? "fatura sem e com solar, continuação" : "fatura sem e com solar", corpo: <PaginaDaTabelaAnual anos={anos} continuacao={i > 0} /> })),
    { aria: "produtos e formas de pagamento", corpo: <PaginaDosProdutos {...dados} /> },
    { aria: "retorno do investimento", corpo: <PaginaDoRetorno {...dados} /> },
    { aria: "termos e condições", corpo: <section className={styles.bloco}>
      <h3>Termos e condições</h3>
      <dl className={styles.termos}>{[...TERMOS_E_CONDICOES, { titulo: "Simulação e Fio B", texto: avisoDoFioB(dados.entradas.premissas.fioBDe2029) }].map((t) => <div key={t.titulo}><dt>{t.titulo}</dt><dd>{t.texto}</dd></div>)}</dl>
      <p className={styles.legenda}>Proposta válida até {dados.validade}.</p>
    </section> },
  ];
  return <div className={styles.moldura} ref={ref}>
    {paginas.map((pagina, i) => <Folha key={pagina.aria} proposta={p} numero={i + 1} total={paginas.length} aria={pagina.aria}>{pagina.corpo}</Folha>)}
  </div>;
});
