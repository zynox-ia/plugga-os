import { randomBytes, randomUUID } from "node:crypto";
import { PassThrough, Readable } from "node:stream";

import {
  acaoDoLancamentoSchema,
  acaoEmLoteSchema,
  criarContaAPagarSchema,
  editarLancamentoSchema,
  listarLancamentosQuerySchema,
  quadroFinanceiroQuerySchema,
  statusDosLancamentos,
  type Acesso,
} from "@plugga/shared";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { AuditAppender } from "../src/audit/audit-appender.js";
import { AcessoNegado, EstadoInvalido, RequisicaoInvalida } from "../src/common/errors/dominio.js";
import type { AuthPrincipal } from "../src/core/auth/auth.types.js";
import { FinanceiroService } from "../src/financeiro/financeiro.service.js";
import { papelNoFinanceiro, type PapelNoFinanceiro } from "../src/financeiro/financeiro.rules.js";
import type { NotasFiscaisService } from "../src/financeiro/notas-fiscais.service.js";
import { PrismaFinanceiroRepository } from "../src/financeiro/prisma-financeiro.repository.js";
import { contextoBanco } from "../src/prisma/contexto-banco.js";
import { PrismaService } from "../src/prisma/prisma.service.js";
import { PrismaTarefasRepository } from "../src/tarefas/prisma-tarefas.repository.js";
import { vinculoDoAtalho } from "../src/tarefas/tarefas.rules.js";

/**
 * A lista de Lançamentos do Figma 02A a 02Q contra o Postgres de verdade: os filtros novos, o status, a ordenação, a paginação e os
 * totais, o comprovante no resumo, o quadro de quatro colunas, os motivos de recusa, o cancelamento sem motivo, o responsável, o lote e o
 * .zip por ids. Inclui a prova de que o chip das Tarefas e o total de `status=aberto` são o mesmo número.
 *
 *     pnpm --filter @plugga/api test:financeiro
 */
const HABILITADO = process.env.RUN_FINANCEIRO_INTEGRATION_TESTS === "true";
const PRAZO_MS = 90_000;
// 23/11/2026, 10h em Manaus.
const AGORA = new Date("2026-11-23T14:00:00Z");

const acessoDoMembro = (telas: string[]): Acesso => ({ plataforma: null, departamentos: [{ departamento: "financeiro", nivel: "membro", telas }] }) as unknown as Acesso;

