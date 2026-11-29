"use client";

import {
  ArrowDownToLine, ArrowRight, ArrowUpFromLine, CalendarDays, Check, ChevronDown, Clock, FolderKanban, Hash, Layers, Scale,
  Tag, TriangleAlert, Truck, UserRound, type LucideIcon,
} from "lucide-react";
import { useId, useState, type CSSProperties } from "react";

import {
  agrupamentoDoRelatorio, baseDoRelatorio, diaNaBase, reais, situacaoDoLancamento, tipoDoRelatorio,
  type Agrupamento, type Lancamento, type LadoDoPlano, type Linha, type RelatorioSalvo,
} from "../../lib/prototipo-relatorios";
import { diaLegivel, quantosLancamentos } from "../../lib/relatorios-do-financeiro";
import { comSinal, EstadoVazio, ICONE_DA_NATUREZA, nomeDaEmpresa, porcento, type Resultado } from "./partes-dos-relatorios";
import styles from "./prototipo-relatorios.module.css";
import rg from "./registros-do-projeto.module.css";
import vg from "./visao-geral-do-projeto.module.css";

/**
 * As abas da ficha do relatório (PLU-360), na família da ficha do projeto do Centro de custo: a Visão geral em
 * bento (Resultado com a balança, Entradas e Saídas) e os maiores grupos de cada lado; Entradas e Saídas com os
 * grupos, as categorias com a barra da proporção e os lançamentos abrindo no próprio lugar; e a árvore do plano
 * de contas inteira em Por categoria.
 */

export type Sentido = "entrada" | "saida";
type Secao = Resultado["entradas"];

const MESES = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];
const ICONE_DO_AGRUPAMENTO: Record<Exclude<Agrupamento, "categorias">, LucideIcon> = {
  fornecedor: Truck, cliente: UserRound, projeto: FolderKanban, periodo: CalendarDays, atraso: Clock,
};
const LADO = {
  entrada: { titulo: "Entradas", icone: ArrowDownToLine, card: vg.recebido, bloco: vg.ladoEntrada, acento: rg.acentoEntrada, feito: "Recebido", aberto: "A receber" },
  saida: { titulo: "Saídas", icone: ArrowUpFromLine, card: vg.gasto, bloco: vg.ladoSaida, acento: rg.acentoSaida, feito: "Pago", aberto: "A pagar" },
} as const;

const inteiro = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL", maximumFractionDigits: 0 });
/** Para as notas e a balança: sem centavos a partir de R$ 1.000, como no Centro de custo. */
const reaisCurtos = (centavos: number) => (Math.abs(centavos) < 100_000 ? reais(centavos) : inteiro.format(centavos / 100));
const lancamentosDe = (secao: Secao) => secao.grupos.flatMap(({ linhas }) => linhas.flatMap(({ lancamentos }) => lancamentos));
const plural = (n: number, um: string, varios: string) => `${n} ${n === 1 ? um : varios}`;

function iconeDoGrupo(agrupamento: Agrupamento, linhas: readonly Linha[]): LucideIcon {
  if (agrupamento !== "categorias") return ICONE_DO_AGRUPAMENTO[agrupamento];
  return linhas[0] ? ICONE_DA_NATUREZA[linhas[0].natureza] : Tag;
}

function Barra({ parte, classe = rg.categoriaBarra }: { parte: number; classe?: string | undefined }) {
  return <span className={classe} aria-hidden="true"><i style={{ "--parte": `${Math.max(parte * 100, parte ? 1.5 : 0)}%` } as CSSProperties} /></span>;
}

// ---------------------------------------------------------------- visão geral

function CardDoLado({ sentido, secao }: { sentido: Sentido; secao: Secao }) {
  const { titulo, icone: Icone, card } = LADO[sentido];
  return <div className={`${vg.card} ${card}`}>
    <span className={vg.rotulo}><span className={vg.marca} aria-hidden="true"><Icone size={16} /></span>{titulo}</span>
    <strong className={vg.valor}>{reais(secao.total)}</strong>
    <span className={vg.nota}>{quantosLancamentos(lancamentosDe(secao).length)} · {plural(secao.grupos.length, "grupo", "grupos")}</span>
  </div>;
}

