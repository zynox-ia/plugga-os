import { ArrowDownToLine, ArrowUpFromLine, Boxes, Check, Clock, FileText, Fuel, HardHat, Landmark, Package, ShoppingCart, Sparkles, TriangleAlert, Truck, X, type LucideIcon } from "lucide-react";
import Link from "next/link";
import type { CSSProperties, ReactNode } from "react";

import { hojeEmManaus } from "../../lib/compras";
import {
  contagemDasCompras,
  dataCurta,
  etapaDaCompra,
  reais,
  resumoDoProjeto,
  saidasPorCategoria,
  totalDaSaidaDoEstoque,
  usoDoMaterial,
  type CategoriaDaSaida,
  type CompraDoProjeto,
  type Entrada,
  type Projeto,
  type Saida,
} from "../../lib/prototipo-centro-de-custo";
import { IconeDoMaterial } from "./ilustracoes-do-projeto";
import styles from "./registros-do-projeto.module.css";

/**
 * Os quatro lados do centro de custo de um projeto (PLU-362): Entradas, Saídas por categoria, Material do
 * estoque e Compras. Todos no mesmo desenho (pedido do André: menos volume): o cabeçalho com o ícone na cor de
 * acento do lado, o total e as partes; as linhas num cartão só, separadas por um fio. Só leitura: cada linha
 * vem de onde foi vinculada ao projeto, com o código do registro de origem, e leva a ele.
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

const MESES = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];

/**
 * O código do registro de origem (CP-0233, PC-0101, EST-0012). No protótipo, o
 * link abre a tela real de origem; no sistema real, abrirá a ficha do registro.
 */
export function Origem({ codigo, tela, abre }: { codigo: string; tela: keyof TelasDeOrigem; abre: TelasDeOrigem }) {
  if (!abre[tela]) return <span className={styles.codigo}>{codigo}</span>;
  const destino = ROTA_DA_ORIGEM[tela];
  return <Link href={destino.href} className={`${styles.codigo} ${styles.origem}`} title={`Abrir ${codigo} em ${destino.tela}`}>{codigo}</Link>;
}

/** O código em destaque: o do registro de origem, ou "Nova" para o criado nesta sessão. */
function Codigo({ codigo, tela, abre, nova }: { codigo: string; tela: keyof TelasDeOrigem; abre: TelasDeOrigem; nova?: true | undefined }) {
  if (nova) return <span className={`${styles.codigo} ${styles.codigoNovo}`}><Sparkles size={11} aria-hidden="true" />Nova</span>;
  return <Origem codigo={codigo} tela={tela} abre={abre} />;
}

/** As 7 etapas do pedido em traços curtos: discreto, ao lado do valor; o texto da etapa vai na linha. */
export function MiniEtapas({ compra }: { compra: Pick<CompraDoProjeto, "etapa"> }) {
  const e = etapaDaCompra(compra);
  return <span className={styles.miniEtapas} role="img" aria-label={`Etapa ${e.posicao} de ${e.total}: ${e.rotulo}`}>
    {Array.from({ length: e.total }, (_, i) => <i key={i} className={e.concluida || i + 1 <= e.posicao ? styles.etapaFeita : ""} />)}
  </span>;
}

type Acento = "entrada" | "saida" | "neutro";
const CLASSE_DO_ACENTO: Record<Acento, string> = { entrada: styles.acentoEntrada!, saida: styles.acentoSaida!, neutro: styles.acentoNeutro! };

