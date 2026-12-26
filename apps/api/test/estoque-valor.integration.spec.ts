import { randomUUID } from "node:crypto";

import { criarItemDeEstoqueSchema, registrarMovimentacaoSchema, valorDoEstoqueSchema } from "@plugga/shared";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { AuditAppender } from "../src/audit/audit-appender.js";
import type { AuthPrincipal } from "../src/core/auth/auth.types.js";
import { MovimentosDeEstoque } from "../src/estoque/movimentos-de-estoque.js";
import { PrismaEstoqueRepository } from "../src/estoque/prisma-estoque.repository.js";
import { historicoDoValor } from "../src/estoque/valor-do-estoque.js";
import { PrismaService } from "../src/prisma/prisma.service.js";
import { assertSafeTestDatabaseUrl } from "./safe-test-environment";

/**
 * Valor do estoque nas 8 semanas, contra o Postgres: recomposto do livro de
 * movimentações, separado por empresa. Cada empresa daqui é própria do teste,
 * para o número não depender do que os outros arquivos gravam ao mesmo tempo.
 *
 *     pnpm --filter @plugga/api test:estoque
 */
const HABILITADO = process.env.RUN_ESTOQUE_INTEGRATION_TESTS === "true";
const PRAZO_MS = 60_000;
const AGORA = new Date("2026-11-23T14:00:00Z");

describe.skipIf(!HABILITADO)("estoque: valor nas últimas 8 semanas", () => {
  const prisma = new PrismaService();
  const auditoria = new AuditAppender();
  const estoque = new PrismaEstoqueRepository(prisma, auditoria, new MovimentosDeEstoque(auditoria));
  const marca = `val-${randomUUID().slice(0, 8)}`;
  const [primeira, segunda, terceira] = [`${marca}-a`, `${marca}-b`, `${marca}-c`];
  let principal: AuthPrincipal;

  /** Cria e movimenta pelo repositório (empresa de verdade) e passa o item para a empresa do teste. */
  const item = async (empresa: string, saldoInicial: string, custo: string, movimentos: Record<string, unknown>[] = [], criadoEm = "2026-09-01T14:00:00Z") => {
    const id = await estoque.criar(criarItemDeEstoqueSchema.parse({
      empresa: "plugga", codigo: `${marca}-${randomUUID().slice(0, 4)}`.toUpperCase(), nome: `${marca} ${custo}`, categoria: "material_eletrico", unidade: "un", estoqueMinimo: "0", saldoInicial, custoUnitario: custo,
    }), principal, new Date(criadoEm));
    for (const m of movimentos) await estoque.registrarMovimentacao(registrarMovimentacaoSchema.parse({ itemId: id, ...m }), principal, AGORA);
    await prisma.$transaction(async (tx) => {
      await tx.$executeRawUnsafe("SET LOCAL session_replication_role = replica");
      await tx.$executeRaw`UPDATE public.itens_de_estoque SET company_id = ${empresa} WHERE id = ${id}::uuid`;
    });
    return id;
  };
  const valorDe = async (empresa: string) => valorDoEstoqueSchema.parse(await prisma.$transaction((tx) => historicoDoValor(tx, empresa, AGORA)));

  beforeAll(async () => {
    assertSafeTestDatabaseUrl(process.env.DATABASE_URL!, process.env.CI === "true", process.env.PLUGGA_TEST_DB_PORT);
    await prisma.$connect();
    for (const id of ["plugga", "waze", primeira, segunda, terceira]) await prisma.company.upsert({ where: { id }, create: { id, name: id }, update: {} });
    const pessoa = await prisma.user.create({ data: { email: `${marca}@teste.local`, name: `${marca} Pessoa` } });
    principal = { id: pessoa.id, kind: "user", acesso: { plataforma: "admin", departamentos: [] } };
  }, PRAZO_MS);

  afterAll(async () => {
    await prisma.$transaction(async (tx) => {
      await tx.$executeRawUnsafe("SET LOCAL session_replication_role = replica");
      const itens = (await tx.itemDeEstoque.findMany({ where: { nome: { startsWith: marca } }, select: { id: true } })).map((i) => i.id);
      await tx.movimentacaoDeEstoque.deleteMany({ where: { itemId: { in: itens } } });
      await tx.itemDeEstoque.deleteMany({ where: { id: { in: itens } } });
      await tx.company.deleteMany({ where: { id: { in: [primeira, segunda, terceira] } } });
    });
    await prisma.user.deleteMany({ where: { email: { startsWith: marca } } });
    await prisma.$disconnect();
  }, PRAZO_MS);

  it("recompõe o valor de cada semana e soma o que entrou e saiu, só da empresa pedida", async () => {
    // Saldo inicial antigo: 10 × 10 = 100. Há três semanas entram 10 × 20 (média 15: 300); há uma, saem 5 (15 × 15 = 225).
    await item(primeira, "10", "10.00", [
      { tipo: "entrada", quantidade: "10", custoUnitario: "20.00", origem: { tipo: "outra" }, data: "2026-11-03" },
      { tipo: "saida", quantidade: "5", destino: { tipo: "interno" }, data: "2026-11-16" },
    ]);
    await item(segunda, "3", "100.00");

    const valor = await valorDe(primeira);
    expect(valor.pontos[0]!.dia).toBe("2026-09-28");
    expect(valor.pontos[8]).toEqual({ dia: "2026-11-23", valor: "225.00" });
    const em = (dia: string) => valor.pontos.find((p) => p.dia === dia)!.valor;
    expect([em("2026-10-26"), em("2026-11-09"), em("2026-11-16")]).toEqual(["100.00", "300.00", "225.00"]);
    expect([valor.entrou, valor.saiu]).toEqual(["200.00", "75.00"]);
    expect(valor.maiorEntrada).toMatchObject({ dia: "2026-11-03", quantidade: "10.000", unidade: "un" });

    const daOutra = await valorDe(segunda);
    expect(daOutra.pontos.map((p) => p.valor)).toEqual(Array(9).fill("300.00"));
    expect([daOutra.entrou, daOutra.saiu, daOutra.maiorEntrada]).toEqual(["0.00", "0.00", null]);
  }, PRAZO_MS);

  it("saída datada antes do saldo que ela consumiu não deixa o valor negativo: vale a partir do saldo", async () => {
    // 10 × 10 lançados em 10/11; depois, uma saída de 4 com data digitada de 01/10, antes de o item ter saldo.
    await item(terceira, "10", "10.00", [{ tipo: "saida", quantidade: "4", destino: { tipo: "interno" }, data: "2026-10-01" }], "2026-11-10T14:00:00Z");

    const valor = await valorDe(terceira);
    expect(valor.pontos.map((p) => p.valor)).toEqual([...Array(7).fill("0.00"), "60.00", "60.00"]);
    expect([valor.entrou, valor.saiu]).toEqual(["100.00", "40.00"]);
  }, PRAZO_MS);
});