function ResumoDosDoisLados({ resultado: { entradas, saidas, saldo } }: { resultado: Resultado }) {
  const maior = Math.max(entradas.total, saidas.total, 1);
  return <div className={`${vg.bento} ${styles.bentoDoRelatorio}`} role="group" aria-label="Resumo do período">
    <div className={`${vg.card} ${vg.resultado}`}>
      <span className={vg.rotulo}><span className={vg.marca} aria-hidden="true"><Scale size={16} /></span>Resultado do período</span>
      <strong className={`${vg.valor} ${saldo < 0 ? vg.negativo : ""}`}>{reais(saldo)}</strong>
      <span className={vg.nota}>{entradas.total ? `Margem de ${porcento(saldo / entradas.total)} sobre as entradas` : "Sem entradas no período"}</span>
      <span className={vg.balanca} role="img" aria-label={`Entradas ${reais(entradas.total)}; saídas ${reais(saidas.total)}`}>
        <span aria-hidden="true">Entradas</span><span className={vg.trilho} aria-hidden="true">{entradas.total ? <i className={vg.barraRecebido} style={{ inlineSize: `${(entradas.total / maior) * 100}%` }} /> : null}</span><b aria-hidden="true">{reaisCurtos(entradas.total)}</b>
        <span aria-hidden="true">Saídas</span><span className={vg.trilho} aria-hidden="true">{saidas.total ? <i className={vg.barraGasto} style={{ inlineSize: `${(saidas.total / maior) * 100}%` }} /> : null}</span><b aria-hidden="true">{reaisCurtos(saidas.total)}</b>
      </span>
    </div>
    <CardDoLado sentido="entrada" secao={entradas} />
    <CardDoLado sentido="saida" secao={saidas} />
  </div>;
}

function ResumoDeUmLado({ sentido, secao }: { sentido: Sentido; secao: Secao }) {
  const quantos = lancamentosDe(secao).length;
  const [maior] = secao.grupos.flatMap(({ linhas }) => linhas).sort((a, b) => b.total - a.total);
  return <div className={`${vg.bento} ${vg.semOrcamento}`} role="group" aria-label="Resumo do período">
    <CardDoLado sentido={sentido} secao={secao} />
    <div className={vg.card}>
      <span className={vg.rotulo}><span className={vg.marca} aria-hidden="true"><Hash size={16} /></span>Lançamentos</span>
      <strong className={vg.valor}>{quantos}</strong>
      <span className={vg.nota}>{quantos ? `Média de ${reaisCurtos(Math.round(secao.total / quantos))} por lançamento` : "Nada no período"}</span>
    </div>
    <div className={vg.card}>
      <span className={vg.rotulo}><span className={vg.marca} aria-hidden="true"><Layers size={16} /></span>Maior categoria</span>
      <strong className={`${vg.valor} ${styles.valorComTexto}`} title={maior?.nome}>{maior?.nome ?? "—"}</strong>
      <span className={vg.nota}>{maior ? `${reaisCurtos(maior.total)} · ${porcento(maior.total / secao.total)} do total` : "Nada no período"}</span>
    </div>
  </div>;
}

