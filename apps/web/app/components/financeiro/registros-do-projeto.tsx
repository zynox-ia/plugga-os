import { ArrowDownLeft, ArrowUpRight, Boxes, FileText, Fuel, HardHat, Info, Landmark, Package, ShoppingCart, Sparkles, Truck, type LucideIcon } from "lucide-react";
import Link from "next/link";
import type { CSSProperties, ReactNode } from "react";

import { hojeEmManaus } from "../../lib/compras";
import {
  dataCurta,
  reais,
  resumoDoProjeto,
  saidasPorCategoria,
  totalDaSaidaDoEstoque,
  type CategoriaDaSaida,
  type CompraDoProjeto,
  type Entrada,
  type Projeto,
  type Saida,
} from "../../lib/prototipo-centro-de-custo";
import styles from "./registros-do-projeto.module.css";

/**
 * Os quatro lados do centro de custo de um projeto (PLU-362): Entradas, Saídas por
 * categoria, Material do estoque e Compras. A ficha em modal e a página inteira usam
 * os mesmos. Só leitura: cada linha vem de onde foi vinculada ao projeto, com o código
 * do registro de origem em destaque, e leva a ele.
 */

/** Que telas de origem a pessoa abre: sem a tela, o código aparece como texto, sem link. */
export type TelasDeOrigem = { lancamentos: boolean; compras: boolean; estoque: boolean; clientes: boolean; projetos: boolean };

export const ROTA_DA_ORIGEM: Record<keyof TelasDeOrigem, { href: string; tela: string }> = {
  lancamentos: { href: "/financeiro/lancamentos", tela: "Lançamentos" },
  compras: { href: "/suprimentos/compras", tela: "Compras" },
  estoque: { href: "/suprimentos/estoque", tela: "Estoque" },
  clientes: { href: "/clientes", tela: "Clientes" },
  projetos: { href: "/engenharia/obras", tela: "Projetos, na Engenharia" },
};

const ICONE_DA_CATEGORIA: Record<CategoriaDaSaida, LucideIcon> = {
  material: Package,
  mao_de_obra: HardHat,
  servicos: FileText,
  locacao: Truck,
  frete: Fuel,
  impostos: Landmark,
};

/**
 * O código do registro de origem (CP-0233, PC-0101, EST-0012). No protótipo, o
 * link abre a tela real de origem; no sistema real, abrirá a ficha do registro.
 */
export function Origem({ codigo, tela, abre }: { codigo: string; tela: keyof TelasDeOrigem; abre: TelasDeOrigem }) {
  if (!abre[tela]) return <span>{codigo}</span>;
  const destino = ROTA_DA_ORIGEM[tela];
  return <Link href={destino.href} className={styles.origem} title={`Abrir ${codigo} em ${destino.tela}`}>{codigo}</Link>;
}

/** O código em destaque, no início da linha: o do registro de origem, ou "Nova" para o criado nesta sessão. */
function Codigo({ codigo, tela, abre, nova }: { codigo: string; tela: keyof TelasDeOrigem; abre: TelasDeOrigem; nova?: true | undefined }) {
  if (nova) return <span className={`${styles.codigo} ${styles.codigoNovo}`}><Sparkles size={12} aria-hidden="true" />Nova</span>;
  return <span className={styles.codigo}><Origem codigo={codigo} tela={tela} abre={abre} /></span>;
}

/** O bloco de um lado: ícone no quadrado arredondado, título, total e o conteúdo. `vermelha` é a cor das saídas, como nas Notas fiscais. */
export function Bloco({ id, titulo, icone, sub, total, cor = "azul", children }: { id?: string; titulo: string; icone: ReactNode; sub: ReactNode; total?: { valor: string; nota?: string }; cor?: "azul" | "vermelha"; children: ReactNode }) {
  return <section id={id} className={`${styles.bloco} ${cor === "vermelha" ? styles.vermelha : ""}`} aria-labelledby={id ? `${id}-titulo` : undefined} aria-label={id ? undefined : titulo}>
    <header className={styles.topo}>
      <div className={styles.titulo}>
        <span className={styles.iconeDoBloco} aria-hidden="true">{icone}</span>
        <div><h2 id={id ? `${id}-titulo` : undefined}>{titulo}</h2><p>{sub}</p></div>
      </div>
      {total ? <span className={styles.total}><strong>{total.valor}</strong>{total.nota ? <small>{total.nota}</small> : null}</span> : null}
    </header>
    {children}
  </section>;
}

