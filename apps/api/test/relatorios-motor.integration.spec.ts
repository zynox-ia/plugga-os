import { randomBytes, randomUUID } from "node:crypto";

import { Prisma } from "@prisma/client";
import {
  definicaoDoRelatorioSchema,
  lancamentosDaLinhaSchema,
  opcoesDosRelatoriosSchema,
  resultadoDoRelatorioSchema,
  type CompanyKey,
  type DefinicaoDoRelatorio,
  type LadoDoResultado,
  type ResultadoDoRelatorio,
  type ResumoDoRelatorio,
  type TipoDeLancamento,
} from "@plugga/shared";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { AuditAppender } from "../src/audit/audit-appender.js";
import type { AuthPrincipal } from "../src/core/auth/auth.types.js";
import { PrismaConciliacaoRepository } from "../src/financeiro/prisma-conciliacao.repository.js";
import { cadastroDoPlano, lancamentosDoMotor, opcoesDaLista, PrismaRelatoriosRepository, somasDoMotor } from "../src/financeiro/prisma-relatorios.repository.js";
import { parametrosDoRelatorio, resumoDoResultado } from "../src/financeiro/relatorios.rules.js";
import { RelatoriosService } from "../src/financeiro/relatorios.service.js";
import { contextoBanco } from "../src/prisma/contexto-banco.js";
import { PrismaService } from "../src/prisma/prisma.service.js";
import { assertSafeTestDatabaseUrl } from "./safe-test-environment";

/**
 * O motor dos Relatórios (PLU-360, R3a) contra o Postgres: o total de cada lado bate com uma soma independente do
 * banco, em cada modelo e em cada base; cada filtro (listas somam entre si, filtros se combinam); cancelado e
 * transferência ficam fora; o recebimento parcial entra pelo valor recebido; o limite do dia é o de Manaus; e a tela
 * `financeiro.relatorios` vê os dois lados enquanto as funções de leitura não devolvem nada sem ela.
 *
 * Os dados são de março de 2033 (e maio, para o teto da lista), longe das outras suítes, que rodam em paralelo no
 * mesmo banco; a conferência total é feita contra o banco inteiro, e as demais, no recorte das contas da marca.
 *
 *     pnpm --filter @plugga/api test:financeiro
 */
const HABILITADO = process.env.RUN_FINANCEIRO_INTEGRATION_TESTS === "true";
const PRAZO_MS = 90_000;
/** O dia de hoje do relatório: 25/03/2033 em Manaus. */
const AGORA = new Date("2033-03-25T15:00:00Z");
const MARCO = { de: "2033-03-01", ate: "2033-03-31" };
const ANO = { de: "2033-01-01", ate: "2033-12-31" };
/** O início de um dia de Manaus (UTC-4), como a aplicação grava vencimento, pago_em e recebido_em. */
const diaDeManaus = (dia: string) => new Date(`${dia}T04:00:00Z`);
/** O dia de Manaus de um instante, sem passar pelo código de produção. */
const diaEmManaus = (instante: Date) => new Date(instante.getTime() - 4 * 3_600_000).toISOString().slice(0, 10);
const reais = (valor: Prisma.Decimal) => valor.toFixed(2);