function MaioresGrupos({ sentido, secao, agrupamento, aoVer }: { sentido: Sentido; secao: Secao; agrupamento: Agrupamento; aoVer: (sentido: Sentido) => void }) {
  const { titulo, icone: Icone, bloco } = LADO[sentido];
  return <section className={`${vg.bloco} ${vg.ladoDoEspelho} ${bloco}`} aria-label={`${titulo}: maiores grupos`}>
    <h3 className={vg.cabecalho}><span className={vg.marca} aria-hidden="true"><Icone size={15} /></span>{titulo}
      <span className={vg.totalDoBloco}>{reais(secao.total)}<small>{plural(secao.grupos.length, "grupo", "grupos")}</small></span></h3>
    {secao.grupos.length ? <ul className={vg.linhas}>{secao.grupos.slice(0, 4).map((grupo) => {
      const IconeDoGrupo = iconeDoGrupo(agrupamento, grupo.linhas);
      const parte = secao.total ? grupo.total / secao.total : 0;
      return <li key={grupo.nome} className={vg.item}>
        <span className={vg.marcaPequena} aria-hidden="true"><IconeDoGrupo size={14} /></span>
        <span className={vg.texto}><strong title={grupo.nome}>{grupo.nome}</strong>
          <small>{plural(grupo.linhas.length, "categoria", "categorias")} · {quantosLancamentos(grupo.linhas.reduce((s, l) => s + l.lancamentos.length, 0))}</small></span>
        <span className={vg.lado}><strong>{reais(grupo.total)}</strong>
          <span className={`${vg.uso} ${styles.usoDoLado}`} role="img" aria-label={`${porcento(parte)} do total`}><i style={{ inlineSize: `${parte * 100}%` }} /></span></span>
      </li>;
    })}</ul> : <p className={vg.nada}>Nada no período.</p>}
    {secao.grupos.length ? <button type="button" className={vg.verTodos} onClick={() => aoVer(sentido)}>
      {secao.grupos.length > 4 ? `Ver os ${secao.grupos.length} grupos` : `Abrir as ${titulo.toLowerCase()}`}<ArrowRight size={14} aria-hidden="true" /></button> : null}
  </section>;
}

function ResultadoPorMes({ resultado }: { resultado: Resultado }) {
  const meses = [...new Map([...resultado.entradas.grupos, ...resultado.saidas.grupos]
    .sort((a, b) => a.primeiroDia.localeCompare(b.primeiroDia)).map((g) => [g.nome, g])).keys()];
  return <section className={vg.bloco} aria-label="Resultado por mês">
    <h3 className={vg.cabecalho}><span className={vg.marca} aria-hidden="true"><CalendarDays size={15} /></span>Resultado por mês</h3>
    <ul className={vg.linhas}>{meses.map((mes) => {
      const entrou = resultado.entradas.grupos.find(({ nome }) => nome === mes)?.total ?? 0;
      const saiu = resultado.saidas.grupos.find(({ nome }) => nome === mes)?.total ?? 0;
      return <li key={mes} className={`${vg.item} ${styles.mes}`}>
        <span className={vg.texto}><strong>{mes}</strong><small>{reaisCurtos(entrou)} em entradas · {reaisCurtos(saiu)} em saídas</small></span>
        <span className={vg.lado}><strong className={entrou - saiu < 0 ? vg.negativo : undefined}>{reais(entrou - saiu)}</strong></span>
      </li>;
    })}</ul>
  </section>;
}

export function VisaoGeralDoRelatorio({ relatorio, resultado, aoVer }: { relatorio: RelatorioSalvo; resultado: Resultado; aoVer: (sentido: Sentido) => void }) {
  const { modelo, filtros } = relatorio;
  const tipo = tipoDoRelatorio(modelo, filtros);
  const agrupamento = agrupamentoDoRelatorio(modelo, filtros);
  const lados = (["entrada", "saida"] as const).filter((sentido) => !tipo || tipo === sentido);
  const secao = (sentido: Sentido) => (sentido === "entrada" ? resultado.entradas : resultado.saidas);
  return <div className={vg.visao}>
    {tipo ? <ResumoDeUmLado sentido={tipo as Sentido} secao={secao(tipo as Sentido)} /> : <ResumoDosDoisLados resultado={resultado} />}
    <div className={`${vg.espelho} ${lados.length === 1 ? styles.espelhoSimples : ""}`}>
      {lados.map((sentido) => <MaioresGrupos key={sentido} sentido={sentido} secao={secao(sentido)} agrupamento={agrupamento} aoVer={aoVer} />)}
    </div>
    {agrupamento === "periodo" && !tipo ? <ResultadoPorMes resultado={resultado} /> : null}
  </div>;
}

// ---------------------------------------------------------------- entradas e saídas

