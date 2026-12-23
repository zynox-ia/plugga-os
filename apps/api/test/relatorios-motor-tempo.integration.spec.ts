import { randomBytes, randomUUID } from "node:crypto";

import { Prisma } from "@prisma/client";
import {
  definicaoDoRelatorioSchema,
  faixasDeAtraso,
  relatorioSalvoSchema,
  lancamentosDaLinhaSchema,
  listarRelatoriosSalvosRespostaSchema,
  modelosDeRelatorio,
  resultadoDoRelatorioSchema,
  type DefinicaoDoRelatorio,
  type LadoDoResultado,
  type ResultadoDoRelatorio,
  type TipoDeLancamento,
} from "@plugga/shared";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { AuditAppender } from "../src/audit/audit-appender.js";
import type { AuthPrincipal } from "../src/core/auth/auth.types.js";
import { NaoProcessavel } from "../src/common/errors/dominio.js";
import { PrismaConciliacaoRepository } from "../src/financeiro/prisma-conciliacao.repository.js";
import { PrismaRelatoriosRepository } from "../src/financeiro/prisma-relatorios.repository.js";
import { parametrosDoRelatorio } from "../src/financeiro/relatorios.rules.js";
import type { PrismaRelatoriosSalvosRepository } from "../src/financeiro/prisma-relatorios-salvos.repository.js";
import { RelatoriosSalvosService } from "../src/financeiro/relatorios-salvos.service.js";
import { RelatoriosService } from "../src/financeiro/relatorios.service.js";
import { contextoBanco } from "../src/prisma/contexto-banco.js";
import { PrismaService } from "../src/prisma/prisma.service.js";
import { assertSafeTestDatabaseUrl } from "./safe-test-environment";

/**
 * O motor dos Relatórios (PLU-360, R3b) contra o Postgres: o tempo (janelas dia, semana e mês no calendário de Manaus) e
 * a situação (faixas de atraso, contas em aberto e vencidas). A soma das janelas é o total do lado, e cada janela bate
 * com uma conta independente, feita em JS sobre as linhas do banco; a semana ISO que atravessa o mês e o ano fica na
 * segunda; as faixas mudam nos dias 0/1/30/31/60/61 de atraso; a conta ainda não aprovada entra, e a cancelada e a
 * transferência não; os tetos de janelas viram erro legível; e a lista dos relatórios salvos com um relatório de cada
 * um dos oito modelos devolve todos os resumos, mesmo com um que estoura o teto.
 *
 * Os dados são de novembro de 2035 a fevereiro de 2036 (o "hoje" é 20/01/2036), longe das outras suítes, que rodam em
 * paralelo no mesmo banco; todo lançamento tem conta e projeto próprios, e os relatórios filtram por eles.
 *
 *     pnpm --filter @plugga/api test:financeiro
 */
const HABILITADO = process.env.RUN_FINANCEIRO_INTEGRATION_TESTS === "true";
const PRAZO_MS = 90_000;
const HOJE = "2036-01-20";
/** 20/01/2036, 11h em Manaus. */
const AGORA = new Date("2036-01-20T15:00:00Z");
const FLUXO = { de: "2035-12-01", ate: "2036-01-31" };
const TUDO = { de: "2035-11-01", ate: "2036-02-29" };

/** O início de um dia de Manaus (UTC-4), como a aplicação grava vencimento, pago_em e recebido_em. */
const diaDeManaus = (dia: string) => new Date(`${dia}T04:00:00Z`);
/** O dia de Manaus de um instante, sem passar pelo código de produção. */
const diaEmManaus = (instante: Date) => new Date(instante.getTime() - 4 * 3_600_000).toISOString().slice(0, 10);
/** O dia, `n` dias depois (negativo: antes). */
const somaDias = (dia: string, n: number) => new Date(new Date(`${dia}T00:00:00Z`).getTime() + n * 86_400_000).toISOString().slice(0, 10);
const segundaDe = (dia: string) => somaDias(dia, -((new Date(`${dia}T00:00:00Z`).getUTCDay() + 6) % 7));
const inicioDaJanela = (dia: string, janela: "dia" | "semana" | "mes") => (janela === "dia" ? dia : janela === "semana" ? segundaDe(dia) : `${dia.slice(0, 7)}-01`);

