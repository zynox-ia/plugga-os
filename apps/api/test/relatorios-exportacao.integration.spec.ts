import { randomBytes, randomUUID } from "node:crypto";

import { CanActivate, ExecutionContext, Injectable, UnauthorizedException, type INestApplication } from "@nestjs/common";
import { Test } from "@nestjs/testing";
import { Prisma } from "@prisma/client";
import { definicaoDoRelatorioSchema, relatorioCompletoSchema, type Acesso, type CompanyKey, type DefinicaoDoRelatorio } from "@plugga/shared";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { FiltroGlobalDeExcecoes } from "../src/common/errors/filtro-global.js";
import { ContextoBancoInterceptor } from "../src/core/auth/contexto-banco.interceptor.js";
import { SessionAuthGuard } from "../src/core/auth/session-auth.guard.js";
import { PrismaRelatoriosExportacaoRepository } from "../src/financeiro/prisma-relatorios-exportacao.repository.js";
import { PrismaRelatoriosRepository } from "../src/financeiro/prisma-relatorios.repository.js";
import { PrismaRelatoriosSalvosRepository } from "../src/financeiro/prisma-relatorios-salvos.repository.js";
import { AuditAppender } from "../src/audit/audit-appender.js";
import { RelatoriosCompletoController } from "../src/financeiro/relatorios-completo.controller.js";
import { RelatoriosCompletoService } from "../src/financeiro/relatorios-completo.service.js";
import { RelatoriosExportacaoController } from "../src/financeiro/relatorios-exportacao.controller.js";
import { RelatorioPdf } from "../src/financeiro/relatorios-exportacao.pdf.js";
import { RelatoriosExportacaoService } from "../src/financeiro/relatorios-exportacao.service.js";
import { RelatoriosSalvosService } from "../src/financeiro/relatorios-salvos.service.js";
import { RelatoriosService } from "../src/financeiro/relatorios.service.js";
import { contextoBanco } from "../src/prisma/contexto-banco.js";
import { PrismaService } from "../src/prisma/prisma.service.js";
import { reais } from "../src/financeiro/relatorios-exportacao.rules.js";
import { assertSafeTestDatabaseUrl } from "./safe-test-environment";
import { paginasDoPdf } from "./pdf-texto";

/**
 * A exportação dos Relatórios (PLU-360, R5) contra o Postgres, pela rota HTTP (guards reais de acesso e filtro de
 * erros; só a sessão é de teste): o CSV traz todos os lançamentos do relatório e a soma de cada lado bate com o
 * resultado do motor, em cada base; o PDF é o relatório completo (dois formatos de página) e bate com o CSV; a sessão sem a tela recebe 403 na rota e arquivo vazio nas
 * funções de leitura; acima de 20.000 lançamentos a resposta é 422.
 *
 * Os dados são de março e agosto de 2034, longe das outras suítes, que rodam em paralelo no mesmo banco; a conferência
 * é feita no recorte das contas da marca.
 *
 *     pnpm --filter @plugga/api test:financeiro
 */
const HABILITADO = process.env.RUN_FINANCEIRO_INTEGRATION_TESTS === "true";
const PRAZO_MS = 120_000;
/** O dia de hoje do relatório: 25/03/2034 em Manaus. */
const AGORA = new Date("2034-03-25T15:00:00Z");
const MARCO = { de: "2034-03-01", ate: "2034-03-31" };
const diaDeManaus = (dia: string) => new Date(`${dia}T04:00:00Z`);

/** Uma linha do CSV em células, desfazendo as aspas. */
function celulasDoCsv(linha: string): string[] {
  const celulas: string[] = [];
  let atual = "";
  let entreAspas = false;
  for (let i = 0; i < linha.length; i += 1) {
    const c = linha[i]!;
    if (entreAspas) {
      if (c === "\"" && linha[i + 1] === "\"") { atual += "\""; i += 1; } else if (c === "\"") entreAspas = false; else atual += c;
    } else if (c === "\"") entreAspas = true;
    else if (c === ";") { celulas.push(atual); atual = ""; } else atual += c;
  }
  celulas.push(atual);
  return celulas;
}

