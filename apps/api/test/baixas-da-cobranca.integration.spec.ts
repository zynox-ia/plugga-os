import { randomBytes, randomUUID } from "node:crypto";

import { acaoDoLancamentoSchema, criarCobrancaSchema, criarLancamentoDoExtratoSchema, definicaoDoRelatorioSchema, listarLancamentosQuerySchema, type DefinicaoDoRelatorio } from "@plugga/shared";
import { Prisma, PrismaClient } from "@prisma/client";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { AuditAppender } from "../src/audit/audit-appender.js";
import { AcessoNegado, EstadoInvalido, RequisicaoInvalida } from "../src/common/errors/dominio.js";
import type { AuthPrincipal } from "../src/core/auth/auth.types.js";
import { PrismaDashboardRepository } from "../src/dashboard/prisma-dashboard.repository.js";
import { tabelaDasEntradas } from "../src/financeiro/centro-de-custo-exportacao.rules.js";
import { CentroDeCustoService } from "../src/financeiro/centro-de-custo.service.js";
import { papelNoFinanceiro } from "../src/financeiro/financeiro.rules.js";
import { PrismaCentroDeCustoRepository } from "../src/financeiro/prisma-centro-de-custo.repository.js";
import { PrismaConciliacaoRepository } from "../src/financeiro/prisma-conciliacao.repository.js";
import { PrismaFinanceiroRepository } from "../src/financeiro/prisma-financeiro.repository.js";
import { PrismaRelatoriosExportacaoRepository } from "../src/financeiro/prisma-relatorios-exportacao.repository.js";
import { PrismaRelatoriosRepository } from "../src/financeiro/prisma-relatorios.repository.js";
import { montarResultado, parametrosDoRelatorio } from "../src/financeiro/relatorios.rules.js";
import { contextoBanco } from "../src/prisma/contexto-banco.js";
import { PrismaService } from "../src/prisma/prisma.service.js";
import { assertSafeTestDatabaseUrl } from "./safe-test-environment";

/**
 * As baixas da cobrança contra o Postgres, com o papel de runtime (RLS): o recebido menor que o saldo, várias baixas, desconto,
 * imposto retido, estorno, correção, concorrência, conciliação por recebimento e o mesmo total em todas as telas.
 *
 *     pnpm --filter @plugga/api test:financeiro
 */
const HABILITADO = process.env.RUN_FINANCEIRO_INTEGRATION_TESTS === "true";
const PRAZO_MS = 90_000;
const AGORA = new Date("2034-03-28T14:00:00Z");
const diaDeManaus = (dia: string) => new Date(`${dia}T04:00:00Z`);

