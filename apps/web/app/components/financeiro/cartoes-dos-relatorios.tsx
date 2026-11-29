"use client";

import type { RelatorioSalvo } from "@plugga/shared";
import { ArrowUpRight, CalendarDays, Pencil } from "lucide-react";
import type { CSSProperties } from "react";

import {
  baseDoItem, diaDoInstanteEmManaus, diaLegivel, nomeDoAutor, numerosDoCard, periodoDoItem, periodoLegivel, porcento, quantosLancamentos, reais, rotulosDasBases,
  type ItemDoRelatorio, type LadoDoCard,
} from "../../lib/relatorios";
import clientes from "../clientes/tela-clientes.module.css";
import estilosLista from "../pipelines/lista-de-negocios.module.css";
import { ShellCard, ShellTable } from "../plugga-shell";
import { Button } from "../ui";
import centro from "./centro-de-custo.module.css";
import cards from "./lancamentos.module.css";
import { ICONE_DO_MODELO, LinhaDoRelatorio } from "./partes-dos-relatorios";
import styles from "./relatorios.module.css";

/**
 * O card e a lista dos relatórios (PLU-360), na família do Centro de custo: o tipo da análise e a empresa sob o
 * nome; o período como dado próprio; o Resultado em destaque; Entradas e Saídas lado a lado com a barra da
 * proporção entre elas. O relatório de um lado só destaca o total do lado e a maior categoria. O nome do autor
 * aparece discreto no rodapé; Editar só para quem pode (o autor e a gerência do Financeiro). Se o resumo de um
 * relatório não pôde ser calculado, o card mostra o motivo e os outros seguem.
 */

export type AcoesDoRelatorio = {
  hoje: string;
  /** Quantos relatórios existem; passando dos que a lista traz (o teto), o rodapé diz "Mostrando N de TOTAL". */
  total: number;
  /** Editar só aparece para o autor e para a gerência; o banco recusa o resto. */
  podeEditar: (relatorio: RelatorioSalvo) => boolean;
  aoAbrir: (relatorio: RelatorioSalvo) => void;
  aoEditar: (relatorio: RelatorioSalvo) => void;
};

function Botoes({ relatorio, aoAbrir, aoEditar, podeEditar }: { relatorio: RelatorioSalvo } & AcoesDoRelatorio) {
  return <>
    {podeEditar(relatorio) ? <Button variant="secondary" size="sm" className={centro.botaoDoRodape} iconOnly icon={<Pencil size={14} />}
      aria-label={`Editar ${relatorio.nome}`} title="Editar relatório" onClick={() => aoEditar(relatorio)} /> : null}
    <Button variant="secondary" size="sm" className={centro.botaoDoRodape} iconOnly icon={<ArrowUpRight size={14} />}
      aria-label={`Abrir ${relatorio.nome}`} title="Abrir relatório" onClick={() => aoAbrir(relatorio)} />
  </>;
}

function Proporcao({ parte, rotulo, sentido }: { parte: number; rotulo: string; sentido?: "entrada" | "saida" }) {
  return <span className={`${styles.proporcao} ${sentido ? styles[`proporcao_${sentido}`] : ""}`} role="img" aria-label={rotulo}
    style={{ "--parte": `${Math.round(parte * 1000) / 10}%` } as CSSProperties}><i /><i /></span>;
}

const total = (lado: LadoDoCard | null) => lado?.total ?? 0;
const centavosDoLado = (lado: LadoDoCard | null | undefined) => (lado ? lado.total : null);

