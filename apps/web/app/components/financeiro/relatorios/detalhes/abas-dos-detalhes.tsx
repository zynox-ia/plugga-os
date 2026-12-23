"use client";

import { fluxoDoResultado, type SerieDoRelatorio } from "@plugga/shared";
import { ArrowDown, ArrowUp, ChevronDown, ChevronUp } from "lucide-react";
import { useCallback, useEffect, useId, useState } from "react";

import { type Resultado } from "../../../../lib/relatorios";
import { lerLancamentosDoGrupo, type LancamentoDoRelatorio } from "./api-do-relatorio";
import {
  colunasDaSerie, fluxoDoContrato, graficoDoResultado, lancamentosTexto, margemTexto, partesDoContrato, percentualInteiro, reaisComCentavos, reaisInteiros, seriePorFaixa, serieDoPeriodo, serieDosGrupos,
  substantivoDosGrupos, textoDaJanelaMaisForte, TITULO_DA_JANELA, tituloDoTotal,
} from "./dados-do-relatorio";
import estilos from "./abas-dos-detalhes.module.css";
import {
  BarrasDosGrupos, BarrasDosProjetos, ColunasDeFluxo, ColunasPorFaixa, ColunasPorJanela, CORES_DAS_ENTRADAS, CORES_DAS_SAIDAS, FluxoDoDinheiroGrafico, LinhasDoComparativo, MeioCirculoComLegenda,
} from "./graficos";
import { iconeDoGrupo, ICONE, LinhaDeLancamento } from "./pecas-dos-detalhes";
import type { RelatorioAberto } from "./use-relatorio-aberto";

type Serie = SerieDoRelatorio | "falhou" | null;

// ---------------------------------------------------------------- Visão geral (Figma 07D)

/**
 * Visão geral: o resultado do período em cima (com entradas, saídas e margem) e o gráfico do modelo embaixo. O fluxo "De onde
 * veio → Para onde foi" é o gráfico de Entradas e saídas por categoria; os outros modelos têm o gráfico deles (Figma 07A).
 */
export function AbaVisaoGeral({ aberto }: { aberto: RelatorioAberto }) {
  const { resultado } = aberto;
  const { entradas, saidas, saldo } = resultado;
  const doisLados = entradas !== null && saidas !== null;
  const lado = entradas ?? saidas;
  const abertas = resultado.modelo === "abertas";
  const principal = doisLados ? (saldo ?? 0) : (lado?.total ?? 0);
  const rotulo = doisLados ? (abertas ? "Saldo das contas" : "Resultado do período") : entradas ? "Entradas do período" : "Saídas do período";

  return <div className={estilos.aba}>
    <section className={estilos.resultado} aria-label={rotulo} data-resultado>
      <div className={estilos.principal}>
        <span>{rotulo}</span>
        <strong data-negativo={principal < 0 ? "true" : undefined} title={reaisComCentavos(principal)}>{reaisInteiros(principal)}</strong>
      </div>
      <dl className={estilos.numeros}>
        {doisLados ? <>
          <div><dt><ArrowDown size={13} {...ICONE} />{abertas ? "A receber" : "Entradas"}</dt><dd>{reaisInteiros(entradas.total)}</dd></div>
          <div><dt><ArrowUp size={13} {...ICONE} />{abertas ? "A pagar" : "Saídas"}</dt><dd>{reaisInteiros(saidas.total)}</dd></div>
          {abertas ? <div><dt>Lançamentos</dt><dd>{entradas.quantidade + saidas.quantidade}</dd></div> : <div><dt>Margem</dt><dd>{margemTexto(entradas.total, saidas.total)}</dd></div>}
        </> : lado ? <>
          <div><dt>Lançamentos</dt><dd>{lado.quantidade}</dd></div>
          <div><dt>{entradas ? "Recebido" : "Pago"}</dt><dd>{reaisInteiros(lado.realizado)}</dd></div>
          <div><dt>Em aberto</dt><dd>{reaisInteiros(lado.emAberto)}</dd></div>
        </> : null}
        {entradas?.desconto ? <div><dt>Desconto dado</dt><dd>{reaisInteiros(entradas.desconto)}</dd></div> : null}
        {entradas?.impostoRetido ? <div><dt>Imposto retido</dt><dd>{reaisInteiros(entradas.impostoRetido)}</dd></div> : null}
      </dl>
    </section>
    <GraficoDoModelo aberto={aberto} />
  </div>;
}