describe.skipIf(!HABILITADO)("financeiro: a lista de Lançamentos (02A a 02Q) no Postgres", { timeout: PRAZO_MS }, () => {
  const prisma = new PrismaService();
  const repositorio = new PrismaFinanceiroRepository(prisma, new AuditAppender());
  const marca = `lst-${randomUUID().slice(0, 8)}`;
  const P = `${marca} L:`; // descrição da lista fixa
  const sessao = randomBytes(32).toString("hex");
  const comoAdmin = <T>(fazer: () => Promise<T>) => contextoBanco.run({ sessionHash: sessao, agentHash: undefined }, fazer);
  const papel = papelNoFinanceiro({ plataforma: "admin", departamentos: [] } as unknown as Acesso);
  let principal: AuthPrincipal;
  let membro: AuthPrincipal;
  let papelMembro: PapelNoFinanceiro;
  let foraDoFinanceiro: string;
  const ids = { fornecedor: "", alfa: "", beta: "", cliMu: "", cliZeta: "", catA: "", catB: "", catWaze: "", receita: "", contaP: "", contaP2: "", contaWaze: "", obra: "" };
  const L: Record<string, string> = {};

  let relogio = AGORA.getTime();
  // Dentro da sessão: a checagem do responsável pergunta ao banco quem é do Financeiro, e a função confere a tela pela sessão.
  const novaConta = (dados: Record<string, unknown> = {}) => comoAdmin(() => repositorio.criarContaAPagar(criarContaAPagarSchema.parse({
    empresa: "plugga", fornecedorId: ids.alfa, categoriaId: ids.catA, contaCorrenteId: ids.contaP, descricao: `${marca} conta`, valor: "100.00", vencimento: "2026-11-30", forma: "boleto", ...dados,
  }), principal));
  const agirEm = (id: string, acao: unknown, quando: Date = AGORA, quem: AuthPrincipal = principal, p: PapelNoFinanceiro = papel) =>
    comoAdmin(() => repositorio.executarAcao(id, acaoDoLancamentoSchema.parse(acao), quem, p, quando));
  const agir = (id: string, acao: unknown) => agirEm(id, acao);
  const anexar = (id: string, nome = "comprovante.pdf", tamanho = 10) =>
    repositorio.registrarAnexo(id, "comprovante", { chave: `${marca}/${randomUUID()}.pdf`, nome, tamanho, tipo: "application/pdf" }, principal, papel, new Date((relogio += 1_000)));
  const pagar = async (id: string, extra: { nome?: string; tamanho?: number } = {}) => {
    await agir(id, { acao: "aprovar" });
    await anexar(id, extra.nome, extra.tamanho);
    await agir(id, { acao: "registrar_pagamento", forma: "pix", contaCorrenteId: ids.contaP, pagoEm: "2026-11-22" });
  };
  let competencia = 2040;
  const novaEntrada = async (dados: { descricao: string; valor: number; vencimento: string; clientId: string; etapa?: "gerada" | "enviada" | "recebida"; empresa?: string }) => (await prisma.lancamento.create({
    data: {
      tipo: "entrada", companyId: dados.empresa ?? "plugga", clientId: dados.clientId, categoriaId: ids.receita, descricao: dados.descricao, valor: dados.valor, vencimento: new Date(`${dados.vencimento}T04:00:00Z`),
      competencia: `${(competencia += 1)}-01`, etapa: dados.etapa ?? "gerada", origem: "cobranca_manual",
      ...(dados.etapa === "recebida" ? { recebidoEm: AGORA, valorRecebido: dados.valor, recebimentoRegistradoEm: AGORA } : {}),
      ...(dados.etapa === "enviada" ? { enviadoEm: AGORA, envioCanal: "email" } : {}),
    },
    select: { id: true },
  })).id;
  const consulta = (q: Record<string, unknown> = {}, p: PapelNoFinanceiro = papel) => comoAdmin(() => repositorio.listar(listarLancamentosQuerySchema.parse({ busca: P, empresa: "plugga", ...q }), p, AGORA));
  const idsDe = (itens: { id: string }[]) => itens.map((i) => i.id);
  const nomesDe = (chaves: string[]) => chaves.map((k) => L[k]!);
  const doGrupo = (chaves: string[]) => [...nomesDe(chaves)].sort();

  beforeAll(async () => {
    await prisma.$connect();
    const admin = await prisma.role.upsert({ where: { key: "admin" }, create: { key: "admin", name: "Admin" }, update: {} });
    for (const id of ["plugga", "waze"]) await prisma.company.upsert({ where: { id }, create: { id, name: id }, update: {} });
    const pessoa = await prisma.user.create({ data: { email: `${marca}@teste.local`, name: `${marca} Pessoa`, platformRoles: { create: { roleId: admin.id } } } });
    principal = { id: pessoa.id, kind: "user", acesso: { plataforma: "admin", departamentos: [] } as unknown as Acesso };
    await prisma.session.create({ data: { userId: pessoa.id, tokenHash: sessao, expiresAt: new Date(Date.now() + 3_600_000), absoluteExpiresAt: new Date(Date.now() + 7_200_000) } });
    // O membro do Financeiro (não é Gerente): opera pagar e receber, e conta como pessoa do Financeiro para ser responsável.
    const telasDoMembro = ["financeiro.pagar", "financeiro.receber"];
    const membroDb = await prisma.user.create({ data: { email: `${marca}-membro@teste.local`, name: `${marca} Membro`, departamentos: { create: { departamento: "financeiro", nivel: "membro", telas: telasDoMembro } } } });
    membro = { id: membroDb.id, kind: "user", acesso: acessoDoMembro(telasDoMembro) };
    papelMembro = papelNoFinanceiro(membro.acesso);
    foraDoFinanceiro = (await prisma.user.create({ data: { email: `${marca}-fora@teste.local`, name: `${marca} Fora` } })).id;

    ids.fornecedor = (await prisma.fornecedor.create({ data: { nome: `${marca} Fornecedor`, categoria: "servico" } })).id;
    ids.alfa = (await prisma.fornecedor.create({ data: { nome: `${marca} Alfa F`, categoria: "servico" } })).id;
    ids.beta = (await prisma.fornecedor.create({ data: { nome: `${marca} Beta F`, categoria: "servico" } })).id;
    ids.cliMu = (await prisma.client.create({ data: { name: `${marca} Cliente Mu` } })).id;
    ids.cliZeta = (await prisma.client.create({ data: { name: `${marca} Cliente Zeta` } })).id;
    const sufixo = String(parseInt(marca.slice(4), 16) % 100_000);
    const categoria = (companyId: string, codigo: string, tipo: "receita" | "despesa", nome: string) => prisma.categoriaFinanceira.create({
      data: { companyId, codigo, nome: `${marca} ${nome}`, tipo, natureza: tipo === "receita" ? "receita" : "servico", grupoNome: "Teste" },
    }).then((c) => c.id);
    ids.catA = await categoria("plugga", `9.11.${sufixo}`, "despesa", "cat A");
    ids.catB = await categoria("plugga", `9.12.${sufixo}`, "despesa", "cat B");
    ids.catWaze = await categoria("waze", `9.11.${sufixo}`, "despesa", "cat W");
    ids.receita = await categoria("plugga", `9.13.${sufixo}`, "receita", "receita");
    const conta = (companyId: string, sigla: string) => prisma.contaCorrente.create({ data: { companyId, omieCodigo: `${marca}-${sigla}`, nome: `${marca} conta ${sigla}` } }).then((c) => c.id);
    ids.contaP = await conta("plugga", "P");
    ids.contaP2 = await conta("plugga", "P2");
    ids.contaWaze = await conta("waze", "W");
    ids.obra = (await prisma.obra.create({ data: { companyId: "plugga", nome: `${marca} projeto` } })).id;

    // O conjunto fixo da lista (empresa plugga), todos com a descrição `${P} …`.
    const d = (n: string) => `${P} ${n}`;
    L.S1 = await novaConta({ descricao: d("S1"), valor: "300.00", vencimento: "2026-11-10", fornecedorId: ids.beta, projetoId: ids.obra });
    L.S2 = await novaConta({ descricao: d("S2"), valor: "50.00", vencimento: "2026-12-05", fornecedorId: ids.alfa, categoriaId: ids.catB, contaCorrenteId: ids.contaP2, responsavelId: membro.id });
    L.S3 = await novaConta({ descricao: d("S3"), valor: "700.00", vencimento: "2026-11-25", fornecedorId: ids.alfa });
    await agir(L.S3, { acao: "aprovar" });
    L.S4 = await novaConta({ descricao: d("S4"), valor: "120.00", vencimento: "2026-11-01", fornecedorId: ids.beta });
    await pagar(L.S4, { nome: "primeiro.pdf", tamanho: 5 });
    // O comprovante foi trocado depois: o resumo mostra só o atual.
    await anexar(L.S4, "segundo.pdf", 22);
    L.S5 = await novaConta({ descricao: d("S5"), valor: "80.00", vencimento: "2026-11-12", fornecedorId: ids.beta });
    await agir(L.S5, { acao: "cancelar", motivo: `${marca} duplicada` });
    const conciliada = async (nome: string, vencimento: string, conciliadoEm: Date, valor: string) => {
      const id = await novaConta({ descricao: d(nome), valor, vencimento, fornecedorId: ids.alfa });
      await prisma.lancamento.update({
        where: { id },
        data: { etapa: "conciliada", aprovadoEm: AGORA, pagoEm: new Date("2026-11-20T04:00:00Z"), pagamentoRegistradoEm: AGORA, conciliadoEm, conciliadoPorId: principal.id },
      });
      return id;
    };
    L.S6 = await conciliada("S6", "2026-11-03", AGORA, "60.00");
    L.S6b = await conciliada("S6b", "2026-10-20", new Date("2026-10-15T14:00:00Z"), "61.00");
    L.E1 = await novaEntrada({ descricao: d("E1"), valor: 1000, vencimento: "2026-11-15", clientId: ids.cliZeta });
    L.E2 = await novaEntrada({ descricao: d("E2"), valor: 250, vencimento: "2026-12-10", clientId: ids.cliMu, etapa: "enviada" });
    L.E3 = await novaEntrada({ descricao: d("E3"), valor: 400, vencimento: "2026-11-02", clientId: ids.cliZeta, etapa: "recebida" });
    L.E4 = await novaEntrada({ descricao: d("E4"), valor: 90, vencimento: "2026-11-14", clientId: ids.cliMu });
    await agir(L.E4, { acao: "cancelar" });
    // A perna de uma transferência entre contas fica fora de todos os status e do quadro.
    const transferencia = await prisma.transferencia.create({ data: { companyId: "plugga", contaOrigemId: ids.contaP, contaDestinoId: ids.contaP2, valor: 15, dia: AGORA, descricao: d("transferência") } });
    L.T1 = (await prisma.lancamento.create({
      data: { tipo: "saida", companyId: "plugga", transferenciaId: transferencia.id, contaCorrenteId: ids.contaP, descricao: d("perna"), valor: 15, vencimento: AGORA, etapa: "paga", origem: "transferencia", pagoEm: AGORA, pagamentoRegistradoEm: AGORA },
      select: { id: true },
    })).id;
    L.S7 = await novaConta({ empresa: "waze", descricao: d("S7"), valor: "10.00", vencimento: "2026-12-01", fornecedorId: ids.fornecedor, categoriaId: ids.catWaze, contaCorrenteId: ids.contaWaze });
  }, PRAZO_MS);

  afterAll(async () => {
    await prisma.$transaction(async (tx) => {
      await tx.$executeRawUnsafe("SET LOCAL session_replication_role = replica");
      const lancamentos = { lancamento: { descricao: { startsWith: marca } } };
      await tx.omieEnvio.deleteMany({ where: lancamentos });
      await tx.omieLancamento.deleteMany({ where: lancamentos });
      await tx.anexoDeLancamento.deleteMany({ where: lancamentos });
      await tx.historicoDeLancamento.deleteMany({ where: lancamentos });
      await tx.ucDeLancamento.deleteMany({ where: lancamentos });
      await tx.baixaDoLancamento.deleteMany({ where: { lancamento: { descricao: { startsWith: marca } } } });
      await tx.lancamento.deleteMany({ where: { descricao: { startsWith: marca } } });
      await tx.transferencia.deleteMany({ where: { descricao: { startsWith: marca } } });
      await tx.obra.deleteMany({ where: { nome: { startsWith: marca } } });
      await tx.categoriaFinanceira.deleteMany({ where: { nome: { startsWith: marca } } });
      await tx.contaCorrente.deleteMany({ where: { nome: { startsWith: marca } } });
      await tx.fornecedor.deleteMany({ where: { nome: { startsWith: marca } } });
      await tx.client.deleteMany({ where: { name: { startsWith: marca } } });
    });
    await prisma.session.deleteMany({ where: { tokenHash: sessao } });
    await prisma.user.deleteMany({ where: { email: { startsWith: marca } } });
    await prisma.$disconnect();
  }, PRAZO_MS);

  // ------------------------------------------------------------ filtros

  describe("filtros novos", () => {
    it("categoria, projeto, banco e responsável recortam, sozinhos e juntos", async () => {
      expect([...idsDe((await consulta({ status: "todos", categoriaId: ids.catB })).itens)]).toEqual([L.S2]);
      expect(idsDe((await consulta({ status: "todos", projetoId: ids.obra })).itens)).toEqual([L.S1]);
      expect(idsDe((await consulta({ status: "todos", contaCorrenteId: ids.contaP2 })).itens)).toEqual([L.S2]);
      expect(idsDe((await consulta({ status: "todos", responsavelId: membro.id })).itens)).toEqual([L.S2]);
      expect((await consulta({ status: "todos", responsavelId: principal.id })).itens.map((i) => i.id).sort()).toEqual(doGrupo(["S1", "S3", "S4", "S6", "S6b"]));
      // Juntos: o responsável do S2 com a categoria do S3 não dá nada.
      expect((await consulta({ status: "todos", responsavelId: membro.id, categoriaId: ids.catA })).itens).toEqual([]);
      expect(idsDe((await consulta({ status: "todos", responsavelId: membro.id, categoriaId: ids.catB, contaCorrenteId: ids.contaP2 })).itens)).toEqual([L.S2]);
    });

    it("venceDe e venceAte valem inclusive nas duas pontas, em dias de Manaus, e cada ponta vale sozinha", async () => {
      expect(idsDe((await consulta({ status: "todos", venceDe: "2026-11-25", venceAte: "2026-11-25" })).itens)).toEqual([L.S3]);
      expect((await consulta({ status: "todos", venceDe: "2026-11-10", venceAte: "2026-11-15" })).itens.map((i) => i.id).sort()).toEqual(doGrupo(["S1", "E1"]));
      expect((await consulta({ status: "todos", venceDe: "2026-12-05" })).itens.map((i) => i.id).sort()).toEqual(doGrupo(["S2", "E2"]));
      expect((await consulta({ status: "todos", venceAte: "2026-10-20" })).itens.map((i) => i.id)).toEqual([L.S6b]);
      expect((await consulta({ status: "todos", venceDe: "2026-12-11" })).itens).toEqual([]);
    });

    it("a empresa e o tipo seguem valendo; a lista sem os filtros novos é a de sempre (inclui a perna da transferência)", async () => {
      const waze = await comoAdmin(() => repositorio.listar(listarLancamentosQuerySchema.parse({ busca: P, empresa: "waze" }), papel, AGORA));
      expect(idsDe(waze.itens)).toEqual([L.S7]);
      const so = await consulta({ tipo: "entrada" });
      expect(so.itens.every((i) => i.tipo === "entrada")).toBe(true);
      expect(idsDe((await consulta()).itens)).toContain(L.T1);
    });
  });

  // ------------------------------------------------------------ status

  describe("status", () => {
    const conjunto = async (status: string, p: PapelNoFinanceiro = papel) => (await consulta({ status }, p)).itens.map((i) => i.id).sort();

    it("aberto, para aprovar, em atraso, pagos, cancelados e todos", async () => {
      expect(await conjunto("aberto")).toEqual(doGrupo(["S1", "S2", "S3", "E1", "E2"]));
      expect(await conjunto("para_aprovar")).toEqual(doGrupo(["S1", "S2"]));
      expect(await conjunto("atraso")).toEqual(doGrupo(["S1", "E1"]));
      expect(await conjunto("pagos")).toEqual(doGrupo(["S4", "S6", "S6b", "E3"]));
      expect(await conjunto("cancelados")).toEqual(doGrupo(["S5", "E4"]));
      expect(await conjunto("todos")).toEqual(doGrupo(["S1", "S2", "S3", "S4", "S6", "S6b", "E1", "E2", "E3"]));
    });

    it("a transferência entre contas fica fora de todos os status e só a situação transferencias a lista", async () => {
      for (const status of statusDosLancamentos) expect(await conjunto(status)).not.toContain(L.T1);
      expect(idsDe((await consulta({ situacao: "transferencias" })).itens)).toEqual([L.T1]);
    });

    it("status e situação juntos não passam pelo contrato", () => {
      expect(listarLancamentosQuerySchema.safeParse({ status: "aberto", situacao: "pagar" }).success).toBe(false);
      expect(listarLancamentosQuerySchema.safeParse({ status: "cancelados", venceDe: "2026-11-01" }).success).toBe(false);
    });

    it("quem só alcança as saídas vê só saídas em cada status", async () => {
      const soSaidas = papelNoFinanceiro(acessoDoMembro(["financeiro.pagar"]));
      expect(await conjunto("aberto", soSaidas)).toEqual(doGrupo(["S1", "S2", "S3"]));
      expect(await conjunto("pagos", soSaidas)).toEqual(doGrupo(["S4", "S6", "S6b"]));
      const soEntradas = papelNoFinanceiro(acessoDoMembro(["financeiro.receber"]));
      expect(await conjunto("todos", soEntradas)).toEqual(doGrupo(["E1", "E2", "E3"]));
      const nenhum = await consulta({ status: "todos" }, papelNoFinanceiro(acessoDoMembro([])));
      expect(nenhum).toMatchObject({ itens: [], total: 0, totais: { entradas: "0.00", saidas: "0.00" } });
    });

    it("o número do chip das Tarefas é o total de status=aberto: o mesmo predicado, em todas as empresas e para quem alcança só um tipo", async () => {
      const tarefas = new PrismaTarefasRepository(prisma, new AuditAppender());
      const alcanceDe = (p: PapelNoFinanceiro) => ({ saidas: p.saidas, entradas: p.entradas, conciliacao: false });
      const chip = async (empresa: string, p: PapelNoFinanceiro) => {
        const agregados = await comoAdmin(() => tarefas.agregadosDosAtalhos(new Set(["lancamentos"])));
        return vinculoDoAtalho("lancamentos", empresa, agregados, alcanceDe(p))?.quantidade ?? null;
      };
      const total = async (empresa: string, p: PapelNoFinanceiro) => {
        const query = listarLancamentosQuerySchema.parse({ status: "aberto", ...(empresa === "ambas" ? {} : { empresa }) });
        return (await comoAdmin(() => repositorio.listar(query, p, AGORA))).total;
      };
      const soSaidas = papelNoFinanceiro(acessoDoMembro(["financeiro.pagar"]));
      const soEntradas = papelNoFinanceiro(acessoDoMembro(["financeiro.receber"]));
      // Os outros arquivos do test:financeiro gravam no mesmo banco em paralelo: só vale o par lido sem escrita no meio (o chip e o total
      // iguais antes e depois), repetindo a leitura até haver um momento quieto.
      for (const empresa of ["plugga", "waze", "ambas"]) {
        for (const p of [papel, soSaidas, soEntradas]) {
          let estavel: [number | null, number] | null = null;
          for (let tentativa = 0; tentativa < 40 && !estavel; tentativa++) {
            const chip1 = await chip(empresa, p);
            const total1 = await total(empresa, p);
            const chip2 = await chip(empresa, p);
            const total2 = await total(empresa, p);
            if (chip1 === chip2 && total1 === total2) estavel = [chip1, total1];
            else await new Promise((r) => setTimeout(r, 150));
          }
          expect(estavel, `${empresa}: não houve um momento sem escrita para comparar`).not.toBeNull();
          expect(estavel![0], `${empresa}: chip e total de status=aberto`).toBe(estavel![1]);
        }
      }
      // Nos dados desta suíte o número existe de verdade (não é zero dos dois lados por acaso): a lista fixa tem 5 em aberto na Plugga.
      expect(await total("plugga", papel)).toBeGreaterThanOrEqual(5);
    });
  });

  // ------------------------------------------------------------ ordem, paginação e totais

  describe("ordenação, paginação e totais", () => {
    const ordenado = async (ordem: string, direcao: "asc" | "desc" = "asc") => idsDe((await consulta({ status: "todos", ordem, direcao })).itens);

    it("sem `ordem`, a ordem de sempre: em aberto por vencimento, depois o liquidado", async () => {
      const lista = idsDe((await consulta({ status: "todos" })).itens);
      expect(lista.slice(0, 5)).toEqual(nomesDe(["S1", "E1", "S3", "S2", "E2"]));
      expect(lista.slice(5).sort()).toEqual(doGrupo(["S4", "S6", "S6b", "E3"]));
    });

    it("vencimento, valor, status, lançamento e responsável, nos dois sentidos", async () => {
      expect(await ordenado("vencimento")).toEqual(nomesDe(["S6b", "S4", "E3", "S6", "S1", "E1", "S3", "S2", "E2"]));
      expect(await ordenado("vencimento", "desc")).toEqual(nomesDe(["E2", "S2", "S3", "E1", "S1", "S6", "E3", "S4", "S6b"]));
      expect(await ordenado("valor")).toEqual(nomesDe(["S2", "S6", "S6b", "S4", "E2", "S1", "E3", "S3", "E1"]));
      expect(await ordenado("valor", "desc")).toEqual(nomesDe(["E1", "S3", "E3", "S1", "E2", "S4", "S6b", "S6", "S2"]));
      expect(await ordenado("status")).toEqual(nomesDe(["S1", "E1", "S2", "S3", "E2", "S4", "E3", "S6b", "S6"]));
      // O que a linha mostra em cima: a descrição da despesa e o cliente da receita. Misturar os dois depende da marca do teste; por tipo, não.
      const porTipo = async (tipo: "saida" | "entrada", direcao: "asc" | "desc") => idsDe((await consulta({ status: "todos", tipo, ordem: "lancamento", direcao })).itens);
      expect(await porTipo("saida", "asc")).toEqual(nomesDe(["S1", "S2", "S3", "S4", "S6", "S6b"]));
      expect(await porTipo("saida", "desc")).toEqual(nomesDe(["S6b", "S6", "S4", "S3", "S2", "S1"]));
      // Na receita, o cliente; dentro do mesmo cliente o desempate segue o vencimento crescente, também ao inverter.
      expect(await porTipo("entrada", "asc")).toEqual(nomesDe(["E2", "E3", "E1"]));
      expect(await porTipo("entrada", "desc")).toEqual(nomesDe(["E3", "E1", "E2"]));
      expect(await ordenado("responsavel")).toEqual(nomesDe(["S2", "S6b", "S4", "S6", "S1", "S3", "E3", "E1", "E2"]));
      // Sem responsável fica no fim também ao inverter.
      expect(await ordenado("responsavel", "desc")).toEqual(nomesDe(["S6b", "S4", "S6", "S1", "S3", "S2", "E3", "E1", "E2"]));
    });

    it("a ordem vale no filtro inteiro: as páginas, juntas, são a lista ordenada, e o total e as somas não mudam de página", async () => {
      const inteira = await consulta({ status: "todos", ordem: "valor", direcao: "desc" });
      expect(inteira).toMatchObject({ pagina: 1, paginas: 1, total: 9 });
      const paginas = [];
      for (const pagina of [1, 2, 3]) paginas.push(await consulta({ status: "todos", ordem: "valor", direcao: "desc", tamanho: 4, pagina }));
      expect(paginas.flatMap((p) => idsDe(p.itens))).toEqual(idsDe(inteira.itens));
      expect(paginas.map((p) => p.itens.length)).toEqual([4, 4, 1]);
      for (const [i, p] of paginas.entries()) expect(p).toMatchObject({ pagina: i + 1, tamanho: 4, paginas: 3, total: 9, totais: inteira.totais });
    });

    it("sem `ordem` a paginação segue a ordem da tela, atravessando de em aberto para liquidado", async () => {
      const inteira = idsDe((await consulta({ status: "todos" })).itens);
      const metade = await consulta({ status: "todos", tamanho: 3, pagina: 2 });
      expect(idsDe(metade.itens)).toEqual(inteira.slice(3, 6));
      const ultima = await consulta({ status: "todos", tamanho: 3, pagina: 3 });
      expect(idsDe(ultima.itens)).toEqual(inteira.slice(6, 9));
      expect(await consulta({ status: "todos", tamanho: 3, pagina: 4 })).toMatchObject({ itens: [], pagina: 4, paginas: 3, total: 9 });
    });

    it("`totais` somam o filtro inteiro (entradas e saídas), com o resultado de `total` e `paginas`", async () => {
      const p1 = await consulta({ status: "todos", tamanho: 2, pagina: 1 });
      expect(p1.totais).toEqual({ entradas: "1650.00", saidas: "1291.00" });
      expect(p1).toMatchObject({ total: 9, paginas: 5, tamanho: 2 });
      expect((await consulta({ status: "pagos" })).totais).toEqual({ entradas: "400.00", saidas: "241.00" });
      expect((await consulta({ status: "cancelados" })).totais).toEqual({ entradas: "90.00", saidas: "80.00" });
      expect((await consulta({ status: "atraso", tipo: "saida" })).totais).toEqual({ entradas: "0.00", saidas: "300.00" });
    });

    it("sem `tamanho` a lista vem inteira, com página 1 de 1 e o tamanho dos itens", async () => {
      const r = await consulta({ status: "todos", pagina: 3 });
      expect(r).toMatchObject({ pagina: 1, paginas: 1, total: 9, tamanho: 9 });
      expect(r.itens).toHaveLength(9);
      const vazia = await consulta({ status: "cancelados", busca: `${marca} nada` });
      expect(vazia).toMatchObject({ itens: [], total: 0, pagina: 1, tamanho: 1, paginas: 1 });
    });
  });

  // ------------------------------------------------------------ comprovante

  describe("comprovante no resumo", () => {
    it("o comprovante atual aparece na lista, no quadro e na ficha; sem comprovante é nulo; o trocado não conta", async () => {
      const lista = await consulta({ status: "todos" });
      const doItem = (chave: string) => lista.itens.find((i) => i.id === L[chave])!;
      expect(doItem("S4").comprovante).toEqual({ nome: "segundo.pdf", tamanho: 22 });
      expect(doItem("S3").comprovante).toBeNull();
      expect(doItem("E1").comprovante).toBeNull();
      const ficha = await comoAdmin(() => repositorio.obter(L.S4!, papel, AGORA));
      expect(ficha.comprovante).toEqual({ nome: "segundo.pdf", tamanho: 22 });
      expect(ficha.anexos).toBe(1);
      const quadro = await comoAdmin(() => repositorio.quadro(quadroFinanceiroQuerySchema.parse({ busca: P, empresa: "plugga" }), papel, AGORA));
      const noQuadro = quadro.colunas.flatMap((c) => c.itens).find((i) => i.id === L.S4);
      expect(noQuadro?.comprovante).toEqual({ nome: "segundo.pdf", tamanho: 22 });
    });
  });

  // ------------------------------------------------------------ quadro

  describe("quadro de quatro colunas", () => {
    const quadro = (q: Record<string, unknown> = {}, p: PapelNoFinanceiro = papel) => comoAdmin(() => repositorio.quadro(quadroFinanceiroQuerySchema.parse({ busca: P, empresa: "plugga", ...q }), p, AGORA));
    const coluna = (r: Awaited<ReturnType<typeof quadro>>, id: string) => r.colunas.find((c) => c.id === id)!;

    it("para aprovar, em aberto, pago e conciliado, nesta ordem, sem cancelados nem transferências", async () => {
      const r = await quadro();
      expect(r.colunas.map((c) => c.id)).toEqual(["para_aprovar", "em_aberto", "pago", "conciliado"]);
      expect(idsDe(coluna(r, "para_aprovar").itens)).toEqual(nomesDe(["S1", "S2"]));
      expect(idsDe(coluna(r, "em_aberto").itens)).toEqual(nomesDe(["E1", "S3", "E2"]));
      expect(idsDe(coluna(r, "pago").itens).sort()).toEqual(doGrupo(["S4", "E3"]));
      // O conciliado é só o do mês corrente de Manaus: o de outubro fica de fora.
      expect(idsDe(coluna(r, "conciliado").itens)).toEqual([L.S6]);
      const todos = idsDe(r.colunas.flatMap((c) => c.itens));
      for (const fora of ["S5", "E4", "T1", "S6b", "S7"]) expect(todos).not.toContain(L[fora]);
    });

    it("quantidade e totais são do conjunto inteiro da coluna, por tipo", async () => {
      const r = await quadro();
      expect(r.colunas.map((c) => [c.id, c.quantidade, c.totalEntradas, c.totalSaidas])).toEqual([
        ["para_aprovar", 2, "0.00", "350.00"],
        ["em_aberto", 3, "1250.00", "700.00"],
        ["pago", 2, "400.00", "120.00"],
        ["conciliado", 1, "0.00", "60.00"],
      ]);
    });

    it("os filtros avançados valem, o alcance recorta os tipos e quem alcança nada recebe as colunas vazias", async () => {
      expect(idsDe(coluna(await quadro({ categoriaId: ids.catB }), "para_aprovar").itens)).toEqual([L.S2]);
      expect(coluna(await quadro({ categoriaId: ids.catB }), "em_aberto").quantidade).toBe(0);
      expect(idsDe(coluna(await quadro({ responsavelId: membro.id }), "para_aprovar").itens)).toEqual([L.S2]);
      expect(idsDe(coluna(await quadro({ venceDe: "2026-11-25", venceAte: "2026-12-05" }), "em_aberto").itens)).toEqual([L.S3]);
      const soEntradas = await quadro({}, papelNoFinanceiro(acessoDoMembro(["financeiro.receber"])));
      expect(coluna(soEntradas, "para_aprovar").quantidade).toBe(0);
      expect(idsDe(coluna(soEntradas, "em_aberto").itens)).toEqual(nomesDe(["E1", "E2"]));
      const nenhum = await quadro({}, papelNoFinanceiro(acessoDoMembro([])));
      expect(nenhum.colunas.map((c) => [c.id, c.quantidade])).toEqual([["para_aprovar", 0], ["em_aberto", 0], ["pago", 0], ["conciliado", 0]]);
    });
  });

  // ------------------------------------------------------------ opções: motivos de recusa

  describe("motivos de recusa nas opções", () => {
    const opcoes = (p: PapelNoFinanceiro = papel) => comoAdmin(() => repositorio.opcoes(p));
    const dia2099 = (n: number) => new Date(Date.UTC(2099, 0, 1, 12, 0, n));

    it("os motivos já usados, do mais recente ao mais antigo, sem repetir por maiúscula, acento ou espaço, e sem o texto padrão das receitas", async () => {
      const recusar = async (motivo: string | undefined, quando: Date, entrada = false) => {
        const id = entrada
          ? await novaEntrada({ descricao: `${marca} motivo entrada`, valor: 1, vencimento: "2026-12-30", clientId: ids.cliMu })
          : await novaConta({ descricao: `${marca} motivo despesa` });
        await agirEm(id, { acao: "cancelar", ...(motivo ? { motivo } : {}) }, quando);
      };
      await recusar(`${marca} Fatura duplicada`, dia2099(1));
      await recusar(`${marca} Não é nossa`, dia2099(2));
      await recusar(`  ${marca}  fatura DUPLICADA `, dia2099(3));
      await recusar(`${marca} Valor errado`, dia2099(4));
      await recusar(undefined, dia2099(5), true);
      await recusar(`${marca} Cliente desistiu`, dia2099(6), true);
      const { motivosDeRecusa } = await opcoes();
      const meus = (motivosDeRecusa ?? []).filter((m) => m.includes(marca));
      // O mais recente primeiro; a repetição fica com a grafia do uso mais recente; o motivo da receita não entra. O último é o da despesa
      // cancelada na montagem desta suíte (2026), bem mais antiga que as de 2099 daqui.
      expect(meus).toEqual([`${marca} Valor errado`, `${marca} fatura DUPLICADA`, `${marca} Não é nossa`, `${marca} duplicada`]);
      expect(motivosDeRecusa).not.toContain("Cancelada sem motivo informado.");
      expect(motivosDeRecusa!.length).toBeLessThanOrEqual(30);
      const chaves = motivosDeRecusa!.map((m) => m.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase().replace(/\s+/g, " ").trim());
      expect(new Set(chaves).size).toBe(chaves.length);
    }, PRAZO_MS);

    it("quem não alcança as saídas não recebe motivos", async () => {
      expect((await opcoes(papelNoFinanceiro(acessoDoMembro(["financeiro.receber"])))).motivosDeRecusa).toEqual([]);
    });
  });

  // ------------------------------------------------------------ cancelar

  describe("cancelar com e sem motivo", () => {
    it("a despesa com motivo cancela e guarda o texto (o evento não o leva); sem motivo, cancela com o texto padrão", async () => {
      const id = await novaConta({ descricao: `${marca} cancelar despesa` });
      await agir(id, { acao: "cancelar", motivo: "Lançada em duplicidade" });
      const ficha = await comoAdmin(() => repositorio.obter(id, papel, AGORA));
      expect(ficha).toMatchObject({ cancelado: true, marcos: { cancelado: { motivo: "Lançada em duplicidade" } } });
      const evento = await prisma.eventLog.findFirstOrThrow({ where: { entityId: id, eventName: "financeiro.lancamento.cancelado" } });
      expect(JSON.stringify(evento.payload)).not.toContain("duplicidade");
      const sem = await novaConta({ descricao: `${marca} cancelar despesa sem motivo` });
      await agir(sem, { acao: "cancelar" });
      expect((await comoAdmin(() => repositorio.obter(sem, papel, AGORA)))).toMatchObject({ cancelado: true, marcos: { cancelado: { motivo: "Cancelada sem motivo informado." } } });
    });

    it("a receita sem motivo cancela com o texto padrão; com motivo, guarda o dela", async () => {
      const sem = await novaEntrada({ descricao: `${marca} cancelar receita`, valor: 10, vencimento: "2026-12-20", clientId: ids.cliMu });
      await agir(sem, { acao: "cancelar" });
      expect((await comoAdmin(() => repositorio.obter(sem, papel, AGORA))).marcos.cancelado?.motivo).toBe("Cancelada sem motivo informado.");
      const com = await novaEntrada({ descricao: `${marca} cancelar receita 2`, valor: 10, vencimento: "2026-12-20", clientId: ids.cliMu });
      await agir(com, { acao: "cancelar", motivo: "Cliente desistiu" });
      expect((await comoAdmin(() => repositorio.obter(com, papel, AGORA))).marcos.cancelado?.motivo).toBe("Cliente desistiu");
    });
  });

  // ------------------------------------------------------------ editar o responsável

  describe("editar o responsável", () => {
    const editar = (id: string, dados: Record<string, unknown>, quem = principal, p = papel) => comoAdmin(() => repositorio.editar(id, editarLancamentoSchema.parse(dados), quem, p));
    const responsavelDe = async (id: string) => (await prisma.lancamento.findUniqueOrThrow({ where: { id }, select: { responsavelId: true } })).responsavelId;

    it("troca para uma pessoa do Financeiro, tira com null, e cada edição vai ao histórico e à auditoria", async () => {
      const id = await novaConta({ descricao: `${marca} resp` });
      await editar(id, { responsavelId: membro.id });
      expect(await responsavelDe(id)).toBe(membro.id);
      expect((await comoAdmin(() => repositorio.obter(id, papel, AGORA))).responsavel).toEqual({ id: membro.id, nome: `${marca} Membro` });
      const evento = await prisma.eventLog.findFirstOrThrow({ where: { entityId: id, eventName: "financeiro.lancamento.updated" }, orderBy: { occurredAt: "desc" } });
      expect(evento.payload).toEqual({ campos: ["responsavelId"] });
      expect((await prisma.historicoDeLancamento.findMany({ where: { lancamentoId: id, tipo: "editado" } })).map((h) => h.dados)).toEqual([{ campos: ["responsavelId"] }]);
      await editar(id, { responsavelId: null });
      expect(await responsavelDe(id)).toBeNull();
      // O mesmo valor não grava nem gera evento.
      await editar(id, { responsavelId: null });
      expect(await prisma.eventLog.count({ where: { entityId: id, eventName: "financeiro.lancamento.updated" } })).toBe(2);
    });

    it("recusa quem não é do Financeiro e o que já foi pago ou cancelado; o membro pode editar a conta aberta", async () => {
      const id = await novaConta({ descricao: `${marca} resp 2` });
      await expect(editar(id, { responsavelId: foraDoFinanceiro })).rejects.toMatchObject({ message: "Responsável precisa ser uma pessoa ativa do Financeiro.", detalhes: [{ campo: "responsavelId" }] });
      await expect(editar(id, { responsavelId: randomUUID() })).rejects.toBeInstanceOf(RequisicaoInvalida);
      expect(await responsavelDe(id)).toBe(principal.id);
      await editar(id, { responsavelId: membro.id }, membro, papelMembro);
      expect(await responsavelDe(id)).toBe(membro.id);
      const paga = await novaConta({ descricao: `${marca} resp paga` });
      await pagar(paga);
      await expect(editar(paga, { responsavelId: membro.id })).rejects.toBeInstanceOf(EstadoInvalido);
      const cancelada = await novaConta({ descricao: `${marca} resp cancelada` });
      await agir(cancelada, { acao: "cancelar", motivo: "x" });
      await expect(editar(cancelada, { responsavelId: membro.id })).rejects.toBeInstanceOf(EstadoInvalido);
    });
  });

  // ------------------------------------------------------------ lote

  describe("ações em lote", () => {
    const lote = (corpo: Record<string, unknown>, quem: AuthPrincipal = principal, p: PapelNoFinanceiro = papel) => comoAdmin(() => repositorio.executarLote(acaoEmLoteSchema.parse(corpo), quem, p, AGORA));
    const conta = (nome: string, extras: Record<string, unknown> = {}) => novaConta({ descricao: `${marca} LT: ${nome}`, ...extras });
    const aprovada = async (nome: string) => {
      const id = await conta(nome);
      await agir(id, { acao: "aprovar" });
      return id;
    };
    const etapaDe = async (id: string) => (await prisma.lancamento.findUniqueOrThrow({ where: { id }, select: { etapa: true } })).etapa;
    const eventos = (id: string, nome: string) => prisma.eventLog.count({ where: { entityId: id, eventName: nome } });
    const linha = (r: Awaited<ReturnType<typeof lote>>, id: string) => r.resultados.find((x) => x.id === id)!;

    it("aprovar: cada um à parte, sucesso parcial, com o erro claro e o código de cada linha; id inexistente não revela nada", async () => {
      const aberta = await conta("aprovar 1");
      const jaAprovada = await aprovada("aprovar 2");
      const entrada = await novaEntrada({ descricao: `${marca} LT: aprovar entrada`, valor: 5, vencimento: "2026-12-20", clientId: ids.cliMu });
      const fantasma = randomUUID();
      const antes = await eventos(jaAprovada, "financeiro.lancamento.aprovado");
      const r = await lote({ acao: "aprovar", ids: [aberta, jaAprovada, entrada, fantasma, aberta] });
      expect(r).toMatchObject({ passaram: 1, falharam: 3 });
      expect(r.resultados.map((x) => x.id)).toEqual([aberta, jaAprovada, entrada, fantasma]);
      expect(linha(r, aberta)).toMatchObject({ ok: true, codigo: expect.stringMatching(/^CP-\d{4,}$/) });
      expect(linha(r, jaAprovada)).toMatchObject({ ok: false, erro: "A conta já foi aprovada." });
      expect(linha(r, entrada)).toMatchObject({ ok: false, erro: "Só conta a pagar é aprovada.", codigo: expect.stringMatching(/^CR-\d{4,}$/) });
      expect(linha(r, fantasma)).toMatchObject({ ok: false, erro: "Lançamento não encontrado.", codigo: "—" });
      expect(await etapaDe(aberta)).toBe("aprovada");
      // A auditoria é a da ação individual: um evento por lançamento que passou, nenhum nos que falharam.
      expect(await eventos(aberta, "financeiro.lancamento.aprovado")).toBe(1);
      expect(await eventos(jaAprovada, "financeiro.lancamento.aprovado")).toBe(antes);
      expect((await comoAdmin(() => repositorio.obter(aberta, papel, AGORA))).marcos.aprovado?.por?.id).toBe(principal.id);
    });

    it("aprovar é da Gerente: o membro recebe o erro em cada linha, nada muda e o inexistente continua não encontrado", async () => {
      const aberta = await conta("aprovar membro");
      const r = await lote({ acao: "aprovar", ids: [aberta, randomUUID()] }, membro, papelMembro);
      expect(r).toMatchObject({ passaram: 0, falharam: 2 });
      expect(linha(r, aberta)).toMatchObject({ ok: false, erro: "Só a Gerente aprova." });
      expect(r.resultados[1]).toMatchObject({ ok: false, erro: "Lançamento não encontrado." });
      expect(await etapaDe(aberta)).toBe("aberta");
      expect(await eventos(aberta, "financeiro.lancamento.aprovado")).toBe(0);
    });

    it("registrar pagamento: usa a forma e a conta do lançamento e o comprovante atual; cada falha diz o que falta", async () => {
      const completa = await aprovada("pagar ok");
      await anexar(completa, "pago.pdf", 33);
      const semComprovante = await aprovada("pagar sem comprovante");
      const semForma = await aprovada("pagar sem forma");
      await anexar(semForma);
      await prisma.lancamento.update({ where: { id: semForma }, data: { forma: null } });
      const semConta = await aprovada("pagar sem conta");
      await anexar(semConta);
      await prisma.lancamento.update({ where: { id: semConta }, data: { contaCorrenteId: null } });
      const naoAprovada = await conta("pagar aberta");
      await anexar(naoAprovada);
      const r = await lote({ acao: "registrar_pagamento", ids: [completa, semComprovante, semForma, semConta, naoAprovada], pagoEm: "2026-11-22" });
      expect(r).toMatchObject({ passaram: 1, falharam: 4 });
      expect(linha(r, completa).ok).toBe(true);
      expect(linha(r, semComprovante)).toMatchObject({ ok: false, erro: "Anexe o comprovante antes de pagar." });
      expect(linha(r, semForma)).toMatchObject({ ok: false, erro: "Complete a forma e a conta do pagamento no lançamento." });
      expect(linha(r, semConta)).toMatchObject({ ok: false, erro: "Complete a forma e a conta do pagamento no lançamento." });
      expect(linha(r, naoAprovada)).toMatchObject({ ok: false, erro: "A conta precisa ser aprovada antes de paga." });
      const ficha = await comoAdmin(() => repositorio.obter(completa, papel, AGORA));
      expect(ficha).toMatchObject({ etapa: "paga", forma: "boleto", contaCorrente: { id: ids.contaP }, marcos: { pago: { pagoEm: "2026-11-22" } }, comprovante: { nome: "pago.pdf", tamanho: 33 } });
      expect(await eventos(completa, "financeiro.lancamento.pago")).toBe(1);
      for (const id of [semComprovante, semForma, semConta, naoAprovada]) expect(await eventos(id, "financeiro.lancamento.pago")).toBe(0);
    });

    it("registrar pagamento: o dia futuro e o que já foi pago ou cancelado falham por linha; o membro (não Gerente) paga", async () => {
      const a = await aprovada("pagar futuro");
      await anexar(a);
      const futuro = await lote({ acao: "registrar_pagamento", ids: [a], pagoEm: "2026-11-24" });
      expect(linha(futuro, a)).toMatchObject({ ok: false, erro: "O dia do pagamento não pode ser futuro." });
      const jaPaga = await aprovada("pagar já paga");
      await anexar(jaPaga);
      const cancelada = await aprovada("pagar cancelada");
      await agir(cancelada, { acao: "cancelar", motivo: "x" });
      const doMembro = await aprovada("pagar do membro");
      await anexar(doMembro);
      await lote({ acao: "registrar_pagamento", ids: [jaPaga], pagoEm: "2026-11-22" });
      const r = await lote({ acao: "registrar_pagamento", ids: [jaPaga, cancelada, doMembro], pagoEm: "2026-11-22" }, membro, papelMembro);
      expect(linha(r, jaPaga)).toMatchObject({ ok: false, erro: "A conta já foi paga." });
      expect(linha(r, cancelada)).toMatchObject({ ok: false, erro: "O lançamento está cancelado." });
      expect(linha(r, doMembro).ok).toBe(true);
      expect((await comoAdmin(() => repositorio.obter(doMembro, papel, AGORA))).marcos.pago?.por?.id).toBe(membro.id);
    });

    it("mudar responsável: troca onde se pode editar, e o pago, o cancelado e quem não é do Financeiro falham por linha", async () => {
      const aberta = await conta("resp aberta");
      const paga = await conta("resp paga");
      await pagar(paga);
      const cancelada = await conta("resp cancelada");
      await agir(cancelada, { acao: "cancelar", motivo: "x" });
      const entrada = await novaEntrada({ descricao: `${marca} LT: resp entrada`, valor: 5, vencimento: "2026-12-20", clientId: ids.cliMu });
      const r = await lote({ acao: "mudar_responsavel", ids: [aberta, paga, cancelada, entrada], responsavelId: membro.id });
      expect(r).toMatchObject({ passaram: 2, falharam: 2 });
      expect(linha(r, aberta).ok).toBe(true);
      expect(linha(r, entrada).ok).toBe(true);
      expect(linha(r, paga)).toMatchObject({ ok: false, erro: "Lançamento pago, recebido ou cancelado não se edita." });
      expect(linha(r, cancelada)).toMatchObject({ ok: false, erro: "Lançamento pago, recebido ou cancelado não se edita." });
      expect((await prisma.lancamento.findUniqueOrThrow({ where: { id: aberta } })).responsavelId).toBe(membro.id);
      expect(await eventos(aberta, "financeiro.lancamento.updated")).toBe(1);
      const fora = await lote({ acao: "mudar_responsavel", ids: [aberta], responsavelId: foraDoFinanceiro });
      expect(linha(fora, aberta)).toMatchObject({ ok: false, erro: "Responsável precisa ser uma pessoa ativa do Financeiro." });
    });

    it("quem não alcança o tipo vê o lançamento como inexistente; quem só lê o tipo não opera", async () => {
      const saida = await conta("alcance saída");
      const soEntradas = papelNoFinanceiro(acessoDoMembro(["financeiro.receber"]));
      const r = await lote({ acao: "mudar_responsavel", ids: [saida, randomUUID()], responsavelId: membro.id }, membro, soEntradas);
      expect(r.resultados.map((x) => (x.ok ? null : [x.erro, x.codigo]))).toEqual([["Lançamento não encontrado.", "—"], ["Lançamento não encontrado.", "—"]]);
      expect(await etapaDe(saida)).toBe("aberta");
      const soLe = papelNoFinanceiro({ plataforma: null, departamentos: [{ departamento: "financeiro", nivel: "leitura", telas: ["financeiro.pagar"] }] } as unknown as Acesso);
      const lido = await lote({ acao: "mudar_responsavel", ids: [saida], responsavelId: membro.id }, membro, soLe);
      expect(linha(lido, saida)).toMatchObject({ ok: false, erro: "Você só consulta este tipo de lançamento." });
      expect((await prisma.lancamento.findUniqueOrThrow({ where: { id: saida } })).responsavelId).toBe(principal.id);
    });
  });

  // ------------------------------------------------------------ .zip por ids

  describe("comprovantes por ids", () => {
    it("só os comprovantes atuais dos lançamentos escolhidos, do tipo que a pessoa alcança, fora os cancelados", async () => {
      const comComprovante = await novaConta({ descricao: `${marca} ZIP: com` });
      await pagar(comComprovante, { nome: "z.pdf", tamanho: 7 });
      const semComprovante = await novaConta({ descricao: `${marca} ZIP: sem` });
      const cancelado = await novaConta({ descricao: `${marca} ZIP: cancelado` });
      await anexar(cancelado);
      await agir(cancelado, { acao: "cancelar", motivo: "x" });
      const todos = [comComprovante, semComprovante, cancelado, randomUUID(), L.S4!];
      const r = await comoAdmin(() => repositorio.comprovantesDosIds(todos, ["saida", "entrada"], 500));
      expect(r.total).toBe(2);
      expect(r.itens).toHaveLength(2);
      expect(r.itens.map((i) => i.nome).sort()).toEqual(["segundo.pdf", "z.pdf"]);
      for (const item of r.itens) expect(item.nomePadronizado).toMatch(/^2026-11-22 · CP-\d{4,} · .* · R\$ \d+,00\.pdf$/);
      const soEntradas = await comoAdmin(() => repositorio.comprovantesDosIds(todos, ["entrada"], 500));
      expect(soEntradas).toEqual({ total: 0, itens: [] });
    });

    it("o serviço monta o .zip com o nome padronizado de cada comprovante e recusa o que não tem nenhum ou não alcança", async () => {
      const id = await novaConta({ descricao: `${marca} ZIP: serviço` });
      await pagar(id, { nome: "servico.pdf", tamanho: 9 });
      const lido: string[] = [];
      const armazenamento = {
        ler: async (chave: string) => {
          lido.push(chave);
          return { objeto: { corpo: Readable.from([Buffer.from("%PDF-1.4 conteudo")]) }, cliente: { destroy: () => undefined } };
        },
      };
      const servico = new FinanceiroService(repositorio, () => AGORA, armazenamento as never, {} as NotasFiscaisService);
      const zip = await comoAdmin(() => servico.prepararZipDosComprovantesDosIds({ ids: [id, id, randomUUID()] }, principal));
      expect(zip.arquivos).toBe(1);
      const saida = new PassThrough();
      const pedacos: Buffer[] = [];
      saida.on("data", (c: Buffer) => pedacos.push(c));
      await zip.escrever(saida);
      saida.end();
      const bytes = Buffer.concat(pedacos);
      expect(bytes.subarray(0, 2).toString()).toBe("PK");
      expect(bytes.toString("utf8")).toContain("· CP-");
      expect(lido).toHaveLength(1);
      await expect(comoAdmin(() => servico.prepararZipDosComprovantesDosIds({ ids: [randomUUID()] }, principal))).rejects.toMatchObject({ message: "Nenhum dos lançamentos escolhidos tem comprovante." });
      await expect(comoAdmin(() => servico.prepararZipDosComprovantesDosIds({ ids: [id] }, { ...membro, acesso: acessoDoMembro([]) }))).rejects.toBeInstanceOf(AcessoNegado);
      // Quem só alcança as entradas não recebe o comprovante de uma saída.
      await expect(comoAdmin(() => servico.prepararZipDosComprovantesDosIds({ ids: [id] }, { ...membro, acesso: acessoDoMembro(["financeiro.receber"]) }))).rejects.toMatchObject({ message: "Nenhum dos lançamentos escolhidos tem comprovante." });
    });
  });
});