describe.skipIf(!HABILITADO)("motor dos relatórios, tempo e situação, no Postgres", () => {
  const prisma = new PrismaService();
  const servico = new RelatoriosService(new PrismaRelatoriosRepository(prisma), () => AGORA);
  const conciliacao = new PrismaConciliacaoRepository(prisma, new AuditAppender());
  const marca = `rt-${randomUUID().slice(0, 8)}`;
  const quemSao = ["admin", "relatorios"] as const;
  const sessoes = Object.fromEntries(quemSao.map((quem) => [quem, randomBytes(32).toString("hex")])) as Record<(typeof quemSao)[number], string>;
  let admin: AuthPrincipal;
  let relatorios: AuthPrincipal;
  const ids = { f: "", c: "", c2: "", contaA: "", contaB: "", obra: "", desp: "", rec: "" };
  const codigos = { desp: "", rec: "" };
  const como = <T>(quem: (typeof quemSao)[number], fazer: () => Promise<T>) => contextoBanco.run({ sessionHash: sessoes[quem], agentHash: undefined }, fazer);

  const definicao = (modelo: DefinicaoDoRelatorio["modelo"], filtros: Record<string, unknown> = {}, periodo: Record<string, unknown> = TUDO): DefinicaoDoRelatorio =>
    definicaoDoRelatorioSchema.parse({ modelo, filtros, periodo });
  /** Os filtros que isolam os lançamentos desta suíte, no modelo que aceita cada um. */
  const daMarca = (modelo: DefinicaoDoRelatorio["modelo"]) => (modelo === "abertas" ? { projeto: [ids.obra] } : { conta: [ids.contaA, ids.contaB] });
  const resultado = (def: DefinicaoDoRelatorio) => como("relatorios", async () => resultadoDoRelatorioSchema.parse(await servico.resultado(def)));
  const lado = (r: ResultadoDoRelatorio, qual: "entradas" | "saidas"): LadoDoResultado => r[qual] ?? (() => { throw new Error(`o lado ${qual} veio nulo`); })();
  const totais = (l: LadoDoResultado | null) => (l ? [l.total, l.quantidade] : null);
  const grupos = (l: LadoDoResultado) => l.grupos.map((g) => [g.nome, g.total, g.quantidade]);

  const saida = (d: { categoria?: string | null; venc: string; pago?: string; valor: string; extra?: Partial<Prisma.LancamentoUncheckedCreateInput>; nome: string }) => prisma.lancamento.create({
    data: {
      tipo: "saida", companyId: "plugga", fornecedorId: ids.f, categoriaId: d.categoria === undefined ? ids.desp : d.categoria, contaCorrenteId: ids.contaA, obraId: ids.obra,
      descricao: `${marca} ${d.nome}`, valor: new Prisma.Decimal(d.valor), vencimento: diaDeManaus(d.venc), origem: "avulsa", aprovadoEm: AGORA,
      ...(d.pago ? { etapa: "paga" as const, forma: "pix" as const, pagoEm: diaDeManaus(d.pago), pagamentoRegistradoEm: AGORA } : { etapa: "aprovada" as const }),
      ...d.extra,
    },
    select: { id: true },
  });
  const entrada = (d: { cliente?: string; venc: string; competencia: string; valor: string; recebido?: { dia: string; valor: string }; nome: string }) => prisma.lancamento.create({
    data: {
      tipo: "entrada", companyId: "plugga", clientId: d.cliente ?? ids.c, categoriaId: ids.rec, contaCorrenteId: ids.contaB, obraId: ids.obra,
      descricao: `${marca} ${d.nome}`, valor: new Prisma.Decimal(d.valor), vencimento: diaDeManaus(d.venc), competencia: d.competencia, origem: "cobranca_manual",
      ...(d.recebido
        ? { etapa: "recebida" as const, recebidoEm: diaDeManaus(d.recebido.dia), recebimentoRegistradoEm: AGORA, valorRecebido: new Prisma.Decimal(d.recebido.valor), recebidoAMenorLegado: Number(d.recebido.valor) < Number(d.valor) }
        : { etapa: "gerada" as const }),
    },
    select: { id: true },
  });

  /**
   * A conta independente de um relatório por janela: lê do banco os lançamentos desta suíte e agrupa em JS, com o valor
   * baixado (na entrada, o recebido). O dia de referência é o do pagamento (realizado), o do vencimento, ou, na
   * competência, o primeiro dia do mês da cobrança (a saída, do mês do vencimento).
   */
  const esperadoPorJanela = async (base: "realizado" | "vencimento" | "competencia", janela: "dia" | "semana" | "mes", tipo: TipoDeLancamento, periodo = TUDO, apenas?: (l: { liquidadoEm: Date | null; vencimento: Date }) => boolean) => {
    const linhas = await prisma.lancamento.findMany({
      where: { tipo, canceladoEm: null, origem: { not: "transferencia" }, contaCorrenteId: { in: [ids.contaA, ids.contaB] } },
      select: { valor: true, valorRecebido: true, vencimento: true, competencia: true, liquidadoEm: true },
    });
    const porJanela = new Map<string, { total: Prisma.Decimal; quantidade: number }>();
    for (const l of linhas) {
      if (apenas && !apenas(l)) continue;
      let dia: string;
      if (base === "realizado") {
        if (!l.liquidadoEm) continue;
        dia = diaEmManaus(l.liquidadoEm);
      } else if (base === "vencimento") dia = diaEmManaus(l.vencimento);
      else dia = `${tipo === "entrada" ? l.competencia! : diaEmManaus(l.vencimento).slice(0, 7)}-01`;
      if (dia < periodo.de || dia > periodo.ate) continue;
      const chave = inicioDaJanela(dia, janela);
      const valor = l.liquidadoEm !== null && tipo === "entrada" ? l.valorRecebido ?? l.valor : l.valor;
      const atual = porJanela.get(chave) ?? { total: new Prisma.Decimal(0), quantidade: 0 };
      porJanela.set(chave, { total: atual.total.add(valor), quantidade: atual.quantidade + 1 });
    }
    return [...porJanela.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([inicio, v]) => [inicio, v.total.toFixed(2), v.quantidade] as const);
  };
  const dasJanelas = (l: LadoDoResultado) => l.grupos.map((g) => [g.inicio, g.total, g.quantidade] as const);

  beforeAll(async () => {
    assertSafeTestDatabaseUrl(process.env.DATABASE_URL!, process.env.CI === "true", process.env.PLUGGA_TEST_DB_PORT);
    await prisma.$connect();
    await prisma.company.upsert({ where: { id: "plugga" }, create: { id: "plugga", name: "plugga" }, update: {} });
    const papelAdmin = await prisma.role.upsert({ where: { key: "admin" }, create: { key: "admin", name: "Admin" }, update: {} });
    for (const quem of quemSao) {
      const pessoa = await prisma.user.create({ data: { email: `${marca}-${quem}@teste.local`, name: `${marca} ${quem}`, ...(quem === "admin" ? { platformRoles: { create: { roleId: papelAdmin.id } } } : {}) } });
      if (quem === "relatorios") await prisma.userDepartamento.create({ data: { userId: pessoa.id, departamento: "financeiro", nivel: "membro", telas: ["financeiro.relatorios"] } });
      await prisma.session.create({ data: { userId: pessoa.id, tokenHash: sessoes[quem], expiresAt: new Date(Date.now() + 3_600_000), absoluteExpiresAt: new Date(Date.now() + 7_200_000) } });
      if (quem === "admin") admin = { id: pessoa.id, kind: "user", acesso: { plataforma: "admin", departamentos: [] } };
      else relatorios = { id: pessoa.id, kind: "user", acesso: { plataforma: null, departamentos: [] } };
    }
    ids.f = (await prisma.fornecedor.create({ data: { nome: `${marca} Fornecedor`, categoria: "servico" } })).id;
    ids.c = (await prisma.client.create({ data: { name: `${marca} Cliente` } })).id;
    ids.c2 = (await prisma.client.create({ data: { name: `${marca} Cliente Dois` } })).id;
    ids.contaA = (await prisma.contaCorrente.create({ data: { companyId: "plugga", nome: `${marca} conta A` } })).id;
    ids.contaB = (await prisma.contaCorrente.create({ data: { companyId: "plugga", nome: `${marca} conta B` } })).id;
    ids.obra = (await prisma.obra.create({ data: { companyId: "plugga", nome: `${marca} Projeto` } })).id;
    // Códigos de três dígitos no segundo nível, longe dos das outras suítes (dois dígitos).
    const nivel = 100 + (parseInt(marca.slice(3), 16) % 900);
    codigos.desp = `6.${nivel}.01`;
    codigos.rec = `3.${nivel}.01`;
    ids.desp = (await prisma.categoriaFinanceira.create({ data: { companyId: "plugga", codigo: codigos.desp, nome: `${marca} Despesa`, tipo: "despesa", natureza: "servico", grupoNome: `${marca} Custos` }, select: { id: true } })).id;
    ids.rec = (await prisma.categoriaFinanceira.create({ data: { companyId: "plugga", codigo: codigos.rec, nome: `${marca} Receita`, tipo: "receita", natureza: "receita", grupoNome: `${marca} Receitas` }, select: { id: true } })).id;

    // Fluxo (realizado): a semana de 31/12/2035 (segunda) a 06/01/2036 atravessa o mês e o ano.
    await saida({ venc: "2035-12-20", pago: "2035-12-29", valor: "100.00", nome: "F1 sábado da semana de 24/12" });
    await saida({ venc: "2035-12-31", pago: "2035-12-31", valor: "10.00", nome: "F2 segunda 31/12" });
    const naViradaDoDia = await saida({ venc: "2035-12-31", pago: "2035-12-31", valor: "3.00", nome: "F2b 23:59:59 em Manaus" });
    // 31/12 às 23:59:59,5 em Manaus já é 01/01 em UTC: o dia certo é o de Manaus.
    await prisma.$executeRaw`UPDATE public.lancamentos SET pago_em = '2036-01-01 03:59:59.5+00' WHERE id = ${naViradaDoDia.id}::uuid`;
    await saida({ venc: "2036-01-06", pago: "2036-01-06", valor: "5.00", nome: "F3 domingo 06/01" });
    await saida({ venc: "2036-01-07", pago: "2036-01-07", valor: "7.00", nome: "F4 segunda 07/01" });
    await entrada({ venc: "2035-12-30", competencia: "2035-12", valor: "50.00", recebido: { dia: "2036-01-01", valor: "50.00" }, nome: "F5 recebida 01/01" });
    await entrada({ venc: "2036-01-02", competencia: "2036-01", valor: "40.00", recebido: { dia: "2036-01-03", valor: "30.00" }, nome: "F6 recebida em parte" });
    // Cancelada com pagamento registrado, e uma transferência entre as duas contas: as duas ficam fora.
    await saida({ venc: "2035-12-30", pago: "2035-12-30", valor: "777.00", extra: { etapa: "aprovada", canceladoEm: AGORA, cancelamentoMotivo: "teste" }, nome: "F7 cancelada" });
    await como("admin", () => conciliacao.criarTransferencia({ contaOrigemId: ids.contaA, contaDestinoId: ids.contaB, valor: "5000.00", dia: "2035-12-31", descricao: `${marca} transferência` }, admin, AGORA));

    // Contas em aberto e vencidas: de 0 a 61 dias de atraso contra o hoje (20/01/2036), nos limites das faixas.
    const venc = (diasDeAtraso: number) => somaDias(HOJE, -diasDeAtraso);
    await saida({ venc: venc(-5), valor: "10.00", extra: { etapa: "aberta", aprovadoEm: null }, nome: "A0 a vencer, ainda não aprovada" });
    await saida({ venc: venc(0), valor: "20.00", nome: "A1 vence hoje (0 dia)" });
    await saida({ venc: venc(1), valor: "30.00", nome: "A2 1 dia" });
    await saida({ venc: venc(30), valor: "40.00", nome: "A3 30 dias" });
    await saida({ venc: venc(31), valor: "50.00", nome: "A4 31 dias" });
    await saida({ venc: venc(60), valor: "60.00", nome: "A5 60 dias" });
    await saida({ venc: venc(61), valor: "70.00", nome: "A6 61 dias" });
    await saida({ venc: venc(70), pago: venc(70), valor: "80.00", nome: "A7 paga: fora" });
    await saida({ venc: venc(40), valor: "90.00", extra: { canceladoEm: AGORA, cancelamentoMotivo: "teste" }, nome: "A8 cancelada: fora" });
    await entrada({ cliente: ids.c2, venc: venc(36), competencia: "2035-12", valor: "100.00", nome: "A9 entrada em aberto, 36 dias" });
    await entrada({ cliente: ids.c2, venc: venc(70), competencia: "2035-11", valor: "110.00", recebido: { dia: venc(70), valor: "110.00" }, nome: "A10 entrada recebida: fora" });
  }, PRAZO_MS);

  afterAll(async () => {
    await prisma.$transaction(async (tx) => {
      await tx.$executeRawUnsafe("SET LOCAL session_replication_role = replica");
      const contas = [ids.contaA, ids.contaB];
      const lancamentos = { OR: [{ descricao: { startsWith: marca } }, { contaCorrenteId: { in: contas } }] };
      await tx.historicoDeLancamento.deleteMany({ where: { lancamento: lancamentos } });
      await tx.baixaDoLancamento.deleteMany({ where: { lancamento: lancamentos } });
      await tx.lancamento.deleteMany({ where: lancamentos });
      await tx.transferencia.deleteMany({ where: { contaOrigemId: { in: contas } } });
      await tx.obra.deleteMany({ where: { nome: { startsWith: marca } } });
      await tx.categoriaFinanceira.deleteMany({ where: { nome: { startsWith: marca } } });
      await tx.contaCorrente.deleteMany({ where: { id: { in: contas } } });
      await tx.fornecedor.deleteMany({ where: { nome: { startsWith: marca } } });
      await tx.client.deleteMany({ where: { name: { startsWith: marca } } });
    });
    await prisma.session.deleteMany({ where: { tokenHash: { in: Object.values(sessoes) } } });
    await prisma.user.deleteMany({ where: { email: { startsWith: marca } } });
    await prisma.$disconnect();
  }, PRAZO_MS);

  // ------------------------------------------------------------------------------------------ o fluxo por janela

  it("fluxo de caixa: a soma das janelas é o total do lado, e cada janela (dia, semana e mês) bate com a conta independente; cancelado e transferência ficam fora", async () => {
    for (const janela of ["dia", "semana", "mes"] as const) {
      const r = await resultado(definicao("fluxo", { ...daMarca("fluxo"), janela }, FLUXO));
      expect([r.modelo, r.base, r.agrupamento, r.janela, r.hoje], janela).toEqual(["fluxo", "realizado", "periodo", janela, HOJE]);
      // 100 + 10 + 3 + 5 + 7 de saída; 50 + 30 (o recebido em parte, pelo que entrou) de entrada. Nem os 777 cancelados nem os 5.000 da transferência.
      expect([totais(r.saidas), totais(r.entradas), r.saldo], janela).toEqual([["125.00", 5], ["80.00", 2], "-45.00"]);
      for (const [qual, tipo] of [["saidas", "saida"], ["entradas", "entrada"]] as const) {
        const l = lado(r, qual);
        expect(l.grupos.reduce((t, g) => t.add(g.total), new Prisma.Decimal(0)).toFixed(2), `${janela} ${qual}`).toBe(l.total);
        expect(l.grupos.reduce((q, g) => q + g.quantidade, 0), `${janela} ${qual}`).toBe(l.quantidade);
        expect(dasJanelas(l), `${janela} ${qual}`).toEqual(await esperadoPorJanela("realizado", janela, tipo, FLUXO));
        // Cada janela traz o início dela, em ordem do mais antigo ao mais novo, e a categoria dentro.
        expect(l.grupos.map((g) => g.inicio)).toEqual([...l.grupos.map((g) => g.inicio)].sort());
        for (const g of l.grupos) expect(g.linhas.reduce((t, linha) => t.add(linha.total), new Prisma.Decimal(0)).toFixed(2)).toBe(g.total);
      }
    }
  }, PRAZO_MS);

  it("a semana ISO começa na segunda e atravessa o mês e o ano; o dia é o de Manaus, não o de UTC", async () => {
    const semana = await resultado(definicao("fluxo", { ...daMarca("fluxo"), janela: "semana" }, FLUXO));
    // 29/12/2035 é sábado (semana de 24/12); 31/12 (segunda) a 06/01 (domingo) é uma semana só, e 07/01 abre a seguinte.
    expect(lado(semana, "saidas").grupos.map((g) => [g.inicio, g.nome, g.total, g.quantidade])).toEqual([
      ["2035-12-24", "Semana de 24/12/2035", "100.00", 1],
      // 10 (31/12) + 3 (31/12 às 23:59:59,5 em Manaus, que em UTC já é 01/01) + 5 (domingo 06/01).
      ["2035-12-31", "Semana de 31/12/2035", "18.00", 3],
      ["2036-01-07", "Semana de 07/01/2036", "7.00", 1],
    ]);
    expect(lado(semana, "entradas").grupos.map((g) => [g.inicio, g.total])).toEqual([["2035-12-31", "80.00"]]);
    const mes = await resultado(definicao("fluxo", { ...daMarca("fluxo"), janela: "mes" }, FLUXO));
    // O mês fecha em Manaus: os 3,00 das 23:59:59,5 de 31/12 são de dezembro.
    expect(lado(mes, "saidas").grupos.map((g) => [g.inicio, g.nome, g.total, g.quantidade])).toEqual([
      ["2035-12-01", "Dezembro de 2035", "113.00", 3],
      ["2036-01-01", "Janeiro de 2036", "12.00", 2],
    ]);
    const dia = await resultado(definicao("fluxo", { ...daMarca("fluxo"), janela: "dia" }, FLUXO));
    expect(lado(dia, "saidas").grupos.map((g) => [g.nome, g.total])).toEqual([
      ["29/12/2035", "100.00"], ["31/12/2035", "13.00"], ["06/01/2036", "5.00"], ["07/01/2036", "7.00"],
    ]);
    // A janela padrão é o mês; o filtro de tipo deixa um lado só.
    const padrao = await resultado(definicao("fluxo", { ...daMarca("fluxo"), tipo: "entrada" }, FLUXO));
    expect([padrao.janela, padrao.saidas, padrao.saldo, lado(padrao, "entradas").grupos.map((g) => g.nome)]).toEqual(["mes", null, null, ["Janeiro de 2036"]]);
  }, PRAZO_MS);

  it("os lançamentos de uma janela fecham com a janela: o grupo é o início dela, e o dia de cada lançamento é o da base", async () => {
    const def = definicao("fluxo", { ...daMarca("fluxo"), janela: "semana" }, FLUXO);
    const r = await resultado(def);
    const grupo = lado(r, "saidas").grupos.find((g) => g.inicio === "2035-12-31")!;
    const linha = grupo.linhas[0]!;
    expect([linha.nome, linha.total, linha.quantidade]).toEqual([`${marca} Despesa`, "18.00", 3]);
    const lista = lancamentosDaLinhaSchema.parse(await como("relatorios", () => servico.lancamentosDaLinha({ definicao: def, lado: "saida", chaveDoGrupo: grupo.chave, chaveDaLinha: linha.chave })));
    expect([lista.total, lista.soma, lista.itens.map((i) => i.dia).sort()]).toEqual([3, "18.00", ["2035-12-31", "2035-12-31", "2036-01-06"]]);
    expect(lista.itens.every((i) => i.situacao === "realizada")).toBe(true);
  }, PRAZO_MS);

  // ------------------------------------------------------------------------------------------ o comparativo

  it("comparativo mês a mês: cada base (realizado, vencimento e competência) soma por mês como a conta independente, e a situação recorta", async () => {
    for (const base of ["realizado", "vencimento", "competencia"] as const) {
      const r = await resultado(definicao("comparativo", { ...daMarca("comparativo"), base }));
      expect([r.modelo, r.agrupamento, r.janela, r.base, r.saidasPeloVencimento]).toEqual(["comparativo", "periodo", "mes", base, base === "competencia"]);
      for (const [qual, tipo] of [["saidas", "saida"], ["entradas", "entrada"]] as const) {
        const l = lado(r, qual);
        expect(dasJanelas(l), `${base} ${qual}`).toEqual(await esperadoPorJanela(base, "mes", tipo));
        expect(l.grupos.reduce((t, g) => t.add(g.total), new Prisma.Decimal(0)).toFixed(2)).toBe(l.total);
        expect(new Prisma.Decimal(l.realizado).add(l.emAberto).toFixed(2)).toBe(l.total);
      }
      expect(new Prisma.Decimal(lado(r, "entradas").total).sub(lado(r, "saidas").total).toFixed(2)).toBe(r.saldo);
    }
    // A situação recorta como no motor de dimensões: a vencida é a não liquidada com vencimento antes de hoje.
    const vencidas = await resultado(definicao("comparativo", { ...daMarca("comparativo"), base: "vencimento", situacao: "vencida" }));
    const antesDeHoje = (l: { liquidadoEm: Date | null; vencimento: Date }) => l.liquidadoEm === null && diaEmManaus(l.vencimento) < HOJE;
    expect(dasJanelas(lado(vencidas, "saidas"))).toEqual(await esperadoPorJanela("vencimento", "mes", "saida", TUDO, antesDeHoje));
    // Semana no comparativo também vale (e fica dentro dos tetos).
    const porSemana = await resultado(definicao("comparativo", { ...daMarca("comparativo"), base: "vencimento", janela: "semana" }));
    expect(dasJanelas(lado(porSemana, "saidas"))).toEqual(await esperadoPorJanela("vencimento", "semana", "saida"));
  }, PRAZO_MS);

  // ------------------------------------------------------------------------------------------ contas em aberto e vencidas

  it("faixas de atraso: 0 dia é a vencer; 1 e 30, até 30; 31 e 60, de 31 a 60; 61, mais de 60; a conta ainda não aprovada entra, e a paga, a cancelada e a recebida não", async () => {
    const r = await resultado(definicao("abertas", daMarca("abertas")));
    expect([r.modelo, r.base, r.agrupamento, r.janela, r.hoje]).toEqual(["abertas", "vencimento", "atraso", null, HOJE]);
    // Das faixas à mais atrasada, na ordem natural. A0 (10, ainda não aprovada) e A1 (20) a vencer; A2 (30) e A3 (40) até 30; A4 (50) e A5 (60) de 31 a 60; A6 (70) mais de 60.
    expect(grupos(lado(r, "saidas"))).toEqual([
      ["A vencer", "30.00", 2], ["1 a 30 dias de atraso", "70.00", 2], ["31 a 60 dias de atraso", "110.00", 2], ["Mais de 60 dias de atraso", "70.00", 1],
    ]);
    expect(lado(r, "saidas").grupos.map((g) => g.chave)).toEqual([...faixasDeAtraso]);
    expect(lado(r, "saidas").grupos.every((g) => g.inicio === null)).toBe(true);
    // A entrada em aberto (36 dias) cai em 31 a 60; a recebida, a paga e a cancelada (que somariam 280,00) ficam fora.
    expect(grupos(lado(r, "entradas"))).toEqual([["31 a 60 dias de atraso", "100.00", 1]]);
    expect([totais(r.saidas), totais(r.entradas), r.saldo]).toEqual([["280.00", 7], ["100.00", 1], "-180.00"]);
    // Tudo em aberto: nada realizado.
    expect([lado(r, "saidas").realizado, lado(r, "saidas").emAberto]).toEqual(["0.00", "280.00"]);
  }, PRAZO_MS);

  it("situação em Contas em aberto e vencidas: a vencida é de antes de hoje, a aberta é de hoje em diante; o tipo e o lado do favorecido recortam", async () => {
    const vencidas = await resultado(definicao("abertas", { ...daMarca("abertas"), situacao: "vencida" }));
    expect(grupos(lado(vencidas, "saidas"))).toEqual([["1 a 30 dias de atraso", "70.00", 2], ["31 a 60 dias de atraso", "110.00", 2], ["Mais de 60 dias de atraso", "70.00", 1]]);
    expect(totais(vencidas.entradas)).toEqual(["100.00", 1]);
    // Vencendo hoje (A1) é aberta, e a ainda não aprovada de daqui a 5 dias também.
    const abertas = await resultado(definicao("abertas", { ...daMarca("abertas"), situacao: "aberta" }));
    expect(grupos(lado(abertas, "saidas"))).toEqual([["A vencer", "30.00", 2]]);
    expect(totais(abertas.entradas)).toEqual(["0.00", 0]);
    const soSaidas = await resultado(definicao("abertas", { ...daMarca("abertas"), tipo: "saida" }));
    expect([soSaidas.entradas, totais(soSaidas.saidas)]).toEqual([null, ["280.00", 7]]);
    // O filtro de cliente deixa só as entradas.
    const doCliente = await resultado(definicao("abertas", { ...daMarca("abertas"), cliente: [ids.c2] }));
    expect([doCliente.saidas, totais(doCliente.entradas)]).toEqual([null, ["100.00", 1]]);
    // O período corta pelo vencimento: só de novembro a dezembro de 2035, sobram as de 30, 31, 60 e 61 dias de atraso.
    const recorte = await resultado(definicao("abertas", daMarca("abertas"), { de: "2035-11-01", ate: "2035-12-31" }));
    expect(grupos(lado(recorte, "saidas"))).toEqual([["1 a 30 dias de atraso", "40.00", 1], ["31 a 60 dias de atraso", "110.00", 2], ["Mais de 60 dias de atraso", "70.00", 1]]);
  }, PRAZO_MS);

  it("os lançamentos de uma faixa fecham com a faixa: a mesma situação e o dia do vencimento", async () => {
    const def = definicao("abertas", daMarca("abertas"));
    const r = await resultado(def);
    const linha = lado(r, "saidas").grupos.find((g) => g.chave === "ate_30")!.linhas[0]!;
    const lista = lancamentosDaLinhaSchema.parse(await como("relatorios", () => servico.lancamentosDaLinha({ definicao: def, lado: "saida", chaveDoGrupo: "ate_30", chaveDaLinha: linha.chave })));
    expect([lista.total, lista.soma]).toEqual([2, "70.00"]);
    expect(lista.itens.map((i) => [i.dia, i.situacao, i.valor]).sort()).toEqual([[somaDias(HOJE, -30), "vencida", "40.00"], [somaDias(HOJE, -1), "vencida", "30.00"]]);
    const aVencer = lancamentosDaLinhaSchema.parse(await como("relatorios", () => servico.lancamentosDaLinha({ definicao: def, lado: "saida", chaveDoGrupo: "a_vencer", chaveDaLinha: linha.chave })));
    expect([aVencer.total, aVencer.soma, aVencer.itens.map((i) => i.situacao).sort()]).toEqual([2, "30.00", ["aberta", "aberta"]]);
  }, PRAZO_MS);

  it("virada da meia-noite: com o hoje da ficha, a conta que vence nesse dia continua a vencer na leitura e na expansão; sem ele, a leitura já é do dia seguinte; um dia mais antigo é recusado", async () => {
    // A ficha leu o resultado em 20/01 (hoje); a expansão chega às 00h30 de Manaus de 21/01.
    const depoisDaMeiaNoite = new RelatoriosService(new PrismaRelatoriosRepository(prisma), () => new Date("2036-01-21T04:30:00Z"));
    const def = definicao("abertas", daMarca("abertas"));
    const daFicha = await como("relatorios", () => depoisDaMeiaNoite.resultado(def, HOJE));
    expect(daFicha.hoje).toBe(HOJE);
    expect(grupos(lado(daFicha, "saidas"))).toEqual([["A vencer", "30.00", 2], ["1 a 30 dias de atraso", "70.00", 2], ["31 a 60 dias de atraso", "110.00", 2], ["Mais de 60 dias de atraso", "70.00", 1]]);
    const linha = lado(daFicha, "saidas").grupos.find((g) => g.chave === "a_vencer")!.linhas[0]!;
    const expandida = lancamentosDaLinhaSchema.parse(await como("relatorios", () => depoisDaMeiaNoite.lancamentosDaLinha({ definicao: def, lado: "saida", chaveDoGrupo: "a_vencer", chaveDaLinha: linha.chave }, HOJE)));
    expect([expandida.total, expandida.soma, expandida.itens.map((i) => i.situacao).sort()]).toEqual([2, "30.00", ["aberta", "aberta"]]);
    // Sem o hoje da ficha, a leitura já é de 21/01: a conta que vencia em 20/01 passou para "1 a 30 dias" e saiu da expansão.
    const doDiaSeguinte = await como("relatorios", () => depoisDaMeiaNoite.resultado(def));
    expect([doDiaSeguinte.hoje, grupos(lado(doDiaSeguinte, "saidas"))[0]]).toEqual([somaDias(HOJE, 1), ["A vencer", "10.00", 1]]);
    const semHoje = lancamentosDaLinhaSchema.parse(await como("relatorios", () => depoisDaMeiaNoite.lancamentosDaLinha({ definicao: def, lado: "saida", chaveDoGrupo: "a_vencer", chaveDaLinha: linha.chave })));
    expect([semHoje.total, semHoje.soma]).toEqual([1, "10.00"]);
    // A janela é só hoje e ontem: dois dias antes, ou um dia no futuro, não escolhem o "hoje" do relatório.
    for (const recusado of [somaDias(HOJE, -1), somaDias(HOJE, 2)]) {
      await expect(como("relatorios", () => depoisDaMeiaNoite.resultado(def, recusado))).rejects.toBeInstanceOf(NaoProcessavel);
    }
  }, PRAZO_MS);

  // ------------------------------------------------------------------------------------------ os tetos

  it("tetos de janelas (D8): o fluxo por dia cobre até 366 dias e o comparativo até 36 meses; passou, o erro diz o que reduzir", async () => {
    const dentro = await resultado(definicao("fluxo", { ...daMarca("fluxo"), janela: "dia" }, { de: "2035-01-01", ate: "2036-01-01" }));
    expect(dentro.janela).toBe("dia");
    const dias = como("relatorios", () => servico.resultado(definicao("fluxo", { ...daMarca("fluxo"), janela: "dia" }, { de: "2035-01-01", ate: "2036-01-02" })));
    await expect(dias).rejects.toBeInstanceOf(NaoProcessavel);
    await expect(dias).rejects.toThrow(/367 dias.*agrupe por semana ou por mês/);
    // Por semana e por mês o mesmo período cabe.
    expect((await resultado(definicao("fluxo", { ...daMarca("fluxo"), janela: "semana" }, { de: "2035-01-01", ate: "2036-01-02" }))).janela).toBe("semana");
    expect((await resultado(definicao("comparativo", daMarca("comparativo"), { de: "2033-01-01", ate: "2035-12-31" }))).janela).toBe("mes");
    const meses = como("relatorios", () => servico.resultado(definicao("comparativo", daMarca("comparativo"), { de: "2033-01-01", ate: "2036-01-31" })));
    await expect(meses).rejects.toThrow(/até 36 meses.*tem 37/);
    // O teto também barra o lançamento da linha (a mesma definição).
    await expect(como("relatorios", () => servico.lancamentosDaLinha({ definicao: definicao("fluxo", { janela: "dia" }, { de: "2035-01-01", ate: "2036-12-31" }), lado: "saida", chaveDoGrupo: "2035-12-31", chaveDaLinha: "sem" }))).rejects.toBeInstanceOf(NaoProcessavel);
  }, PRAZO_MS);

  // ------------------------------------------------------------------------------------------ a lista dos salvos

  it("a lista dos relatórios salvos com um relatório de cada um dos oito modelos devolve todos os resumos, e um que estoura o teto vira só o erro dele", async () => {
    // As definições entram na lista por um repositório em memória: a tabela dos salvos é global e a suíte dos salvos
    // confere a ordem dela, então esta suíte não grava nela. O serviço e o resumidor (o motor, no banco) são os reais.
    const agora = AGORA.toISOString();
    const salvar = (modelo: DefinicaoDoRelatorio["modelo"], filtros: DefinicaoDoRelatorio["filtros"], periodo: DefinicaoDoRelatorio["periodo"], nome: string) => relatorioSalvoSchema.parse({
      id: randomUUID(), especie: "relatorio", nome: `${marca} ${nome}`, modelo, filtros, periodo, autor: { id: relatorios.id, nome: "autor" }, createdAt: agora, updatedAt: agora,
    });
    const dosModelos = modelosDeRelatorio.map((modelo) => salvar(
      modelo, modelo === "abertas" ? daMarca("abertas") : modelo === "fluxo" ? { ...daMarca("fluxo"), janela: "dia" } : { projeto: [ids.obra] }, modelo === "fluxo" ? FLUXO : TUDO, `salvo ${modelo}`,
    ));
    const estourado = salvar("comparativo", { projeto: [ids.obra] }, { de: "2030-01-01", ate: "2036-12-31" }, "salvo estoura o teto");
    const emMemoria = { listar: async () => ({ itens: [...dosModelos.slice(0, 4), estourado, ...dosModelos.slice(4)], total: 9 }) } as unknown as PrismaRelatoriosSalvosRepository;
    const salvos = new RelatoriosSalvosService(emMemoria, servico, () => AGORA);

    const lista = listarRelatoriosSalvosRespostaSchema.parse(await como("relatorios", () => salvos.listar()));
    expect(lista.itens.map((i) => i.relatorio.id)).toEqual([...dosModelos.slice(0, 4), estourado, ...dosModelos.slice(4)].map((r) => r.id));
    const meus = lista.itens;
    expect(meus).toHaveLength(9);
    const quebrado = estourado;
    const comResumo = meus.filter((i) => i.relatorio.id !== quebrado.id);
    expect(comResumo.map((i) => i.relatorio.modelo).sort()).toEqual([...modelosDeRelatorio].sort());
    // Os oito vêm com o resumo, que é o do resultado aberto do mesmo relatório.
    for (const item of comResumo) {
      expect(item.erro, item.relatorio.modelo).toBeUndefined();
      const aberto = await como("relatorios", () => servico.resultado(definicaoDoRelatorioSchema.parse({ modelo: item.relatorio.modelo, filtros: item.relatorio.filtros, periodo: item.relatorio.periodo })));
      expect(item.resumo, item.relatorio.modelo).toMatchObject({ periodo: aberto.periodo, base: aberto.base, tipo: aberto.tipo, saldo: aberto.saldo, entradas: aberto.entradas && { total: aberto.entradas.total, quantidade: aberto.entradas.quantidade }, saidas: aberto.saidas && { total: aberto.saidas.total, quantidade: aberto.saidas.quantidade } });
    }
    // O que estoura o teto traz o motivo no card dele, e a lista não cai.
    const doQuebrado = meus.find((i) => i.relatorio.id === quebrado.id)!;
    expect(doQuebrado.relatorio.modelo).toBe("comparativo");
    expect(doQuebrado.resumo).toBeNull();
    expect(doQuebrado.erro).toMatch(/até 36 meses/);
    // As faixas e as janelas aparecem no resumo: o de contas em aberto soma as sete saídas pendentes.
    expect(comResumo.find((i) => i.relatorio.modelo === "abertas")!.resumo?.saidas).toMatchObject({ total: "280.00", quantidade: 7 });
    expect(comResumo.find((i) => i.relatorio.modelo === "fluxo")!.resumo).toMatchObject({ saldo: "-45.00", saidas: { total: "125.00", quantidade: 5 }, entradas: { total: "80.00", quantidade: 2 } });
  }, PRAZO_MS);

  it("se o banco recusar o resumo de um relatório no meio da lista, só o card dele vira erro e os seguintes continuam (savepoint por relatório)", async () => {
    const boa = definicao("fluxo", daMarca("fluxo"), FLUXO);
    const repositorio = new PrismaRelatoriosRepository(prisma);
    const real = parametrosDoRelatorio(boa, HOJE);
    // Um id que não é uuid chega ao banco (o contrato o barraria antes) e o Postgres recusa a conversão: o erro é do banco.
    const estragado = { ...real, projetos: ["isto-nao-e-um-uuid"] };
    const somas = await como("relatorios", () => repositorio.somasDeVarios([real, estragado, real]));
    expect(somas).toHaveLength(3);
    expect(Array.isArray(somas[0])).toBe(true);
    expect(somas[1]).toMatchObject({ erro: expect.stringMatching(/Não foi possível calcular/) });
    expect(Array.isArray(somas[2])).toBe(true);
    expect(somas[2]).toEqual(somas[0]);
  }, PRAZO_MS);
  describe("o prazo absoluto do resumo da lista, com a fila do pool (PLU-360)", () => {
    /** Um pool de UMA conexão: o que um lote espera por ela conta no prazo da lista. */
    const urlPequena = () => {
      const url = new URL(process.env.DATABASE_URL!);
      url.searchParams.set("connection_limit", "1");
      return url.toString();
    };
    const dormir = (ms: number) => new Promise((resolver) => setTimeout(resolver, ms));
    let pequeno: PrismaService;
    beforeAll(async () => {
      pequeno = new PrismaService({ datasourceUrl: urlPequena() });
      await pequeno.$connect();
    });
    afterAll(async () => {
      await pequeno.$disconnect();
    });
    const lista = (n: number) => {
      const real = parametrosDoRelatorio(definicao("fluxo", daMarca("fluxo"), FLUXO), HOJE);
      return Array.from({ length: n }, () => real);
    };

    it("com a única conexão ocupada por mais tempo do que resta do prazo, a lista volta no prazo, com o erro só nos cards (e não 10 s depois)", async () => {
      const repositorio = new PrismaRelatoriosRepository(pequeno);
      const ocupado = pequeno.$transaction((tx) => tx.$executeRaw`SELECT pg_sleep(2)`, { timeout: 10_000 });
      await dormir(150);
      const inicio = Date.now();
      const somas = await como("relatorios", () => repositorio.somasDeVarios(lista(30), 700));
      const gasto = Date.now() - inicio;
      expect(somas).toHaveLength(30);
      expect(somas.every((soma) => !Array.isArray(soma) && "erro" in soma)).toBe(true);
      expect(gasto).toBeLessThan(700 + 600);
      await ocupado;
    }, PRAZO_MS);

    it("a espera que cabe no prazo não perde nada: os três lotes passam pela mesma conexão, e o statement_timeout não vaza para ela", async () => {
      const repositorio = new PrismaRelatoriosRepository(pequeno);
      const ocupado = pequeno.$transaction((tx) => tx.$executeRaw`SELECT pg_sleep(0.5)`, { timeout: 10_000 });
      await dormir(100);
      const somas = await como("relatorios", () => repositorio.somasDeVarios(lista(30), 8_000));
      expect(somas).toHaveLength(30);
      expect(somas.every((soma) => Array.isArray(soma))).toBe(true);
      await ocupado;
      // A transação é local: a mesma (e única) conexão volta ao pool sem limite de comando.
      const limite = (await pequeno.$queryRaw<{ statement_timeout: string }[]>`SHOW statement_timeout`)[0]?.statement_timeout;
      expect(limite).toBe("0");
    }, PRAZO_MS);

    it("o statement_timeout local cancela o resumo que passa do prazo e o SAVEPOINT deixa a transação seguir", async () => {
      const resultado = await pequeno.$transaction(async (tx) => {
        await tx.$executeRaw`SELECT set_config('statement_timeout', ${"150"}, true)`;
        await tx.$executeRaw`SAVEPOINT resumo_do_relatorio`;
        let cancelado = false;
        const inicio = Date.now();
        try {
          await tx.$executeRaw`SELECT pg_sleep(3)`;
        } catch {
          cancelado = true;
          await tx.$executeRaw`ROLLBACK TO SAVEPOINT resumo_do_relatorio`;
          await tx.$executeRaw`RELEASE SAVEPOINT resumo_do_relatorio`;
        }
        const gasto = Date.now() - inicio;
        await tx.$executeRaw`SELECT set_config('statement_timeout', '0', true)`;
        const um = (await tx.$queryRaw<{ um: number }[]>`SELECT 1::int AS um`)[0]?.um;
        return { cancelado, gasto, um };
      }, { timeout: 10_000 });
      expect(resultado.cancelado).toBe(true);
      expect(resultado.gasto).toBeLessThan(1_500);
      expect(resultado.um).toBe(1);
    }, PRAZO_MS);
  });
});
