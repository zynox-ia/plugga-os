"use client";

import {
  centavosDoDecimal, type FormatoDaPagina, type ItemPendente, type LadoPendente, type LancamentoDoCompleto, type PaginaDaCapa, type PaginaDasPendencias, type PaginaDoLado,
  type PaginaDoRelatorioCompleto, type PaginaDoResumo, type PaginaDosLancamentos, type ParteDoFluxo,
} from "@plugga/shared";
import { ArrowDown, ArrowUp, Building2, CalendarDays, Clock, User } from "lucide-react";

import {
  colunasDaSerie, diaEMesCurto, fluxoDoContrato, fraseDaMargem, percentualTexto, reaisInteiros, TEXTO_DA_BASE, TITULO_DA_JANELA,
  type ParteDoGrafico,
} from "./dados-do-relatorio";
import { ColunasPorJanela, CORES_DAS_ENTRADAS, CORES_DAS_SAIDAS, FluxoDoDinheiroGrafico, MeioCirculo } from "./graficos";
import estilos from "./paginas-do-relatorio.module.css";
import { EMPRESA_CURTA, ICONE } from "./pecas-dos-detalhes";

const c = (decimal: string): number => Number(centavosDoDecimal(decimal));
const CORES_DA_SITUACAO = { lado: { entradas: ["#007c5f", "#7fd3bc", "#e58b82"], saidas: ["#3f7f7f", "#91cac9", "#e58b82"] } } as const;

/** O que cada folha mostra no rodapé e na numeração. */
export type ContextoDaFolha = { nome: string; empresas: string; numero: number; total: number; formato: FormatoDaPagina };

/** O nome acessível de cada folha (a lista de miniaturas e o "1 de 11"). */
export function nomeDaFolha(pagina: PaginaDoRelatorioCompleto): string {
  switch (pagina.tipo) {
    case "capa": return "Capa";
    case "resumo": return "Resumo";
    case "entradas": return "Entradas";
    case "saidas": return "Saídas";
    case "pendencias": return "A receber e a pagar";
    case "lancamentos": return "Lançamentos";
  }
}

/** "1 a 31 de dezembro de 2026" para o subtítulo do resumo. */
function periodoPorExtenso(de: string, ate: string): string {
  const MESES = ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"];
  const parte = (d: string) => `${Number(d.slice(8, 10))} de ${MESES[Number(d.slice(5, 7)) - 1]} de ${d.slice(0, 4)}`;
  if (de.slice(0, 7) === ate.slice(0, 7)) return `${Number(de.slice(8, 10))} a ${parte(ate)}`;
  return `${parte(de)} a ${parte(ate)}`;
}

function geradoEm(instante: string): string {
  const d = new Date(new Date(instante).getTime() - 4 * 60 * 60 * 1000).toISOString().slice(0, 10);
  return `${d.slice(8, 10)}/${d.slice(5, 7)}/${d.slice(0, 4)}`;
}

function Logo({ cor }: { cor: "verde" | "branco" }) {
  return <img className={estilos.logo} src={`/brand/logo-${cor}.svg`} alt="Plugga" />;
}

function Cabecalho({ titulo, apoio }: { titulo: string; apoio: string }) {
  return <header className={estilos.cabecalho}>
    <div><h2>{titulo}</h2><p>{apoio}</p></div>
    <Logo cor="verde" />
  </header>;
}

function Rodape({ contexto }: { contexto: ContextoDaFolha }) {
  return <footer className={estilos.rodape}><span>{contexto.nome} · {contexto.empresas}</span><b>{contexto.numero} de {contexto.total}</b></footer>;
}

/** Uma folha do relatório completo, desenhada como a do PDF (Figma 07P e 07Q): o mesmo conteúdo na tela de folhear e no arquivo. */
export function Folha({ pagina, contexto }: { pagina: PaginaDoRelatorioCompleto; contexto: ContextoDaFolha }) {
  switch (pagina.tipo) {
    case "capa": return <Capa pagina={pagina} contexto={contexto} />;
    case "resumo": return <Resumo pagina={pagina} contexto={contexto} />;
    case "entradas":
    case "saidas": return <Lado pagina={pagina} contexto={contexto} />;
    case "pendencias": return <Pendencias pagina={pagina} contexto={contexto} />;
    case "lancamentos": return <Lancamentos pagina={pagina} contexto={contexto} />;
  }
}

