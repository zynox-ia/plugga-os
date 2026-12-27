import { entregaCompleta, limparRecebimentos, limparContas, pagarPedidoDoEstoque } from "./pagamento-do-pedido.js";
import { randomBytes, randomUUID } from "node:crypto";

import {
  acaoDoPedidoSchema,
  criarItemDeEstoqueSchema,
  criarPedidoDeCompraSchema,
  editarItemDeEstoqueSchema,
  editarPedidoDeCompraSchema,
  registrarMovimentacaoSchema,
  unidadeDaLinhaConflita,
  type Acesso,
} from "@plugga/shared";
import { PrismaClient } from "@prisma/client";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { AuditAppender } from "../src/audit/audit-appender.js";
import { EstadoInvalido, RequisicaoInvalida } from "../src/common/errors/dominio.js";
import { ComprasService } from "../src/compras/compras.service.js";
import { PrismaContaDaCompraRepository } from "../src/financeiro/prisma-conta-da-compra.repository.js";
import { PrismaComprasRepository } from "../src/compras/prisma-compras.repository.js";
import { travarPedidoDeCompra } from "../src/compras/trava-do-pedido.js";
import type { AuthPrincipal } from "../src/core/auth/auth.types.js";
import { CentroDeCustoService } from "../src/financeiro/centro-de-custo.service.js";
import { PrismaCentroDeCustoRepository } from "../src/financeiro/prisma-centro-de-custo.repository.js";
import { MovimentosDeEstoque } from "../src/estoque/movimentos-de-estoque.js";
import { EstoqueService } from "../src/estoque/estoque.service.js";
import { PrismaEstoqueRepository } from "../src/estoque/prisma-estoque.repository.js";
import { contextoBanco } from "../src/prisma/contexto-banco.js";
import { PrismaService } from "../src/prisma/prisma.service.js";
import { assertSafeTestDatabaseUrl } from "./safe-test-environment";

/**
 * Estoque (PLU-332) contra o Postgres de verdade: saldo acumulado igual à soma
 * do livro de movimentações, custo médio, concorrência entre duas saídas do
 * mesmo item, imutabilidade das movimentações e a ligação com o pedido de
 * compra (reserva, baixa, liberação e entrada no recebimento). O RLS fica em
 * rls-permissoes.
 *
 *     pnpm --filter @plugga/api test:estoque
 */
const HABILITADO = process.env.RUN_ESTOQUE_INTEGRATION_TESTS === "true";
const PRAZO_MS = 60_000;
const AGORA = new Date("2026-11-23T14:00:00Z");
/** Corridas: a barreira desiste antes de a transação que segura expirar. */
const PRAZO_DA_BARREIRA = 20_000;
const PRAZO_DA_TRANSACAO = 40_000;