function CardDoRelatorio({ item, indice, ...acoes }: { item: ItemDoRelatorio; indice: number } & AcoesDoRelatorio) {
  const { relatorio, resumo, erro } = item;
  const { modelo, filtros } = relatorio;
  const n = resumo ? numerosDoCard(resumo) : null;
  const Icone = ICONE_DO_MODELO[modelo];
  const periodo = periodoDoItem(item, acoes.hoje);
  const geradoEm = diaDoInstanteEmManaus(relatorio.updatedAt);
  const sentido = n?.tipo === "entrada" ? styles.entrada : styles.saida;
  return <article className={`${clientes.card} ${cards.card} ${centro.cardCompacto} ${cards.entra}`} style={{ "--i": indice } as CSSProperties}
    aria-label={relatorio.nome}>
    <div className={centro.topoDoCard}>
      <span className={`${cards.caixa} ${centro.caixaCompacta}`} aria-hidden="true"><Icone size={18} /></span>
      <div className={centro.quemDoCard}>
        <h3><button type="button" className={styles.tituloDoCard} onClick={() => acoes.aoAbrir(relatorio)}>{relatorio.nome}</button></h3>
        <LinhaDoRelatorio modelo={modelo} filtros={filtros} classe={`${cards.canto} ${centro.metaDoCard} ${styles.linhaDoCard}`} />
      </div>
    </div>
    <p className={styles.periodoDoCard}>
      <CalendarDays size={14} aria-hidden="true" />
      <span>{periodoLegivel(periodo.de, periodo.ate)}</span>
      <small>{rotulosDasBases[baseDoItem(item)]}</small>
    </p>
    {resumo && n ? (n.semLados ? <p className={styles.semLadosDoCard} role="status">Os filtros deixam este relatório sem entradas nem saídas.</p> : <>
      <div className={styles.destaque}>
        <span>{n.tipo ? (n.tipo === "entrada" ? "Entradas no período" : "Saídas no período") : "Resultado"}</span>
        <strong className={n.tipo ? sentido : (resumo.saldo ?? 0) < 0 ? centro.negativo : undefined}>{reais(n.tipo ? n.lado : resumo.saldo ?? 0)}</strong>
      </div>
      {n.tipo ? <>
        <dl className={centro.numerosDoCard}>
          <div><dt>Lançamentos</dt><dd>{n.lancamentos}</dd></div>
          <div><dt>Maior categoria</dt><dd title={n.maior?.nome}>{n.maior ? `${n.maior.nome} · ${porcento(n.maior.parte)}` : "—"}</dd></div>
        </dl>
        <Proporcao parte={n.maior?.parte ?? 0} sentido={n.tipo}
          rotulo={n.maior ? `${n.maior.nome}: ${porcento(n.maior.parte)} do total` : "Sem lançamentos"} />
      </> : <>
        <dl className={centro.numerosDoCard}>
          <div><dt>Entradas</dt><dd className={styles.entrada}>{reais(total(resumo.entradas))}</dd></div>
          <div><dt>Saídas</dt><dd className={styles.saida}>{reais(total(resumo.saidas))}</dd></div>
        </dl>
        <Proporcao parte={n.parteDasEntradas} rotulo={`Entradas ${porcento(n.parteDasEntradas)}; saídas ${porcento(1 - n.parteDasEntradas)}`} />
      </>}
    </>) : <p className={styles.erroDoCard} role="alert">{erro ?? "Não foi possível calcular este relatório."}</p>}
    <footer className={`${cards.rodape} ${centro.rodapeCompacto}`}>
      <span className={cards.prazo}><span>Gerado em <time dateTime={geradoEm}>{diaLegivel(geradoEm)}</time></span>
        <small className={styles.autorDoCard} title={`Criado por ${nomeDoAutor(relatorio.autor)}`}>{n ? `${quantosLancamentos(n.lancamentos)} · ` : ""}{nomeDoAutor(relatorio.autor)}</small></span>
      <Botoes relatorio={relatorio} {...acoes} />
    </footer>
  </article>;
}

const quantosRelatorios = (n: number) => (n === 1 ? "relatório" : "relatórios");
/** "Mostrando 200 de 230 relatórios", só quando a lista passa do teto. */
const Mostrando = ({ mostrados, total }: { mostrados: number; total: number }) =>
  <>Mostrando <strong>{mostrados}</strong>{total > mostrados ? ` de ${total}` : ""} {quantosRelatorios(total > mostrados ? total : mostrados)}</>;

export function CardsDosRelatorios({ itens, ...acoes }: { itens: ItemDoRelatorio[] } & AcoesDoRelatorio) {
  return <div className={cards.areaCards}><div className={cards.grade}>
    {itens.map((item, indice) => <CardDoRelatorio key={item.relatorio.id} item={item} indice={indice} {...acoes} />)}
  </div>
  {acoes.total > itens.length ? <nav className={`lista-paginacao ${styles.rodapeDosCards}`} aria-label="Paginação dos relatórios">
    <span className="lista-paginacao-info" role="status"><Mostrando mostrados={itens.length} total={acoes.total} /></span>
  </nav> : null}</div>;
}

function Valor({ centavos, classe, nota }: { centavos: number | null; classe?: string | undefined; nota?: string | undefined }) {
  return <div className={`${estilosLista.valor} ${styles.valorDaLista}`}>
    <strong className={centavos === null ? styles.semValor : classe}>{centavos === null ? "—" : reais(centavos)}</strong>
    {nota ? <small>{nota}</small> : null}
  </div>;
}

