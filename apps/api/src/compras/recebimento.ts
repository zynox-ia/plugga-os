import { createHash } from "node:crypto";
import { Prisma, type PedidoDeCompra } from "@prisma/client";
import type { AcaoDoPedido } from "@plugga/shared";
import { EstadoInvalido, RequisicaoInvalida } from "../common/errors/dominio";
import type { AuthPrincipal } from "../core/auth/auth.types";
import { ENTRADA_EM_PEDIDO_DE_PROJETO } from "../estoque/estoque.rules";
import { diaComoData, type MovimentosDeEstoque } from "../estoque/movimentos-de-estoque";
import type { ArquivoGuardado } from "./prisma-compras.repository";

type Tx = Prisma.TransactionClient;
type Entrega = Extract<AcaoDoPedido, { acao: "confirmar_recebimento" }>;
type Pedido = Pick<PedidoDeCompra, "id" | "companyId" | "destino" | "obraId" | "clientId" | "origemAtendimento" | "reposicaoEstoque">;
export type AnexoDaNota = ArquivoGuardado & { sha256: string };
const D = Prisma.Decimal;
const soma = (valores: Prisma.Decimal[]) => valores.reduce((s, q) => s.add(q), new D(0));

export function assinaturaDaEntrega(acao: Entrega, anexo?: AnexoDaNota) {
  return createHash("sha256").update(JSON.stringify([acao, anexo?.sha256])).digest("hex");
}

/** Chamado depois de travar o pedido, antes de recusar uma etapa já concluída. */
export async function repetida(tx: Tx, pedidoId: string, acao: Entrega, por: string, anexo?: AnexoDaNota) {
  const anterior = await tx.recebimentoDoPedido.findUnique({ where: { pedidoId_operacaoId: { pedidoId, operacaoId: acao.operacaoId } } });
  if (!anterior) return false;
  if (anterior.registradoPorId !== por || anterior.conteudo !== assinaturaDaEntrega(acao, anexo)) {
    throw new EstadoInvalido("Esta operação já foi usada em outra entrega. Atualize o pedido.");
  }
  return true;
}

type Linha = { daReserva?: Prisma.Decimal; itemDoPedidoId: string; quantidade: Prisma.Decimal; entrada: Prisma.Decimal; aproveitada: Prisma.Decimal };
type Item = { quantidadeReservada?: Prisma.Decimal | null; id: string; itemDeEstoqueId: string | null; quantidade: Prisma.Decimal };

/** O movimento manual está ligado ao item de estoque, que pode aparecer em mais de uma linha do pedido. */
export function saldoManual(itens: Item[], movimentos: { itemId: string; quantidade: Prisma.Decimal }[], anteriores: Linha[]) {
  const saldo = new Map<string, Prisma.Decimal>();
  for (const m of movimentos) saldo.set(m.itemId, (saldo.get(m.itemId) ?? new D(0)).add(m.quantidade));
  const vinculos = new Map(itens.map((i) => [i.id, i.itemDeEstoqueId]));
  for (const l of anteriores) {
    const id = vinculos.get(l.itemDoPedidoId);
    if (id) saldo.set(id, (saldo.get(id) ?? new D(0)).sub(l.entrada).sub(l.aproveitada));
  }
  return saldo;
}