function nomeDoLado(agrupamento: Resultado["agrupamento"]): string {
  const por = { categorias: "por categoria", fornecedor: "por fornecedor", cliente: "por cliente", projeto: "por projeto", periodo: "por período", atraso: "por faixa" } as const;
  return por[agrupamento];
}

function GraficoDoModelo({ aberto }: { aberto: RelatorioAberto }) {
  const { resultado, bruto } = aberto;
  const grafico = graficoDoResultado(resultado);
  const fluxo = grafico === "fluxo" ? fluxoDoContrato(fluxoDoResultado(bruto)) : null;
  const ladoDoContrato = bruto.entradas ?? bruto.saidas;
  const sentido = resultado.entradas ? "Entradas" : "Saídas";
  const semMovimento = !resultado.entradas?.total && !resultado.saidas?.total;

  if (semMovimento) return <section className={`${estilos.painel} ${estilos.painelDoGrafico}`}><p className={estilos.vazio}>Nenhuma entrada nem saída neste período.</p></section>;

  if (fluxo) {
    return <section className={`${estilos.painel} ${estilos.painelDoFluxo}`} aria-label="De onde veio e para onde foi">
      <div className={estilos.titulosDoFluxo}><h3>De onde veio</h3><h3>Para onde foi</h3></div>
      <h3 className={estilos.tituloDoFluxoNoCelular}>De onde veio e para onde foi</h3>
      <FluxoDoDinheiroGrafico fluxo={fluxo} />
    </section>;
  }
  if (grafico === "anel") {
    const partes = partesDoContrato(ladoDoContrato, bruto, 4);
    const total = partes.reduce((soma, p) => soma + p.valor, 0);
    return <section className={`${estilos.painel} ${estilos.painelDoGrafico}`}><h3 className={estilos.tituloDoPainel}>{sentido} {resultado.modelo === "impostos" ? "por modalidade" : nomeDoLado(resultado.agrupamento)}</h3>
      <MeioCirculoComLegenda partes={partes} total={total} legendaDoTotal={resultado.entradas ? "em entradas" : "em saídas"} cores={resultado.entradas ? CORES_DAS_ENTRADAS : CORES_DAS_SAIDAS} /></section>;
  }
  if (grafico === "colunas") {
    return <section className={`${estilos.painel} ${estilos.painelDoGrafico}`}><h3 className={estilos.tituloDoPainel}>Entradas e saídas por {resultado.janela === "dia" ? "dia" : resultado.janela === "semana" ? "semana" : "mês"}</h3>
      <ColunasDeFluxo pontos={serieDoPeriodo(resultado)} /></section>;
  }
  if (grafico === "linhas") {
    return <section className={`${estilos.painel} ${estilos.painelDoGrafico}`}><h3 className={estilos.tituloDoPainel}>Entradas e saídas mês a mês</h3><LinhasDoComparativo pontos={serieDoPeriodo(resultado)} /></section>;
  }
  if (grafico === "faixas") {
    return <section className={`${estilos.painel} ${estilos.painelDoGrafico}`}><h3 className={estilos.tituloDoPainel}>Contas em aberto por faixa de atraso</h3><ColunasPorFaixa pontos={seriePorFaixa(resultado)} /></section>;
  }
  if (grafico === "projetos") {
    return <section className={`${estilos.painel} ${estilos.painelDoGrafico}`}><h3 className={estilos.tituloDoPainel}>Entradas e saídas por projeto</h3><BarrasDosProjetos pontos={serieDosGrupos(resultado)} /></section>;
  }
  return <section className={`${estilos.painel} ${estilos.painelDoGrafico}`}><h3 className={estilos.tituloDoPainel}>{sentido} {nomeDoLado(resultado.agrupamento)}</h3>
    <BarrasDosGrupos partes={partesDoContrato(ladoDoContrato, bruto, 6)} total={resultado.entradas?.total ?? resultado.saidas?.total ?? 0} cores={resultado.entradas ? CORES_DAS_ENTRADAS : CORES_DAS_SAIDAS} titulo={`${sentido} ${nomeDoLado(resultado.agrupamento)}`} /></section>;
}

