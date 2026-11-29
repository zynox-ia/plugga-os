import { ArrowDownToLine, ArrowRight, ArrowUpFromLine, Boxes, Building2, CalendarDays, ClipboardList, Clock, HardHat, Scale, ShoppingCart, TriangleAlert, Wallet } from "lucide-react";
import Link from "next/link";
import type { CSSProperties, ReactNode } from "react";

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
  vencimentosDoProjeto,
  type Projeto,
  type VencimentoDoProjeto,
} from "../../lib/prototipo-centro-de-custo";
import { NotaEmLinhas, SeloDaSituacao } from "./centro-de-custo-partes";
import { AvatarDoCliente, CarrinhoIsometrico, IlustracaoDoMaterial, IlustracaoDoTipo } from "./ilustracoes-do-projeto";
import { ROTA_DA_ORIGEM, type TelasDeOrigem } from "./registros-do-projeto";
import styles from "./visao-geral-do-projeto.module.css";

/**
 * A Visão geral da ficha do projeto (PLU-362, direção B): o resumo em bento (o Resultado em destaque, com a
 * balança do recebido e do gasto; o Recebido em azul cheio, o Gasto em vermelho dosado e o Orçamento num
 * anel), os vencimentos em espelho (a receber × a pagar), o cartão do cliente com os outros projetos dele, a
 * prateleira do material e o carrinho das compras. A ficha em modal e a página inteira usam a mesma.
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
  const negativo = r.resultado < 0;
  return <div className={`${styles.bento} ${anel ? "" : styles.semOrcamento}`} role="group" aria-label={`Resumo do centro de custo de ${p.nome}`}>
    <div className={`${styles.card} ${styles.resultado}`}>
      <span className={styles.rotulo}><span className={styles.marca} aria-hidden="true"><Scale size={18} /></span>Resultado</span>
      <strong className={styles.valor}>{reais(r.resultado)}</strong>
      <span className={styles.nota}><NotaEmLinhas linhas={notas.resultado} /></span>
      {negativo ? <span className={styles.prejuizo}><TriangleAlert size={12} aria-hidden="true" />gasto acima do recebido</span> : null}
      <span className={styles.balanca} role="img" aria-label={`Recebido ${reais(r.recebido)}; gasto ${reais(r.gasto)}`}>
        <span aria-hidden="true">Recebido</span><span className={styles.trilho} aria-hidden="true">{r.recebido ? <i className={styles.barraRecebido} style={{ inlineSize: `${(r.recebido / maior) * 100}%` }} /> : null}</span><b aria-hidden="true">{reaisNaNota(r.recebido)}</b>
        <span aria-hidden="true">Gasto</span><span className={styles.trilho} aria-hidden="true">{r.gasto ? <i className={styles.barraGasto} style={{ inlineSize: `${(r.gasto / maior) * 100}%` }} /> : null}</span><b aria-hidden="true">{reaisNaNota(r.gasto)}</b>
      </span>
    </div>
    <div className={`${styles.card} ${styles.recebido}`}>
      <ArrowDownToLine className={styles.fluxo} aria-hidden="true" />
      <span className={styles.rotulo}><span className={styles.marca} aria-hidden="true"><ArrowDownToLine size={18} /></span>Recebido</span>
      <strong className={styles.valor}>{reais(r.recebido)}</strong>
      <span className={styles.nota}><NotaEmLinhas linhas={notas.recebido} /></span>
    </div>
    <div className={`${styles.card} ${styles.gasto}`}>
      <ArrowUpFromLine className={styles.fluxo} aria-hidden="true" />
      <span className={styles.rotulo}><span className={styles.marca} aria-hidden="true"><ArrowUpFromLine size={18} /></span>Gasto</span>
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

function LinhaDoVencimento({ v }: { v: VencimentoDoProjeto }) {
  const [, mes, dia] = v.vencimento.split("-");
  const MES = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"][Number(mes) - 1];
  return <li className={styles.vencimento}>
    <span className={styles.canhoto} aria-hidden="true"><b>{dia}</b><small>{MES}</small></span>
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
    { tipo: "entrada" as const, titulo: "A receber", icone: <ArrowDownToLine size={16} aria-hidden="true" />, vazio: "Nada a receber.", classe: styles.ladoEntrada },
    { tipo: "saida" as const, titulo: "A pagar", icone: <ArrowUpFromLine size={16} aria-hidden="true" />, vazio: "Nada a pagar.", classe: styles.ladoSaida },
  ];
  return <div className={styles.espelho}>{lados.map((l) => {
    const doLado = itens.filter((v) => v.tipo === l.tipo);
    return <section key={l.tipo} className={`${styles.ladoDoEspelho} ${l.classe}`} aria-label={`${l.titulo}: próximos vencimentos`}>
      <h3>{l.icone}{l.titulo}{doLado.length ? <small>{reaisNaNota(doLado.reduce((s, v) => s + v.valor, 0))}</small> : null}</h3>
      {doLado.length ? <ul className={styles.razao}>{doLado.map((v) => <LinhaDoVencimento key={v.id} v={v} />)}</ul> : <p className={styles.nadaNoLado}>{l.vazio}</p>}
    </section>;
  })}</div>;
}

/** O cliente em cartão de visita (o avatar para identificar, os outros projetos dele) e os dados do projeto. */
export function CartaoDoCliente({ projeto: p, outros, abre, hrefDe }: { projeto: Projeto; outros: readonly Projeto[]; abre: TelasDeOrigem; hrefDe: (id: string) => string }) {
  const r = resumoDoProjeto(p);
  const quantos = outros.length + 1;
  return <section className={styles.visita} aria-label="Cliente e dados do projeto">
    <div className={styles.cliente}>
      <div className={styles.clienteTopo}>
        <AvatarDoCliente cliente={p.cliente} tamanho={56} className={styles.avatar} />
        <span className={styles.clienteNome}>
          {abre.clientes ? <Link href={ROTA_DA_ORIGEM.clientes.href} title={`Abrir ${p.cliente.nome} em Clientes`}>{p.cliente.nome}</Link> : <strong>{p.cliente.nome}</strong>}
          <small>Cliente · {quantos === 1 ? "1 projeto" : `${quantos} projetos`}</small>
        </span>
      </div>
      {outros.length ? <ul className={styles.outros} aria-label={`Outros projetos de ${p.cliente.nome}`}>{outros.map((o) => {
        const ro = resumoDoProjeto(o);
        return <li key={o.id}><Link href={hrefDe(o.id)} scroll={false} className={styles.outro}>
          <span className={styles.outroTipo} aria-hidden="true"><IlustracaoDoTipo projeto={o} /></span>
          <span className={styles.outroTexto}><strong>{o.nome}</strong><SeloDaSituacao situacao={o.situacao} pequeno /></span>
          <span className={`${styles.outroResultado} ${ro.resultado < 0 ? styles.negativo : ""}`}>{reaisNaNota(ro.resultado)}</span>
        </Link></li>;
      })}</ul> : null}
    </div>
    <dl className={styles.dados}>
      <div><dt><Building2 size={13} aria-hidden="true" />Empresa</dt><dd><span className={`${styles.empresa} ${p.empresa === "waze" ? styles.waze : ""}`}>{ROTULO_DA_EMPRESA[p.empresa]}</span></dd></div>
      <div><dt><ClipboardList size={13} aria-hidden="true" />Tipo</dt><dd>{ROTULO_DA_CLASSE[p.classe]}</dd></div>
      <div><dt><CalendarDays size={13} aria-hidden="true" />Início</dt><dd>{p.inicio ? dataCurta(p.inicio) : "—"}</dd></div>
      <div><dt><HardHat size={13} aria-hidden="true" />Responsável</dt><dd>{p.responsavel ? <><span className={styles.iniciais} aria-hidden="true">{iniciais(p.responsavel)}</span>{p.responsavel}</> : "—"}</dd></div>
      <div><dt><Wallet size={13} aria-hidden="true" />Orçamento</dt><dd>{p.orcamento ? reais(p.orcamento) : "Sem orçamento"}</dd></div>
      <div><dt><Scale size={13} aria-hidden="true" />Resultado previsto</dt><dd className={r.resultadoPrevisto < 0 ? styles.negativo : undefined}>{reais(r.resultadoPrevisto)}</dd></div>
    </dl>
    <p className={styles.cadastro}>{abre.projetos ? <>Cadastro em <Link href={ROTA_DA_ORIGEM.projetos.href}>Projetos, na Engenharia</Link></> : "Cadastro em Projetos, na Engenharia"}</p>
  </section>;
}

