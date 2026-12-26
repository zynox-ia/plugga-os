import { randomBytes, randomUUID } from "node:crypto";
import type { Prisma } from "@prisma/client";
import type { AuthPrincipal } from "../src/core/auth/auth.types.js";
import { AuditAppender } from "../src/audit/audit-appender.js";
import { PrismaComprasRepository } from "../src/compras/prisma-compras.repository.js";
import { MovimentosDeEstoque } from "../src/estoque/movimentos-de-estoque.js";
import { PrismaContaDaCompraRepository } from "../src/financeiro/prisma-conta-da-compra.repository.js";
import { contextoBanco } from "../src/prisma/contexto-banco.js";
import { PrismaService } from "../src/prisma/prisma.service.js";

/** Nas suítes isoladas a aprovação não injeta o Financeiro. Cria a conta pela mesma função de produção. */
export async function prepararConta(prisma: PrismaService, pedidoId: string) {
  const { aprovouId, companyId } = await prisma.pedidoDeCompra.findUniqueOrThrow({ where: { id: pedidoId } });
  const sessionHash = randomBytes(32).toString("hex");
  const validade = new Date(Date.now() + 600_000);
  await prisma.session.create({ data: { userId: aprovouId!, tokenHash: sessionHash, expiresAt: validade, absoluteExpiresAt: validade } });
  try {
    await contextoBanco.run({ sessionHash, agentHash: undefined }, () => prisma.comContexto((tx) =>
      tx.$queryRaw`SELECT * FROM plugga_security.financeiro_conta_da_compra(${pedidoId}::uuid)`));
  } finally {
    await prisma.session.deleteMany({ where: { tokenHash: sessionHash } });
  }
  return prisma.contaCorrente.create({ data: { companyId, nome: "E2E " + pedidoId } });
}

export async function pagarPedidoDoEstoque(pedidoId: string, agora: Date) {
  const prisma = new PrismaService();
  try {
    const banco = await prepararConta(prisma, pedidoId);
    const conta = await prisma.lancamento.findUniqueOrThrow({ where: { pedidoDeCompraId: pedidoId } });
    const auditoria = new AuditAppender();
    const compras = new PrismaComprasRepository(prisma, auditoria, new MovimentosDeEstoque(auditoria), new PrismaContaDaCompraRepository(auditoria));
    const principal: AuthPrincipal = { id: conta.criadoPorId!, kind: "user", acesso: { plataforma: "admin", departamentos: [] } };
    const comprovanteId = await compras.registrarComprovante(pedidoId, { nome: "c.pdf", chave: randomUUID(), tamanho: 10, tipo: "application/pdf" }, principal, agora);
    await compras.executarAcao(pedidoId, { acao: "registrar_pagamento", forma: "pix", valorEsperado: conta.valor.toFixed(2),
      pagoEm: "2026-11-23", contaCorrenteId: banco.id, comprovanteId, anexoFinanceiroEsperado: null }, principal, agora);
  } finally {
    await prisma.$disconnect();
  }
}

export async function entregaCompleta(prisma: Prisma.TransactionClient, pedidoId: string) {
  const itens = await prisma.itemDePedido.findMany({ where: { pedidoId } });
  return { operacaoId: randomUUID(), versao: 0, linhas: itens.map((i) => ({ itemDoPedidoId: i.id, quantidade: i.quantidade.toString() })) };
}

export async function limparRecebimentos(tx: Prisma.TransactionClient, ids: string[]) {
  const where = { pedidoId: { in: ids } };
  await tx.linhaDeRecebimento.deleteMany({ where });
  await tx.recebimentoDoPedido.deleteMany({ where });
  await tx.notaDoPedido.deleteMany({ where });
}

export async function limparContas(tx: Prisma.TransactionClient, ids: string[]) {
  await limparRecebimentos(tx, ids);
  const lancamento = { pedidoDeCompraId: { in: ids } };
  await tx.anexoDeLancamento.deleteMany({ where: { lancamento } });
  await tx.historicoDeLancamento.deleteMany({ where: { lancamento } });
  await tx.lancamento.deleteMany({ where: lancamento });
  await tx.comprovanteDePagamento.deleteMany({ where: { pedidoId: { in: ids } } });
  await tx.contaCorrente.deleteMany({ where: { nome: { in: ids.map((id) => "E2E " + id) } } });
}