export function ListaDosRelatorios({ itens, ...acoes }: { itens: ItemDoRelatorio[] } & AcoesDoRelatorio) {
  return <div className={`lista-negocios ${estilosLista.lista} ${centro.lista} ${styles.lista}`}>
    <ShellCard className="table-card lista-negocios-card">
      <div className="card-heading"><div className={estilosLista.cabecalhoTabela}>
        <div><h2>{itens.length === 1 ? "1 relatório" : `${itens.length} relatórios`}</h2></div>
      </div></div>
      <div className={estilosLista.rolagemTabela} role="region" aria-label="Relatórios" tabIndex={0}>
        <ShellTable caption="Relatórios financeiros">
          <thead><tr><th scope="col">Relatório</th><th scope="col">Período</th><th scope="col">Entradas</th><th scope="col">Saídas</th>
            <th scope="col">Resultado</th><th scope="col">Gerado em</th><th scope="col"><span className="sr-only">Ações</span></th></tr></thead>
          <tbody>{itens.map((item, indice) => {
            const { relatorio, resumo, erro } = item;
            const { modelo, filtros } = relatorio;
            const semLados = resumo ? numerosDoCard(resumo).semLados : false;
            const Icone = ICONE_DO_MODELO[modelo];
            const periodo = periodoDoItem(item, acoes.hoje);
            const geradoEm = diaDoInstanteEmManaus(relatorio.updatedAt);
            const contagem = (lado: LadoDoCard | null) => (lado ? quantosLancamentos(lado.quantidade) : undefined);
            return <tr key={relatorio.id} className={`${centro.linhaDoProjeto} ${centro.entra}`} style={{ "--i": indice } as CSSProperties}
              onClick={(e) => { if (!(e.target as HTMLElement).closest("button, a")) acoes.aoAbrir(relatorio); }}>
              <td data-l="Relatório"><div className={estilosLista.oportunidade}>
                <span className={estilosLista.iconeOportunidade} aria-hidden="true"><Icone size={16} /></span>
                <div className="celula-lead-bloco">
                  <button type="button" className={`lead-nome ${estilosLista.titulo}`} title={relatorio.nome} onClick={() => acoes.aoAbrir(relatorio)}>{relatorio.nome}</button>
                  <LinhaDoRelatorio modelo={modelo} filtros={filtros} classe={`${centro.subLinha} ${styles.linhaDaLista}`} />
                  {semLados ? <small className={styles.semLadosDaLista}>Os filtros deixam este relatório sem entradas nem saídas.</small> : null}
                  {!resumo ? <small className={styles.erroDaLista} role="alert">{erro ?? "Não foi possível calcular este relatório."}</small> : null}
                </div>
              </div></td>
              <td data-l="Período"><div className={estilosLista.valor}>
                <strong>{periodoLegivel(periodo.de, periodo.ate)}</strong><small>{rotulosDasBases[baseDoItem(item)]}</small>
              </div></td>
              <td data-l="Entradas"><Valor centavos={centavosDoLado(resumo?.entradas)} classe={styles.entrada} nota={contagem(resumo?.entradas ?? null)} /></td>
              <td data-l="Saídas"><Valor centavos={centavosDoLado(resumo?.saidas)} classe={styles.saida} nota={contagem(resumo?.saidas ?? null)} /></td>
              <td data-l="Resultado"><Valor centavos={resumo?.saldo ?? null} classe={(resumo?.saldo ?? 0) < 0 ? centro.negativo : undefined}
                nota={resumo?.saldo != null && total(resumo.entradas) ? `margem ${porcento(resumo.saldo / total(resumo.entradas))}` : undefined} /></td>
              <td data-l="Gerado em"><div className={estilosLista.valor}><strong><time dateTime={geradoEm}>{diaLegivel(geradoEm)}</time></strong>
                <small className={styles.autorDaLista} title={`Criado por ${nomeDoAutor(relatorio.autor)}`}>{nomeDoAutor(relatorio.autor)}</small></div></td>
              <td><div className={`${estilosLista.acoesLinha} ${styles.acoesDaLinha}`}><Botoes relatorio={relatorio} {...acoes} /></div></td>
            </tr>;
          })}</tbody>
        </ShellTable>
      </div>
      <nav className="lista-paginacao" aria-label="Paginação dos relatórios">
        <span className="lista-paginacao-info" role="status"><Mostrando mostrados={itens.length} total={acoes.total} /></span>
      </nav>
    </ShellCard>
  </div>;
}