function situacaoDaEntrada(e: Entrada, hoje: string): { texto: string; tom: "feito" | "aberto" | "vencido" | "cancelado" } {
  if (e.situacao === "recebida") return { texto: `Recebida em ${dataCurta(e.recebidaEm!)}`, tom: "feito" };
  if (e.situacao === "cancelada") return { texto: "Cancelada · fora dos totais", tom: "cancelado" };
  return e.vencimento < hoje ? { texto: `Vencida em ${dataCurta(e.vencimento)}`, tom: "vencido" } : { texto: `A receber · vence ${dataCurta(e.vencimento)}`, tom: "aberto" };
}

function situacaoDaSaida(s: Saida, hoje: string): { texto: string; tom: "feito" | "aberto" | "vencido" | "cancelado" } {
  if (s.situacao === "paga") return { texto: `Paga em ${dataCurta(s.pagaEm!)}`, tom: "feito" };
  if (s.situacao === "cancelada") return { texto: "Cancelada · fora dos totais", tom: "cancelado" };
  return s.vencimento < hoje ? { texto: `Vencida em ${dataCurta(s.vencimento)}`, tom: "vencido" } : { texto: `A pagar · vence ${dataCurta(s.vencimento)}`, tom: "aberto" };
}

const CLASSE_DO_TOM = { feito: "", aberto: styles.estadoAberto, vencido: styles.estadoVencido, cancelado: "" } as const;

function Valor({ valor, situacao }: { valor: number; situacao: { texto: string; tom: keyof typeof CLASSE_DO_TOM } }) {
  return <span className={styles.valor}><strong>{reais(valor)}</strong><small className={CLASSE_DO_TOM[situacao.tom]}>{situacao.texto}</small></span>;
}

export function EntradasDoProjeto({ projeto: p, abre }: { projeto: Projeto; abre: TelasDeOrigem }) {
  const r = resumoDoProjeto(p);
  const hoje = hojeEmManaus();
  return <Bloco id="entradas" titulo="Entradas" icone={<ArrowDownLeft size={18} />} sub="O que o cliente pagou e vai pagar por este projeto."
    total={{ valor: reais(r.recebido + r.aReceber), nota: r.aReceber ? `${reais(r.recebido)} recebido` : "tudo recebido" }}>
    {p.entradas.length ? <ul className={styles.lista}>{p.entradas.map((e) => <li key={e.id} className={`${styles.registro} ${e.situacao === "cancelada" ? styles.cancelada : ""} ${e.nova ? styles.nova : ""}`}>
      <Codigo codigo={e.codigo} tela="lancamentos" abre={abre} nova={e.nova} />
      <span className={styles.corpo}><strong>{e.descricao}</strong><small>Cobrança em Lançamentos</small></span>
      <Valor valor={e.valor} situacao={situacaoDaEntrada(e, hoje)} />
    </li>)}</ul> : <p className={styles.vazio}>Nenhuma cobrança vinculada a este projeto.</p>}
  </Bloco>;
}

export function SaidasDoProjeto({ projeto: p, abre }: { projeto: Projeto; abre: TelasDeOrigem }) {
  const r = resumoDoProjeto(p);
  const grupos = saidasPorCategoria(p);
  const hoje = hojeEmManaus();
  return <Bloco id="saidas" titulo="Saídas" cor="vermelha" icone={<ArrowUpRight size={18} />} sub="Contas a pagar do projeto, por categoria."
    total={{ valor: reais(r.pago + r.aPagar), nota: r.aPagar ? `${reais(r.pago)} pago` : "tudo pago" }}>
    {grupos.length ? grupos.map((g) => {
      const IconeDoGrupo = ICONE_DA_CATEGORIA[g.categoria];
      const quantas = g.saidas.filter((s) => s.situacao !== "cancelada").length;
      return <section key={g.categoria} className={styles.grupo} aria-labelledby={`grupo-${g.categoria}`}>
        <header className={styles.grupoTopo}>
          <span className={styles.iconeDoGrupo} aria-hidden="true"><IconeDoGrupo size={16} /></span>
          <span className={styles.grupoNome}><h3 id={`grupo-${g.categoria}`}>{g.rotulo}</h3><small>{g.nota}</small></span>
          <span className={styles.grupoTotal}><strong>{reais(g.total)}</strong><small>{g.percentual}% das saídas · {quantas === 1 ? "1 conta" : `${quantas} contas`}</small></span>
        </header>
        <span className={styles.proporcao} aria-hidden="true"><span style={{ "--parte": `${g.percentual}%` } as CSSProperties} /></span>
        <ul className={styles.lista}>{g.saidas.map((s) => <li key={s.id} className={`${styles.registro} ${s.situacao === "cancelada" ? styles.cancelada : ""} ${s.nova ? styles.nova : ""}`}>
          <Codigo codigo={s.codigo} tela="lancamentos" abre={abre} nova={s.nova} />
          <span className={styles.corpo}>
            <strong>{s.descricao}</strong>
            <small>{s.favorecido}{s.origem.tipo === "pedido_de_compra" ? <> · do pedido <Origem codigo={s.origem.codigo} tela="compras" abre={abre} /></> : null}</small>
          </span>
          <Valor valor={s.valor} situacao={situacaoDaSaida(s, hoje)} />
        </li>)}</ul>
      </section>;
    }) : <p className={styles.vazio}>Nenhuma conta a pagar vinculada a este projeto.</p>}
  </Bloco>;
}

