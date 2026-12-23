import { Prisma } from "@prisma/client";
import type { DiferencaDaCorrecao, EtapaDeLancamento, TipoDeBaixa } from "@plugga/shared";

import { emReais } from "./financeiro.detalhe";
import type { Recusa } from "./financeiro.rules";

/**
 * As baixas da cobrança, em regras puras (decisão do André, 23/12/2026): o recebido menor que o saldo nunca quita em silêncio.
 * Ou o restante continua em aberto (`falta_receber`), ou a diferença é uma baixa própria, com motivo (`desconto`,
 * `imposto_retido`). O recebido igual quita; o maior também, inteiro (juros, multa), como sempre. Tudo em decimal.
 */

const ZERO = new Prisma.Decimal(0);

export type BaixaDaCobranca = {
  id: string;
  tipo: TipoDeBaixa;
  valor: Prisma.Decimal;
  dia: Date;
  contaCorrenteId: string | null;
  recebimentoId: string | null;
  /** O recebimento que este corrigiu: ele herda a posição do antigo na ordem da cobrança. */
  corrigeId?: string | null;
  conciliadaEm: Date | null;
  conciliadaPorId: string | null;
  registradaEm: Date;
  registradaPorId: string | null;
  estornadaEm: Date | null;
  /** Só no desconto e no imposto retido. */
  motivo?: string | null;
};

export type ResumoDasBaixas = {
  /** A soma dos recebimentos ativos. */
  recebido: Prisma.Decimal;
  /** A soma dos descontos e impostos retidos ativos. */
  abatido: Prisma.Decimal;
  /** O cobrado menos as baixas ativas; nunca negativo (o recebido a mais não vira saldo). */
  saldo: Prisma.Decimal;
  ativas: BaixaDaCobranca[];
  recebimentos: BaixaDaCobranca[];
};

export function resumirBaixas(cobrado: Prisma.Decimal, baixas: readonly BaixaDaCobranca[]): ResumoDasBaixas {
  const ativas = baixas.filter((b) => b.estornadaEm === null);
  const recebimentos = ativas.filter((b) => b.tipo === "recebimento");
  const recebido = recebimentos.reduce((t, b) => t.add(b.valor), ZERO);
  const abatido = ativas.filter((b) => b.tipo !== "recebimento").reduce((t, b) => t.add(b.valor), ZERO);
  const saldo = cobrado.sub(recebido).sub(abatido);
  return { recebido, abatido, saldo: saldo.gt(ZERO) ? saldo : ZERO, ativas, recebimentos };
}

export type PlanoDaBaixa = {
  recebimento: Prisma.Decimal;
  /** O desconto ou o imposto retido que quita junto. */
  abatimento: { tipo: "desconto" | "imposto_retido"; valor: Prisma.Decimal; motivo: string } | null;
  /** Só no erro de digitação: o valor cobrado passa a ser este. */
  novoCobrado: Prisma.Decimal | null;
  quita: boolean;
};

const recusa = (mensagem: string, campo: string): Recusa => ({ codigo: "REQUISICAO_INVALIDA", mensagem, campo });
const emTexto = (valor: Prisma.Decimal): string => emReais(valor.toFixed(2));

/** Um recebimento de `valor` contra o `saldo`: o que ele grava, ou por que não pode. */
export function planejarBaixa(cobrado: Prisma.Decimal, saldo: Prisma.Decimal, valor: Prisma.Decimal, diferenca: DiferencaDaCorrecao | undefined): PlanoDaBaixa | Recusa {
  const base = { recebimento: valor, abatimento: null, novoCobrado: null };
  if (valor.gte(saldo)) {
    return diferenca
      ? recusa("O valor recebido não é menor que o saldo: não há diferença a registrar.", "diferenca")
      : { ...base, quita: true };
  }
  const falta = saldo.sub(valor);
  if (!diferenca) {
    return recusa(`O valor é menor que o saldo de ${emTexto(saldo)}: faltam ${emTexto(falta)}. Informe se o restante continua a receber ou se é desconto ou imposto retido.`, "valor");
  }
  switch (diferenca.tipo) {
    case "falta_receber":
      return { ...base, quita: false };
    case "erro_de_digitacao":
      return { ...base, novoCobrado: cobrado.sub(falta), quita: true };
    default:
      return { ...base, abatimento: { tipo: diferenca.tipo, valor: falta, motivo: diferenca.motivo }, quita: true };
  }
}

/**
 * O recebimento que entra no lugar do corrigido. `saldo`: o da cobrança sem o antigo e sem a diferença dele (`junto`).
 * Com saldo em aberto antes da correção (`emAberto`), muda só o recebimento: o restante continua a receber, o cobrado não muda
 * e a diferença que apagaria o saldo é recusada. O desconto ou o imposto retido registrado junto do antigo continua.
 */
