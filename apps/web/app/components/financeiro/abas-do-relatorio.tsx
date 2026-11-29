"use client";

import {
  ArrowDownToLine, ArrowRight, ArrowUpFromLine, CalendarDays, Check, ChevronDown, Clock, FolderKanban, Hash, Layers, Scale,
  Tag, TriangleAlert, Truck, UserRound, type LucideIcon,
} from "lucide-react";
import { useEffect, useId, useState, type CSSProperties } from "react";

import { lancamentosDaLinhaSchema, type RelatorioSalvo } from "@plugga/shared";

import {
  comSinal, consultaDaDefinicao, diaLegivel, lancamentoDoContrato, maiorCategoriaDoLado, mensagemDoErro, naturezaOuOutros, porcento, quantosLancamentos, reais,
  type Agrupamento, type Grupo, type Lado, type LadoDoPlano, type LancamentoDaLinhaNaTela, type Linha, type Resultado,
} from "../../lib/relatorios";
import { Skeleton } from "../ui";
import { EstadoVazio, ICONE_DA_NATUREZA, nomeDaEmpresa } from "./partes-dos-relatorios";
import styles from "./relatorios.module.css";
import rg from "./registros-do-projeto.module.css";
import vg from "./visao-geral-do-projeto.module.css";

/**
 * As abas da ficha do relatório (PLU-360), na família da ficha do projeto do Centro de custo: a Visão geral em
 * bento (Resultado com a balança, Entradas e Saídas) e os maiores grupos de cada lado; Entradas e Saídas com os
 * grupos, as categorias com a barra da proporção e os lançamentos abrindo no próprio lugar (lidos da API quando a
 * categoria se expande); e a árvore do plano de contas inteira em Por categoria. Os números são os do servidor.
 */

export type Sentido = "entrada" | "saida";
type Definicao = Pick<RelatorioSalvo, "modelo" | "filtros" | "periodo"> & { hoje?: string };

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
const plural = (n: number, um: string, varios: string) => `${n} ${n === 1 ? um : varios}`;

function iconeDoGrupo(agrupamento: Agrupamento, linhas: readonly Linha[]): LucideIcon {
  if (agrupamento !== "categorias") return ICONE_DO_AGRUPAMENTO[agrupamento];
  return linhas[0] ? ICONE_DA_NATUREZA[naturezaOuOutros(linhas[0].natureza)] : Tag;
}

function Barra({ parte, classe = rg.categoriaBarra }: { parte: number; classe?: string | undefined }) {
  return <span className={classe} aria-hidden="true"><i style={{ "--parte": `${Math.max(parte * 100, parte ? 1.5 : 0)}%` } as CSSProperties} /></span>;
}

// ---------------------------------------------------------------- visão geral

function CardDoLado({ sentido, secao }: { sentido: Sentido; secao: Lado }) {
  const { titulo, icone: Icone, card } = LADO[sentido];
  return <div className={`${vg.card} ${card}`}>
    <span className={vg.rotulo}><span className={vg.marca} aria-hidden="true"><Icone size={16} /></span>{titulo}</span>
    <strong className={vg.valor}>{reais(secao.total)}</strong>
    <span className={vg.nota}>{quantosLancamentos(secao.quantidade)} · {plural(secao.grupos.length, "grupo", "grupos")}</span>
  </div>;
}