function LinhaDoLancamento({ item, relatorio, hoje }: { item: Lancamento; relatorio: RelatorioSalvo; hoje: string }) {
  const dia = diaNaBase(item, relatorio.modelo, relatorio.filtros) ?? item.vencimento;
  const [, mes, d] = dia.split("-");
  const situacao = situacaoDoLancamento(item, hoje);
  const { feito, aberto } = LADO[item.tipo];
  const estado = situacao === "realizada" ? { texto: `${feito} em ${diaLegivel(item.realizado!)}`, tom: "feito", Icone: Check }
    : situacao === "vencida" ? { texto: `Vencida em ${diaLegivel(item.vencimento)}`, tom: "vencido", Icone: TriangleAlert }
      : { texto: `${aberto} · vence ${diaLegivel(item.vencimento)}`, tom: "aberto", Icone: Clock };
  return <li className={`${rg.linha} ${situacao === "realizada" ? "" : rg.aberta}`}>
    <span className={rg.canhoto} aria-hidden="true"><b>{d}</b><small>{MESES[Number(mes) - 1]}</small></span>
    <span className={rg.texto}><strong title={item.descricao}>{item.descricao}</strong>
      <small><span className={rg.codigo}>{item.id}</span> · {item.fornecedor ?? item.cliente} · {nomeDaEmpresa(item.empresa)}</small></span>
    <span className={rg.valor}><strong>{comSinal(item)}</strong>
      <span className={`${rg.estado} ${rg[`estado_${estado.tom}`] ?? ""}`}><estado.Icone size={12} aria-hidden="true" />{estado.texto}</span></span>
  </li>;
}

function CategoriaDoLado({ linha, totalDoLado, relatorio, hoje, aberta, aoAlternar }: {
  linha: Linha; totalDoLado: number; relatorio: RelatorioSalvo; hoje: string; aberta: boolean; aoAlternar: () => void;
}) {
  const id = useId();
  const Icone = ICONE_DA_NATUREZA[linha.natureza];
  const parte = totalDoLado ? linha.total / totalDoLado : 0;
  return <li>
    <button type="button" className={styles.categoria} aria-expanded={aberta} aria-controls={id} onClick={aoAlternar}>
      <span className={rg.marcaPequena} aria-hidden="true"><Icone size={14} /></span>
      <span className={styles.nomeDaCategoria}><span>{linha.nome}</span><small>{quantosLancamentos(linha.lancamentos.length)}</small></span>
      <Barra parte={parte} />
      <b>{reais(linha.total)}</b>
      <span className={rg.categoriaPct}>{porcento(parte)}</span>
      <ChevronDown size={16} className={styles.seta} aria-hidden="true" />
    </button>
    {aberta ? <ul id={id} className={styles.lancamentosDaCategoria} aria-label={`Lançamentos de ${linha.nome}`}>
      {linha.lancamentos.map((item) => <LinhaDoLancamento key={item.id} item={item} relatorio={relatorio} hoje={hoje} />)}
    </ul> : null}
  </li>;
}

export function LadoDoRelatorio({ sentido, secao, relatorio, hoje }: { sentido: Sentido; secao: Secao; relatorio: RelatorioSalvo; hoje: string }) {
  const id = useId();
  const [abertas, setAbertas] = useState(() => new Set<string>());
  const { titulo, icone: Icone, acento, feito, aberto } = LADO[sentido];
  const itens = lancamentosDe(secao);
  const realizado = itens.filter((item) => item.realizado).reduce((soma, item) => soma + item.valor, 0);
  const partes = baseDoRelatorio(relatorio.modelo, relatorio.filtros) === "realizado"
    ? [{ rotulo: "Grupos", valor: String(secao.grupos.length) }, { rotulo: "Lançamentos", valor: String(itens.length) }]
    : [{ rotulo: feito, valor: reais(realizado) }, { rotulo: aberto, valor: reais(secao.total - realizado) }];
  const alternar = (chave: string) => setAbertas((atuais) => {
    const proximas = new Set(atuais);
    if (!proximas.delete(chave)) proximas.add(chave);
    return proximas;
  });
  return <section className={`${rg.lado} ${acento}`} aria-labelledby={`${id}-titulo`}>
    <header className={rg.topo}>
      <span className={rg.marca} aria-hidden="true"><Icone size={16} /></span>
      <div className={rg.titulo}><h2 id={`${id}-titulo`}>{titulo}</h2><strong>{reais(secao.total)}</strong></div>
      <dl className={rg.partes}>{partes.map((p) => <div key={p.rotulo}><dt>{p.rotulo}</dt><dd>{p.valor}</dd></div>)}</dl>
    </header>
    {secao.grupos.length ? secao.grupos.map((grupo, i) => <section key={grupo.nome} className={rg.grupo} aria-labelledby={`${id}-${i}`}>
      <h3 id={`${id}-${i}`} className={rg.grupoTitulo}>{grupo.nome}
        <span>{secao.total ? `${porcento(grupo.total / secao.total)} · ` : ""}{reais(grupo.total)}</span></h3>
      <ul className={rg.lista}>{grupo.linhas.map((linha) => {
        const chave = `${grupo.nome}|${linha.nome}`;
        return <CategoriaDoLado key={chave} linha={linha} totalDoLado={secao.total} relatorio={relatorio} hoje={hoje}
          aberta={abertas.has(chave)} aoAlternar={() => alternar(chave)} />;
      })}</ul>
    </section>) : <EstadoVazio icone={Icone} titulo={`Nenhuma ${sentido === "entrada" ? "entrada" : "saída"} no período`} texto="Amplie o período ou revise os filtros do relatório." />}
  </section>;
}

