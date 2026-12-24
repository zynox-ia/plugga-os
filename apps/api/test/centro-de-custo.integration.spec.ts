import { randomBytes, randomUUID } from "node:crypto";

import { Prisma } from "@prisma/client";
import {
  LIMITE_DA_LISTA_DO_CENTRO_DE_CUSTO,
  listarProjetosDoCentroRespostaSchema,
  projetoDoCentroRespostaSchema,
  vencimentosDoClienteRespostaSchema,
  type ListarProjetosDoCentroQuery,
  type ListarProjetosDoCentroResposta,
  type ProjetoDoCentroResumo,
} from "@plugga/shared";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { NaoEncontrado } from "../src/common/errors/dominio.js";
import { CentroDeCustoPdf } from "../src/financeiro/centro-de-custo-exportacao.pdf.js";
import { CentroDeCustoExportacaoService } from "../src/financeiro/centro-de-custo-exportacao.service.js";
import { CentroDeCustoService } from "../src/financeiro/centro-de-custo.service.js";
import { PrismaCentroDeCustoRepository } from "../src/financeiro/prisma-centro-de-custo.repository.js";
import { contextoBanco } from "../src/prisma/contexto-banco.js";
import { PrismaService } from "../src/prisma/prisma.service.js";
import { assertSafeTestDatabaseUrl } from "./safe-test-environment";

/**
 * O Centro de custo por projeto (PLU-362, F4) contra o Postgres. A lista e a ficha são lidas no login real da
 * aplicação (sem ser dono nem BYPASSRLS), pela sessão de quem só tem a tela Centro de custo: o que ela vê é o que
 * a decisão B1 promete (entradas e saídas do projeto, sem Contas a pagar/receber). O mesmo serviço pelo
 * administrador do banco serve de conferência, e as somas são conferidas de novo, em JavaScript, contra as linhas.
 *
 *     pnpm --filter @plugga/api test:financeiro
 */
const HABILITADO = process.env.RUN_FINANCEIRO_INTEGRATION_TESTS === "true";
const PRAZO_MS = 90_000;
const AGORA = new Date("2037-04-02T14:00:00Z");
const diaDeManaus = (dia: string) => new Date(`${dia}T04:00:00Z`);

