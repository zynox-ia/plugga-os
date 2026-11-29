import { ArrowDownToLine, ArrowRight, ArrowUpFromLine, Boxes, Building2, CalendarDays, ClipboardList, Clock, HardHat, Scale, ShoppingCart, TriangleAlert, Wallet } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";

import { ROTULO_DA_EMPRESA } from "../../lib/compras";
import {
  anelDoOrcamento,
  dataCurta,
  etapaDaCompra,
  iniciais,
  notasDoResumo,
  reais,
  reaisNaNota,
  resumoDoProjeto,
  ROTULO_DA_CLASSE,
  totalDaSaidaDoEstoque,
  usoDoMaterial,
  vencimentosDoProjeto,
  type Projeto,
  type VencimentoDoProjeto,
} from "../../lib/prototipo-centro-de-custo";
import { iconeDoProjeto, NotaEmLinhas, SeloDaSituacao } from "./centro-de-custo-partes";
import { AvatarDoCliente, IconeDoMaterial } from "./ilustracoes-do-projeto";
import { MiniEtapas, ROTA_DA_ORIGEM, type TelasDeOrigem } from "./registros-do-projeto";
import styles from "./visao-geral-do-projeto.module.css";

/**
 * A Visão geral da ficha do projeto (PLU-362): o resumo em bento (o Resultado em destaque, com a balança do
 * recebido e do gasto; Recebido e Gasto simétricos, cada um tingido de leve na cor do seu sentido; o Orçamento
 * num anel), os vencimentos em espelho (a receber × a pagar), o cartão do cliente com os outros projetos dele e
 * os resumos de Material e Compras em listas com fio. Uma família de cartão só; a diferença vem do ícone e da
 * cor de acento. A ficha em modal e a página inteira usam a mesma.
 */

export type LadoDaFicha = "entradas" | "saidas" | "material" | "compras";

/** Leva ao lado completo: na ficha, troca a aba; na página, rola até a seção. */
function VerTodos({ lado, rotulo, aoVerTodos }: { lado: LadoDaFicha; rotulo: string; aoVerTodos?: ((lado: LadoDaFicha) => void) | undefined }) {
  const conteudo = <>{rotulo}<ArrowRight size={14} aria-hidden="true" /></>;
  if (aoVerTodos) return <button type="button" className={styles.verTodos} onClick={() => aoVerTodos(lado)}>{conteudo}</button>;
  return <a href={`#${lado}`} className={styles.verTodos}>{conteudo}</a>;
}