describe.skipIf(!HABILITADO)("exportação dos relatórios no Postgres", () => {
  const prisma = new PrismaService();
  const marca = `rx-${randomUUID().slice(0, 8)}`;
  const quemSao = ["admin", "relatorios", "pagar", "semFinanceiro"] as const;
  type Quem = (typeof quemSao)[number];
  const sessoes = Object.fromEntries(quemSao.map((q) => [q, randomBytes(32).toString("hex")])) as Record<Quem, string>;
  const pessoas = Object.fromEntries(quemSao.map((q) => [q, ""])) as Record<Quem, string>;
  const acessos: Record<Quem, Acesso> = {
    admin: { plataforma: "admin", departamentos: [] },
    relatorios: { plataforma: null, departamentos: [{ departamento: "financeiro", nivel: "membro", telas: ["financeiro.relatorios"] }] },
    pagar: { plataforma: null, departamentos: [{ departamento: "financeiro", nivel: "membro", telas: ["financeiro.pagar"] }] },
    semFinanceiro: { plataforma: null, departamentos: [{ departamento: "crm", nivel: "membro", telas: ["crm.clientes"] }] },
  } as unknown as Record<Quem, Acesso>;
  const ids = { f1: "", c1: "", c2: "", contaP: "", contaW: "", obraP: "", servP: "", servW: "", recP: "" };
  let app: INestApplication;
  let servico: RelatoriosExportacaoService;
  let servicoPequeno: RelatoriosExportacaoService;
  let completoService: RelatoriosCompletoService;
  let motor: RelatoriosService;
  let salvoId = "";
  let appPequeno: INestApplication;

  /** A sessão de teste: quem pede vem no cabeçalho; o resto (acesso, filtro de erros, contexto do banco) é o da aplicação. */
  @Injectable()
  class SessaoDeTeste implements CanActivate {
    canActivate(contexto: ExecutionContext): boolean {
      const pedido = contexto.switchToHttp().getRequest<{ headers: Record<string, string>; authPrincipal?: unknown; databaseSessionHash?: string }>();
      const quem = pedido.headers["x-quem"] as Quem | undefined;
      if (!quem || !quemSao.includes(quem)) throw new UnauthorizedException();
      pedido.authPrincipal = { id: pessoas[quem], kind: "user", acesso: acessos[quem] };
      pedido.databaseSessionHash = sessoes[quem];
      return true;
    }
  }

  /** A rota de exportação com os guards reais de acesso e o filtro de erros da aplicação; só a sessão é de teste. */
  const subir = async (servicoDaRota: RelatoriosExportacaoService, completoDaRota: RelatoriosCompletoService): Promise<INestApplication> => {
    const modulo = await Test.createTestingModule({
      controllers: [RelatoriosExportacaoController, RelatoriosCompletoController],
      providers: [{ provide: RelatoriosExportacaoService, useValue: servicoDaRota }, { provide: RelatoriosCompletoService, useValue: completoDaRota }],
    })
      .overrideGuard(SessionAuthGuard).useClass(SessaoDeTeste)
      .compile();
    const aplicacao = modulo.createNestApplication();
    aplicacao.useGlobalInterceptors(new ContextoBancoInterceptor());
    aplicacao.useGlobalFilters(new FiltroGlobalDeExcecoes());
    await aplicacao.init();
    return aplicacao;
  };
  const como = <T>(quem: Quem, fazer: () => Promise<T>) => contextoBanco.run({ sessionHash: sessoes[quem], agentHash: undefined }, fazer);
  const definicao = (modelo: DefinicaoDoRelatorio["modelo"], filtros: Record<string, unknown> = {}, periodo: Record<string, unknown> = MARCO): DefinicaoDoRelatorio =>
    definicaoDoRelatorioSchema.parse({ modelo, filtros: { conta: [ids.contaP, ids.contaW], ...filtros }, periodo });
  const consulta = (formato: string, extra: Record<string, string> = {}) =>
    new URLSearchParams({ formato, modelo: "categorias", ...MARCO, conta: `${ids.contaP},${ids.contaW}`, ...extra }).toString();
  const baixar = (url: string, quem: Quem) =>
    request(app.getHttpServer()).get(url).set("x-quem", quem).buffer(true).parse((res, fim) => {
      const partes: Buffer[] = [];
      res.on("data", (parte: Buffer) => partes.push(parte));
      res.on("end", () => fim(null, Buffer.concat(partes)));
    });
  const linhasDoCsv = (conteudo: Buffer) => conteudo.toString("utf8").slice(1).split("\r\n").filter((l) => l.length > 0).slice(1).map(celulasDoCsv);
  const decimal = (valor: string) => new Prisma.Decimal(valor.replace(",", "."));
  const somaPorTipo = (linhas: string[][], tipo: "Entrada" | "Saída") =>
    linhas.filter((c) => c[1] === tipo).reduce((t, c) => t.add(decimal(c[11]!)), new Prisma.Decimal(0));

  type Saida = { empresa?: CompanyKey; fornecedor?: string | null; categoria: string | null; conta: string; venc: string; pago?: string; valor: string; obra?: string; nome: string; extra?: Partial<Prisma.LancamentoUncheckedCreateInput> };
  const saida = (d: Saida) => prisma.lancamento.create({
    data: {
      tipo: "saida", companyId: d.empresa ?? "plugga", fornecedorId: d.fornecedor === undefined ? ids.f1 : d.fornecedor, categoriaId: d.categoria, contaCorrenteId: d.conta, obraId: d.obra ?? null,
      descricao: `${marca} ${d.nome}`, valor: new Prisma.Decimal(d.valor), vencimento: diaDeManaus(d.venc), origem: "avulsa", aprovadoEm: AGORA,
      ...(d.pago ? { etapa: "paga" as const, forma: "pix" as const, pagoEm: diaDeManaus(d.pago), pagamentoRegistradoEm: AGORA } : { etapa: "aprovada" as const }),
      ...d.extra,
    },
    select: { id: true },
  });
  type Entrada = { cliente?: string; categoria: string; conta: string; venc: string; recebido?: { dia: string; valor: string }; valor: string; competencia: string; nome: string };
  const entrada = (d: Entrada) => prisma.lancamento.create({
    data: {
      tipo: "entrada", companyId: "plugga", clientId: d.cliente ?? ids.c1, categoriaId: d.categoria, contaCorrenteId: d.conta,
      descricao: `${marca} ${d.nome}`, valor: new Prisma.Decimal(d.valor), vencimento: diaDeManaus(d.venc), competencia: d.competencia, origem: "cobranca_manual",
      ...(d.recebido
        ? { etapa: "recebida" as const, recebidoEm: diaDeManaus(d.recebido.dia), recebimentoRegistradoEm: AGORA, valorRecebido: new Prisma.Decimal(d.recebido.valor), recebidoAMenorLegado: Number(d.recebido.valor) < Number(d.valor) }
        : { etapa: "gerada" as const }),
    },
    select: { id: true },
  });

  beforeAll(async () => {
    assertSafeTestDatabaseUrl(process.env.DATABASE_URL!, process.env.CI === "true", process.env.PLUGGA_TEST_DB_PORT);
    await prisma.$connect();
    for (const id of ["plugga", "waze"]) await prisma.company.upsert({ where: { id }, create: { id, name: id }, update: {} });
    const papelAdmin = await prisma.role.upsert({ where: { key: "admin" }, create: { key: "admin", name: "Admin" }, update: {} });
    for (const quem of quemSao) {
      const departamento = quem === "semFinanceiro" ? "crm" : "financeiro";
      const telas = quem === "relatorios" ? ["financeiro.relatorios"] : quem === "pagar" ? ["financeiro.pagar"] : ["crm.clientes"];
      const pessoa = await prisma.user.create({ data: { email: `${marca}-${quem}@teste.local`, name: `${marca} ${quem}`, ...(quem === "admin" ? { platformRoles: { create: { roleId: papelAdmin.id } } } : {}) } });
      if (quem !== "admin") await prisma.userDepartamento.create({ data: { userId: pessoa.id, departamento, nivel: "membro", telas } });
      await prisma.session.create({ data: { userId: pessoa.id, tokenHash: sessoes[quem], expiresAt: new Date(Date.now() + 3_600_000), absoluteExpiresAt: new Date(Date.now() + 7_200_000) } });
      pessoas[quem] = pessoa.id;
    }
    ids.f1 = (await prisma.fornecedor.create({ data: { nome: `${marca} Fornecedor Alfa Ação`, categoria: "servico" } })).id;
    ids.c1 = (await prisma.client.create({ data: { name: `${marca} Cliente Um` } })).id;
    ids.c2 = (await prisma.client.create({ data: { name: `${marca} Cliente Dois` } })).id;
    ids.contaP = (await prisma.contaCorrente.create({ data: { companyId: "plugga", nome: `${marca} conta P` } })).id;
    ids.contaW = (await prisma.contaCorrente.create({ data: { companyId: "waze", nome: `${marca} conta W` } })).id;
    ids.obraP = (await prisma.obra.create({ data: { companyId: "plugga", nome: `${marca} Projeto P` } })).id;
    const nivel = String(55 + (parseInt(marca.slice(3), 16) % 45));
    const categoria = (companyId: CompanyKey, codigo: string, nome: string, tipo: "receita" | "despesa", natureza: "receita" | "servico" | "outros", grupoNome: string) =>
      prisma.categoriaFinanceira.create({ data: { companyId, codigo, nome: `${marca} ${nome}`, tipo, natureza, grupoNome: `${marca} ${grupoNome}` }, select: { id: true } }).then((c) => c.id);
    ids.servP = await categoria("plugga", `9.${nivel}.01`, "Serviços", "despesa", "servico", "Custos");
    ids.servW = await categoria("waze", `9.${nivel}.01`, "Serviços", "despesa", "servico", "Custos");
    ids.recP = await categoria("plugga", `3.${nivel}.01`, "Gestão de energia", "receita", "receita", "Receitas");

    // Março de 2034 (hoje = 25/03).
    await saida({ categoria: ids.servP, conta: ids.contaP, venc: "2034-03-10", pago: "2034-03-12", valor: "100.00", obra: ids.obraP, nome: "serviço pago", extra: { descricao: `=cmd() ${marca} serviço pago` } });
    await saida({ categoria: null, conta: ids.contaP, venc: "2034-03-15", pago: "2034-03-15", valor: "7.30", nome: "sem categoria" });
    await saida({ empresa: "waze", categoria: ids.servW, conta: ids.contaW, venc: "2034-03-20", valor: "300.00", nome: "waze vencida" });
    await saida({ categoria: ids.servP, conta: ids.contaP, venc: "2034-03-27", valor: "55.55", nome: "aberta" });
    await saida({ categoria: ids.servP, conta: ids.contaP, venc: "2034-03-20", pago: "2034-03-20", valor: "777.00", nome: "cancelada", extra: { etapa: "aprovada", canceladoEm: AGORA, cancelamentoMotivo: "teste" } });
    await entrada({ categoria: ids.recP, conta: ids.contaP, venc: "2034-03-10", recebido: { dia: "2034-03-12", valor: "320.50" }, valor: "500.00", competencia: "2034-03", nome: "recebida em parte" });
    await entrada({ cliente: ids.c2, categoria: ids.recP, conta: ids.contaP, venc: "2034-03-30", valor: "250.00", competencia: "2034-03", nome: "entrada aberta" });

    const repositorio = new PrismaRelatoriosRepository(prisma);
    motor = new RelatoriosService(repositorio, () => AGORA);
    const salvos = new RelatoriosSalvosService(new PrismaRelatoriosSalvosRepository(prisma, new AuditAppender()), motor, () => AGORA);
    const lancamentosDaExportacao = new PrismaRelatoriosExportacaoRepository(prisma);
    completoService = new RelatoriosCompletoService(motor, salvos, repositorio, lancamentosDaExportacao, () => AGORA);
    servico = new RelatoriosExportacaoService(motor, salvos, lancamentosDaExportacao, new RelatorioPdf(), completoService, () => AGORA);
    app = await subir(servico, completoService);
    // O mesmo serviço com o teto em 5 lançamentos: o 422 sem gravar 20.001 linhas no banco compartilhado.
    const completoPequeno = new RelatoriosCompletoService(motor, salvos, repositorio, lancamentosDaExportacao, () => AGORA, 5);
    servicoPequeno = new RelatoriosExportacaoService(motor, salvos, lancamentosDaExportacao, new RelatorioPdf(), completoPequeno, () => AGORA, 5);
    appPequeno = await subir(servicoPequeno, completoPequeno);

    salvoId = (await prisma.relatorioDoFinanceiro.create({
      data: { criadoPorId: pessoas.admin, especie: "relatorio", nome: `${marca} Saídas de março — ação`, modelo: "categorias", filtros: { conta: [ids.contaP, ids.contaW] }, de: new Date("2034-03-01T00:00:00Z"), ate: new Date("2034-03-31T00:00:00Z"),
        // Antiga de propósito: o relatório de teste não vai para o topo da lista das outras suítes, que rodam em paralelo.
        createdAt: new Date("2001-01-01T00:00:00Z"), updatedAt: new Date("2001-01-01T00:00:00Z") },
      select: { id: true },
    })).id;
  }, PRAZO_MS);

  afterAll(async () => {
    await app?.close();
    await appPequeno?.close();
    await prisma.$transaction(async (tx) => {
      await tx.$executeRawUnsafe("SET LOCAL session_replication_role = replica");
      const contas = [ids.contaP, ids.contaW];
      const lancamentos = { OR: [{ descricao: { startsWith: marca } }, { contaCorrenteId: { in: contas } }] };
      await tx.historicoDeLancamento.deleteMany({ where: { lancamento: lancamentos } });
      await tx.baixaDoLancamento.deleteMany({ where: { lancamento: lancamentos } });
      await tx.lancamento.deleteMany({ where: lancamentos });
      await tx.relatorioDoFinanceiro.deleteMany({ where: { nome: { startsWith: marca } } });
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

  it("o CSV tem todos os lançamentos do relatório, e a soma de cada lado bate com o resultado do motor, em cada base e situação", async () => {
    const casos: [string, Record<string, unknown>][] = [
      ["realizado", {}],
      ["vencimento", { base: "vencimento" }],
      ["competencia", { base: "competencia" }],
      ["vencimento vencida", { base: "vencimento", situacao: "vencida" }],
      ["vencimento aberta", { base: "vencimento", situacao: "aberta" }],
    ];
    const totaisVistos: string[] = [];
    for (const [rotulo, filtros] of casos) {
      const def = definicao("categorias", filtros);
      const resultado = await como("relatorios", () => motor.resultado(def));
      const arquivo = await como("relatorios", () => servico.exportar(def, "csv"));
      const linhas = linhasDoCsv(arquivo.conteudo);
      expect(somaPorTipo(linhas, "Entrada").toFixed(2), `${rotulo} entradas`).toBe(resultado.entradas?.total);
      expect(somaPorTipo(linhas, "Saída").toFixed(2), `${rotulo} saídas`).toBe(resultado.saidas?.total);
      expect(linhas.filter((c) => c[1] === "Entrada"), `${rotulo} n entradas`).toHaveLength(resultado.entradas?.quantidade ?? -1);
      expect(linhas.filter((c) => c[1] === "Saída"), `${rotulo} n saídas`).toHaveLength(resultado.saidas?.quantidade ?? -1);
      totaisVistos.push(`${rotulo}: ${resultado.entradas?.total}/${resultado.saidas?.total}`);
    }
    // O realizado: a saída paga (100,00 e 7,30) e a recebida em parte pelo que entrou no caixa (320,50).
    expect(totaisVistos[0]).toBe("realizado: 320.50/107.30");
    expect(totaisVistos[1]).toBe("vencimento: 570.50/462.85");
  }, PRAZO_MS);

  it("as colunas, o código, os nomes do plano, o favorecido, o projeto, a conta e as datas; texto que seria fórmula sai neutralizado; cancelada não aparece", async () => {
    const arquivo = await como("relatorios", () => servico.exportar(definicao("categorias", { base: "vencimento" }), "csv"));
    const texto = arquivo.conteudo.toString("utf8");
    expect(texto.startsWith(String.fromCharCode(0xfeff))).toBe(true);
    expect(texto.split("\r\n")[0]).toBe("﻿Código;Tipo;Data na base;Descrição;Empresa;Grupo;Categoria;Favorecido;Projeto;Conta;Situação;Valor (R$)");
    const linhas = linhasDoCsv(arquivo.conteudo);
    const paga = linhas.find((c) => c[3]!.includes("serviço pago"));
    expect(paga).toBeDefined();
    expect(paga![3]).toBe(`'=cmd() ${marca} serviço pago`);
    expect(paga!.slice(1, 3)).toEqual(["Saída", "10/03/2034"]);
    expect(paga!.slice(4, 5)).toEqual(["Plugga"]);
    expect(paga![5]).toContain(`${marca} Custos`);
    expect(paga![6]).toContain(`${marca} Serviços`);
    expect(paga!.slice(7)).toEqual([`${marca} Fornecedor Alfa Ação`, `${marca} Projeto P`, `${marca} conta P`, "Pago ou recebido", "100,00"]);
    const semCategoria = linhas.find((c) => c[3]!.includes("sem categoria"));
    expect(semCategoria!.slice(5, 11)).toEqual(["Sem categoria", "Sem categoria", `${marca} Fornecedor Alfa Ação`, "", `${marca} conta P`, "Pago ou recebido"]);
    expect(linhas.find((c) => c[3]!.includes("waze vencida"))!.slice(4, 5)).toEqual(["Waze Energia"]);
    expect(linhas.find((c) => c[3]!.includes("waze vencida"))![10]).toBe("Vencida");
    expect(linhas.find((c) => c[3]!.includes("cancelada"))).toBeUndefined();
    // A descrição que seria fórmula vai entre aspas, com apóstrofo; nenhuma célula de texto começa crua por prefixo de fórmula.
    expect(texto).toContain(`"'=cmd() ${marca} serviço pago"`);
    for (const c of linhas) for (const celula of c) expect(celula, celula).not.toMatch(/^[=+\-@\t\r]/);
    // Na Competência a data é o mês.
    const comp = linhasDoCsv((await como("relatorios", () => servico.exportar(definicao("categorias", { base: "competencia" }), "csv"))).conteudo);
    expect(comp.find((c) => c[3]!.includes("recebida em parte"))![2]).toBe("03/2034");
  }, PRAZO_MS);

  it("os modelos de tempo e situação: fluxo e comparativo exportam o que o resultado soma; Contas em aberto exporta só o que não foi liquidado", async () => {
    const dados = (modelo: DefinicaoDoRelatorio["modelo"], filtros: Record<string, unknown>) => definicaoDoRelatorioSchema.parse({ modelo, filtros, periodo: MARCO });
    const confere = async (def: DefinicaoDoRelatorio) => {
      const resultado = await como("relatorios", () => motor.resultado(def));
      const linhas = linhasDoCsv((await como("relatorios", () => servico.exportar(def, "csv"))).conteudo);
      expect(somaPorTipo(linhas, "Entrada").toFixed(2), def.modelo).toBe(resultado.entradas?.total ?? "0.00");
      expect(somaPorTipo(linhas, "Saída").toFixed(2), def.modelo).toBe(resultado.saidas?.total ?? "0.00");
      return { resultado, linhas };
    };
    await confere(dados("fluxo", { conta: [ids.contaP, ids.contaW] }));
    await confere(dados("comparativo", { conta: [ids.contaP, ids.contaW], base: "vencimento" }));
    const abertas = await confere(dados("abertas", {}));
    expect([abertas.resultado.entradas?.total, abertas.resultado.saidas?.total]).toEqual(["250.00", "355.55"]);
    expect(new Set(abertas.linhas.map((c) => c[10]))).toEqual(new Set(["Em aberto", "Vencida"]));
    const pdf = await como("relatorios", () => servico.exportar(dados("abertas", {}), "pdf"));
    expect((await paginasDoPdf(pdf.conteudo)).join(" ")).toContain(reais("355.55"));
  }, PRAZO_MS);

  it("o PDF (Apresentação por padrão) traz a capa, os totais, os grupos de cada lado, as categorias dos lançamentos e o nome do arquivo", async () => {
    const def = definicao("categorias", { base: "vencimento" });
    const resultado = await como("relatorios", () => motor.resultado(def));
    const arquivo = await como("relatorios", () => servico.exportar(def, "pdf", "Resumo de março"));
    expect(arquivo.nome).toBe("relatorio_resumo-de-marco_2034-03-01_a_2034-03-31.pdf");
    const paginas = await paginasDoPdf(arquivo.conteudo);
    const texto = paginas.join(" ");
    expect(paginas[0]).toContain("Resumo de março");
    expect(paginas[0]).toContain("1 a 31 mar 2034");
    expect(texto).toContain(reais(resultado.entradas!.total));
    expect(texto).toContain(reais(resultado.saidas!.total));
    expect(texto).toContain(reais(resultado.saldo!));
    expect(texto).toContain(`${marca} Custos`);
    expect(texto).toContain(`${marca} Serviços`);
    expect(texto).toContain("Sem categoria");
    expect(texto).toContain("De onde veio");
    expect(texto).toContain("Plugga e Waze");
  }, PRAZO_MS);

  it("o relatório completo bate com o resultado e com o CSV: totais, o que está vencido e a vencer, os maiores e a lista de lançamentos", async () => {
    const def = definicao("categorias", { base: "vencimento" });
    const resultado = await como("relatorios", () => motor.resultado(def));
    const completo = await como("relatorios", () => completoService.completo(def, { nome: "Conferência", autor: "Quem criou" }));
    const csv = linhasDoCsv((await como("relatorios", () => servico.exportar(def, "csv"))).conteudo);
    expect(completo.paginas.map((p) => p.tipo)).toEqual(["capa", "resumo", "entradas", "saidas", "pendencias", "lancamentos"]);
    const pagina = <T extends string>(tipo: T) => completo.paginas.find((p) => p.tipo === tipo) as Extract<(typeof completo.paginas)[number], { tipo: T }>;
    // Entradas: 570,50 (320,50 recebido + 250,00 a vencer, nada vencido). Saídas: 462,85 (107,30 pagas, 55,55 a vencer, 300,00 vencidos).
    expect(pagina("entradas")).toMatchObject({ total: "570.50", realizado: "320.50", aVencer: "250.00", vencido: "0.00", quantidade: 2 });
    expect(pagina("saidas")).toMatchObject({ total: "462.85", realizado: "107.30", aVencer: "55.55", vencido: "300.00", quantidade: 4 });
    expect(pagina("entradas").total).toBe(resultado.entradas?.total);
    expect(pagina("saidas").total).toBe(resultado.saidas?.total);
    // A lista é a do CSV: a mesma quantidade, e a soma de cada lado.
    const lancamentos = pagina("lancamentos");
    expect(lancamentos.total).toBe(csv.length);
    expect(lancamentos.linhas).toHaveLength(csv.length);
    const soma = (tipo: "entrada" | "saida") => lancamentos.linhas.filter((l) => l.tipo === tipo).reduce((t, l) => t.add(decimal(l.valor)), new Prisma.Decimal(0)).toFixed(2);
    expect(soma("entrada")).toBe(somaPorTipo(csv, "Entrada").toFixed(2));
    expect(soma("saida")).toBe(somaPorTipo(csv, "Saída").toFixed(2));
    const dias = lancamentos.linhas.map((l) => l.dia);
    expect(dias).toEqual([...dias].sort().reverse());
    expect(lancamentos.linhas.every((l) => l.vencimento === l.dia)).toBe(true);
    // Os maiores e o que falta: do maior para o menor, só o que não foi liquidado, com o vencimento (a base é o Vencimento).
    expect(pagina("saidas").maiores.map((l) => l.valor)).toEqual(["300.00", "100.00", "55.55", "7.30"]);
    const pendencias = pagina("pendencias");
    expect(pendencias.aPagar?.itens.map((i) => [i.valor, i.situacao, i.vencimento])).toEqual([["300.00", "vencida", "2034-03-20"], ["55.55", "aberta", "2034-03-27"]]);
    expect(pendencias.aReceber).toMatchObject({ total: "250.00", aVencer: "250.00", vencido: "0.00" });
    expect(pendencias.fechamento).toEqual({ jaRealizado: "213.20", aReceber: "250.00", aPagar: "355.55", previsto: resultado.saldo });
    expect(pagina("capa")).toMatchObject({ titulo: "Conferência", autor: "Quem criou", empresas: "Plugga e Waze", entradas: "570.50", saidas: "462.85", resultado: resultado.saldo });
    // A série por semana da aba Entradas: os dois lados de cada semana de março somam o total do relatório.
    const serie = await como("relatorios", () => motor.serie(def));
    expect(serie.janela).toBe("semana");
    expect(serie.pontos.map((p) => p.rotulo)).toEqual(["1 a 5", "6 a 12", "13 a 19", "20 a 26", "27 a 31"]);
    expect(serie.pontos.reduce((t, p) => t.add(decimal(p.entradas ?? "0")), new Prisma.Decimal(0)).toFixed(2)).toBe("570.50");
    expect(serie.pontos.reduce((t, p) => t.add(decimal(p.saidas ?? "0")), new Prisma.Decimal(0)).toFixed(2)).toBe("462.85");
    expect(serie.pontos.map((p) => p.saidas)).toEqual(["0.00", "100.00", "7.30", "300.00", "55.55"]);
  }, PRAZO_MS);

  it("pela rota: o completo do relatório salvo e o avulso, em JSON, nos dois formatos de página; sem a tela, 403", async () => {
    const salvo = await request(app.getHttpServer()).get(`/financeiro/relatorios/salvos/${salvoId}/completo?pagina=a4`).set("x-quem", "relatorios").expect(200);
    const lido = relatorioCompletoSchema.parse(salvo.body);
    expect(lido.pagina).toBe("a4");
    expect(lido.nome).toBe(`${marca} Saídas de março — ação`);
    expect(lido.paginas[0]).toMatchObject({ tipo: "capa", autor: `${marca} admin`, periodo: MARCO });
    expect(lido.paginas.map((p) => p.tipo)).toContain("lancamentos");
    const padrao = await request(app.getHttpServer()).get(`/financeiro/relatorios/salvos/${salvoId}/completo`).set("x-quem", "admin").expect(200);
    expect(relatorioCompletoSchema.parse(padrao.body).pagina).toBe("apresentacao");
    const avulso = await request(app.getHttpServer()).get(`/financeiro/relatorios/completo?${new URLSearchParams({ modelo: "categorias", ...MARCO, base: "vencimento", conta: `${ids.contaP},${ids.contaW}`, nome: "Avulso", pagina: "apresentacao" })}`).set("x-quem", "relatorios").expect(200);
    expect(relatorioCompletoSchema.parse(avulso.body)).toMatchObject({ nome: "Avulso", pagina: "apresentacao" });
    expect(relatorioCompletoSchema.parse(avulso.body).paginas[0]).toMatchObject({ tipo: "capa", autor: null });
    for (const quem of ["pagar", "semFinanceiro"] as const) {
      await request(app.getHttpServer()).get(`/financeiro/relatorios/salvos/${salvoId}/completo`).set("x-quem", quem).expect(403);
      await request(app.getHttpServer()).get("/financeiro/relatorios/completo?modelo=categorias&atalho=mes").set("x-quem", quem).expect(403);
    }
    await request(app.getHttpServer()).get(`/financeiro/relatorios/salvos/${salvoId}/completo?pagina=carta`).set("x-quem", "relatorios").expect(400);
    await request(app.getHttpServer()).get(`/financeiro/relatorios/salvos/${randomUUID()}/completo`).set("x-quem", "relatorios").expect(404);
  }, PRAZO_MS);

  it("pela rota, o PDF sai deitado (Apresentação, o padrão) ou em pé (A4), com as mesmas páginas; formato de página inválido é 400", async () => {
    const orientacao = (pdf: Buffer) => {
      const medidas = /\/MediaBox \[0 0 ([\d.]+) ([\d.]+)\]/.exec(pdf.toString("latin1"));
      return Number(medidas?.[1]) > Number(medidas?.[2]) ? "deitado" : "em pe";
    };
    const padrao = await baixar(`/financeiro/relatorios/salvos/${salvoId}/exportar?formato=pdf`, "relatorios").expect(200);
    const apresentacao = await baixar(`/financeiro/relatorios/salvos/${salvoId}/exportar?formato=pdf&pagina=apresentacao`, "relatorios").expect(200);
    const a4 = await baixar(`/financeiro/relatorios/salvos/${salvoId}/exportar?formato=pdf&pagina=a4`, "relatorios").expect(200);
    expect([orientacao(padrao.body as Buffer), orientacao(apresentacao.body as Buffer), orientacao(a4.body as Buffer)]).toEqual(["deitado", "deitado", "em pe"]);
    const avulso = await baixar(`/financeiro/relatorios/exportar?${consulta("pdf", { pagina: "a4" })}`, "relatorios").expect(200);
    expect(orientacao(avulso.body as Buffer)).toBe("em pe");
    // O mesmo conteúdo nos dois formatos (mudam só as páginas dos lançamentos).
    const textoA4 = (await paginasDoPdf(a4.body as Buffer)).join(" ");
    expect(textoA4).toContain(`${marca} Saídas de março — ação`);
    expect(textoA4).toContain("Resumo do período");
    await baixar(`/financeiro/relatorios/exportar?${consulta("pdf", { pagina: "carta" })}`, "relatorios").expect(400);
    // O formato da página não muda o CSV.
    const csvA4 = await baixar(`/financeiro/relatorios/exportar?${consulta("csv", { pagina: "a4" })}`, "relatorios").expect(200);
    const csv = await baixar(`/financeiro/relatorios/exportar?${consulta("csv")}`, "relatorios").expect(200);
    expect(Buffer.compare(csvA4.body as Buffer, csv.body as Buffer)).toBe(0);
  }, PRAZO_MS);

  it("modelo de dimensão (saídas por fornecedor): só o lado das saídas, com o favorecido em cada linha", async () => {
    const arquivo = await como("relatorios", () => servico.exportar(definicao("fornecedor", { base: "vencimento" }), "csv"));
    const linhas = linhasDoCsv(arquivo.conteudo);
    expect(linhas.length).toBeGreaterThan(0);
    expect(new Set(linhas.map((c) => c[1]))).toEqual(new Set(["Saída"]));
  }, PRAZO_MS);

  it("pela rota: relatório salvo e definição na query; anexo com o nome do arquivo, tipo, sem cache; o conteúdo é o do serviço", async () => {
    const csv = await baixar(`/financeiro/relatorios/exportar?${consulta("csv")}`, "relatorios").expect(200);
    expect(csv.headers["content-type"]).toContain("text/csv");
    expect(csv.headers["content-disposition"]).toBe("attachment; filename=\"relatorio_entradas-e-saidas-por-categoria_2034-03-01_a_2034-03-31.csv\"; filename*=UTF-8''relatorio_entradas-e-saidas-por-categoria_2034-03-01_a_2034-03-31.csv");
    expect(csv.headers["cache-control"]).toBe("no-store");
    expect(csv.headers["x-content-type-options"]).toBe("nosniff");
    const esperado = await como("relatorios", () => servico.exportar(definicao("categorias"), "csv"));
    expect(Buffer.compare(csv.body as Buffer, esperado.conteudo)).toBe(0);

    const salvo = await baixar(`/financeiro/relatorios/salvos/${salvoId}/exportar?formato=pdf`, "relatorios").expect(200);
    expect(salvo.headers["content-type"]).toBe("application/pdf");
    expect(salvo.headers["content-disposition"]).toContain("filename=\"relatorio_" + `${marca}-saidas-de-marco-acao`.toLowerCase() + "_2034-03-01_a_2034-03-31.pdf\"");
    expect((salvo.body as Buffer).subarray(0, 5).toString()).toBe("%PDF-");
    const texto = (await paginasDoPdf(salvo.body as Buffer)).join(" ");
    expect(texto).toContain("Saídas de março — ação");
    // O admin (plataforma) também exporta.
    await baixar(`/financeiro/relatorios/salvos/${salvoId}/exportar?formato=csv`, "admin").expect(200);
  }, PRAZO_MS);

  it("sem a tela Relatórios: 403 na rota (Contas a pagar não basta) e arquivo sem linha nenhuma pelas funções de leitura", async () => {
    for (const quem of ["pagar", "semFinanceiro"] as const) {
      await baixar(`/financeiro/relatorios/exportar?${consulta("csv")}`, quem).expect(403);
      await baixar(`/financeiro/relatorios/salvos/${salvoId}/exportar?formato=pdf`, quem).expect(403);
    }
    await request(app.getHttpServer()).get(`/financeiro/relatorios/exportar?${consulta("csv")}`).expect(401);
    // Mesmo se a rota deixasse passar, o banco não devolve nada: a função confere a tela dentro dela.
    const vazio = await como("pagar", () => servico.exportar(definicao("categorias", { base: "vencimento" }), "csv"));
    expect(linhasDoCsv(vazio.conteudo)).toEqual([]);
    const semPdf = await como("pagar", () => servico.exportar(definicao("categorias", { base: "vencimento" }), "pdf"));
    expect((await paginasDoPdf(semPdf.conteudo)).join(" ")).toContain(reais("0.00"));
  }, PRAZO_MS);

  it("pedidos inválidos: formato fora da lista e filtro fora do modelo são 400; relatório que não existe é 404; o Excel ainda recusa com 422", async () => {
    await baixar(`/financeiro/relatorios/exportar?${consulta("docx")}`, "relatorios").expect(400);
    await baixar(`/financeiro/relatorios/exportar?${consulta("csv", { inexistente: "x" })}`, "relatorios").expect(400);
    await baixar(`/financeiro/relatorios/salvos/${randomUUID()}/exportar?formato=csv`, "relatorios").expect(404);
    await baixar(`/financeiro/relatorios/salvos/não-é-uuid/exportar?formato=csv`, "relatorios").expect(400);
    const excel = await baixar(`/financeiro/relatorios/exportar?${consulta("xlsx")}`, "relatorios").expect(200);
    expect(excel.headers["content-type"]).toContain("spreadsheetml.sheet");
    expect((excel.body as Buffer).subarray(0, 2).toString()).toBe("PK");
  }, PRAZO_MS);

  it("o teto (aqui em 5): com 5 lançamentos exporta, com 6, 422 legível pedindo para reduzir o período; o PDF segue, sem as listas, e avisa", async () => {
    // Por vencimento, as contas da marca têm 6 lançamentos em março (4 saídas e 2 entradas); em 5, o relatório todo passa do teto.
    const cheio = `/financeiro/relatorios/exportar?${consulta("csv", { base: "vencimento" })}`;
    await baixar(cheio, "relatorios").expect(200);
    const acima = await request(appPequeno.getHttpServer()).get(cheio).set("x-quem", "relatorios").expect(422);
    expect(JSON.stringify(acima.body)).toMatch(/mais de 5 lançamentos. Reduza o período/);
    // Reduzindo o período (ou filtrando), cabe: só as entradas são 2.
    const so = await baixar(`/financeiro/relatorios/exportar?${consulta("csv", { base: "vencimento", modelo: "cliente" })}`, "relatorios").expect(200);
    expect(linhasDoCsv(so.body as Buffer)).toHaveLength(2);
    const pdfSemListas = await request(appPequeno.getHttpServer()).get(`/financeiro/relatorios/exportar?${consulta("pdf", { base: "vencimento" })}`).set("x-quem", "relatorios").buffer(true).parse((res, fim) => {
      const partes: Buffer[] = [];
      res.on("data", (parte: Buffer) => partes.push(parte));
      res.on("end", () => fim(null, Buffer.concat(partes)));
    }).expect(200);
    expect((await paginasDoPdf(pdfSemListas.body as Buffer)).join(" ")).toContain("O relatório tem mais de 5 lançamentos");
  }, PRAZO_MS);
});