describe.skipIf(!HABILITADO)("centro de custo no Postgres", () => {
  const prisma = new PrismaService();
  const marca = `cc-${randomUUID().slice(0, 8)}`;
  const login = `${marca.replace(/-/g, "_")}_app`;
  const sessoes = { admin: randomBytes(32).toString("hex"), tela: randomBytes(32).toString("hex"), pagar: randomBytes(32).toString("hex"), crm: randomBytes(32).toString("hex") };
  const pessoas = { admin: "", tela: "", pagar: "", crm: "" };
  let restrito: PrismaService;
  const servicoDoAdmin = new CentroDeCustoService(new PrismaCentroDeCustoRepository(prisma), () => AGORA);
  let servicoDoLogin: CentroDeCustoService;
  const como = <T>(quem: keyof typeof sessoes, fazer: () => Promise<T>) => contextoBanco.run({ sessionHash: sessoes[quem], agentHash: undefined }, fazer);
  /** O que a pessoa com só a tela vê, pelo login real da aplicação. */
  const lista = (query: ListarProjetosDoCentroQuery = {}, quem: keyof typeof sessoes = "tela") =>
    como(quem, () => servicoDoLogin.listar({ busca: marca, ...query }));
  const ficha = (id: string, quem: keyof typeof sessoes = "tela") => como(quem, () => servicoDoLogin.obter(id));

  const ids = {
    clienteAlfa: "", clienteBeta: "", fornecedor: "", contaPlugga: "", contaWaze: "", responsavel: "",
    categoriaMaterial: "", categoriaPessoal: "", receita: "", item: "", itemSemCusto: "",
    p1: "", p2: "", p3: "", p4: "", p5: "", pedidoComConta: "", pedidoDoEstoque: "", pedidoSemConta: "", pedidoCancelado: "",
  };
  const codigos = { entrada: "", saida: "", pedido: "", item: "" };
  const nomeDoProjeto = (nome: string) => `${marca} ${nome}`;

  const lancar = (dados: Partial<Prisma.LancamentoUncheckedCreateInput> & Pick<Prisma.LancamentoUncheckedCreateInput, "tipo" | "valor" | "descricao">) =>
    prisma.lancamento.create({
      data: {
        companyId: "plugga", vencimento: diaDeManaus("2037-03-20"), etapa: "aberta", origem: "avulsa", fornecedorId: dados.tipo === "saida" ? ids.fornecedor : null,
        clientId: dados.tipo === "entrada" ? ids.clienteAlfa : null, ...dados,
      },
      select: { id: true, numero: true },
    });
  const saidaPaga = (descricao: string, valor: string, obraId: string, extra: Partial<Prisma.LancamentoUncheckedCreateInput> = {}) =>
    lancar({
      tipo: "saida", descricao: `${marca} ${descricao}`, valor, obraId, etapa: "paga", categoriaId: ids.categoriaMaterial, contaCorrenteId: ids.contaPlugga, forma: "pix",
      aprovadoEm: AGORA, pagoEm: diaDeManaus("2037-03-25"), pagamentoRegistradoEm: AGORA, ...extra,
    });
  const saidaAberta = (descricao: string, valor: string, obraId: string, extra: Partial<Prisma.LancamentoUncheckedCreateInput> = {}) =>
    lancar({ tipo: "saida", descricao: `${marca} ${descricao}`, valor, obraId, etapa: "aberta", ...extra });
  const entradaRecebida = (descricao: string, valor: string, recebido: string, obraId: string, extra: Partial<Prisma.LancamentoUncheckedCreateInput> = {}) =>
    lancar({
      tipo: "entrada", descricao: `${marca} ${descricao}`, valor, obraId, etapa: "recebida", origem: "cobranca_manual", categoriaId: ids.receita, contaCorrenteId: ids.contaPlugga,
      competencia: "2037-02", recebidoEm: diaDeManaus("2037-03-28"), valorRecebido: recebido, recebimentoRegistradoEm: AGORA, recebidoAMenorLegado: Number(recebido) < Number(valor), ...extra,
    });
  const entradaAReceber = (descricao: string, valor: string, obraId: string, extra: Partial<Prisma.LancamentoUncheckedCreateInput> = {}) =>
    lancar({ tipo: "entrada", descricao: `${marca} ${descricao}`, valor, obraId, etapa: "gerada", origem: "cobranca_manual", categoriaId: ids.receita, competencia: "2037-03", ...extra });
  const cancelada = { canceladoEm: AGORA, cancelamentoMotivo: "teste" };

  /** O orçamento é do gerente da Engenharia (gatilho): entra por um UPDATE na sessão do administrador. */
  const obra = async (nome: string, { orcamento, ...extra }: Partial<Prisma.ObraUncheckedCreateInput> = {}) => {
    const { id } = await prisma.obra.create({ data: { companyId: "plugga", nome: nomeDoProjeto(nome), ...extra }, select: { id: true } });
    if (orcamento) await como("admin", () => prisma.comContexto((tx) => tx.obra.update({ where: { id }, data: { orcamento } })));
    return id;
  };
  const marcos = async (obraId: string, feitos: number, total: number) => {
    for (let ordem = 1; ordem <= total; ordem++) {
      await prisma.marcoDeObra.create({ data: { obraId, ordem, nome: `${marca} marco ${ordem}`, previstoEm: diaDeManaus("2037-05-01"), ...(ordem <= feitos ? { feitoEm: diaDeManaus("2037-03-01") } : {}) } });
    }
  };
  const pedido = (titulo: string, obraId: string, extra: Partial<Prisma.PedidoDeCompraUncheckedCreateInput> = {}) =>
    prisma.pedidoDeCompra.create({
      data: { companyId: "plugga", titulo: `${marca} ${titulo}`, destino: "obra", obraId, solicitanteId: pessoas.admin, prazoEntregaDesejado: diaDeManaus("2037-04-10"), ...extra },
      select: { id: true, numero: true },
    });
  const saidaDoEstoque = (itemId: string, obraId: string, quantidade: string, custo: string | null, data = "2037-03-15") =>
    prisma.movimentacaoDeEstoque.create({
      data: { itemId, tipo: "saida", data: diaDeManaus(data), quantidade, custoMedioNoMomento: custo, destino: "obra", obraId, saldoDepois: "100", registradaPorId: pessoas.admin, registradaEm: AGORA },
      select: { id: true },
    });

  /** A conferência independente: as somas do projeto, em JavaScript, direto das linhas do banco. */
  const conferir = async (obraId: string) => {
    const [lancamentos, saidasDoEstoque] = await Promise.all([
      prisma.lancamento.findMany({ where: { obraId, canceladoEm: null } }),
      prisma.movimentacaoDeEstoque.findMany({ where: { obraId, tipo: "saida" } }),
    ]);
    const soma = (valores: Prisma.Decimal[]) => valores.reduce((t, v) => t.add(v), new Prisma.Decimal(0));
    const recebido = soma(lancamentos.filter((l) => l.tipo === "entrada" && l.recebidoEm).map((l) => l.valorRecebido ?? l.valor));
    const aReceber = soma(lancamentos.filter((l) => l.tipo === "entrada" && !l.recebidoEm).map((l) => l.valor));
    const pago = soma(lancamentos.filter((l) => l.tipo === "saida" && l.pagoEm).map((l) => l.valor));
    const aPagar = soma(lancamentos.filter((l) => l.tipo === "saida" && !l.pagoEm).map((l) => l.valor));
    const material = soma(saidasDoEstoque.map((m) => m.quantidade.mul(m.custoMedioNoMomento ?? 0).toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP)));
    return { recebido: recebido.toFixed(2), aReceber: aReceber.toFixed(2), pago: pago.toFixed(2), aPagar: aPagar.toFixed(2), material: material.toFixed(2), gasto: pago.add(material).toFixed(2), resultado: recebido.sub(pago).sub(material).toFixed(2) };
  };
  const item = (r: ListarProjetosDoCentroResposta, id: string): ProjetoDoCentroResumo => {
    const achado = r.itens.find((p) => p.id === id);
    if (!achado) throw new Error(`projeto ${id} fora da lista`);
    return achado;
  };
  const idsDe = (r: ListarProjetosDoCentroResposta) => r.itens.map((p) => p.id).sort();

  beforeAll(async () => {
    assertSafeTestDatabaseUrl(process.env.DATABASE_URL!, process.env.CI === "true", process.env.PLUGGA_TEST_DB_PORT);
    await prisma.$connect();
    for (const id of ["plugga", "waze"]) await prisma.company.upsert({ where: { id }, create: { id, name: id }, update: {} });
    const papelAdmin = await prisma.role.upsert({ where: { key: "admin" }, create: { key: "admin", name: "Admin" }, update: {} });
    const perfis = { admin: null, tela: ["financeiro", ["financeiro.centro-de-custo"]], pagar: ["financeiro", ["financeiro.pagar"]], crm: ["crm", ["crm.clientes"]] } as const;
    for (const quem of Object.keys(sessoes) as (keyof typeof sessoes)[]) {
      const perfil = perfis[quem];
      const pessoa = await prisma.user.create({ data: { email: `${marca}-${quem}@teste.local`, name: `${marca} ${quem}`, ...(perfil ? {} : { platformRoles: { create: { roleId: papelAdmin.id } } }) } });
      if (perfil) await prisma.userDepartamento.create({ data: { userId: pessoa.id, departamento: perfil[0], nivel: "membro", telas: [...perfil[1]] } });
      await prisma.session.create({ data: { userId: pessoa.id, tokenHash: sessoes[quem], expiresAt: new Date(Date.now() + 3_600_000), absoluteExpiresAt: new Date(Date.now() + 7_200_000) } });
      pessoas[quem] = pessoa.id;
    }
    // O login real da aplicação: sem ser dono, sem BYPASSRLS, no grupo de runtime.
    const senha = randomBytes(32).toString("hex");
    if (!/^cc_[a-f0-9]+_app$/.test(login)) throw new Error("Login de fixture inválido");
    await prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT set_config('plugga.test_role', ${login}, true)`;
      await tx.$executeRaw`SELECT set_config('plugga.test_password', ${senha}, true)`;
      await tx.$executeRawUnsafe(`DO $fixture$ BEGIN EXECUTE format('CREATE ROLE %I LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS PASSWORD %L', current_setting('plugga.test_role'), current_setting('plugga.test_password')); END $fixture$`);
    });
    await prisma.$executeRawUnsafe(`GRANT plugga_runtime TO "${login}"`);
    const url = new URL(process.env.DATABASE_URL!);
    url.username = login;
    url.password = senha;
    url.searchParams.set("connection_limit", "2");
    restrito = new PrismaService({ datasources: { db: { url: url.toString() } } });
    servicoDoLogin = new CentroDeCustoService(new PrismaCentroDeCustoRepository(restrito), () => AGORA);

    ids.clienteAlfa = (await prisma.client.create({ data: { name: `${marca} Cliente Alfa` } })).id;
    ids.clienteBeta = (await prisma.client.create({ data: { name: `${marca} Cliente Beta` } })).id;
    ids.responsavel = (await prisma.user.create({ data: { email: `${marca}-resp@teste.local`, name: `${marca} Responsável` } })).id;
    ids.fornecedor = (await prisma.fornecedor.create({ data: { nome: `${marca} Fornecedor`, categoria: "servico" } })).id;
    ids.contaPlugga = (await prisma.contaCorrente.create({ data: { companyId: "plugga", nome: `${marca} conta P` } })).id;
    ids.contaWaze = (await prisma.contaCorrente.create({ data: { companyId: "waze", nome: `${marca} conta W` } })).id;
    const nivel = String(10 + (parseInt(marca.slice(3), 16) % 80));
    const sufixo = String(parseInt(marca.slice(3), 16) % 100_000);
    const categoria = (codigo: string, nome: string, natureza: "material" | "pessoal" | "receita") =>
      prisma.categoriaFinanceira.create({
        data: { companyId: "plugga", codigo, nome: `${marca} ${nome}`, tipo: natureza === "receita" ? "receita" : "despesa", natureza, grupoNome: `${marca} grupo` },
        select: { id: true },
      }).then((c) => c.id);
    ids.categoriaMaterial = await categoria(`5.${nivel}.${sufixo}1`, "Material", "material");
    ids.categoriaPessoal = await categoria(`5.${nivel}.${sufixo}2`, "Mão de obra", "pessoal");
    ids.receita = await categoria(`4.${nivel}.${sufixo}1`, "Receita", "receita");
    codigos.item = `T${sufixo}`;
    ids.item = (await prisma.itemDeEstoque.create({ data: { companyId: "plugga", codigo: codigos.item, nome: `${marca} Cabo`, categoria: "outros", unidade: "m", custoMedio: "12.5" } })).id;
    ids.itemSemCusto = (await prisma.itemDeEstoque.create({ data: { companyId: "plugga", codigo: `T${sufixo}B`, nome: `${marca} Peça`, categoria: "outros", unidade: "un" } })).id;

    // P1: solar da Plugga com o Alfa, orçamento de 10.000, 1 de 3 marcos feitos (em andamento), com linhas de tudo.
    ids.p1 = await obra("Usina Alfa", { clientId: ids.clienteAlfa, tipo: "obra_solar", orcamento: "10000.00", responsavelId: ids.responsavel, inicioEm: diaDeManaus("2037-02-01"), entregaPrevistaEm: diaDeManaus("2037-08-01") });
    await marcos(ids.p1, 1, 3);
    // P2: manutenção da Waze com o Beta, todos os marcos feitos (concluído).
    ids.p2 = await obra("Manutenção Beta", { companyId: "waze", clientId: ids.clienteBeta, tipo: "manutencao" });
    await marcos(ids.p2, 2, 2);
    // P3: gestão de energia do Alfa, sem marcos (não iniciado), com uma entrada recebida.
    ids.p3 = await obra("Gestão Alfa", { clientId: ids.clienteAlfa, tipo: "gestao_de_energia" });
    // P4: interno, sem cliente, sem nada.
    ids.p4 = await obra("Interno", { tipo: "interno" });

    const entradaP1 = await entradaRecebida("recebida P1", "1000.00", "900.00", ids.p1);
    await entradaAReceber("a receber P1", "500.00", ids.p1);
    await entradaAReceber("cancelada P1", "9999.00", ids.p1, { competencia: "2037-04", ...cancelada });
    codigos.entrada = `CR-${String(entradaP1.numero).padStart(4, "0")}`;
    const saidaP1 = await saidaPaga("paga P1", "300.00", ids.p1);
    await saidaAberta("aberta P1", "200.00", ids.p1);
    await saidaPaga("mão de obra P1", "50.25", ids.p1, { categoriaId: ids.categoriaPessoal });
    await saidaAberta("cancelada P1", "777.00", ids.p1, { etapa: "aprovada", aprovadoEm: AGORA, ...cancelada });
    codigos.saida = `CP-${String(saidaP1.numero).padStart(4, "0")}`;

    // Compras do P1: uma com conta a pagar (150,00, a pagar), uma atendida pelo estoque, uma sem conta, uma cancelada.
    const comConta = await pedido("pedido com conta", ids.p1, { valorOrcado: "100.00", valorCotado: "140.00", valorFaturado: "150.00", etapa: "pagamento" });
    ids.pedidoComConta = comConta.id;
    codigos.pedido = `PC-${String(comConta.numero).padStart(4, "0")}`;
    const cotacao = await prisma.cotacaoDeCompra.create({ data: { pedidoId: comConta.id, fornecedorId: ids.fornecedor, valor: "140.00", arquivoChave: `${marca}/c`, arquivoNome: "c.pdf" } });
    await prisma.pedidoDeCompra.update({ where: { id: comConta.id }, data: { cotacaoSelecionadaId: cotacao.id } });
    await lancar({
      tipo: "saida", descricao: `${marca} conta do pedido`, valor: "150.00", obraId: ids.p1, etapa: "aprovada", origem: "pedido_de_compra", pedidoDeCompraId: comConta.id,
      aprovadoEm: AGORA, categoriaId: null,
    });
    ids.pedidoDoEstoque = (await pedido("pedido do estoque", ids.p1, { valorOrcado: "80.00", origemAtendimento: "estoque", etapa: "analise_estoque" })).id;
    ids.pedidoSemConta = (await pedido("pedido sem conta", ids.p1, { valorCotado: "60.00" })).id;
    ids.pedidoCancelado = (await pedido("pedido cancelado", ids.p1, { valorOrcado: "999.00", canceladoEm: AGORA, motivoCancelamento: "teste" })).id;

    // Material do P1: 10 m a 12,50 (125,00) e uma peça sem custo (0,00); uma saída para outro projeto e uma entrada não entram.
    await saidaDoEstoque(ids.item, ids.p1, "10", "12.5000");
    await saidaDoEstoque(ids.itemSemCusto, ids.p1, "3", null, "2037-03-16");
    await saidaDoEstoque(ids.item, ids.p3, "1", "12.5000");

    // P3: uma entrada recebida; P2 (Waze): uma saída paga; P5: inativo, com uma saída.
    await entradaRecebida("recebida P3", "200.00", "200.00", ids.p3, { competencia: "2037-01" });
    await saidaPaga("paga P2", "40.00", ids.p2, { companyId: "waze", contaCorrenteId: ids.contaWaze, categoriaId: null });
    ids.p5 = await obra("Inativo", { clientId: ids.clienteAlfa, tipo: "projeto" });
    await saidaPaga("paga P5", "5555.00", ids.p5);
    await prisma.obra.update({ where: { id: ids.p5 }, data: { ativa: false } });
    // Um lançamento sem projeto, do mesmo fornecedor: não pode aparecer em lugar nenhum do centro de custo.
    await saidaPaga("sem projeto", "31337.00", ids.p1, { obraId: null });
  }, PRAZO_MS);

  afterAll(async () => {
    await restrito?.$disconnect();
    await prisma.$transaction(async (tx) => {
      await tx.$executeRawUnsafe("SET LOCAL session_replication_role = replica");
      const obras = (await tx.obra.findMany({ where: { nome: { startsWith: marca } }, select: { id: true } })).map((o) => o.id);
      const pedidos = (await tx.pedidoDeCompra.findMany({ where: { titulo: { startsWith: marca } }, select: { id: true } })).map((p) => p.id);
      const itens = (await tx.itemDeEstoque.findMany({ where: { nome: { startsWith: marca } }, select: { id: true } })).map((i) => i.id);
      await tx.historicoDeNotaFiscal.deleteMany({ where: { notaFiscal: { numero: { startsWith: "98" } , fornecedor: { nome: { startsWith: marca } } } } });
      await tx.notaFiscal.deleteMany({ where: { numero: { startsWith: "98" }, fornecedor: { nome: { startsWith: marca } } } });
      await tx.historicoDeLancamento.deleteMany({ where: { lancamento: { descricao: { startsWith: marca } } } });
      await tx.baixaDoLancamento.deleteMany({ where: { lancamento: { descricao: { startsWith: marca } } } });
      await tx.lancamento.deleteMany({ where: { descricao: { startsWith: marca } } });
      await tx.movimentacaoDeEstoque.deleteMany({ where: { itemId: { in: itens } } });
      await tx.pedidoDeCompra.updateMany({ where: { id: { in: pedidos } }, data: { cotacaoSelecionadaId: null } });
      await tx.cotacaoDeCompra.deleteMany({ where: { pedidoId: { in: pedidos } } });
      await tx.pedidoDeCompra.deleteMany({ where: { id: { in: pedidos } } });
      await tx.marcoDeObra.deleteMany({ where: { obraId: { in: obras } } });
      await tx.obra.deleteMany({ where: { id: { in: obras } } });
      await tx.itemDeEstoque.deleteMany({ where: { id: { in: itens } } });
      await tx.categoriaFinanceira.deleteMany({ where: { nome: { startsWith: marca } } });
      // O grupo nasce com a categoria e não sai com ela: deixado aqui, ocuparia um código que outra suíte sorteia.
      await tx.grupoDeCategorias.deleteMany({ where: { nome: { startsWith: marca } } });
      await tx.contaCorrente.deleteMany({ where: { nome: { startsWith: marca } } });
      await tx.fornecedor.deleteMany({ where: { nome: { startsWith: marca } } });
      await tx.client.deleteMany({ where: { name: { startsWith: marca } } });
    });
    await prisma.session.deleteMany({ where: { tokenHash: { in: Object.values(sessoes) } } });
    await prisma.user.deleteMany({ where: { email: { startsWith: marca } } });
    await prisma.$executeRawUnsafe(`DROP ROLE IF EXISTS "${login}"`);
    await prisma.$disconnect();
  }, PRAZO_MS);

  it("a lista traz os projetos ativos do filtro, sem o inativo, e o resumo bate com as somas das linhas", async () => {
    const r = listarProjetosDoCentroRespostaSchema.parse(await lista());
    expect(idsDe(r)).toEqual([ids.p1, ids.p2, ids.p3, ids.p4].sort());
    expect(r.hoje).toBe("2037-04-02");
    expect(r.total).toBe(4);
    for (const id of [ids.p1, ids.p2, ids.p3, ids.p4]) {
      const esperado = await conferir(id);
      expect(item(r, id).resumo, id).toMatchObject(esperado);
    }
    // O P1, em números: o cancelado (9.999,00 e 777,00 e o pedido de 999,00) e o lançamento sem projeto ficam fora.
    expect(item(r, ids.p1).resumo).toEqual({
      recebido: "900.00", aReceber: "500.00", pago: "350.25", aPagar: "350.00", material: "125.00",
      gasto: "475.25", resultado: "424.75", resultadoPrevisto: "574.75", comprometido: "825.25",
      orcamentoConsumido: { percentual: 8, estourou: false },
    });
    expect(item(r, ids.p1).contagens).toEqual({ entradas: 2, saidas: 4, material: 2, compras: 3 });
    expect(item(r, ids.p4).resumo.gasto).toBe("0.00");
    expect(item(r, ids.p4).contagens).toEqual({ entradas: 0, saidas: 0, material: 0, compras: 0 });
  }, PRAZO_MS);

  it("os totais são a soma dos itens (e o P3 do Alfa soma o material de 12,50)", async () => {
    const r = await lista();
    const soma = (campo: "recebido" | "aReceber" | "gasto" | "aPagar" | "resultado") => r.itens.reduce((t, p) => t.add(p.resumo[campo]), new Prisma.Decimal(0)).toFixed(2);
    expect(r.totais).toEqual({
      recebido: soma("recebido"), aReceber: soma("aReceber"), gasto: soma("gasto"), aPagar: soma("aPagar"), resultado: soma("resultado"),
      acimaDoOrcamento: r.itens.filter((p) => p.resumo.orcamentoConsumido?.estourou).length,
    });
    expect(r.totais.recebido).toBe("1100.00");
    expect(item(r, ids.p3).resumo.material).toBe("12.50");
  }, PRAZO_MS);

  it("cabeçalho: classe e tipo pelo tipo da obra, cliente nulo no interno, responsável, início e situação pelos marcos", async () => {
    const r = await lista();
    expect(item(r, ids.p1)).toMatchObject({
      nome: nomeDoProjeto("Usina Alfa"), empresa: "plugga", classe: "fisico", tipo: "Energia solar", situacao: "em_andamento", inicio: "2037-02-01", orcamento: "10000.00",
      cliente: { id: ids.clienteAlfa, nome: `${marca} Cliente Alfa` }, responsavel: { id: ids.responsavel, nome: `${marca} Responsável` },
    });
    expect(item(r, ids.p2)).toMatchObject({ empresa: "waze", classe: "servico", tipo: "Operação e manutenção", situacao: "concluido", responsavel: null, inicio: null, orcamento: null });
    expect(item(r, ids.p3)).toMatchObject({ classe: "servico", tipo: "Gestão de energia", situacao: "nao_iniciado" });
    expect(item(r, ids.p4)).toMatchObject({ classe: "servico", tipo: "Interno", cliente: null, situacao: "nao_iniciado" });
    // Os clientes do filtro de cliente: quem tem projeto ativo (o Alfa e o Beta), por nome.
    const nossos = r.clientes.filter((c) => c.nome.startsWith(marca));
    expect(nossos.map((c) => c.nome)).toEqual([`${marca} Cliente Alfa`, `${marca} Cliente Beta`]);
  }, PRAZO_MS);

  it("filtra por empresa, cliente e situação (e pelos três juntos)", async () => {
    expect(idsDe(await lista({ empresa: "waze" }))).toEqual([ids.p2]);
    expect(idsDe(await lista({ empresa: "plugga" }))).toEqual([ids.p1, ids.p3, ids.p4].sort());
    expect(idsDe(await lista({ clienteId: ids.clienteAlfa }))).toEqual([ids.p1, ids.p3].sort());
    expect(idsDe(await lista({ clienteId: ids.clienteBeta }))).toEqual([ids.p2]);
    expect(idsDe(await lista({ situacao: "em_andamento" }))).toEqual([ids.p1]);
    expect(idsDe(await lista({ situacao: "concluido" }))).toEqual([ids.p2]);
    expect(idsDe(await lista({ situacao: "nao_iniciado" }))).toEqual([ids.p3, ids.p4].sort());
    expect(idsDe(await lista({ empresa: "plugga", clienteId: ids.clienteAlfa, situacao: "nao_iniciado" }))).toEqual([ids.p3]);
    // Os totais seguem o filtro; o total é o do filtro.
    const soWaze = await lista({ empresa: "waze" });
    expect(soWaze.total).toBe(1);
    expect(soWaze.totais).toMatchObject({ recebido: "0.00", gasto: "40.00", resultado: "-40.00" });
  }, PRAZO_MS);

  it("busca no servidor: nome, cliente, tipo (sem acento e sem caixa) e os códigos CR, CP, PC e EST", async () => {
    const achar = async (busca: string) => idsDe(await lista({ busca }));
    // A busca substitui a marca nas consultas abaixo: confere só os projetos desta suíte.
    const nossos = new Set([ids.p1, ids.p2, ids.p3, ids.p4]);
    const meus = async (busca: string) => (await achar(busca)).filter((id) => nossos.has(id));
    expect(await meus(`${marca} manutencao beta`)).toEqual([ids.p2]);
    expect(await meus(`${marca.toUpperCase()} USINA`)).toEqual([ids.p1]);
    expect(await meus(`${marca} cliente alfa`)).toEqual([ids.p1, ids.p3].sort());
    expect(await meus("energia solar")).toEqual([ids.p1]);
    expect(await meus("Gestão de Energia")).toEqual([ids.p3]);
    expect(await meus("gestao de energia")).toEqual([ids.p3]);
    expect(await meus("operacao e manutencao")).toEqual([ids.p2]);
    expect(await meus(codigos.entrada)).toEqual([ids.p1]);
    expect(await meus(codigos.entrada.toLowerCase())).toEqual([ids.p1]);
    expect(await meus(codigos.saida)).toEqual([ids.p1]);
    expect(await meus(codigos.pedido)).toEqual([ids.p1]);
    expect(await meus(codigos.item)).toEqual([ids.p1, ids.p3].sort());
    expect(await meus(`${marca} nada disso existe`)).toEqual([]);
    // Curingas do LIKE não casam por acidente.
    expect(await meus("%")).toEqual([]);
    expect(await meus("_")).toEqual([]);
  }, PRAZO_MS);

  it("teto de 300 com o total do filtro, e os totais somam o filtro inteiro, não só o que coube", async () => {
    const massa = `${marca}-massa`;
    await prisma.obra.createMany({ data: Array.from({ length: LIMITE_DA_LISTA_DO_CENTRO_DE_CUSTO + 1 }, (_, i) => ({ companyId: "plugga", nome: `${massa} ${String(i).padStart(3, "0")}` })) });
    const r = await como("tela", () => servicoDoLogin.listar({ busca: massa }));
    expect(r.itens).toHaveLength(LIMITE_DA_LISTA_DO_CENTRO_DE_CUSTO);
    expect(r.total).toBe(LIMITE_DA_LISTA_DO_CENTRO_DE_CUSTO + 1);
    expect(r.itens[0]!.nome).toBe(`${massa} 000`);
    expect(r.totais.gasto).toBe("0.00");
  }, PRAZO_MS);

  it("a ficha: as quatro abas com o cancelado visível mas fora da soma, e o resumo igual ao da lista", async () => {
    const lis = await lista();
    for (const id of [ids.p1, ids.p2, ids.p3, ids.p4]) {
      const f = projetoDoCentroRespostaSchema.parse(await ficha(id));
      const { ativo, entradas, saidas, material, compras, ...cabecalhoEResumo } = f.projeto;
      expect(ativo, id).toBe(true);
      expect(cabecalhoEResumo, id).toEqual(item(lis, id));
      expect(f.projeto.contagens).toEqual({
        entradas: entradas.filter((e) => e.situacao !== "cancelada").length, saidas: saidas.filter((s) => s.situacao !== "cancelada").length, material: material.length, compras: compras.length,
      });
    }
    const f = (await ficha(ids.p1)).projeto;
    expect(f.entradas.map((e) => [e.situacao, e.valor]).sort()).toEqual([["a_receber", "500.00"], ["cancelada", "9999.00"], ["recebida", "900.00"]]);
    expect(f.entradas.map((e) => e.cobrado).sort()).toEqual(["1000.00", "500.00", "9999.00"]);
    const recebida = f.entradas.find((e) => e.situacao === "recebida")!;
    expect(recebida).toMatchObject({ codigo: codigos.entrada, recebidaEm: "2037-03-28", vencimento: "2037-03-20" });
    expect(f.saidas.map((s) => [s.situacao, s.valor]).sort()).toEqual([["a_pagar", "150.00"], ["a_pagar", "200.00"], ["cancelada", "777.00"], ["paga", "300.00"], ["paga", "50.25"]]);
    // O lançamento sem projeto, de 31.337,00, não aparece em nenhuma aba.
    expect([...f.saidas, ...f.entradas].some((l) => l.valor === "31337.00")).toBe(false);
  }, PRAZO_MS);

  it("as saídas levam o fornecedor, a categoria, o grupo pela natureza e a origem (pedido ou avulsa)", async () => {
    const saidas = (await ficha(ids.p1)).projeto.saidas;
    const por = (descricao: string) => saidas.find((s) => s.descricao === `${marca} ${descricao}`)!;
    expect(por("paga P1")).toMatchObject({ codigo: codigos.saida, favorecido: `${marca} Fornecedor`, grupo: "material", categoria: { id: ids.categoriaMaterial, nome: `${marca} Material` }, pagaEm: "2037-03-25", origem: { tipo: "avulsa" } });
    expect(por("mão de obra P1")).toMatchObject({ grupo: "mao_de_obra" });
    expect(por("aberta P1")).toMatchObject({ grupo: "a_classificar", categoria: null, situacao: "a_pagar", pagaEm: null });
    expect(por("conta do pedido")).toMatchObject({ grupo: "a_classificar", origem: { tipo: "pedido_de_compra", codigo: codigos.pedido } });
  }, PRAZO_MS);

  it("o material sai pelo custo médio da saída; sem custo vale 0; a saída de outro projeto e o pedido não entram", async () => {
    const f = (await ficha(ids.p1)).projeto;
    expect(f.material.map((m) => [m.item, m.quantidade, m.unidade, m.custoUnitario, m.valor, m.data, m.registradaPor]).sort()).toEqual([
      [codigos.item, "10", "m", "12.5", "125.00", "2037-03-15", `${marca} admin`],
      [`${codigos.item}B`, "3", "un", "0", "0.00", "2037-03-16", `${marca} admin`],
    ]);
    // Mudar o custo médio do item depois da saída não muda o que ela custou.
    await prisma.itemDeEstoque.update({ where: { id: ids.item }, data: { custoMedio: "99.0000" } });
    expect((await ficha(ids.p1)).projeto.resumo.material).toBe("125.00");
  }, PRAZO_MS);

  it("o pedido de compra não soma de novo: só a conta soma, e o pedido diz onde está o custo", async () => {
    const f = (await ficha(ids.p1)).projeto;
    expect(f.compras.map((c) => c.titulo.replace(`${marca} `, ""))).toEqual(["pedido sem conta", "pedido do estoque", "pedido com conta"]);
    const por = (titulo: string) => f.compras.find((c) => c.titulo === `${marca} ${titulo}`)!;
    expect(por("pedido com conta")).toMatchObject({
      codigo: codigos.pedido, valor: "150.00", fornecedor: `${marca} Fornecedor`, etapa: "pagamento",
      custo: { tipo: "conta", codigo: expect.stringMatching(/^CP-\d{4,}$/) },
    });
    expect(por("pedido do estoque")).toMatchObject({ valor: "80.00", custo: { tipo: "estoque" }, fornecedor: null });
    expect(por("pedido sem conta")).toMatchObject({ valor: "60.00", custo: { tipo: "ainda_sem_conta" } });
    expect(f.compras.some((c) => c.titulo.includes("cancelado"))).toBe(false);
    // O a pagar do P1 é 200,00 + 150,00 (a conta do pedido): 150 + 80 + 60 dos pedidos não somam nada a mais.
    expect(f.resumo.aPagar).toBe("350.00");
    expect(f.resumo.comprometido).toBe("825.25");
  }, PRAZO_MS);

  it("o pedido cancelado não aparece: a busca não acha o projeto pelo código dele e os nomes não trazem o fornecedor dele; o lançamento cancelado segue visível", async () => {
    const comCancelado = await obra("Só com pedido cancelado");
    const comVivo = await obra("Com pedido vivo");
    const comVinculo = async (titulo: string, obraId: string, extra: Partial<Prisma.PedidoDeCompraUncheckedCreateInput>) => {
      const p = await pedido(titulo, obraId, extra);
      const cotacao = await prisma.cotacaoDeCompra.create({ data: { pedidoId: p.id, fornecedorId: ids.fornecedor, valor: "10.00", arquivoChave: `${marca}/n-${titulo}`, arquivoNome: "n.pdf" } });
      await prisma.pedidoDeCompra.update({ where: { id: p.id }, data: { cotacaoSelecionadaId: cotacao.id } });
      return { ...p, codigo: `PC-${String(p.numero).padStart(4, "0")}` };
    };
    const cancelado = await comVinculo("cancelado do projeto", comCancelado, { canceladoEm: AGORA, motivoCancelamento: "teste" });
    const vivo = await comVinculo("vivo do projeto", comVivo, {});
    // Busca: o código do pedido cancelado não acha o projeto; o do vivo acha.
    expect(idsDe(await lista({ busca: cancelado.codigo }))).not.toContain(comCancelado);
    expect(idsDe(await lista({ busca: vivo.codigo }))).toContain(comVivo);
    // Pelo nome o projeto segue na lista (ele existe; só o pedido cancelado não o justifica).
    expect(idsDe(await lista({ busca: nomeDoProjeto("Só com pedido cancelado") }))).toContain(comCancelado);
    // Nomes: o fornecedor vencedor de pedido cancelado não vai à tela; o do pedido vivo, sim.
    const doPedido = (obraId: string) => como("tela", () => restrito.comContexto((tx) => tx.$queryRaw<{ tipo: string; id: string }[]>`SELECT tipo, id FROM plugga_security.nomes_do_centro_de_custo(${obraId}::uuid)`));
    expect((await doPedido(comCancelado)).filter((n) => n.tipo === "fornecedor_do_pedido")).toEqual([]);
    expect((await doPedido(comVivo)).filter((n) => n.tipo === "fornecedor_do_pedido").map((n) => n.id)).toEqual([vivo.id]);
    // O lançamento cancelado continua como estava: a ficha o mostra (e fora da soma).
    await saidaAberta("cancelada do projeto do pedido", "5.00", comVivo, { etapa: "aprovada", aprovadoEm: AGORA, ...cancelada });
    expect((await ficha(comVivo)).projeto.saidas.map((s) => s.situacao)).toEqual(["cancelada"]);
  }, PRAZO_MS);

  it("detalhe: projeto inexistente é 404; a ficha vale para o inativo (só a lista o esconde)", async () => {
    await expect(ficha(randomUUID())).rejects.toBeInstanceOf(NaoEncontrado);
    const inativo = (await ficha(ids.p5)).projeto;
    expect(inativo.resumo.pago).toBe("5555.00");
    // O detalhe diz se o projeto está ativo: a tela não oferece criar entrada nem saída no inativo, que a API recusa.
    expect(inativo.ativo).toBe(false);
    expect((await ficha(ids.p1)).projeto.ativo).toBe(true);
  }, PRAZO_MS);

  it("pela tela Centro de custo, sem Contas a pagar nem a receber, vê os dois lados, igual ao administrador", async () => {
    const [pelaTela, peloAdmin] = await Promise.all([lista(), como("admin", () => servicoDoAdmin.listar({ busca: marca }))]);
    expect(pelaTela).toEqual(peloAdmin);
    expect(pelaTela.totais.recebido).not.toBe("0.00");
    expect(pelaTela.totais.gasto).not.toBe("0.00");
    for (const id of [ids.p1, ids.p3]) {
      expect(await ficha(id)).toEqual(await como("admin", () => servicoDoAdmin.obter(id)));
    }
  }, PRAZO_MS);

  it("sem a tela não há valores: nem quem é de outro departamento, nem quem só tem Contas a pagar, lista ou abre projeto", async () => {
    const vazia = await lista({}, "crm");
    expect(vazia.itens).toEqual([]);
    expect(vazia.total).toBe(0);
    expect(vazia.totais).toEqual({ recebido: "0.00", aReceber: "0.00", gasto: "0.00", aPagar: "0.00", resultado: "0.00", acimaDoOrcamento: 0 });
    await expect(ficha(ids.p1, "crm")).rejects.toBeInstanceOf(NaoEncontrado);
    // Quem só tem Contas a pagar também não: a leitura é da tela Centro de custo (as saídas do projeto que ele vê em
    // Contas a pagar seguem lá), e sem a tela nenhuma função devolve linha, nem nome de cliente ou responsável.
    const soPagar = await lista({}, "pagar");
    expect(soPagar.itens).toEqual([]);
    expect(soPagar.total).toBe(0);
    expect(soPagar.clientes).toEqual([]);
    await expect(ficha(ids.p1, "pagar")).rejects.toBeInstanceOf(NaoEncontrado);
  }, PRAZO_MS);

  it("a busca por código não trunca a partir do número 10000 (CR, CP, PC e EST), nem em 9999", async () => {
    const projeto = await obra("Códigos longos", { clientId: ids.clienteAlfa, tipo: "projeto" });
    /** O número do lançamento vem da sequência: o teste o fixa pela réplica (sem gatilhos), na fixture, como o de outras suítes. */
    const renumerar = (id: string, numero: number) =>
      prisma.$transaction(async (tx) => {
        await tx.$executeRawUnsafe("SET LOCAL session_replication_role = replica");
        await tx.$executeRaw`UPDATE public.lancamentos SET numero = ${numero} WHERE id = ${id}::uuid`;
      });
    // Faixa própria deste arquivo (9999, 10000, 123456): `pedidos_de_compra.numero` é UNIQUE e a conta-da-compra.integration.spec.ts,
    // que roda em paralelo no mesmo banco, usa 10500 e 654321 e o primeiro livre de 900-999.
    const codigosDe = { cr: [] as string[], cp: [] as string[], pc: [] as string[], est: [] as string[] };
    for (const numero of [9999, 10000, 123_456]) {
      const entrada = await entradaAReceber(`entrada ${numero}`, "1.00", projeto, { competencia: `2038-${String((numero % 12) + 1).padStart(2, "0")}` });
      await renumerar(entrada.id, numero);
      const saida = await saidaAberta(`saída ${numero}`, "1.00", projeto);
      await renumerar(saida.id, numero);
      await pedido(`pedido ${numero}`, projeto, { numero });
      codigosDe.cr.push(`CR-${String(numero).padStart(4, "0")}`);
      codigosDe.cp.push(`CP-${String(numero).padStart(4, "0")}`);
      codigosDe.pc.push(`PC-${String(numero).padStart(4, "0")}`);
    }
    // O código do item é texto livre (maiúsculas, dígitos e ./-): não leva preenchimento, mas entra na mesma busca.
    const codigoDoItem = `EST-${marca.slice(3).toUpperCase()}-10000`;
    const itemLongo = await prisma.itemDeEstoque.create({ data: { companyId: "plugga", codigo: codigoDoItem, nome: `${marca} Item longo`, categoria: "outros", unidade: "un" } });
    await saidaDoEstoque(itemLongo.id, projeto, "1", "1.0000");
    codigosDe.est.push(codigoDoItem);

    const achados = async (busca: string) => (await lista({ busca })).itens.map((p) => p.id);
    expect(codigosDe.cr).toEqual(["CR-9999", "CR-10000", "CR-123456"]);
    for (const codigo of [...codigosDe.cr, ...codigosDe.cp, ...codigosDe.pc, ...codigosDe.est]) {
      expect(await achados(codigo), codigo).toEqual([projeto]);
    }
  }, PRAZO_MS);

  it("o material traz o item do Estoque: id, categoria por extenso, disponível, mínimo e situação; os campos de antes seguem iguais", async () => {
    // O item do cabo: 12 em estoque, 2 reservados, mínimo 20 (disponível 10, abaixo do mínimo). A peça: zerada, sem mínimo.
    await prisma.itemDeEstoque.update({ where: { id: ids.item }, data: { categoria: "material_eletrico", emEstoque: "12", reservado: "2", estoqueMinimo: "20" } });
    await prisma.itemDeEstoque.update({ where: { id: ids.itemSemCusto }, data: { categoria: "ferramenta", emEstoque: "0", reservado: "0", estoqueMinimo: "0" } });
    const material = (await ficha(ids.p1)).projeto.material;
    const cabo = material.find((m) => m.item === codigos.item)!;
    const peca = material.find((m) => m.item === `${codigos.item}B`)!;
    expect(cabo).toMatchObject({
      nome: `${marca} Cabo`, quantidade: "10", unidade: "m", custoUnitario: "12.5", valor: "125.00", data: "2037-03-15",
      itemId: ids.item, categoria: "Material elétrico", disponivel: "10.000", minimo: "20.000", situacaoDoEstoque: "abaixo_do_minimo",
    });
    expect(peca).toMatchObject({ quantidade: "3", custoUnitario: "0", valor: "0.00", itemId: ids.itemSemCusto, categoria: "Ferramenta", disponivel: "0.000", minimo: null, situacaoDoEstoque: "zerado" });
    // Chega ao mínimo: normal. O saldo vem do item de agora, não do dia da saída.
    await prisma.itemDeEstoque.update({ where: { id: ids.item }, data: { emEstoque: "22", reservado: "2" } });
    expect((await ficha(ids.p1)).projeto.material.find((m) => m.item === codigos.item)).toMatchObject({ disponivel: "20.000", situacaoDoEstoque: "normal" });
    // Quem tem a tela vê o mesmo que o administrador; sem a tela, a função não devolve linha.
    expect(await ficha(ids.p1)).toEqual(await como("admin", () => servicoDoAdmin.obter(ids.p1)));
    for (const quem of ["crm", "pagar"] as const) {
      const linhas = await como(quem, () => restrito.comContexto((tx) => tx.$queryRaw<{ id: string }[]>`SELECT id FROM plugga_security.centro_de_custo_material(${ids.p1}::uuid)`));
      expect(linhas, quem).toEqual([]);
    }
  }, PRAZO_MS);

  it("o material é líquido: uma linha por item, com o que saiu menos o que voltou por devolução, e o resumo, a lista e as contagens o acompanham", async () => {
    const x = (await prisma.itemDeEstoque.create({ data: { companyId: "plugga", codigo: `${codigos.item}X`, nome: `${marca} Cabo X`, categoria: "outros", unidade: "m", custoMedio: "15" } })).id;
    const y = (await prisma.itemDeEstoque.create({ data: { companyId: "plugga", codigo: `${codigos.item}Y`, nome: `${marca} Peça Y`, categoria: "outros", unidade: "un" } })).id;
    const p6 = await obra("Líquido", { clientId: ids.clienteAlfa, tipo: "projeto", orcamento: "1000.00" });
    await saidaPaga("paga do líquido", "100.00", p6);
    // O cabo X sai em dois dias (10 m a 12,50 e 5 m a 20,00) e volta 6 m; a peça Y sai e volta inteira.
    await saidaDoEstoque(x, p6, "10", "12.5000", "2037-03-15");
    await saidaDoEstoque(x, p6, "5", "20.0000", "2037-03-20");
    await saidaDoEstoque(y, p6, "2", "10.0000", "2037-03-18");
    const devolucao = (itemId: string, quantidade: string, data: string) =>
      prisma.movimentacaoDeEstoque.create({
        data: { itemId, tipo: "entrada", origem: "devolucao", data: diaDeManaus(data), quantidade, custoUnitario: "15.0000", obraId: p6, saldoDepois: "100", registradaPorId: pessoas.admin, registradaEm: AGORA },
      });

    // Antes da devolução: uma linha por item (as duas saídas do cabo viram uma), o custo é o médio do que saiu.
    let f = (await ficha(p6)).projeto;
    expect(f.material.map((m) => [m.item, m.quantidade, m.custoUnitario, m.valor, m.data]).sort()).toEqual([
      [`${codigos.item}X`, "15", "15", "225.00", "2037-03-20"],
      [`${codigos.item}Y`, "2", "10", "20.00", "2037-03-18"],
    ]);
    expect(f.resumo.material).toBe("245.00");

    await devolucao(x, "6", "2037-03-25");
    await devolucao(y, "2", "2037-03-26");
    f = (await ficha(p6)).projeto;
    // O cabo fica com 9 dos 15, ao custo pelo qual foi cobrado (225,00 × 9 ÷ 15 = 135,00); a peça Y devolvida inteira some.
    expect(f.material).toHaveLength(1);
    expect(f.material[0]).toMatchObject({ item: `${codigos.item}X`, itemId: x, quantidade: "9", custoUnitario: "15", valor: "135.00", data: "2037-03-20", custoMedioDoItem: "15" });
    expect(f.contagens.material).toBe(1);
    // Gasto = pago (100,00) + material (135,00); resultado, comprometido e o orçamento consumido saem do líquido.
    expect(f.resumo).toMatchObject({ pago: "100.00", material: "135.00", gasto: "235.00", resultado: "-235.00", comprometido: "235.00", orcamentoConsumido: { percentual: 24, estourou: false } });
    // A lista diz o mesmo da ficha, e quem tem a tela vê o mesmo que o administrador.
    const naLista = item(await lista(), p6);
    expect(naLista.resumo).toEqual(f.resumo);
    expect(naLista.contagens.material).toBe(1);
    expect(await como("admin", () => servicoDoAdmin.obter(p6))).toEqual(await ficha(p6));
    // A devolução de um projeto não abate o outro: o P1 segue com os seus dois itens.
    expect((await ficha(ids.p1)).projeto.material).toHaveLength(2);
  }, PRAZO_MS);

  it("a função do material líquido é interna: o login da aplicação não a executa", async () => {
    await expect(restrito.comContexto((tx) => tx.$queryRaw`SELECT * FROM plugga_security.material_liquido_dos_projetos(ARRAY[${ids.p1}::uuid])`)).rejects.toThrow(/permission denied/i);
  }, PRAZO_MS);

  it("a saída traz o id da nota fiscal viva da conta; sem nota, com a nota cancelada ou de outra conta, vem nulo", async () => {
    const p7 = await obra("Com nota", { clientId: ids.clienteAlfa, tipo: "projeto" });
    const comNota = await saidaPaga("com nota", "60.00", p7);
    const semNota = await saidaPaga("sem nota", "61.00", p7);
    const notaCancelada = await saidaPaga("nota cancelada", "62.00", p7);
    const nota = (lancamentoId: string | null, numero: string, extra: Partial<Prisma.NotaFiscalUncheckedCreateInput> = {}) =>
      prisma.notaFiscal.create({
        data: { tipo: "saida", companyId: "plugga", modelo: "nfe", numero, emitidaEm: AGORA, valor: "60.00", fornecedorId: ids.fornecedor, lancamentoId, registradaPorId: pessoas.admin, ...extra },
        select: { id: true },
      });
    const viva = await nota(comNota.id, `98${Math.floor(Math.random() * 900_000) + 100_000}`);
    const cancelada = await nota(notaCancelada.id, `98${Math.floor(Math.random() * 900_000) + 100_000}`);
    await prisma.$transaction(async (tx) => {
      await tx.$executeRawUnsafe("SET LOCAL session_replication_role = replica");
      await tx.$executeRaw`UPDATE public.notas_fiscais SET estado = 'cancelada', lancamento_id = NULL, cancelada_em = now(), cancelada_por_id = ${pessoas.admin}::uuid, cancelamento_motivo = 'teste' WHERE id = ${cancelada.id}::uuid`;
    });
    const saidas = (await ficha(p7)).projeto.saidas;
    const por = (descricao: string) => saidas.find((x) => x.descricao === `${marca} ${descricao}`)!;
    expect(por("com nota").notaId).toBe(viva.id);
    expect(por("sem nota").notaId).toBeNull();
    expect(por("nota cancelada").notaId).toBeNull();
    // Quem só tem a tela Centro de custo (sem Fiscal) lê o id pela função segura; o administrador vê o mesmo.
    expect(await ficha(p7)).toEqual(await como("admin", () => servicoDoAdmin.obter(p7)));
    expect(semNota.id).toBeTruthy();
  }, PRAZO_MS);

  it("os próximos vencimentos do cliente: só o aberto dos projetos ativos dele, do mais antigo ao mais distante, até 4", async () => {
    const cliente = (await prisma.client.create({ data: { name: `${marca} Cliente Gama` } })).id;
    const g1 = await obra("Gama 1", { clientId: cliente, tipo: "projeto" });
    const g2 = await obra("Gama 2", { clientId: cliente, tipo: "obra_solar" });
    const g3 = await obra("Gama inativo", { clientId: cliente, tipo: "projeto" });
    const venc = (dia: string) => ({ vencimento: diaDeManaus(dia) });
    // A cobrança é única por empresa, cliente e competência: cada entrada leva a sua.
    const doGama = (competencia: string) => ({ clientId: cliente, competencia });
    await entradaAReceber("g1 receber", "100.00", g1, { ...venc("2037-03-10"), ...doGama("2039-01") });
    await saidaAberta("g1 pagar", "50.00", g1, venc("2037-03-05"));
    await saidaPaga("g1 paga", "10.00", g1, venc("2037-01-01"));
    await entradaRecebida("g1 recebida", "20.00", "20.00", g1, { ...venc("2037-01-02"), ...doGama("2039-02") });
    await entradaAReceber("g1 cancelada", "30.00", g1, { ...venc("2037-01-03"), ...doGama("2039-03"), ...cancelada });
    await saidaAberta("g2 aprovada", "70.00", g2, { ...venc("2037-04-10"), etapa: "aprovada", aprovadoEm: AGORA });
    await entradaAReceber("g2 receber", "30.00", g2, { ...venc("2037-05-01"), ...doGama("2039-04") });
    await saidaAberta("g2 longe", "20.00", g2, venc("2037-06-01"));
    await saidaAberta("g3 inativo", "9.00", g3, venc("2037-01-05"));
    await prisma.obra.update({ where: { id: g3 }, data: { ativa: false } });
    // O projeto de outro cliente e um lançamento sem projeto não entram.
    await saidaAberta("de outro cliente", "1.00", ids.p2, { ...venc("2037-01-06"), companyId: "waze" });
    await saidaAberta("sem projeto", "2.00", g1, { ...venc("2037-01-07"), obraId: null });

    const doCliente = (quem: keyof typeof sessoes = "tela", id = cliente) => como(quem, () => servicoDoLogin.vencimentosDoCliente(id));
    const r = vencimentosDoClienteRespostaSchema.parse(await doCliente());
    expect(r.itens.map((v) => [v.projetoId, v.projetoNome, v.tipo, v.descricao.replace(`${marca} `, ""), v.vencimento, v.valor])).toEqual([
      [g1, nomeDoProjeto("Gama 1"), "saida", "g1 pagar", "2037-03-05", "50.00"],
      [g1, nomeDoProjeto("Gama 1"), "entrada", "g1 receber", "2037-03-10", "100.00"],
      [g2, nomeDoProjeto("Gama 2"), "saida", "g2 aprovada", "2037-04-10", "70.00"],
      [g2, nomeDoProjeto("Gama 2"), "entrada", "g2 receber", "2037-05-01", "30.00"],
    ]);
    expect(r.itens.every((v) => /^[0-9a-f-]{36}$/.test(v.id))).toBe(true);
    expect(await como("admin", () => servicoDoAdmin.vencimentosDoCliente(cliente))).toEqual(r);
    // Sem a tela, ou cliente sem projeto: lista vazia, sem erro.
    expect((await doCliente("crm")).itens).toEqual([]);
    expect((await doCliente("pagar")).itens).toEqual([]);
    expect((await doCliente("tela", randomUUID())).itens).toEqual([]);
    // Menos de quatro: só os que existem. O item solto do Beta é só do Beta (e o Gama não o enxerga, como visto acima).
    expect((await doCliente("tela", ids.clienteBeta)).itens.map((v) => [v.projetoId, v.descricao.replace(`${marca} `, ""), v.vencimento])).toEqual([[ids.p2, "de outro cliente", "2037-01-06"]]);
    const doAlfa = (await doCliente("tela", ids.clienteAlfa)).itens;
    expect(doAlfa.length).toBeLessThanOrEqual(4);
    expect(doAlfa.some((v) => [g1, g2, g3, ids.p2].includes(v.projetoId))).toBe(false);
  }, PRAZO_MS);

  it("a exportação sai só do que a pessoa enxerga: ids que ela não vê são ignorados, e sem nenhum, 404", async () => {
    const exportacao = new CentroDeCustoExportacaoService(servicoDoLogin, new CentroDeCustoPdf(), () => AGORA);
    const como_ = <T>(quem: keyof typeof sessoes, fazer: () => Promise<T>) => como(quem, fazer);
    const linhasDoCsv = (arquivo: { conteudo: Buffer }) => arquivo.conteudo.toString("utf8").slice(1).split("\r\n").filter(Boolean);

    // O resumo: o inativo (P5) e o id solto ficam de fora; a ordem é a pedida.
    const resumo = await como_("tela", () => exportacao.exportarResumo({ ids: [ids.p4, ids.p5, randomUUID(), ids.p1], formato: "csv" }));
    expect(resumo.tipo).toBe("text/csv; charset=utf-8");
    expect(resumo.nome).toBe("centro-de-custo_resumo-dos-projetos_2037-04-02.csv");
    const linhas = linhasDoCsv(resumo);
    expect(linhas).toHaveLength(3);
    expect(linhas[1]).toContain(`${marca} Interno;`);
    expect(linhas[2]).toContain(`${marca} Usina Alfa;${marca} Cliente Alfa;Plugga;Energia solar;Em andamento;${marca} Responsável;10000,00;900,00;500,00;475,25;350,00;424,75;574,75;8`);
    const pdf = await como_("tela", () => exportacao.exportarResumo({ ids: [ids.p1, ids.p2], formato: "pdf" }));
    expect(pdf.conteudo.subarray(0, 5).toString()).toBe("%PDF-");
    for (const quem of ["crm", "pagar"] as const) {
      await expect(como_(quem, () => exportacao.exportarResumo({ ids: [ids.p1], formato: "csv" })), quem).rejects.toBeInstanceOf(NaoEncontrado);
    }

    // As contas: o id de entrada na aba de saídas (e o de outro projeto) não entram.
    const f = (await ficha(ids.p1)).projeto;
    const idsDasSaidas = f.saidas.map((s) => s.id);
    const contas = await como_("tela", () => exportacao.exportarContas(ids.p1, { aba: "saidas", ids: [...idsDasSaidas, f.entradas[0]!.id, randomUUID()], formato: "csv" }));
    expect(contas.nome).toBe(`centro-de-custo_${marca}-usina-alfa_saidas_2037-04-02.csv`);
    const saidas = linhasDoCsv(contas);
    expect(saidas).toHaveLength(1 + idsDasSaidas.length);
    expect(saidas.join("\n")).toContain(`${codigos.saida};${marca} paga P1;${marca} Fornecedor;Material e equipamentos;`);
    expect(saidas.join("\n")).toContain(";Cancelada;");
    const entradas = await como_("tela", () => exportacao.exportarContas(ids.p1, { aba: "entradas", ids: f.entradas.map((e) => e.id), formato: "pdf" }));
    expect(entradas.conteudo.subarray(0, 5).toString()).toBe("%PDF-");
    await expect(como_("tela", () => exportacao.exportarContas(ids.p1, { aba: "entradas", ids: idsDasSaidas, formato: "csv" }))).rejects.toBeInstanceOf(NaoEncontrado);
    await expect(como_("tela", () => exportacao.exportarContas(ids.p3, { aba: "saidas", ids: idsDasSaidas, formato: "csv" }))).rejects.toBeInstanceOf(NaoEncontrado);
    for (const quem of ["crm", "pagar"] as const) {
      await expect(como_(quem, () => exportacao.exportarContas(ids.p1, { aba: "saidas", ids: idsDasSaidas, formato: "csv" })), quem).rejects.toBeInstanceOf(NaoEncontrado);
    }
  }, PRAZO_MS);

});
