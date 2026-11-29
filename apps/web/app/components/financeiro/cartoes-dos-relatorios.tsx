"use client";

import { ArrowUpRight, CalendarDays, Pencil } from "lucide-react";
import type { CSSProperties } from "react";

import { baseDoRelatorio, periodoLegivel, reais, rotulosDasBases, type RelatorioSalvo } from "../../lib/prototipo-relatorios";
import { diaLegivel, quantosLancamentos } from "../../lib/relatorios-do-financeiro";
import clientes from "../clientes/tela-clientes.module.css";
import estilosLista from "../pipelines/lista-de-negocios.module.css";
import { ShellCard, ShellTable } from "../plugga-shell";
import { Button } from "../ui";
import centro from "./centro-de-custo.module.css";
import cards from "./lancamentos.module.css";
import { ICONE_DO_MODELO, LinhaDoRelatorio, numerosDoRelatorio, porcento, type ItemDoRelatorio } from "./partes-dos-relatorios";
import styles from "./prototipo-relatorios.module.css";

/**
 * O card e a lista dos relatórios (PLU-360), na família do Centro de custo: o tipo da análise e a empresa sob o
 * nome; o período como dado próprio; o Resultado em destaque; Entradas e Saídas lado a lado com a barra da
 * proporção entre elas. O relatório de um lado só destaca o total do lado e a maior categoria.
 */

export type AcoesDoRelatorio = { aoAbrir: (relatorio: RelatorioSalvo) => void; aoEditar: (relatorio: RelatorioSalvo) => void };

function Botoes({ relatorio, aoAbrir, aoEditar }: { relatorio: RelatorioSalvo } & AcoesDoRelatorio) {
  return <>
    <Button variant="secondary" size="sm" className={centro.botaoDoRodape} iconOnly icon={<Pencil size={14} />}
      aria-label={`Editar ${relatorio.nome}`} title="Editar relatório" onClick={() => aoEditar(relatorio)} />
    <Button variant="secondary" size="sm" className={centro.botaoDoRodape} iconOnly icon={<ArrowUpRight size={14} />}
      aria-label={`Abrir ${relatorio.nome}`} title="Abrir relatório" onClick={() => aoAbrir(relatorio)} />
  </>;
}

function Proporcao({ parte, rotulo, sentido }: { parte: number; rotulo: string; sentido?: "entrada" | "saida" }) {
  return <span className={`${styles.proporcao} ${sentido ? styles[`proporcao_${sentido}`] : ""}`} role="img" aria-label={rotulo}
    style={{ "--parte": `${Math.round(parte * 1000) / 10}%` } as CSSProperties}><i /><i /></span>;
}

function CardDoRelatorio({ item, indice, ...acoes }: { item: ItemDoRelatorio; indice: number } & AcoesDoRelatorio) {
  const { relatorio, resultado } = item;
  const { filtros, modelo } = relatorio;
  const n = numerosDoRelatorio(item);
  const Icone = ICONE_DO_MODELO[modelo];
  const sentido = n.tipo === "entrada" ? styles.entrada : styles.saida;
  return <article className={`${clientes.card} ${cards.card} ${centro.cardCompacto} ${cards.entra}`} style={{ "--i": indice } as CSSProperties}
    aria-label={relatorio.nome}>
    <div className={centro.topoDoCard}>
      <span className={`${cards.caixa} ${centro.caixaCompacta}`} aria-hidden="true"><Icone size={18} /></span>
      <div className={centro.quemDoCard}>
        <h3><button type="button" className={styles.tituloDoCard} onClick={() => acoes.aoAbrir(relatorio)}>{relatorio.nome}</button></h3>
        <LinhaDoRelatorio relatorio={relatorio} classe={`${cards.canto} ${centro.metaDoCard} ${styles.linhaDoCard}`} />
      </div>
    </div>
    <p className={styles.periodoDoCard}>
      <CalendarDays size={14} aria-hidden="true" />
      <span>{periodoLegivel(filtros.de, filtros.ate)}</span>
      <small>{rotulosDasBases[baseDoRelatorio(modelo, filtros)]}</small>
    </p>
    <div className={styles.destaque}>
      <span>{n.tipo ? (n.tipo === "entrada" ? "Entradas no período" : "Saídas no período") : "Resultado"}</span>
      <strong className={n.tipo ? sentido : resultado.saldo < 0 ? centro.negativo : undefined}>{reais(n.tipo ? n.lado : resultado.saldo)}</strong>
    </div>
    {n.tipo ? <>
      <dl className={centro.numerosDoCard}>
        <div><dt>Lançamentos</dt><dd>{n.lancamentos}</dd></div>
        <div><dt>Maior categoria</dt><dd title={n.maior?.nome}>{n.maior ? `${n.maior.nome} · ${porcento(n.maior.parte)}` : "—"}</dd></div>
      </dl>
      <Proporcao parte={n.maior?.parte ?? 0} sentido={n.tipo === "entrada" ? "entrada" : "saida"}
        rotulo={n.maior ? `${n.maior.nome}: ${porcento(n.maior.parte)} do total` : "Sem lançamentos"} />
    </> : <>
      <dl className={centro.numerosDoCard}>
        <div><dt>Entradas</dt><dd className={styles.entrada}>{reais(resultado.entradas.total)}</dd></div>
        <div><dt>Saídas</dt><dd className={styles.saida}>{reais(resultado.saidas.total)}</dd></div>
      </dl>
      <Proporcao parte={n.parteDasEntradas} rotulo={`Entradas ${porcento(n.parteDasEntradas)}; saídas ${porcento(1 - n.parteDasEntradas)}`} />
    </>}
    <footer className={`${cards.rodape} ${centro.rodapeCompacto}`}>
      <span className={cards.prazo}><span>Gerado em <time dateTime={relatorio.geradoEm}>{diaLegivel(relatorio.geradoEm)}</time></span>
        <small>{quantosLancamentos(n.lancamentos)}</small></span>
      <Botoes relatorio={relatorio} {...acoes} />
    </footer>
  </article>;
}