export function planejarCorrecao(
  cobrado: Prisma.Decimal,
  saldo: Prisma.Decimal,
  valor: Prisma.Decimal,
  diferenca: DiferencaDaCorrecao | undefined,
  emAberto: boolean,
  junto?: BaixaDaCobranca,
): PlanoDaBaixa | Recusa {
  if (!emAberto) return planejarBaixa(cobrado, saldo, valor, diferenca);
  if (diferenca && diferenca.tipo !== "falta_receber") {
    return recusa("Esta cobrança tem saldo em aberto: a correção muda só o recebimento, e o restante continua a receber.", "diferenca");
  }
  if (!junto || junto.tipo === "recebimento") return planejarBaixa(cobrado, saldo, valor, valor.lt(saldo) ? { tipo: "falta_receber" } : diferenca);
  const teto = saldo.sub(junto.valor);
  if (valor.gt(teto)) {
    return { codigo: "CONFLITO_ESTADO", mensagem: `Este recebimento tem ${emTexto(junto.valor)} de ${nomeDosAbatimentos([junto])} junto e não pode passar de ${emTexto(teto)}: estorne e registre de novo.`, campo: "valor" };
  }
  return { recebimento: valor, abatimento: { tipo: junto.tipo, valor: junto.valor, motivo: junto.motivo ?? "" }, novoCobrado: null, quita: valor.equals(teto) };
}

/**
 * O saldo que a pessoa viu contra o de agora. Sem ele, quem repete o clique (ou registra junto com outra pessoa) numa cobrança
 * com baixa seria lido como um segundo recebimento: por isso é exigido com a diferença e depois da primeira baixa.
 */
export function problemaDoSaldoEsperado(saldo: Prisma.Decimal, esperado: string | undefined, exigir: boolean): Recusa | null {
  if (esperado === undefined) {
    return exigir
      ? { codigo: "CONFLITO_ESTADO", mensagem: `O saldo desta cobrança é ${emTexto(saldo)}: atualize a página e confira antes de registrar.`, campo: "saldoEsperado" }
      : null;
  }
  return new Prisma.Decimal(esperado).equals(saldo)
    ? null
    : { codigo: "CONFLITO_ESTADO", mensagem: `O saldo desta cobrança mudou para ${emTexto(saldo)}: atualize a página e confira antes de registrar.`, campo: "saldoEsperado" };
}

/** A etapa em que a cobrança fica ao reabrir: a mais adiantada que os registros dela sustentam. */
export function etapaAoReabrir(l: { enviadoEm: Date | null; boletoRegistradoEm: Date | null; temNota: boolean }): EtapaDeLancamento {
  if (l.enviadoEm) return "enviada";
  if (l.boletoRegistradoEm) return "boleto_gerado";
  return l.temNota ? "nf_emitida" : "gerada";
}

/** O que `lancamentos` guarda das baixas: as somas, o dia da quitação e a etapa. */
export type EstadoPelasBaixas = {
  valorRecebido: Prisma.Decimal | null;
  valorAbatido: Prisma.Decimal;
  recebidoEm: Date | null;
  recebimentoRegistradoEm: Date | null;
  recebimentoRegistradoPorId: string | null;
  etapa: EtapaDeLancamento;
  conciliadoEm: Date | null;
  conciliadoPorId: string | null;
};

const maisRecente = <T>(itens: readonly T[], quando: (item: T) => Date): T => itens.reduce((a, b) => (quando(b).getTime() >= quando(a).getTime() ? b : a));

/**
 * O estado da cobrança a partir das baixas. Quitada, o dia é o do último recebimento, e ela só está conciliada quando todos os
 * recebimentos estão. Em aberto, `etapaAberta` diz onde fica. `legado`: a recebida a menor antes das baixas continua quitada.
 */
export function estadoPelasBaixas(cobrado: Prisma.Decimal, baixas: readonly BaixaDaCobranca[], etapaAberta: EtapaDeLancamento, legado = false): EstadoPelasBaixas {
  const { recebido, abatido, saldo, recebimentos } = resumirBaixas(cobrado, baixas);
  const somas = { valorRecebido: recebimentos.length > 0 ? recebido : null, valorAbatido: abatido };
  if (recebimentos.length === 0 || (saldo.gt(ZERO) && !legado)) {
    return { ...somas, recebidoEm: null, recebimentoRegistradoEm: null, recebimentoRegistradoPorId: null, etapa: etapaAberta, conciliadoEm: null, conciliadoPorId: null };
  }
  const ultimo = maisRecente(recebimentos, (b) => b.registradaEm);
  const conciliados = recebimentos.filter((b) => b.conciliadaEm !== null);
  const conferido = conciliados.length === recebimentos.length ? maisRecente(conciliados, (b) => b.conciliadaEm!) : null;
  return {
    ...somas,
    recebidoEm: maisRecente(recebimentos, (b) => b.dia).dia,
    recebimentoRegistradoEm: ultimo.registradaEm,
    recebimentoRegistradoPorId: ultimo.registradaPorId,
    etapa: conferido ? "conciliada" : "recebida",
    conciliadoEm: conferido?.conciliadaEm ?? null,
    conciliadoPorId: conferido?.conciliadaPorId ?? null,
  };
}