const LINHAS_NO_RESUMO = 4;

function Painel({ titulo, icone, classeDoIcone, total, contagem, children }: { titulo: string; icone: ReactNode; classeDoIcone: string | undefined; total: string; contagem: string; children: ReactNode }) {
  return <section className={styles.painel} aria-label={titulo}>
    <h3><span className={`${styles.marcaPequena} ${classeDoIcone}`} aria-hidden="true">{icone}</span>{titulo}<span className={styles.totalDoPainel}>{total}<small>{contagem}</small></span></h3>
    {children}
  </section>;
}

/** O material numa prateleira: os itens de maior custo em pé sobre a tábua, com a etiqueta da quantidade. */
export function PrateleiraDoMaterial({ projeto: p, aoVerTodos }: { projeto: Projeto; aoVerTodos?: ((lado: LadoDaFicha) => void) | undefined }) {
  const itens = [...p.material].sort((a, b) => totalDaSaidaDoEstoque(b) - totalDaSaidaDoEstoque(a)).slice(0, LINHAS_NO_RESUMO);
  return <Painel titulo="Material do estoque" icone={<Boxes size={15} />} classeDoIcone={styles.marcaMarinho} total={reais(resumoDoProjeto(p).material)} contagem={p.material.length === 1 ? "1 item" : `${p.material.length} itens`}>
    <ul className={styles.prateleira} style={{ "--colunas": LINHAS_NO_RESUMO } as CSSProperties}>{itens.map((m) => <li key={m.id}>
      <IlustracaoDoMaterial nome={m.nome} className={styles.peca} />
      <span className={styles.etiqueta}>{m.quantidade.toLocaleString("pt-BR")} {m.unidade}</span>
      <small>{m.nome}</small>
    </li>)}</ul>
    <VerTodos lado="material" rotulo={`Ver todos (${p.material.length})`} aoVerTodos={aoVerTodos} />
  </Painel>;
}