export function ResumoDoProjeto({ projeto: p }: { projeto: Projeto }) {
  const r = resumoDoProjeto(p);
  const notas = notasDoResumo(r);
  const anel = anelDoOrcamento(r);
  const maior = Math.max(r.recebido, r.gasto, 1);
  return <div className={`${styles.bento} ${anel ? "" : styles.semOrcamento}`} role="group" aria-label={`Resumo do centro de custo de ${p.nome}`}>
    <div className={`${styles.card} ${styles.resultado}`}>
      <span className={styles.rotulo}><span className={styles.marca} aria-hidden="true"><Scale size={16} /></span>Resultado</span>
      <strong className={`${styles.valor} ${r.resultado < 0 ? styles.negativo : ""}`}>{reais(r.resultado)}</strong>
      <span className={styles.nota}><NotaEmLinhas linhas={notas.resultado} /></span>
      <span className={styles.balanca} role="img" aria-label={`Recebido ${reais(r.recebido)}; gasto ${reais(r.gasto)}`}>
        <span aria-hidden="true">Recebido</span><span className={styles.trilho} aria-hidden="true">{r.recebido ? <i className={styles.barraRecebido} style={{ inlineSize: `${(r.recebido / maior) * 100}%` }} /> : null}</span><b aria-hidden="true">{reaisNaNota(r.recebido)}</b>
        <span aria-hidden="true">Gasto</span><span className={styles.trilho} aria-hidden="true">{r.gasto ? <i className={styles.barraGasto} style={{ inlineSize: `${(r.gasto / maior) * 100}%` }} /> : null}</span><b aria-hidden="true">{reaisNaNota(r.gasto)}</b>
      </span>
    </div>
    <div className={`${styles.card} ${styles.recebido}`}>
      <span className={styles.rotulo}><span className={styles.marca} aria-hidden="true"><ArrowDownToLine size={16} /></span>Recebido</span>
      <strong className={styles.valor}>{reais(r.recebido)}</strong>
      <span className={styles.nota}><NotaEmLinhas linhas={notas.recebido} /></span>
    </div>
    <div className={`${styles.card} ${styles.gasto}`}>
      <span className={styles.rotulo}><span className={styles.marca} aria-hidden="true"><ArrowUpFromLine size={16} /></span>Gasto</span>
      <strong className={styles.valor}>{reais(r.gasto)}</strong>
      <span className={styles.nota}><NotaEmLinhas linhas={notas.gasto} /></span>
    </div>
    {anel && r.orcamento ? <div className={`${styles.card} ${styles.orcamento} ${styles[`anel_${anel.tom}`]}`}>
      <span className={styles.anel} role="img" aria-label={`Orçamento ${r.orcamento.percentual}% consumido`}>
        <svg viewBox="0 0 92 92" aria-hidden="true">
          <circle className={styles.anelTrilho} cx="46" cy="46" r="38" pathLength="100" />
          {anel.comprometido > 0 ? <circle className={styles.anelAPagar} cx="46" cy="46" r="38" pathLength="100" style={{ strokeDasharray: `${anel.comprometido} 100` }} /> : null}
          {anel.saiu > 0 ? <circle className={styles.anelSaiu} cx="46" cy="46" r="38" pathLength="100" style={{ strokeDasharray: `${anel.saiu} 100` }} /> : null}
        </svg>
        <strong aria-hidden="true">{r.orcamento.percentual}%</strong>
      </span>
      <span className={styles.orcamentoTexto}>
        <span className={styles.orcamentoTopo}><span><Wallet size={14} aria-hidden="true" />Orçamento consumido</span><small>{reais(r.orcamento.valor)}</small></span>
        <span className={styles.legenda}>
          <span className={styles.legSaiu}>Já saiu<b>{reaisNaNota(r.gasto)}</b></span>
          <span className={styles.legAPagar}>A pagar<b>{reaisNaNota(r.aPagar)}</b></span>
          {r.orcamento.estourou
            ? <span className={styles.legAcima}>Acima<b>{reaisNaNota(r.comprometido - r.orcamento.valor)}</b></span>
            : <span className={styles.legLivre}>Livre<b>{reaisNaNota(anel.livre)}</b></span>}
        </span>
      </span>
    </div> : null}
  </div>;
}

const MESES = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];

function LinhaDoVencimento({ v }: { v: VencimentoDoProjeto }) {
  const [, mes, dia] = v.vencimento.split("-");
  return <li className={styles.vencimento}>
    <span className={styles.canhoto} aria-hidden="true"><b>{dia}</b><small>{MESES[Number(mes) - 1]}</small></span>
    <span className={styles.texto}><strong>{v.descricao}</strong><small>{v.nova ? "Nova" : v.codigo} · {dataCurta(v.vencimento)}</small></span>
    <span className={styles.lado}>
      <strong>{v.tipo === "entrada" ? "+" : "−"} {reais(v.valor)}</strong>
      <span className={`${styles.prazo} ${v.tom === "perigo" ? styles.prazoVencido : v.tom === "alerta" ? styles.prazoHoje : ""}`}>{v.tom === "perigo" ? <TriangleAlert size={11} aria-hidden="true" /> : <Clock size={11} aria-hidden="true" />}{v.prazo}</span>
    </span>
  </li>;
}

/** O que falta receber e pagar, em espelho: a receber à esquerda (azul), a pagar à direita (vermelho). */
export function VencimentosEmEspelho({ projeto: p, hoje }: { projeto: Projeto; hoje: string }) {
  const itens = vencimentosDoProjeto(p, hoje);
  const lados = [
    { tipo: "entrada" as const, titulo: "A receber", icone: <ArrowDownToLine size={15} />, vazio: "Nada a receber.", classe: styles.ladoEntrada },
    { tipo: "saida" as const, titulo: "A pagar", icone: <ArrowUpFromLine size={15} />, vazio: "Nada a pagar.", classe: styles.ladoSaida },
  ];
  return <div className={styles.espelho}>{lados.map((l) => {
    const doLado = itens.filter((v) => v.tipo === l.tipo);
    return <section key={l.tipo} className={`${styles.bloco} ${styles.ladoDoEspelho} ${l.classe}`} aria-label={`${l.titulo}: próximos vencimentos`}>
      <h3 className={styles.cabecalho}><span className={styles.marca} aria-hidden="true">{l.icone}</span>{l.titulo}{doLado.length ? <span className={styles.totalDoBloco}>{reaisNaNota(doLado.reduce((s, v) => s + v.valor, 0))}</span> : null}</h3>
      {doLado.length ? <ul className={styles.linhas}>{doLado.map((v) => <LinhaDoVencimento key={v.id} v={v} />)}</ul> : <p className={styles.nada}>{l.vazio}</p>}
    </section>;
  })}</div>;
}