// ---------------------------------------------------------------- Entradas e Saídas (Figma 07E, 07F)

type Carga = { tipo: "lendo" } | { tipo: "erro"; mensagem: string } | { tipo: "pronto"; itens: LancamentoDoRelatorio[] };
const PRIMEIROS = 2;

/**
 * Entradas ou Saídas: o total com o gráfico (as semanas nas entradas, o meio círculo nas saídas) e a lista dos grupos. Cada grupo
 * abre e mostra os lançamentos mais recentes; "Ver os N lançamentos" mostra todos. Os lançamentos só são lidos quando o grupo abre.
 */
export function AbaDoLado({ sentido, aberto, serie }: { sentido: "entrada" | "saida"; aberto: RelatorioAberto; serie: Serie }) {
  const { resultado, recorte, bruto } = aberto;
  const lado = sentido === "entrada" ? resultado.entradas : resultado.saidas;
  const idBase = useId();
  const [abertos, setAbertos] = useState<ReadonlySet<string>>(new Set());
  const [todos, setTodos] = useState<ReadonlySet<string>>(new Set());
  const [cargas, setCargas] = useState<ReadonlyMap<string, Carga>>(new Map());


  const carregar = useCallback((chave: string) => {
    if (!lado) return;
    const grupo = lado.grupos.find((g) => g.chave === chave);
    if (!grupo) return;
    setCargas((atual) => new Map(atual).set(chave, { tipo: "lendo" }));
    void lerLancamentosDoGrupo(recorte, sentido, grupo.chave).then((lido) =>
      setCargas((atual) => new Map(atual).set(chave, lido.ok ? { tipo: "pronto", itens: lido.dados.itens } : { tipo: "erro", mensagem: lido.mensagem })));
  }, [lado, recorte, sentido]);

  // Figma 07E/07F: o maior grupo já vem aberto. Outro resultado (editou ou recarregou) recomeça por ele.
  useEffect(() => {
    const primeiro = [...(lado?.grupos ?? [])].sort((a, b) => b.total - a.total)[0];
    setAbertos(new Set(primeiro ? [primeiro.chave] : []));
    setTodos(new Set());
    setCargas(new Map());
    if (primeiro) carregar(primeiro.chave);
  }, [resultado]);

  function alternar(chave: string) {
    const abrindo = !abertos.has(chave);
    setAbertos((atual) => { const novo = new Set(atual); if (abrindo) novo.add(chave); else novo.delete(chave); return novo; });
    if (abrindo && !cargas.has(chave)) carregar(chave);
  }

  if (!lado) return null;
  const cores = sentido === "entrada" ? CORES_DAS_ENTRADAS : CORES_DAS_SAIDAS;
  const grupos = [...lado.grupos].sort((a, b) => b.total - a.total);
  const titulo = tituloDoTotal(sentido, resultado.periodo.de, resultado.periodo.ate);
  const colunas = sentido === "entrada" && serie && serie !== "falhou" ? colunasDaSerie(serie.pontos, "entradas") : null;

  return <div className={estilos.aba}>
    <section className={estilos.painel} data-lado={sentido}>
      <div className={estilos.topoDoLado}>
        {/* Nas saídas o total já está no centro do meio círculo (Figma 07F). */}
        {sentido === "entrada" ? <div className={estilos.totalDoLado}>
          <span>{titulo}</span>
          <strong title={reaisComCentavos(lado.total)}>{reaisInteiros(lado.total)}</strong>
          {colunas ? <small>{textoDaJanelaMaisForte(serie && serie !== "falhou" ? serie.janela : "semana", colunas) ?? lancamentosTexto(lado.quantidade)}</small> : <small>{lancamentosTexto(lado.quantidade)}</small>}
        </div> : null}
        {sentido === "entrada"
          ? <div className={estilos.graficoDoTopo}>
            {serie === null ? <div className={estilos.esperaDasColunas} role="status" aria-label="Calculando as semanas" />
              : serie === "falhou" || !colunas ? <p className={estilos.vazio}>Não foi possível calcular as semanas.</p>
                : <ColunasPorJanela colunas={colunas} rotulo={TITULO_DA_JANELA[serie.janela]} />}
          </div>
          : <div className={estilos.graficoDoTopo}><MeioCirculoComLegenda partes={partesDoContrato(bruto.saidas, bruto, 4)} total={lado.total} legendaDoTotal="em saídas" /></div>}
      </div>
    </section>

    <section className={`${estilos.painel} ${estilos.painelDaLista}`} aria-label={`Grupos de ${sentido === "entrada" ? "entradas" : "saídas"}`}>
      <header className={estilos.cabecalhoDaLista}>
        <h3>{grupos.length} {substantivoDosGrupos(resultado.agrupamento, grupos.length)}</h3>
        <span>{lancamentosTexto(lado.quantidade)}</span>
      </header>
      {grupos.length === 0 ? <p className={estilos.vazioDaLista}>Nenhum lançamento neste período.</p> : <ul className={estilos.grupos}>
        {grupos.map((grupo, i) => {
          const Icone = iconeDoGrupo(grupo, resultado.agrupamento);
          const abertoAgora = abertos.has(grupo.chave);
          const carga = cargas.get(grupo.chave);
          const painel = `${idBase}-${i}`;
          const mostrarTodos = todos.has(grupo.chave);
          const percentual = percentualInteiro(grupo.total, lado.total);
          return <li key={grupo.chave} className={estilos.grupo} data-aberto={abertoAgora ? "true" : undefined}>
            <button type="button" className={estilos.linhaDoGrupo} aria-expanded={abertoAgora} aria-controls={painel} onClick={() => alternar(grupo.chave)}>
              <span className={estilos.iconeDoGrupo} data-lado={sentido} aria-hidden="true"><Icone size={16} {...ICONE} /></span>
              <span className={estilos.nomeDoGrupo}><strong title={grupo.nome}>{grupo.nome}</strong><small>{lancamentosTexto(grupo.quantidade)}</small></span>
              <span className={estilos.parte} aria-hidden="true"><span style={{ width: `${Math.min(100, lado.total > 0 ? (grupo.total / lado.total) * 100 : 0)}%`, background: cores[Math.min(i, cores.length - 1)] }} /></span>
              <span className={estilos.percentual}>{percentual}%</span>
              <b className={estilos.valorDoGrupo} title={reaisComCentavos(grupo.total)}>{reaisInteiros(grupo.total)}</b>
              {abertoAgora ? <ChevronUp size={16} {...ICONE} /> : <ChevronDown size={16} {...ICONE} />}
            </button>
            {abertoAgora ? <div id={painel} className={estilos.detalheDoGrupo}>
              {!carga || carga.tipo === "lendo" ? <div className={estilos.esperaDosLancamentos} role="status" aria-label="Lendo os lançamentos" />
                : carga.tipo === "erro" ? <div className={estilos.erroDosLancamentos} role="alert"><span>{carga.mensagem}</span><button type="button" onClick={() => carregar(grupo.chave)}>Tentar de novo</button></div>
                  : carga.itens.length === 0 ? <p className={estilos.vazioDaLista}>Sem lançamentos neste grupo.</p>
                    : <>
                      <ul className={estilos.lancamentos} data-todos={mostrarTodos ? "true" : undefined}>
                        {(mostrarTodos ? carga.itens : carga.itens.slice(0, PRIMEIROS)).map((item, i) => <LinhaDeLancamento key={`${item.id}-${i}`} item={item} />)}
                      </ul>
                      {carga.itens.length > PRIMEIROS ? <button type="button" className={estilos.verTodos}
                        onClick={() => setTodos((atual) => { const novo = new Set(atual); if (mostrarTodos) novo.delete(grupo.chave); else novo.add(grupo.chave); return novo; })}>
                        {mostrarTodos ? "Ver menos" : `Ver os ${carga.itens.length === grupo.quantidade ? grupo.quantidade : carga.itens.length} lançamentos`}
                      </button> : null}
                    </>}
            </div> : null}
          </li>;
        })}
      </ul>}
    </section>
  </div>;
}