export function CardsDosRelatorios({ itens, ...acoes }: { itens: ItemDoRelatorio[] } & AcoesDoRelatorio) {
  return <div className={cards.areaCards}><div className={cards.grade}>
    {itens.map((item, indice) => <CardDoRelatorio key={item.relatorio.id} item={item} indice={indice} {...acoes} />)}
  </div></div>;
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
            const { relatorio, resultado } = item;
            const { filtros, modelo } = relatorio;
            const n = numerosDoRelatorio(item);
            const Icone = ICONE_DO_MODELO[modelo];
            const contagem = (lado: typeof resultado.entradas) => quantosLancamentos(lado.grupos.reduce((s, g) => s + g.linhas.reduce((t, l) => t + l.lancamentos.length, 0), 0));
            return <tr key={relatorio.id} className={`${centro.linhaDoProjeto} ${centro.entra}`} style={{ "--i": indice } as CSSProperties}
              onClick={(e) => { if (!(e.target as HTMLElement).closest("button, a")) acoes.aoAbrir(relatorio); }}>
              <td data-l="Relatório"><div className={estilosLista.oportunidade}>
                <span className={estilosLista.iconeOportunidade} aria-hidden="true"><Icone size={16} /></span>
                <div className="celula-lead-bloco">
                  <button type="button" className={`lead-nome ${estilosLista.titulo}`} title={relatorio.nome} onClick={() => acoes.aoAbrir(relatorio)}>{relatorio.nome}</button>
                  <LinhaDoRelatorio relatorio={relatorio} classe={`${centro.subLinha} ${styles.linhaDaLista}`} />
                </div>
              </div></td>
              <td data-l="Período"><div className={estilosLista.valor}>
                <strong>{periodoLegivel(filtros.de, filtros.ate)}</strong><small>{rotulosDasBases[baseDoRelatorio(modelo, filtros)]}</small>
              </div></td>
              <td data-l="Entradas"><Valor centavos={n.tipo === "saida" ? null : resultado.entradas.total} classe={styles.entrada}
                nota={n.tipo === "saida" ? undefined : contagem(resultado.entradas)} /></td>
              <td data-l="Saídas"><Valor centavos={n.tipo === "entrada" ? null : resultado.saidas.total} classe={styles.saida}
                nota={n.tipo === "entrada" ? undefined : contagem(resultado.saidas)} /></td>
              <td data-l="Resultado"><Valor centavos={n.tipo ? null : resultado.saldo} classe={resultado.saldo < 0 ? centro.negativo : undefined}
                nota={!n.tipo && resultado.entradas.total ? `margem ${porcento(resultado.saldo / resultado.entradas.total)}` : undefined} /></td>
              <td data-l="Gerado em"><div className={estilosLista.valor}><strong><time dateTime={relatorio.geradoEm}>{diaLegivel(relatorio.geradoEm)}</time></strong></div></td>
              <td><div className={`${estilosLista.acoesLinha} ${styles.acoesDaLinha}`}><Botoes relatorio={relatorio} {...acoes} /></div></td>
            </tr>;
          })}</tbody>
        </ShellTable>
      </div>
      <nav className="lista-paginacao" aria-label="Paginação dos relatórios">
        <span className="lista-paginacao-info" role="status">Mostrando <strong>{itens.length}</strong> {itens.length === 1 ? "relatório" : "relatórios"}</span>
      </nav>
    </ShellCard>
  </div>;
}
