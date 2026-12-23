import { Prisma } from "@prisma/client";
import {
  classeETipoDoProjeto,
  rotulosDaCategoriaDeItemDeEstoque,
  type CategoriaDeItemDeEstoque,
  type CustoDaCompraDoProjeto,
  type OrigemDaSaidaDoProjeto,
  type ResumoDoProjeto,
  type SituacaoDaEntradaDoProjeto,
  type SituacaoDaSaidaDoProjeto,
  type SituacaoDoProjeto,
  type SituacaoDoSaldo,
  type TipoDeObra,
  type TotaisDoCentroDeCusto,
} from "@plugga/shared";

import { situacaoDoSaldo } from "../estoque/estoque.rules";

/**
 * Regras do Centro de custo (PLU-362), puras: situação do projeto, o resumo a partir das somas, os totais da lista,
 * o valor da compra e a busca. O banco soma (SQL agregado) e traz as linhas; aqui se decide o que cada linha é e como
 * as somas viram os números da tela. São as regras do protótipo aprovado (`resumoDoProjeto`, `notasDoResumo`…) em
 * decimal, não em centavos.
 *
 * - Cancelado nunca entra em nenhuma soma.
 * - Material = o que saiu do estoque para o projeto, por item, menos o que voltou por devolução (a entrada de origem devolução ligada ao
 *   projeto): quantidade líquida × custo médio do que saiu (sem custo, 0), ao centavo. O banco faz a conta (`material_liquido_dos_projetos`).
 * - O pedido de compra não soma de novo: o custo dele já está na conta a pagar ou na saída do estoque.
 */

const ZERO = new Prisma.Decimal(0);
const CEM = new Prisma.Decimal(100);

const dinheiro = (valor: Prisma.Decimal): string => valor.toFixed(2);

// ---------------------------------------------------------------- situação (D1)

/**
 * Nenhum marco feito (ou sem marcos) → não iniciado; todos feitos → concluído; senão em andamento.
 * `feitos` conta só os marcos com `feito_em`.
 */
export function situacaoDoProjeto(marcos: { total: number; feitos: number }): SituacaoDoProjeto {
  if (marcos.total === 0 || marcos.feitos === 0) return "nao_iniciado";
  return marcos.feitos >= marcos.total ? "concluido" : "em_andamento";
}

// ---------------------------------------------------------------- situação das linhas

/** Cancelada, senão recebida (tem o dia do recebimento), senão a receber. */
export function situacaoDaEntrada(l: { canceladoEm: Date | null; recebidoEm: Date | null }): SituacaoDaEntradaDoProjeto {
  if (l.canceladoEm) return "cancelada";
  return l.recebidoEm ? "recebida" : "a_receber";
}

/** Cancelada, senão paga (tem o dia do pagamento), senão a pagar (inclui a conta aberta, ainda não aprovada: D4). */
export function situacaoDaSaida(l: { canceladoEm: Date | null; pagoEm: Date | null }): SituacaoDaSaidaDoProjeto {
  if (l.canceladoEm) return "cancelada";
  return l.pagoEm ? "paga" : "a_pagar";
}

/** O valor da entrada: recebida, o que foi recebido; a receber, o saldo que falta; cancelada, o que se cobrava. */
export function valorDaEntrada(l: { valor: Prisma.Decimal; valorRecebido: Prisma.Decimal | null; recebidoEm: Date | null; canceladoEm: Date | null; saldoEmAberto: Prisma.Decimal }): Prisma.Decimal {
  if (l.recebidoEm) return l.valorRecebido ?? l.valor;
  return l.canceladoEm ? l.valor : l.saldoEmAberto;
}

/** De onde a conta nasceu: o pedido de compra (PC-0001) ou lançada direto no Financeiro. */
export function origemDaSaida(pedidoNumero: number | null): OrigemDaSaidaDoProjeto {
  return pedidoNumero === null ? { tipo: "avulsa" } : { tipo: "pedido_de_compra", codigo: codigoDoPedido(pedidoNumero) };
}

export const codigoDoPedido = (numero: number): string => `PC-${String(numero).padStart(4, "0")}`;

// ---------------------------------------------------------------- material (D5)