function ResumoDosDoisLados({ entradas, saidas, saldo }: { entradas: Lado; saidas: Lado; saldo: number }) {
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

function ResumoDeUmLado({ sentido, secao }: { sentido: Sentido; secao: Lado }) {
  const quantos = secao.quantidade;
  const maior = maiorCategoriaDoLado(secao);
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
      <span className={vg.nota}>{maior ? `${reaisCurtos(maior.total)} · ${porcento(secao.total ? maior.total / secao.total : 0)} do total` : "Nada no período"}</span>
    </div>
  </div>;
}

function MaioresGrupos({ sentido, secao, agrupamento, aoVer }: { sentido: Sentido; secao: Lado; agrupamento: Agrupamento; aoVer: (sentido: Sentido) => void }) {
  const { titulo, icone: Icone, bloco } = LADO[sentido];
  return <section className={`${vg.bloco} ${vg.ladoDoEspelho} ${bloco}`} aria-label={`${titulo}: maiores grupos`}>
    <h3 className={vg.cabecalho}><span className={vg.marca} aria-hidden="true"><Icone size={15} /></span>{titulo}
      <span className={vg.totalDoBloco}>{reais(secao.total)}<small>{plural(secao.grupos.length, "grupo", "grupos")}</small></span></h3>
    {secao.grupos.length ? <ul className={vg.linhas}>{secao.grupos.slice(0, 4).map((grupo) => {
      const IconeDoGrupo = iconeDoGrupo(agrupamento, grupo.linhas);
      const parte = secao.total ? grupo.total / secao.total : 0;
      return <li key={grupo.chave} className={vg.item}>
        <span className={vg.marcaPequena} aria-hidden="true"><IconeDoGrupo size={14} /></span>
        <span className={vg.texto}><strong title={grupo.nome}>{grupo.nome}</strong>
          <small>{plural(grupo.linhas.length, "categoria", "categorias")} · {quantosLancamentos(grupo.quantidade)}</small></span>
        <span className={vg.lado}><strong>{reais(grupo.total)}</strong>
          <span className={`${vg.uso} ${styles.usoDoLado}`} role="img" aria-label={`${porcento(parte)} do total`}><i style={{ inlineSize: `${parte * 100}%` }} /></span></span>
      </li>;
    })}</ul> : <p className={vg.nada}>Nada no período.</p>}
    {secao.grupos.length ? <button type="button" className={vg.verTodos} onClick={() => aoVer(sentido)}>
      {secao.grupos.length > 4 ? `Ver os ${secao.grupos.length} grupos` : `Abrir as ${titulo.toLowerCase()}`}<ArrowRight size={14} aria-hidden="true" /></button> : null}
  </section>;
}

function ResultadoPorMes({ entradas, saidas }: { entradas: Lado; saidas: Lado }) {
  const janelas = [...new Map([...entradas.grupos, ...saidas.grupos].sort((a, b) => (a.inicio ?? "").localeCompare(b.inicio ?? "")).map((g) => [g.chave, g])).values()];
  return <section className={vg.bloco} aria-label="Resultado por mês">
    <h3 className={vg.cabecalho}><span className={vg.marca} aria-hidden="true"><CalendarDays size={15} /></span>Resultado por mês</h3>
    <ul className={vg.linhas}>{janelas.map((janela) => {
      const entrou = entradas.grupos.find(({ chave }) => chave === janela.chave)?.total ?? 0;
      const saiu = saidas.grupos.find(({ chave }) => chave === janela.chave)?.total ?? 0;
      return <li key={janela.chave} className={`${vg.item} ${styles.mes}`}>
        <span className={vg.texto}><strong>{janela.nome}</strong><small>{reaisCurtos(entrou)} em entradas · {reaisCurtos(saiu)} em saídas</small></span>
        <span className={vg.lado}><strong className={entrou - saiu < 0 ? vg.negativo : undefined}>{reais(entrou - saiu)}</strong></span>
      </li>;
    })}</ul>
  </section>;
}

export function VisaoGeralDoRelatorio({ resultado, aoVer }: { resultado: Resultado; aoVer: (sentido: Sentido) => void }) {
  const { tipo, agrupamento, entradas, saidas, saldo } = resultado;
  const lados = ([["entrada", entradas], ["saida", saidas]] as const).flatMap(([sentido, lado]) => (lado ? [{ sentido, lado }] : []));
  return <div className={vg.visao}>
    {entradas && saidas && saldo !== null ? <ResumoDosDoisLados entradas={entradas} saidas={saidas} saldo={saldo} />
      : lados[0] ? <ResumoDeUmLado sentido={lados[0].sentido} secao={lados[0].lado} /> : null}
    <div className={`${vg.espelho} ${lados.length === 1 ? styles.espelhoSimples : ""}`}>
      {lados.map(({ sentido, lado }) => <MaioresGrupos key={sentido} sentido={sentido} secao={lado} agrupamento={agrupamento} aoVer={aoVer} />)}
    </div>
    {agrupamento === "periodo" && !tipo && entradas && saidas ? <ResultadoPorMes entradas={entradas} saidas={saidas} /> : null}
  </div>;
}

// ---------------------------------------------------------------- entradas e saídas

function LinhaDoLancamento({ item }: { item: LancamentoDaLinhaNaTela }) {
  const [, mes, d] = item.dia.split("-");
  const { feito, aberto } = LADO[item.tipo];
  const estado = item.situacao === "realizada" ? { texto: `${feito}${item.liquidadoEm ? ` em ${diaLegivel(item.liquidadoEm)}` : ""}`, tom: "feito", Icone: Check }
    : item.situacao === "vencida" ? { texto: `Vencida em ${diaLegivel(item.vencimento)}`, tom: "vencido", Icone: TriangleAlert }
      : { texto: `${aberto} · vence ${diaLegivel(item.vencimento)}`, tom: "aberto", Icone: Clock };
  return <li className={`${rg.linha} ${item.situacao === "realizada" ? "" : rg.aberta}`}>
    <span className={rg.canhoto} aria-hidden="true"><b>{d}</b><small>{MESES[Number(mes) - 1]}</small></span>
    <span className={rg.texto}><strong title={item.descricao}>{item.descricao}</strong>
      <small><span className={rg.codigo}>{item.codigo}</span>{item.favorecido ? ` · ${item.favorecido}` : ""} · {nomeDaEmpresa(item.empresa)}</small></span>
    <span className={rg.valor}><strong>{comSinal(item)}</strong>
      <span className={`${rg.estado} ${rg[`estado_${estado.tom}`] ?? ""}`}><estado.Icone size={12} aria-hidden="true" />{estado.texto}</span></span>
  </li>;
}

type Leitura = { tipo: "lendo" } | { tipo: "erro"; mensagem: string } | { tipo: "pronto"; itens: LancamentoDaLinhaNaTela[]; total: number };

/** Os lançamentos da linha: a API os entrega quando a categoria se expande (até 500; `total` diz quantos existem). */
function LancamentosDaCategoria({ id, linha, sentido, chaveDoGrupo, definicao }: { id: string; linha: Linha; sentido: Sentido; chaveDoGrupo: string; definicao: Definicao }) {
  const [leitura, setLeitura] = useState<Leitura>({ tipo: "lendo" });
  const [tentativa, setTentativa] = useState(0);
  useEffect(() => {
    const controle = new AbortController();
    setLeitura({ tipo: "lendo" });
    const consulta = consultaDaDefinicao(definicao);
    consulta.set("lado", sentido);
    consulta.set("chaveDoGrupo", chaveDoGrupo);
    consulta.set("chaveDaLinha", linha.chave);
    fetch(`/api/financeiro/relatorios/resultado/lancamentos?${consulta.toString()}`, { signal: controle.signal, cache: "no-store" })
      .then(async (resposta) => {
        const corpo: unknown = await resposta.json().catch(() => null);
        const lido = resposta.ok ? lancamentosDaLinhaSchema.safeParse(corpo) : null;
        setLeitura(lido?.success ? { tipo: "pronto", itens: lido.data.itens.map(lancamentoDoContrato), total: lido.data.total }
          : { tipo: "erro", mensagem: mensagemDoErro(corpo, "Não foi possível ler os lançamentos desta categoria.") });
      })
      .catch((erro: unknown) => { if (!(erro instanceof DOMException && erro.name === "AbortError")) setLeitura({ tipo: "erro", mensagem: "Sem conexão com o servidor." }); });
    return () => controle.abort();
  }, [definicao, sentido, chaveDoGrupo, linha.chave, tentativa]);

  return <ul id={id} className={styles.lancamentosDaCategoria} aria-label={`Lançamentos de ${linha.nome}`} aria-busy={leitura.tipo === "lendo" || undefined}>
    {leitura.tipo === "lendo" ? <li className={styles.avisoDaCategoria}><Skeleton label={`Carregando os lançamentos de ${linha.nome}`} /></li> : null}
    {leitura.tipo === "erro" ? <li className={styles.avisoDaCategoria} role="alert">{leitura.mensagem}{" "}
      <button type="button" className={styles.tentarDeNovo} onClick={() => setTentativa((n) => n + 1)}>Tentar de novo</button></li> : null}
    {leitura.tipo === "pronto" ? <>
      {leitura.itens.map((item) => <LinhaDoLancamento key={item.id} item={item} />)}
      {leitura.total > leitura.itens.length ? <li className={styles.avisoDaCategoria} role="status">Mostrando {leitura.itens.length} de {quantosLancamentos(leitura.total)}.</li> : null}
    </> : null}
  </ul>;
}

function CategoriaDoLado({ linha, totalDoLado, sentido, chaveDoGrupo, definicao, aberta, aoAlternar }: {
  linha: Linha; totalDoLado: number; sentido: Sentido; chaveDoGrupo: string; definicao: Definicao; aberta: boolean; aoAlternar: () => void;
}) {
  const id = useId();
  const Icone = ICONE_DA_NATUREZA[naturezaOuOutros(linha.natureza)];
  const parte = totalDoLado ? linha.total / totalDoLado : 0;
  return <li>
    <button type="button" className={styles.categoria} aria-expanded={aberta} aria-controls={id} onClick={aoAlternar}>
      <span className={rg.marcaPequena} aria-hidden="true"><Icone size={14} /></span>
      <span className={styles.nomeDaCategoria}><span>{linha.nome}</span><small>{quantosLancamentos(linha.quantidade)}</small></span>
      <Barra parte={parte} />
      <b>{reais(linha.total)}</b>
      <span className={rg.categoriaPct}>{porcento(parte)}</span>
      <ChevronDown size={16} className={styles.seta} aria-hidden="true" />
    </button>
    {aberta ? <LancamentosDaCategoria id={id} linha={linha} sentido={sentido} chaveDoGrupo={chaveDoGrupo} definicao={definicao} /> : null}
  </li>;
}

export function LadoDoRelatorio({ sentido, secao, base, definicao }: { sentido: Sentido; secao: Lado; base: Resultado["base"]; definicao: Definicao }) {
  const id = useId();
  const [abertas, setAbertas] = useState(() => new Set<string>());
  const { titulo, icone: Icone, acento, feito, aberto } = LADO[sentido];
  const partes = base === "realizado"
    ? [{ rotulo: "Grupos", valor: String(secao.grupos.length) }, { rotulo: "Lançamentos", valor: String(secao.quantidade) }]
    : [{ rotulo: feito, valor: reais(secao.realizado) }, { rotulo: aberto, valor: reais(secao.emAberto) }];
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
    {secao.grupos.length ? secao.grupos.map((grupo: Grupo, i) => <section key={grupo.chave} className={rg.grupo} aria-labelledby={`${id}-${i}`}>
      <h3 id={`${id}-${i}`} className={rg.grupoTitulo}>{grupo.nome}
        <span>{secao.total ? `${porcento(grupo.total / secao.total)} · ` : ""}{reais(grupo.total)}</span></h3>
      <ul className={rg.lista}>{grupo.linhas.map((linha) => {
        const chave = `${grupo.chave}|${linha.chave}`;
        return <CategoriaDoLado key={chave} linha={linha} totalDoLado={secao.total} sentido={sentido} chaveDoGrupo={grupo.chave} definicao={definicao}
          aberta={abertas.has(chave)} aoAlternar={() => alternar(chave)} />;
      })}</ul>
    </section>) : <EstadoVazio icone={Icone} titulo={`Nenhuma ${sentido === "entrada" ? "entrada" : "saída"} no período`} texto="Amplie o período ou revise os filtros do relatório." />}
  </section>;
}

// ---------------------------------------------------------------- por categoria

export function PlanoDoRelatorio({ plano }: { plano: Resultado["plano"] }) {
  const lados = ([["entrada", plano.entradas], ["saida", plano.saidas]] as const).flatMap(([sentido, lado]) => (lado ? [{ sentido, lado }] : []));
  return <div className={styles.plano}>{lados.map(({ sentido, lado }: { sentido: Sentido; lado: LadoDoPlano }) => {
    const { titulo, icone: Icone, acento } = LADO[sentido];
    const categorias = lado.grupos.reduce((soma, grupo) => soma + grupo.categorias.length, 0);
    return <section key={sentido} className={`${rg.lado} ${acento}`} aria-label={`Plano de contas: ${titulo.toLowerCase()}`}>
      <header className={rg.topo}>
        <span className={rg.marca} aria-hidden="true"><Icone size={16} /></span>
        <div className={rg.titulo}><h2>{titulo}</h2><strong>{reais(lado.total)}</strong></div>
        <dl className={rg.partes}><div><dt>Grupos</dt><dd>{lado.grupos.length}</dd></div><div><dt>Categorias</dt><dd>{categorias}</dd></div></dl>
      </header>
      {lado.grupos.length ? <div className={styles.arvore}>{lado.grupos.map((grupo) => <section key={`${grupo.codigo ?? "sem"}|${grupo.nome}`} className={styles.noDoGrupo} aria-label={grupo.nome}>
        <h3 className={styles.linhaDoGrupo}><span className={styles.codigoDoPlano}>{grupo.codigo}</span><span className={styles.nomeDoPlano}>{grupo.nome}</span>
          <span className={styles.valorDoPlano}>{reais(grupo.total)}</span></h3>
        <ul className={styles.categoriasDoPlano}>{grupo.categorias.map((c) => {
          const IconeDaCategoria = ICONE_DA_NATUREZA[naturezaOuOutros(c.natureza)];
          return <li key={`${c.codigo ?? "sem"}|${c.nome}`} className={`${styles.linhaDaCategoria} ${c.total ? "" : styles.zerada}`}>
            <span className={styles.codigoDoPlano}>{c.codigo}</span>
            <span className={styles.nomeDoPlano}><IconeDaCategoria size={14} aria-hidden="true" /><span>{c.nome}</span></span>
            <span className={styles.contagemDoPlano}>{c.quantidade ? quantosLancamentos(c.quantidade) : "sem lançamentos"}</span>
            <Barra parte={lado.total ? c.total / lado.total : 0} />
            <span className={styles.valorDoPlano}>{reais(c.total)}</span>
          </li>;
        })}</ul>
      </section>)}</div> : <EstadoVazio icone={Layers} titulo="Nenhuma categoria no cadastro" texto={`As categorias de ${sentido === "entrada" ? "receita" : "despesa"} do Financeiro aparecem aqui.`} />}
    </section>;
  })}</div>;
}
