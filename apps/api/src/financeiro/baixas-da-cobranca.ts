import { Prisma } from "@prisma/client";
import type { DiferencaDaCorrecao, EtapaDeLancamento } from "@plugga/shared";

import { Conflito, EstadoInvalido, RequisicaoInvalida } from "../common/errors/dominio";
import { diaEmManaus, inicioDoDiaEmManaus } from "../compras/dias-uteis";
import {
  contaDoUltimoRecebimento,
  contextoDaCorrecao,
  estadoPelasBaixas,
  etapaAoReabrir,
  planejarCorrecao,
  planejarEstorno,
  problemaDoSaldoEsperado,
  problemaDoValorAcimaDoSaldo,
  recebimentoACorrigir,
  resumirBaixas,
  type BaixaDaCobranca,
  type EstadoPelasBaixas,
  type PlanoDaBaixa,
} from "./baixas.rules";
import { estaLiquidado, type Recusa } from "./financeiro.rules";

/**
 * A gravação das baixas da cobrança, a mesma em todos os caminhos: ficha, Centro de custo, Novo lançamento e Conciliação.
 * Quem chama já TRAVOU o lançamento (`FOR UPDATE`) na transação: duas pessoas na mesma cobrança passam uma de cada vez, e a
 * segunda lê o saldo que a primeira deixou. Nenhuma função daqui abre transação, registra evento ou confere acesso.
 */

type Cliente = Prisma.TransactionClient;

const SELECAO_DA_BAIXA = {
  id: true, tipo: true, valor: true, dia: true, contaCorrenteId: true, recebimentoId: true, corrigeId: true, conciliadaEm: true, conciliadaPorId: true, registradaEm: true, registradaPorId: true, estornadaEm: true, motivo: true,
} satisfies Prisma.BaixaDoLancamentoSelect;

export const lerBaixas = (tx: Cliente, lancamentoId: string): Promise<BaixaDaCobranca[]> =>
  tx.baixaDoLancamento.findMany({ where: { lancamentoId }, select: SELECAO_DA_BAIXA, orderBy: [{ registradaEm: "asc" }, { id: "asc" }] });

/** As baixas de várias cobranças numa consulta só, na mesma ordem. */
export async function lerBaixasDosLancamentos(tx: Cliente, ids: string[]): Promise<Map<string, BaixaDaCobranca[]>> {
  const todas = await tx.baixaDoLancamento.findMany({ where: { lancamentoId: { in: ids } }, select: { ...SELECAO_DA_BAIXA, lancamentoId: true }, orderBy: [{ registradaEm: "asc" }, { id: "asc" }] });
  const porLancamento = new Map<string, BaixaDaCobranca[]>(ids.map((id) => [id, []]));
  for (const b of todas) porLancamento.get(b.lancamentoId)!.push(b);
  return porLancamento;
}

/** A recusa da regra pura como erro da API, com o campo. */
export function semRecusa<T extends object>(plano: T | Recusa): T {
  if (!("mensagem" in plano && "codigo" in plano)) return plano;
  const { codigo, mensagem, campo } = plano as Recusa;
  const detalhes = campo ? [{ campo, problema: mensagem }] : undefined;
  throw codigo === "REQUISICAO_INVALIDA" ? new RequisicaoInvalida(mensagem, detalhes) : new EstadoInvalido(mensagem, detalhes);
}

/**
 * Reescreve em `lancamentos` o que as baixas dizem: somas, dia da quitação, etapa e conciliação. `legado`: a recebida a menor
 * antes das baixas continua quitada (só ao conciliar e desfazer, que não mudam valor). `contaDoUltimo`: quando os recebimentos
 * mudam, a conta da cobrança passa a ser a do último ativo.
 */