export function MaterialDoProjeto({ projeto: p, abre }: { projeto: Projeto; abre: TelasDeOrigem }) {
  const r = resumoDoProjeto(p);
  return <Bloco id="material" titulo="Material do estoque" icone={<Boxes size={18} />} sub="O que saiu do estoque para este projeto, pelo custo do dia da saída."
    total={{ valor: reais(r.material), nota: p.material.length === 1 ? "1 saída" : `${p.material.length} saídas` }}>
    {p.material.length ? <ul className={styles.lista}>{p.material.map((m) => <li key={m.id} className={`${styles.registro} ${styles.registroDoMaterial}`}>
      <Codigo codigo={m.item} tela="estoque" abre={abre} />
      <span className={styles.corpo}><strong>{m.nome}</strong><small>Saída em {dataCurta(m.data)} · por {m.registradaPor}</small></span>
      <span className={styles.conta}>{m.quantidade.toLocaleString("pt-BR")} {m.unidade} <span aria-hidden="true">×</span><span className="sr-only">vezes</span> {reais(m.custoUnitario)}</span>
      <span className={styles.valor}><strong>{reais(totalDaSaidaDoEstoque(m))}</strong></span>
    </li>)}</ul> : <p className={styles.vazio}>Nenhum material saiu do estoque para este projeto.</p>}
    <p className={styles.nota}><Info size={13} aria-hidden="true" />O material comprado direto para o projeto não entra aqui: ele já está em Saídas, pela conta a pagar.</p>
  </Bloco>;
}

function custoDaCompra(c: CompraDoProjeto, abre: TelasDeOrigem): ReactNode {
  if (c.custo.tipo === "conta") return <>custo em Saídas, na <Origem codigo={c.custo.codigo} tela="lancamentos" abre={abre} /></>;
  if (c.custo.tipo === "estoque") return "custo pelo Material do estoque";
  return "ainda sem conta a pagar";
}

export function ComprasDoProjeto({ projeto: p, abre }: { projeto: Projeto; abre: TelasDeOrigem }) {
  return <Bloco id="compras" titulo="Compras do projeto" icone={<ShoppingCart size={18} />} sub="Pedidos de compra com destino a este projeto."
    total={{ valor: reais(p.compras.reduce((s, c) => s + (c.valor ?? 0), 0)), nota: p.compras.length === 1 ? "1 pedido" : `${p.compras.length} pedidos` }}>
    {p.compras.length ? <ul className={styles.lista}>{p.compras.map((c) => <li key={c.id} className={`${styles.registro} ${styles.registroDaCompra}`}>
      <Codigo codigo={c.codigo} tela="compras" abre={abre} />
      <span className={styles.corpo}><strong>{c.titulo}</strong><small>{c.fornecedor ? `${c.fornecedor} · ` : ""}{custoDaCompra(c, abre)}</small></span>
      <span className={styles.etapa}>{c.etapa}</span>
      <span className={styles.valor}><strong>{c.valor === null ? "—" : reais(c.valor)}</strong></span>
    </li>)}</ul> : <p className={styles.vazio}>Nenhum pedido de compra para este projeto.</p>}
    <p className={styles.nota}><Info size={13} aria-hidden="true" />Os pedidos não somam de novo: o custo de cada um entra uma vez só, na conta a pagar ou no material do estoque.</p>
  </Bloco>;
}