/** O cliente em cartão de visita (o avatar para identificar, os outros projetos dele) e os dados do projeto. */
export function CartaoDoCliente({ projeto: p, outros, abre, hrefDe }: { projeto: Projeto; outros: readonly Projeto[]; abre: TelasDeOrigem; hrefDe: (id: string) => string }) {
  const r = resumoDoProjeto(p);
  const quantos = outros.length + 1;
  return <section className={`${styles.bloco} ${styles.visita}`} aria-label="Cliente e dados do projeto">
    <div className={styles.cliente}>
      <div className={styles.clienteTopo}>
        <AvatarDoCliente cliente={p.cliente} tamanho={48} className={styles.avatar} />
        <span className={styles.clienteNome}>
          {abre.clientes ? <Link href={ROTA_DA_ORIGEM.clientes.href} title={`Abrir ${p.cliente.nome} em Clientes`}>{p.cliente.nome}</Link> : <strong>{p.cliente.nome}</strong>}
          <small>Cliente · {quantos === 1 ? "1 projeto" : `${quantos} projetos`}</small>
        </span>
      </div>
      {outros.length ? <ul className={styles.outros} aria-label={`Outros projetos de ${p.cliente.nome}`}>{outros.map((o) => {
        const ro = resumoDoProjeto(o);
        const Icone = iconeDoProjeto(o);
        return <li key={o.id}><Link href={hrefDe(o.id)} scroll={false} className={styles.outro}>
          <span className={styles.marca} aria-hidden="true"><Icone size={15} /></span>
          <span className={styles.outroTexto}><strong>{o.nome}</strong><SeloDaSituacao situacao={o.situacao} pequeno /></span>
          <span className={`${styles.outroResultado} ${ro.resultado < 0 ? styles.negativo : ""}`}>{reaisNaNota(ro.resultado)}</span>
        </Link></li>;
      })}</ul> : null}
    </div>
    <div className={styles.dadosCol}><dl className={styles.dados}>
      <div><dt><Building2 size={13} aria-hidden="true" />Empresa</dt><dd><span className={`${styles.empresa} ${p.empresa === "waze" ? styles.waze : ""}`}>{ROTULO_DA_EMPRESA[p.empresa]}</span></dd></div>
      <div><dt><ClipboardList size={13} aria-hidden="true" />Tipo</dt><dd>{ROTULO_DA_CLASSE[p.classe]}</dd></div>
      <div><dt><CalendarDays size={13} aria-hidden="true" />Início</dt><dd>{p.inicio ? dataCurta(p.inicio) : "—"}</dd></div>
      <div><dt><HardHat size={13} aria-hidden="true" />Responsável</dt><dd>{p.responsavel ? <span className={styles.responsavel}><span className={styles.iniciais} aria-hidden="true">{iniciais(p.responsavel)}</span><span className={styles.nomeResponsavel}>{p.responsavel}</span></span> : "—"}</dd></div>
      <div><dt><Wallet size={13} aria-hidden="true" />Orçamento</dt><dd>{p.orcamento ? reais(p.orcamento) : "Sem orçamento"}</dd></div>
      <div><dt><Scale size={13} aria-hidden="true" />Resultado previsto</dt><dd className={r.resultadoPrevisto < 0 ? styles.negativo : undefined}>{reais(r.resultadoPrevisto)}</dd></div>
    </dl>
    {abre.projetos ? <p className={styles.cadastro}><Link href={ROTA_DA_ORIGEM.projetos.href}>Cadastro em Projetos</Link></p> : null}</div>
  </section>;
}

const LINHAS_NO_RESUMO = 3;

function Bloco({ titulo, icone, total, contagem, children }: { titulo: string; icone: ReactNode; total: string; contagem: string; children: ReactNode }) {
  return <section className={styles.bloco} aria-label={titulo}>
    <h3 className={styles.cabecalho}><span className={styles.marca} aria-hidden="true">{icone}</span>{titulo}<span className={styles.totalDoBloco}>{total}<small>{contagem}</small></span></h3>
    {children}
  </section>;
}