describe.skipIf(!HABILITADO)("baixas da cobrança no Postgres", () => {
  const root = new PrismaClient();
  const marca = `baixa_${randomUUID().slice(0, 8)}`;
  const login = `${marca}_app`;
  let app: PrismaService;
  let financeiro: PrismaFinanceiroRepository;
  let conciliacao: PrismaConciliacaoRepository;
  const ids = { cliente: "", receita: "", contaA: "", contaB: "", obra: "" };
  type Quem = "gerente" | "membro" | "conciliacao" | "pagar";
  const TELAS: Record<Quem, { nivel: "gerente" | "membro"; telas: string[] }> = {
    gerente: { nivel: "gerente", telas: ["financeiro.pagar", "financeiro.receber", "financeiro.conciliacao", "financeiro.fiscal", "financeiro.relatorios", "financeiro.centro-de-custo"] },
    membro: { nivel: "membro", telas: ["financeiro.receber"] },
    conciliacao: { nivel: "membro", telas: ["financeiro.conciliacao"] },
    pagar: { nivel: "membro", telas: ["financeiro.pagar"] },
  };
  const pessoas = {} as Record<Quem, { principal: AuthPrincipal; hash: string }>;
  const como = <T>(quem: Quem, fazer: () => Promise<T>): Promise<T> => contextoBanco.run({ sessionHash: pessoas[quem].hash, agentHash: undefined }, fazer);
  const papel = (quem: Quem) => papelNoFinanceiro(pessoas[quem].principal.acesso);
  const executar = (id: string, acao: Record<string, unknown>, quem: Quem = "gerente", agora = AGORA) =>
    como(quem, () => financeiro.executarAcao(id, acaoDoLancamentoSchema.parse(acao), pessoas[quem].principal, papel(quem), agora));
  /** Como a tela: a correção leva o saldo que a pessoa está vendo e, na quitada com um recebimento, qual é, se o teste não disser outro. */
  const agir = async (id: string, acao: Record<string, unknown>, quem: Quem = "gerente", agora = AGORA) => {
    if (acao.acao !== "corrigir_valor") return executar(id, acao, quem, agora);
    const l = await ver(id, quem);
    const ativos = (l.baixas ?? []).filter((b) => b.tipo === "recebimento" && !b.estornada);
    return executar(id, {
      ...(l.etapa === "recebida" && ativos.length === 1 && !("baixaId" in acao) ? { baixaId: ativos[0]!.id } : {}),
      saldoEsperado: l.saldoEmAberto, ...acao,
    }, quem, agora);
  };
  const ver = (id: string, quem: Quem = "gerente") => como(quem, () => financeiro.obter(id, papel(quem), AGORA));

  let meses = 0;
  /** Uma cobrança enviada, como o dono do banco: a competência é nova a cada uma. */
  const enviada = async (valor: string, extra: Partial<Prisma.LancamentoUncheckedCreateInput> = {}) => {
    const mes = (meses += 1);
    return (await root.lancamento.create({
      data: {
        tipo: "entrada", companyId: "waze", clientId: ids.cliente, categoriaId: ids.receita, contaCorrenteId: ids.contaA, descricao: `${marca} cobrança`, valor: new Prisma.Decimal(valor),
        vencimento: diaDeManaus("2034-03-30"), competencia: `${2100 + Math.floor(mes / 12)}-${String((mes % 12) + 1).padStart(2, "0")}`, etapa: "enviada", origem: "cobranca_manual",
        boletoRegistradoEm: AGORA, enviadoEm: AGORA, envioCanal: "E-mail", ...extra,
      },
      select: { id: true },
    })).id;
  };
  const receber = (valor: string, extra: Record<string, unknown> = {}) => ({ acao: "registrar_recebimento", contaCorrenteId: ids.contaA, recebidoEm: "2034-03-10", valor, ...extra });
  const FALTA = { tipo: "falta_receber" };
  const linhaDoExtrato = async (dia: string, valor: string, conta = ids.contaA) => {
    const extrato = await root.extratoBancario.create({
      data: { companyId: "waze", contaCorrenteId: conta, origem: "ofx", arquivoChave: `financeiro/extratos/waze/${conta}/${randomUUID()}`, arquivoNome: "e.ofx", arquivoTamanho: 1, arquivoSha256: randomBytes(32).toString("hex"), periodoDe: diaDeManaus(dia), periodoAte: diaDeManaus(dia), movimentos: 1, novos: 1 },
      select: { id: true },
    });
    const [m] = await root.$queryRaw<{ id: string }[]>`
      INSERT INTO public.movimentos_do_extrato (company_id, conta_corrente_id, extrato_id, dia, valor, descricao, identificador)
      VALUES ('waze', ${conta}::uuid, ${extrato.id}::uuid, ${diaDeManaus(dia)}, ${valor}::numeric, ${`${marca} linha`}, ${randomUUID()}) RETURNING id`;
    return m!.id;
  };
  const conciliar = (movimento: string, lancamento: string, baixaId?: string) => como("conciliacao", () => conciliacao.conciliar(movimento, lancamento, pessoas.conciliacao.principal, AGORA, baixaId));

  beforeAll(async () => {
    assertSafeTestDatabaseUrl(process.env.DATABASE_URL!, process.env.CI === "true", process.env.PLUGGA_TEST_DB_PORT);
    await root.$connect();
    const senha = randomBytes(24).toString("hex");
    await root.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT set_config('plugga.test_role', ${login}, true), set_config('plugga.test_password', ${senha}, true)`;
      await tx.$executeRawUnsafe(`DO $fixture$ BEGIN EXECUTE format('CREATE ROLE %I LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS PASSWORD %L', current_setting('plugga.test_role'), current_setting('plugga.test_password')); END $fixture$`);
    });
    await root.$executeRawUnsafe(`GRANT plugga_runtime TO "${login}"`);
    const url = new URL(process.env.DATABASE_URL!);
    url.username = login;
    url.password = senha;
    app = new PrismaService({ datasources: { db: { url: url.toString() } } });
    await app.$connect();
    financeiro = new PrismaFinanceiroRepository(app, new AuditAppender());
    conciliacao = new PrismaConciliacaoRepository(app, new AuditAppender());

    for (const id of ["plugga", "waze"]) await root.company.upsert({ where: { id }, create: { id, name: id }, update: {} });
    for (const quem of Object.keys(TELAS) as Quem[]) {
      const { nivel, telas } = TELAS[quem];
      const hash = randomBytes(32).toString("hex");
      const pessoa = await root.user.create({ data: { email: `${marca}-${quem}@teste.local`, name: `${marca} ${quem}` } });
      await root.userDepartamento.create({ data: { userId: pessoa.id, departamento: "financeiro", nivel, telas } });
      await root.session.create({ data: { userId: pessoa.id, tokenHash: hash, expiresAt: new Date(Date.now() + 3_600_000), absoluteExpiresAt: new Date(Date.now() + 7_200_000) } });
      pessoas[quem] = { hash, principal: { id: pessoa.id, kind: "user", acesso: { plataforma: null, departamentos: [{ departamento: "financeiro", nivel, telas }] } } as unknown as AuthPrincipal };
    }
    const conta = async (nome: string) => (await root.contaCorrente.create({ data: { companyId: "waze", nome: `${marca} ${nome}`, saldoInicial: 0, saldoInicialEm: diaDeManaus("2030-01-01") } })).id;
    [ids.contaA, ids.contaB] = [await conta("A"), await conta("B")];
    ids.cliente = (await root.client.create({ data: { name: `${marca} Cliente` } })).id;
    ids.receita = (await root.categoriaFinanceira.create({ data: { companyId: "waze", codigo: `9.13.${parseInt(marca.slice(6), 16) % 100_000}`, nome: `${marca} receita`, tipo: "receita", natureza: "receita", grupoNome: "Teste" } })).id;
    ids.obra = (await root.obra.create({ data: { companyId: "waze", nome: `${marca} Obra`, clientId: ids.cliente }, select: { id: true } })).id;
  }, PRAZO_MS);

  afterAll(async () => {
    await app?.$disconnect();
    await root.$transaction(async (tx) => {
      await tx.$executeRawUnsafe("SET LOCAL session_replication_role = replica");
      const contas = [ids.contaA, ids.contaB];
      await tx.movimentoDoExtrato.deleteMany({ where: { contaCorrenteId: { in: contas } } });
      await tx.extratoBancario.deleteMany({ where: { contaCorrenteId: { in: contas } } });
      const daMarca = { lancamento: { descricao: { startsWith: marca } } };
      await tx.anexoDeLancamento.deleteMany({ where: daMarca });
      await tx.historicoDeLancamento.deleteMany({ where: daMarca });
      await tx.baixaDoLancamento.deleteMany({ where: daMarca });
      await tx.lancamento.deleteMany({ where: { descricao: { startsWith: marca } } });
      await tx.obra.deleteMany({ where: { nome: { startsWith: marca } } });
      await tx.fornecedor.deleteMany({ where: { nome: { startsWith: marca } } });
      await tx.categoriaFinanceira.deleteMany({ where: { nome: { startsWith: marca } } });
      await tx.client.deleteMany({ where: { name: { startsWith: marca } } });
      await tx.contaCorrente.deleteMany({ where: { id: { in: contas } } });
    });
    await root.session.deleteMany({ where: { tokenHash: { in: Object.values(pessoas).map((p) => p.hash) } } });
    await root.user.deleteMany({ where: { email: { startsWith: marca } } });
    await root.$executeRawUnsafe(`REVOKE plugga_runtime FROM "${login}"`);
    await root.$executeRawUnsafe(`DROP ROLE IF EXISTS "${login}"`);
    await root.$disconnect();
  }, PRAZO_MS);

  // ------------------------------------------------------------ o mesmo total: o que se mede

  // Só estas cobranças no mundo do teste: medidas pela diferença antes e depois.
  const medir = async (obra = ids.obra) => {
    const gerente = papel("gerente");
    const [resumo, caixa, opcoes, dash, ficha, cliente] = await como("gerente", async () => [
      await financeiro.resumo(gerente, "waze", AGORA),
      await financeiro.caixaDiaADia(gerente, "waze", AGORA),
      await financeiro.opcoes(gerente),
      await new PrismaDashboardRepository(app).faturamento("2034-03-01", "2034-03-28", "2034-03-31"),
      await new CentroDeCustoService(new PrismaCentroDeCustoRepository(app), () => AGORA).obter(obra),
      await financeiro.cobrancasDoCliente(ids.cliente),
    ] as const);
    const lista = (status: string) => como("gerente", async () => (await financeiro.listar(listarLancamentosQuerySchema.parse({ status, projetoId: obra }), gerente, AGORA)).totais!.entradas);
    const quadro = await como("gerente", () => financeiro.quadro({ tipo: "todos", projetoId: obra } as never, gerente, AGORA));
    return {
      aReceber: resumo.aReceber!.valor, caixa: caixa.dias.at(-1)!.saldo!, contaA: opcoes.contasCorrentes.find((c) => c.id === ids.contaA)!.saldoCalculado!, contaB: opcoes.contasCorrentes.find((c) => c.id === ids.contaB)!.saldoCalculado!,
      dashRecebido: (dash.porMes.get("2034-03") ?? new Prisma.Decimal(0)).toFixed(2), dashPrevisto: dash.previsto.toFixed(2),
      centroRecebido: ficha.projeto.resumo.recebido, centroAReceber: ficha.projeto.resumo.aReceber,
      doCliente: cliente.reduce((t, c) => t.add(c.valor), new Prisma.Decimal(0)).toFixed(2),
      listaAberto: await lista("aberto"), listaPagos: await lista("pagos"),
      quadroAberto: quadro.colunas.find((c) => c.id === "em_aberto")!.totalEntradas, quadroPago: quadro.colunas.find((c) => c.id === "pago")!.totalEntradas,
    };
  };
  const relatorio = async (definicao: Record<string, unknown>) => {
    const p = parametrosDoRelatorio(definicaoDoRelatorioSchema.parse(definicao) as DefinicaoDoRelatorio, "2034-03-28");
    const { linhas, cadastro } = await como("gerente", () => new PrismaRelatoriosRepository(app).resultado(p));
    const exportado = await como("gerente", () => new PrismaRelatoriosExportacaoRepository(app).lancamentos(p, 1000));
    const soma = (parte: string) => exportado.linhas.filter((l) => l.parte === parte).reduce((t, l) => t.add(l.valor), new Prisma.Decimal(0)).toFixed(2);
    return { entradas: montarResultado(p, linhas, cadastro).entradas!, exportado: { entrada: soma("entrada"), desconto: soma("desconto"), retido: soma("imposto_retido") } };
  };
  it("estorno de despesa recompõe os saldos ao centavo e só o novo pagamento entra no realizado", async () => {
    const obra = (await root.obra.create({ data: { companyId: "waze", nome: `${marca} Estorno` } })).id;
    const fornecedorId = (await root.fornecedor.create({ data: { nome: `${marca} Estorno`, categoria: "servico" } })).id;
    const { id } = await root.lancamento.create({ data: {
      tipo: "saida", companyId: "waze", fornecedorId, obraId: obra, descricao: `${marca} despesa`, valor: new Prisma.Decimal("321.09"),
      vencimento: diaDeManaus("2034-03-30"), etapa: "aprovada", aprovadoEm: AGORA, origem: "avulsa",
    } });
    const gerente = papel("gerente");
    const pagar = async (pagoEm: string, contaCorrenteId: string) => {
      const arquivo = { chave: `financeiro/lancamentos/waze/${id}/${randomUUID()}.pdf`, nome: "pix.pdf", tamanho: 10, tipo: "application/pdf" };
      await como("gerente", () => financeiro.registrarAnexo(id, "comprovante", arquivo, pessoas.gerente.principal, gerente, AGORA));
      await agir(id, { acao: "registrar_pagamento", pagoEm, contaCorrenteId, forma: "pix" });
    };
    const realizado = async (dia: string, conta: string) => {
      const p = parametrosDoRelatorio(definicaoDoRelatorioSchema.parse({
        modelo: "categorias", periodo: { de: dia, ate: dia }, filtros: { fornecedor: [fornecedorId], conta: [conta] },
      }), "2034-03-28");
      const { linhas, cadastro } = await new PrismaRelatoriosRepository(app).resultado(p);
      return montarResultado(p, linhas, cadastro).saidas!.total;
    };
    const medirSaidas = () => como("gerente", async () => {
      const lista = async (status: string) => (await financeiro.listar(listarLancamentosQuerySchema.parse({ status, projetoId: obra }), gerente, AGORA)).totais!.saidas;
      const { colunas } = await financeiro.quadro({ tipo: "todos", projetoId: obra } as never, gerente, AGORA);
      const { projeto } = await new CentroDeCustoService(new PrismaCentroDeCustoRepository(app), () => AGORA).obter(obra);
      const { contaA, contaB, dashRecebido, dashPrevisto } = await medir(obra);
      const resumo = await financeiro.resumo(gerente, "waze", AGORA);
      return {
        contaA, contaB, dashRecebido, dashPrevisto, aPagar: resumo.aPagar!.valor, saldo: resumo.saldoProjetado!.saldoNasContas!,
        aberta: await lista("aberto"), paga: await lista("pagos"), centroAberto: projeto.resumo.aPagar, centroPago: projeto.resumo.pago,
        quadroAberto: colunas.find((c) => c.id === "em_aberto")!.totalSaidas, quadroPago: colunas.find((c) => c.id === "pago")!.totalSaidas,
        antigo: await realizado("2034-03-10", ids.contaA), novo: await realizado("2034-03-15", ids.contaB),
      };
    });
    const antes = await medirSaidas();
    const diferenca = async () => Object.fromEntries(Object.entries(await medirSaidas()).map(([k, v]) => [k, new Prisma.Decimal(v).sub(antes[k as keyof typeof antes]).toFixed(2)]));
    const pago = {
      aPagar: "-321.09", saldo: "-321.09", aberta: "-321.09", paga: "321.09", quadroAberto: "-321.09", quadroPago: "321.09",
      centroAberto: "-321.09", centroPago: "321.09", dashRecebido: "0.00", dashPrevisto: "0.00",
    };
    await pagar("2034-03-10", ids.contaA);
    expect(await diferenca()).toEqual({ ...pago, contaA: "-321.09", contaB: "0.00", antigo: "321.09", novo: "0.00" });
    const estorno = { acao: "estornar_pagamento", motivo: "Conta errada", pagamentoVisto: (await ver(id)).pagamentoVisto };
    await expect(agir(id, estorno, "pagar")).rejects.toBeInstanceOf(AcessoNegado);
    await agir(id, estorno);
    expect(await medirSaidas()).toEqual(antes);
    await pagar("2034-03-15", ids.contaB);
    expect(await diferenca()).toEqual({ ...pago, contaA: "0.00", contaB: "-321.09", antigo: "0.00", novo: "321.09" });
    await agir(id, { ...estorno, pagamentoVisto: (await ver(id)).pagamentoVisto });
    await agir(id, { acao: "cancelar" });
  }, PRAZO_MS);

  // ------------------------------------------------------------ receber

  it("o valor menor sem dizer a diferença é recusado no campo valor, e nada muda", async () => {
    const id = await enviada("1000.00");
    await expect(agir(id, receber("900.00"), "membro")).rejects.toMatchObject({ codigo: "REQUISICAO_INVALIDA", detalhes: [{ campo: "valor", problema: expect.stringContaining("faltam R$ 100,00") }] });
    expect(await ver(id)).toMatchObject({ etapa: "enviada", saldoEmAberto: "1000.00", valorRecebido: null, baixas: [] });
  }, PRAZO_MS);

  it("igual quita e o maior também (juros), como sempre; receber de novo é 409", async () => {
    const [igual, maior] = [await enviada("1000.00"), await enviada("1000.00")];
    await agir(igual, receber("1000.00"), "membro");
    await agir(maior, receber("1035.10"), "membro");
    expect(await ver(igual)).toMatchObject({ etapa: "recebida", saldoEmAberto: "0.00", valorRecebido: "1000.00", liquidadoEm: "2034-03-10" });
    expect(await ver(maior)).toMatchObject({ etapa: "recebida", saldoEmAberto: "0.00", valor: "1000.00", valorRecebido: "1035.10", marcos: { recebido: { valor: "1035.10", recebidoEm: "2034-03-10" } } });
    await expect(agir(igual, receber("1000.00"))).rejects.toMatchObject({ codigo: "CONFLITO_ESTADO", message: "A cobrança já foi recebida." });
  }, PRAZO_MS);

  it("falta receber: o restante fica em aberto, na mesma etapa; várias baixas, em dias e contas próprios, até quitar", async () => {
    const id = await enviada("1000.00");
    await agir(id, receber("400.00", { diferenca: FALTA, saldoEsperado: "1000.00" }), "membro");
    const parcial = await ver(id, "membro");
    expect(parcial).toMatchObject({ etapa: "enviada", saldoEmAberto: "600.00", valorRecebido: "400.00", valorVigente: "600.00", liquidadoEm: null, marcos: { recebido: null } });
    expect(parcial.acoesPermitidas).toContain("registrar_recebimento");
    await agir(id, receber("250.00", { recebidoEm: "2034-03-12", contaCorrenteId: ids.contaB, diferenca: FALTA, saldoEsperado: "600.00" }));
    await agir(id, receber("350.00", { recebidoEm: "2034-03-15", saldoEsperado: "350.00" }));
    const quitada = await ver(id);
    expect(quitada).toMatchObject({ etapa: "recebida", saldoEmAberto: "0.00", valorRecebido: "1000.00", liquidadoEm: "2034-03-15" });
    expect(quitada.baixas!.map((b) => [b.tipo, b.valor, b.dia, b.contaCorrente?.id]).sort()).toEqual([
      ["recebimento", "250.00", "2034-03-12", ids.contaB], ["recebimento", "350.00", "2034-03-15", ids.contaA], ["recebimento", "400.00", "2034-03-10", ids.contaA],
    ]);
    expect(quitada.baixas!.map((b) => b.registrada.por?.nome).sort()).toEqual([`${marca} gerente`, `${marca} gerente`, `${marca} membro`]);
  }, PRAZO_MS);

  it.each([["desconto", "Acordo"], ["imposto_retido", "ISS retido na fonte"]] as const)("%s quita e registra a diferença com o motivo, que não vai ao evento", async (tipo, motivo) => {
    const id = await enviada("1000.00");
    await agir(id, receber("950.05", { diferenca: { tipo, motivo }, saldoEsperado: "1000.00" }), "membro");
    const l = await ver(id);
    expect(l).toMatchObject({ etapa: "recebida", valor: "1000.00", valorRecebido: "950.05", saldoEmAberto: "0.00", recebidoAMenorSemMotivo: false });
    expect(l.baixas!.find((b) => b.tipo === tipo)).toMatchObject({ valor: "49.95", motivo, contaCorrente: null });
    expect(l.linhaDoTempo.map((e) => [e.tipo, e.texto])).toContainEqual([tipo, motivo]);
    const eventos = await root.eventLog.findMany({ where: { entityId: id }, select: { eventName: true, payload: true } });
    expect(eventos).toEqual([{ eventName: "financeiro.lancamento.recebido", payload: { diferenca: tipo } }]);
  }, PRAZO_MS);

  it("quem tem uma baixa precisa mandar o saldo que viu: o clique repetido e a tela velha não duplicam", async () => {
    const id = await enviada("1000.00");
    const pedido = receber("400.00", { diferenca: FALTA, saldoEsperado: "1000.00" });
    await agir(id, pedido);
    await expect(agir(id, pedido)).rejects.toMatchObject({ codigo: "CONFLITO_ESTADO", message: expect.stringContaining("mudou para R$ 600,00") });
    await expect(agir(id, receber("1000.00"))).rejects.toMatchObject({ codigo: "CONFLITO_ESTADO", detalhes: [{ campo: "saldoEsperado" }] });
    expect((await ver(id)).baixas).toHaveLength(1);
  }, PRAZO_MS);

  it("concorrência: oito pessoas recebendo a mesma cobrança, só uma entra; duas parciais juntas não passam do saldo", async () => {
    const [inteira, parcial] = [await enviada("1000.00"), await enviada("1000.00")];
    const inteiras = await Promise.allSettled(Array.from({ length: 8 }, () => agir(inteira, receber("1000.00"))));
    expect(inteiras.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    const parciais = await Promise.allSettled(Array.from({ length: 6 }, () => agir(parcial, receber("700.00", { diferenca: FALTA, saldoEsperado: "1000.00" }))));
    expect(parciais.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    for (const r of [...inteiras, ...parciais]) if (r.status === "rejected") expect(r.reason).toBeInstanceOf(EstadoInvalido);
    expect([(await ver(inteira)).valorRecebido, (await ver(parcial)).valorRecebido]).toEqual(["1000.00", "700.00"]);
  }, PRAZO_MS);

  // ------------------------------------------------------------ estornar, corrigir e cancelar

  it("o estorno é da gerência, com motivo; a diferença sai junto, o saldo volta e a cobrança reabre onde estava", async () => {
    const id = await enviada("1000.00");
    await agir(id, receber("900.00", { diferenca: { tipo: "desconto", motivo: "Acordo" }, saldoEsperado: "1000.00" }));
    const recebimento = (await ver(id)).baixas!.find((b) => b.tipo === "recebimento")!;
    expect(recebimento.podeEstornar).toBe(true);
    expect((await ver(id, "membro")).baixas!.every((b) => !b.podeEstornar)).toBe(true);
    const estorno = { acao: "estornar_baixa", baixaId: recebimento.id, motivo: "Cheque devolvido" };
    await expect(agir(id, estorno, "membro")).rejects.toBeInstanceOf(AcessoNegado);
    // Também no banco: o membro que atualizar a baixa direto não a estorna.
    await expect(como("membro", () => app.comContexto((tx) => tx.$executeRaw`UPDATE public.baixas_do_lancamento SET estornada_em = now(), estorno_motivo = 'x' WHERE id = ${recebimento.id}::uuid`))).rejects.toThrow(/row-level security/);
    await agir(id, estorno);
    const aberta = await ver(id);
    expect(aberta).toMatchObject({ etapa: "enviada", saldoEmAberto: "1000.00", valorRecebido: null, liquidadoEm: null });
    expect(aberta.baixas!.map((b) => b.estornada?.motivo)).toEqual(["Cheque devolvido", "Cheque devolvido"]);
    expect(aberta.linhaDoTempo.filter((e) => e.tipo === "baixa_estornada").map((e) => [e.resumo, e.texto])).toEqual([["Recebimento de R$ 900,00 estornado", "Cheque devolvido"]]);
    await expect(agir(id, estorno)).rejects.toMatchObject({ codigo: "CONFLITO_ESTADO" });
    await agir(id, receber("1000.00", { saldoEsperado: "1000.00" }));
    expect((await ver(id)).etapa).toBe("recebida");
  }, PRAZO_MS);

  it("cancelar com baixa ativa é bloqueado até estornar", async () => {
    const id = await enviada("1000.00");
    await agir(id, receber("400.00", { diferenca: FALTA, saldoEsperado: "1000.00" }));
    expect((await ver(id)).acoesPermitidas).not.toContain("cancelar");
    await expect(agir(id, { acao: "cancelar" })).rejects.toMatchObject({ codigo: "CONFLITO_ESTADO", message: expect.stringContaining("estorne") });
    await agir(id, { acao: "estornar_baixa", baixaId: (await ver(id)).baixas![0]!.id, motivo: "Lançado na cobrança errada" });
    await agir(id, { acao: "cancelar" });
    expect((await ver(id)).cancelado).toBe(true);
  }, PRAZO_MS);

  it("corrigir o recebido segue a mesma regra e fica no histórico; o erro de digitação acerta o cobrado", async () => {
    const [comDesconto, digitado, parcial] = [await enviada("500.00"), await enviada("500.00"), await enviada("500.00")];
    for (const id of [comDesconto, digitado, parcial]) await agir(id, receber("500.00"));
    const corrigir = (id: string, valor: string, extra = {}) => agir(id, { acao: "corrigir_valor", valor, motivo: "Banco creditou menos", ...extra });
    await expect(corrigir(comDesconto, "480.00")).rejects.toMatchObject({ codigo: "REQUISICAO_INVALIDA", detalhes: [{ campo: "valor" }] });
    await corrigir(comDesconto, "480.00", { diferenca: { tipo: "desconto", motivo: "Pontualidade" } });
    await corrigir(digitado, "480.00", { diferenca: { tipo: "erro_de_digitacao" } });
    await corrigir(parcial, "480.00", { diferenca: FALTA });
    expect(await ver(comDesconto)).toMatchObject({ etapa: "recebida", valor: "500.00", valorRecebido: "480.00", saldoEmAberto: "0.00", liquidadoEm: "2034-03-10" });
    expect(await ver(digitado)).toMatchObject({ etapa: "recebida", valor: "480.00", valorRecebido: "480.00" });
    expect(await ver(parcial)).toMatchObject({ etapa: "enviada", valor: "500.00", valorRecebido: "480.00", saldoEmAberto: "20.00" });
    // Voltar ao valor cheio tira o desconto que a correção anterior criou.
    await corrigir(comDesconto, "500.00");
    const refeita = await ver(comDesconto);
    expect(refeita.baixas!.filter((b) => !b.estornada).map((b) => [b.tipo, b.valor])).toEqual([["recebimento", "500.00"]]);
    expect(refeita.linhaDoTempo.filter((e) => e.tipo === "valor_corrigido").map((e) => e.resumo)).toEqual(expect.arrayContaining(["Valor corrigido de R$ 500,00 para R$ 480,00", "Valor corrigido de R$ 480,00 para R$ 500,00"]));
  }, PRAZO_MS);

  it("a cobrança recebida em parte não encolhe até o que já entrou", async () => {
    const id = await enviada("1000.00", { etapa: "gerada", boletoRegistradoEm: null, enviadoEm: null, envioCanal: null });
    await root.lancamento.update({ where: { id }, data: { etapa: "enviada" } });
    await agir(id, receber("400.00", { diferenca: FALTA, saldoEsperado: "1000.00" }));
    await root.lancamento.update({ where: { id }, data: { etapa: "gerada" } });
    await expect(agir(id, { acao: "corrigir_valor", valor: "400.00", motivo: "x" })).rejects.toBeInstanceOf(RequisicaoInvalida);
    await agir(id, { acao: "corrigir_valor", valor: "800.00", motivo: "Escopo menor" });
    expect(await ver(id)).toMatchObject({ valor: "800.00", saldoEmAberto: "400.00" });
  }, PRAZO_MS);

  // ------------------------------------------------------------ nascer recebida

  it("Novo lançamento já recebido: menor sem diferença é recusado; com ela nasce parcial ou quitado, e a parcial recebe o resto", async () => {
    const criar = (extra: Record<string, unknown>, mes: string) => como("membro", () => financeiro.criarCobranca(
      criarCobrancaSchema.parse({ empresa: "waze", clientId: ids.cliente, competencia: mes, categoriaId: ids.receita, contaCorrenteId: ids.contaA, descricao: `${marca} nova`, valor: "300.00", vencimento: "2034-03-30", status: "pago", ...extra }),
      pessoas.membro.principal, { id: randomUUID(), comprovante: null, jaLiquidado: true, agora: AGORA }));
    await expect(criar({ valorRecebido: "200.00" }, "2090-01")).rejects.toMatchObject({ detalhes: [{ campo: "valor" }] });
    const parcial = await criar({ valorRecebido: "200.00", diferenca: FALTA }, "2090-01");
    const comRetencao = await criar({ valorRecebido: "285.00", diferenca: { tipo: "imposto_retido", motivo: "IRRF" } }, "2090-02");
    const inteira = await criar({}, "2090-03");
    expect(await ver(parcial)).toMatchObject({ etapa: "gerada", saldoEmAberto: "100.00", valorRecebido: "200.00" });
    expect(await ver(comRetencao)).toMatchObject({ etapa: "recebida", valorRecebido: "285.00" });
    expect((await ver(inteira)).baixas).toHaveLength(1);
    await agir(parcial, receber("100.00", { saldoEsperado: "100.00" }));
    expect((await ver(parcial)).etapa).toBe("recebida");
  }, PRAZO_MS);

  // ------------------------------------------------------------ conciliar

  it("conciliar os sugeridos diz o que ficou de fora do que a tela mostrava: o recebimento estornado em outra aba", async () => {
    const [fica, sai] = [await enviada("1300.00"), await enviada("1700.00")];
    await agir(fica, receber("1300.00", { recebidoEm: "2034-03-24" }));
    await agir(sai, receber("1700.00", { recebidoEm: "2034-03-26" }));
    await linhaDoExtrato("2034-03-24", "1300.00");
    await linhaDoExtrato("2034-03-26", "1700.00");
    const semana = { empresa: "waze" as const, de: "2034-03-23", ate: "2034-03-27" };
    const vistos = (await como("conciliacao", () => conciliacao.painel(semana))).sugeridos
      .map((p) => ({ movimentoId: p.movimento.id, lancamentoId: p.lancamento.id, baixaId: p.lancamento.baixaId! }));
    expect(vistos).toHaveLength(2);
    await agir(sai, { acao: "estornar_baixa", baixaId: (await ver(sai)).baixas![0]!.id, motivo: "x" });

    const resultado = await como("conciliacao", () => conciliacao.conciliarSugeridos(semana, pessoas.conciliacao.principal, AGORA, vistos));
    expect(resultado).toEqual({ conciliados: 1, deFora: [{ movimentoId: vistos.find((v) => v.lancamentoId === sai)!.movimentoId, lancamentoId: sai, motivo: "lancamento_mudou" }] });
    // Clicar de novo com a lista velha: o que já foi não vira "o recebimento mudou".
    const denovo = await como("conciliacao", () => conciliacao.conciliarSugeridos(semana, pessoas.conciliacao.principal, AGORA, vistos.filter((v) => v.lancamentoId === fica)));
    expect(denovo).toEqual({ conciliados: 0, deFora: [expect.objectContaining({ lancamentoId: fica, motivo: "ja_conciliado" })] });
  }, PRAZO_MS);


  it("conciliar os sugeridos só mexe nos pares que a tela mostrava; o que ficou escondido pela busca continua sugerido", async () => {
    const [visto, escondido] = [await enviada("1310.00"), await enviada("1710.00")];
    await agir(visto, receber("1310.00", { recebidoEm: "2034-01-29" }));
    await agir(escondido, receber("1710.00", { recebidoEm: "2034-01-31" }));
    await linhaDoExtrato("2034-01-29", "1310.00");
    await linhaDoExtrato("2034-01-31", "1710.00");
    const semana = { empresa: "waze" as const, de: "2034-01-28", ate: "2034-01-31" };
    const pares = (await como("conciliacao", () => conciliacao.painel(semana))).sugeridos
      .map((p) => ({ movimentoId: p.movimento.id, lancamentoId: p.lancamento.id, baixaId: p.lancamento.baixaId! }));
    expect(pares).toHaveLength(2);

    const resultado = await como("conciliacao", () => conciliacao.conciliarSugeridos(semana, pessoas.conciliacao.principal, AGORA, pares.filter((p) => p.lancamentoId === visto)));
    expect(resultado).toEqual({ conciliados: 1, deFora: [] });
    expect((await ver(visto)).etapa).toBe("conciliada");
    expect((await ver(escondido)).etapa).toBe("recebida");
    expect((await como("conciliacao", () => conciliacao.painel(semana))).sugeridos.map((p) => p.lancamento.id)).toEqual([escondido]);
  }, PRAZO_MS);

  it("concilia por recebimento: a cobrança só fica conciliada com todos; o conciliado não se estorna, e desfazer mexe só nele", async () => {
    const id = await enviada("1000.00");
    await agir(id, receber("400.00", { recebidoEm: "2034-02-10", diferenca: FALTA, saldoEsperado: "1000.00" }));
    const [m1, m2] = [await linhaDoExtrato("2034-02-10", "400.00"), await linhaDoExtrato("2034-02-20", "600.00", ids.contaB)];
    const fevereiro = { empresa: "waze" as const, de: "2034-02-01", ate: "2034-02-28" };
    const painel = () => como("conciliacao", () => conciliacao.painel(fevereiro));
    expect((await painel()).sugeridos.filter((p) => p.lancamento.id === id).map((p) => [p.movimento.id, p.lancamento.valor])).toEqual([[m1, "400.00"]]);
    await conciliar(m1, id);
    expect(await ver(id)).toMatchObject({ etapa: "enviada", saldoEmAberto: "600.00" });
    const primeira = (await ver(id)).baixas![0]!;
    expect(primeira).toMatchObject({ conciliada: true, podeEstornar: false });
    await expect(agir(id, { acao: "estornar_baixa", baixaId: primeira.id, motivo: "x" })).rejects.toMatchObject({ message: expect.stringContaining("desfaça a conciliação") });
    await expect(agir(id, { acao: "corrigir_valor", baixaId: primeira.id, valor: "410.00", motivo: "x", diferenca: FALTA })).rejects.toBeInstanceOf(EstadoInvalido);

    await agir(id, receber("600.00", { recebidoEm: "2034-02-20", contaCorrenteId: ids.contaB, saldoEsperado: "600.00" }));
    expect((await ver(id)).etapa).toBe("recebida");
    await conciliar(m2, id);
    expect(await ver(id)).toMatchObject({ etapa: "conciliada" });
    expect((await painel()).conciliados.filter((p) => p.lancamento.id === id).map((p) => p.lancamento.valor).sort()).toEqual(["400.00", "600.00"]);

    await como("conciliacao", () => conciliacao.desfazer(m1, "Linha trocada", pessoas.conciliacao.principal, AGORA));
    const depois = await ver(id);
    expect(depois.etapa).toBe("recebida");
    expect(depois.baixas!.map((b) => [b.valor, b.conciliada]).sort()).toEqual([["400.00", false], ["600.00", true]]);
  }, PRAZO_MS);

  it("criar pela linha do extrato: cobrado acima da linha pede a diferença, recebe o da linha e concilia", async () => {
    const criar = (movimentoId: string, extra: Record<string, unknown>, mes: string) => como("conciliacao", () => conciliacao.criarLancamento(
      criarLancamentoDoExtratoSchema.parse({ tipo: "entrada", movimentoId, descricao: `${marca} do extrato`, clienteId: ids.cliente, categoriaId: ids.receita, competencia: mes, ...extra }), pessoas.conciliacao.principal, AGORA));
    const [a, b, c] = [await linhaDoExtrato("2034-01-05", "900.00"), await linhaDoExtrato("2034-01-15", "950.00"), await linhaDoExtrato("2034-01-25", "500.00")];
    for (const conciliarJunto of [true, false]) await expect(criar(a, { valor: "1000.00", conciliar: conciliarJunto }, "2091-01")).rejects.toMatchObject({ detalhes: [{ campo: "valor" }] });
    const parcial = await criar(a, { valor: "1000.00", diferenca: FALTA }, "2091-01");
    const retida = await criar(b, { valor: "1000.00", diferenca: { tipo: "imposto_retido", motivo: "ISS" } }, "2091-02");
    const igual = await criar(c, {}, "2091-03");
    expect([parcial.conciliado, retida.conciliado, igual.conciliado]).toEqual([true, true, true]);
    expect(await ver(parcial.lancamento.id)).toMatchObject({ etapa: "gerada", saldoEmAberto: "100.00", valorRecebido: "900.00" });
    expect(await ver(retida.lancamento.id)).toMatchObject({ etapa: "conciliada", valorRecebido: "950.00", saldoEmAberto: "0.00" });
    expect(await ver(igual.lancamento.id)).toMatchObject({ etapa: "conciliada", valorRecebido: "500.00" });
  }, PRAZO_MS);

  const MUDOU = "O recebimento mudou: atualize a página.";

  it("conciliar ou marcar um recebimento que já mudou (corrigido, estornado, de outra cobrança) é 409 e nada muda", async () => {
    const [corrigida, estornada, outra] = [await enviada("1000.00"), await enviada("1000.00"), await enviada("1000.00")];
    for (const id of [corrigida, estornada, outra]) await agir(id, receber("1000.00", { recebidoEm: "2034-01-12" }));
    const recebimentoDe = async (id: string) => (await ver(id)).baixas!.find((b) => b.tipo === "recebimento" && !b.estornada)!.id;
    const [velho, desfeito, alheio] = [await recebimentoDe(corrigida), await recebimentoDe(estornada), await recebimentoDe(outra)];
    await agir(corrigida, { acao: "corrigir_valor", valor: "900.00", motivo: "x", diferenca: { tipo: "desconto", motivo: "Acordo" } });
    await agir(estornada, { acao: "estornar_baixa", baixaId: desfeito, motivo: "x" });
    const m = await linhaDoExtrato("2034-01-12", "1000.00");
    for (const [id, baixaId] of [[corrigida, velho], [estornada, desfeito], [corrigida, alheio]] as const) {
      await expect(conciliar(m, id, baixaId)).rejects.toMatchObject({ codigo: "CONFLITO_ESTADO", message: MUDOU });
      await expect(como("conciliacao", () => conciliacao.marcar({ lancamentoId: id, baixaId }, true))).rejects.toMatchObject({ codigo: "CONFLITO_ESTADO", message: MUDOU });
    }
    expect(await root.movimentoDoExtrato.findUniqueOrThrow({ where: { id: m } })).toMatchObject({ estado: "pendente", lancamentoId: null, baixaId: null });
    expect([(await ver(corrigida)).etapa, (await ver(estornada)).etapa]).toEqual(["recebida", "enviada"]);
    // Sem recebimento nenhum e sem pedir um: a recusa continua a de sempre.
    await expect(conciliar(m, estornada)).rejects.toMatchObject({ codigo: "CONFLITO_ESTADO", message: expect.stringContaining("ainda não foi recebida") });
  }, PRAZO_MS);

  it("o banco não aceita linha conciliada com cobrança sem um recebimento ativo dela, nem estorno do recebimento ligado", async () => {
    const id = await enviada("100.00");
    await agir(id, receber("100.00", { recebidoEm: "2034-01-13" }));
    const primeira = (await ver(id)).baixas![0]!.id;
    await agir(id, { acao: "estornar_baixa", baixaId: primeira, motivo: "x" });
    await agir(id, receber("100.00", { recebidoEm: "2034-01-13", saldoEsperado: "100.00" }));
    const ativa = (await ver(id)).baixas!.find((b) => !b.estornada)!.id;
    const m = await linhaDoExtrato("2034-01-13", "100.00");
    const ligar = (baixaId: string | null) => root.movimentoDoExtrato.update({ where: { id: m }, data: { estado: "conciliado", lancamentoId: id, baixaId, conciliadoEm: AGORA } });
    for (const baixaId of [null, primeira]) await expect(ligar(baixaId), String(baixaId)).rejects.toThrow(/recebimento ativo/);
    await ligar(ativa);
    await expect(root.$transaction(async (tx) => {
      await tx.baixaDoLancamento.update({ where: { id: ativa }, data: { estornadaEm: AGORA, estornoMotivo: "x" } });
      await tx.lancamento.update({ where: { id }, data: { etapa: "enviada", recebidoEm: null, recebimentoRegistradoEm: null, valorRecebido: null } });
    })).rejects.toThrow(/recebimento ativo/);
  }, PRAZO_MS);

  it("o desconto fica na conta do recebimento dele: corrigir um recebimento antigo não o muda de conta", async () => {
    const obra = (await root.obra.create({ data: { companyId: "waze", nome: `${marca} Obra das contas`, clientId: ids.cliente }, select: { id: true } })).id;
    const id = await enviada("1000.00", { obraId: obra });
    await agir(id, receber("400.00", { recebidoEm: "2034-03-02", diferenca: FALTA, saldoEsperado: "1000.00" }));
    await agir(id, receber("500.00", { recebidoEm: "2034-03-04", contaCorrenteId: ids.contaB, diferenca: { tipo: "desconto", motivo: "Acordo" }, saldoEsperado: "600.00" }));
    const descontoPorConta = async (conta: string) => {
      const p = parametrosDoRelatorio(definicaoDoRelatorioSchema.parse({ modelo: "categorias", filtros: { projeto: [obra], conta: [conta] }, periodo: { de: "2034-03-01", ate: "2034-03-31" } }) as DefinicaoDoRelatorio, "2034-03-28");
      const exportado = await como("gerente", () => new PrismaRelatoriosExportacaoRepository(app).lancamentos(p, 100));
      return exportado.linhas.filter((l) => l.parte === "desconto").reduce((t, l) => t.add(l.valor), new Prisma.Decimal(0)).toFixed(2);
    };
    expect([await descontoPorConta(ids.contaA), await descontoPorConta(ids.contaB)]).toEqual(["0.00", "100.00"]);
    const antigo = (await ver(id)).baixas!.find((b) => b.valor === "400.00")!.id;
    await agir(id, { acao: "corrigir_valor", baixaId: antigo, valor: "450.00", motivo: "x" });
    expect([await descontoPorConta(ids.contaA), await descontoPorConta(ids.contaB)]).toEqual(["0.00", "100.00"]);
  }, PRAZO_MS);

  // ------------------------------------------------------------ acesso e banco

  it("RLS: quem só tem Contas a pagar não vê nem grava baixa; ninguém apaga nem muda valor", async () => {
    const id = await enviada("100.00");
    await agir(id, receber("100.00"));
    const contar = (quem: Quem) => como(quem, () => app.comContexto((tx) => tx.baixaDoLancamento.count({ where: { lancamentoId: id } })));
    expect([await contar("membro"), await contar("conciliacao"), await contar("pagar")]).toEqual([1, 1, 0]);
    await expect(como("pagar", () => app.comContexto((tx) => tx.baixaDoLancamento.create({ data: { lancamentoId: id, companyId: "waze", tipo: "recebimento", valor: 1, dia: AGORA } })))).rejects.toThrow(/row-level security/);
    for (const sql of [`DELETE FROM public.baixas_do_lancamento WHERE lancamento_id = '${id}'`, `UPDATE public.baixas_do_lancamento SET valor = 1 WHERE lancamento_id = '${id}'`]) {
      await expect(como("gerente", () => app.comContexto((tx) => tx.$executeRawUnsafe(sql))), sql).rejects.toThrow(/permission denied/);
    }
  }, PRAZO_MS);

  it("o banco não aceita cobrança que não fecha com as baixas, nem quitada a menor sem motivo", async () => {
    const id = await enviada("100.00");
    const recebida = { etapa: "recebida" as const, recebidoEm: AGORA, recebimentoRegistradoEm: AGORA };
    await expect(root.lancamento.update({ where: { id }, data: { ...recebida, valorRecebido: 100 } })).rejects.toThrow(/não fecha com as baixas/);
    await expect(root.$transaction(async (tx) => {
      await tx.baixaDoLancamento.create({ data: { lancamentoId: id, companyId: "waze", tipo: "recebimento", valor: 90, dia: AGORA } });
      await tx.lancamento.update({ where: { id }, data: { ...recebida, valorRecebido: 90 } });
    })).rejects.toThrow(/recebida a menor/);
    await expect(enviada("100.00", { ...recebida, valorRecebido: 90 })).rejects.toThrow(/recebida a menor/);
  }, PRAZO_MS);

  it("a recebida a menor de antes das baixas continua quitada e marcada, concilia, e a correção a classifica", async () => {
    const id = await enviada("1000.00", { etapa: "recebida", recebidoEm: diaDeManaus("2033-12-10"), recebimentoRegistradoEm: AGORA, valorRecebido: 900, recebidoAMenorLegado: true });
    expect(await ver(id)).toMatchObject({ etapa: "recebida", saldoEmAberto: "0.00", valorRecebido: "900.00", recebidoAMenorSemMotivo: true });
    const m = await linhaDoExtrato("2033-12-10", "900.00");
    await conciliar(m, id);
    expect(await ver(id)).toMatchObject({ etapa: "conciliada", recebidoAMenorSemMotivo: true });
    await como("conciliacao", () => conciliacao.desfazer(m, "x", pessoas.conciliacao.principal, AGORA));
    await agir(id, { acao: "corrigir_valor", valor: "900.00", motivo: "Classificar", diferenca: { tipo: "imposto_retido", motivo: "ISS" } });
    const l = await ver(id);
    expect(l).toMatchObject({ etapa: "recebida", recebidoAMenorSemMotivo: false });
    expect(l.baixas!.filter((b) => !b.estornada).map((b) => [b.tipo, b.valor]).sort()).toEqual([["imposto_retido", "100.00"], ["recebimento", "900.00"]]);
  }, PRAZO_MS);

  it("Centro de custo: o Valor das Entradas é o cobrado na parcial, no desconto, nos juros, na antiga a menor e na cancelada", async () => {
    const obra = (await root.obra.create({ data: { companyId: "waze", nome: `${marca} Obra do cobrado`, clientId: ids.cliente }, select: { id: true } })).id;
    const nova = (nome: string) => enviada("1000.00", { obraId: obra, descricao: `${marca} ${nome}` });
    await agir(await nova("parcial"), receber("400.00", { diferenca: FALTA, saldoEsperado: "1000.00" }));
    await agir(await nova("desconto"), receber("950.00", { diferenca: { tipo: "desconto", motivo: "Acordo" }, saldoEsperado: "1000.00" }));
    await agir(await nova("juros"), receber("1030.00"));
    const antiga = await nova("antiga a menor");
    await root.$transaction(async (tx) => {
      await tx.$executeRaw`UPDATE lancamentos SET etapa='recebida', recebido_em=${diaDeManaus("2034-03-10")}, recebimento_registrado_em=now(), valor_recebido=900, recebido_a_menor_legado=true WHERE id=${antiga}::uuid`;
      await tx.baixaDoLancamento.create({ data: { lancamentoId: antiga, companyId: "waze", tipo: "recebimento", valor: 900, dia: diaDeManaus("2034-03-10"), contaCorrenteId: ids.contaA } as never });
    });
    await agir(await nova("cancelada"), { acao: "cancelar", motivo: "Cobrança em dobro" });

    const { projeto } = await como("gerente", () => new CentroDeCustoService(new PrismaCentroDeCustoRepository(app), () => AGORA).obter(obra));
    const tabela = tabelaDasEntradas({ nome: "Obra", empresa: "Waze Energia", cliente: null }, projeto.entradas);
    const porNome = Object.fromEntries(tabela.linhasDoPdf.map((l) => [l[1]!.replace(`${marca} `, ""), l.slice(5)]));
    expect(porNome).toEqual({
      parcial: ["R$ 1.000,00", "R$ 400,00", "R$ 600,00"],
      desconto: ["R$ 1.000,00", "R$ 950,00", "R$ 0,00"],
      juros: ["R$ 1.000,00", "R$ 1.030,00", "R$ 0,00"],
      "antiga a menor": ["R$ 1.000,00", "R$ 900,00", "R$ 0,00"],
      cancelada: ["R$ 1.000,00", "—", "—"],
    });
    expect(tabela.totalDoPdf?.slice(5)).toEqual(["R$ 4.000,00", "R$ 3.280,00", "R$ 600,00"]);
  }, PRAZO_MS);

  // ------------------------------------------------------------ dar desconto no restante

  const quitar = (saldoEsperado: string, tipo: "desconto" | "imposto_retido" = "desconto", motivo = "Acordo do restante") => ({ acao: "quitar_restante", diferenca: { tipo, motivo }, saldoEsperado });
  const parcialDe = async (valor = "1000.00", recebido = "400.00", extra: Partial<Prisma.LancamentoUncheckedCreateInput> = {}) => {
    const id = await enviada(valor, extra);
    await agir(id, receber(recebido, { diferenca: FALTA, saldoEsperado: valor }));
    return id;
  };

  it.each(["desconto", "imposto_retido"] as const)("restante como %s: quita no dia de hoje, sem dinheiro, com quem, quando, valor e motivo no histórico", async (tipo) => {
    const id = await parcialDe();
    expect((await ver(id, "membro")).acoesPermitidas).toContain("quitar_restante");
    const saldos = async () => {
      const [opcoes, caixa] = await como("gerente", async () => [await financeiro.opcoes(papel("gerente")), await financeiro.caixaDiaADia(papel("gerente"), "waze", AGORA)] as const);
      return [opcoes.contasCorrentes.find((c) => c.id === ids.contaA)!.saldoCalculado, caixa.dias.find((d) => d.saldo !== null)!.saldo];
    };
    const antes = await saldos();
    await agir(id, quitar("600.00", tipo, "Restante perdoado"), "membro");
    const l = await ver(id);
    // O dia da quitação continua o do último recebimento; a baixa nova é de hoje em Manaus.
    expect(l).toMatchObject({ etapa: "recebida", valor: "1000.00", saldoEmAberto: "0.00", valorRecebido: "400.00", valorVigente: "400.00", liquidadoEm: "2034-03-10", recebidoAMenorSemMotivo: false });
    expect(l.baixas!.find((b) => b.tipo === tipo)).toMatchObject({ valor: "600.00", dia: "2034-03-28", motivo: "Restante perdoado", contaCorrente: null, registrada: { por: { nome: `${marca} membro` }, em: AGORA.toISOString() } });
    expect(l.linhaDoTempo).toContainEqual(expect.objectContaining({ tipo, texto: "Restante perdoado", em: AGORA.toISOString(), resumo: `${tipo === "desconto" ? "Desconto" : "Imposto retido"} de R$ 600,00`, por: expect.objectContaining({ nome: `${marca} membro` }) }));
    expect(l.acoesPermitidas).not.toContain("quitar_restante");
    expect(l.acoesPermitidas).not.toContain("registrar_recebimento");
    expect(await saldos()).toEqual(antes);
    const eventos = await root.eventLog.findMany({ where: { entityId: id }, select: { payload: true } });
    expect(eventos.map((e) => e.payload)).toContainEqual({ diferenca: tipo, restante: true });
    expect(JSON.stringify(eventos)).not.toContain("perdoado");
  }, PRAZO_MS);

  it("restante: sem recebimento, quitada, cancelada, despesa e saldo velho são recusados, e nada muda", async () => {
    const semNada = await enviada("1000.00");
    await expect(agir(semNada, quitar("1000.00"))).rejects.toMatchObject({ codigo: "CONFLITO_ESTADO", message: expect.stringContaining("cancele") });
    const quitada = await enviada("1000.00");
    await agir(quitada, receber("1000.00"));
    await expect(agir(quitada, quitar("0.00"))).rejects.toMatchObject({ codigo: "CONFLITO_ESTADO", message: "A cobrança já foi recebida." });
    const cancelada = await enviada("1000.00");
    await agir(cancelada, { acao: "cancelar" });
    await expect(agir(cancelada, quitar("1000.00"))).rejects.toMatchObject({ codigo: "CONFLITO_ESTADO", message: "O lançamento está cancelado." });
    const fornecedor = (await root.fornecedor.create({ data: { nome: `${marca} Fornecedor`, categoria: "servico" } })).id;
    const despesa = (await root.lancamento.create({ data: { tipo: "saida", companyId: "waze", fornecedorId: fornecedor, descricao: `${marca} despesa`, valor: 100, vencimento: AGORA, etapa: "aberta", origem: "avulsa" }, select: { id: true } })).id;
    await expect(agir(despesa, quitar("100.00"))).rejects.toMatchObject({ codigo: "CONFLITO_ESTADO", message: "Só a cobrança tem esta etapa." });
    const parcial = await parcialDe();
    await expect(agir(parcial, quitar("1000.00"))).rejects.toMatchObject({ codigo: "CONFLITO_ESTADO", detalhes: [{ campo: "saldoEsperado" }] });
    expect(await ver(parcial)).toMatchObject({ etapa: "enviada", saldoEmAberto: "600.00" });
    for (const id of [semNada, quitada, cancelada, parcial]) expect((await ver(id)).baixas!.filter((b) => b.tipo !== "recebimento")).toEqual([]);
  }, PRAZO_MS);

  it("restante: quem só tem Contas a pagar não dá o desconto", async () => {
    const id = await parcialDe();
    await expect(agir(id, quitar("600.00"), "pagar")).rejects.toBeDefined();
    await expect(agir(id, quitar("600.00"), "conciliacao")).rejects.toBeDefined();
    expect(await ver(id)).toMatchObject({ saldoEmAberto: "600.00" });
  }, PRAZO_MS);

  it("restante: oito cliques ao mesmo tempo, e desconto contra recebimento juntos, só um grava", async () => {
    const [id, disputada] = [await parcialDe(), await parcialDe()];
    const cliques = await Promise.allSettled(Array.from({ length: 8 }, () => agir(id, quitar("600.00"))));
    expect(cliques.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    for (const r of cliques) if (r.status === "rejected") expect(r.reason).toBeInstanceOf(EstadoInvalido);
    expect((await ver(id)).baixas!.filter((b) => b.tipo === "desconto").map((b) => b.valor)).toEqual(["600.00"]);
    const duas = await Promise.allSettled([agir(disputada, quitar("600.00")), agir(disputada, receber("600.00", { saldoEsperado: "600.00" }), "membro")]);
    expect(duas.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect((await ver(disputada)).baixas).toHaveLength(2);
  }, PRAZO_MS);

  it("restante: o estorno é da gerência e reabre com o saldo certo; estornar o recebimento não leva o desconto junto", async () => {
    const id = await parcialDe();
    await agir(id, quitar("600.00"));
    const desconto = (await ver(id)).baixas!.find((b) => b.tipo === "desconto")!;
    expect(desconto.podeEstornar).toBe(true);
    const estorno = { acao: "estornar_baixa", baixaId: desconto.id, motivo: "Perdão desfeito" };
    await expect(agir(id, estorno, "membro")).rejects.toBeInstanceOf(AcessoNegado);
    await agir(id, estorno);
    const aberta = await ver(id);
    expect(aberta).toMatchObject({ etapa: "enviada", saldoEmAberto: "600.00", valorRecebido: "400.00", liquidadoEm: null });
    expect(aberta.linhaDoTempo.filter((e) => e.tipo === "baixa_estornada").map((e) => [e.resumo, e.texto])).toEqual([["Desconto de R$ 600,00 estornado", "Perdão desfeito"]]);
    expect(aberta.acoesPermitidas).toContain("quitar_restante");
    await agir(id, quitar("600.00"));
    await agir(id, { acao: "estornar_baixa", baixaId: (await ver(id)).baixas!.find((b) => b.tipo === "recebimento")!.id, motivo: "Cheque devolvido" });
    const semDinheiro = await ver(id);
    expect(semDinheiro).toMatchObject({ etapa: "enviada", saldoEmAberto: "400.00", valorRecebido: null, liquidadoEm: null });
    expect(semDinheiro.acoesPermitidas).not.toContain("quitar_restante");
  }, PRAZO_MS);

  it("restante com o recebimento conciliado: fica conciliada sem pendência nova; desfazer e estornar seguem valendo", async () => {
    const [toda, metade] = [await enviada("1000.00"), await enviada("1000.00")];
    await agir(toda, receber("431.00", { recebidoEm: "2034-01-18", diferenca: FALTA, saldoEsperado: "1000.00" }));
    await agir(metade, receber("211.00", { recebidoEm: "2034-01-19", diferenca: FALTA, saldoEsperado: "1000.00" }));
    await agir(metade, receber("223.00", { recebidoEm: "2034-01-20", diferenca: FALTA, saldoEsperado: "789.00" }));
    const [m1, m2] = [await linhaDoExtrato("2034-01-18", "431.00"), await linhaDoExtrato("2034-01-19", "211.00")];
    await conciliar(m1, toda);
    await conciliar(m2, metade);
    await agir(toda, quitar("569.00"));
    await agir(metade, quitar("566.00"));
    const conciliada = await ver(toda);
    expect(conciliada).toMatchObject({ etapa: "conciliada", saldoEmAberto: "0.00" });
    expect(conciliada.baixas!.map((b) => [b.tipo, b.conciliada]).sort()).toEqual([["desconto", false], ["recebimento", true]]);
    // Um recebimento ainda fora do extrato: recebida, como manda a regra por recebimento.
    expect((await ver(metade)).etapa).toBe("recebida");
    const painel = () => como("conciliacao", () => conciliacao.painel({ empresa: "waze", de: "2034-01-17", ate: "2034-01-21" }));
    const pendentes = async () => { const p = await painel(); return JSON.stringify([p.sugeridos, p.valorDiferente, p.semExtrato]); };
    expect(await pendentes()).not.toContain(toda);
    expect(await pendentes()).not.toContain("569.00");
    await como("conciliacao", () => conciliacao.desfazer(m1, "Linha trocada", pessoas.conciliacao.principal, AGORA));
    expect(await ver(toda)).toMatchObject({ etapa: "recebida", saldoEmAberto: "0.00" });
    await conciliar(m1, toda);
    await agir(toda, { acao: "estornar_baixa", baixaId: (await ver(toda)).baixas!.find((b) => b.tipo === "desconto")!.id, motivo: "x" });
    expect(await ver(toda)).toMatchObject({ etapa: "enviada", saldoEmAberto: "569.00", valorRecebido: "431.00" });
    expect((await ver(toda)).baixas!.find((b) => b.tipo === "recebimento")!.conciliada).toBe(true);
    expect((await painel()).conciliados.map((p) => p.lancamento.id)).toContain(toda);
  }, PRAZO_MS);

  it("restante: o desconto fica na conta do último recebimento ativo, não na de um estornado", async () => {
    const obra = (await root.obra.create({ data: { companyId: "waze", nome: `${marca} Obra do restante`, clientId: ids.cliente }, select: { id: true } })).id;
    const id = await enviada("1000.00", { obraId: obra });
    await agir(id, receber("400.00", { recebidoEm: "2034-03-02", diferenca: FALTA, saldoEsperado: "1000.00" }));
    await agir(id, receber("100.00", { recebidoEm: "2034-03-04", contaCorrenteId: ids.contaB, diferenca: FALTA, saldoEsperado: "600.00" }));
    await agir(id, { acao: "estornar_baixa", baixaId: (await ver(id)).baixas!.find((b) => b.valor === "100.00")!.id, motivo: "x" });
    await agir(id, quitar("600.00"));
    expect((await ver(id)).contaCorrente?.id).toBe(ids.contaA);
  }, PRAZO_MS);

  it("restante: sai de a receber e de atrasado na lista, no quadro, na Visão geral, nos Relatórios, no Centro de custo e na ficha do cliente", async () => {
    const cliente = (await root.client.create({ data: { name: `${marca} Cliente do restante` } })).id;
    const obra = (await root.obra.create({ data: { companyId: "waze", nome: `${marca} Obra atrasada`, clientId: cliente }, select: { id: true } })).id;
    const gerente = papel("gerente");
    const medir = async () => {
      const [resumo, dash, ficha, doCliente, atrasados, pagos, quadro] = await como("gerente", async () => [
        await financeiro.resumo(gerente, "waze", AGORA),
        await new PrismaDashboardRepository(app).faturamento("2034-03-01", "2034-03-28", "2034-03-31"),
        await new CentroDeCustoService(new PrismaCentroDeCustoRepository(app), () => AGORA).obter(obra),
        await financeiro.cobrancasDoCliente(cliente),
        await financeiro.listar(listarLancamentosQuerySchema.parse({ status: "atraso", projetoId: obra }), gerente, AGORA),
        await financeiro.listar(listarLancamentosQuerySchema.parse({ status: "pagos", projetoId: obra }), gerente, AGORA),
        await financeiro.quadro({ tipo: "todos", projetoId: obra } as never, gerente, AGORA),
      ] as const);
      const p = parametrosDoRelatorio(definicaoDoRelatorioSchema.parse({ modelo: "abertas", filtros: { projeto: [obra] }, periodo: { de: "2034-03-01", ate: "2034-03-31" } }) as DefinicaoDoRelatorio, "2034-03-28");
      const { linhas, cadastro } = await como("gerente", () => new PrismaRelatoriosRepository(app).resultado(p));
      return {
        visaoGeral: resumo.aReceber!.valor, dashRecebido: (dash.porMes.get("2034-03") ?? new Prisma.Decimal(0)).toFixed(2),
        centroAReceber: ficha.projeto.resumo.aReceber, centroRecebido: ficha.projeto.resumo.recebido,
        doCliente: doCliente.reduce((t, c) => t.add(c.valor), new Prisma.Decimal(0)).toFixed(2),
        atrasados: atrasados.totais!.entradas, pagos: pagos.totais!.entradas,
        quadroAberto: quadro.colunas.find((c) => c.id === "em_aberto")!.totalEntradas, quadroPago: quadro.colunas.find((c) => c.id === "pago")!.totalEntradas,
        abertas: montarResultado(p, linhas, cadastro).entradas!.total,
      };
    };
    const semNada = await medir();
    const id = await parcialDe("1000.00", "400.00", { clientId: cliente, obraId: obra, vencimento: diaDeManaus("2034-03-05") });
    const parcial = await medir();
    await agir(id, quitar("600.00"));
    const quitada = await medir();
    const menos = (a: string, b: string) => new Prisma.Decimal(a).sub(b).toFixed(2);
    expect(parcial).toMatchObject({ doCliente: "600.00", centroAReceber: "600.00", atrasados: "600.00", quadroAberto: "600.00", abertas: "600.00", centroRecebido: "400.00" });
    expect(menos(parcial.visaoGeral, quitada.visaoGeral)).toBe("600.00");
    expect(quitada.visaoGeral).toBe(semNada.visaoGeral);
    expect(quitada).toMatchObject({ centroAReceber: "0.00", atrasados: "0.00", quadroAberto: "0.00", abertas: "0.00", centroRecebido: "400.00", pagos: "400.00", quadroPago: "400.00", doCliente: "0.00", dashRecebido: parcial.dashRecebido });
  }, PRAZO_MS);

  // ------------------------------------------------------------ achados da revisão (brief 9)

  const vivas = async (id: string) => (await ver(id)).baixas!.filter((b) => !b.estornada).map((b) => [b.tipo, b.valor]).sort();
  const corrigirPara = (id: string, baixaId: string, valor: string, extra: Record<string, unknown> = {}) => agir(id, { acao: "corrigir_valor", baixaId, valor, motivo: "Banco creditou outro valor", ...extra });
  const baixaDe = async (id: string, valor: string) => (await ver(id)).baixas!.find((b) => b.tipo === "recebimento" && !b.estornada && b.valor === valor)!.id;

  it.each([["desconto", "desconto"], ["imposto_retido", "imposto retido"]] as const)("correção para mais depois do restante como %s é 409 e nada muda; para menos reabre o saldo e a soma fecha", async (tipo, nome) => {
    const id = await parcialDe();
    await agir(id, quitar("600.00", tipo));
    const recebimento = await baixaDe(id, "400.00");
    const mensagem = `Esta cobrança teve R$ 600,00 de ${nome} no restante: estorne o ${nome} antes de corrigir para mais.`;
    for (const valor of ["500.00", "1000.00"]) {
      await expect(corrigirPara(id, recebimento, valor), valor).rejects.toMatchObject({ codigo: "CONFLITO_ESTADO", message: expect.stringMatching(new RegExp(mensagem.replace("R$ ", "R\\$\\s"))) });
    }
    expect(await ver(id)).toMatchObject({ etapa: "recebida", valor: "1000.00", valorRecebido: "400.00", saldoEmAberto: "0.00" });
    expect((await ver(id)).baixas).toHaveLength(2);
    await corrigirPara(id, recebimento, "300.00", { diferenca: FALTA });
    expect(await ver(id)).toMatchObject({ etapa: "enviada", valor: "1000.00", valorRecebido: "300.00", saldoEmAberto: "100.00", liquidadoEm: null });
    expect(await vivas(id)).toEqual([[tipo, "600.00"], ["recebimento", "300.00"]].sort());
    // Voltar até fechar o cobrado não passa dele: aceita.
    await corrigirPara(id, await baixaDe(id, "300.00"), "400.00");
    expect(await ver(id)).toMatchObject({ etapa: "recebida", valorRecebido: "400.00", saldoEmAberto: "0.00" });
  }, PRAZO_MS);

  it("com vários recebimentos, a correção para mais também é recusada; sem desconto no restante, juros seguem valendo", async () => {
    const id = await parcialDe("1000.00", "300.00");
    await agir(id, receber("100.00", { diferenca: FALTA, saldoEsperado: "700.00" }));
    await agir(id, quitar("600.00"));
    await expect(corrigirPara(id, await baixaDe(id, "100.00"), "100.01")).rejects.toMatchObject({ codigo: "CONFLITO_ESTADO", message: expect.stringContaining("antes de corrigir para mais") });
    expect(await vivas(id)).toEqual([["desconto", "600.00"], ["recebimento", "100.00"], ["recebimento", "300.00"]]);
    const semDesconto = await enviada("1000.00");
    await agir(semDesconto, receber("1000.00"));
    await corrigirPara(semDesconto, await baixaDe(semDesconto, "1000.00"), "1035.00");
    expect(await ver(semDesconto)).toMatchObject({ etapa: "recebida", valorRecebido: "1035.00", saldoEmAberto: "0.00" });
  }, PRAZO_MS);

  it("Conciliação: corrigir para o valor do extrato, acima do que sobrou do desconto no restante, é recusado", async () => {
    const id = await enviada("1000.00");
    await agir(id, receber("377.00", { recebidoEm: "2033-10-10", diferenca: FALTA, saldoEsperado: "1000.00" }));
    await agir(id, quitar("623.00"));
    await linhaDoExtrato("2033-10-10", "387.00");
    const painel = await como("conciliacao", () => conciliacao.painel({ empresa: "waze", de: "2033-10-09", ate: "2033-10-11" }));
    const par = painel.valorDiferente.find((p) => p.lancamento.id === id)!;
    expect(par.lancamento.esperado).toBe("377.00");
    await expect(corrigirPara(id, par.lancamento.baixaId!, "387.00")).rejects.toMatchObject({ codigo: "CONFLITO_ESTADO", message: expect.stringContaining("de desconto no restante") });
    expect(await vivas(id)).toEqual([["desconto", "623.00"], ["recebimento", "377.00"]]);
  }, PRAZO_MS);

  it("o desconto no restante segue o último recebimento: a correção herda a posição; estornado ele, passa ao anterior", async () => {
    const obra = (await root.obra.create({ data: { companyId: "waze", nome: `${marca} Obra da posição`, clientId: ids.cliente }, select: { id: true } })).id;
    const id = await enviada("1000.00", { obraId: obra });
    const as = (minuto: number) => new Date(AGORA.getTime() + minuto * 60_000);
    await agir(id, receber("400.00", { recebidoEm: "2034-03-02", diferenca: FALTA, saldoEsperado: "1000.00" }), "gerente", as(1));
    await agir(id, receber("100.00", { recebidoEm: "2034-03-04", contaCorrenteId: ids.contaB, diferenca: FALTA, saldoEsperado: "600.00" }), "gerente", as(2));
    await agir(id, quitar("500.00"), "gerente", as(3));
    const descontoPorConta = async () => Promise.all([ids.contaA, ids.contaB].map(async (conta) => {
      const p = parametrosDoRelatorio(definicaoDoRelatorioSchema.parse({ modelo: "categorias", filtros: { projeto: [obra], conta: [conta] }, periodo: { de: "2034-03-01", ate: "2034-03-31" } }) as DefinicaoDoRelatorio, "2034-03-28");
      const exportado = await como("gerente", () => new PrismaRelatoriosExportacaoRepository(app).lancamentos(p, 100));
      return exportado.linhas.filter((l) => l.parte === "desconto").reduce((t, l) => t.add(l.valor), new Prisma.Decimal(0)).toFixed(2);
    }));
    expect(await descontoPorConta()).toEqual(["0.00", "500.00"]);
    await agir(id, { acao: "corrigir_valor", baixaId: await baixaDe(id, "400.00"), valor: "300.00", motivo: "x", diferenca: FALTA }, "gerente", as(4));
    expect((await ver(id)).contaCorrente?.id).toBe(ids.contaB);
    expect(await descontoPorConta()).toEqual(["0.00", "500.00"]);
    // Corrigido o de B, ele continua o último: a posição é a dele, não a da correção do de A.
    await agir(id, { acao: "corrigir_valor", baixaId: await baixaDe(id, "100.00"), valor: "90.00", motivo: "x", diferenca: FALTA }, "gerente", as(5));
    await agir(id, { acao: "corrigir_valor", baixaId: await baixaDe(id, "300.00"), valor: "310.00", motivo: "x", diferenca: FALTA }, "gerente", as(6));
    expect((await ver(id)).contaCorrente?.id).toBe(ids.contaB);
    await agir(id, { acao: "estornar_baixa", baixaId: await baixaDe(id, "90.00"), motivo: "x" }, "gerente", as(7));
    expect((await ver(id)).contaCorrente?.id).toBe(ids.contaA);
    expect(await descontoPorConta()).toEqual(["500.00", "0.00"]);
  }, PRAZO_MS);

  it.each([["desconto", "desconto"], ["imposto_retido", "imposto retido"]] as const)("corrigir o cobrado abaixo do %s, sem recebimento ativo, não diz que a cobrança já recebeu", async (tipo, nome) => {
    const id = await parcialDe();
    await agir(id, quitar("600.00", tipo));
    await agir(id, { acao: "estornar_baixa", baixaId: await baixaDe(id, "400.00"), motivo: "x" });
    await root.lancamento.update({ where: { id }, data: { etapa: "gerada" } });
    const recusa = await agir(id, { acao: "corrigir_valor", valor: "500.00", motivo: "x" }).catch((e: Error) => e.message);
    expect(recusa).toMatch(new RegExp(`Esta cobrança já tem R\\$\\s600,00 de ${nome}: o valor novo tem de ser maior\\.`));
  }, PRAZO_MS);

  it("conciliar os sugeridos não troca o recebimento que a tela mostrava por outro da mesma cobrança", async () => {
    const id = await enviada("1330.00");
    await agir(id, receber("1330.00", { recebidoEm: "2033-11-10" }));
    await linhaDoExtrato("2033-11-10", "1330.00");
    const dia = { empresa: "waze" as const, de: "2033-11-09", ate: "2033-11-11" };
    const vistos = (await como("conciliacao", () => conciliacao.painel(dia))).sugeridos
      .map((p) => ({ movimentoId: p.movimento.id, lancamentoId: p.lancamento.id, baixaId: p.lancamento.baixaId! }));
    expect(vistos).toHaveLength(1);
    await agir(id, { acao: "estornar_baixa", baixaId: vistos[0]!.baixaId, motivo: "x" });
    await agir(id, receber("1330.00", { recebidoEm: "2033-11-10", saldoEsperado: "1330.00" }));
    const resultado = await como("conciliacao", () => conciliacao.conciliarSugeridos(dia, pessoas.conciliacao.principal, AGORA, vistos));
    expect(resultado).toEqual({ conciliados: 0, deFora: [{ movimentoId: vistos[0]!.movimentoId, lancamentoId: id, motivo: "lancamento_mudou" }] });
    expect((await ver(id)).etapa).toBe("recebida");
  }, PRAZO_MS);

  it.each([["desconto", "desconto"], ["imposto_retido", "imposto retido"]] as const)("com %s no restante, um recebimento novo acima do saldo é 409 e nada muda; até o saldo entra", async (tipo, nome) => {
    const id = await parcialDe();
    await agir(id, quitar("600.00", tipo));
    await agir(id, { acao: "estornar_baixa", baixaId: await baixaDe(id, "400.00"), motivo: "x" });
    const mensagem = `de ${nome} no restante: estorne o ${nome} antes de receber a mais.`;
    for (const extra of [{}, { diferenca: FALTA }]) {
      await expect(agir(id, receber("500.00", { saldoEsperado: "400.00", ...extra }), "membro")).rejects.toMatchObject({ codigo: "CONFLITO_ESTADO", message: expect.stringContaining(mensagem) });
    }
    expect(await vivas(id)).toEqual([[tipo, "600.00"]]);
    await agir(id, receber("400.00", { saldoEsperado: "400.00" }), "membro");
    expect(await ver(id)).toMatchObject({ etapa: "recebida", valorRecebido: "400.00", saldoEmAberto: "0.00" });
  }, PRAZO_MS);

  it("corrigir o cobrado com recebimento e desconto no restante separa o recebido do desconto", async () => {
    const id = await parcialDe();
    await agir(id, quitar("600.00"));
    await agir(id, { acao: "estornar_baixa", baixaId: await baixaDe(id, "400.00"), motivo: "x" });
    await agir(id, receber("100.00", { diferenca: FALTA, saldoEsperado: "400.00" }));
    await root.lancamento.update({ where: { id }, data: { etapa: "gerada" } });
    const recusa = await agir(id, { acao: "corrigir_valor", valor: "700.00", motivo: "x" }).catch((e: Error) => e.message);
    expect(recusa).toMatch(/^Esta cobrança já recebeu R\$\s100,00 e teve R\$\s600,00 de desconto: o valor novo tem de ser maior\.$/);
  }, PRAZO_MS);

  // ------------------------------------------------------------ achados da revisão do Financeiro (brief 15)

  const ativas = async (id: string) => (await ver(id)).baixas!.filter((b) => !b.estornada);
  const doPainel = (dia: string) => como("conciliacao", () => conciliacao.painel({ empresa: "waze", de: dia, ate: dia }));
  /** Os lançamentos que a tela tem para montar o par desta cobrança fora dos sugeridos. */
  const ladosDe = (p: Awaited<ReturnType<typeof doPainel>>, id: string) => [...p.semExtrato, ...p.lancamentosCandidatos!].filter((l) => l.id === id).map((l) => [l.baixaId, l.valor]).sort();

  it("conciliação: cada recebimento da cobrança é um candidato próprio; o usado na sugestão não volta como o de outro valor", async () => {
    const id = await enviada("1000.00");
    await agir(id, receber("400.00", { recebidoEm: "2032-04-10", diferenca: FALTA, saldoEsperado: "1000.00" }));
    await agir(id, receber("300.00", { recebidoEm: "2032-04-10", diferenca: FALTA, saldoEsperado: "600.00" }));
    const [a, b] = [await baixaDe(id, "400.00"), await baixaDe(id, "300.00")];
    const linha = await linhaDoExtrato("2032-04-10", "299.00");
    // As duas baixas livres da mesma cobrança aparecem as duas, cada uma com o valor dela.
    const livres = await doPainel("2032-04-10");
    expect(livres.semLancamento.find((m) => m.id === linha)!.deOutroValor!.sort()).toEqual([a, b].sort());
    expect(ladosDe(livres, id)).toEqual([[a, "400.00"], [b, "300.00"]].sort());
    // Com a linha de 400, A é a sugestão e sobra só B para a de 299.
    const sugerida = await linhaDoExtrato("2032-04-10", "400.00");
    // Outra linha sem valor igual: sem ela, B e a de 299 seriam o par de valor diferente.
    await linhaDoExtrato("2032-04-10", "298.00");
    const painel = await doPainel("2032-04-10");
    expect(painel.sugeridos.map((p) => [p.movimento.id, p.lancamento.baixaId])).toEqual([[sugerida, a]]);
    expect(painel.semLancamento.find((m) => m.id === linha)!.deOutroValor).toEqual([b]);
    expect(ladosDe(painel, id)).toEqual([[b, "300.00"]]);
  }, PRAZO_MS);

  it("conciliação: lançamentos possíveis de mesmo valor também saem um por recebimento", async () => {
    const id = await enviada("1000.00");
    for (const saldo of ["1000.00", "700.00"]) await agir(id, receber("300.00", { recebidoEm: "2032-05-10", diferenca: FALTA, saldoEsperado: saldo }));
    const linha = await linhaDoExtrato("2032-05-10", "300.00");
    const painel = await doPainel("2032-05-10");
    expect(painel.semLancamento.find((m) => m.id === linha)!.candidatos!.sort()).toEqual((await ativas(id)).map((b) => b.id).sort());
  }, PRAZO_MS);

  it("parcial corrigida pela conciliação muda só o recebimento: o cobrado fica, o resto continua a receber e desfazer volta", async () => {
    const obra = (await root.obra.create({ data: { companyId: "waze", nome: `${marca} Obra do centavo`, clientId: ids.cliente }, select: { id: true } })).id;
    const id = await enviada("1000.00", { obraId: obra });
    await agir(id, receber("300.00", { recebidoEm: "2034-03-07", diferenca: FALTA, saldoEsperado: "1000.00" }));
    const antes = await medir(obra);
    const linha = await linhaDoExtrato("2034-03-07", "301.00");
    const velha = await baixaDe(id, "300.00");
    // Os motivos que apagariam o saldo aberto são recusados pela API, e nada muda.
    for (const diferenca of [{ tipo: "erro_de_digitacao" }, { tipo: "desconto", motivo: "Acordo" }, { tipo: "imposto_retido", motivo: "ISS" }]) {
      for (const valor of ["301.00", "299.00"]) {
        await expect(corrigirPara(id, velha, valor, { diferenca }), `${diferenca.tipo} ${valor}`).rejects.toMatchObject({ codigo: "REQUISICAO_INVALIDA", detalhes: [{ campo: "diferenca", problema: expect.stringContaining("o restante continua a receber") }] });
      }
    }
    expect((await ver(id)).baixas).toHaveLength(1);

    // A janela corrige sem dizer diferença, com o recebimento que mostrava, e concilia o novo.
    const corrigida = await como("gerente", async () => {
      await financeiro.executarAcao(id, acaoDoLancamentoSchema.parse({ acao: "corrigir_valor", baixaId: velha, valor: "301.00", motivo: "Valor errado", saldoEsperado: "700.00" }), pessoas.gerente.principal, papel("gerente"), AGORA);
      return financeiro.obter(id, papel("gerente"), AGORA);
    });
    expect(corrigida).toMatchObject({ etapa: "enviada", valor: "1000.00", valorRecebido: "301.00", saldoEmAberto: "699.00", liquidadoEm: null });
    const nova = corrigida.baixas!.find((b) => !b.estornada)!;
    expect(nova).toMatchObject({ valor: "301.00", corrigeId: velha });
    await expect(conciliar(linha, id, velha)).rejects.toMatchObject({ codigo: "CONFLITO_ESTADO", message: MUDOU });
    await conciliar(linha, id, nova.id);
    expect(await ver(id)).toMatchObject({ etapa: "enviada", saldoEmAberto: "699.00" });

    const mudanca = async () => {
      const agora = await medir(obra);
      return Object.fromEntries(Object.entries(agora).map(([k, v]) => [k, new Prisma.Decimal(v).sub(antes[k as keyof typeof antes]).toFixed(2)]).filter(([, v]) => v !== "0.00"));
    };
    expect(await mudanca()).toEqual({ aReceber: "-1.00", doCliente: "-1.00", listaAberto: "-1.00", quadroAberto: "-1.00", centroAReceber: "-1.00", dashPrevisto: "-1.00", centroRecebido: "1.00", contaA: "1.00", dashRecebido: "1.00" });
    const filtros = { projeto: [obra] };
    const periodo = { de: "2034-03-01", ate: "2034-03-31" };
    expect((await relatorio({ modelo: "categorias", filtros, periodo })).exportado).toEqual({ entrada: "301.00", desconto: "0.00", retido: "0.00" });
    expect((await relatorio({ modelo: "abertas", filtros, periodo })).entradas).toMatchObject({ total: "699.00", emAberto: "699.00" });

    // Desfazer a conciliação e voltar ao valor anterior devolve tudo ao centavo.
    await como("conciliacao", () => conciliacao.desfazer(linha, "Linha trocada", pessoas.conciliacao.principal, AGORA));
    await corrigirPara(id, nova.id, "300.00");
    expect(await ver(id)).toMatchObject({ etapa: "enviada", valor: "1000.00", valorRecebido: "300.00", saldoEmAberto: "700.00" });
    expect(await mudanca()).toEqual({});
    expect((await relatorio({ modelo: "abertas", filtros, periodo })).entradas).toMatchObject({ total: "700.00" });
  }, PRAZO_MS);

  it("parcial no par automático: o painel diz o saldo em aberto, e corrigir não quita", async () => {
    const id = await enviada("1000.00");
    await agir(id, receber("300.00", { recebidoEm: "2032-06-10", diferenca: FALTA, saldoEsperado: "1000.00" }));
    await linhaDoExtrato("2032-06-10", "299.99");
    const par = (await doPainel("2032-06-10")).valorDiferente.find((p) => p.lancamento.id === id)!;
    expect(par.lancamento).toMatchObject({ esperado: "1000.00", saldoEmAberto: "700.00" });
    await corrigirPara(id, par.lancamento.baixaId!, "299.99", { diferenca: FALTA });
    expect(await ver(id)).toMatchObject({ etapa: "enviada", valor: "1000.00", valorRecebido: "299.99", saldoEmAberto: "700.01" });
    // O que chega a cobrir o saldo inteiro é dinheiro que entrou: aí quita.
    await corrigirPara(id, await baixaDe(id, "299.99"), "1000.00");
    expect(await ver(id)).toMatchObject({ etapa: "recebida", valor: "1000.00", valorRecebido: "1000.00", saldoEmAberto: "0.00" });
    // Recebida por inteiro, o erro de digitação continua acertando o cobrado.
    await corrigirPara(id, await baixaDe(id, "1000.00"), "999.99", { diferenca: { tipo: "erro_de_digitacao" } });
    expect(await ver(id)).toMatchObject({ etapa: "recebida", valor: "999.99", valorRecebido: "999.99" });
  }, PRAZO_MS);

  it("parcial com desconto registrado junto do recebimento: a correção mantém o desconto e o resto em aberto", async () => {
    const id = await enviada("1000.00");
    await agir(id, receber("400.00", { diferenca: FALTA, saldoEsperado: "1000.00" }));
    await agir(id, receber("500.00", { diferenca: { tipo: "desconto", motivo: "Acordo" }, saldoEsperado: "600.00" }));
    await agir(id, { acao: "estornar_baixa", baixaId: await baixaDe(id, "400.00"), motivo: "x" });
    expect(await ver(id)).toMatchObject({ etapa: "enviada", saldoEmAberto: "400.00" });
    await corrigirPara(id, await baixaDe(id, "500.00"), "501.00");
    expect(await ver(id)).toMatchObject({ etapa: "enviada", valor: "1000.00", valorRecebido: "501.00", saldoEmAberto: "399.00" });
    expect(await vivas(id)).toEqual([["desconto", "100.00"], ["recebimento", "501.00"]]);
    expect((await ativas(id)).find((b) => b.tipo === "desconto")!.motivo).toBe("Acordo");
    await expect(corrigirPara(id, await baixaDe(id, "501.00"), "900.01")).rejects.toMatchObject({ codigo: "CONFLITO_ESTADO", message: expect.stringContaining("de desconto") });
    await corrigirPara(id, await baixaDe(id, "501.00"), "900.00");
    expect(await ver(id)).toMatchObject({ etapa: "recebida", valorRecebido: "900.00", saldoEmAberto: "0.00" });
  }, PRAZO_MS);

  // ------------------------------------------------------------ brief 16: corrigir sem apagar o imposto retido nem o desconto

  /** 1.000 = 900 recebidos + 100 abatidos: junto do recebimento, ou depois, no restante. */
  const comAbatimento = async (tipo: "imposto_retido" | "desconto", como_: "junto" | "no restante", extra: Partial<Prisma.LancamentoUncheckedCreateInput> = {}) => {
    const id = await enviada("1000.00", extra);
    const diferenca = { tipo, motivo: "ISS" };
    if (como_ === "junto") await agir(id, receber("900.00", { diferenca, saldoEsperado: "1000.00" }));
    else {
      await agir(id, receber("900.00", { diferenca: FALTA, saldoEsperado: "1000.00" }));
      await agir(id, { acao: "quitar_restante", diferenca, saldoEsperado: "100.00" });
    }
    return id;
  };
  const recebimentoAtivo = async (id: string) => (await ver(id)).baixas!.find((b) => b.tipo === "recebimento" && !b.estornada)!.id;
  const retrato = async (id: string, obra: string) => {
    const l = await ver(id);
    const filtros = { projeto: [obra] };
    const rel = await relatorio({ modelo: "categorias", filtros, periodo: { de: "2034-03-01", ate: "2034-03-31" } });
    return {
      lancamento: { etapa: l.etapa, valor: l.valor, recebido: l.valorRecebido, saldo: l.saldoEmAberto, baixas: await vivas(id) },
      relatorio: rel.exportado,
      totais: await medir(obra),
    };
  };
  const somar = (totais: Record<string, string>, delta: string, chaves: string[]) =>
    Object.fromEntries(Object.entries(totais).map(([k, v]) => [k, chaves.includes(k) ? new Prisma.Decimal(v).add(delta).toFixed(2) : v]));
  /** O que muda quando entra um real a mais ou a menos numa cobrança quitada. */
  const DO_DINHEIRO = ["caixa", "contaA", "dashRecebido", "centroRecebido", "listaPagos", "quadroPago"];

  const CORRECOES = [
    { nome: "901 como valor errado", valor: "901.00", motivo: "Valor errado", diferenca: { tipo: "erro_de_digitacao" }, cobrado: "1001.00", desconto: null, delta: "1.00", volta: { tipo: "erro_de_digitacao" } },
    { nome: "901 como juros ou multa", valor: "901.00", motivo: "Juros ou multa", diferenca: { tipo: "juros" }, cobrado: "1000.00", desconto: null, delta: "1.00", volta: undefined },
    { nome: "899 como valor errado", valor: "899.00", motivo: "Valor errado", diferenca: { tipo: "erro_de_digitacao" }, cobrado: "999.00", desconto: null, delta: "-1.00", volta: { tipo: "erro_de_digitacao" } },
    { nome: "899 como desconto", valor: "899.00", motivo: "Desconto", diferenca: { tipo: "desconto", motivo: "Desconto" }, cobrado: "1000.00", desconto: "1.00", delta: "-1.00", volta: { tipo: "erro_de_digitacao" } },
  ] as const;
  const ABATIMENTOS = [["imposto_retido", "junto"], ["imposto_retido", "no restante"], ["desconto", "junto"], ["desconto", "no restante"]] as const;

  it.each(ABATIMENTOS.flatMap(([tipo, onde]) => CORRECOES.map((c) => [tipo, onde, c.nome, c] as const)))(
    "com %s %s, corrigir para %s trata só a diferença; voltar devolve os números originais", async (tipo, onde, _nome, c) => {
      const obra = (await root.obra.create({ data: { companyId: "waze", nome: `${marca} Obra ${randomUUID()}`, clientId: ids.cliente }, select: { id: true } })).id;
      const id = await comAbatimento(tipo, onde, { obraId: obra });
      const antes = await retrato(id, obra);
      await corrigirPara(id, await recebimentoAtivo(id), c.valor, { motivo: c.motivo, diferenca: c.diferenca });
      const esperadas = [[tipo, "100.00"], ["recebimento", c.valor], ...(c.desconto ? [["desconto", c.desconto]] : [])].sort();
      const depois = await retrato(id, obra);
      expect(depois.lancamento).toEqual({ etapa: "recebida", valor: c.cobrado, recebido: c.valor, saldo: "0.00", baixas: esperadas });
      expect((await ativas(id)).find((b) => b.tipo === tipo && b.valor === "100.00")!.motivo).toBe("ISS");
      const desconto = new Prisma.Decimal(tipo === "desconto" ? "100" : "0").add(c.desconto ?? "0").toFixed(2);
      expect(depois.relatorio).toEqual({ entrada: c.valor, desconto, retido: tipo === "imposto_retido" ? "100.00" : "0.00" });
      // Nada a receber muda (nem na ficha do cliente, que soma o saldo em aberto); o dinheiro muda só a diferença.
      expect(depois.totais).toEqual(somar(antes.totais, c.delta, DO_DINHEIRO));
      await corrigirPara(id, await recebimentoAtivo(id), "900.00", { motivo: "Valor errado", ...(c.volta ? { diferenca: c.volta } : {}) });
      expect(await retrato(id, obra)).toEqual(antes);
    }, PRAZO_MS);

  it("com imposto retido, desconto e juros não aparecem do nada: sem o motivo certo a API recusa e nada muda", async () => {
    for (const onde of ["junto", "no restante"] as const) {
      const id = await comAbatimento("imposto_retido", onde);
      const baixa = await recebimentoAtivo(id);
      await expect(corrigirPara(id, baixa, "899.00"), onde).rejects.toMatchObject({ codigo: "REQUISICAO_INVALIDA", detalhes: [{ campo: "valor" }] });
      await expect(corrigirPara(id, baixa, "899.00", { diferenca: { tipo: "juros" } }), onde).rejects.toMatchObject({ codigo: "REQUISICAO_INVALIDA" });
      await expect(corrigirPara(id, baixa, "901.00", { diferenca: { tipo: "desconto", motivo: "x" } }), onde).rejects.toMatchObject({ codigo: "REQUISICAO_INVALIDA", detalhes: [{ campo: "diferenca" }] });
      expect(await vivas(id)).toEqual([["imposto_retido", "100.00"], ["recebimento", "900.00"]]);
    }
    // Sem o motivo na API, o a mais depois de um abatimento no restante continua recusado; junto, é juros.
    const restante = await comAbatimento("imposto_retido", "no restante");
    await expect(corrigirPara(restante, await recebimentoAtivo(restante), "901.00")).rejects.toMatchObject({ codigo: "CONFLITO_ESTADO", message: expect.stringContaining("antes de corrigir para mais") });
    const junto = await comAbatimento("imposto_retido", "junto");
    await corrigirPara(junto, await recebimentoAtivo(junto), "901.00", { motivo: "Outro" });
    expect(await ver(junto)).toMatchObject({ etapa: "recebida", valor: "1000.00", valorRecebido: "901.00" });
    expect(await vivas(junto)).toEqual([["imposto_retido", "100.00"], ["recebimento", "901.00"]]);
  }, PRAZO_MS);

  it("centavos: correções em sequência (desconto, juros, valor errado) voltam ao original", async () => {
    const id = await comAbatimento("imposto_retido", "junto");
    const corrigir = async (valor: string, diferenca?: Record<string, unknown>) => corrigirPara(id, await recebimentoAtivo(id), valor, diferenca ? { diferenca } : {});
    await corrigir("899.99", { tipo: "desconto", motivo: "Desconto" });
    expect(await vivas(id)).toEqual([["desconto", "0.01"], ["imposto_retido", "100.00"], ["recebimento", "899.99"]]);
    // O desconto da correção anterior sai; o que passa do cobrado é juros.
    await corrigir("900.01", { tipo: "juros" });
    expect(await vivas(id)).toEqual([["imposto_retido", "100.00"], ["recebimento", "900.01"]]);
    await corrigir("900.02", { tipo: "erro_de_digitacao" });
    expect(await ver(id)).toMatchObject({ valor: "1000.01", valorRecebido: "900.02" });
    await corrigir("899.99", { tipo: "erro_de_digitacao" });
    expect(await ver(id)).toMatchObject({ valor: "999.99", valorRecebido: "899.99" });
    await corrigir("900.00", { tipo: "erro_de_digitacao" });
    expect(await ver(id)).toMatchObject({ etapa: "recebida", valor: "1000.00", valorRecebido: "900.00", saldoEmAberto: "0.00" });
    expect(await vivas(id)).toEqual([["imposto_retido", "100.00"], ["recebimento", "900.00"]]);
  }, PRAZO_MS);

  it("Conciliação: o painel diz quanto a cobrança espera e que há abatimento; corrige 901 sem apagar o ISS", async () => {
    const id = await enviada("1000.00");
    await agir(id, receber("900.00", { recebidoEm: "2032-07-10", diferenca: { tipo: "imposto_retido", motivo: "ISS" }, saldoEsperado: "1000.00" }));
    await linhaDoExtrato("2032-07-10", "901.00");
    const par = (await doPainel("2032-07-10")).valorDiferente.find((p) => p.lancamento.id === id)!;
    expect(par.lancamento).toMatchObject({ valor: "900.00", esperado: "900.00", comAbatimento: true, saldoEmAberto: "0.00" });
    await corrigirPara(id, par.lancamento.baixaId!, "901.00", { diferenca: { tipo: "juros" }, saldoEsperado: par.lancamento.saldoEmAberto });
    await conciliar(par.movimento.id, id, await recebimentoAtivo(id));
    expect(await ver(id)).toMatchObject({ etapa: "conciliada", valor: "1000.00", valorRecebido: "901.00" });
    expect(await vivas(id)).toEqual([["imposto_retido", "100.00"], ["recebimento", "901.00"]]);
  }, PRAZO_MS);

  it("sem retenção, o painel e a correção seguem os números de antes", async () => {
    const id = await enviada("1000.00");
    await agir(id, receber("1000.00", { recebidoEm: "2032-08-10" }));
    await linhaDoExtrato("2032-08-10", "1001.00");
    const par = (await doPainel("2032-08-10")).valorDiferente.find((p) => p.lancamento.id === id)!;
    expect(par.lancamento).toMatchObject({ esperado: "1000.00", comAbatimento: false });
    await corrigirPara(id, par.lancamento.baixaId!, "1001.00");
    expect(await ver(id)).toMatchObject({ valor: "1000.00", valorRecebido: "1001.00" });
    await corrigirPara(id, await recebimentoAtivo(id), "990.00", { diferenca: { tipo: "erro_de_digitacao" } });
    expect(await ver(id)).toMatchObject({ valor: "990.00", valorRecebido: "990.00" });
  }, PRAZO_MS);

  it("a tela velha não corrige: saldo mudado, cobrança reaberta ou sem o saldo visto é 409 e nada muda", async () => {
    const id = await enviada("1000.00");
    await agir(id, receber("300.00", { diferenca: FALTA, saldoEsperado: "1000.00" }));
    const vista = await recebimentoAtivo(id);
    await agir(id, receber("700.00", { saldoEsperado: "700.00" }));
    const correcao = { acao: "corrigir_valor", baixaId: vista, valor: "301.00", motivo: "Valor errado" };
    const atualize = (campo: string) => ({ codigo: "CONFLITO_ESTADO", message: expect.stringContaining("atualize a página"), detalhes: [{ campo }] });
    await expect(executar(id, { ...correcao, saldoEsperado: "700.00" })).rejects.toMatchObject(atualize("saldoEsperado"));
    await expect(executar(id, correcao)).rejects.toMatchObject(atualize("saldoEsperado"));
    expect(await ver(id)).toMatchObject({ valorRecebido: "1000.00", saldoEmAberto: "0.00" });
    // Viu quitada e, no meio tempo, alguém reabriu.
    await agir(id, { acao: "estornar_baixa", baixaId: await baixaDe(id, "700.00"), motivo: "Cheque devolvido" });
    await expect(executar(id, { ...correcao, saldoEsperado: "0.00" })).rejects.toMatchObject(atualize("saldoEsperado"));
    // Também sem dizer o recebimento: não vira correção do cobrado.
    await expect(executar(id, { acao: "corrigir_valor", valor: "301.00", motivo: "x", saldoEsperado: "0.00" })).rejects.toMatchObject(atualize("saldoEsperado"));
    expect(await ver(id)).toMatchObject({ valor: "1000.00", valorRecebido: "300.00", saldoEmAberto: "700.00" });
  }, PRAZO_MS);

  // ------------------------------------------------------------ brief 18: o abatimento que uma correção criou

  const ISS = { tipo: "imposto_retido", motivo: "ISS" };
  const ACORDO = { tipo: "desconto", motivo: "Acordo" };
  const corrigirUnico = async (id: string, valor: string, diferenca?: Record<string, unknown>) =>
    corrigirPara(id, await recebimentoAtivo(id), valor, diferenca ? { diferenca } : {});
  /** Cobrado, recebido, saldo, retido e desconto ativos da cobrança. */
  const somasDe = async (id: string) => {
    const l = await ver(id);
    const soma = (tipo: string) => l.baixas!.filter((b) => !b.estornada && b.tipo === tipo).reduce((t, b) => t.add(b.valor), new Prisma.Decimal(0)).toFixed(2);
    return { etapa: l.etapa, cobrado: l.valor, recebido: l.valorRecebido, saldo: l.saldoEmAberto, iss: soma("imposto_retido"), desconto: soma("desconto") };
  };
  const ERRADO = { tipo: "erro_de_digitacao" };
  const JUROS = { tipo: "juros" };
  const quitadaCom = async (...correcoes: [string, Record<string, unknown>][]) => {
    const id = await enviada("1000.00");
    await agir(id, receber("1000.00"));
    for (const [valor, diferenca] of correcoes) await corrigirUnico(id, valor, diferenca);
    return id;
  };
  const antigaAMenor = async () => {
    const id = await enviada("1000.00", { etapa: "recebida", recebidoEm: diaDeManaus("2034-03-10"), recebimentoRegistradoEm: AGORA, valorRecebido: 900, recebidoAMenorLegado: true });
    await corrigirUnico(id, "900.00", ISS);
    return id;
  };
  const TABELA: { nome: string; antes: () => Promise<string>; valor: string; diferenca: Record<string, unknown>; depois: { cobrado: string; iss: string; desconto: string } }[] = [
    { nome: "900 + ISS de correção, 901 errado", antes: () => quitadaCom(["900.00", ISS]), valor: "901.00", diferenca: ERRADO, depois: { cobrado: "1001.00", iss: "100.00", desconto: "0.00" } },
    { nome: "900 + ISS classificado (antiga a menor), 901 juros", antes: antigaAMenor, valor: "901.00", diferenca: JUROS, depois: { cobrado: "1000.00", iss: "100.00", desconto: "0.00" } },
    { nome: "900 + desconto de correção, 901 errado", antes: () => quitadaCom(["900.00", ACORDO]), valor: "901.00", diferenca: ERRADO, depois: { cobrado: "1000.00", iss: "0.00", desconto: "99.00" } },
    { nome: "900 + desconto de correção, 1.001 juros", antes: () => quitadaCom(["900.00", ACORDO]), valor: "1001.00", diferenca: JUROS, depois: { cobrado: "1000.00", iss: "0.00", desconto: "0.00" } },
    { nome: "890 + ISS + desconto 10 de correção, 889 errado", antes: () => quitadaCom(["900.00", ISS], ["890.00", ACORDO]), valor: "889.00", diferenca: ERRADO, depois: { cobrado: "999.00", iss: "100.00", desconto: "10.00" } },
    { nome: "899 + ISS + desconto 1 de correção, 900 errado", antes: () => quitadaCom(["900.00", ISS], ["899.00", ACORDO]), valor: "900.00", diferenca: ERRADO, depois: { cobrado: "1000.00", iss: "100.00", desconto: "0.00" } },
  ];

  it.each(TABELA.map((c) => [c.nome, c] as const))("brief 18: %s", async (_nome, c) => {
    const id = await c.antes();
    await corrigirUnico(id, c.valor, c.diferenca);
    expect(await somasDe(id)).toEqual({ etapa: "recebida", recebido: c.valor, saldo: "0.00", ...c.depois });
  }, PRAZO_MS);

  it("brief 18: o imposto retido de correção também fica quando o valor cai, e o desconto se soma", async () => {
    const id = await quitadaCom(["900.00", ISS]);
    await corrigirUnico(id, "895.00", ACORDO);
    expect(await somasDe(id)).toMatchObject({ cobrado: "1000.00", recebido: "895.00", iss: "100.00", desconto: "5.00" });
    await corrigirUnico(id, "894.00", ERRADO);
    expect(await somasDe(id)).toMatchObject({ cobrado: "999.00", recebido: "894.00", iss: "100.00", desconto: "5.00" });
  }, PRAZO_MS);

  it("brief 18: a alta consome o desconto de correção do outro recebimento, e não o registrado", async () => {
    const id = await enviada("1000.00");
    await agir(id, receber("500.00", { diferenca: FALTA, saldoEsperado: "1000.00" }));
    await agir(id, receber("500.00", { saldoEsperado: "500.00" }));
    const [a, b] = (await ver(id)).baixas!.filter((x) => x.tipo === "recebimento").map((x) => x.id).reverse() as [string, string];
    await corrigirPara(id, a, "400.00", { diferenca: ACORDO });
    await corrigirPara(id, b, "600.00", { diferenca: ERRADO });
    expect(await somasDe(id)).toEqual({ etapa: "recebida", cobrado: "1000.00", recebido: "1000.00", saldo: "0.00", iss: "0.00", desconto: "0.00" });

    const registrado = await enviada("1000.00");
    await agir(registrado, receber("900.00", { diferenca: ACORDO, saldoEsperado: "1000.00" }));
    await corrigirUnico(registrado, "890.00", ACORDO);
    await corrigirUnico(registrado, "920.00", ERRADO);
    expect(await somasDe(registrado)).toMatchObject({ cobrado: "1020.00", recebido: "920.00", desconto: "100.00" });
  }, PRAZO_MS);

  it("brief 18: a alta que só abate o desconto não é juros, e o painel diz até onde", async () => {
    const id = await enviada("1000.00");
    await agir(id, receber("1000.00", { recebidoEm: "2032-09-10" }));
    await corrigirUnico(id, "900.00", ACORDO);
    await linhaDoExtrato("2032-09-10", "950.00");
    const par = (await doPainel("2032-09-10")).valorDiferente.find((p) => p.lancamento.id === id)!;
    expect(par.lancamento).toMatchObject({ valor: "900.00", esperado: "900.00", comAbatimento: true, jurosAcimaDe: "1000.00" });
    for (const valor of ["950.00", "1000.00"]) {
      await expect(corrigirUnico(id, valor, JUROS), valor).rejects.toMatchObject({ codigo: "REQUISICAO_INVALIDA", detalhes: [{ campo: "diferenca" }] });
    }
    expect(await somasDe(id)).toMatchObject({ recebido: "900.00", desconto: "100.00" });
    // Sem diferença ("Outro" e a edição do lançamento) só consome.
    await corrigirUnico(id, "950.00");
    expect(await somasDe(id)).toMatchObject({ cobrado: "1000.00", recebido: "950.00", desconto: "50.00", saldo: "0.00" });
  }, PRAZO_MS);

  it("brief 18: a quitada exige dizer o recebimento, e duas correções juntas não passam", async () => {
    const id = await quitadaCom();
    const baixaId = await recebimentoAtivo(id);
    const base = { acao: "corrigir_valor", motivo: "Valor errado", saldoEsperado: "0.00", diferenca: ERRADO };
    const sem = await Promise.allSettled([executar(id, { ...base, valor: "990.00" }), executar(id, { ...base, valor: "980.00" })]);
    for (const r of sem) expect(r).toMatchObject({ status: "rejected", reason: { codigo: "CONFLITO_ESTADO", detalhes: [{ campo: "baixaId" }] } });
    expect(await somasDe(id)).toMatchObject({ cobrado: "1000.00", recebido: "1000.00" });
    const com = await Promise.allSettled([executar(id, { ...base, baixaId, valor: "990.00" }), executar(id, { ...base, baixaId, valor: "980.00" })]);
    expect(com.map((r) => r.status).sort()).toEqual(["fulfilled", "rejected"]);
    expect((com.find((r) => r.status === "rejected") as PromiseRejectedResult).reason).toMatchObject({ codigo: "CONFLITO_ESTADO" });
  }, PRAZO_MS);

  it("brief 18: sorteio com semente fixa; cobrado = recebido sem juros + retido + desconto + saldo, e as somas batem em toda parte", async () => {
    let semente = 18_231_226;
    const sortear = (n: number) => { semente = (Math.imul(semente, 1_664_525) + 1_013_904_223) >>> 0; return Math.floor((semente / 4_294_967_296) * n); };
    const de = <T>(itens: readonly T[]) => itens[sortear(itens.length)]!;
    const obra = (await root.obra.create({ data: { companyId: "waze", nome: `${marca} Obra ${randomUUID()}`, clientId: ids.cliente }, select: { id: true } })).id;
    const antes = await medir(obra);
    const reais = (centavos: number) => (centavos / 100).toFixed(2);
    const totais = { recebido: 0, desconto: 0, retido: 0 };
    let aceitas = 0;
    let recusadas = 0;
    const PARTIDAS = ["inteiro", "juros", "desconto junto", "iss junto", "iss no restante", "desconto no restante", "dois recebimentos"] as const;
    for (const partida of [...PARTIDAS, ...PARTIDAS]) {
      const id = await enviada("1000.00", { obraId: obra });
      // O modelo à parte, em centavos.
      const m = { cobrado: 100_000, retido: 0, registrado: 0, criado: 0, restante: false };
      if (partida === "inteiro") await agir(id, receber("1000.00"));
      else if (partida === "juros") await agir(id, receber("1012.34"));
      else if (partida === "dois recebimentos") {
        await agir(id, receber("400.00", { diferenca: FALTA, saldoEsperado: "1000.00" }));
        await agir(id, receber("600.00", { saldoEsperado: "600.00" }));
      } else {
        const diferenca = partida.startsWith("iss") ? ISS : ACORDO;
        if (partida.startsWith("iss")) m.retido = 10_000; else m.registrado = 10_000;
        if (partida.endsWith("junto")) await agir(id, receber("900.00", { diferenca, saldoEsperado: "1000.00" }));
        else {
          m.restante = true;
          await agir(id, receber("900.00", { diferenca: FALTA, saldoEsperado: "1000.00" }));
          await agir(id, { acao: "quitar_restante", diferenca, saldoEsperado: "100.00" });
        }
      }
      for (let passo = 0; passo < 6; passo += 1) {
        const ativos = (await ver(id)).baixas!.filter((b) => b.tipo === "recebimento" && !b.estornada);
        const alvo = de(ativos);
        const a = Math.round(Number(alvo.valor) * 100);
        const total = ativos.reduce((t, b) => t + Math.round(Number(b.valor) * 100), 0);
        const d = de([-1, 1]) * de([1, 100, 1_000, 5_000, 10_000, 12_345]);
        const v = a + d;
        if (v <= 0) continue;
        const principal = m.cobrado - m.retido - m.registrado - m.criado;
        const novoTotal = total + d;
        const abatimento = m.retido + m.registrado + m.criado > 0;
        const motivo = de(["errado", "desconto", "juros", "outro"] as const);
        const diferenca = motivo === "errado" ? ERRADO : motivo === "desconto" ? ACORDO : motivo === "juros" ? JUROS : undefined;
        const depois = { ...m };
        let aceita: boolean;
        if (novoTotal < principal) {
          aceita = motivo === "errado" || motivo === "desconto";
          if (motivo === "errado") depois.cobrado -= principal - novoTotal;
          else depois.criado += principal - novoTotal;
        } else {
          const alta = Math.max(0, novoTotal - Math.max(total, principal));
          const consome = Math.min(alta, m.criado);
          const sobra = alta - consome;
          depois.criado -= consome;
          if (!abatimento) aceita = motivo === "outro" || (motivo === "juros" && novoTotal > principal);
          else if (motivo === "errado") { aceita = true; depois.cobrado += sobra; }
          else if (motivo === "juros") aceita = novoTotal > principal && !(alta > 0 && sobra === 0);
          else aceita = motivo === "outro" && !(m.restante && sobra > 0);
        }
        const onde = `${partida} passo ${passo}: ${reais(a)} -> ${reais(v)} ${motivo} ${JSON.stringify(m)}`;
        const correcao = corrigirPara(id, alvo.id, reais(v), diferenca ? { diferenca } : {});
        if (aceita) { await correcao; Object.assign(m, depois); aceitas += 1; } else { await expect(correcao, onde).rejects.toMatchObject({ codigo: expect.any(String) }); recusadas += 1; }
        const recebido = aceita ? novoTotal : total;
        const semJuros = Math.min(recebido, m.cobrado - m.retido - m.registrado - m.criado);
        const s = await somasDe(id);
        expect(s, onde).toEqual({ etapa: "recebida", cobrado: reais(m.cobrado), recebido: reais(recebido), saldo: "0.00", iss: reais(m.retido), desconto: reais(m.registrado + m.criado) });
        expect(reais(semJuros + m.retido + m.registrado + m.criado), onde).toBe(s.cobrado);
      }
      totais.recebido += Math.round(Number((await ver(id)).valorRecebido) * 100);
      totais.desconto += m.registrado + m.criado;
      totais.retido += m.retido;
    }
    // O sorteio tem de ter passado pelos dois lados.
    expect(aceitas).toBeGreaterThan(30);
    expect(recusadas).toBeGreaterThan(8);
    const depois = await medir(obra);
    const mudou = Object.fromEntries(Object.entries(depois).map(([k, v]) => [k, new Prisma.Decimal(v).sub(antes[k as keyof typeof antes]).toFixed(2)]));
    const zeros = Object.fromEntries(Object.keys(mudou).map((k) => [k, "0.00"]));
    const recebido = reais(totais.recebido);
    expect(mudou).toEqual({ ...zeros, ...Object.fromEntries(["caixa", "contaA", "dashRecebido", "centroRecebido", "listaPagos", "quadroPago"].map((k) => [k, recebido])) });
    const rel = await relatorio({ modelo: "categorias", filtros: { projeto: [obra] }, periodo: { de: "2034-03-01", ate: "2034-03-31" } });
    expect(rel.exportado).toEqual({ entrada: recebido, desconto: reais(totais.desconto), retido: reais(totais.retido) });
    expect(rel.entradas).toMatchObject({ total: recebido, desconto: reais(totais.desconto), impostoRetido: reais(totais.retido) });
  }, 400_000);

  // ------------------------------------------------------------ o mesmo total em toda parte

  it("Lançamentos, Visão geral, Dashboard, Centro de custo, contas e Relatórios dão o mesmo recebido e o mesmo saldo", async () => {
    const antes = await medir();
    const noProjeto = { obraId: ids.obra };
    const [parcial, desconto, retida, juros] = [await enviada("1000.00", noProjeto), await enviada("1000.00", noProjeto), await enviada("1000.00", noProjeto), await enviada("1000.00", noProjeto)];
    await agir(parcial, receber("300.00", { recebidoEm: "2034-02-15", diferenca: FALTA, saldoEsperado: "1000.00" }));
    await agir(parcial, receber("100.00", { recebidoEm: "2034-03-05", contaCorrenteId: ids.contaB, diferenca: FALTA, saldoEsperado: "700.00" }));
    await agir(desconto, receber("900.00", { diferenca: { tipo: "desconto", motivo: "Acordo" }, saldoEsperado: "1000.00" }));
    await agir(retida, receber("950.00", { diferenca: { tipo: "imposto_retido", motivo: "ISS" }, saldoEsperado: "1000.00" }));
    await agir(juros, receber("1010.00"));
    const depois = await medir();
    const mudou = Object.fromEntries(Object.entries(depois).map(([k, v]) => [k, new Prisma.Decimal(v).sub(antes[k as keyof typeof antes]).toFixed(2)]));
    // Recebido ao todo: 300 + 100 + 900 + 950 + 1010 = 3260. Em aberto: 600.
    expect(mudou).toEqual({
      aReceber: "600.00", doCliente: "600.00", listaAberto: "600.00", quadroAberto: "600.00", centroAReceber: "600.00", dashPrevisto: "600.00",
      centroRecebido: "3260.00", contaA: "3160.00", contaB: "100.00", dashRecebido: "2960.00",
      // O caixa projetado: tudo o que entrou nas contas mais o que falta. O quitado da lista não traz a parcial, que está em aberto.
      caixa: "3860.00", listaPagos: "2860.00", quadroPago: "2860.00",
    });

    const filtros = { projeto: [ids.obra] };
    const marco = { de: "2034-03-01", ate: "2034-03-31" };
    // Realizado: cada recebimento no mês dele; o de fevereiro fica em fevereiro.
    const realizado = await relatorio({ modelo: "categorias", filtros, periodo: marco });
    expect(realizado.entradas).toMatchObject({ total: "2960.00", realizado: "2960.00", emAberto: "0.00", desconto: "100.00", impostoRetido: "50.00" });
    expect(realizado.exportado).toEqual({ entrada: "2960.00", desconto: "100.00", retido: "50.00" });
    expect((await relatorio({ modelo: "categorias", filtros, periodo: { de: "2034-02-01", ate: "2034-02-28" } })).entradas.total).toBe("300.00");
    // Por conta: o recebimento da conta B é só o dela.
    expect((await relatorio({ modelo: "categorias", filtros: { ...filtros, conta: [ids.contaB] }, periodo: marco })).entradas.total).toBe("100.00");
    // Vencimento: o recebido e o que falta, juntos.
    const vencimento = await relatorio({ modelo: "categorias", filtros: { ...filtros, base: "vencimento" }, periodo: marco });
    expect(vencimento.entradas).toMatchObject({ total: "3860.00", realizado: "3260.00", emAberto: "600.00", desconto: "100.00", impostoRetido: "50.00" });
    // Contas em aberto: o saldo.
    const abertas = await relatorio({ modelo: "abertas", filtros, periodo: marco });
    expect(abertas.entradas).toMatchObject({ total: "600.00", emAberto: "600.00", desconto: "0.00", impostoRetido: "0.00" });
  }, PRAZO_MS);
});