// ---------------------------------------------------------------- capa

function Capa({ pagina, contexto }: { pagina: PaginaDaCapa; contexto: ContextoDaFolha }) {
  const negativo = pagina.resultado !== null && c(pagina.resultado) < 0;
  return <article className={`${estilos.folha} ${estilos.capa}`} data-formato={contexto.formato} aria-label="Capa">
    <div className={estilos.topoDaCapa}><Logo cor="branco" /><span>Relatório financeiro</span></div>
    <div className={estilos.tituloDaCapa}>
      <p>{pagina.subtitulo}</p>
      <h1>{pagina.titulo}</h1>
      <ul className={estilos.dadosDaCapa}>
        <li><CalendarDays size={16} {...ICONE} />{periodoDoCabecalhoCapa(pagina.periodo.de, pagina.periodo.ate)}</li>
        <li><Building2 size={16} {...ICONE} />{pagina.empresas}</li>
        {pagina.autor ? <li><User size={16} {...ICONE} />{pagina.autor}</li> : null}
        <li><Clock size={16} {...ICONE} />Gerado em {geradoEm(pagina.geradoEm)}</li>
      </ul>
    </div>
    <dl className={estilos.numerosDaCapa}>
      {pagina.resultado !== null ? <div className={estilos.principalDaCapa}><dt>Resultado</dt><dd data-negativo={negativo ? "true" : undefined}>{reaisInteiros(c(pagina.resultado))}</dd></div> : null}
      {pagina.entradas !== null ? <div><dt>Entradas</dt><dd>{reaisInteiros(c(pagina.entradas))}</dd></div> : null}
      {pagina.saidas !== null ? <div><dt>Saídas</dt><dd>{reaisInteiros(c(pagina.saidas))}</dd></div> : null}
      {pagina.margem !== null ? <div><dt>Margem</dt><dd>{pagina.margem.replace(".", ",").replace("-", "−")}%</dd></div> : null}
    </dl>
  </article>;
}

function periodoDoCabecalhoCapa(de: string, ate: string): string {
  const mesmo = de.slice(0, 7) === ate.slice(0, 7);
  return mesmo ? `${Number(de.slice(8, 10))} a ${diaEMesCurto(ate)} ${ate.slice(0, 4)}` : `${diaEMesCurto(de)} ${de.slice(0, 4)} a ${diaEMesCurto(ate)} ${ate.slice(0, 4)}`;
}

// ---------------------------------------------------------------- resumo

function Resumo({ pagina, contexto }: { pagina: PaginaDoResumo; contexto: ContextoDaFolha }) {
  const fluxo = fluxoDoContrato(pagina.fluxo);
  const frase = pagina.entradas !== null && pagina.saidas !== null ? fraseDaMargem(c(pagina.entradas), c(pagina.saidas)) : null;
  const doisLados = pagina.entradas !== null && pagina.saidas !== null;
  const principal = pagina.resultado !== null ? c(pagina.resultado) : pagina.entradas !== null ? c(pagina.entradas) : pagina.saidas !== null ? c(pagina.saidas) : 0;
  const rotulo = doisLados ? "Resultado" : pagina.entradas !== null ? "Entradas" : "Saídas";
  const partes = pagina.partes;
  const totalDasPartes = partes.reduce((s, p) => s + c(p.total), 0);
  return <article className={estilos.folha} data-formato={contexto.formato} aria-label="Resumo">
    <Cabecalho titulo="Resumo do período" apoio={`${periodoPorExtenso(pagina.periodo.de, pagina.periodo.ate)}, ${TEXTO_DA_BASE[pagina.base].replace("Pelo ", "pelo ").replace("Pela ", "pela ")}`} />
    <section className={`${estilos.faixa} ${estilos.faixaDoResumo}`}>
      <div className={estilos.faixaPrincipal}><span>{rotulo}</span><strong data-negativo={principal < 0 ? "true" : undefined}>{reaisInteiros(principal)}</strong></div>
      {frase ? <p className={estilos.frase}>{frase}</p> : null}
      {doisLados ? <>
        <div className={estilos.faixaNumero}><span>Entradas</span><strong>{reaisInteiros(c(pagina.entradas!))}</strong></div>
        <div className={estilos.faixaNumero}><span>Saídas</span><strong>{reaisInteiros(c(pagina.saidas!))}</strong></div>
        {pagina.margem !== null ? <div className={`${estilos.faixaNumero} ${estilos.soNoA4}`}><span>Margem</span><strong>{pagina.margem.replace(".", ",").replace("-", "−")}%</strong></div> : null}
      </> : null}
    </section>
    {fluxo ? <section className={estilos.fluxo}>
      <div className={estilos.titulosDoFluxo}><h3>De onde veio</h3><h3>Para onde foi</h3></div>
      <FluxoDoDinheiroGrafico fluxo={fluxo} altura={contexto.formato === "a4" ? 420 : 330} />
    </section> : <section className={estilos.cartao}>
      <h3>Por {pagina.agrupamento === "categorias" ? "categoria" : "grupo"}</h3>
      <ListaDePartes partes={partes} total={totalDasPartes} cores={pagina.entradas !== null ? CORES_DAS_ENTRADAS : CORES_DAS_SAIDAS} />
    </section>}
    <Rodape contexto={contexto} />
  </article>;
}