/** Cabeçalho e registros de uma seção do projeto. */
function Lado({ id, titulo, icone, acento, total, partes, acao, children }: { id: string; titulo: string; icone: ReactNode; acento: Acento; total: string; partes: { rotulo: string; valor: string }[]; acao?: ReactNode; children: ReactNode }) {
  return <section id={id} className={`${styles.lado} ${CLASSE_DO_ACENTO[acento]}`} aria-labelledby={`${id}-titulo`}>
    <header className={styles.topo}>
      <span className={styles.marca} aria-hidden="true">{icone}</span>
      <div className={styles.titulo}><h2 id={`${id}-titulo`}>{titulo}</h2><strong>{total}</strong></div>
      <dl className={styles.partes}>{partes.map((x) => <div key={x.rotulo}><dt>{x.rotulo}</dt><dd>{x.valor}</dd></div>)}</dl>
      {acao ? <div className={styles.acao}>{acao}</div> : null}
    </header>
    {children}
  </section>;
}

type Estado = { texto: string; tom: "feito" | "aberto" | "hoje" | "vencido" | "cancelado" };

function estadoDoLancamento(situacao: "feito" | "aberto" | "cancelado", feitoEm: string | null, vencimento: string, hoje: string, verbo: { feito: string; aberto: string }): Estado {
  if (situacao === "feito") return { texto: `${verbo.feito} em ${dataCurta(feitoEm!)}`, tom: "feito" };
  if (situacao === "cancelado") return { texto: "Cancelada · fora dos totais", tom: "cancelado" };
  if (vencimento < hoje) return { texto: `Vencida em ${dataCurta(vencimento)}`, tom: "vencido" };
  if (vencimento === hoje) return { texto: `${verbo.aberto} · vence hoje`, tom: "hoje" };
  return { texto: `${verbo.aberto} · vence ${dataCurta(vencimento)}`, tom: "aberto" };
}

const ICONE_DO_ESTADO: Record<Estado["tom"], LucideIcon> = { feito: Check, aberto: Clock, hoje: Clock, vencido: TriangleAlert, cancelado: X };

/** Uma linha de lançamento: o canhoto da data (tracejado quando em aberto), o texto e o valor com o sinal. */
function Linha({ sentido, dia, codigo, titulo, detalhe, valor, estado, nova }: { sentido: "entra" | "sai"; dia: string; codigo: ReactNode; titulo: string; detalhe: ReactNode; valor: number; estado: Estado; nova?: true | undefined }) {
  const [, mes, d] = dia.split("-");
  const Icone = ICONE_DO_ESTADO[estado.tom];
  const aberto = estado.tom === "aberto" || estado.tom === "hoje" || estado.tom === "vencido";
  return <li className={`${styles.linha} ${aberto ? styles.aberta : ""} ${estado.tom === "cancelado" ? styles.cancelada : ""} ${nova ? styles.nova : ""}`}>
    <span className={styles.canhoto} aria-hidden="true"><b>{d}</b><small>{MESES[Number(mes) - 1]}</small></span>
    <span className={styles.texto}><strong>{titulo}</strong><small>{codigo} · {detalhe}</small></span>
    <span className={styles.valor}>
      <strong>{sentido === "entra" ? "+" : "−"} {reais(valor)}</strong>
      <span className={`${styles.estado} ${styles[`estado_${estado.tom}`]}`}><Icone size={12} aria-hidden="true" />{estado.texto}</span>
    </span>
  </li>;
}