export async function assentarCobranca(tx: Cliente, lancamentoId: string, opcoes: { contaDoUltimo?: boolean; legado?: boolean } = {}): Promise<EstadoPelasBaixas> {
  const l = await tx.lancamento.findUniqueOrThrow({ where: { id: lancamentoId }, select: { valor: true, etapa: true, enviadoEm: true, boletoRegistradoEm: true, nfRegistradaEm: true } });
  const baixas = await lerBaixas(tx, lancamentoId);
  let etapaAberta = l.etapa;
  if (estaLiquidado(l.etapa)) {
    const [nota] = l.nfRegistradaEm
      ? [{ tem: true }]
      : await tx.$queryRaw<{ tem: boolean }[]>`SELECT EXISTS (SELECT 1 FROM public.notas_fiscais n WHERE n.lancamento_id = ${lancamentoId}::uuid AND n.estado = 'viva') AS tem`;
    etapaAberta = etapaAoReabrir({ ...l, temNota: nota?.tem === true });
  }
  const estado = estadoPelasBaixas(l.valor, baixas, etapaAberta, opcoes.legado);
  const contaCorrenteId = opcoes.contaDoUltimo ? contaDoUltimoRecebimento(baixas) : null;
  await tx.lancamento.update({
    where: { id: lancamentoId },
    data: {
      ...estado,
      ...(contaCorrenteId ? { contaCorrenteId } : {}),
      ...(opcoes.legado ? {} : { recebidoAMenorLegado: false }),
    },
  });
  return estado;
}

type NovoRecebimento = { lancamentoId: string; empresa: string; contaCorrenteId: string | null; dia: Date; porId: string | null; agora: Date; corrigeId?: string };

/** Grava o recebimento e os abatimentos dele; no erro de digitação, acerta o cobrado. */
export async function gravarRecebimento(tx: Cliente, plano: PlanoDaBaixa, r: NovoRecebimento): Promise<{ baixaId: string; estado: EstadoPelasBaixas }> {
  const comum = { lancamentoId: r.lancamentoId, companyId: r.empresa, dia: r.dia, registradaEm: r.agora, registradaPorId: r.porId };
  const { id: baixaId } = await tx.baixaDoLancamento.create({
    data: { ...comum, tipo: "recebimento", valor: plano.recebimento, contaCorrenteId: r.contaCorrenteId, corrigeId: r.corrigeId ?? null },
    select: { id: true },
  });
  for (const abatimento of plano.abatimentos) await tx.baixaDoLancamento.create({ data: { ...comum, ...abatimento, recebimentoId: baixaId } });
  if (plano.novoCobrado) await tx.lancamento.update({ where: { id: r.lancamentoId }, data: { valor: plano.novoCobrado } });
  return { baixaId, estado: await assentarCobranca(tx, r.lancamentoId, { contaDoUltimo: true }) };
}

/**
 * Quita o que falta sem dinheiro novo: o saldo inteiro vira uma baixa de desconto ou de imposto retido. Ela não se liga a um
 * recebimento (estornar um deles não leva o perdão junto), e os Relatórios a contam na conta da cobrança, a do último
 * recebimento ativo.
 */
export async function quitarRestante(
  tx: Cliente,
  lancamento: { id: string; empresa: string; valor: Prisma.Decimal },
  q: { diferenca: { tipo: "desconto" | "imposto_retido"; motivo: string }; saldoEsperado: string },
  porId: string | null,
  agora: Date,
): Promise<void> {
  const { saldo } = resumirBaixas(lancamento.valor, await lerBaixas(tx, lancamento.id));
  const mudou = problemaDoSaldoEsperado(saldo, q.saldoEsperado, true);
  if (mudou) semRecusa(mudou);
  await tx.baixaDoLancamento.create({
    data: { lancamentoId: lancamento.id, companyId: lancamento.empresa, ...q.diferenca, valor: saldo, dia: inicioDoDiaEmManaus(diaEmManaus(agora)), registradaEm: agora, registradaPorId: porId },
  });
  await assentarCobranca(tx, lancamento.id, { contaDoUltimo: true });
}

async function estornar(tx: Cliente, alvos: readonly BaixaDaCobranca[], motivo: string, porId: string | null, agora: Date): Promise<void> {
  const feito = await tx.baixaDoLancamento.updateMany({
    where: { id: { in: alvos.map((b) => b.id) }, estornadaEm: null, conciliadaEm: null },
    data: { estornadaEm: agora, estornadaPorId: porId, estornoMotivo: motivo },
  });
  // Com o lançamento travado isto não acontece; se acontecer, nada fica pela metade.
  if (feito.count !== alvos.length) throw new Conflito("O recebimento mudou enquanto você confirmava: atualize a página.");
}