// ---------------------------------------------------------------- por categoria

export function PlanoDoRelatorio({ plano, tipo }: { plano: { entradas: LadoDoPlano; saidas: LadoDoPlano }; tipo: string }) {
  const lados = (["entrada", "saida"] as const).filter((sentido) => !tipo || tipo === sentido);
  return <div className={styles.plano}>{lados.map((sentido) => {
    const { titulo, icone: Icone, acento } = LADO[sentido];
    const lado = sentido === "entrada" ? plano.entradas : plano.saidas;
    const categorias = lado.grupos.reduce((soma, grupo) => soma + grupo.categorias.length, 0);
    return <section key={sentido} className={`${rg.lado} ${acento}`} aria-label={`Plano de contas: ${titulo.toLowerCase()}`}>
      <header className={rg.topo}>
        <span className={rg.marca} aria-hidden="true"><Icone size={16} /></span>
        <div className={rg.titulo}><h2>{titulo}</h2><strong>{reais(lado.total)}</strong></div>
        <dl className={rg.partes}><div><dt>Grupos</dt><dd>{lado.grupos.length}</dd></div><div><dt>Categorias</dt><dd>{categorias}</dd></div></dl>
      </header>
      {lado.grupos.length ? <div className={styles.arvore}>{lado.grupos.map((grupo) => <section key={grupo.codigo} className={styles.noDoGrupo} aria-label={grupo.nome}>
        <h3 className={styles.linhaDoGrupo}><span className={styles.codigoDoPlano}>{grupo.codigo}</span><span className={styles.nomeDoPlano}>{grupo.nome}</span>
          <span className={styles.valorDoPlano}>{reais(grupo.total)}</span></h3>
        <ul className={styles.categoriasDoPlano}>{grupo.categorias.map((c) => {
          const IconeDaCategoria = ICONE_DA_NATUREZA[c.natureza];
          return <li key={c.codigo} className={`${styles.linhaDaCategoria} ${c.total ? "" : styles.zerada}`}>
            <span className={styles.codigoDoPlano}>{c.codigo}</span>
            <span className={styles.nomeDoPlano}><IconeDaCategoria size={14} aria-hidden="true" /><span>{c.nome}</span></span>
            <span className={styles.contagemDoPlano}>{c.lancamentos.length ? quantosLancamentos(c.lancamentos.length) : "sem lançamentos"}</span>
            <Barra parte={lado.total ? c.total / lado.total : 0} />
            <span className={styles.valorDoPlano}>{reais(c.total)}</span>
          </li>;
        })}</ul>
      </section>)}</div> : <EstadoVazio icone={Layers} titulo="Nenhuma categoria no cadastro" texto={`As categorias de ${sentido === "entrada" ? "receita" : "despesa"} do Financeiro aparecem aqui.`} />}
    </section>;
  })}</div>;
}