export function EntradasDoProjeto({ projeto: p, abre, acao }: { projeto: Projeto; abre: TelasDeOrigem; acao?: ReactNode }) {
  const r = resumoDoProjeto(p);
  const hoje = hojeEmManaus();
  const total = r.recebido + r.aReceber;
  const estado = (e: Entrada) => estadoDoLancamento(e.situacao === "recebida" ? "feito" : e.situacao === "cancelada" ? "cancelado" : "aberto", e.recebidaEm, e.vencimento, hoje, { feito: "Recebida", aberto: "A receber" });
  return <Lado id="entradas" titulo="Entradas" acento="entrada" icone={<ArrowDownToLine size={16} />} total={reais(total)} acao={acao}
    partes={[{ rotulo: "Recebido", valor: reais(r.recebido) }, { rotulo: "A receber", valor: reais(r.aReceber) }]}>
    {total ? <span className={styles.medidor} role="img" aria-label={`${Math.round((r.recebido / total) * 100)}% recebido`}>
      <i className={styles.medidorCheio} style={{ inlineSize: `${(r.recebido / total) * 100}%` }} />
    </span> : null}
    {p.entradas.length ? <ul className={styles.lista}>{p.entradas.map((e) => <Linha key={e.id} sentido="entra" dia={e.recebidaEm ?? e.vencimento} nova={e.nova}
      codigo={<Codigo codigo={e.codigo} tela="lancamentos" abre={abre} nova={e.nova} />} titulo={e.descricao} detalhe="Cobrança em Lançamentos" valor={e.valor} estado={estado(e)} />)}</ul>
      : <p className={styles.vazio}>Nenhuma cobrança vinculada a este projeto.</p>}
  </Lado>;
}

export function SaidasDoProjeto({ projeto: p, abre, acao }: { projeto: Projeto; abre: TelasDeOrigem; acao?: ReactNode }) {
  const r = resumoDoProjeto(p);
  const grupos = saidasPorCategoria(p);
  const hoje = hojeEmManaus();
  const estado = (s: Saida) => estadoDoLancamento(s.situacao === "paga" ? "feito" : s.situacao === "cancelada" ? "cancelado" : "aberto", s.pagaEm, s.vencimento, hoje, { feito: "Paga", aberto: "A pagar" });
  return <Lado id="saidas" titulo="Saídas" acento="saida" icone={<ArrowUpFromLine size={16} />} total={reais(r.pago + r.aPagar)} acao={acao}
    partes={[{ rotulo: "Pago", valor: reais(r.pago) }, { rotulo: "A pagar", valor: reais(r.aPagar) }]}>
    {grupos.length ? <>
      <ul className={`${styles.lista} ${styles.categorias}`} aria-label="Para onde foi o dinheiro">{grupos.map((g) => {
        const Icone = ICONE_DA_CATEGORIA[g.categoria];
        return <li key={g.categoria} className={styles.categoria}>
          <span className={styles.marcaPequena} aria-hidden="true"><Icone size={14} /></span>
          <span className={styles.categoriaNome}>{g.rotulo}</span>
          <span className={styles.categoriaBarra} aria-hidden="true"><i style={{ "--parte": `${Math.max(g.percentual, 1.5)}%` } as CSSProperties} /></span>
          <b>{reais(g.total)}</b><span className={styles.categoriaPct}>{g.percentual}%</span>
        </li>;
      })}</ul>
      {grupos.map((g) => {
        const quantas = g.saidas.filter((s) => s.situacao !== "cancelada").length;
        return <section key={g.categoria} className={styles.grupo} aria-labelledby={`grupo-${g.categoria}`}>
          <h3 id={`grupo-${g.categoria}`} className={styles.grupoTitulo}>{g.rotulo}<span>{quantas === 1 ? "1 conta" : `${quantas} contas`} · {reais(g.total)}</span></h3>
          <ul className={styles.lista}>{g.saidas.map((s) => <Linha key={s.id} sentido="sai" dia={s.pagaEm ?? s.vencimento} nova={s.nova}
            codigo={<Codigo codigo={s.codigo} tela="lancamentos" abre={abre} nova={s.nova} />} titulo={s.descricao}
            detalhe={<>{s.favorecido}{s.origem.tipo === "pedido_de_compra" ? <> · do pedido <Origem codigo={s.origem.codigo} tela="compras" abre={abre} /></> : null}</>}
            valor={s.valor} estado={estado(s)} />)}</ul>
        </section>;
      })}
    </> : <p className={styles.vazio}>Nenhuma conta a pagar vinculada a este projeto.</p>}
  </Lado>;
}