// ---------------------------------------------------------------- entradas e saídas

function ListaDePartes({ partes, total, cores }: { partes: readonly ParteDoFluxo[]; total: number; cores: readonly string[] }) {
  return <ul className={estilos.partes}>
    {partes.map((p, i) => <li key={p.chave}>
      <div><span title={p.nome}>{p.nome}</span><em>{percentualTexto(c(p.total), total)}</em><b>{reaisInteiros(c(p.total))}</b></div>
      <span className={estilos.trilho}><span style={{ width: `${total > 0 ? (c(p.total) / total) * 100 : 0}%`, background: cores[Math.min(i, cores.length - 1)] }} /></span>
    </li>)}
  </ul>;
}

function subDoLancamento(l: LancamentoDoCompleto): string {
  const base = l.favorecido ?? l.categoria ?? l.codigo;
  return `${base} · ${l.situacao === "realizada" ? diaEMesCurto(l.dia) : `vence em ${diaEMesCurto(l.vencimento ?? l.dia)}`}`;
}

function Lado({ pagina, contexto }: { pagina: PaginaDoLado; contexto: ContextoDaFolha }) {
  const entradas = pagina.tipo === "entradas";
  const total = c(pagina.total);
  const cores = entradas ? CORES_DAS_ENTRADAS : CORES_DAS_SAIDAS;
  const colunas = pagina.serie ? colunasDaSerie(pagina.serie.pontos, entradas ? "entradas" : "saidas") : null;
  const anel: ParteDoGrafico[] = pagina.anel.map((p) => ({ chave: p.chave, rotulo: p.nome, valor: c(p.total) }));
  const maior = pagina.anel[0];
  const situacoes = [
    { chave: "r", rotulo: entradas ? "Recebido" : "Pago", valor: c(pagina.realizado) },
    { chave: "a", rotulo: "A vencer", valor: c(pagina.aVencer) },
    { chave: "v", rotulo: "Vencido", valor: c(pagina.vencido) },
  ];
  const cor = CORES_DA_SITUACAO.lado[entradas ? "entradas" : "saidas"];
  const unidade = pagina.unidade === "categoria" ? "categoria" : pagina.agrupamento === "categorias" ? "categoria" : pagina.agrupamento === "periodo" ? "período" : pagina.agrupamento;
  return <article className={estilos.folha} data-formato={contexto.formato} aria-label={entradas ? "Entradas" : "Saídas"}>
    <Cabecalho titulo={entradas ? "Entradas" : "Saídas"} apoio={`${pagina.quantidade} lançamentos em ${pagina.quantidadeDePartes} ${pagina.quantidadeDePartes === 1 ? unidade : pluralDaUnidade(unidade)}`} />
    <div className={`${estilos.duplo} ${estilos.primeiro}`}>
      <section className={`${estilos.faixa} ${estilos.faixaDoLado}`}>
        <span>{entradas ? "Total de entradas" : "Total de saídas"}</span>
        <strong>{reaisInteiros(total)}</strong>
        <div className={estilos.empilhada} role="img" aria-label={situacoes.map((s) => `${s.rotulo} ${reaisInteiros(s.valor)}`).join(", ")}>
          {situacoes.map((s, i) => s.valor > 0 ? <i key={s.chave} style={{ flexGrow: s.valor, background: cor[i] }} /> : null)}
        </div>
        <dl className={estilos.situacoes}>{situacoes.map((s, i) => <div key={s.chave}><dt><i style={{ background: cor[i] }} />{s.rotulo}</dt><dd>{reaisInteiros(s.valor)}</dd></div>)}</dl>
      </section>
      <section className={estilos.cartao}>
        {entradas
          ? colunas && pagina.serie ? <><h3>{TITULO_DA_JANELA[pagina.serie.janela]}</h3><ColunasPorJanela colunas={colunas} rotulo={TITULO_DA_JANELA[pagina.serie.janela]} /></> : <p className={estilos.vazio}>Sem movimento por semana.</p>
          : <div className={estilos.anelDaFolha}>
            <MeioCirculo partes={anel} total={total} legendaDoTotal="em saídas" cores={cores} />
            {maior ? <p><strong>{Math.round(Number(maior.percentual))}%</strong>foi para {maior.nome.toLocaleLowerCase("pt-BR")}, o maior gasto do período.</p> : null}
          </div>}
      </section>
    </div>
    <div className={estilos.duplo}>
      <section className={estilos.cartao}><h3>Por {unidade}</h3><ListaDePartes partes={pagina.partes} total={total} cores={cores} /></section>
      <section className={estilos.cartao}>
        <h3>{entradas ? "Maiores entradas" : "Maiores saídas"}</h3>
        {pagina.maiores.length === 0 ? <p className={estilos.vazio}>Sem lançamentos para listar.</p> : <ol className={estilos.maiores}>
          {pagina.maiores.map((l, i) => <li key={`${l.codigo}-${i}`}><span>{i + 1}</span><div><strong title={l.descricao}>{l.descricao}</strong><small>{subDoLancamento(l)}</small></div><b>{reaisInteiros(c(l.valor))}</b></li>)}
        </ol>}
      </section>
    </div>
    <Rodape contexto={contexto} />
  </article>;
}