/** O que sai com o estorno de uma baixa: ela e, no recebimento, o desconto ou o imposto retido registrado com ele. Ou por que não pode. */
export function planejarEstorno(baixas: readonly BaixaDaCobranca[], baixaId: string): BaixaDaCobranca[] | Recusa {
  const alvo = baixas.find((b) => b.id === baixaId);
  if (!alvo) return recusa("Este recebimento não é desta cobrança.", "baixaId");
  if (alvo.estornadaEm) return { codigo: "CONFLITO_ESTADO", mensagem: "Esta baixa já foi estornada.", campo: "baixaId" };
  if (alvo.conciliadaEm) return { codigo: "CONFLITO_ESTADO", mensagem: "Este recebimento está conciliado com o extrato: desfaça a conciliação primeiro.", campo: "baixaId" };
  return [alvo, ...baixas.filter((b) => b.recebimentoId === alvo.id && b.estornadaEm === null)];
}

/**
 * Com desconto ou imposto retido no restante (baixa sem recebimento), nem o recebimento novo nem a correção para mais passam do
 * saldo: a diferença já foi perdoada. Sem essa baixa, o valor a mais é juros ou multa, como sempre. `antigo`: o valor do
 * recebimento que está sendo corrigido (diminuí-lo sempre pode).
 */
export function problemaDoValorAcimaDoSaldo(restantes: readonly BaixaDaCobranca[], saldo: Prisma.Decimal, novo: Prisma.Decimal, antigo?: Prisma.Decimal): Recusa | null {
  if (novo.lte(saldo) || (antigo && novo.lte(antigo))) return null;
  const avulsos = restantes.filter((b) => b.estornadaEm === null && b.tipo !== "recebimento" && b.recebimentoId === null);
  if (avulsos.length === 0) return null;
  const total = avulsos.reduce((t, b) => t.add(b.valor), ZERO);
  const nome = nomeDosAbatimentos(avulsos);
  return { codigo: "CONFLITO_ESTADO", mensagem: `Esta cobrança teve ${emTexto(total)} de ${nome} no restante: estorne o ${nome} antes de ${antigo ? "corrigir para mais" : "receber a mais"}.`, campo: "valor" };
}

/** "desconto", "imposto retido" ou os dois, conforme o que abateu. */
export function nomeDosAbatimentos(abatimentos: readonly BaixaDaCobranca[]): string {
  const tipos = new Set(abatimentos.map((b) => b.tipo));
  return [tipos.has("desconto") ? "desconto" : null, tipos.has("imposto_retido") ? "imposto retido" : null].filter(Boolean).join(" e ");
}

/**
 * A conta da cobrança é a do último recebimento ativo, pela ordem em que entraram; a correção fica na posição do corrigido. É nela
 * que os Relatórios contam o desconto ou o imposto retido no restante. `null`: sem recebimento com conta, a da cobrança fica.
 */
export function contaDoUltimoRecebimento(baixas: readonly BaixaDaCobranca[]): string | null {
  const porId = new Map(baixas.map((b) => [b.id, b]));
  const primeiro = (b: BaixaDaCobranca): BaixaDaCobranca => {
    const antes = b.corrigeId ? porId.get(b.corrigeId) : undefined;
    return antes ? primeiro(antes) : b;
  };
  const recebimentos = baixas.filter((b) => b.tipo === "recebimento" && b.estornadaEm === null);
  if (recebimentos.length === 0) return null;
  return maisRecente(recebimentos, (b) => primeiro(b).registradaEm).contaCorrenteId;
}

/** O recebimento que a correção troca: o pedido, ou o único ativo. */
export function recebimentoACorrigir(baixas: readonly BaixaDaCobranca[], baixaId: string | undefined): BaixaDaCobranca | Recusa {
  const recebimentos = baixas.filter((b) => b.tipo === "recebimento" && b.estornadaEm === null);
  if (baixaId === undefined) {
    return recebimentos.length === 1 ? recebimentos[0]! : { codigo: "CONFLITO_ESTADO", mensagem: "Esta cobrança tem mais de um recebimento: escolha qual corrigir.", campo: "baixaId" };
  }
  return recebimentos.find((b) => b.id === baixaId) ?? { codigo: "CONFLITO_ESTADO", mensagem: "O recebimento não está mais ativo nesta cobrança.", campo: "baixaId" };
}