/** Uma saída do estoque pelo custo médio do dia; sem custo conta 0. Arredonda ao centavo (meio para cima), por saída. O líquido da devolução é do banco. */
export function valorDoMaterial(quantidade: Prisma.Decimal, custoMedioNoMomento: Prisma.Decimal | null): Prisma.Decimal {
  return quantidade.mul(custoMedioNoMomento ?? ZERO).toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP);
}

/** Sem zeros à direita ("12.500" → "12.5", "3.000" → "3"): a quantidade e o custo vêm com mais casas do que a tela precisa. */
export function decimalCurto(valor: Prisma.Decimal): string {
  return valor.toFixed().replace(/(\.\d*?)0+$/, "$1").replace(/\.$/, "");
}

/**
 * O item do estoque que saiu para o projeto, como a aba Material o mostra: a categoria por extenso, o disponível (em estoque menos
 * reservado), o mínimo (nulo quando o item não tem) e a situação, pela mesma regra do Estoque (zerado sem nada disponível; abaixo do
 * mínimo quando o disponível é menor que ele).
 */
export function saldoDoMaterial(item: { categoria: string | null; emEstoque: Prisma.Decimal; reservado: Prisma.Decimal; estoqueMinimo: Prisma.Decimal }): {
  categoria: string | null;
  disponivel: string;
  minimo: string | null;
  situacaoDoEstoque: SituacaoDoSaldo;
} {
  const disponivel = item.emEstoque.sub(item.reservado);
  return {
    categoria: item.categoria === null ? null : (rotulosDaCategoriaDeItemDeEstoque[item.categoria as CategoriaDeItemDeEstoque] ?? null),
    disponivel: disponivel.toFixed(3),
    minimo: item.estoqueMinimo.gt(ZERO) ? item.estoqueMinimo.toFixed(3) : null,
    situacaoDoEstoque: situacaoDoSaldo(disponivel, item.estoqueMinimo),
  };
}

// ---------------------------------------------------------------- compras (D6)

/** O valor do pedido: o faturado, senão o cotado, senão o orçado; nulo quando nenhum existe. */
export function valorDaCompra(c: { faturado: Prisma.Decimal | null; cotado: Prisma.Decimal | null; orcado: Prisma.Decimal | null }): string | null {
  const valor = c.faturado ?? c.cotado ?? c.orcado;
  return valor === null ? null : dinheiro(valor);
}

/**
 * Onde o custo do pedido aparece: no estoque (o pedido foi atendido por ele), na conta a pagar (CP-0001; a conta
 * cancelada não conta) ou ainda em lugar nenhum.
 */
export function custoDaCompra(c: {
  atendidoPeloEstoque: boolean;
  conta: { codigo: string; cancelada: boolean } | null;
}): CustoDaCompraDoProjeto {
  if (c.atendidoPeloEstoque) return { tipo: "estoque" };
  if (c.conta && !c.conta.cancelada) return { tipo: "conta", codigo: c.conta.codigo };
  return { tipo: "ainda_sem_conta" };
}

// ---------------------------------------------------------------- resumo e totais

/** As cinco somas de que o resumo nasce: do SQL agregado na lista e das linhas da ficha, as mesmas regras. */
export type SomasDoProjeto = {
  recebido: Prisma.Decimal;
  aReceber: Prisma.Decimal;
  pago: Prisma.Decimal;
  aPagar: Prisma.Decimal;
  material: Prisma.Decimal;
};

export const SOMAS_ZERADAS: SomasDoProjeto = { recebido: ZERO, aReceber: ZERO, pago: ZERO, aPagar: ZERO, material: ZERO };

/**
 * O resumo do projeto a partir das somas. Gasto = pago + material; resultado = recebido − gasto; previsto conta o que
 * falta receber e pagar; comprometido = pago + a pagar + material. O orçamento consumido é o comprometido em % do
 * orçamento (inteiro, passa de 100 no estouro); sem orçamento (ou zero), nulo.
 */
export function resumoDasSomas(somas: SomasDoProjeto, orcamento: Prisma.Decimal | null): ResumoDoProjeto {
  const gasto = somas.pago.add(somas.material);
  const comprometido = gasto.add(somas.aPagar);
  const consumido =
    orcamento && orcamento.gt(ZERO)
      ? { percentual: comprometido.div(orcamento).mul(CEM).toDecimalPlaces(0, Prisma.Decimal.ROUND_HALF_UP).toNumber(), estourou: comprometido.gt(orcamento) }
      : null;
  return {
    recebido: dinheiro(somas.recebido),
    aReceber: dinheiro(somas.aReceber),
    pago: dinheiro(somas.pago),
    aPagar: dinheiro(somas.aPagar),
    material: dinheiro(somas.material),
    gasto: dinheiro(gasto),
    resultado: dinheiro(somas.recebido.sub(gasto)),
    resultadoPrevisto: dinheiro(somas.recebido.add(somas.aReceber).sub(comprometido)),
    comprometido: dinheiro(comprometido),
    orcamentoConsumido: consumido,
  };
}