describe.skipIf(!HABILITADO)("motor dos relatórios no Postgres", () => {
  const prisma = new PrismaService();
  const servico = new RelatoriosService(new PrismaRelatoriosRepository(prisma), () => AGORA);
  const conciliacao = new PrismaConciliacaoRepository(prisma, new AuditAppender());
  const marca = `rm-${randomUUID().slice(0, 8)}`;
  const quemSao = ["admin", "relatorios", "pagar", "pagarERelatorios", "semFinanceiro"] as const;
  const sessoes = Object.fromEntries(quemSao.map((quem) => [quem, randomBytes(32).toString("hex")])) as Record<(typeof quemSao)[number], string>;
  let admin: AuthPrincipal;
  const ids = {
    f1: "", f2: "", f3: "", c1: "", c2: "", c3: "", contaP: "", contaP2: "", contaW: "", contaSem: "", obraP: "", obraW: "", obraSem: "",
    issP: "", issW: "", inssP: "", servP: "", zeradaP: "", inativaP: "", inativaSemMovimentoP: "", recP: "", recW: "", limP: "",
  };
  const codigos = { iss: "", inss: "", serv: "", zerada: "", inativa: "", inativaSemMovimento: "", rec: "", lim: "", grupoImpostos: "", grupoCustos: "", grupoReceitas: "", grupoLimite: "" };
  const como = <T>(quem: (typeof quemSao)[number], fazer: () => Promise<T>) => contextoBanco.run({ sessionHash: sessoes[quem], agentHash: undefined }, fazer);
  const comoAdmin = <T>(fazer: () => Promise<T>) => como("admin", fazer);
  /** Como o login da aplicação (sem BYPASSRLS), na sessão de quem pede; sem `quem`, sem sessão nenhuma. */
  const comoRuntime = <T>(quem: (typeof quemSao)[number] | null, fazer: (tx: Prisma.TransactionClient) => Promise<T>) => prisma.$transaction(async (tx) => {
    await tx.$executeRawUnsafe("SET LOCAL ROLE plugga_runtime");
    if (quem) await tx.$executeRaw`SELECT set_config('plugga.session_hash', ${sessoes[quem]}, true)`;
    return fazer(tx);
  });

  const definicao = (modelo: DefinicaoDoRelatorio["modelo"], filtros: Record<string, unknown> = {}, periodo: Record<string, unknown> = MARCO): DefinicaoDoRelatorio =>
    definicaoDoRelatorioSchema.parse({ modelo, filtros, periodo });
  const resultado = (def: DefinicaoDoRelatorio, quem: (typeof quemSao)[number] = "admin") => como(quem, () => servico.resultado(def));
  const daMarca = () => ({ conta: [ids.contaP, ids.contaP2, ids.contaW] });
  const lado = (r: ResultadoDoRelatorio, qual: "entradas" | "saidas"): LadoDoResultado => r[qual] ?? (() => { throw new Error(`o lado ${qual} veio nulo`); })();
  const totais = (l: LadoDoResultado | null) => (l ? [l.total, l.quantidade] : null);
  const grupoDe = (l: LadoDoResultado, nome: string) => l.grupos.find((g) => g.nome === nome);
  const linhasDe = (l: LadoDoResultado, nomeDoGrupo: string) => (grupoDe(l, nomeDoGrupo)?.linhas ?? []).map((linha) => [linha.nome, linha.total, linha.quantidade]);

  type Saida = {
    empresa?: CompanyKey; fornecedor?: string; categoria: string | null; conta: string; venc: string; pago?: string; valor: string; obra?: string;
    extra?: Partial<Prisma.LancamentoUncheckedCreateInput>; nome?: string;
  };
  const saida = (d: Saida) => prisma.lancamento.create({
    data: {
      tipo: "saida", companyId: d.empresa ?? "plugga", fornecedorId: d.fornecedor ?? ids.f1, categoriaId: d.categoria, contaCorrenteId: d.conta, obraId: d.obra ?? null,
      descricao: `${marca} ${d.nome ?? "saída"} ${d.venc}`, valor: new Prisma.Decimal(d.valor), vencimento: diaDeManaus(d.venc), origem: "avulsa", aprovadoEm: AGORA,
      ...(d.pago ? { etapa: "paga" as const, forma: "pix" as const, pagoEm: diaDeManaus(d.pago), pagamentoRegistradoEm: AGORA } : { etapa: "aprovada" as const }),
      ...d.extra,
    },
    select: { id: true },
  });
  type Entrada = { empresa?: CompanyKey; cliente: string; categoria: string; conta: string; venc: string; recebido?: { dia: string; valor: string }; valor: string; competencia: string; obra?: string };
  const entrada = (d: Entrada) => prisma.lancamento.create({
    data: {
      tipo: "entrada", companyId: d.empresa ?? "plugga", clientId: d.cliente, categoriaId: d.categoria, contaCorrenteId: d.conta, obraId: d.obra ?? null,
      descricao: `${marca} entrada ${d.competencia} ${d.cliente.slice(0, 4)}`, valor: new Prisma.Decimal(d.valor), vencimento: diaDeManaus(d.venc), competencia: d.competencia, origem: "cobranca_manual",
      ...(d.recebido
        ? { etapa: "recebida" as const, recebidoEm: diaDeManaus(d.recebido.dia), recebimentoRegistradoEm: AGORA, valorRecebido: new Prisma.Decimal(d.recebido.valor), recebidoAMenorLegado: Number(d.recebido.valor) < Number(d.valor) }
        : { etapa: "gerada" as const }),
    },
    select: { id: true },
  });

  /**
   * A conferência independente: soma, em JS, cada lançamento do banco inteiro que cai no período pela base, com o
   * valor baixado (na entrada, o recebido). Competência: a entrada pelo mês da cobrança, a saída pelo mês do vencimento.
   */
  const somaDoBanco = async (modelo: "categorias" | "impostos" | "fornecedor" | "cliente" | "projeto", base: "realizado" | "vencimento" | "competencia", tipo: TipoDeLancamento, periodo = MARCO) => {
    const linhas = await prisma.lancamento.findMany({
      where: { tipo, canceladoEm: null, origem: { not: "transferencia" } },
      select: { valor: true, valorRecebido: true, vencimento: true, competencia: true, liquidadoEm: true, obraId: true, categoria: { select: { natureza: true } } },
    });
    const noPeriodo = (dia: string) => dia >= periodo.de && dia <= periodo.ate;
    const dentro = linhas.filter((l) => {
      if (modelo === "impostos" && l.categoria?.natureza !== "imposto") return false;
      if (modelo === "projeto" && !l.obraId) return false;
      if (base === "realizado") return l.liquidadoEm !== null && noPeriodo(diaEmManaus(l.liquidadoEm));
      if (base === "vencimento") return noPeriodo(diaEmManaus(l.vencimento));
      const mes = tipo === "entrada" ? l.competencia! : diaEmManaus(l.vencimento).slice(0, 7);
      return noPeriodo(`${mes}-01`);
    });
    const valor = (l: (typeof dentro)[number]) => (l.liquidadoEm !== null && tipo === "entrada" ? l.valorRecebido ?? l.valor : l.valor);
    return [reais(dentro.reduce((t, l) => t.add(valor(l)), new Prisma.Decimal(0))), dentro.length] as const;
  };

  beforeAll(async () => {
    assertSafeTestDatabaseUrl(process.env.DATABASE_URL!, process.env.CI === "true", process.env.PLUGGA_TEST_DB_PORT);
    await prisma.$connect();
    for (const id of ["plugga", "waze"]) await prisma.company.upsert({ where: { id }, create: { id, name: id }, update: {} });
    const papelAdmin = await prisma.role.upsert({ where: { key: "admin" }, create: { key: "admin", name: "Admin" }, update: {} });
    const acessos: Record<(typeof quemSao)[number], { departamento: string; telas: string[] } | null> = {
      admin: null,
      relatorios: { departamento: "financeiro", telas: ["financeiro.relatorios"] },
      pagar: { departamento: "financeiro", telas: ["financeiro.pagar"] },
      pagarERelatorios: { departamento: "financeiro", telas: ["financeiro.pagar", "financeiro.relatorios"] },
      semFinanceiro: { departamento: "crm", telas: ["crm.clientes"] },
    };
    for (const quem of quemSao) {
      const acesso = acessos[quem];
      const pessoa = await prisma.user.create({ data: { email: `${marca}-${quem}@teste.local`, name: `${marca} ${quem}`, ...(acesso ? {} : { platformRoles: { create: { roleId: papelAdmin.id } } }) } });
      if (acesso) await prisma.userDepartamento.create({ data: { userId: pessoa.id, departamento: acesso.departamento, nivel: "membro", telas: acesso.telas } });
      await prisma.session.create({ data: { userId: pessoa.id, tokenHash: sessoes[quem], expiresAt: new Date(Date.now() + 3_600_000), absoluteExpiresAt: new Date(Date.now() + 7_200_000) } });
      if (quem === "admin") admin = { id: pessoa.id, kind: "user", acesso: { plataforma: "admin", departamentos: [] } };
    }
    ids.f1 = (await prisma.fornecedor.create({ data: { nome: `${marca} Fornecedor Alfa Ação`, categoria: "servico" } })).id;
    ids.f2 = (await prisma.fornecedor.create({ data: { nome: `${marca} Fornecedor Beta`, categoria: "servico" } })).id;
    ids.f3 = (await prisma.fornecedor.create({ data: { nome: `${marca} Fornecedor Sem Movimento`, categoria: "servico" } })).id;
    ids.c1 = (await prisma.client.create({ data: { name: `${marca} Cliente Um` } })).id;
    ids.c2 = (await prisma.client.create({ data: { name: `${marca} Cliente Dois` } })).id;
    ids.c3 = (await prisma.client.create({ data: { name: `${marca} Cliente Sem Movimento` } })).id;
    ids.contaP = (await prisma.contaCorrente.create({ data: { companyId: "plugga", nome: `${marca} conta P` } })).id;
    ids.contaP2 = (await prisma.contaCorrente.create({ data: { companyId: "plugga", nome: `${marca} conta P2` } })).id;
    ids.contaW = (await prisma.contaCorrente.create({ data: { companyId: "waze", nome: `${marca} conta W` } })).id;
    ids.contaSem = (await prisma.contaCorrente.create({ data: { companyId: "plugga", nome: `${marca} conta sem movimento` } })).id;
    ids.obraP = (await prisma.obra.create({ data: { companyId: "plugga", nome: `${marca} Projeto P` } })).id;
    ids.obraW = (await prisma.obra.create({ data: { companyId: "waze", nome: `${marca} Projeto W` } })).id;
    ids.obraSem = (await prisma.obra.create({ data: { companyId: "plugga", nome: `${marca} Projeto sem movimento` } })).id;

    // Grupos com a marca no segundo nível, para não colidir com o seed nem com as outras suítes: faixa 55–99, disjunta da de
    // financeiro-cadastros (10–54); as duas suítes que usam a faixa (esta e a do relatório v1) divergem pelo primeiro nível.
    const nivel = String(55 + (parseInt(marca.slice(3), 16) % 45));
    codigos.grupoImpostos = `8.${nivel}`;
    codigos.grupoCustos = `5.${nivel}`;
    codigos.grupoReceitas = `7.${nivel}`;
    codigos.grupoLimite = `4.${nivel}`;
    codigos.iss = `8.${nivel}.01`;
    codigos.inss = `8.${nivel}.02`;
    codigos.serv = `5.${nivel}.01`;
    codigos.inativaSemMovimento = `5.${nivel}.07`;
    codigos.zerada = `5.${nivel}.08`;
    codigos.inativa = `5.${nivel}.09`;
    codigos.rec = `7.${nivel}.01`;
    codigos.lim = `4.${nivel}.01`;
    const categoria = (companyId: CompanyKey, codigo: string, nome: string, tipo: "receita" | "despesa", natureza: "receita" | "imposto" | "servico" | "outros", grupoNome: string, ativa = true) =>
      prisma.categoriaFinanceira.create({ data: { companyId, codigo, nome: `${marca} ${nome}`, tipo, natureza, grupoNome: `${marca} ${grupoNome}`, ativa }, select: { id: true } }).then((c) => c.id);
    ids.issP = await categoria("plugga", codigos.iss, "ISS", "despesa", "imposto", "Impostos");
    ids.issW = await categoria("waze", codigos.iss, "ISS", "despesa", "imposto", "Impostos");
    ids.inssP = await categoria("plugga", codigos.inss, "INSS", "despesa", "imposto", "Impostos");
    ids.servP = await categoria("plugga", codigos.serv, "Serviços", "despesa", "servico", "Custos");
    ids.zeradaP = await categoria("plugga", codigos.zerada, "Zerada", "despesa", "outros", "Custos");
    ids.inativaP = await categoria("plugga", codigos.inativa, "Inativa com movimento", "despesa", "outros", "Custos", false);
    ids.inativaSemMovimentoP = await categoria("plugga", codigos.inativaSemMovimento, "Inativa sem movimento", "despesa", "outros", "Custos", false);
    ids.recP = await categoria("plugga", codigos.rec, "Gestão de energia", "receita", "receita", "Receitas");
    ids.recW = await categoria("waze", codigos.rec, "Gestão de energia", "receita", "receita", "Receitas");
    ids.limP = await categoria("plugga", codigos.lim, "Limite", "despesa", "outros", "Limite");

    // Saídas de março de 2033 (venc = vencimento, pago = o dia do pagamento).
    await saida({ categoria: ids.issP, conta: ids.contaP, venc: "2033-02-25", pago: "2033-03-01", valor: "100.00", obra: ids.obraP, nome: "S1" });
    await saida({ categoria: ids.issP, conta: ids.contaP, venc: "2033-03-31", pago: "2033-03-31", valor: "50.25", nome: "S2" });
    await saida({ fornecedor: ids.f2, categoria: ids.inssP, conta: ids.contaP2, venc: "2033-03-10", pago: "2033-03-15", valor: "200.00", nome: "S3" });
    await saida({ fornecedor: ids.f2, categoria: null, conta: ids.contaP2, venc: "2033-03-10", pago: "2033-03-10", valor: "7.30", nome: "S4" });
    await saida({ empresa: "waze", categoria: ids.issW, conta: ids.contaW, venc: "2033-03-05", pago: "2033-03-05", valor: "40.00", obra: ids.obraW, nome: "S5" });
    await saida({ categoria: ids.servP, conta: ids.contaP, venc: "2033-03-20", valor: "300.00", nome: "S6" });
    await saida({ fornecedor: ids.f2, categoria: ids.servP, conta: ids.contaP, venc: "2033-03-28", valor: "400.00", obra: ids.obraP, nome: "S7" });
    // Cancelada com pagamento registrado (estado que o banco aceita): fora.
    await saida({ categoria: ids.issP, conta: ids.contaP, venc: "2033-03-20", pago: "2033-03-20", valor: "777.00", extra: { etapa: "aprovada", canceladoEm: AGORA, cancelamentoMotivo: "teste" }, nome: "S8" });
    // Virada de dia: o dia anterior e o seguinte ao período ficam fora, em todas as bases.
    await saida({ categoria: ids.issP, conta: ids.contaP, venc: "2033-02-28", pago: "2033-02-28", valor: "999.00", nome: "S9a" });
    await saida({ categoria: ids.issP, conta: ids.contaP, venc: "2033-04-01", pago: "2033-04-01", valor: "888.00", nome: "S9b" });
    // Paga no último instante do último dia (23:59:59.9995 em Manaus, com microssegundos): dentro. A do primeiro instante do dia seguinte: fora.
    const noFim = await saida({ categoria: ids.servP, conta: ids.contaP, venc: "2033-03-31", pago: "2033-03-31", valor: "0.75", nome: "S10" });
    await prisma.$executeRaw`UPDATE public.lancamentos SET pago_em = '2033-04-01 03:59:59.9995+00' WHERE id = ${noFim.id}::uuid`;
    await saida({ categoria: ids.servP, conta: ids.contaP, venc: "2033-04-01", pago: "2033-04-01", valor: "0.25", nome: "S10b" });
    await saida({ fornecedor: ids.f2, categoria: ids.inativaP, conta: ids.contaP, venc: "2033-03-12", pago: "2033-03-12", valor: "12.00", nome: "S11" });
    await saida({ categoria: ids.servP, conta: ids.contaP, venc: "2033-03-25", valor: "5.00", nome: "S12" });
    // Entradas: uma recebida cheia, uma recebida em parte, duas em aberto (uma vencida) e uma de abril.
    await entrada({ cliente: ids.c1, categoria: ids.recP, conta: ids.contaP, venc: "2033-03-10", recebido: { dia: "2033-03-12", valor: "1000.00" }, valor: "1000.00", competencia: "2033-02" });
    await entrada({ empresa: "waze", cliente: ids.c2, categoria: ids.recW, conta: ids.contaW, venc: "2033-03-12", recebido: { dia: "2033-03-12", valor: "320.50" }, valor: "500.00", competencia: "2033-03" });
    await entrada({ cliente: ids.c1, categoria: ids.recP, conta: ids.contaP, venc: "2033-03-30", valor: "250.00", competencia: "2033-03", obra: ids.obraP });
    await entrada({ cliente: ids.c2, categoria: ids.recP, conta: ids.contaP, venc: "2033-03-02", valor: "80.00", competencia: "2033-03" });
    await entrada({ cliente: ids.c1, categoria: ids.recP, conta: ids.contaP, venc: "2033-04-05", valor: "60.00", competencia: "2033-04" });
    // Transferência entre as contas da Plugga: as duas pernas liquidadas no período, fora das duas seções (D4).
    await comoAdmin(() => conciliacao.criarTransferencia({ contaOrigemId: ids.contaP, contaDestinoId: ids.contaP2, valor: "5000.00", dia: "2033-03-18", descricao: `${marca} transferência` }, admin, AGORA));
    // Cinco centenas de saídas em maio, para o teto da lista da linha.
    await prisma.lancamento.createMany({
      data: Array.from({ length: 505 }, (_, i) => ({
        tipo: "saida" as const, companyId: "plugga", fornecedorId: ids.f1, categoriaId: ids.limP, contaCorrenteId: ids.contaP, descricao: `${marca} limite ${i}`, valor: new Prisma.Decimal("1.00"),
        vencimento: diaDeManaus("2033-05-10"), origem: "avulsa" as const, aprovadoEm: AGORA, etapa: "aprovada" as const,
      })),
    });
  }, PRAZO_MS);

  afterAll(async () => {
    await prisma.$transaction(async (tx) => {
      await tx.$executeRawUnsafe("SET LOCAL session_replication_role = replica");
      const contas = [ids.contaP, ids.contaP2, ids.contaW, ids.contaSem];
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

  // ------------------------------------------------------------------------------------------ a soma bate com o banco

  it("o total e a quantidade de cada lado batem com a soma independente do banco, em cada modelo, base e período; grupos e linhas fecham", async () => {
    const combinacoes = [
      ["categorias", "realizado"], ["categorias", "vencimento"], ["categorias", "competencia"],
      ["impostos", "realizado"],
      ["fornecedor", "realizado"], ["fornecedor", "vencimento"], ["fornecedor", "competencia"],
      ["cliente", "realizado"], ["cliente", "vencimento"], ["cliente", "competencia"],
      ["projeto", "realizado"], ["projeto", "vencimento"], ["projeto", "competencia"],
    ] as const;
    for (const periodo of [MARCO, ANO]) {
      for (const [modelo, base] of combinacoes) {
        const filtros = modelo === "impostos" ? {} : { base };
        const r = resultadoDoRelatorioSchema.parse(await resultado(definicao(modelo, filtros, periodo)));
        for (const tipo of ["entrada", "saida"] as const) {
          const qual = tipo === "entrada" ? "entradas" : "saidas";
          const usa = r[qual] !== null;
          expect(usa, `${modelo} ${base} ${qual}`).toBe(!(modelo === "impostos" || modelo === "fornecedor" ? tipo === "entrada" : modelo === "cliente" && tipo === "saida"));
          if (!usa) continue;
          const l = lado(r, qual);
          expect([l.total, l.quantidade], `${modelo} ${base} ${periodo.de} ${qual}`).toEqual(await somaDoBanco(modelo, base, tipo, periodo));
          // Os grupos fecham com o lado, e as linhas com o grupo; o realizado + o em aberto = o total.
          expect(l.grupos.reduce((t, g) => t.add(g.total), new Prisma.Decimal(0)).toFixed(2)).toBe(l.total);
          expect(l.grupos.reduce((q, g) => q + g.quantidade, 0)).toBe(l.quantidade);
          for (const g of l.grupos) {
            expect(g.linhas.reduce((t, linha) => t.add(linha.total), new Prisma.Decimal(0)).toFixed(2)).toBe(g.total);
            expect(g.linhas.reduce((q, linha) => q + linha.quantidade, 0)).toBe(g.quantidade);
          }
          expect(new Prisma.Decimal(l.realizado).add(l.emAberto).toFixed(2)).toBe(l.total);
          if (base === "realizado") expect(l.emAberto).toBe("0.00");
          // O plano fecha com o lado, na ordem do cadastro.
          expect(r.plano[qual]!.total).toBe(l.total);
          expect(r.plano[qual]!.quantidade).toBe(l.quantidade);
        }
        if (r.entradas && r.saidas) expect(r.saldo).toBe(new Prisma.Decimal(r.entradas.total).sub(r.saidas.total).toFixed(2));
        else expect(r.saldo).toBeNull();
      }
    }
  }, PRAZO_MS);

  // ------------------------------------------------------------------------------------------ as bases

  it("realizado: pelo dia do pagamento ou do recebimento em Manaus, pelo valor baixado; cancelado, transferência e os dias vizinhos ficam fora", async () => {
    const r = await resultado(definicao("categorias", daMarca()));
    expect(totais(r.saidas)).toEqual(["410.30", 7]);
    // O recebido em parte entra pelo que entrou no caixa (320,50 dos 500,00), e a transferência de 5.000,00 não aparece.
    expect(totais(r.entradas)).toEqual(["1320.50", 2]);
    expect(r.saldo).toBe("910.20");
    expect([r.base, r.tipo, r.agrupamento, r.janela, r.saidasPeloVencimento, r.hoje, r.periodo]).toEqual(["realizado", null, "categorias", null, false, "2033-03-25", MARCO]);
    expect([lado(r, "saidas").realizado, lado(r, "saidas").emAberto]).toEqual(["410.30", "0.00"]);
    // Os limites do dia: 31/03 23:59:59.9995 entra (0,75) e 01/04 00:00 sai (0,25); 28/02 e 01/04 saem.
    expect(linhasDe(lado(r, "saidas"), `${marca} Custos`)).toEqual([[`${marca} Inativa com movimento`, "12.00", 1], [`${marca} Serviços`, "0.75", 1]]);
    const semTransferencia = [...lado(r, "saidas").grupos, ...lado(r, "entradas").grupos].flatMap((g) => g.linhas).filter((l) => l.total === "5000.00");
    expect(semTransferencia).toEqual([]);
  }, PRAZO_MS);

  it("vencimento: pelo dia do vencimento, com o valor da conta (o baixado quando há baixa); em aberto entra, e o total se divide em realizado e em aberto", async () => {
    const r = await resultado(definicao("categorias", { ...daMarca(), base: "vencimento" }));
    expect(totais(r.saidas)).toEqual(["1015.30", 9]);
    expect([lado(r, "saidas").realizado, lado(r, "saidas").emAberto]).toEqual(["310.30", "705.00"]);
    expect(totais(r.entradas)).toEqual(["1650.50", 4]);
    expect([lado(r, "entradas").realizado, lado(r, "entradas").emAberto]).toEqual(["1320.50", "330.00"]);
    expect(r.saldo).toBe("635.20");
    expect(r.base).toBe("vencimento");
  }, PRAZO_MS);

  it("competência: a entrada pelo mês da cobrança, a saída pelo mês do vencimento (com a nota); o período entra pelos meses cujo primeiro dia cai nele", async () => {
    const marco = await resultado(definicao("categorias", { ...daMarca(), base: "competencia" }));
    expect(totais(marco.entradas)).toEqual(["650.50", 3]);
    expect(totais(marco.saidas)).toEqual(["1015.30", 9]);
    expect(marco.saidasPeloVencimento).toBe(true);
    const doisMeses = await resultado(definicao("categorias", { ...daMarca(), base: "competencia" }, { de: "2033-02-01", ate: "2033-03-31" }));
    expect(totais(doisMeses.entradas)).toEqual(["1650.50", 4]);
    expect(totais(doisMeses.saidas)).toEqual(["2114.30", 11]);
    // Um período sem nenhum mês inteiro não tem competência: os dois lados vêm zerados, sem erro.
    const quebrado = await resultado(definicao("categorias", { ...daMarca(), base: "competencia" }, { de: "2033-03-10", ate: "2033-03-31" }));
    expect([totais(quebrado.entradas), totais(quebrado.saidas)]).toEqual([["0.00", 0], ["0.00", 0]]);
    // O modelo de uma ponta só não leva a nota das saídas.
    expect((await resultado(definicao("cliente", { ...daMarca(), base: "competencia" }))).saidasPeloVencimento).toBe(false);
  }, PRAZO_MS);

  it("situação (fora do realizado): vencida é antes de hoje, aberta é de hoje em diante, realizada é a liquidada", async () => {
    const porSituacao = async (situacao: string) => resultado(definicao("categorias", { ...daMarca(), base: "vencimento", situacao }));
    const vencida = await porSituacao("vencida");
    expect([totais(vencida.saidas), totais(vencida.entradas)]).toEqual([["300.00", 1], ["80.00", 1]]);
    // O que vence hoje (25/03, 5,00) é aberta, não vencida.
    const aberta = await porSituacao("aberta");
    expect([totais(aberta.saidas), totais(aberta.entradas)]).toEqual([["405.00", 2], ["250.00", 1]]);
    const realizada = await porSituacao("realizada");
    expect([totais(realizada.saidas), totais(realizada.entradas)]).toEqual([["310.30", 6], ["1320.50", 2]]);
  }, PRAZO_MS);

  // ------------------------------------------------------------------------------------------ filtros

  it("cada filtro recorta o resultado; as opções de uma lista somam entre si (OU) e os filtros se combinam (E)", async () => {
    const c = async (filtros: Record<string, unknown>, periodo = MARCO) => resultado(definicao("categorias", { ...daMarca(), ...filtros }, periodo));
    // Grupo e categoria vão por código, e o mesmo código vale nas duas empresas.
    expect(totais((await c({ grupo: [codigos.grupoImpostos] })).saidas)).toEqual(["390.25", 4]);
    expect(totais((await c({ grupo: [codigos.grupoImpostos] })).entradas)).toEqual(["0.00", 0]);
    expect(totais((await c({ categoria: [codigos.iss] })).saidas)).toEqual(["190.25", 3]);
    expect(totais((await c({ categoria: [codigos.iss, codigos.inss] })).saidas)).toEqual(["390.25", 4]);
    expect(totais((await c({ grupo: [codigos.grupoImpostos], categoria: [codigos.serv] })).saidas)).toEqual(["0.00", 0]);
    // Empresa.
    const waze = await c({ empresa: ["waze"] });
    expect([totais(waze.saidas), totais(waze.entradas)]).toEqual([["40.00", 1], ["320.50", 1]]);
    expect((await c({ empresa: ["plugga", "waze"] })).saldo).toBe("910.20");
    // Fornecedor só tem saídas; cliente só tem entradas; o outro lado não existe.
    const f1 = await c({ fornecedor: [ids.f1] });
    expect([totais(f1.saidas), f1.entradas, f1.saldo, f1.plano.entradas]).toEqual([["191.00", 4], null, null, null]);
    expect(totais((await c({ fornecedor: [ids.f1, ids.f2] })).saidas)).toEqual(["410.30", 7]);
    const c1 = await c({ cliente: [ids.c1] });
    expect([totais(c1.entradas), c1.saidas, c1.saldo]).toEqual([["1000.00", 1], null, null]);
    expect(totais((await c({ cliente: [ids.c1, ids.c2] })).entradas)).toEqual(["1320.50", 2]);
    expect(totais((await c({ cliente: [ids.c2] })).entradas)).toEqual(["320.50", 1]);
    const ambos = await c({ cliente: [ids.c1], fornecedor: [ids.f1] });
    expect([ambos.entradas, ambos.saidas, ambos.saldo]).toEqual([null, null, null]);
    // Projeto, conta e tipo.
    expect(totais((await c({ projeto: [ids.obraP] })).saidas)).toEqual(["100.00", 1]);
    expect(totais((await c({ projeto: [ids.obraP, ids.obraW] })).saidas)).toEqual(["140.00", 2]);
    expect(totais((await c({ projeto: [ids.obraSem] })).saidas)).toEqual(["0.00", 0]);
    const soP2 = await resultado(definicao("categorias", { conta: [ids.contaP2] }));
    expect([totais(soP2.saidas), totais(soP2.entradas)]).toEqual([["207.30", 2], ["0.00", 0]]);
    const soEntradas = await c({ tipo: "entrada" });
    expect([soEntradas.saidas, totais(soEntradas.entradas), soEntradas.tipo]).toEqual([null, ["1320.50", 2], "entrada"]);
    // E entre filtros: o fornecedor 1 E o projeto P (só a S1); as contas da Plugga E a empresa Waze (nada).
    expect(totais((await c({ fornecedor: [ids.f1], projeto: [ids.obraP] })).saidas)).toEqual(["100.00", 1]);
    expect(totais((await c({ conta: [ids.contaP, ids.contaP2], empresa: ["waze"] })).saidas)).toEqual(["0.00", 0]);
    // Filtro com as bases: o projeto P no vencimento tem a S7 (400,00) e a E3 (250,00).
    const projetoNoVencimento = await c({ base: "vencimento", projeto: [ids.obraP] });
    expect([totais(projetoNoVencimento.saidas), totais(projetoNoVencimento.entradas)]).toEqual([["400.00", 1], ["250.00", 1]]);
  }, PRAZO_MS);

  // ------------------------------------------------------------------------------------------ os modelos

  it("impostos: só saída, só natureza imposto, pelo realizado, em grupos do plano", async () => {
    const r = await resultado(definicao("impostos", daMarca()));
    expect([totais(r.saidas), r.entradas, r.tipo, r.base]).toEqual([["390.25", 4], null, "saida", "realizado"]);
    expect(grupoDe(lado(r, "saidas"), `${marca} Impostos`)).toMatchObject({ chave: `${codigos.grupoImpostos}|${marca} Impostos`, codigo: codigos.grupoImpostos, total: "390.25" });
    // A mesma categoria das duas empresas soma numa linha (ISS: 100,00 + 50,25 + 40,00), da maior para a menor.
    expect(linhasDe(lado(r, "saidas"), `${marca} Impostos`)).toEqual([[`${marca} INSS`, "200.00", 1], [`${marca} ISS`, "190.25", 3]]);
    // Os serviços (natureza servico) ficam de fora.
    expect(grupoDe(lado(r, "saidas"), `${marca} Custos`)).toBeUndefined();
  }, PRAZO_MS);

  it("fornecedor: o fornecedor é o grupo, a categoria é a linha, Sem categoria por último; o nome vem do cadastro", async () => {
    const r = await resultado(definicao("fornecedor", daMarca()));
    expect([totais(r.saidas), r.entradas]).toEqual([["410.30", 7], null]);
    expect(lado(r, "saidas").grupos.map((g) => [g.chave, g.nome, g.total, g.quantidade, g.codigo])).toEqual([
      [ids.f2, `${marca} Fornecedor Beta`, "219.30", 3, null],
      [ids.f1, `${marca} Fornecedor Alfa Ação`, "191.00", 4, null],
    ]);
    expect(lado(r, "saidas").grupos[0]!.linhas.map((l) => [l.chave, l.nome, l.total])).toEqual([
      [`${codigos.inss}|${marca} INSS`, `${marca} INSS`, "200.00"],
      [`${codigos.inativa}|${marca} Inativa com movimento`, `${marca} Inativa com movimento`, "12.00"],
      ["sem", "Sem categoria", "7.30"],
    ]);
    expect(lado(r, "saidas").grupos[1]!.linhas.map((l) => [l.nome, l.total, l.quantidade])).toEqual([[`${marca} ISS`, "190.25", 3], [`${marca} Serviços`, "0.75", 1]]);
  }, PRAZO_MS);

  it("cliente: o cliente é o grupo, só entradas", async () => {
    const r = await resultado(definicao("cliente", daMarca()));
    expect([r.saidas, totais(r.entradas)]).toEqual([null, ["1320.50", 2]]);
    expect(lado(r, "entradas").grupos.map((g) => [g.chave, g.nome, g.total])).toEqual([[ids.c1, `${marca} Cliente Um`, "1000.00"], [ids.c2, `${marca} Cliente Dois`, "320.50"]]);
    expect(linhasDe(lado(r, "entradas"), `${marca} Cliente Dois`)).toEqual([[`${marca} Gestão de energia`, "320.50", 1]]);
  }, PRAZO_MS);

  it("projeto: só o lançamento com projeto, receitas e despesas por projeto; nunca Sem projeto", async () => {
    const filtros = { projeto: [ids.obraP, ids.obraW] };
    const realizado = await resultado(definicao("projeto", filtros));
    expect(lado(realizado, "saidas").grupos.map((g) => [g.chave, g.nome, g.total])).toEqual([[ids.obraP, `${marca} Projeto P`, "100.00"], [ids.obraW, `${marca} Projeto W`, "40.00"]]);
    expect(totais(realizado.entradas)).toEqual(["0.00", 0]);
    const noVencimento = await resultado(definicao("projeto", { ...filtros, base: "vencimento" }));
    expect(lado(noVencimento, "saidas").grupos.map((g) => [g.nome, g.total])).toEqual([[`${marca} Projeto P`, "400.00"], [`${marca} Projeto W`, "40.00"]]);
    expect(lado(noVencimento, "entradas").grupos.map((g) => [g.nome, g.total])).toEqual([[`${marca} Projeto P`, "250.00"]]);
    expect(noVencimento.saldo).toBe("-190.00");
    const todos = await resultado(definicao("projeto"));
    for (const qual of ["entradas", "saidas"] as const) expect(lado(todos, qual).grupos.some((g) => g.chave === "sem")).toBe(false);
  }, PRAZO_MS);

  it("o agrupamento por fornecedor, cliente ou projeto vale também nos modelos de categoria, com o Sem X no fim", async () => {
    const porFornecedor = await resultado(definicao("categorias", { ...daMarca(), agrupamento: "fornecedor" }));
    expect(lado(porFornecedor, "saidas").grupos.map((g) => g.nome)).toEqual([`${marca} Fornecedor Beta`, `${marca} Fornecedor Alfa Ação`]);
    expect(lado(porFornecedor, "entradas").grupos.map((g) => [g.chave, g.nome, g.total])).toEqual([["sem", "Sem fornecedor", "1320.50"]]);
    const porCliente = await resultado(definicao("categorias", { ...daMarca(), agrupamento: "cliente" }));
    expect(lado(porCliente, "saidas").grupos.map((g) => [g.chave, g.nome, g.total])).toEqual([["sem", "Sem cliente", "410.30"]]);
    expect(lado(porCliente, "entradas").grupos.map((g) => g.nome)).toEqual([`${marca} Cliente Um`, `${marca} Cliente Dois`]);
    const porProjeto = await resultado(definicao("categorias", { ...daMarca(), agrupamento: "projeto" }));
    expect(lado(porProjeto, "saidas").grupos.map((g) => [g.nome, g.total])).toEqual([[`${marca} Projeto P`, "100.00"], [`${marca} Projeto W`, "40.00"], ["Sem projeto", "270.30"]]);
  }, PRAZO_MS);

  it("os modelos de tempo e situação e os agrupamentos por período e faixa de atraso (R3b) respondem, sem 422; o detalhe está em relatorios-motor-tempo", async () => {
    expect((await resultado(definicao("fluxo", daMarca()))).agrupamento).toBe("periodo");
    expect((await resultado(definicao("categorias", { ...daMarca(), agrupamento: "periodo" }))).janela).toBe("mes");
    expect((await resultado(definicao("abertas", {}))).agrupamento).toBe("atraso");
    expect((await resultado(definicao("comparativo", daMarca()))).modelo).toBe("comparativo");
  }, PRAZO_MS);

  // ------------------------------------------------------------------------------------------ plano

  it("o plano de contas traz a categoria ativa sem movimento zerada, a inativa só com movimento e o movimento sem categoria no fim", async () => {
    const r = await resultado(definicao("categorias", daMarca()));
    const saidas = r.plano.saidas!;
    const custos = saidas.grupos.find((g) => g.nome === `${marca} Custos`)!;
    expect(custos.categorias.map((c) => [c.codigo, c.total, c.quantidade])).toEqual([
      [codigos.serv, "0.75", 1],
      [codigos.zerada, "0.00", 0],
      [codigos.inativa, "12.00", 1],
    ]);
    expect([custos.codigo, custos.total, custos.quantidade]).toEqual([codigos.grupoCustos, "12.75", 2]);
    const impostos = saidas.grupos.find((g) => g.nome === `${marca} Impostos`)!;
    expect(impostos.categorias.map((c) => [c.codigo, c.nome, c.natureza, c.total, c.quantidade])).toEqual([
      [codigos.iss, `${marca} ISS`, "imposto", "190.25", 3],
      [codigos.inss, `${marca} INSS`, "imposto", "200.00", 1],
    ]);
    expect(saidas.grupos.at(-1)).toMatchObject({ codigo: null, nome: "Sem categoria", total: "7.30", categorias: [{ codigo: null, nome: "Sem categoria", total: "7.30", quantidade: 1 }] });
    // As receitas só têm categoria de receita; a inativa sem movimento não aparece em lugar nenhum.
    expect(r.plano.entradas!.grupos.find((g) => g.nome === `${marca} Receitas`)!.categorias.map((c) => [c.codigo, c.total, c.quantidade])).toEqual([[codigos.rec, "1320.50", 2]]);
    expect(JSON.stringify(r.plano)).not.toContain(codigos.inativaSemMovimento);
    // Com a empresa Waze, o plano é o da Waze.
    const waze = await resultado(definicao("categorias", { ...daMarca(), empresa: ["waze"] }));
    expect(waze.plano.saidas!.grupos.find((g) => g.nome === `${marca} Impostos`)!.categorias.map((c) => [c.codigo, c.total])).toEqual([[codigos.iss, "40.00"]]);
    expect(waze.plano.saidas!.grupos.find((g) => g.nome === `${marca} Custos`)).toBeUndefined();
  }, PRAZO_MS);

  // ------------------------------------------------------------------------------------------ lançamentos da linha

  const linhaDe = (r: ResultadoDoRelatorio, qual: "entradas" | "saidas", nomeDoGrupo: string, nomeDaLinha: string) => {
    const grupo = lado(r, qual).grupos.find((g) => g.nome === nomeDoGrupo)!;
    return { grupo, linha: grupo.linhas.find((l) => l.nome === nomeDaLinha)! };
  };
  const dosLancamentos = (def: DefinicaoDoRelatorio, qual: TipoDeLancamento, grupo: string, linha: string, quem: (typeof quemSao)[number] = "admin") =>
    como(quem, () => servico.lancamentosDaLinha({ definicao: def, lado: qual, chaveDoGrupo: grupo, chaveDaLinha: linha }));

  it("os lançamentos de uma linha fecham com a linha: a mesma definição, o código, o favorecido, a situação, os dias e o valor baixado", async () => {
    const def = definicao("categorias", daMarca());
    const r = await resultado(def);
    const { grupo, linha } = linhaDe(r, "saidas", `${marca} Impostos`, `${marca} ISS`);
    const lista = lancamentosDaLinhaSchema.parse(await dosLancamentos(def, "saida", grupo.chave, linha.chave));
    expect([lista.total, lista.soma]).toEqual([linha.quantidade, linha.total]);
    // Ordem do dia na base: S1 (01/03), S5 (05/03, Waze) e S2 (31/03).
    expect(lista.itens.map((i) => [i.dia, i.empresa, i.valor, i.situacao, i.vencimento, i.liquidadoEm, i.favorecido])).toEqual([
      ["2033-03-01", "plugga", "100.00", "realizada", "2033-02-25", "2033-03-01", `${marca} Fornecedor Alfa Ação`],
      ["2033-03-05", "waze", "40.00", "realizada", "2033-03-05", "2033-03-05", `${marca} Fornecedor Alfa Ação`],
      ["2033-03-31", "plugga", "50.25", "realizada", "2033-03-31", "2033-03-31", `${marca} Fornecedor Alfa Ação`],
    ]);
    expect(lista.itens.every((i) => /^CP-\d{4,}$/.test(i.codigo) && i.tipo === "saida")).toBe(true);
    // O limite do dia: a que pagou no último microssegundo de 31/03 está na linha de Serviços, com o dia 31/03.
    const servicos = linhaDe(r, "saidas", `${marca} Custos`, `${marca} Serviços`);
    const doLimite = await dosLancamentos(def, "saida", servicos.grupo.chave, servicos.linha.chave);
    expect(doLimite.itens.map((i) => [i.dia, i.valor])).toEqual([["2033-03-31", "0.75"]]);
    // A saída sem categoria: o grupo e a linha são "sem".
    const sem = await dosLancamentos(def, "saida", "sem", "sem");
    expect([sem.total, sem.soma, sem.itens.map((i) => i.valor)]).toEqual([1, "7.30", ["7.30"]]);
    // A entrada recebida em parte traz o valor recebido, não o da conta.
    const receita = linhaDe(r, "entradas", `${marca} Receitas`, `${marca} Gestão de energia`);
    const recebidas = await dosLancamentos(def, "entrada", receita.grupo.chave, receita.linha.chave);
    expect(recebidas.itens.map((i) => [i.codigo.startsWith("CR-"), i.valor, i.favorecido]).sort()).toEqual([[true, "1000.00", `${marca} Cliente Um`], [true, "320.50", `${marca} Cliente Dois`]].sort());
  }, PRAZO_MS);

  it("no vencimento, a linha traz as contas em aberto e vencidas, com a situação; na competência, o dia é o primeiro do mês", async () => {
    const def = definicao("categorias", { ...daMarca(), base: "vencimento" });
    const r = await resultado(def);
    const { grupo, linha } = linhaDe(r, "saidas", `${marca} Custos`, `${marca} Serviços`);
    const lista = await dosLancamentos(def, "saida", grupo.chave, linha.chave);
    expect([lista.total, lista.soma, linha.total]).toEqual([4, "705.75", "705.75"]);
    expect(lista.itens.map((i) => [i.dia, i.situacao, i.valor, i.liquidadoEm])).toEqual([
      ["2033-03-20", "vencida", "300.00", null],
      ["2033-03-25", "aberta", "5.00", null],
      ["2033-03-28", "aberta", "400.00", null],
      ["2033-03-31", "realizada", "0.75", "2033-03-31"],
    ]);
    const defCompetencia = definicao("categorias", { ...daMarca(), base: "competencia" });
    const rc = await resultado(defCompetencia);
    const receita = linhaDe(rc, "entradas", `${marca} Receitas`, `${marca} Gestão de energia`);
    const entradas = await dosLancamentos(defCompetencia, "entrada", receita.grupo.chave, receita.linha.chave);
    expect([entradas.total, entradas.soma, receita.linha.total]).toEqual([3, "650.50", "650.50"]);
    expect(new Set(entradas.itens.map((i) => i.dia))).toEqual(new Set(["2033-03-01"]));
    const servicos = linhaDe(rc, "saidas", `${marca} Custos`, `${marca} Serviços`);
    expect((await dosLancamentos(defCompetencia, "saida", servicos.grupo.chave, servicos.linha.chave)).itens.every((i) => i.dia === "2033-03-01")).toBe(true);
  }, PRAZO_MS);

  it("por fornecedor, o grupo da linha é o fornecedor (ou sem); a linha de um lado ou de um grupo que não existe vem vazia", async () => {
    const def = definicao("categorias", { ...daMarca(), agrupamento: "fornecedor" });
    const lista = await dosLancamentos(def, "saida", ids.f1, `${codigos.iss}|${marca} ISS`);
    expect([lista.total, lista.soma]).toEqual([3, "190.25"]);
    const semFornecedor = await dosLancamentos(def, "entrada", "sem", `${codigos.rec}|${marca} Gestão de energia`);
    expect([semFornecedor.total, semFornecedor.soma]).toEqual([2, "1320.50"]);
    expect(await dosLancamentos(def, "saida", ids.f3, "sem")).toEqual({ itens: [], total: 0, soma: "0.00" });
    expect(await dosLancamentos(definicao("fornecedor", daMarca()), "entrada", "sem", "sem")).toEqual({ itens: [], total: 0, soma: "0.00" });
    expect(await dosLancamentos(def, "saida", "chave-que-nao-existe", "sem")).toEqual({ itens: [], total: 0, soma: "0.00" });
  }, PRAZO_MS);

  it("a lista da linha para em 500, mas o total e a soma são de todos", async () => {
    const def = definicao("categorias", { conta: [ids.contaP] }, { de: "2033-05-01", ate: "2033-05-31" });
    const base = { base: "vencimento", conta: [ids.contaP] };
    const defMaio = definicao("categorias", base, { de: "2033-05-01", ate: "2033-05-31" });
    const r = await resultado(defMaio);
    const { grupo, linha } = linhaDe(r, "saidas", `${marca} Limite`, `${marca} Limite`);
    expect([linha.total, linha.quantidade]).toEqual(["505.00", 505]);
    const lista = await dosLancamentos(defMaio, "saida", grupo.chave, linha.chave);
    expect([lista.itens.length, lista.total, lista.soma]).toEqual([500, 505, "505.00"]);
    // No realizado de maio não há nada pago: a mesma linha não existe.
    expect(totais((await resultado(def)).saidas)).toEqual(["0.00", 0]);
  }, PRAZO_MS);

  // ------------------------------------------------------------------------------------------ opções

  it("as opções: o plano das empresas pedidas, e só fornecedores, clientes, projetos e contas com movimento; a busca ignora acento e caixa", async () => {
    const opcoes = opcoesDosRelatoriosSchema.parse(await como("relatorios", () => servico.opcoes({ busca: marca })));
    expect(opcoes.fornecedores.itens.map((f) => f.id).sort()).toEqual([ids.f1, ids.f2].sort());
    expect(opcoes.clientes.itens.map((c) => c.id).sort()).toEqual([ids.c1, ids.c2].sort());
    expect(opcoes.projetos.itens.map((p) => [p.id, p.empresa]).sort()).toEqual([[ids.obraP, "plugga"], [ids.obraW, "waze"]].sort());
    expect(opcoes.contas.itens.map((c) => c.id).sort()).toEqual([ids.contaP, ids.contaP2, ids.contaW].sort());
    expect([opcoes.fornecedores.total, opcoes.clientes.total, opcoes.projetos.total, opcoes.contas.total]).toEqual([2, 2, 2, 3]);
    // O plano: as ativas (inclusive sem movimento) e a inativa com movimento; nunca a inativa sem movimento.
    const doPlano = (codigo: string) => opcoes.plano.filter((o) => o.codigo === codigo).map((o) => [o.empresa, o.ativa]);
    expect(doPlano(codigos.iss)).toEqual([["plugga", true], ["waze", true]]);
    expect(doPlano(codigos.zerada)).toEqual([["plugga", true]]);
    expect(doPlano(codigos.inativa)).toEqual([["plugga", false]]);
    expect(doPlano(codigos.inativaSemMovimento)).toEqual([]);
    expect(opcoes.plano.find((o) => o.codigo === codigos.iss)).toMatchObject({ tipo: "despesa", natureza: "imposto", grupo: { codigo: codigos.grupoImpostos, nome: `${marca} Impostos` } });
    // A empresa estreita o plano, os projetos e as contas; a busca por pedaço do nome sem acento acha o fornecedor com acento.
    const waze = await como("relatorios", () => servico.opcoes({ empresa: ["waze"], busca: `${marca} fornecedor alfa acao` }));
    expect(waze.plano.every((o) => o.empresa === "waze")).toBe(true);
    expect(waze.plano.some((o) => o.codigo === codigos.zerada)).toBe(false);
    expect([waze.projetos.itens.map((p) => p.id), waze.contas.itens.map((c) => c.id)]).toEqual([[], []]);
    expect(waze.fornecedores.itens.map((f) => f.id)).toEqual([ids.f1]);
    expect((await como("relatorios", () => servico.opcoes({ empresa: ["waze"], busca: marca }))).projetos.itens.map((p) => p.id)).toEqual([ids.obraW]);
  }, PRAZO_MS);

  it("os ids salvos se resolvem para nome e empresa mesmo fora do lote: só o que a lista mostraria, e nada sem a tela", async () => {
    const pedidos = [ids.f1, ids.c2, ids.obraW, ids.contaP, randomUUID()];
    const achados = opcoesDosRelatoriosSchema.parse(await como("relatorios", () => servico.opcoes({ ids: pedidos })));
    expect(achados.plano).toEqual([]);
    expect(achados.fornecedores.itens.map((f) => f.id)).toEqual([ids.f1]);
    expect(achados.clientes.itens.map((c) => c.id)).toEqual([ids.c2]);
    expect(achados.projetos.itens.map((p) => [p.id, p.empresa])).toEqual([[ids.obraW, "waze"]]);
    expect(achados.contas.itens.map((c) => [c.id, c.empresa])).toEqual([[ids.contaP, "plugga"]]);
    expect(achados.fornecedores.itens[0]?.nome).toBe(`${marca} Fornecedor Alfa Ação`);
    // Um id de outra lista não aparece na lista errada, e sem a tela Relatórios nada volta.
    const semTela = await como("pagar", () => servico.opcoes({ ids: pedidos }));
    expect([semTela.fornecedores.itens, semTela.clientes.itens, semTela.projetos.itens, semTela.contas.itens]).toEqual([[], [], [], []]);
  }, PRAZO_MS);

  it("o teto das opções corta a lista e o total diz quantos existem; a lista de nomes sai em ordem", async () => {
    const [primeira, ...demais] = await comoRuntime("relatorios", (tx) => tx.$queryRaw<{ id: string; nome: string; total: number }[]>`
      SELECT id, nome, total FROM plugga_security.relatorio_opcoes('fornecedores', ARRAY[]::text[], ${marca.toLowerCase()}::text, 1)`);
    expect([primeira?.nome, primeira?.total, demais.length]).toEqual([`${marca} Fornecedor Alfa Ação`, 2, 0]);
  }, PRAZO_MS);

  // ------------------------------------------------------------------------------------------ resumo da lista

  it("o resumo da lista = o resultado aberto: o mesmo total, saldo e maior categoria, na ordem das definições, numa transação só", async () => {
    const definicoes = [
      definicao("categorias", daMarca()),
      definicao("categorias", { ...daMarca(), base: "vencimento" }),
      definicao("fornecedor", daMarca()),
      definicao("cliente", { ...daMarca(), base: "competencia" }),
      definicao("impostos", daMarca(), { atalho: "mes" }),
      definicao("projeto", { projeto: [ids.obraP, ids.obraW], base: "vencimento" }),
    ];
    const resumos = (await como("relatorios", () => servico.resumir(definicoes, "2033-03-25"))) as readonly ResumoDoRelatorio[];
    expect(resumos).toHaveLength(definicoes.length);
    for (const [i, def] of definicoes.entries()) {
      const aberto = await como("relatorios", () => servico.resultado(def));
      // O atalho "mes" resolve contra o hoje do relógio (março de 2033), o mesmo do resumo.
      expect(resumos[i], def.modelo).toEqual(resumoDoResultado(aberto));
    }
    expect(resumos[0]).toMatchObject({
      periodo: MARCO, base: "realizado", tipo: null, saldo: "910.20",
      entradas: { total: "1320.50", quantidade: 2, maiorCategoria: { nome: `${marca} Gestão de energia`, total: "1320.50", percentual: "100.0" } },
      saidas: { total: "410.30", quantidade: 7, maiorCategoria: { nome: `${marca} INSS`, total: "200.00", percentual: "48.7" } },
    });
    // No modelo por fornecedor a maior categoria soma a mesma categoria em todos os grupos: o INSS (200,00) segue acima do ISS (190,25).
    expect(resumos[2]!.saidas?.maiorCategoria?.nome).toBe(`${marca} INSS`);
    expect([resumos[2]!.entradas, resumos[2]!.saldo, resumos[3]!.saidas, resumos[3]!.saldo]).toEqual([null, null, null, null]);
    expect(resumos[3]!.entradas?.total).toBe("650.50");
    // Sem a tela o resumo vem zerado (o 403 é do guarda da rota), e uma lista vazia não consulta nada.
    expect(((await como("pagar", () => servico.resumir([definicoes[0]!], "2033-03-25"))) as readonly ResumoDoRelatorio[])[0]).toMatchObject({ entradas: { total: "0.00", maiorCategoria: null }, saldo: "0.00" });
    expect(await servico.resumir([], "2033-03-25")).toEqual([]);
  }, PRAZO_MS);

  // ------------------------------------------------------------------------------------------ série, grupo inteiro e miniatura (Entrega 7)

  /** A semana ISO (a segunda-feira) de um dia, para somar os lançamentos por semana sem passar pelo código de produção. */
  const segundaDe = (dia: string) => {
    const instante = new Date(`${dia}T00:00:00Z`);
    return new Date(instante.getTime() - ((instante.getUTCDay() + 6) % 7) * 86_400_000).toISOString().slice(0, 10);
  };

  it("os lançamentos do grupo inteiro são os das linhas dele juntas, do mais recente ao mais antigo, com o limite; o total e a soma são os do grupo", async () => {
    const def = definicao("categorias", { ...daMarca(), base: "vencimento" });
    const r = await resultado(def);
    for (const [qual, nomeDoGrupo] of [["saidas", `${marca} Custos`], ["entradas", `${marca} Receitas`]] as const) {
      const grupo = lado(r, qual).grupos.find((g) => g.nome === nomeDoGrupo)!;
      const lado1 = qual === "saidas" ? "saida" : "entrada";
      const inteiro = lancamentosDaLinhaSchema.parse(await como("admin", () => servico.lancamentosDaLinha({ definicao: def, lado: lado1, chaveDoGrupo: grupo.chave })));
      expect([inteiro.total, inteiro.soma, inteiro.itens.length], qual).toEqual([grupo.quantidade, grupo.total, grupo.quantidade]);
      const dias = inteiro.itens.map((i) => i.dia);
      expect(dias, qual).toEqual([...dias].sort().reverse());
      // É a união das listas das linhas, uma a uma.
      const porLinha = await Promise.all(grupo.linhas.map((l) => dosLancamentos(def, lado1, grupo.chave, l.chave)));
      expect(new Set(inteiro.itens.map((i) => i.id)), qual).toEqual(new Set(porLinha.flatMap((l) => l.itens.map((i) => i.id))));
      // O limite corta do mais recente: os dois primeiros do grupo inteiro.
      const dois = await como("admin", () => servico.lancamentosDaLinha({ definicao: def, lado: lado1, chaveDoGrupo: grupo.chave, limite: 2 }));
      expect(dois.itens.map((i) => i.id), qual).toEqual(inteiro.itens.slice(0, 2).map((i) => i.id));
      expect([dois.total, dois.soma], qual).toEqual([inteiro.total, inteiro.soma]);
    }
    // O grupo sem categoria e o grupo que não existe.
    const sem = await como("admin", () => servico.lancamentosDaLinha({ definicao: definicao("categorias", daMarca()), lado: "saida", chaveDoGrupo: "sem" }));
    expect([sem.total, sem.soma]).toEqual([1, "7.30"]);
    expect(await como("admin", () => servico.lancamentosDaLinha({ definicao: def, lado: "saida", chaveDoGrupo: "nao-existe" }))).toEqual({ itens: [], total: 0, soma: "0.00" });
    // Sem a tela Relatórios, nada (as funções conferem a tela).
    expect(await como("pagar", () => servico.lancamentosDaLinha({ definicao: def, lado: "saida", chaveDoGrupo: lado(r, "saidas").grupos[0]!.chave }))).toEqual({ itens: [], total: 0, soma: "0.00" });
  }, PRAZO_MS);

  it("a série por semana soma o que o resultado soma, semana a semana, e bate com os lançamentos agrupados em JavaScript; as semanas são as ISO cortadas pelo mês", async () => {
    for (const base of ["vencimento", "realizado"] as const) {
      const def = definicao("categorias", { ...daMarca(), base });
      const r = await resultado(def);
      const serie = await como("relatorios", () => servico.serie(def));
      expect(serie.janela, base).toBe("semana");
      expect(serie.pontos.map((p) => p.rotulo), base).toEqual(["1 a 6", "7 a 13", "14 a 20", "21 a 27", "28 a 31"]);
      expect(serie.pontos.map((p) => p.inicio), base).toEqual(["2033-03-01", "2033-03-07", "2033-03-14", "2033-03-21", "2033-03-28"]);
      const somar = (valores: (string | null)[]) => valores.reduce((t, v) => t.add(new Prisma.Decimal(v ?? 0)), new Prisma.Decimal(0)).toFixed(2);
      expect(somar(serie.pontos.map((p) => p.entradas)), base).toBe(lado(r, "entradas").total);
      expect(somar(serie.pontos.map((p) => p.saidas)), base).toBe(lado(r, "saidas").total);
      // A conferência independente: todos os lançamentos dos grupos, somados por semana ISO.
      const porSemana = new Map<string, Prisma.Decimal>();
      for (const [qual, lado1] of [["entradas", "entrada"], ["saidas", "saida"]] as const) {
        for (const grupo of lado(r, qual).grupos) {
          const itens = (await como("admin", () => servico.lancamentosDaLinha({ definicao: def, lado: lado1, chaveDoGrupo: grupo.chave }))).itens;
          for (const item of itens) porSemana.set(`${lado1}|${segundaDe(item.dia)}`, (porSemana.get(`${lado1}|${segundaDe(item.dia)}`) ?? new Prisma.Decimal(0)).add(item.valor));
        }
      }
      for (const ponto of serie.pontos) {
        expect(ponto.entradas, `${base} ${ponto.rotulo} entradas`).toBe((porSemana.get(`entrada|${ponto.chave}`) ?? new Prisma.Decimal(0)).toFixed(2));
        expect(ponto.saidas, `${base} ${ponto.rotulo} saídas`).toBe((porSemana.get(`saida|${ponto.chave}`) ?? new Prisma.Decimal(0)).toFixed(2));
      }
    }
  }, PRAZO_MS);

  it("a série acompanha os lados do relatório (o filtro de cliente deixa só as entradas), a Competência vai por mês e o ano inteiro também", async () => {
    const soEntradas = await como("relatorios", () => servico.serie(definicao("categorias", { ...daMarca(), cliente: [ids.c1, ids.c2], base: "vencimento" })));
    expect(soEntradas.pontos.every((p) => p.entradas !== null && p.saidas === null)).toBe(true);
    const competencia = await como("relatorios", () => servico.serie(definicao("categorias", { ...daMarca(), base: "competencia" })));
    expect(competencia).toMatchObject({ janela: "mes", pontos: [{ rotulo: "mar", inicio: "2033-03-01", fim: "2033-03-31", entradas: "650.50" }] });
    const ano = await como("relatorios", () => servico.serie(definicao("categorias", { ...daMarca(), base: "vencimento" }, ANO)));
    expect(ano.janela).toBe("mes");
    expect(ano.pontos).toHaveLength(12);
    expect(ano.pontos[2]).toMatchObject({ rotulo: "mar", chave: "2033-03-01" });
    // Sem a tela Relatórios, a série vem zerada (a função de leitura confere a tela).
    const semTela = await como("pagar", () => servico.serie(definicao("categorias", { ...daMarca(), base: "vencimento" })));
    expect(semTela.pontos.every((p) => p.entradas === "0.00" && p.saidas === "0.00")).toBe(true);
  }, PRAZO_MS);

  it("a miniatura do resumo sai do mesmo resultado: os totais batem, o fluxo bate com a série e cada modelo tem a forma do seu card", async () => {
    const definicoes = [
      definicao("categorias", { ...daMarca(), base: "vencimento" }),
      definicao("impostos", daMarca()),
      definicao("fornecedor", { ...daMarca(), base: "vencimento" }),
      definicao("fluxo", { ...daMarca(), janela: "semana" }),
      definicao("comparativo", { ...daMarca(), base: "vencimento" }),
    ];
    const resumos = (await como("relatorios", () => servico.resumir(definicoes, "2033-03-25"))) as readonly ResumoDoRelatorio[];
    const [categorias, impostos, fornecedor, fluxo, comparativo] = resumos;
    const aberto = await resultado(definicoes[0]!);
    expect(categorias!.miniatura).toMatchObject({ modelo: "categorias", entradas: { total: lado(aberto, "entradas").total }, saidas: { total: lado(aberto, "saidas").total } });
    const partes = categorias!.miniatura.modelo === "categorias" ? categorias!.miniatura.saidas!.partes : [];
    expect(partes.map((p) => p.nome)).toContain(`${marca} Custos`);
    expect(partes.reduce((t, p) => t.add(p.total), new Prisma.Decimal(0)).toFixed(2)).toBe(lado(aberto, "saidas").total);
    expect(impostos!.miniatura).toMatchObject({ modelo: "impostos", lado: { partes: expect.arrayContaining([expect.objectContaining({ nome: `${marca} ISS` })]) } });
    expect(fornecedor!.miniatura).toMatchObject({ modelo: "fornecedor", lado: { partes: expect.arrayContaining([expect.objectContaining({ nome: `${marca} Fornecedor Alfa Ação` })]) } });
    // O fluxo semanal: cada ponto da miniatura é a janela da série do mesmo relatório.
    const serie = await como("relatorios", () => servico.serie(definicoes[3]!));
    expect(fluxo!.miniatura.modelo === "fluxo" && fluxo!.miniatura.janela).toBe("semana");
    const pontos = fluxo!.miniatura.modelo === "fluxo" ? fluxo!.miniatura.pontos : [];
    expect(pontos.length).toBeGreaterThan(0);
    for (const ponto of pontos) {
      const daSerie = serie.pontos.find((p) => p.chave === ponto.inicio);
      expect([ponto.entradas, ponto.saidas], ponto.inicio).toEqual([daSerie?.entradas, daSerie?.saidas]);
    }
    expect(comparativo!.miniatura.modelo === "comparativo" && comparativo!.miniatura.pontos.map((p) => p.resultado)).toEqual(
      comparativo!.miniatura.modelo === "comparativo" ? comparativo!.miniatura.pontos.map((p) => new Prisma.Decimal(p.entradas!).sub(p.saidas!).toFixed(2)) : [],
    );
    // Sem a tela, a miniatura vem vazia (zerada), como o resumo.
    const semTela = ((await como("pagar", () => servico.resumir([definicoes[0]!], "2033-03-25"))) as readonly ResumoDoRelatorio[])[0]!;
    expect(semTela.miniatura).toEqual({ modelo: "categorias", entradas: { total: "0.00", partes: [] }, saidas: { total: "0.00", partes: [] } });
  }, PRAZO_MS);

  // ------------------------------------------------------------------------------------------ acesso

  it("a tela Relatórios vê os dois lados, com ou sem Contas a pagar; as funções não devolvem nada sem a tela, nem sem sessão", async () => {
    const def = definicao("categorias", daMarca());
    const doAdmin = await resultado(def, "admin");
    for (const quem of ["relatorios", "pagarERelatorios"] as const) {
      const r = await resultado(def, quem);
      expect([totais(r.entradas), totais(r.saidas), r.saldo], quem).toEqual([["1320.50", 2], ["410.30", 7], "910.20"]);
      expect(r, quem).toEqual(doAdmin);
    }
    const p = parametrosDoRelatorio(def, "2033-03-25");
    const pLinha = parametrosDoRelatorio(definicao("fornecedor", daMarca()), "2033-03-25");
    for (const quem of ["relatorios", "pagarERelatorios", "admin"] as const) {
      expect((await comoRuntime(quem, (tx) => somasDoMotor(tx, p))).length, quem).toBeGreaterThan(0);
      expect((await comoRuntime(quem, (tx) => lancamentosDoMotor(tx, { ...pLinha, lados: ["saida"] }, ids.f1, `${codigos.iss}|${marca} ISS`))).length, quem).toBe(3);
      expect((await comoRuntime(quem, (tx) => cadastroDoPlano(tx, []))).length, quem).toBeGreaterThan(0);
      expect((await comoRuntime(quem, (tx) => opcoesDaLista(tx, "fornecedores", [], marca.toLowerCase()))).length, quem).toBe(2);
    }
    // Quem só tem Contas a pagar (sem a tela), quem é de outro departamento e quem não tem sessão: nenhuma linha em nenhuma função.
    for (const quem of ["pagar", "semFinanceiro", null] as const) {
      expect(await comoRuntime(quem, (tx) => somasDoMotor(tx, p)), String(quem)).toEqual([]);
      expect(await comoRuntime(quem, (tx) => lancamentosDoMotor(tx, { ...pLinha, lados: ["saida"] }, ids.f1, `${codigos.iss}|${marca} ISS`)), String(quem)).toEqual([]);
      expect(await comoRuntime(quem, (tx) => cadastroDoPlano(tx, [])), String(quem)).toEqual([]);
      for (const lista of ["fornecedores", "clientes", "projetos", "contas"] as const) {
        expect(await comoRuntime(quem, (tx) => opcoesDaLista(tx, lista, [], null)), `${quem} ${lista}`).toEqual([]);
      }
    }
    // O serviço, com a sessão sem a tela, devolve os lados zerados (o 403 é do guarda da rota).
    const semTela = await resultado(def, "pagar");
    expect([totais(semTela.entradas), totais(semTela.saidas)]).toEqual([["0.00", 0], ["0.00", 0]]);
  }, PRAZO_MS);

  it("a leitura é só por funções: nenhuma política das tabelas-base cita a tela, e as funções são DEFINER, de SQL estático, com search_path fixo e sem EXECUTE para PUBLIC", async () => {
    const [politicas] = await prisma.$queryRaw<{ n: number }[]>`
      SELECT count(*)::int AS n FROM pg_policies
       WHERE schemaname = 'public' AND tablename IN ('lancamentos', 'baixas_do_lancamento', 'categorias_financeiras', 'fornecedores', 'clients', 'obras', 'contas_correntes')
         AND (coalesce(qual, '') || coalesce(with_check, '')) LIKE '%financeiro.relatorios%'`;
    expect(politicas?.n).toBe(0);
    const formas = await prisma.$queryRaw<{ nome: string; definer: boolean; fixo: boolean; estatica: boolean; publico: boolean; runtime: boolean; confereATela: boolean }[]>`
      SELECT p.proname AS nome, p.prosecdef AS definer,
             coalesce(p.proconfig::text LIKE '%search_path=pg_catalog, pg_temp%', false) AS fixo,
             l.lanname = 'sql' AS estatica,
             EXISTS (SELECT 1 FROM aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a WHERE a.grantee = 0 AND a.privilege_type = 'EXECUTE') AS publico,
             has_function_privilege('plugga_runtime', p.oid, 'EXECUTE') AS runtime,
             p.prosrc LIKE '%tem_tela(ARRAY[''financeiro.relatorios''])%' AS "confereATela"
        FROM pg_proc p JOIN pg_language l ON l.oid = p.prolang
       WHERE p.pronamespace = 'plugga_security'::regnamespace AND p.proname LIKE 'relatorio\\_%'
       ORDER BY p.proname`;
    // As parcelas são internas, embutidas nas três leituras (que conferem a tela, rodam com o dono e fixam o search_path): a aplicação não as executa.
    const parcelas = formas.splice(formas.findIndex((f) => f.nome === "relatorio_parcelas"), 1)[0];
    expect(parcelas).toMatchObject({ nome: "relatorio_parcelas", definer: false, estatica: true, publico: false, runtime: false });
    expect(formas.map((f) => f.nome)).toEqual(["relatorio_exportacao", "relatorio_lancamentos", "relatorio_opcoes", "relatorio_opcoes_por_ids", "relatorio_plano", "relatorio_resultado"]);
    for (const f of formas) expect(f, f.nome).toMatchObject({ definer: true, fixo: true, estatica: true, publico: false, runtime: true, confereATela: true });
  }, PRAZO_MS);
});