function conferirItens(itens: Item[], anteriores: Linha[], acao: Entrega, manual: Map<string, Prisma.Decimal>) {
  const faltas = new Map(itens.map((i) => [i.id, i.quantidade]));
  for (const l of anteriores) faltas.set(l.itemDoPedidoId, faltas.get(l.itemDoPedidoId)!.sub(l.quantidade));
  const reservas = new Map(itens.map((i) => [i.id, i.quantidadeReservada ?? new D(0)]));
  for (const l of anteriores) reservas.set(l.itemDoPedidoId, reservas.get(l.itemDoPedidoId)!.sub(l.daReserva ?? 0));
  const entradas = new Map(acao.entradaNoEstoque?.map((e) => [e.itemDoPedidoId.toLowerCase(), new D(e.quantidade)]));
  if (entradas.size !== (acao.entradaNoEstoque?.length ?? 0)) throw new RequisicaoInvalida("Item repetido na entrada.");
  const parcelas = new Map<string, Prisma.Decimal>();
  const linhas = acao.linhas.map((l) => {
    const id = l.itemDoPedidoId.toLowerCase();
    const item = itens.find((i) => i.id === id);
    if (!item || parcelas.has(id)) throw new RequisicaoInvalida("Confira os itens desta entrega.");
    const quantidade = new D(l.quantidade);
    const entrada = entradas.get(id) ?? new D(0);
    const aproveitada = new D(l.aproveitada ?? 0);
    const restante = faltas.get(id)!.sub(quantidade);
    const daReserva = new D(l.daReserva ?? 0);
    const reservada = reservas.get(id)!.sub(daReserva);
    if (reservada.lt(0) || (item.quantidadeReservada != null && restante.lt(reservada))) {
      throw new EstadoInvalido("A quantidade supera o saldo do estoque ou do fornecedor.");
    }
    reservas.set(id, reservada);
    if (restante.lt(0) || entrada.add(aproveitada).add(daReserva).gt(quantidade)) throw new EstadoInvalido("A quantidade supera o saldo da entrega.");
    if (aproveitada.gt(0)) {
      const estoque = item.itemDeEstoqueId;
      if (!estoque || aproveitada.gt(manual.get(estoque) ?? 0)) throw new EstadoInvalido("A entrada manual mudou. Atualize o pedido.");
      manual.set(estoque, manual.get(estoque)!.sub(aproveitada));
    }
    faltas.set(id, restante);
    parcelas.set(id, quantidade);
    entradas.delete(id);
    return { itemDoPedidoId: id, quantidade, entrada, aproveitada, daReserva };
  });
  if (entradas.size) throw new RequisicaoInvalida("Dê entrada só no material recebido.");
  const porEstoque = new Map<string, Prisma.Decimal>();
  for (const i of itens) {
    if (i.itemDeEstoqueId) porEstoque.set(i.itemDeEstoqueId, (porEstoque.get(i.itemDeEstoqueId) ?? new D(0)).add(faltas.get(i.id)!).sub(reservas.get(i.id)!));
  }
  for (const [id, saldo] of manual) {
    if (saldo.gt(porEstoque.get(id) ?? 0)) throw new EstadoInvalido("Já há entrada manual deste material. Confira o que entrou no estoque.");
  }
  return { linhas, parcelas, completa: [...faltas.values()].every((q) => q.isZero()) };
}

async function notaDaEntrega(tx: Tx, pedidoId: string, acao: Entrega, anexo?: AnexoDaNota) {
  if (acao.notaId) {
    if (anexo || acao.valorFaturado) throw new RequisicaoInvalida("Escolha uma nota existente ou informe uma nova.");
    const nota = await tx.notaDoPedido.findFirst({ where: { id: acao.notaId, pedidoId } });
    if (!nota) throw new RequisicaoInvalida("Escolha uma nota deste pedido.");
    return nota.id;
  }
  if (!acao.valorFaturado) throw new RequisicaoInvalida("Informe o valor da nota.");
  if (anexo && await tx.notaDoPedido.findFirst({ where: { pedidoId, sha256: anexo.sha256 } })) {
    throw new RequisicaoInvalida("Este arquivo já está no pedido. Selecione a nota existente.");
  }
  const nota = await tx.notaDoPedido.create({ data: {
    pedidoId, valor: acao.valorFaturado,
    ...(anexo && { arquivoChave: anexo.chave, arquivoNome: anexo.nome, arquivoTamanho: anexo.tamanho, arquivoTipo: anexo.tipo, sha256: anexo.sha256 }),
  } });
  return nota.id;
}