const PLURAL: Record<string, string> = { categoria: "categorias", fornecedor: "fornecedores", cliente: "clientes", projeto: "projetos", período: "períodos", atraso: "faixas", grupo: "grupos" };
const pluralDaUnidade = (unidade: string): string => PLURAL[unidade] ?? `${unidade}s`;

// ---------------------------------------------------------------- o que falta receber e pagar

function textoDoVencimento(item: ItemPendente, hoje: string): { texto: string; vencido: boolean } {
  if (item.situacao === "vencida") return { texto: item.vencimento ? `venceu em ${diaEMesCurto(item.vencimento)}` : "vencida", vencido: true };
  if (!item.vencimento) return { texto: "em aberto", vencido: false };
  return { texto: item.vencimento === hoje ? "vence hoje" : `vence em ${diaEMesCurto(item.vencimento)}`, vencido: false };
}

function CartaoPendente({ lado, titulo, dados, hoje }: { lado: "receber" | "pagar"; titulo: string; dados: LadoPendente; hoje: string }) {
  const Icone = lado === "receber" ? ArrowDown : ArrowUp;
  const cor = CORES_DA_SITUACAO.lado[lado === "receber" ? "entradas" : "saidas"];
  const partes = [{ chave: "a", rotulo: "A vencer", valor: c(dados.aVencer), cor: cor[1] }, { chave: "v", rotulo: "Vencido", valor: c(dados.vencido), cor: cor[2] }];
  return <section className={estilos.cartaoPendente}>
    <div className={estilos.totalPendente}><span className={estilos.iconePendente} data-lado={lado}><Icone size={18} {...ICONE} /></span><div><span>{titulo}</span><strong>{reaisInteiros(c(dados.total))}</strong></div></div>
    <div className={estilos.empilhada}>{partes.map((p) => p.valor > 0 ? <i key={p.chave} style={{ flexGrow: p.valor, background: p.cor }} /> : null)}</div>
    <dl className={estilos.situacoes}>{partes.map((p) => <div key={p.chave}><dt><i style={{ background: p.cor }} />{p.rotulo}</dt><dd>{reaisInteiros(p.valor)}</dd></div>)}</dl>
    <ul className={estilos.pendentes}>
      {dados.itens.map((item) => { const v = textoDoVencimento(item, hoje); return <li key={item.codigo}>
        <div><strong title={item.descricao}>{item.descricao}</strong><small data-vencido={v.vencido ? "true" : undefined}>{v.texto}</small></div>
        <b>{reaisInteiros(c(item.valor))}</b>
      </li>; })}
    </ul>
  </section>;
}