export function MaterialDoProjeto({ projeto: p, abre }: { projeto: Projeto; abre: TelasDeOrigem }) {
  const r = resumoDoProjeto(p);
  const ultima = p.material.reduce<string | null>((u, m) => (!u || m.data > u ? m.data : u), null);
  return <Lado id="material" titulo="Material do estoque" acento="neutro" icone={<Boxes size={16} />} total={reais(r.material)}
    partes={[{ rotulo: "Itens", valor: String(p.material.length) }, { rotulo: "Última saída", valor: ultima ? dataCurta(ultima) : "—" }]}>
    {p.material.length ? <ul className={styles.lista}>{p.material.map((m) => {
      const uso = usoDoMaterial(m, r.material);
      return <li key={m.id} className={`${styles.linha} ${styles.linhaDoMaterial}`}>
        <span className={styles.marcaPequena} aria-hidden="true"><IconeDoMaterial nome={m.nome} size={15} /></span>
        <span className={styles.texto}><strong>{m.nome}</strong><small><Origem codigo={m.item} tela="estoque" abre={abre} /> · saiu em {dataCurta(m.data)} · {m.registradaPor}</small></span>
        <span className={styles.conta}>{m.quantidade.toLocaleString("pt-BR")} {m.unidade} <span aria-hidden="true">×</span><span className="sr-only">vezes</span> {reais(m.custoUnitario)}</span>
        <span className={styles.uso}>
          <span className={styles.usoTrilho} role="img" aria-label={`${uso.percentual}% ${uso.texto}`}><i style={{ inlineSize: `${uso.barra}%` }} /></span>
          <small aria-hidden="true">{uso.texto} · {uso.percentual}%</small>
        </span>
        <span className={styles.valor}><strong>{reais(totalDaSaidaDoEstoque(m))}</strong></span>
      </li>;
    })}</ul> : <p className={styles.vazio}>Nenhum material saiu do estoque para este projeto.</p>}
  </Lado>;
}

function custoDaCompra(c: CompraDoProjeto, abre: TelasDeOrigem): ReactNode {
  if (c.custo.tipo === "conta") return <>custo em Saídas, na <Origem codigo={c.custo.codigo} tela="lancamentos" abre={abre} /></>;
  if (c.custo.tipo === "estoque") return "custo pelo Material do estoque";
  return "ainda sem conta a pagar";
}

export function ComprasDoProjeto({ projeto: p, abre }: { projeto: Projeto; abre: TelasDeOrigem }) {
  const total = p.compras.reduce((s, c) => s + (c.valor ?? 0), 0);
  const conta = contagemDasCompras(p.compras);
  return <Lado id="compras" titulo="Compras do projeto" acento="entrada" icone={<ShoppingCart size={16} />} total={reais(total)}
    partes={[{ rotulo: "Pedidos", valor: String(p.compras.length) }, { rotulo: "Concluídos", valor: String(conta.concluidos) }]}>
    {p.compras.length ? <ul className={styles.lista}>{p.compras.map((c) => {
      const e = etapaDaCompra(c);
      return <li key={c.id} className={`${styles.linha} ${styles.linhaDaCompra}`}>
        <span className={styles.marcaPequena} aria-hidden="true"><IconeDoMaterial nome={c.titulo} size={15} /></span>
        <span className={styles.texto}><strong>{c.titulo}</strong><small><Origem codigo={c.codigo} tela="compras" abre={abre} /> · {c.fornecedor ?? "fornecedor ainda não escolhido"}</small></span>
        <span className={styles.etapa}><span>{e.rotulo} <small>· {e.posicao} de {e.total}</small></span><MiniEtapas compra={c} /></span>
        <span className={styles.valor}><strong>{c.valor === null ? "—" : reais(c.valor)}</strong><small className={styles.estado}>{custoDaCompra(c, abre)}</small></span>
      </li>;
    })}</ul> : <p className={styles.vazio}>Nenhum pedido de compra para este projeto.</p>}
  </Lado>;
}