const somar = (valores: Iterable<Prisma.Decimal>): Prisma.Decimal => {
  let total = ZERO;
  for (const v of valores) total = total.add(v);
  return total;
};

type ValorComSituacao<S extends string> = { situacao: S; valor: string };

/** As somas das linhas da ficha: cancelado fora; a cobrança recebida em parte soma o recebido e o saldo, cada um no seu lugar; e a compra nem entra (o custo dela já está na conta ou no estoque). */
export function somasDasLinhas(linhas: {
  entradas: readonly (ValorComSituacao<SituacaoDaEntradaDoProjeto> & { recebido?: string | undefined })[];
  saidas: readonly ValorComSituacao<SituacaoDaSaidaDoProjeto>[];
  material: readonly { valor: string }[];
}): SomasDoProjeto {
  const doTipo = <S extends string>(lista: readonly ValorComSituacao<S>[], situacao: S) =>
    somar(lista.filter((l) => l.situacao === situacao).map((l) => new Prisma.Decimal(l.valor)));
  return {
    recebido: doTipo(linhas.entradas, "recebida").add(somar(linhas.entradas.filter((l) => l.situacao === "a_receber").map((l) => new Prisma.Decimal(l.recebido ?? 0)))),
    aReceber: doTipo(linhas.entradas, "a_receber"),
    pago: doTipo(linhas.saidas, "paga"),
    aPagar: doTipo(linhas.saidas, "a_pagar"),
    material: somar(linhas.material.map((m) => new Prisma.Decimal(m.valor))),
  };
}

/** Os cartões do topo: a soma dos resumos dos projetos do filtro. */
export function totaisDosProjetos(resumos: readonly ResumoDoProjeto[]): TotaisDoCentroDeCusto {
  const soma = (campo: "recebido" | "aReceber" | "gasto" | "aPagar" | "resultado") => somar(resumos.map((r) => new Prisma.Decimal(r[campo])));
  return {
    recebido: dinheiro(soma("recebido")),
    aReceber: dinheiro(soma("aReceber")),
    gasto: dinheiro(soma("gasto")),
    aPagar: dinheiro(soma("aPagar")),
    resultado: dinheiro(soma("resultado")),
    acimaDoOrcamento: resumos.filter((r) => r.orcamentoConsumido?.estourou).length,
  };
}

// ---------------------------------------------------------------- busca (D8)

/** O texto sem acento e em minúsculas, como o do banco (`plugga_security.sem_acento`) e o do protótipo. */
export function semAcento(texto: string): string {
  return texto.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLocaleLowerCase("pt-BR");
}

/** A busca pronta para o banco: sem acento, em minúsculas; nula quando vazia. */
export function termoDaBusca(busca: string | undefined): string | null {
  const termo = busca ? semAcento(busca.trim()) : "";
  return termo === "" ? null : termo;
}

/** Os tipos de projeto cujo nome (D2: "Energia solar", "Gestão de energia"…) contém o termo. */
export function tiposQueCasam(termo: string): TipoDeObra[] {
  return (Object.keys(classeETipoDoProjeto) as TipoDeObra[]).filter((tipo) => semAcento(classeETipoDoProjeto[tipo].tipo).includes(termo));
}

/** Os ids de quem tem o termo no nome (o cliente do projeto; a busca olha o nome dele, e o banco não o lê). */
export function idsPorNome(nomes: readonly { id: string; nome: string }[], termo: string): string[] {
  return nomes.filter((n) => semAcento(n.nome).includes(termo)).map((n) => n.id);
}

/** A ordem da lista: pelo nome do projeto, em português, e pelo id para desempatar. */
export function compararProjetos(a: { nome: string; id: string }, b: { nome: string; id: string }): number {
  return a.nome.localeCompare(b.nome, "pt-BR") || a.id.localeCompare(b.id);
}