/** Estorna uma baixa (e a diferença registrada com ela): o valor volta ao saldo e a cobrança reabre se ficou saldo. */
export async function estornarBaixa(tx: Cliente, lancamentoId: string, baixaId: string, motivo: string, porId: string | null, agora: Date): Promise<{ baixa: BaixaDaCobranca; estado: EstadoPelasBaixas }> {
  const alvos = semRecusa(planejarEstorno(await lerBaixas(tx, lancamentoId), baixaId));
  await estornar(tx, alvos, motivo, porId, agora);
  return { baixa: alvos[0]!, estado: await assentarCobranca(tx, lancamentoId, { contaDoUltimo: true }) };
}

/** O saldo que as telas mostram (a quitada não tem) contra o que a pessoa viu ao corrigir. */
export function problemaDoSaldoVisto(l: { valor: Prisma.Decimal; etapa: EtapaDeLancamento }, baixas: readonly BaixaDaCobranca[], esperado: string | undefined): Recusa | null {
  return problemaDoSaldoEsperado(estaLiquidado(l.etapa) ? new Prisma.Decimal(0) : resumirBaixas(l.valor, baixas).saldo, esperado, true);
}

/**
 * Corrige um recebimento: estorna o antigo com a diferença dele e registra o novo, no mesmo dia e conta, pela mesma regra do
 * recebimento. O antigo fica no histórico, ligado pelo `corrige_id`. Com saldo em aberto, ver `planejarCorrecao`.
 */
export async function corrigirRecebimento(
  tx: Cliente,
  lancamento: { id: string; empresa: string; valor: Prisma.Decimal; etapa: EtapaDeLancamento },
  c: { valor: string; motivo: string; baixaId?: string | undefined; diferenca?: DiferencaDaCorrecao | undefined; saldoEsperado?: string | undefined },
  porId: string | null,
  agora: Date,
): Promise<{ de: Prisma.Decimal; plano: PlanoDaBaixa; estado: EstadoPelasBaixas }> {
  const baixas = await lerBaixas(tx, lancamento.id);
  const antigo = semRecusa(recebimentoACorrigir(baixas, c.baixaId));
  const alvos = semRecusa(planejarEstorno(baixas, antigo.id));
  const velha = problemaDoSaldoVisto(lancamento, baixas, c.saldoEsperado);
  if (velha) semRecusa(velha);
  const valor = new Prisma.Decimal(c.valor);
  // O mesmo valor só com a diferença: é a recebida a menor de antes das baixas, que ganha o tipo e o motivo.
  if (valor.equals(antigo.valor) && !c.diferenca) {
    throw new RequisicaoInvalida("O valor novo é igual ao atual.", [{ campo: "valor", problema: "O valor novo é igual ao atual." }]);
  }
  const contexto = contextoDaCorrecao(lancamento.valor, baixas, antigo);
  const emAberto = !estaLiquidado(lancamento.etapa);
  // Sem dizer o motivo (juros ou cobrado errado), o que passa do cobrado depois de um abatimento no restante é recusado.
  if (!c.diferenca || c.diferenca.tipo === "falta_receber") {
    const passa = problemaDoValorAcimaDoSaldo(contexto.restantes, emAberto ? contexto.saldo : contexto.jurosAcimaDe, valor, antigo.valor);
    if (passa) semRecusa(passa);
  }
  const plano = semRecusa(planejarCorrecao(lancamento.valor, antigo.valor, valor, c.diferenca, emAberto, contexto));
  const reduzidos = plano.reduzidos ?? [];
  await estornar(tx, [...alvos, ...reduzidos.map((r) => r.baixa)], c.motivo, porId, agora);
  // O que sobrou do desconto consumido de outro recebimento continua junto dele.
  for (const { baixa, resto } of reduzidos.filter((r) => r.resto.gt(0))) {
    await tx.baixaDoLancamento.create({
      data: { lancamentoId: lancamento.id, companyId: lancamento.empresa, tipo: baixa.tipo, valor: resto, motivo: baixa.motivo!, dia: baixa.dia, recebimentoId: baixa.recebimentoId, registradaEm: agora, registradaPorId: porId },
    });
  }
  const { estado } = await gravarRecebimento(tx, plano, {
    lancamentoId: lancamento.id, empresa: lancamento.empresa, contaCorrenteId: antigo.contaCorrenteId, dia: antigo.dia, porId, agora, corrigeId: antigo.id,
  });
  return { de: antigo.valor, plano, estado };
}