export async function receber(tx: Tx, estoque: MovimentosDeEstoque, pedido: Pedido, acao: Entrega, principal: AuthPrincipal, agora: Date, anexo?: AnexoDaNota) {
  const pedidoId = pedido.id;
  const reserva = pedido.origemAtendimento === "estoque";
  if (reserva && (acao.valorFaturado || acao.notaId || anexo || acao.entradaNoEstoque || acao.linhas.some((l) => l.aproveitada))) {
    throw new RequisicaoInvalida("A saída de reserva não recebe nota nem entrada no estoque.");
  }
  if (pedido.destino === "obra" && acao.entradaNoEstoque) throw new RequisicaoInvalida(ENTRADA_EM_PEDIDO_DE_PROJETO);
  const anteriores = await tx.recebimentoDoPedido.findMany({ where: { pedidoId }, include: { linhas: true } });
  if (anteriores.length !== acao.versao) throw new EstadoInvalido("Outra entrega foi registrada. Confira o saldo atualizado.");
  const itens = await tx.itemDePedido.findMany({ where: { pedidoId } });
  const jaRecebidas = anteriores.flatMap((r) => r.linhas);
  const movimentos = await tx.movimentacaoDeEstoque.findMany({ where: { pedidoId, tipo: "entrada", origem: "compra" }, select: { itemId: true, quantidade: true } });
  const { linhas, parcelas, completa } = conferirItens(itens, jaRecebidas, acao, saldoManual(itens, movimentos, jaRecebidas));
  if (pedido.reposicaoEstoque && linhas.some((l) => !l.entrada.eq(l.quantidade) || !l.aproveitada.isZero())) {
    throw new RequisicaoInvalida("Toda a quantidade recebida na reposição deve entrar no estoque com custo unitário.");
  }
  const temCompra = !reserva && linhas.some((l) => l.quantidade.gt(l.daReserva));
  if (!temCompra && (acao.valorFaturado || acao.notaId || anexo)) throw new RequisicaoInvalida("A saída de reserva não recebe nota.");
  const notaId = temCompra ? await notaDaEntrega(tx, pedidoId, acao, anexo) : null;
  const [comparacao] = completa && !reserva ? await tx.$queryRaw<{ ok: boolean | null }[]>`SELECT plugga_security.total_das_notas_confere(${pedidoId}::uuid) AS ok` : [];
  const divergente = comparacao?.ok === false;
  if (divergente && !acao.confirmarDiferenca) {
    const problema = "O total das notas difere do valor pago. Confirme a diferença para concluir.";
    throw new EstadoInvalido(problema, [{ campo: "confirmarDiferenca", problema }]);
  }

  const dia = diaComoData(acao.recebidoEm);
  const baixas = reserva ? parcelas : new Map(linhas.filter((l) => l.daReserva.gt(0)).map((l) => [l.itemDoPedidoId, l.daReserva]));
  // O mesmo item pode sair e voltar. A baixa usa o custo médio anterior à compra.
  if (baixas.size && acao.entradaNoEstoque) {
    await estoque.travarItens(tx, itens.flatMap((i) => i.itemDeEstoqueId ? [i.itemDeEstoqueId] : []));
  }
  const saidas = baixas.size ? await estoque.baixarReservas(tx, pedido, principal, agora, dia, baixas) : null;
  const entradas = acao.entradaNoEstoque ? await estoque.entradaDoRecebimento(tx, pedido, acao.entradaNoEstoque, principal, agora, dia) : null;
  const entrega = await tx.recebimentoDoPedido.create({ data: {
    pedidoId, operacaoId: acao.operacaoId, conteudo: assinaturaDaEntrega(acao, anexo), notaId, divergente,
    recebidoEm: new Date(acao.recebidoEm), registradoEm: agora, registradoPorId: principal.id, observacao: acao.observacao ?? null,
  } });
  await tx.linhaDeRecebimento.createMany({ data: linhas.map((l) => ({ ...l, pedidoId, recebimentoId: entrega.id, movimentoId: entradas?.get(l.itemDoPedidoId) ?? saidas?.get(l.itemDoPedidoId) ?? null })) });
  const notas = await tx.notaDoPedido.findMany({ where: { pedidoId }, select: { valor: true } });
  const total = soma(notas.map((n) => n.valor));
  if (total.gte("1000000000000")) throw new RequisicaoInvalida("O total das notas ultrapassa o limite do pedido.");
  const ultimoDia = anteriores.reduce((d, r) => r.recebidoEm > d ? r.recebidoEm : d, entrega.recebidoEm);
  return { id: entrega.id, completa, valorFaturado: reserva ? null : total.toFixed(2), recebidoEm: diaComoData(ultimoDia.toISOString().slice(0, 10)) };
}