/** Os itens de maior custo do material do estoque: ícone do tipo, quantidade × custo, a barra fina do que já saiu e o total. */
export function MaterialEmResumo({ projeto: p, aoVerTodos }: { projeto: Projeto; aoVerTodos?: ((lado: LadoDaFicha) => void) | undefined }) {
  const r = resumoDoProjeto(p);
  const itens = [...p.material].sort((a, b) => totalDaSaidaDoEstoque(b) - totalDaSaidaDoEstoque(a)).slice(0, LINHAS_NO_RESUMO);
  return <Bloco titulo="Material do estoque" icone={<Boxes size={15} />} total={reais(r.material)} contagem={p.material.length === 1 ? "1 item" : `${p.material.length} itens`}>
    <ul className={styles.linhas}>{itens.map((m) => {
      const uso = usoDoMaterial(m, r.material);
      return <li key={m.id} className={styles.item}>
        <span className={styles.marcaPequena} aria-hidden="true"><IconeDoMaterial nome={m.nome} size={14} /></span>
        <span className={styles.texto}><strong>{m.nome}</strong><small>{m.quantidade.toLocaleString("pt-BR")} {m.unidade} × {reais(m.custoUnitario)}</small></span>
        <span className={styles.lado}><strong>{reais(totalDaSaidaDoEstoque(m))}</strong><span className={styles.uso} role="img" aria-label={`${uso.percentual}% ${uso.texto}`}><i style={{ inlineSize: `${uso.barra}%` }} /></span></span>
      </li>;
    })}</ul>
    <VerTodos lado="material" rotulo={`Ver todos (${p.material.length})`} aoVerTodos={aoVerTodos} />
  </Bloco>;
}

/** Os pedidos de compra do projeto: cada um numa linha, com a etapa em texto e o mini-progresso das 7 etapas. */
export function ComprasEmResumo({ projeto: p, aoVerTodos }: { projeto: Projeto; aoVerTodos?: ((lado: LadoDaFicha) => void) | undefined }) {
  const total = p.compras.reduce((s, c) => s + (c.valor ?? 0), 0);
  return <Bloco titulo="Compras" icone={<ShoppingCart size={15} />} total={reais(total)} contagem={p.compras.length === 1 ? "1 pedido" : `${p.compras.length} pedidos`}>
    <ul className={styles.linhas}>{p.compras.slice(0, LINHAS_NO_RESUMO).map((c) => {
      const e = etapaDaCompra(c);
      return <li key={c.id} className={styles.item}>
        <span className={styles.marcaPequena} aria-hidden="true"><IconeDoMaterial nome={c.titulo} size={14} /></span>
        <span className={styles.texto}><strong>{c.titulo}</strong><small>{c.codigo} · {e.rotulo}</small></span>
        <span className={styles.lado}><strong>{c.valor === null ? "—" : reais(c.valor)}</strong><MiniEtapas compra={c} /></span>
      </li>;
    })}</ul>
    <VerTodos lado="compras" rotulo={`Ver todos (${p.compras.length})`} aoVerTodos={aoVerTodos} />
  </Bloco>;
}

export function VazioDoProjeto() {
  return <section className={`${styles.bloco} ${styles.vazio}`} aria-label="Centro de custo vazio">
    <span className={styles.marca} aria-hidden="true"><ClipboardList size={16} /></span>
    <h3>Nada vinculado a este projeto ainda</h3>
  </section>;
}

export function VisaoGeralDoProjeto({ projeto: p, outros, abre, hrefDe, hoje, vazio, aoVerTodos }: {
  projeto: Projeto; outros: readonly Projeto[]; abre: TelasDeOrigem; hrefDe: (id: string) => string; hoje: string; vazio: boolean;
  aoVerTodos?: (lado: LadoDaFicha) => void;
}) {
  const temMaterial = p.material.length > 0;
  const temCompras = p.compras.length > 0;
  return <div className={styles.visao}>
    <ResumoDoProjeto projeto={p} />
    {vazio ? <VazioDoProjeto /> : <VencimentosEmEspelho projeto={p} hoje={hoje} />}
    <CartaoDoCliente projeto={p} outros={outros} abre={abre} hrefDe={hrefDe} />
    {temMaterial || temCompras ? <div className={`${styles.dupla} ${temMaterial && temCompras ? "" : styles.dupla1}`}>
      {temMaterial ? <MaterialEmResumo projeto={p} aoVerTodos={aoVerTodos} /> : null}
      {temCompras ? <ComprasEmResumo projeto={p} aoVerTodos={aoVerTodos} /> : null}
    </div> : null}
  </div>;
}