describe.skipIf(!HABILITADO)("estoque: saldo, movimentações e reservas no Postgres", () => {
  const prisma = new PrismaService();
  const auditoria = new AuditAppender();
  const movimentos = new MovimentosDeEstoque(auditoria);
  const estoque = new PrismaEstoqueRepository(prisma, auditoria, movimentos);
  const compras = new PrismaComprasRepository(prisma, auditoria, movimentos);
  const reposicoesCriadas: string[] = [];
  const marca = `est-${randomUUID().slice(0, 8)}`;
  let principal: AuthPrincipal;
  let sessao: string;
  // A conexão é a do dono (sem RLS), mas o limite da entrada por compra lê pela
  // função restrita do banco, que confere a tela da sessão: ela precisa existir.
  const naSessao = <T>(fazer: () => Promise<T>) => contextoBanco.run({ sessionHash: sessao, agentHash: undefined }, fazer);

  const criarItem = (dados: Record<string, unknown> = {}) => estoque.criar(criarItemDeEstoqueSchema.parse({
    empresa: "plugga", codigo: `${marca}-${randomUUID().slice(0, 8)}`.toUpperCase(), nome: `${marca} item`, categoria: "material_eletrico", unidade: "m", estoqueMinimo: "10", ...dados,
  }), principal, AGORA);
  const mover = (dados: unknown) => naSessao(() => estoque.registrarMovimentacao(registrarMovimentacaoSchema.parse(dados), principal, AGORA));
  const saldo = (id: string) => prisma.itemDeEstoque.findUniqueOrThrow({ where: { id }, select: { emEstoque: true, reservado: true, custoMedio: true } });
  const livro = async (id: string) => {
    const linhas = await prisma.movimentacaoDeEstoque.findMany({ where: { itemId: id }, select: { tipo: true, quantidade: true, reservaId: true } });
    let emEstoque = 0;
    let reservado = 0;
    for (const m of linhas) {
      const q = Number(m.quantidade);
      if (m.tipo === "entrada" || m.tipo === "ajuste") emEstoque += q;
      if (m.tipo === "saida") { emEstoque -= q; if (m.reservaId) reservado -= q; }
      if (m.tipo === "reserva") reservado += q;
      if (m.tipo === "liberacao") reservado -= q;
    }
    return { emEstoque, reservado };
  };
  const pedidoAtendidoPeloEstoque = async (itemId: string, quantidade: string) => {
    const id = await compras.criar(criarPedidoDeCompraSchema.parse({
      empresa: "plugga", titulo: `${marca} pedido`, destino: "interno", prazoEntregaDesejado: "2026-12-10",
      itens: [{ descricao: "material", quantidade, itemDeEstoqueId: itemId }],
    }), principal, AGORA);
    await compras.executarAcao(id, acaoDoPedidoSchema.parse({ acao: "iniciar_analise" }), principal, AGORA);
    return id;
  };

  beforeAll(async () => {
    await prisma.$connect();
    const admin = await prisma.role.upsert({ where: { key: "admin" }, create: { key: "admin", name: "Admin" }, update: {} });
    for (const id of ["plugga", "waze"]) await prisma.company.upsert({ where: { id }, create: { id, name: id }, update: {} });
    const pessoa = await prisma.user.create({ data: { email: `${marca}@teste.local`, name: `${marca} Pessoa`, platformRoles: { create: { roleId: admin.id } } } });
    principal = { id: pessoa.id, kind: "user", acesso: { plataforma: "admin", departamentos: [] } };
    sessao = randomBytes(32).toString("hex");
    await prisma.session.create({ data: { userId: pessoa.id, tokenHash: sessao, expiresAt: new Date(Date.now() + 3_600_000), absoluteExpiresAt: new Date(Date.now() + 7_200_000) } });
  }, PRAZO_MS);

  afterAll(async () => {
    // Movimentação é só de inserção (trigger) e a evidência não sai em cascata: o
    // teardown, como dono do banco de teste, desliga as triggers só nesta sessão.
    await prisma.$transaction(async (tx) => {
      await tx.$executeRawUnsafe("SET LOCAL session_replication_role = replica");
      const itens = (await tx.itemDeEstoque.findMany({ where: { nome: { startsWith: marca } }, select: { id: true } })).map((i) => i.id);
      const pedidos = (await tx.pedidoDeCompra.findMany({ where: { OR: [{ titulo: { startsWith: marca } }, { id: { in: reposicoesCriadas } }] }, select: { id: true } })).map((p) => p.id);
      await limparRecebimentos(tx, pedidos);
      await tx.movimentacaoDeEstoque.deleteMany({ where: { OR: [{ itemId: { in: itens } }, { pedidoId: { in: pedidos } }] } });
      await tx.reservaDeEstoque.deleteMany({ where: { OR: [{ itemId: { in: itens } }, { pedidoId: { in: pedidos } }] } });
      await tx.pedidoDeCompra.deleteMany({ where: { id: { in: pedidos } } });
      await tx.itemDeEstoque.deleteMany({ where: { id: { in: itens } } });
      await tx.obra.deleteMany({ where: { nome: { startsWith: marca } } });
    });
    await prisma.user.deleteMany({ where: { email: { startsWith: marca } } });
    await prisma.$disconnect();
  }, PRAZO_MS);

  it("saldo inicial, entrada com custo médio ponderado e o saldo igual ao livro", async () => {
    const id = await criarItem({ saldoInicial: "10", custoUnitario: "10.00" });
    await mover({ tipo: "entrada", itemId: id, quantidade: "30", custoUnitario: "14.00", origem: { tipo: "outra" } });
    await mover({ tipo: "ajuste", itemId: id, saldoContado: "38", observacao: "Contagem" });
    const atual = await saldo(id);
    expect(atual.emEstoque.toFixed(3)).toBe("38.000");
    expect(atual.custoMedio?.toFixed(4)).toBe("13.0000");
    expect(await livro(id)).toEqual({ emEstoque: 38, reservado: 0 });
  }, PRAZO_MS);

  it("código gerado em sequência por empresa", async () => {
    const a = await criarItem({ codigo: undefined, empresa: "waze" });
    const b = await criarItem({ codigo: undefined, empresa: "waze" });
    const [ca, cb] = await Promise.all([a, b].map(async (id) => (await prisma.itemDeEstoque.findUniqueOrThrow({ where: { id }, select: { codigo: true } })).codigo));
    expect(Number(cb!.slice(4))).toBe(Number(ca!.slice(4)) + 1);
  }, PRAZO_MS);

  it("duas saídas simultâneas do mesmo item: o disponível nunca fica negativo", async () => {
    const id = await criarItem({ saldoInicial: "10", custoUnitario: "1.00" });
    const resultados = await Promise.allSettled([
      mover({ tipo: "saida", itemId: id, quantidade: "7", destino: { tipo: "interno" } }),
      mover({ tipo: "saida", itemId: id, quantidade: "7", destino: { tipo: "interno" } }),
    ]);
    expect(resultados.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect(resultados.find((r) => r.status === "rejected")).toMatchObject({ reason: expect.any(EstadoInvalido) });
    expect((await saldo(id)).emEstoque.toFixed(3)).toBe("3.000");
    expect(await livro(id)).toEqual({ emEstoque: 3, reservado: 0 });
  }, PRAZO_MS);

  it("a movimentação não se edita nem se apaga, nem pelo dono do banco", async () => {
    const id = await criarItem({ saldoInicial: "1", custoUnitario: "1.00" });
    const m = await prisma.movimentacaoDeEstoque.findFirstOrThrow({ where: { itemId: id } });
    await expect(prisma.movimentacaoDeEstoque.update({ where: { id: m.id }, data: { quantidade: 5 } })).rejects.toThrow();
    await expect(prisma.movimentacaoDeEstoque.delete({ where: { id: m.id } })).rejects.toThrow();
  }, PRAZO_MS);

  it("atender pelo estoque reserva, o recebimento baixa e o saldo bate com o livro", async () => {
    const id = await criarItem({ saldoInicial: "20", custoUnitario: "2.00" });
    const pedido = await pedidoAtendidoPeloEstoque(id, "8");
    expect((await compras.atendimento(pedido)).atendeTudo).toBe(true);
    await compras.executarAcao(pedido, acaoDoPedidoSchema.parse({ acao: "decidir_estoque", origem: "estoque" }), principal, AGORA);
    expect(await saldo(id)).toMatchObject({ emEstoque: expect.anything(), reservado: expect.anything() });
    expect((await saldo(id)).reservado.toFixed(3)).toBe("8.000");
    await expect(mover({ tipo: "saida", itemId: id, quantidade: "13", destino: { tipo: "interno" } })).rejects.toBeInstanceOf(EstadoInvalido);
    await expect(estoque.mudarSituacao(id, false, principal)).rejects.toBeInstanceOf(EstadoInvalido);

    // O material chegou na sexta (20/11), mas o recebimento é registrado na segunda (23/11).
    await prisma.pedidoDeCompra.update({ where: { id: pedido }, data: { createdAt: new Date("2026-11-18T14:00:00Z") } });
    await compras.executarAcao(pedido, acaoDoPedidoSchema.parse({ acao: "confirmar_recebimento", ...await entregaCompleta(prisma, pedido), recebidoEm: "2026-11-20" }), principal, AGORA);
    const depois = await saldo(id);
    expect([depois.emEstoque.toFixed(3), depois.reservado.toFixed(3)]).toEqual(["12.000", "0.000"]);
    const baixa = await prisma.movimentacaoDeEstoque.findFirstOrThrow({ where: { itemId: id, pedidoId: pedido, tipo: "saida" }, select: { data: true } });
    expect(baixa.data.toISOString()).toBe("2026-11-20T04:00:00.000Z");
    expect(await prisma.reservaDeEstoque.findFirst({ where: { pedidoId: pedido }, select: { estado: true } })).toEqual({ estado: "baixada" });
    expect(await livro(id)).toEqual({ emEstoque: 12, reservado: 0 });
  }, PRAZO_MS);

  it("a retirada parcial consome só a quantidade indicada e o cancelamento libera o saldo", async () => {
    const id = await criarItem({ saldoInicial: "20", custoUnitario: "2.00" });
    const pedido = await pedidoAtendidoPeloEstoque(id, "8");
    await compras.executarAcao(pedido, { acao: "decidir_estoque", origem: "estoque" }, principal, AGORA);
    const dados = await entregaCompleta(prisma, pedido);
    dados.linhas[0]!.quantidade = "2.125";
    await compras.executarAcao(pedido, { acao: "confirmar_recebimento", ...dados, recebidoEm: "2026-11-23" }, principal, AGORA);
    expect(await livro(id)).toEqual({ emEstoque: 17.875, reservado: 5.875 });
    await compras.executarAcao(pedido, { acao: "cancelar" }, principal, AGORA);
    expect(await livro(id)).toEqual({ emEstoque: 17.875, reservado: 0 });
    expect((await saldo(id)).reservado.toString()).toBe("0");
  }, PRAZO_MS);

  it("cancelar o pedido libera a reserva", async () => {
    const id = await criarItem({ saldoInicial: "5", custoUnitario: "2.00" });
    const pedido = await pedidoAtendidoPeloEstoque(id, "5");
    await compras.executarAcao(pedido, acaoDoPedidoSchema.parse({ acao: "decidir_estoque", origem: "estoque" }), principal, AGORA);
    await compras.executarAcao(pedido, acaoDoPedidoSchema.parse({ acao: "cancelar", motivo: "Desistiu" }), principal, AGORA);
    expect((await saldo(id)).reservado.toFixed(3)).toBe("0.000");
    expect(await prisma.reservaDeEstoque.findFirst({ where: { pedidoId: pedido }, select: { estado: true } })).toEqual({ estado: "liberada" });
    expect(await livro(id)).toEqual({ emEstoque: 5, reservado: 0 });
  }, PRAZO_MS);

  it("não dá para atender pelo estoque o que o estoque não tem, e a etapa não muda", async () => {
    const id = await criarItem({ saldoInicial: "2", custoUnitario: "2.00" });
    const pedido = await pedidoAtendidoPeloEstoque(id, "5");
    expect((await compras.atendimento(pedido)).atendeTudo).toBe(false);
    await expect(compras.executarAcao(pedido, acaoDoPedidoSchema.parse({ acao: "decidir_estoque", origem: "estoque" }), principal, AGORA)).rejects.toBeInstanceOf(EstadoInvalido);
    expect(await prisma.pedidoDeCompra.findUniqueOrThrow({ where: { id: pedido }, select: { etapa: true } })).toEqual({ etapa: "analise_estoque" });
    expect(await prisma.reservaDeEstoque.count({ where: { pedidoId: pedido } })).toBe(0);
  }, PRAZO_MS);

  it("a análise soma as linhas do mesmo item e não conta item inativo (auditoria 27/11, S2 2)", async () => {
    const id = await criarItem({ saldoInicial: "5", custoUnitario: "2.00" });
    const pedido = await compras.criar(criarPedidoDeCompraSchema.parse({
      empresa: "plugga", titulo: `${marca} pedido`, destino: "interno", prazoEntregaDesejado: "2026-12-10",
      itens: [{ descricao: "primeira", quantidade: "4", itemDeEstoqueId: id }, { descricao: "segunda", quantidade: "4", itemDeEstoqueId: id }],
    }), principal, AGORA);
    await compras.executarAcao(pedido, acaoDoPedidoSchema.parse({ acao: "iniciar_analise" }), principal, AGORA);
    const analise = await compras.atendimento(pedido);
    // As duas linhas nascem juntas e a ordem entre elas é a do id; a primeira lida leva os 4, a outra o que sobra.
    expect(analise.itens.map((i) => [i.atende, i.motivo, i.pedidoDoItem])).toEqual([["4.000", null, "8.000"], ["1.000", "insuficiente", "8.000"]]);
    expect(analise.atendeTudo).toBe(false);
    // A análise e a reserva concordam: a reserva recusa o que a análise diz que não cobre.
    await expect(compras.executarAcao(pedido, acaoDoPedidoSchema.parse({ acao: "decidir_estoque", origem: "estoque" }), principal, AGORA)).rejects.toBeInstanceOf(EstadoInvalido);

    const inativo = await criarItem({ saldoInicial: "10", custoUnitario: "2.00" });
    const outro = await pedidoAtendidoPeloEstoque(inativo, "3");
    await estoque.mudarSituacao(inativo, false, principal);
    const doInativo = await compras.atendimento(outro);
    expect(doInativo.itens.map((i) => [i.atende, i.motivo])).toEqual([["0.000", "inativo"]]);
    expect(doInativo.atendeTudo).toBe(false);
  }, PRAZO_MS);

  it("vincular depois: a linha sem unidade adota a do item; a em outra unidade é recusada (fatia 3c)", async () => {
    const id = await criarItem();
    const pedido = await compras.criar(criarPedidoDeCompraSchema.parse({
      empresa: "plugga", titulo: `${marca} pedido`, destino: "interno", prazoEntregaDesejado: "2026-12-10",
      itens: [{ descricao: "sem unidade", quantidade: "1" }, { descricao: "em caixas", quantidade: "2", unidade: "cx" }],
    }), principal, AGORA);
    const linhas = await prisma.itemDePedido.findMany({ where: { pedidoId: pedido }, select: { id: true, descricao: true }, orderBy: { quantidade: "asc" } });
    await expect(compras.vincularItens(pedido, { itens: [{ itemDoPedidoId: linhas[1]!.id, itemDeEstoqueId: id }] }, principal)).rejects.toThrow(/“em caixas” está em cx/);
    // Ids em maiúsculas (o contrato aceita): a conferência não pode perdê-los (revisão leva 9).
    await expect(compras.vincularItens(pedido, { itens: [{ itemDoPedidoId: linhas[1]!.id.toUpperCase(), itemDeEstoqueId: id.toUpperCase() }] }, principal)).rejects.toThrow(/“em caixas” está em cx/);
    await compras.vincularItens(pedido, { itens: [{ itemDoPedidoId: linhas[0]!.id, itemDeEstoqueId: id }] }, principal);
    const depois = await prisma.itemDePedido.findMany({ where: { pedidoId: pedido }, select: { unidade: true, itemDeEstoqueId: true }, orderBy: { quantidade: "asc" } });
    expect(depois).toEqual([{ unidade: "m", itemDeEstoqueId: id }, { unidade: "cx", itemDeEstoqueId: null }]);
  }, PRAZO_MS);

  it("abrir pedido de um item repõe o que falta e separa os filtros Estoque e Uso interno", async () => {
    const id = await criarItem({ saldoInicial: "3", custoUnitario: "8.00" });
    const interno = await pedidoAtendidoPeloEstoque(id, "1");
    const servico = new EstoqueService(estoque, compras, () => AGORA);
    const { pedidoId } = await servico.abrirPedido(id, { prazoEntregaDesejado: "2026-12-10" }, principal);
    reposicoesCriadas.push(pedidoId);
    const { linha } = await compras.detalhe(pedidoId);
    expect(linha).toMatchObject({ reposicaoEstoque: true, destino: "interno", obraId: null, clientId: null });
    expect(linha.itens[0]!.quantidade.toString()).toBe("7");
    for (const destino of ["interno", "estoque"] as const) {
      const pedidos = await prisma.pedidoDeCompra.findMany({ where: { ...compras.filtroDaLista({ destino }), id: { in: [interno, pedidoId] } }, select: { id: true } });
      expect(pedidos).toEqual([{ id: destino === "interno" ? interno : pedidoId }]);
    }
  });

  it("não converte uso interno por vínculo e trava a troca de destino com movimento", async () => {
    const id = await criarItem();
    const pedido = await pedidoAtendidoPeloEstoque(id, "3");
    const detalhe = () => compras.detalhe(pedido);
    expect((await detalhe()).linha.reposicaoEstoque).toBe(false);
    await compras.editar(pedido, { destino: "estoque" }, principal, AGORA);
    expect((await detalhe()).linha.reposicaoEstoque).toBe(true);
    await compras.editar(pedido, { destino: "interno" }, principal, AGORA);
    await mover({ tipo: "entrada", itemId: id, quantidade: "1", custoUnitario: "14.00", origem: { tipo: "compra", pedidoId: pedido } });
    await expect(compras.editar(pedido, { destino: "estoque" }, principal, AGORA)).rejects.toThrow(/movimentação/);
    expect((await detalhe()).linha.reposicaoEstoque).toBe(false);
  });

  it("reposição exige vínculo, impede reserva própria e entrada manual e recebe por parcela", async () => {
    const id = await criarItem({ saldoInicial: "10", custoUnitario: "10.00" });
    const base = { empresa: "plugga", titulo: `${marca} reposição`, prazoEntregaDesejado: "2026-12-10", destino: "estoque" };
    const item = { descricao: "material", quantidade: "10", itemDeEstoqueId: id };
    const criar = (dados: unknown) => compras.criar(criarPedidoDeCompraSchema.parse(dados), principal, AGORA);
    expect(criarPedidoDeCompraSchema.safeParse({ ...base, itens: [{ ...item, itemDeEstoqueId: null }] }).success).toBe(false);
    await expect(criar({ ...base, empresa: "waze", itens: [item] })).rejects.toThrow();
    await expect(criar({ ...base, itens: [{ ...item, unidade: "kg" }] })).rejects.toThrow();
    const pedido = await criar({ ...base, itens: [item] });
    const agir = (a: unknown) => naSessao(() => compras.executarAcao(pedido, acaoDoPedidoSchema.parse(a), principal, AGORA));
    const linha = await prisma.itemDePedido.findFirstOrThrow({ where: { pedidoId: pedido } });
    await expect(compras.editar(pedido, { empresa: "waze" }, principal, AGORA)).rejects.toThrow();
    await expect(compras.editar(pedido, { itens: [{ descricao: "sem vínculo", quantidade: "1" }] }, principal, AGORA)).rejects.toThrow();
    await expect(compras.vincularItens(pedido, { itens: [{ itemDoPedidoId: linha.id, itemDeEstoqueId: null }] }, principal)).rejects.toThrow();
    await agir({ acao: "iniciar_analise" });
    await expect(agir({ acao: "decidir_estoque", origem: "estoque" })).rejects.toThrow(/reposição/i);
    await expect(agir({ acao: "decidir_estoque", origem: "misto", divisao: [
      { itemDoPedidoId: linha.id, itemDeEstoqueId: id, quantidade: "10", reservar: "5" },
    ] })).rejects.toThrow(/reposição/i);
    await prisma.itemDeEstoque.update({ where: { id }, data: { ativo: false } });
    await expect(agir({ acao: "decidir_estoque", origem: "aquisicao" })).rejects.toThrow();
    await prisma.itemDeEstoque.update({ where: { id }, data: { ativo: true } });
    await agir({ acao: "decidir_estoque", origem: "aquisicao" });
    await expect(compras.editar(pedido, { destino: "interno" }, principal, AGORA)).rejects.toThrow();
    await expect(prisma.pedidoDeCompra.update({ where: { id: pedido }, data: { reposicaoEstoque: false } })).rejects.toThrow(/DESTINO_REPOSICAO/);
    expect(await naSessao(() => estoque.pedidosParaEntrada(id))).toEqual([]);
    await expect(mover({ tipo: "entrada", itemId: id, quantidade: "1", custoUnitario: "15.00", origem: { tipo: "compra", pedidoId: pedido } })).rejects.toThrow(/reposição/i);
    const fornecedor = await prisma.fornecedor.create({ data: { nome: `${marca} fornecedor`, categoria: "servico" } });
    try {
      const cotacao = await compras.registrarCotacao(pedido, { fornecedorId: fornecedor.id, valor: "200.00" }, { chave: `${marca}/rep`, nome: "c.pdf", tamanho: 1, tipo: "application/pdf" }, principal);
      for (const acao of [{ acao: "selecionar_cotacao", cotacaoId: cotacao }, { acao: "enviar_para_aprovacao" }, { acao: "aprovar" }]) await agir(acao);
      await pagarPedidoDoEstoque(pedido, AGORA);
      const comFinanceiro = new PrismaComprasRepository(prisma, auditoria, movimentos, new PrismaContaDaCompraRepository(auditoria));
      await expect(naSessao(() => comFinanceiro.editar(pedido, { destino: "interno" }, principal, AGORA))).rejects.toThrow(/conta a pagar/);
      await expect(prisma.pedidoDeCompra.update({ where: { id: pedido }, data: { reposicaoEstoque: false } })).rejects.toThrow(/DESTINO_DO_PEDIDO_COM_CONTA/);
      const entrega = { acao: "confirmar_recebimento", operacaoId: randomUUID(), versao: 0, linhas: [{ itemDoPedidoId: linha.id, quantidade: "5" }], recebidoEm: "2026-11-23", valorFaturado: "100.00" };
      await expect(agir(entrega)).rejects.toThrow(/reposição/i);
      const entrada = { itemDoPedidoId: linha.id, quantidade: "5", custoUnitario: "20.00" };
      await expect(agir({ ...entrega, entradaNoEstoque: [{ ...entrada, quantidade: "4" }] })).rejects.toThrow(/reposição/i);
      await agir({ ...entrega, entradaNoEstoque: [entrada] });
      await agir({ ...entrega, entradaNoEstoque: [entrada] });
      expect((await saldo(id)).emEstoque.toString()).toBe("15");
      await agir({ ...entrega, versao: 1, operacaoId: randomUUID(), entradaNoEstoque: [entrada] });
      expect((await saldo(id)).emEstoque.toString()).toBe("20");
      expect(await prisma.movimentacaoDeEstoque.count({ where: { pedidoId: pedido } })).toBe(2);
    } finally {
      await prisma.$transaction(async (tx) => {
        await tx.$executeRawUnsafe("SET LOCAL session_replication_role = replica");
        await tx.pedidoDeCompra.updateMany({ where: { id: pedido }, data: { cotacaoSelecionadaId: null } });
        await limparContas(tx, [pedido]);
        await tx.cotacaoDeCompra.deleteMany({ where: { pedidoId: pedido } });
        await tx.fornecedor.delete({ where: { id: fornecedor.id } });
      });
    }
  });

  it("o recebimento de aquisição dá entrada com o custo da compra", async () => {
    const id = await criarItem({ saldoInicial: "10", custoUnitario: "10.00" });
    const pedido = await pedidoAtendidoPeloEstoque(id, "10");
    const itemDoPedido = (await prisma.itemDePedido.findFirstOrThrow({ where: { pedidoId: pedido }, select: { id: true } })).id;
    await compras.executarAcao(pedido, acaoDoPedidoSchema.parse({ acao: "decidir_estoque", origem: "aquisicao" }), principal, AGORA);
    const fornecedor = await prisma.fornecedor.create({ data: { nome: `${marca} fornecedor`, categoria: "servico" } });
    try {
      const cotacao = await compras.registrarCotacao(pedido, { fornecedorId: fornecedor.id, valor: "200.00" }, { chave: `${marca}/c`, nome: "c.pdf", tamanho: 1, tipo: "application/pdf" }, principal);
      for (const acao of [{ acao: "selecionar_cotacao", cotacaoId: cotacao }, { acao: "enviar_para_aprovacao" }, { acao: "aprovar" }]) {
        await compras.executarAcao(pedido, acaoDoPedidoSchema.parse(acao), principal, AGORA);
      }
      await pagarPedidoDoEstoque(pedido, AGORA);
      await naSessao(() => compras.executarAcao(pedido, acaoDoPedidoSchema.parse({
        acao: "confirmar_recebimento", operacaoId: randomUUID(), versao: 0, linhas: [{ itemDoPedidoId: itemDoPedido, quantidade: "10" }], recebidoEm: "2026-11-23", valorFaturado: "200.00", entradaNoEstoque: [{ itemDoPedidoId: itemDoPedido, quantidade: "10", custoUnitario: "20.00" }],
      }), principal, AGORA));
      const depois = await saldo(id);
      expect([depois.emEstoque.toFixed(3), depois.custoMedio?.toFixed(4)]).toEqual(["20.000", "15.0000"]);
      expect(await prisma.movimentacaoDeEstoque.findFirst({ where: { itemId: id, pedidoId: pedido }, select: { tipo: true, origem: true } })).toEqual({ tipo: "entrada", origem: "compra" });
    } finally {
      await prisma.$transaction(async (tx) => {
        await tx.$executeRawUnsafe("SET LOCAL session_replication_role = replica");
        await tx.pedidoDeCompra.updateMany({ where: { id: pedido }, data: { cotacaoSelecionadaId: null } });
        await limparContas(tx, [pedido]);
        await tx.cotacaoDeCompra.deleteMany({ where: { pedidoId: pedido } });
        await tx.fornecedor.delete({ where: { id: fornecedor.id } });
      });
    }
  }, PRAZO_MS);

  it.each([true, false])("misto no projeto, só a compra mais o custo consumido, cancelar após parcial %s", async (cancelar) => {
    const item = await criarItem({ saldoInicial: "180", custoUnitario: "2.00" });
    const obraId = (await prisma.obra.create({ data: { nome: `${marca} projeto misto`, companyId: "plugga" } })).id;
    const pedido = await compras.criar(criarPedidoDeCompraSchema.parse({
      empresa: "plugga", titulo: `${marca} misto`, destino: "obra", obraId, prazoEntregaDesejado: "2026-12-10",
      itens: [{ descricao: "cabo", quantidade: "300", itemDeEstoqueId: item }],
    }), principal, AGORA);
    const { id } = await prisma.itemDePedido.findFirstOrThrow({ where: { pedidoId: pedido } });
    const repositorio = new PrismaComprasRepository(prisma, auditoria, movimentos, new PrismaContaDaCompraRepository(auditoria));
    const agir = (a: unknown) => naSessao(() => repositorio.executarAcao(pedido, acaoDoPedidoSchema.parse(a), principal, AGORA));
    await agir({ acao: "iniciar_analise" });
    await agir({ acao: "decidir_estoque", origem: "misto", divisao: [{ itemDoPedidoId: id, quantidade: "300", itemDeEstoqueId: item, reservar: "180" }] });
    const fornecedor = await prisma.fornecedor.create({ data: { nome: `${marca} misto`, categoria: "servico" } });
    try {
      const cotar = (escopoCompra?: string) => compras.registrarCotacao(pedido, { fornecedorId: fornecedor.id, valor: "360.00", valorFrete: "10.00", escopoCompra },
        { chave: `${marca}/misto`, nome: "m.pdf", tamanho: 1, tipo: "application/pdf" }, principal);
      await expect(cotar()).rejects.toThrow(/restante/);
      await expect(cotar(id + ":300.000")).rejects.toThrow(/restante/);
      const cotacaoId = await cotar(id + ":120.000");
      const enviar = async () => { await agir({ acao: "selecionar_cotacao", cotacaoId }); await agir({ acao: "enviar_para_aprovacao" }); };
      await enviar();
      await agir({ acao: "revisar", motivo: "Conferir o frete" });
      expect((await saldo(item)).reservado.toString()).toBe("180");
      await enviar();
      await agir({ acao: "aprovar" });
      const contas = await prisma.lancamento.findMany({ where: { pedidoDeCompraId: pedido } });
      expect(contas.map((c) => c.valor.toFixed(2))).toEqual(["370.00"]);
      await pagarPedidoDoEstoque(pedido, AGORA);
      const receber = (versao: number, quantidade: string, daReserva: string, valorFaturado?: string) => agir({
        acao: "confirmar_recebimento", operacaoId: randomUUID(), versao, recebidoEm: "2026-11-23", valorFaturado,
        linhas: [{ itemDoPedidoId: id, quantidade, daReserva }],
      });
      await expect(receber(0, "181", "181")).rejects.toThrow(/saldo/);
      await expect(receber(0, "122", "1", "370.00")).rejects.toThrow(/saldo/);
      await receber(0, "30", "30");
      expect((await saldo(item)).reservado.toString()).toBe("150");
      if (cancelar) await agir({ acao: "cancelar" });
      else await receber(1, "270", "150", "370.00");
      const fim = await saldo(item);
      expect(fim.reservado.toString()).toBe("0");
      expect(fim.emEstoque.toString()).toBe(cancelar ? "150" : "0");
      const centro = new CentroDeCustoService(new PrismaCentroDeCustoRepository(prisma), () => AGORA);
      const { projeto } = await naSessao(() => centro.obter(obraId));
      expect(projeto.material).toMatchObject([{ valor: cancelar ? "60.00" : "360.00" }]);
      expect(projeto.resumo.gasto).toBe(cancelar ? "430.00" : "730.00");
    } finally {
      await prisma.$transaction(async (tx) => {
        await tx.$executeRawUnsafe("SET LOCAL session_replication_role = replica");
        await tx.pedidoDeCompra.update({ where: { id: pedido }, data: { cotacaoSelecionadaId: null } });
        await limparContas(tx, [pedido]);
        await tx.cotacaoDeCompra.deleteMany({ where: { pedidoId: pedido } });
        await tx.fornecedor.delete({ where: { id: fornecedor.id } });
      });
    }
  });

  it("pedido de projeto não dá entrada no estoque: o recebimento, a entrada manual e o banco recusam (PLU-362)", async () => {
    const id = await criarItem({ saldoInicial: "10", custoUnitario: "10.00" });
    const obraId = (await prisma.obra.create({ data: { nome: `${marca} projeto`, companyId: "plugga" } })).id;
    const pedido = await compras.criar(criarPedidoDeCompraSchema.parse({
      empresa: "plugga", titulo: `${marca} pedido de projeto`, destino: "obra", obraId, prazoEntregaDesejado: "2026-12-10",
      itens: [{ descricao: "material", quantidade: "10", itemDeEstoqueId: id }],
    }), principal, AGORA);
    const itemDoPedido = (await prisma.itemDePedido.findFirstOrThrow({ where: { pedidoId: pedido }, select: { id: true } })).id;
    await compras.executarAcao(pedido, acaoDoPedidoSchema.parse({ acao: "iniciar_analise" }), principal, AGORA);
    await compras.executarAcao(pedido, acaoDoPedidoSchema.parse({ acao: "decidir_estoque", origem: "aquisicao" }), principal, AGORA);
    const fornecedor = await prisma.fornecedor.create({ data: { nome: `${marca} fornecedor projeto`, categoria: "servico" } });
    const dadosDoRecebimento = { acao: "confirmar_recebimento", operacaoId: randomUUID(), versao: 0, linhas: [{ itemDoPedidoId: itemDoPedido, quantidade: "10" }], recebidoEm: "2026-11-23", valorFaturado: "200.00" };
    try {
      const cotacao = await compras.registrarCotacao(pedido, { fornecedorId: fornecedor.id, valor: "200.00" }, { chave: `${marca}/p`, nome: "p.pdf", tamanho: 1, tipo: "application/pdf" }, principal);
      for (const acao of [{ acao: "selecionar_cotacao", cotacaoId: cotacao }, { acao: "enviar_para_aprovacao" }, { acao: "aprovar" }]) {
        await naSessao(() => compras.executarAcao(pedido, acaoDoPedidoSchema.parse(acao), principal, AGORA));
      }
      await pagarPedidoDoEstoque(pedido, AGORA);
      // Recebimento: pedir a entrada no estoque é recusado com a regra, e nada muda (a ação roda numa transação).
      await expect(naSessao(() => compras.executarAcao(pedido, acaoDoPedidoSchema.parse({
        ...dadosDoRecebimento, entradaNoEstoque: [{ itemDoPedidoId: itemDoPedido, quantidade: "10", custoUnitario: "20.00" }],
      }), principal, AGORA))).rejects.toThrow(/Pedido de projeto não dá entrada no estoque/);
      expect((await saldo(id)).emEstoque.toFixed(3)).toBe("10.000");
      expect((await prisma.pedidoDeCompra.findUniqueOrThrow({ where: { id: pedido }, select: { etapa: true } })).etapa).toBe("retirada");
      expect(await prisma.movimentacaoDeEstoque.count({ where: { pedidoId: pedido } })).toBe(0);

      // Entrada manual de origem Compra ligada ao pedido: recusada, e o pedido nem aparece na escolha do Estoque.
      await expect(mover({ tipo: "entrada", itemId: id, quantidade: "1", custoUnitario: "1.00", origem: { tipo: "compra", pedidoId: pedido } }))
        .rejects.toThrow(/Pedido de projeto não dá entrada no estoque/);
      expect((await naSessao(() => estoque.pedidosParaEntrada(id))).map((p) => p.id)).not.toContain(pedido);

      // O banco não deixa passar nem por SQL direto.
      await expect(prisma.movimentacaoDeEstoque.create({ data: {
        itemId: id, tipo: "entrada", data: AGORA, quantidade: "1", custoUnitario: "1.00", custoMedioNoMomento: "10.00", origem: "compra", pedidoId: pedido, saldoDepois: "11", registradaPorId: principal.id, registradaEm: AGORA,
      } })).rejects.toThrow(/ENTRADA_EM_PEDIDO_DE_PROJETO/);

      // A sobra volta por entrada manual sem ligar ao pedido; o recebimento sem entrada conclui o pedido.
      await mover({ tipo: "entrada", itemId: id, quantidade: "2", custoUnitario: "10.00", origem: { tipo: "devolucao" } });
      expect((await saldo(id)).emEstoque.toFixed(3)).toBe("12.000");
      await naSessao(() => compras.executarAcao(pedido, acaoDoPedidoSchema.parse(dadosDoRecebimento), principal, AGORA));
      expect((await prisma.pedidoDeCompra.findUniqueOrThrow({ where: { id: pedido }, select: { etapa: true } })).etapa).toBe("concluido");
    } finally {
      await prisma.$transaction(async (tx) => {
        await tx.$executeRawUnsafe("SET LOCAL session_replication_role = replica");
        await tx.pedidoDeCompra.updateMany({ where: { id: pedido }, data: { cotacaoSelecionadaId: null } });
        await limparContas(tx, [pedido]);
        await tx.cotacaoDeCompra.deleteMany({ where: { pedidoId: pedido } });
        await tx.fornecedor.delete({ where: { id: fornecedor.id } });
      });
    }
  }, PRAZO_MS);

  it("um pedido não entra no estoque mais do que pediu: entrada manual + recebimento", async () => {
    const id = await criarItem();
    const pedido = await pedidoAtendidoPeloEstoque(id, "10");
    await mover({ tipo: "entrada", itemId: id, quantidade: "6", custoUnitario: "1.00", origem: { tipo: "compra", pedidoId: pedido } });
    await expect(mover({ tipo: "entrada", itemId: id, quantidade: "5", custoUnitario: "1.00", origem: { tipo: "compra", pedidoId: pedido } }))
      .rejects.toThrow(/já deu entrada de 6\.000 m/);
    await mover({ tipo: "entrada", itemId: id, quantidade: "4", custoUnitario: "1.00", origem: { tipo: "compra", pedidoId: pedido } });
    expect((await saldo(id)).emEstoque.toFixed(3)).toBe("10.000");

    const outro = await criarItem();
    await expect(mover({ tipo: "entrada", itemId: outro, quantidade: "1", custoUnitario: "1.00", origem: { tipo: "compra", pedidoId: pedido } }))
      .rejects.toBeInstanceOf(RequisicaoInvalida);
  }, PRAZO_MS);

  it("item de estoque de outra empresa não pode ser vinculado ao pedido", async () => {
    const daWaze = await criarItem({ empresa: "waze" });
    await expect(compras.criar(criarPedidoDeCompraSchema.parse({
      empresa: "plugga", titulo: `${marca} pedido`, destino: "interno", prazoEntregaDesejado: "2026-12-10",
      itens: [{ descricao: "x", quantidade: "1", itemDeEstoqueId: daWaze }],
    }), principal, AGORA)).rejects.toBeInstanceOf(RequisicaoInvalida);
  }, PRAZO_MS);

  describe("devolução ao estoque ligada ao projeto (Centro de custo)", () => {
    const centro = new CentroDeCustoService(new PrismaCentroDeCustoRepository(prisma), () => AGORA);
    const material = async (obraId: string) => (await naSessao(() => centro.obter(obraId))).projeto;
    const novoProjeto = async (nome: string) => (await prisma.obra.create({ data: { nome: `${marca} ${nome}`, companyId: "plugga" } })).id;
    const devolver = (itemId: string, obraId: string, quantidade: string, extra: Record<string, unknown> = {}) =>
      mover({ tipo: "entrada", itemId, quantidade, origem: { tipo: "devolucao", obraId }, ...extra });
    const usar = (itemId: string, obraId: string, quantidade: string) => mover({ tipo: "saida", itemId, quantidade, destino: { tipo: "obra", obraId } });

    it("abate a quantidade e o valor do projeto, volta pelo custo médio do item e o estoque cresce igual", async () => {
      const item = await criarItem({ saldoInicial: "20", custoUnitario: "10.00" });
      const obraId = await novoProjeto("devolve");
      await usar(item, obraId, "8");
      expect((await material(obraId)).material).toMatchObject([{ itemId: item, quantidade: "8", valor: "80.00", custoUnitario: "10" }]);
      // O custo médio do item muda depois da saída: 12 a 10,00 + 10 a 20,00 = 14,5455.
      await mover({ tipo: "entrada", itemId: item, quantidade: "10", custoUnitario: "20.00", origem: { tipo: "outra" } });
      const antes = await saldo(item);
      expect(antes.custoMedio?.toFixed(4)).toBe("14.5455");

      // Sem custo na devolução: ela volta pelo custo médio do item de agora, que não muda com ela.
      await devolver(item, obraId, "3");
      const depois = await saldo(item);
      expect([depois.emEstoque.toFixed(3), depois.custoMedio?.toFixed(4)]).toEqual(["25.000", "14.5455"]);
      const entrada = await prisma.movimentacaoDeEstoque.findFirstOrThrow({ where: { itemId: item, origem: "devolucao" }, select: { obraId: true, custoUnitario: true, quantidade: true, tipo: true } });
      expect(entrada).toMatchObject({ tipo: "entrada", obraId });
      expect(entrada.custoUnitario?.toFixed(4)).toBe("14.5455");

      // O projeto fica com 5 dos 8, ao custo pelo qual foi cobrado (80 × 5 ÷ 8 = 50,00), e o resumo acompanha.
      const projeto = await material(obraId);
      expect(projeto.material).toMatchObject([{ itemId: item, quantidade: "5", valor: "50.00", custoUnitario: "10" }]);
      expect(projeto.resumo).toMatchObject({ material: "50.00", gasto: "50.00", resultado: "-50.00", comprometido: "50.00" });
      expect(projeto.contagens.material).toBe(1);
      expect(await livro(item)).toEqual({ emEstoque: 25, reservado: 0 });
    }, PRAZO_MS);

    it("não devolve mais do que o projeto usou; devolver tudo tira o item do projeto, e nada mais se devolve", async () => {
      const item = await criarItem({ saldoInicial: "20", custoUnitario: "10.00" });
      const obraId = await novoProjeto("tudo");
      await usar(item, obraId, "5");
      await devolver(item, obraId, "2");
      const antes = await saldo(item);
      const passou = await devolver(item, obraId, "3.001").catch((e: unknown) => e);
      expect(passou).toBeInstanceOf(EstadoInvalido);
      expect(passou).toMatchObject({ message: expect.stringContaining("passa do que o projeto usou (3 m)"), detalhes: [{ campo: "quantidade" }] });
      expect((await saldo(item)).emEstoque.toFixed(3)).toBe(antes.emEstoque.toFixed(3));
      await devolver(item, obraId, "3");
      const vazio = await material(obraId);
      expect(vazio.material).toEqual([]);
      expect(vazio.resumo).toMatchObject({ material: "0.00", gasto: "0.00" });
      expect(vazio.contagens.material).toBe(0);
      await expect(devolver(item, obraId, "1")).rejects.toThrow(/não tem este item para devolver/);
      expect(await livro(item)).toEqual({ emEstoque: 20, reservado: 0 });
    }, PRAZO_MS);

    it("item que o projeto nunca usou, e a mesma devolução em outro projeto, não vale", async () => {
      const item = await criarItem({ saldoInicial: "20", custoUnitario: "10.00" });
      const a = await novoProjeto("a");
      const b = await novoProjeto("b");
      await usar(item, a, "4");
      await expect(devolver(item, b, "1")).rejects.toBeInstanceOf(EstadoInvalido);
      // O que o B devolvesse não abate o A, e o A segue com as 4.
      expect((await material(a)).material).toMatchObject([{ quantidade: "4", valor: "40.00" }]);
      const outraEmpresa = (await prisma.obra.create({ data: { nome: `${marca} de outra empresa`, companyId: "waze" } })).id;
      await expect(devolver(item, outraEmpresa, "1")).rejects.toBeInstanceOf(RequisicaoInvalida);
    }, PRAZO_MS);

    it("duas devoluções ao mesmo tempo não passam juntas do que o projeto usou", async () => {
      const item = await criarItem({ saldoInicial: "20", custoUnitario: "10.00" });
      const obraId = await novoProjeto("corrida");
      await usar(item, obraId, "5");
      const r = await Promise.allSettled([devolver(item, obraId, "3"), devolver(item, obraId, "3")]);
      expect(r.filter((x) => x.status === "fulfilled")).toHaveLength(1);
      expect(r.find((x) => x.status === "rejected")).toMatchObject({ reason: expect.any(EstadoInvalido) });
      expect((await material(obraId)).material).toMatchObject([{ quantidade: "2", valor: "20.00" }]);
      expect(await livro(item)).toEqual({ emEstoque: 18, reservado: 0 });
    }, PRAZO_MS);

    it("as saídas do mesmo item viram uma linha; a devolução é proporcional ao custo médio do que saiu", async () => {
      const item = await criarItem({ saldoInicial: "10", custoUnitario: "10.00" });
      const obraId = await novoProjeto("duas saidas");
      await usar(item, obraId, "2");
      await mover({ tipo: "entrada", itemId: item, quantidade: "8", custoUnitario: "20.00", origem: { tipo: "outra" } });
      await usar(item, obraId, "2");
      // 2 a 10,00 + 2 a 15,00 (o custo médio do item subiu com a compra) = 50,00 em 4: custo médio das saídas 12,50.
      expect((await material(obraId)).material).toMatchObject([{ itemId: item, quantidade: "4", valor: "50.00", custoUnitario: "12.5" }]);
      await devolver(item, obraId, "1");
      expect((await material(obraId)).material).toMatchObject([{ quantidade: "3", valor: "37.50" }]);
      expect((await material(obraId)).resumo.material).toBe("37.50");
    }, PRAZO_MS);

    it("item que nunca teve custo: a devolução pede o custo; com ele entra e o custo vira o do item", async () => {
      const item = await criarItem();
      const obraId = await novoProjeto("sem custo");
      // Sem custo no cadastro: o saldo vem de um ajuste, e a saída sai por 0.
      await mover({ tipo: "ajuste", itemId: item, saldoContado: "6", observacao: "Contagem" });
      await usar(item, obraId, "4");
      const semCusto = await devolver(item, obraId, "1").catch((e: unknown) => e);
      expect(semCusto).toBeInstanceOf(RequisicaoInvalida);
      expect(semCusto).toMatchObject({ detalhes: [{ campo: "custoUnitario" }] });
      await devolver(item, obraId, "1", { custoUnitario: "5.00" });
      const depois = await saldo(item);
      expect([depois.emEstoque.toFixed(3), depois.custoMedio?.toFixed(4)]).toEqual(["3.000", "5.0000"]);
      expect((await material(obraId)).material).toMatchObject([{ quantidade: "3", valor: "0.00", custoUnitario: "0", custoMedioDoItem: "5" }]);
    }, PRAZO_MS);

    it("o custo informado não vale quando o item tem custo médio: a devolução volta por ele", async () => {
      const item = await criarItem({ saldoInicial: "10", custoUnitario: "10.00" });
      const obraId = await novoProjeto("custo do item");
      await usar(item, obraId, "4");
      await devolver(item, obraId, "2", { custoUnitario: "99.00" });
      const entrada = await prisma.movimentacaoDeEstoque.findFirstOrThrow({ where: { itemId: item, origem: "devolucao" }, select: { custoUnitario: true } });
      expect(entrada.custoUnitario?.toFixed(4)).toBe("10.0000");
    }, PRAZO_MS);

    it("a devolução sem projeto continua pedindo o custo e não abate nenhum projeto; o texto da movimentação diz de qual projeto voltou", async () => {
      const item = await criarItem({ saldoInicial: "10", custoUnitario: "10.00" });
      const obraId = await novoProjeto("texto");
      await usar(item, obraId, "4");
      expect(registrarMovimentacaoSchema.safeParse({ tipo: "entrada", itemId: item, quantidade: "1", origem: { tipo: "devolucao" } }).success).toBe(false);
      await mover({ tipo: "entrada", itemId: item, quantidade: "1", custoUnitario: "10.00", origem: { tipo: "devolucao" } });
      expect((await material(obraId)).material).toMatchObject([{ quantidade: "4" }]);
      await devolver(item, obraId, "1");
      const id = (await prisma.movimentacaoDeEstoque.findFirstOrThrow({ where: { itemId: item, origem: "devolucao", obraId }, select: { id: true } })).id;
      expect((await naSessao(() => estoque.movimentacao(id))).origemOuDestino).toBe(`Devolução · ${marca} texto`);
    }, PRAZO_MS);
  });
});

/**
 * O mesmo Estoque no login da aplicação (sem ser dono, com RLS), com quem só
 * tem a tela de Estoque. A auditoria de 27/11/2026 (S2 1) achou que esse perfil
 * não registrava entrada ligada a pedido: o limite lia `itens_de_pedido`, que
 * a política de leitura não abre para Estoque.
 */
describe.skipIf(!HABILITADO)("estoque: operador só com a tela de Estoque, no login da aplicação", () => {
  const root = new PrismaClient();
  const marca = `estrls_${randomBytes(6).toString("hex")}`;
  const login = `${marca}_app`;
  const pessoas = new Map<string, { id: string; hash: string; acesso: Acesso }>();
  let app: PrismaService;
  let estoque: PrismaEstoqueRepository;
  let compras: PrismaComprasRepository;
  // Compras e Estoque de verdade, que seguram a transação aberta ao gravar o evento armado:
  // a operação já mudou o banco e ainda não confirmou, a janela da corrida. Sem esperas fixas:
  // o teste confere em pg_locks que a outra operação está parada numa trava e só então libera.
  let comprasLento: PrismaComprasRepository;
  let estoqueLento: PrismaEstoqueRepository;
  const lenta = new (class extends AuditAppender {
    private alvo: string | null = null;
    private avisar: ((pid: number) => void) | null = null;
    private soltar: (() => void) | null = null;
    /** A próxima gravação do evento segura a transação até `liberar()`; a promessa resolve com o PID do backend que segura. */
    armar(evento: string): Promise<number> {
      this.alvo = evento;
      return new Promise((r) => { this.avisar = r; });
    }
    liberar(): void {
      this.alvo = null;
      this.soltar?.();
      this.soltar = null;
    }
    override async append(tx: Parameters<AuditAppender["append"]>[0], evento: Parameters<AuditAppender["append"]>[1]): Promise<void> {
      await super.append(tx, evento);
      if (evento.eventName !== this.alvo) return;
      this.alvo = null;
      const [{ pid }] = (await tx.$queryRaw<{ pid: number }[]>`SELECT pg_backend_pid() AS pid`) as [{ pid: number }];
      await new Promise<void>((r) => { this.soltar = r; this.avisar?.(pid); });
    }
  })();
  let ambienteValidado = false;
  const depois = (ms: number) => new Promise((r) => setTimeout(r, ms));
  /**
   * Espera um backend ficar parado numa trava SEGURADA pelo PID indicado (do
   * tipo indicado, se houver): identifica os participantes, não "alguma trava".
   * O limite fica bem abaixo do prazo das transações do teste (PRAZO_DA_TRANSACAO).
   */
  const esperandoTrava = async (quemSegura: number, tipo: "advisory" | null = null) => {
    const limite = Date.now() + PRAZO_DA_BARREIRA;
    while (Date.now() < limite) {
      const [r] = await root.$queryRaw<{ n: number }[]>`
        SELECT count(*)::int AS n FROM pg_locks l
        WHERE NOT l.granted AND ${quemSegura}::int = ANY(pg_blocking_pids(l.pid)) AND (${tipo}::text IS NULL OR l.locktype = ${tipo}::text)`;
      if (r!.n > 0) return;
      await depois(25);
    }
    throw new Error(`nenhuma operação ficou esperando ${tipo ?? "uma"} trava do backend ${quemSegura}`);
  };
  /** Arma o evento, dispara a operação que segura, espera chegar, dispara a concorrente e só libera quando ela está esperando a que segura. */
  const corrida = async <A, B>(evento: string, segura: () => Promise<A>, concorrente: () => Promise<B>, tipo: "advisory" | null = null) => {
    const chegou = lenta.armar(evento);
    const primeira = segura();
    const falhouAntes = primeira.then(() => { throw new Error("a operação terminou sem passar pelo evento armado"); }, (erro: unknown) => { throw erro; });
    try {
      const pid = await Promise.race([chegou, falhouAntes]);
      const segunda = concorrente();
      segunda.catch(() => undefined);
      await esperandoTrava(pid, tipo);
      lenta.liberar();
      return await Promise.allSettled([primeira, segunda]);
    } finally {
      lenta.liberar();
      falhouAntes.catch(() => undefined);
    }
  };

  const principal = (nome: string): AuthPrincipal => ({ id: pessoas.get(nome)!.id, kind: "user", acesso: pessoas.get(nome)!.acesso });
  const como = <T>(nome: string, fazer: () => Promise<T>) => contextoBanco.run({ sessionHash: pessoas.get(nome)!.hash, agentHash: undefined }, fazer);
  const criarItem = (dados: Record<string, unknown> = {}) => como("estoque", () => estoque.criar(criarItemDeEstoqueSchema.parse({
    empresa: "plugga", codigo: `${marca}-${randomBytes(2).toString("hex")}`.toUpperCase().replace(/_/g, "-"), nome: `${marca} item`, categoria: "material_eletrico", unidade: "m", estoqueMinimo: "0", ...dados,
  }), principal("estoque"), AGORA));
  const entrada = (itemId: string, quantidade: string, pedidoId: string) => como("estoque", () => estoque.registrarMovimentacao(registrarMovimentacaoSchema.parse({
    tipo: "entrada", itemId, quantidade, custoUnitario: "1.00", origem: { tipo: "compra", pedidoId },
  }), principal("estoque"), AGORA));
  const pedidoCom = (itens: { quantidade: string; itemDeEstoqueId?: string }[], empresa = "plugga") => como("compras", () => compras.criar(criarPedidoDeCompraSchema.parse({
    empresa, titulo: `${marca} pedido`, destino: "interno", prazoEntregaDesejado: "2026-12-10",
    itens: itens.map((i) => ({ descricao: "material", ...i })),
  }), principal("compras"), AGORA));
  const emEstoque = async (id: string) => (await root.itemDeEstoque.findUniqueOrThrow({ where: { id }, select: { emEstoque: true } })).emEstoque.toFixed(3);

  beforeAll(async () => {
    assertSafeTestDatabaseUrl(process.env.DATABASE_URL!, process.env.CI === "true", process.env.PLUGGA_TEST_DB_PORT);
    ambienteValidado = true;
    await root.$connect();
    if (!/^estrls_[a-f0-9]+_app$/.test(login)) throw new Error("Login de fixture inválido");
    const senha = randomBytes(32).toString("hex");
    await root.$transaction(async (t) => {
      await t.$executeRaw`SELECT set_config('plugga.test_role', ${login}, true)`;
      await t.$executeRaw`SELECT set_config('plugga.test_password', ${senha}, true)`;
      await t.$executeRawUnsafe(`DO $fixture$ BEGIN EXECUTE format('CREATE ROLE %I LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS PASSWORD %L', current_setting('plugga.test_role'), current_setting('plugga.test_password')); END $fixture$`);
    });
    await root.$executeRawUnsafe(`GRANT plugga_runtime TO "${login}"`);
    const url = new URL(process.env.DATABASE_URL!);
    url.username = login;
    url.password = senha;
    url.searchParams.set("connection_limit", "10");
    // O prazo das transações do teste cobre a barreira com folga (a de produção é a padrão do Prisma, 5 s).
    app = new PrismaService({ datasources: { db: { url: url.toString() } }, transactionOptions: { timeout: PRAZO_DA_TRANSACAO } });
    const auditoria = new AuditAppender();
    const movimentos = new MovimentosDeEstoque(auditoria);
    estoque = new PrismaEstoqueRepository(app, auditoria, movimentos);
    compras = new PrismaComprasRepository(app, auditoria, movimentos);
    comprasLento = new PrismaComprasRepository(app, lenta, new MovimentosDeEstoque(lenta));
    estoqueLento = new PrismaEstoqueRepository(app, lenta, new MovimentosDeEstoque(lenta));

    for (const id of ["plugga", "waze"]) await root.company.upsert({ where: { id }, create: { id, name: id }, update: {} });
    const perfis: Record<string, string[]> = { estoque: ["suprimentos.estoque"], compras: ["suprimentos.compras"], financeiro: ["financeiro.pagar"], engenharia: ["engenharia-obras.os"] };
    for (const [nome, telas] of Object.entries(perfis)) {
      const pessoa = await root.user.create({ data: { name: `${marca} ${nome}`, email: `${marca}-${nome}@teste.local` } });
      const hash = randomBytes(32).toString("hex");
      await root.session.create({ data: { userId: pessoa.id, tokenHash: hash, expiresAt: new Date(Date.now() + 3_600_000), absoluteExpiresAt: new Date(Date.now() + 7_200_000) } });
      const departamento = telas[0]!.split(".")[0]!;
      await root.userDepartamento.create({ data: { userId: pessoa.id, departamento, nivel: "membro", telas } });
      pessoas.set(nome, { id: pessoa.id, hash, acesso: { plataforma: null, departamentos: [{ departamento, nivel: "membro", telas }] } as Acesso });
    }
  }, PRAZO_MS);

  afterAll(async () => {
    await app?.$disconnect();
    if (ambienteValidado) {
      await root.$transaction(async (t) => {
        await t.$executeRawUnsafe("SET LOCAL session_replication_role = replica");
        const itens = (await t.itemDeEstoque.findMany({ where: { nome: { startsWith: marca } }, select: { id: true } })).map((i) => i.id);
        const pedidos = (await t.pedidoDeCompra.findMany({ where: { titulo: { startsWith: marca } }, select: { id: true } })).map((p) => p.id);
        await t.movimentacaoDeEstoque.deleteMany({ where: { OR: [{ itemId: { in: itens } }, { pedidoId: { in: pedidos } }] } });
        await t.reservaDeEstoque.deleteMany({ where: { OR: [{ itemId: { in: itens } }, { pedidoId: { in: pedidos } }] } });
        await t.pedidoDeCompra.deleteMany({ where: { id: { in: pedidos } } });
        await t.itemDeEstoque.deleteMany({ where: { id: { in: itens } } });
        await t.obra.deleteMany({ where: { nome: { startsWith: marca } } });
      });
      await root.user.deleteMany({ where: { email: { startsWith: marca } } });
      await root.$executeRawUnsafe(`DROP ROLE IF EXISTS "${login}"`);
    }
    await root.$disconnect();
  }, PRAZO_MS);

  it("registra a entrada ligada ao pedido e respeita o que o pedido pediu do item", async () => {
    const item = await criarItem();
    const pedido = await pedidoCom([{ quantidade: "6", itemDeEstoqueId: item }, { quantidade: "4", itemDeEstoqueId: item }]);
    await entrada(item, "7", pedido);
    await expect(entrada(item, "4", pedido)).rejects.toThrow(/já deu entrada de 7\.000 m deste item, de 10\.000 m pedidos/);
    await entrada(item, "3", pedido);
    expect(await emEstoque(item)).toBe("10.000");
  }, PRAZO_MS);

  it("a devolução de um projeto, com o login só do Estoque: confere o que o projeto usou, volta pelo custo médio e abate o material", async () => {
    const item = await criarItem({ saldoInicial: "10", custoUnitario: "4.00" });
    const obraId = (await root.obra.create({ data: { nome: `${marca} projeto`, companyId: "plugga" } })).id;
    const mover = (dados: unknown) => como("estoque", () => estoque.registrarMovimentacao(registrarMovimentacaoSchema.parse(dados), principal("estoque"), AGORA));
    await mover({ tipo: "saida", itemId: item, quantidade: "6", destino: { tipo: "obra", obraId } });
    await expect(mover({ tipo: "entrada", itemId: item, quantidade: "7", origem: { tipo: "devolucao", obraId } })).rejects.toBeInstanceOf(EstadoInvalido);
    await mover({ tipo: "entrada", itemId: item, quantidade: "2", origem: { tipo: "devolucao", obraId } });
    expect(await emEstoque(item)).toBe("6.000");
    const [linha] = await root.$queryRaw<{ quantidade: string; valor: string }[]>`
      SELECT quantidade::text, valor::text FROM plugga_security.material_liquido_dos_projetos(ARRAY[${obraId}::uuid])`;
    expect(linha).toEqual({ quantidade: "4.000", valor: "16.00" });
  }, PRAZO_MS);

  it("lista só os pedidos que ainda aceitam entrada do item, com o mínimo do pedido", async () => {
    const item = await criarItem({ saldoInicial: "50", custoUnitario: "1.00" });
    const outroItem = await criarItem();
    const aberto = await pedidoCom([{ quantidade: "6", itemDeEstoqueId: item }, { quantidade: "4", itemDeEstoqueId: item }, { quantidade: "9", itemDeEstoqueId: outroItem }, { quantidade: "2" }]);
    const recebido = await pedidoCom([{ quantidade: "2", itemDeEstoqueId: item }]);
    await entrada(item, "2", recebido);
    const cancelado = await pedidoCom([{ quantidade: "3", itemDeEstoqueId: item }]);
    await como("compras", () => compras.executarAcao(cancelado, acaoDoPedidoSchema.parse({ acao: "cancelar", motivo: "Desistiu" }), principal("compras"), AGORA));
    const peloEstoque = await pedidoCom([{ quantidade: "1", itemDeEstoqueId: item }]);
    for (const acao of [{ acao: "iniciar_analise" }, { acao: "decidir_estoque", origem: "estoque" }]) {
      await como("compras", () => compras.executarAcao(peloEstoque, acaoDoPedidoSchema.parse(acao), principal("compras"), AGORA));
    }
    const semVinculo = await pedidoCom([{ quantidade: "5" }]);
    await entrada(item, "1", aberto);

    const lista = await como("estoque", () => estoque.pedidosParaEntrada(item));
    expect(lista).toEqual([{ id: aberto, numero: expect.any(Number), titulo: `${marca} pedido`, etapa: "pedido_gerado", pedida: "10.000", recebida: "1.000", falta: "9.000" }]);

    await expect(entrada(item, "1", cancelado)).rejects.toThrow(/está cancelado/);
    await expect(entrada(item, "1", peloEstoque)).rejects.toThrow(/atendido pelo estoque/);
    await expect(entrada(item, "1", semVinculo)).rejects.toBeInstanceOf(RequisicaoInvalida);
    await expect(entrada(item, "1", recebido)).rejects.toThrow(/já deu entrada de 2\.000 m deste item, de 2\.000 m pedidos/);
  }, PRAZO_MS);

  it("corrida com o cancelamento: a entrada espera o pedido e não entra em pedido cancelado (revisão leva 3, S2)", async () => {
    const item = await criarItem();
    const pedido = await pedidoCom([{ quantidade: "10", itemDeEstoqueId: item }]);
    const [cancelou, entrada1] = await corrida("compras.pedido.cancelado",
      () => como("compras", () => comprasLento.executarAcao(pedido, acaoDoPedidoSchema.parse({ acao: "cancelar", motivo: "Desistiu" }), principal("compras"), AGORA)),
      () => entrada(item, "5", pedido), "advisory");
    expect(cancelou.status).toBe("fulfilled");
    expect(entrada1).toMatchObject({ status: "rejected", reason: expect.objectContaining({ message: expect.stringMatching(/está cancelado/) }) });
    expect(await emEstoque(item)).toBe("0.000");
  }, PRAZO_MS);

  it("corrida com a edição das linhas: a entrada confere as linhas novas (revisão leva 3, S2)", async () => {
    const item = await criarItem();
    const pedido = await pedidoCom([{ quantidade: "10", itemDeEstoqueId: item }]);
    // A edição tira o vínculo com o item: apagar a linha antiga não trava o item, só o pedido.
    const [editou, entrada1] = await corrida("compras.pedido.updated",
      () => como("compras", () => comprasLento.editar(pedido, editarPedidoDeCompraSchema.parse({ itens: [{ descricao: "material", quantidade: "10" }] }), principal("compras"), AGORA)),
      () => entrada(item, "8", pedido), "advisory");
    expect(editou.status).toBe("fulfilled");
    expect(entrada1).toMatchObject({ status: "rejected", reason: expect.objectContaining({ message: expect.stringMatching(/não tem este item vinculado/) }) });
    expect(await emEstoque(item)).toBe("0.000");
  }, PRAZO_MS);

  it("duas entradas simultâneas chegando ao limite do pedido: só uma passa", async () => {
    const item = await criarItem();
    const pedido = await pedidoCom([{ quantidade: "10", itemDeEstoqueId: item }]);
    const resultados = await Promise.allSettled([entrada(item, "6", pedido), entrada(item, "6", pedido)]);
    expect(resultados.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect(resultados.find((r) => r.status === "rejected")).toMatchObject({ reason: expect.any(EstadoInvalido) });
    expect(await emEstoque(item)).toBe("6.000");
  }, PRAZO_MS);

  it("a entrada espera a trava do pedido antes de travar o item, com o id do pedido em qualquer grafia (revisão leva 6)", async () => {
    const item = await criarItem();
    const pedido = await pedidoCom([{ quantidade: "10", itemDeEstoqueId: item }]);
    let entrou: Promise<unknown> | undefined;
    await root.$transaction(async (t) => {
      // Outra transação segura a trava do pedido, pedida com o id em maiúsculas.
      await travarPedidoDeCompra(t, pedido.toUpperCase());
      const [{ pid }] = (await t.$queryRaw<{ pid: number }[]>`SELECT pg_backend_pid() AS pid`) as [{ pid: number }];
      entrou = entrada(item, "4", pedido);
      entrou.catch(() => undefined);
      await esperandoTrava(pid, "advisory");
      // Parada na trava do pedido, a entrada ainda não pegou o item: ele está livre.
      expect(await t.$queryRaw<{ id: string }[]>`SELECT id FROM public.itens_de_estoque WHERE id = ${item}::uuid FOR UPDATE NOWAIT`).toHaveLength(1);
    }, { timeout: PRAZO_DA_TRANSACAO });
    await entrou;
    expect(await emEstoque(item)).toBe("4.000");
  }, PRAZO_MS);

  it("a função restrita não entrega nada sem sessão, nem para par item/pedido de outra empresa (revisão leva 3, S3)", async () => {
    const item = await criarItem();
    const pedido = await pedidoCom([{ quantidade: "3", itemDeEstoqueId: item }]);
    const consultar = (itemId: string, pedidoId: string | null) => app.comContexto((tx) => tx.$queryRaw<{ id: string }[]>`
      SELECT id FROM plugga_security.pedidos_para_entrada_do_item(${itemId}::uuid, ${pedidoId}::uuid)`);
    expect(await como("estoque", () => consultar(item, pedido))).toHaveLength(1);
    // Sem sessão (o login da aplicação sem o hash): nada.
    expect(await contextoBanco.run({}, () => consultar(item, pedido))).toEqual([]);
    // Pedido da Waze com linha apontando para o item da Plugga (gravado pelo dono, fora das regras): a função não liga os dois.
    const daWaze = await pedidoCom([{ quantidade: "3" }], "waze");
    await root.itemDePedido.updateMany({ where: { pedidoId: daWaze }, data: { itemDeEstoqueId: item } });
    expect(await como("estoque", () => consultar(item, daWaze))).toEqual([]);
    await expect(entrada(item, "1", daWaze)).rejects.toBeInstanceOf(RequisicaoInvalida);
    // Item sem vínculo com o pedido pedido explicitamente: nada.
    const outro = await criarItem();
    expect(await como("estoque", () => consultar(outro, pedido))).toEqual([]);
  }, PRAZO_MS);

  describe("invariantes sob concorrência (auditoria 27/11, S2 4 e S3 das travas)", () => {
    const empresaDe = async (id: string) => (await root.itemDeEstoque.findUniqueOrThrow({ where: { id }, select: { companyId: true } })).companyId;
    const trocarEmpresa = (id: string, repo = estoque) => como("estoque", () => repo.editar(id, editarItemDeEstoqueSchema.parse({ empresa: "waze" }), principal("estoque")));

    it("a empresa do item não muda depois de vinculado a pedido, nem para quem só tem Estoque", async () => {
      const item = await criarItem();
      await pedidoCom([{ quantidade: "1", itemDeEstoqueId: item }]);
      expect((await como("estoque", () => estoque.obter(item, AGORA))).podeTrocarEmpresa).toBe(false);
      await expect(trocarEmpresa(item)).rejects.toBeInstanceOf(EstadoInvalido);
      expect(await empresaDe(item)).toBe("plugga");
    }, PRAZO_MS);

    it("a empresa não muda enquanto uma movimentação do item está gravando", async () => {
      const item = await criarItem();
      const [moveu, trocou] = await corrida("estoque.movimentacao.created",
        () => como("estoque", () => estoqueLento.registrarMovimentacao(registrarMovimentacaoSchema.parse({
          tipo: "entrada", itemId: item, quantidade: "2", custoUnitario: "1.00", origem: { tipo: "outra" },
        }), principal("estoque"), AGORA)),
        () => trocarEmpresa(item));
      expect(moveu.status).toBe("fulfilled");
      expect(trocou).toMatchObject({ status: "rejected", reason: expect.any(EstadoInvalido) });
      expect(await empresaDe(item)).toBe("plugga");
    }, PRAZO_MS);

    it("o pedido não vincula o item cuja empresa está mudando", async () => {
      const item = await criarItem();
      const [trocou, vinculou] = await corrida("estoque.item.updated", () => trocarEmpresa(item, estoqueLento), () => pedidoCom([{ quantidade: "1", itemDeEstoqueId: item }]));
      expect(trocou.status).toBe("fulfilled");
      expect(vinculou).toMatchObject({ status: "rejected", reason: expect.any(RequisicaoInvalida) });
      expect(await root.itemDePedido.count({ where: { itemDeEstoqueId: item } })).toBe(0);
    }, PRAZO_MS);

    it("reservas de dois itens em ordem inversa: a segunda espera a primeira, sem ciclo (revisão da fatia 3)", async () => {
      const [a, b] = await Promise.all([criarItem({ saldoInicial: "10", custoUnitario: "1.00" }), criarItem({ saldoInicial: "10", custoUnitario: "1.00" })]);
      const emAnalise = async (itens: string[]) => {
        const id = await pedidoCom(itens.map((item) => ({ quantidade: "2", itemDeEstoqueId: item })));
        await como("compras", () => compras.executarAcao(id, acaoDoPedidoSchema.parse({ acao: "iniciar_analise" }), principal("compras"), AGORA));
        return id;
      };
      const primeiro = await emAnalise([a!, b!]);
      const segundo = await emAnalise([b!, a!]);
      const decidir = (repo: PrismaComprasRepository, id: string) => () => como("compras", () => repo.executarAcao(id, acaoDoPedidoSchema.parse({ acao: "decidir_estoque", origem: "estoque" }), principal("compras"), AGORA));
      // O primeiro segura a transação depois da primeira reserva (os dois itens já travados); o segundo fica esperando item.
      const [r1, r2] = await corrida("estoque.reserva.created", decidir(comprasLento, primeiro), decidir(compras, segundo));
      expect([r1.status, r2.status]).toEqual(["fulfilled", "fulfilled"]);
      for (const item of [a!, b!]) {
        expect((await root.itemDeEstoque.findUniqueOrThrow({ where: { id: item }, select: { reservado: true } })).reservado.toFixed(3)).toBe("4.000");
      }
    }, PRAZO_MS);

    it("reservas simultâneas do mesmo item e entrada ligada a outro pedido não se travam em ciclo", async () => {
      const itens = await Promise.all([1, 2, 3].map(() => criarItem({ saldoInicial: "100", custoUnitario: "1.00" })));
      const emAnalise = async (item: string) => {
        const id = await pedidoCom([{ quantidade: "3", itemDeEstoqueId: item }]);
        await como("compras", () => compras.executarAcao(id, acaoDoPedidoSchema.parse({ acao: "iniciar_analise" }), principal("compras"), AGORA));
        return id;
      };
      const pedidos = await Promise.all(itens.flatMap((item) => [emAnalise(item), emAnalise(item)]));
      const outros = await Promise.all(itens.map((item) => pedidoCom([{ quantidade: "5", itemDeEstoqueId: item }])));
      const resultados = await Promise.allSettled([
        ...pedidos.map((id) => como("compras", () => compras.executarAcao(id, acaoDoPedidoSchema.parse({ acao: "decidir_estoque", origem: "estoque" }), principal("compras"), AGORA))),
        ...itens.map((item, i) => entrada(item, "5", outros[i]!)),
      ]);
      expect(resultados.flatMap((r) => (r.status === "rejected" ? [String((r.reason as Error).message).slice(-200)] : []))).toEqual([]);
      for (const item of itens) {
        const saldo = await root.itemDeEstoque.findUniqueOrThrow({ where: { id: item }, select: { emEstoque: true, reservado: true } });
        expect([saldo.emEstoque.toFixed(3), saldo.reservado.toFixed(3)]).toEqual(["105.000", "6.000"]);
      }
    }, PRAZO_MS);
  });

  it("RLS da divisão permite atualizar só por Compras", async () => {
    const pedido = await pedidoCom([{ quantidade: "3" }]);
    const atualizar = (nome: string) => como(nome, () => app.comContexto((tx) =>
      tx.$executeRaw`UPDATE public.itens_de_pedido SET quantidade_reservada = 1 WHERE pedido_id = ${pedido}::uuid`));
    for (const nome of ["estoque", "financeiro", "engenharia"]) expect(await atualizar(nome), nome).toBe(0);
    expect(await atualizar("compras")).toBe(1);
  });

  it("Compras vincula a linha no login real", async () => {
    const item = await criarItem();
    const pedido = await pedidoCom([{ quantidade: "3" }]);
    const linha = await root.itemDePedido.findFirstOrThrow({ where: { pedidoId: pedido } });
    await como("compras", () => compras.vincularItens(pedido, { itens: [{ itemDoPedidoId: linha.id, itemDeEstoqueId: item }] }, principal("compras")));
    expect((await root.itemDePedido.findUniqueOrThrow({ where: { id: linha.id } })).itemDeEstoqueId).toBe(item);
  });

  it.each(["saida", "ajuste"])("misto e %s disputam o mesmo saldo nas duas ordens", async (tipo) => {
    for (const reservaPrimeiro of [true, false]) {
      const item = await criarItem({ saldoInicial: "2", custoUnitario: "1.00" });
      const pedido = await pedidoCom([{ quantidade: "5", itemDeEstoqueId: item }]);
      await como("compras", () => compras.executarAcao(pedido, { acao: "iniciar_analise" }, principal("compras"), AGORA));
      const linha = await root.itemDePedido.findFirstOrThrow({ where: { pedidoId: pedido } });
      const decidir = (repo: PrismaComprasRepository) => como("compras", () => repo.executarAcao(pedido, {
        acao: "decidir_estoque", origem: "misto",
        divisao: [{ itemDoPedidoId: linha.id, itemDeEstoqueId: item, quantidade: "5", reservar: "2" }],
      }, principal("compras"), AGORA));
      const mover = (repo: PrismaEstoqueRepository) => como("estoque", () => repo.registrarMovimentacao(registrarMovimentacaoSchema.parse(
        tipo === "saida" ? { tipo, itemId: item, quantidade: "1", destino: { tipo: "interno" } }
          : { tipo, itemId: item, saldoContado: "1", observacao: "Contagem" },
      ), principal("estoque"), AGORA));
      const [primeira, segunda] = reservaPrimeiro
        ? await corrida("estoque.reserva.created", () => decidir(comprasLento), () => mover(estoque))
        : await corrida("estoque.movimentacao.created", () => mover(estoqueLento), () => decidir(compras));
      expect(primeira.status).toBe("fulfilled");
      expect(segunda).toMatchObject({ status: "rejected", reason: expect.any(EstadoInvalido) });
      const saldo = await root.itemDeEstoque.findUniqueOrThrow({ where: { id: item } });
      expect([Number(saldo.emEstoque), Number(saldo.reservado)]).toEqual(reservaPrimeiro ? [2, 2] : [1, 0]);
    }
  }, PRAZO_MS);

  it("misto reparte uma vez por material, compra o desvinculado e recusa saldo incompatível com entrada anterior", async () => {
    const item = await criarItem({ saldoInicial: "3", custoUnitario: "1.00" });
    const linha = { quantidade: "2", itemDeEstoqueId: item };
    const pedido = await pedidoCom([linha, linha, { quantidade: "1" }]);
    const agir = (acao: unknown) => como("compras", () => compras.executarAcao(pedido, acaoDoPedidoSchema.parse(acao), principal("compras"), AGORA));
    await agir({ acao: "iniciar_analise" });
    const previa = async () => (await como("compras", () => compras.atendimento(pedido))).itens.map((i) => ({
      itemDoPedidoId: i.itemDoPedidoId, itemDeEstoqueId: i.itemDeEstoque?.id ?? null, reservar: i.atende, quantidade: i.quantidadePedida,
    }));
    const divisao = await previa();
    expect(divisao.filter((i) => i.itemDeEstoqueId).map((i) => i.reservar)).toEqual(["2.000", "1.000"]);
    expect(divisao.find((i) => !i.itemDeEstoqueId)?.reservar).toBe("0.000");
    await entrada(item, "1", pedido);
    await expect(agir({ acao: "decidir_estoque", origem: "misto", divisao })).rejects.toThrow(/Atualize/);
    await expect(agir({ acao: "decidir_estoque", origem: "misto", divisao: await previa() })).rejects.toThrow(/entrada manual/);
    await expect(como("compras", () => compras.vincularItens(pedido, {
      itens: [{ itemDoPedidoId: divisao.find((i) => i.itemDeEstoqueId)!.itemDoPedidoId, itemDeEstoqueId: null }],
    }, principal("compras")))).rejects.toThrow(/entrada manual/);
    expect(await root.reservaDeEstoque.count({ where: { pedidoId: pedido } })).toBe(0);
  });

  it("Compras grava baixa parcial, entrada e entrega mista pelo usuário da aplicação", async () => {
    const item = await criarItem({ saldoInicial: "3", custoUnitario: "1.00" });
    const pedido = await pedidoCom([{ quantidade: "5", itemDeEstoqueId: item }]);
    const agir = (a: unknown) => como("compras", () => compras.executarAcao(pedido, acaoDoPedidoSchema.parse(a), principal("compras"), AGORA));
    const { id } = await root.itemDePedido.findFirstOrThrow({ where: { pedidoId: pedido } });
    const fornecedor = await root.fornecedor.create({ data: { nome: `${marca} misto`, categoria: "servico" } });
    try {
      await agir({ acao: "iniciar_analise" });
      await agir({ acao: "decidir_estoque", origem: "misto", divisao: [{ itemDoPedidoId: id, quantidade: "5", itemDeEstoqueId: item, reservar: "3" }] });
      const cotacaoId = await como("compras", () => compras.registrarCotacao(pedido, {
        fornecedorId: fornecedor.id, valor: "6.00", escopoCompra: id + ":2.000",
      }, { chave: `${marca}/m`, nome: "m.pdf", tamanho: 1, tipo: "application/pdf" }, principal("compras")));
      for (const acao of [{ acao: "selecionar_cotacao", cotacaoId }, { acao: "enviar_para_aprovacao" }, { acao: "aprovar" }]) await agir(acao);
      await pagarPedidoDoEstoque(pedido, AGORA);
      const entrega = { acao: "confirmar_recebimento", operacaoId: randomUUID(), versao: 0, recebidoEm: "2026-11-23",
        linhas: [{ itemDoPedidoId: id, quantidade: "3", daReserva: "2" }], valorFaturado: "6.00" };
      await agir(entrega);
      await agir(entrega);
      expect(await emEstoque(item)).toBe("1.000");
      const [linha] = await root.linhaDeRecebimento.findMany({ where: { pedidoId: pedido } });
      expect(linha!.daReserva.toString()).toBe("2");
      const lista = await como("estoque", () => estoque.pedidosParaEntrada(item));
      expect(Number(lista[0]!.falta)).toBe(1);
      await agir({ ...entrega, versao: 1, operacaoId: randomUUID(), linhas: [{ itemDoPedidoId: id, quantidade: "2", daReserva: "1" }],
        valorFaturado: undefined, notaId: (await root.notaDoPedido.findFirstOrThrow({ where: { pedidoId: pedido } })).id,
        entradaNoEstoque: [{ itemDoPedidoId: id, quantidade: "1", custoUnitario: "3.00" }] });
      expect(await emEstoque(item)).toBe("1.000");
      expect(Number((await root.itemDeEstoque.findUniqueOrThrow({ where: { id: item } })).custoMedio)).toBe(3);
      expect(await como("estoque", () => estoque.pedidosParaEntrada(item))).toEqual([]);
    } finally {
      await root.$transaction(async (tx) => {
        await tx.$executeRawUnsafe("SET LOCAL session_replication_role = replica");
        await tx.pedidoDeCompra.update({ where: { id: pedido }, data: { cotacaoSelecionadaId: null } });
        await limparRecebimentos(tx, [pedido]);
        await limparContas(tx, [pedido]);
        await tx.cotacaoDeCompra.deleteMany({ where: { pedidoId: pedido } });
        await tx.fornecedor.delete({ where: { id: fornecedor.id } });
      });
    }
  }, PRAZO_MS);

  it("misto em ordem inversa, incluindo linha livre e repetida, reserva sem ciclo", async () => {
    const a = await criarItem({ saldoInicial: "8", custoUnitario: "1.00" });
    const b = await criarItem({ saldoInicial: "8", custoUnitario: "1.00" });
    const preparar = async (ids: string[], repo: PrismaComprasRepository) => {
      const pedido = await pedidoCom([...ids.map((itemDeEstoqueId) => ({ quantidade: "2", itemDeEstoqueId })), { quantidade: "7" }]);
      await como("compras", () => compras.executarAcao(pedido, { acao: "iniciar_analise" }, principal("compras"), AGORA));
      const linhas = await root.itemDePedido.findMany({ where: { pedidoId: pedido } });
      const divisao = linhas.map((i) => ({
        itemDoPedidoId: i.id, itemDeEstoqueId: i.itemDeEstoqueId, quantidade: i.quantidade.toString(), reservar: i.itemDeEstoqueId ? "2" : "0",
      })).sort((x, y) => ids.indexOf(x.itemDeEstoqueId!) - ids.indexOf(y.itemDeEstoqueId!));
      return () => como("compras", () => repo.executarAcao(pedido, { acao: "decidir_estoque", origem: "misto", divisao }, principal("compras"), AGORA));
    };
    const resultado = await corrida("estoque.reserva.created", await preparar([a, b, a], comprasLento), await preparar([b, a, b], compras));
    expect(resultado.map((r) => r.status)).toEqual(["fulfilled", "fulfilled"]);
    for (const id of [a, b]) {
      const item = await root.itemDeEstoque.findUniqueOrThrow({ where: { id } });
      const ativas = await root.reservaDeEstoque.aggregate({ where: { itemId: id, estado: "ativa" }, _sum: { quantidade: true } });
      expect([Number(item.reservado), Number(ativas._sum.quantidade)]).toEqual([6, 6]);
    }
  }, PRAZO_MS);

  it.each(["0", "5"])("misto recusa estoque puro ou compra pura, com saldo %s", async (saldo) => {
    const item = await criarItem(saldo === "0" ? {} : { saldoInicial: saldo, custoUnitario: "1.00" });
    const pedido = await pedidoCom([{ quantidade: "5", itemDeEstoqueId: item }]);
    const agir = (a: unknown) => como("compras", () => compras.executarAcao(pedido, acaoDoPedidoSchema.parse(a), principal("compras"), AGORA));
    await agir({ acao: "iniciar_analise" });
    const { id } = await root.itemDePedido.findFirstOrThrow({ where: { pedidoId: pedido } });
    await expect(agir({ acao: "decidir_estoque", origem: "misto", divisao: [
      { itemDoPedidoId: id, itemDeEstoqueId: item, reservar: saldo, quantidade: "5" },
    ] })).rejects.toThrow(/Atualize/);
    await agir({ acao: "decidir_estoque", origem: saldo === "0" ? "aquisicao" : "estoque" });
    expect((await root.itemDePedido.findUniqueOrThrow({ where: { id } })).quantidadeReservada).toBeNull();
  });

  it("misto reserva 180 de 300 sob disputa e deixa 120 para compra e entrada manual", async () => {
    const item = await criarItem({ saldoInicial: "180", custoUnitario: "2.00" });
    const preparar = async () => {
      const pedido = await pedidoCom([{ quantidade: "300", itemDeEstoqueId: item }]);
      await como("compras", () => compras.executarAcao(pedido, { acao: "iniciar_analise" }, principal("compras"), AGORA));
      const linha = await root.itemDePedido.findFirstOrThrow({ where: { pedidoId: pedido } });
      const acao = acaoDoPedidoSchema.parse({ acao: "decidir_estoque", origem: "misto", divisao: [
        { itemDoPedidoId: linha.id, itemDeEstoqueId: item, quantidade: "300", reservar: "180" },
      ] });
      return { pedido, decidir: (repo: PrismaComprasRepository) => como("compras", () => repo.executarAcao(pedido, acao, principal("compras"), AGORA)) };
    };
    const a = await preparar();
    const b = await preparar();
    const [primeira, segunda] = await corrida("estoque.reserva.created", () => a.decidir(comprasLento), () => b.decidir(compras));
    expect(primeira.status).toBe("fulfilled");
    expect(segunda).toMatchObject({ status: "rejected", reason: { message: expect.stringMatching(/atualize/i) } });
    expect((await root.itemDeEstoque.findUniqueOrThrow({ where: { id: item } })).reservado.toString()).toBe("180");
    await expect(entrada(item, "121", a.pedido)).rejects.toThrow();
    await entrada(item, "120", a.pedido);
    await como("compras", () => compras.executarAcao(a.pedido, acaoDoPedidoSchema.parse({ acao: "cancelar" }), principal("compras"), AGORA));
    expect((await root.itemDeEstoque.findUniqueOrThrow({ where: { id: item } })).reservado.toString()).toBe("0");
    expect(await emEstoque(item)).toBe("300.000");
  }, PRAZO_MS);

  it("só Estoque vê o pedido comum, mas não lista nem lança entrada de reposição", async () => {
    const item = await criarItem();
    const comum = await pedidoCom([{ quantidade: "2", itemDeEstoqueId: item }]);
    const reposicao = await como("compras", () => compras.criar(criarPedidoDeCompraSchema.parse({
      empresa: "plugga", titulo: `${marca} reposição`, destino: "estoque", prazoEntregaDesejado: "2026-12-10",
      itens: [{ descricao: "material", quantidade: "2", itemDeEstoqueId: item }],
    }), principal("compras"), AGORA));
    const lista = await como("estoque", () => estoque.pedidosParaEntrada(item));
    expect(lista.map((p) => p.id)).toEqual([comum]);
    await expect(entrada(item, "1", reposicao)).rejects.toThrow(/reposição/i);
    expect(await emEstoque(item)).toBe("0.000");
  }, PRAZO_MS);

  it("a análise com o login de Compras: vínculo com item de outra empresa sai só com o motivo (revisão leva 5)", async () => {
    const item = await criarItem({ saldoInicial: "9", custoUnitario: "1.00" });
    const pedido = await pedidoCom([{ quantidade: "2", itemDeEstoqueId: item }, { quantidade: "1" }]);
    const servico = new ComprasService(compras, {} as never, () => AGORA);
    const antes = await como("compras", () => servico.atendimento(pedido, principal("compras")));
    expect(antes.itens.map((i) => [i.motivo, i.disponivel, i.itemDeEstoque?.id ?? null])).toEqual(expect.arrayContaining([[null, "9.000", item], ["sem_vinculo", null, null]]));
    // Vínculo inconsistente, gravado pelo dono fora das regras: o item passa a ser da Waze.
    await root.itemDeEstoque.update({ where: { id: item }, data: { companyId: "waze" } });
    const depoisDaTroca = await como("compras", () => servico.atendimento(pedido, principal("compras")));
    const linha = depoisDaTroca.itens.find((i) => i.quantidadePedida === "2.000")!;
    expect(linha).toMatchObject({ motivo: "outra_empresa", atende: "0.000", disponivel: null, pedidoDoItem: null, itemDeEstoque: null });
    expect(depoisDaTroca.atendeTudo).toBe(false);
    // Quem só tem Estoque não lê a análise de Compras.
    await expect(como("estoque", () => servico.atendimento(pedido, principal("estoque")))).rejects.toThrow();
  }, PRAZO_MS);

  describe("unidade da linha vinculada (fatia 3c: itens 2 e 3)", () => {
    const linhaDe = async (pedido: string) => root.itemDePedido.findMany({ where: { pedidoId: pedido }, select: { id: true, unidade: true, itemDeEstoqueId: true }, orderBy: { quantidade: "asc" } });
    const pedidoComUnidades = (itens: { quantidade: string; unidade?: string | null; itemDeEstoqueId?: string }[]) => como("compras", () => compras.criar(criarPedidoDeCompraSchema.parse({
      empresa: "plugga", titulo: `${marca} pedido`, destino: "interno", prazoEntregaDesejado: "2026-12-10", itens: itens.map((i) => ({ descricao: "material", ...i })),
    }), principal("compras"), AGORA));
    const agir = (pedido: string, acao: unknown) => como("compras", () => compras.executarAcao(pedido, acaoDoPedidoSchema.parse(acao), principal("compras"), AGORA));

    it("a linha vinculada adota a unidade do item; outra unidade é recusada com as duas", async () => {
      const item = await criarItem();
      const pedido = await pedidoComUnidades([{ quantidade: "1", itemDeEstoqueId: item }, { quantidade: "2", unidade: " m ", itemDeEstoqueId: item }, { quantidade: "3", unidade: "cx" }]);
      expect((await linhaDe(pedido)).map((l) => l.unidade)).toEqual(["m", "m", "cx"]);
      await expect(pedidoComUnidades([{ quantidade: "4", unidade: "cx", itemDeEstoqueId: item }])).rejects.toThrow(/está em cx, mas o item .* é controlado em m/);
      // Editar os itens: vincular a linha em "cx" é recusado; a sem unidade adota a do item.
      const editarItens = (itens: { quantidade: string; unidade?: string | null; itemDeEstoqueId?: string }[]) => como("compras", () => compras.editar(pedido,
        editarPedidoDeCompraSchema.parse({ itens: itens.map((i) => ({ descricao: "material", ...i })) }), principal("compras"), AGORA));
      await expect(editarItens([{ quantidade: "3", unidade: "cx", itemDeEstoqueId: item }])).rejects.toBeInstanceOf(RequisicaoInvalida);
      expect((await linhaDe(pedido)).map((l) => l.unidade)).toEqual(["m", "m", "cx"]);
      await editarItens([{ quantidade: "3", unidade: null, itemDeEstoqueId: item }]);
      expect((await linhaDe(pedido)).map((l) => [l.unidade, l.itemDeEstoqueId])).toEqual([["m", item]]);
    }, PRAZO_MS);

    it("a reserva recusa linha antiga em outra unidade, e a análise já diz por quê", async () => {
      const item = await criarItem({ saldoInicial: "10", custoUnitario: "1.00" });
      const pedido = await pedidoComUnidades([{ quantidade: "4", itemDeEstoqueId: item }]);
      // Linha de antes da regra: "4 cx" vinculada ao item em metros.
      await root.itemDePedido.updateMany({ where: { pedidoId: pedido }, data: { unidade: "cx" } });
      await agir(pedido, { acao: "iniciar_analise" });
      const analise = await como("compras", () => compras.atendimento(pedido));
      expect(analise.itens.map((l) => [l.motivo, l.unidadePedida, l.atende])).toEqual([["unidade_diferente", "cx", "0.000"]]);
      await expect(agir(pedido, { acao: "decidir_estoque", origem: "estoque" })).rejects.toThrow(/está em cx e o item .* é controlado em m/);
      expect(await root.reservaDeEstoque.count({ where: { pedidoId: pedido } })).toBe(0);
      expect((await root.itemDeEstoque.findUniqueOrThrow({ where: { id: item }, select: { reservado: true } })).reservado.toFixed(3)).toBe("0.000");
    }, PRAZO_MS);

    it("o banco e o contrato comparam unidades igual (plugga_security.unidade_conflita × unidadeDaLinhaConflita)", async () => {
      const c = (codigo: number) => String.fromCharCode(codigo);
      const casos: [string | null, string][] = [
        [" m" + c(9), "m"], ["M", "m"], ["mL", "ML"], ["rolo 50", "rolo50"], ["pe" + c(0x301), "p" + c(0xe9)], [c(0xa0) + "m", "m"], [null, "m"], ["", "m"], ["  ", "m"],
        ["cx", "m"], ["m" + c(0xb2), "m2"],
        // Revisão leva 15: "v" não é espaço (o escape barra-v no literal SQL virava a letra v); os controles ASCII das pontas (tab a CR) são.
        ["mv", "m"], [c(11) + "m", "m"], ["m" + c(12), "m"], [c(13) + c(10) + "m", "m"], [c(8) + "m", "m"], ["vm", "m"],
      ];
      for (const [daLinha, doItem] of casos) {
        const [r] = (await como("estoque", () => app.comContexto((tx) => tx.$queryRaw<{ c: boolean }[]>`SELECT plugga_security.unidade_conflita(${daLinha}::text, ${doItem}::text) AS c`))) as [{ c: boolean }];
        expect([daLinha, doItem, r.c]).toEqual([daLinha, doItem, unidadeDaLinhaConflita(daLinha, doItem)]);
      }
    }, PRAZO_MS);

    it("item inativo no vínculo: a recusa aponta a linha pelo índice do envio (revisão leva 15)", async () => {
      const ativo = await criarItem();
      const inativo = await criarItem();
      await como("estoque", () => estoque.mudarSituacao(inativo, false, principal("estoque")));
      await expect(pedidoComUnidades([{ quantidade: "1" }, { quantidade: "2", itemDeEstoqueId: ativo }, { quantidade: "3", itemDeEstoqueId: inativo }])).rejects.toMatchObject({
        detalhes: [{ campo: "itemDeEstoqueId", problema: expect.any(String) }, { campo: "itens.2.itemDeEstoqueId", problema: expect.any(String) }],
      });
    }, PRAZO_MS);

    it("o vínculo com o id do item em maiúsculas passa pela mesma conferência de unidade (revisão leva 9)", async () => {
      const item = await criarItem();
      const maiusculo = item.toUpperCase();
      await expect(pedidoComUnidades([{ quantidade: "4", unidade: "cx", itemDeEstoqueId: maiusculo }])).rejects.toThrow(/está em cx, mas o item .* é controlado em m/);
      const pedido = await pedidoComUnidades([{ quantidade: "1", itemDeEstoqueId: maiusculo }]);
      expect(await linhaDe(pedido)).toEqual([expect.objectContaining({ unidade: "m", itemDeEstoqueId: item })]);
      await expect(como("compras", () => compras.editar(pedido, editarPedidoDeCompraSchema.parse({ itens: [{ descricao: "material", quantidade: "4", unidade: "cx", itemDeEstoqueId: maiusculo }] }), principal("compras"), AGORA)))
        .rejects.toBeInstanceOf(RequisicaoInvalida);
      expect((await linhaDe(pedido)).map((l) => l.unidade)).toEqual(["m"]);
    }, PRAZO_MS);

    it("pedido com linha do item em outra unidade não aceita entrada manual ligada a ele (revisão leva 9)", async () => {
      const item = await criarItem();
      const pedido = await pedidoComUnidades([{ quantidade: "4", itemDeEstoqueId: item }]);
      await root.itemDePedido.updateMany({ where: { pedidoId: pedido }, data: { unidade: "cx" } });
      expect(await como("estoque", () => estoque.pedidosParaEntrada(item))).toEqual([]);
      await expect(entrada(item, "1", pedido)).rejects.toThrow(/tem linha deste item em outra unidade, e o item é controlado em m: .* sem pedido, com a quantidade convertida para m/);
      expect(await emEstoque(item)).toBe("0.000");
    }, PRAZO_MS);

    it("a entrada do recebimento recusa linha em outra unidade", async () => {
      const item = await criarItem();
      const pedido = await pedidoComUnidades([{ quantidade: "4", itemDeEstoqueId: item }]);
      const fornecedor = await root.fornecedor.create({ data: { nome: `${marca} fornecedor`, categoria: "servico" } });
      try {
        await agir(pedido, { acao: "iniciar_analise" });
        await agir(pedido, { acao: "decidir_estoque", origem: "aquisicao" });
        const cotacao = await como("compras", () => compras.registrarCotacao(pedido, { fornecedorId: fornecedor.id, valor: "40.00" }, { chave: `${marca}/c`, nome: "c.pdf", tamanho: 1, tipo: "application/pdf" }, principal("compras")));
        for (const acao of [{ acao: "selecionar_cotacao", cotacaoId: cotacao }, { acao: "enviar_para_aprovacao" }, { acao: "aprovar" }]) await agir(pedido, acao);
        await pagarPedidoDoEstoque(pedido, AGORA);
        await root.itemDePedido.updateMany({ where: { pedidoId: pedido }, data: { unidade: "cx" } });
        const linha = (await linhaDe(pedido))[0]!;
        await expect(agir(pedido, { acao: "confirmar_recebimento", ...await entregaCompleta(root, pedido), recebidoEm: "2026-11-23", valorFaturado: "40.00", entradaNoEstoque: [{ itemDoPedidoId: linha.id, quantidade: "4", custoUnitario: "10.00" }] }))
          .rejects.toThrow(/está em cx e o item .* é controlado em m: tire a linha da entrada/);
        expect(await emEstoque(item)).toBe("0.000");
        expect((await root.pedidoDeCompra.findUniqueOrThrow({ where: { id: pedido }, select: { etapa: true } })).etapa).toBe("retirada");
      } finally {
        await root.$transaction(async (t) => {
          await t.$executeRawUnsafe("SET LOCAL session_replication_role = replica");
          await t.pedidoDeCompra.updateMany({ where: { id: pedido }, data: { cotacaoSelecionadaId: null } });
          await limparContas(t, [pedido]);
          await t.cotacaoDeCompra.deleteMany({ where: { pedidoId: pedido } });
          await t.fornecedor.delete({ where: { id: fornecedor.id } });
        });
      }
    }, PRAZO_MS);
  });

  it("continua sem ler as linhas do pedido nem a lista de Compras", async () => {
    const item = await criarItem();
    const pedido = await pedidoCom([{ quantidade: "3", itemDeEstoqueId: item }, { quantidade: "8" }]);
    const linhas = await como("estoque", () => app.comContexto((tx) => tx.itemDePedido.findMany({ where: { pedidoId: pedido }, select: { id: true } })));
    expect(linhas).toEqual([]);
    // Quem não tem Estoque nem Compras não lê nada pela função.
    const pessoa = await root.user.create({ data: { name: `${marca} crm`, email: `${marca}-crm@teste.local` } });
    const hash = randomBytes(32).toString("hex");
    await root.session.create({ data: { userId: pessoa.id, tokenHash: hash, expiresAt: new Date(Date.now() + 3_600_000), absoluteExpiresAt: new Date(Date.now() + 7_200_000) } });
    await root.userDepartamento.create({ data: { userId: pessoa.id, departamento: "crm", nivel: "membro", telas: ["crm.clientes"] } });
    const peloCrm = await contextoBanco.run({ sessionHash: hash, agentHash: undefined }, () => app.comContexto((tx) => tx.$queryRaw<unknown[]>`
      SELECT id FROM plugga_security.pedidos_para_entrada_do_item(${item}::uuid, NULL::uuid)`));
    expect(peloCrm).toEqual([]);
  }, PRAZO_MS);
});