/** As compras ao lado do carrinho: cada pedido um ponto da trilha, cheio quando concluído. */
export function CarrinhoDasCompras({ projeto: p, aoVerTodos }: { projeto: Projeto; aoVerTodos?: ((lado: LadoDaFicha) => void) | undefined }) {
  const total = p.compras.reduce((s, c) => s + (c.valor ?? 0), 0);
  return <Painel titulo="Compras" icone={<ShoppingCart size={15} />} classeDoIcone={styles.marcaAzul} total={reais(total)} contagem={p.compras.length === 1 ? "1 pedido" : `${p.compras.length} pedidos`}>
    <div className={styles.carrinho}>
      <span className={styles.vitrineMini} aria-hidden="true"><CarrinhoIsometrico /><b>{p.compras.length}</b></span>
      <ul className={styles.trilha}>{p.compras.slice(0, LINHAS_NO_RESUMO).map((c) => {
        const e = etapaDaCompra(c);
        return <li key={c.id} className={e.concluida ? styles.trilhaFeita : e.posicao <= 3 ? styles.trilhaInicio : ""}>
          <strong>{c.titulo}</strong><span className={styles.trilhaValor}>{c.valor === null ? "—" : reaisNaNota(c.valor)}</span>
          <small>{c.codigo} · {e.rotulo}</small>
        </li>;
      })}</ul>
    </div>
    <VerTodos lado="compras" rotulo={`Ver todos (${p.compras.length})`} aoVerTodos={aoVerTodos} />
  </Painel>;
}

export function VazioDoProjeto() {
  return <section className={styles.vazio} aria-label="Centro de custo vazio">
    <span className={styles.vazioIcone} aria-hidden="true"><ClipboardList size={20} /></span>
    <h3>Nada vinculado a este projeto ainda</h3>
    <p>Assim que uma cobrança ou uma conta a pagar for vinculada a ele, um pedido de compra for feito para ele ou um material sair do estoque para ele, o valor aparece aqui.</p>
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
      {temMaterial ? <PrateleiraDoMaterial projeto={p} aoVerTodos={aoVerTodos} /> : null}
      {temCompras ? <CarrinhoDasCompras projeto={p} aoVerTodos={aoVerTodos} /> : null}
    </div> : null}
  </div>;
}