function Pendencias({ pagina, contexto }: { pagina: PaginaDasPendencias; contexto: ContextoDaFolha }) {
  const f = pagina.fechamento;
  return <article className={estilos.folha} data-formato={contexto.formato} aria-label="A receber e a pagar">
    <Cabecalho titulo="O que falta receber e pagar" apoio={`Situação em ${Number(pagina.hoje.slice(8, 10))} de ${["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"][Number(pagina.hoje.slice(5, 7)) - 1]} de ${pagina.hoje.slice(0, 4)}`} />
    {pagina.aReceber === null && pagina.aPagar === null ? <p className={estilos.vazio}>Nada em aberto neste relatório.</p> : <div className={estilos.duplo}>
      {pagina.aReceber ? <CartaoPendente lado="receber" titulo="A receber" dados={pagina.aReceber} hoje={pagina.hoje} /> : null}
      {pagina.aPagar ? <CartaoPendente lado="pagar" titulo="A pagar" dados={pagina.aPagar} hoje={pagina.hoje} /> : null}
    </div>}
    {f ? <section className={`${estilos.faixa} ${estilos.fechamento}`}>
      <div><span>Já realizado</span><strong data-negativo={c(f.jaRealizado) < 0 ? "true" : undefined}>{reaisInteiros(c(f.jaRealizado))}</strong></div>
      <div><span>+ A receber</span><strong>{reaisInteiros(c(f.aReceber))}</strong></div>
      <div><span>− A pagar</span><strong>{reaisInteiros(c(f.aPagar))}</strong></div>
      <div className={estilos.previsto}><span>Resultado previsto</span><strong data-negativo={c(f.previsto) < 0 ? "true" : undefined}>{reaisInteiros(c(f.previsto))}</strong></div>
    </section> : null}
    <Rodape contexto={contexto} />
  </article>;
}

// ---------------------------------------------------------------- lançamentos

const TEXTO_DA_SITUACAO = { entrada: { realizada: "Recebido", aberta: "A receber", vencida: "Vencido" }, saida: { realizada: "Pago", aberta: "A pagar", vencida: "Vencido" } } as const;

function Lancamentos({ pagina, contexto }: { pagina: PaginaDosLancamentos; contexto: ContextoDaFolha }) {
  return <article className={estilos.folha} data-formato={contexto.formato} aria-label="Lançamentos">
    <Cabecalho titulo="Lançamentos" apoio={`${pagina.total} lançamentos, do mais recente ao mais antigo`} />
    {pagina.linhas.length === 0 ? <p className={estilos.vazio}>Nenhum lançamento neste relatório.</p> : <table className={estilos.tabela}>
      <thead><tr><th>Data</th><th>Lançamento</th><th>{contexto.formato === "a4" ? "Categoria e empresa" : "Categoria"}</th>{contexto.formato === "a4" ? null : <th>Empresa</th>}<th>Situação</th><th className={estilos.direita}>Valor</th></tr></thead>
      <tbody>{pagina.linhas.map((l) => <tr key={l.codigo}>
        <td>{diaEMesCurto(l.dia)}</td>
        <td><strong title={l.descricao}>{l.descricao}</strong></td>
        <td>{contexto.formato === "a4" ? `${l.categoria ?? "Sem categoria"} · ${EMPRESA_CURTA[l.empresa]}` : (l.categoria ?? "Sem categoria")}</td>
        {contexto.formato === "a4" ? null : <td>{EMPRESA_CURTA[l.empresa]}</td>}
        <td data-vencida={l.situacao === "vencida" ? "true" : undefined}>{TEXTO_DA_SITUACAO[l.tipo][l.situacao]}</td>
        <td className={estilos.direita}>{l.tipo === "saida" ? "− " : ""}{reaisInteiros(c(l.valor))}</td>
      </tr>)}</tbody>
    </table>}
    {pagina.aviso ? <p className={estilos.aviso}>{pagina.aviso}</p> : null}
    <Rodape contexto={contexto} />
  </article>;
}
