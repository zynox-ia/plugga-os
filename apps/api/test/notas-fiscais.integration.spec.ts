import { randomBytes, randomUUID } from "node:crypto";

import { Prisma, PrismaClient } from "@prisma/client";
import { acaoDoLancamentoSchema, criarNotaSchema, editarNotaSchema, listarNotasQuerySchema, opcoesDasNotasQuerySchema, type Acesso, type CriarNota } from "@plugga/shared";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { AuditAppender } from "../src/audit/audit-appender.js";
import { AcessoNegado, ArquivoRecusado, Conflito, EstadoInvalido, NaoEncontrado, RequisicaoInvalida } from "../src/common/errors/dominio.js";
import type { AuthPrincipal } from "../src/core/auth/auth.types.js";
import { papelNoFinanceiro } from "../src/financeiro/financeiro.rules.js";
import { chaveDaTravaDaIdentidade, cruzarComANota, papelNasNotas, type IdentidadeDoXml } from "../src/financeiro/notas-fiscais.rules.js";
import { PrismaFinanceiroRepository } from "../src/financeiro/prisma-financeiro.repository.js";
import { PrismaNotasFiscaisRepository, type ArquivoGuardadoDaNota, type TrocaDeArquivo } from "../src/financeiro/prisma-notas-fiscais.repository.js";
import { contextoBanco } from "../src/prisma/contexto-banco.js";
import { PrismaService } from "../src/prisma/prisma.service.js";
import { assertSafeTestDatabaseUrl } from "./safe-test-environment.js";

/**
 * Notas fiscais do Financeiro (PLU-361) contra o Postgres de verdade, no login real da aplicação
 * (sem ser dono, sem SET ROLE): unicidade, vínculo com o lançamento, histórico, cancelamento e
 * exclusão, RLS por tela (sem DELETE, gerência para corrigir) e o que cada tela vê.
 *
 *     pnpm --filter @plugga/api test:financeiro
 */
const HABILITADO = process.env.RUN_FINANCEIRO_INTEGRATION_TESTS === "true";
const PRAZO_MS = 60_000;
// 27/11/2026, 10h em Manaus.
const AGORA = new Date("2026-11-27T14:00:00Z");
/**
 * O vencimento dos lançamentos deste spec: bem depois de qualquer janela que os outros specs do Financeiro leem. Os cards dos lançamentos (a pagar,
 * a receber, vencidos) somam, por empresa, TODO lançamento em aberto com vencimento até o fim do mês da data consultada; os specs rodam em paralelo
 * no mesmo banco, e um lançamento daqui com vencimento perto das datas deles mudava os cards entre duas leituras (conciliacao: "C6 no saldo").
 * As notas não dependem do vencimento.
 */
const VENCIMENTO_LONGE = new Date("2040-01-10T04:00:00Z");

type Pessoa = { id: string; hash: string; principal: AuthPrincipal; papel: ReturnType<typeof papelNasNotas> };

describe.skipIf(!HABILITADO)("notas fiscais: o cadastro no Postgres", { timeout: PRAZO_MS }, () => {
  const root = new PrismaClient();
  const marca = `nf_${randomBytes(6).toString("hex")}`;
  const login = `${marca}_app`;
  let app: PrismaService;
  let repositorio: PrismaNotasFiscaisRepository;
  let financeiro: PrismaFinanceiroRepository;
  const pessoas = new Map<string, Pessoa>();
  const ids = { clienteA: "", clienteB: "", fornecedorA: "", fornecedorB: "", categoriaReceita: "", categoriaReceitaWaze: "", categoriaDespesa: "" };
  let ambienteValidado = false;
  // Números só deste run: a empresa e o tipo são compartilhados com outras suítes.
  let proximo = 100_000_000 + Math.floor(Math.random() * 600_000_000);
  const numero = () => String(proximo++);
  // A cobrança é única por empresa, cliente e competência: cada uma leva a sua.
  let competencias = Math.floor(Math.random() * 3000);

  const como = <T>(nome: string, fazer: () => Promise<T>) => contextoBanco.run({ sessionHash: pessoas.get(nome)!.hash, agentHash: undefined }, fazer);
  const quem = (nome: string) => pessoas.get(nome)!;

  const entrada = (extra: Partial<CriarNota> = {}) => criarNotaSchema.parse({
    tipo: "entrada", empresa: "plugga", modelo: "nfe", numero: numero(), emitidaEm: "2026-11-20", valor: "2640.00", contraparteId: ids.clienteA, ...extra,
  });
  const saida = (extra: Partial<CriarNota> = {}) => criarNotaSchema.parse({
    tipo: "saida", empresa: "waze", modelo: "nfe", numero: numero(), emitidaEm: "2026-11-20", valor: "8432.17", contraparteId: ids.fornecedorA, ...extra,
  });
  const registrar = async (dados: CriarNota, por = "fiscal-g", arquivo: ArquivoGuardadoDaNota | null = null, avisos: string[] = []) => {
    const id = randomUUID();
    const p = quem(por);
    await como(por, () => repositorio.criar(id, dados, arquivo, avisos, p.principal, p.papel, AGORA));
    return id;
  };
  const ver = (id: string, por = "fiscal-g") => como(por, () => repositorio.obter(id, quem(por).papel));
  const corrigir = (id: string, dados: unknown, por = "fiscal-g") => como(por, () => repositorio.corrigir(id, editarNotaSchema.parse(dados), quem(por).principal, quem(por).papel, AGORA));
  const cancelar = (id: string, por = "fiscal-g") => como(por, () => repositorio.cancelar(id, "Emitida em duplicidade.", quem(por).principal, quem(por).papel, AGORA));
  const excluir = (id: string, por = "fiscal-g") => como(por, () => repositorio.excluir(id, "Registrada por engano.", quem(por).principal, quem(por).papel, AGORA));
  const listar = (q: Record<string, unknown>, por = "fiscal-g") => como(por, () => repositorio.listar(listarNotasQuerySchema.parse(q), quem(por).papel));
  const lancamento = async (tipo: "entrada" | "saida", dados: { empresa?: string; clienteId?: string; fornecedorId?: string; etapa?: string } = {}) => (await root.lancamento.create({
    data: tipo === "entrada"
      ? { tipo, companyId: dados.empresa ?? "plugga", clientId: dados.clienteId ?? ids.clienteA, categoriaId: (dados.empresa ?? "plugga") === "waze" ? ids.categoriaReceitaWaze : ids.categoriaReceita, descricao: `${marca} cobrança`, valor: 2640, vencimento: VENCIMENTO_LONGE, competencia: `${2000 + competencias++}-11`, etapa: (dados.etapa ?? "gerada") as never, origem: "cobranca_manual",
          ...(dados.etapa === "recebida" ? { recebidoEm: new Date("2025-06-16T15:00:00Z"), recebimentoRegistradoEm: new Date("2025-06-16T15:00:00Z"), valorRecebido: 2640 } : {}) }
      : { tipo, companyId: dados.empresa ?? "waze", fornecedorId: dados.fornecedorId ?? ids.fornecedorA, categoriaId: ids.categoriaDespesa, descricao: `${marca} conta`, valor: 8432.17, vencimento: VENCIMENTO_LONGE, etapa: (dados.etapa ?? "aberta") as never, origem: "avulsa" },
    select: { id: true, numero: true },
  }));
  /** Um XML de NF-e com a identidade dada; a conferência é a do serviço (a identidade contra a nota como ela está no lock). */
  const xmlDaNota = (identidade: IdentidadeDoXml, nome = "nota.xml") => {
    const vistas: { numero: string; serie: string | null; chaveDeAcesso: string | null }[] = [];
    const troca: TrocaDeArquivo = {
      arquivo: { chave: `financeiro/notas-fiscais/plugga/${marca}/${randomUUID()}.xml`, nome, tamanho: 900, tipo: "application/xml", identidade },
      avisos: [],
      conferir: (nota) => {
        vistas.push(nota);
        const problemas = cruzarComANota(identidade, nota);
        if (problemas.length) throw new ArquivoRecusado(problemas.map((p) => p.problema).join(" "), problemas);
      },
    };
    return { troca, vistas };
  };
  const chaveNova = () => String(Math.floor(Math.random() * 1e15)).padStart(44, "6");
  const agirNaFicha = (id: string, acao: Record<string, unknown>, por = "receber") =>
    como(por, () => financeiro.executarAcao(id, acaoDoLancamentoSchema.parse(acao), quem(por).principal, papelNoFinanceiro(quem(por).principal.acesso), AGORA));
  const ficha = (id: string, por = "receber") => como(por, () => financeiro.obter(id, papelNoFinanceiro(quem(por).principal.acesso), AGORA));
  const etapaDe = async (id: string) => (await root.lancamento.findUniqueOrThrow({ where: { id }, select: { etapa: true } })).etapa;
  const historicoDoLancamento = (id: string) => root.$queryRaw<{ tipo: string; dados: { numero: string; motivo?: string } }[]>`
    SELECT tipo, dados FROM public.historico_de_lancamento WHERE lancamento_id = ${id}::uuid AND tipo IN ('nf_vinculada', 'nf_desvinculada') ORDER BY em, id`;
  // ---- barreiras: uma transação do dono do teste segura uma trava enquanto a operação da aplicação anda até esperar por ela
  const adiavel = () => {
    let liberar!: () => void;
    const promessa = new Promise<void>((resolver) => { liberar = resolver; });
    return { promessa, liberar };
  };
  /** Espera a conexão da aplicação ficar parada numa trava (pg_stat_activity) e devolve o que ela espera. */
  const esperarPorTrava = async () => {
    for (let tentativa = 0; tentativa < 100; tentativa++) {
      const esperando = await root.$queryRaw<{ wait_event: string }[]>`SELECT wait_event FROM pg_stat_activity WHERE usename = ${login} AND wait_event_type = 'Lock'`;
      if (esperando.length > 0) return esperando[0]!.wait_event;
      await new Promise((r) => setTimeout(r, 50));
    }
    throw new Error("a operação não ficou esperando por trava nenhuma");
  };
  /** Segura `aoTravar` numa transação do dono até `liberar`, e devolve a promessa do que ela fez ao fim. */
  const seguraTransacao = async (aoTravar: (tx: Prisma.TransactionClient) => Promise<void>, aoFim: (tx: Prisma.TransactionClient) => Promise<void>) => {
    const pronto = adiavel();
    const fim = adiavel();
    const feita = root.$transaction(async (tx) => {
      await aoTravar(tx);
      pronto.liberar();
      await fim.promessa;
      await aoFim(tx);
    }, { timeout: 30_000 });
    await pronto.promessa;
    return { liberar: fim.liberar, feita };
  };
  const comoRuntime = async <T>(nome: string, fazer: (tx: Prisma.TransactionClient) => Promise<T>) => app.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT set_config('plugga.session_hash', ${quem(nome).hash}, true)`;
    return fazer(tx);
  });

  beforeAll(async () => {
    assertSafeTestDatabaseUrl(process.env.DATABASE_URL!, process.env.CI === "true", process.env.PLUGGA_TEST_DB_PORT);
    ambienteValidado = true;
    await root.$connect();
    const senha = randomBytes(32).toString("hex");
    await root.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT set_config('plugga.test_role', ${login}, true)`;
      await tx.$executeRaw`SELECT set_config('plugga.test_password', ${senha}, true)`;
      await tx.$executeRawUnsafe(`DO $fixture$ BEGIN EXECUTE format('CREATE ROLE %I LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS PASSWORD %L', current_setting('plugga.test_role'), current_setting('plugga.test_password')); END $fixture$`);
    });
    await root.$executeRawUnsafe(`GRANT plugga_runtime TO "${login}"`);
    const url = new URL(process.env.DATABASE_URL!);
    url.username = login;
    url.password = senha;
    url.searchParams.set("connection_limit", "4");
    app = new PrismaService({ datasources: { db: { url: url.toString() } } });
    await app.$connect();
    repositorio = new PrismaNotasFiscaisRepository(app, new AuditAppender());
    financeiro = new PrismaFinanceiroRepository(app, new AuditAppender(), undefined, repositorio);

    for (const id of ["plugga", "waze"]) await root.company.upsert({ where: { id }, create: { id, name: id }, update: {} });
    const admin = await root.role.upsert({ where: { key: "admin" }, create: { key: "admin", name: "Admin" }, update: {} });
    const nova = async (nome: string, acesso: Acesso) => {
      const u = await root.user.create({ data: { email: `${marca}-${nome}@teste.local`, name: `${marca} ${nome}` } });
      const hash = randomBytes(32).toString("hex");
      await root.session.create({ data: { userId: u.id, tokenHash: hash, expiresAt: new Date(Date.now() + 3_600_000), absoluteExpiresAt: new Date(Date.now() + 7_200_000) } });
      if (acesso.plataforma) await root.userPlatformRole.create({ data: { userId: u.id, roleId: admin.id } });
      for (const d of acesso.departamentos) await root.userDepartamento.create({ data: { userId: u.id, departamento: d.departamento, nivel: d.nivel, telas: d.telas ?? [] } });
      pessoas.set(nome, { id: u.id, hash, principal: { id: u.id, kind: "user", acesso }, papel: papelNasNotas(acesso) });
    };
    const fin = (nivel: "membro" | "gerente", telas: string[]): Acesso => ({ plataforma: null, departamentos: [{ departamento: "financeiro", nivel, telas: telas as never }] });
    await nova("fiscal-g", fin("gerente", ["financeiro.fiscal"]));
    await nova("fiscal-m", fin("membro", ["financeiro.fiscal"]));
    await nova("receber", fin("membro", ["financeiro.receber"]));
    await nova("pagar", fin("membro", ["financeiro.pagar"]));
    await nova("sem-tela", fin("membro", []));
    await nova("admin", { plataforma: "admin", departamentos: [] });

    ids.clienteA = (await root.client.create({ data: { name: `${marca} Cliente A`, city: "Manaus", state: "AM" } })).id;
    ids.clienteB = (await root.client.create({ data: { name: `${marca} Cliente B` } })).id;
    ids.fornecedorA = (await root.fornecedor.create({ data: { nome: `${marca} Fornecedor A`, categoria: "servico", cidade: "Parintins", uf: "AM" } })).id;
    ids.fornecedorB = (await root.fornecedor.create({ data: { nome: `${marca} Fornecedor B`, categoria: "servico" } })).id;
    const sufixo = String(parseInt(marca.slice(3), 16) % 100_000);
    const categoria = (companyId: string, codigo: string, tipo: "receita" | "despesa") => root.categoriaFinanceira.create({
      data: { companyId, codigo, nome: `${marca} ${codigo}`, tipo, natureza: tipo === "receita" ? "receita" : "servico", grupoNome: "Teste" },
    });
    ids.categoriaReceita = (await categoria("plugga", `9.07.${sufixo}`, "receita")).id;
    ids.categoriaDespesa = (await categoria("waze", `9.08.${sufixo}`, "despesa")).id;
    ids.categoriaReceitaWaze = (await categoria("waze", `9.09.${sufixo}`, "receita")).id;
  }, PRAZO_MS);

  afterAll(async () => {
    if (ambienteValidado) {
      await app?.$disconnect();
      await root.$transaction(async (tx) => {
        await tx.$executeRawUnsafe("SET LOCAL session_replication_role = replica");
        await tx.$executeRaw`DELETE FROM public.historico_de_nota_fiscal WHERE nota_fiscal_id IN (SELECT id FROM public.notas_fiscais WHERE registrada_por_id IN (SELECT id FROM public.users WHERE email LIKE ${`${marca}-%`}))`;
        await tx.$executeRaw`DELETE FROM public.historico_de_lancamento WHERE lancamento_id IN (SELECT id FROM public.lancamentos WHERE descricao LIKE ${`${marca}%`})`;
        await tx.$executeRaw`DELETE FROM public.notas_fiscais WHERE registrada_por_id IN (SELECT id FROM public.users WHERE email LIKE ${`${marca}-%`})`;
        await tx.baixaDoLancamento.deleteMany({ where: { lancamento: { descricao: { startsWith: marca } } } });
        await tx.lancamento.deleteMany({ where: { descricao: { startsWith: marca } } });
        await tx.categoriaFinanceira.deleteMany({ where: { nome: { startsWith: marca } } });
        await tx.fornecedor.deleteMany({ where: { nome: { startsWith: marca } } });
        await tx.client.deleteMany({ where: { name: { startsWith: marca } } });
      });
      await root.session.deleteMany({ where: { user: { email: { startsWith: marca } } } });
      await root.user.deleteMany({ where: { email: { startsWith: marca } } });
      await root.$executeRawUnsafe(`DROP ROLE IF EXISTS "${login}"`);
    }
    await root.$disconnect();
  }, PRAZO_MS);

  // ---------------------------------------------------------------- registrar

  it("registra a nota de entrada com cliente e cidade, arquivo, histórico e evento sem texto livre", async () => {
    const arquivo: ArquivoGuardadoDaNota = { chave: `financeiro/notas-fiscais/${marca}/a.pdf`, nome: "DANFE 1287.pdf", tamanho: 1234, tipo: "application/pdf" };
    const id = await registrar(entrada({ serie: "1" }), "fiscal-g", arquivo, ["O CNPJ do emitente do XML não é o da empresa da nota."]);
    const nota = await ver(id);
    expect(nota).toMatchObject({
      tipo: "entrada", empresa: "plugga", modelo: "nfe", serie: "1", valor: "2640.00", emitidaEm: "2026-11-20", estado: "viva", lancamento: null,
      contraparte: { id: ids.clienteA, nome: `${marca} Cliente A`, papel: "cliente", cidade: "Manaus", uf: "AM" },
      arquivo: { nome: "DANFE 1287.pdf", formato: "pdf", tamanho: 1234 },
      pode: { corrigir: true, cancelar: true, excluir: true },
    });
    expect(nota.registrada.por?.nome).toBe(`${marca} fiscal-g`);
    expect(nota.historico).toHaveLength(1);
    expect(nota.historico[0]).toMatchObject({ tipo: "registrada", avisos: ["O CNPJ do emitente do XML não é o da empresa da nota."] });
    const evento = await root.eventLog.findFirstOrThrow({ where: { entityId: id, eventName: "financeiro.nota_fiscal.registrada" } });
    expect(evento.payload).toEqual({ tipo: "entrada", modelo: "nfe", comArquivo: true, comLancamento: false });
  });

  it("registra a nota de saída com o fornecedor", async () => {
    const nota = await ver(await registrar(saida()));
    expect(nota.contraparte).toMatchObject({ id: ids.fornecedorA, papel: "fornecedor", cidade: "Parintins", uf: "AM" });
  });

  it("o cliente ou fornecedor tem de existir, estar ativo e ser do sentido da nota", async () => {
    await expect(registrar(entrada({ contraparteId: ids.fornecedorA }))).rejects.toBeInstanceOf(RequisicaoInvalida);
    await expect(registrar(saida({ contraparteId: randomUUID() }))).rejects.toBeInstanceOf(RequisicaoInvalida);
    await root.fornecedor.update({ where: { id: ids.fornecedorB }, data: { ativo: false } });
    await expect(registrar(saida({ contraparteId: ids.fornecedorB }))).rejects.toThrow("inativo");
    await root.fornecedor.update({ where: { id: ids.fornecedorB }, data: { ativo: true } });
  });

  it("a data de emissão não é depois de hoje", async () => {
    await expect(registrar(entrada({ emitidaEm: "2026-11-28" }))).rejects.toThrow("depois de hoje");
  });

  it("quem registra por lado: Fiscal os dois; Contas a receber só a entrada; Contas a pagar nenhum; sem tela, nada", async () => {
    await expect(registrar(entrada(), "receber")).resolves.toBeTruthy();
    await expect(registrar(saida(), "receber")).rejects.toBeInstanceOf(AcessoNegado);
    await expect(registrar(saida(), "pagar")).rejects.toBeInstanceOf(AcessoNegado);
    await expect(registrar(entrada(), "pagar")).rejects.toBeInstanceOf(AcessoNegado);
    await expect(registrar(entrada(), "sem-tela")).rejects.toBeInstanceOf(AcessoNegado);
  });

  it("no banco, o runtime só insere nota registrada por ele mesmo e viva", async () => {
    const id = randomUUID();
    const p = quem("fiscal-m");
    const inserir = (por: string, estado = "viva") => comoRuntime("fiscal-m", (tx) => tx.$executeRaw`
      INSERT INTO public.notas_fiscais (id, tipo, company_id, modelo, numero, emitida_em, valor, client_id, registrada_por_id, estado)
      VALUES (${id}::uuid, 'entrada', 'plugga', 'nfe', ${numero()}, ${AGORA}, 10, ${ids.clienteA}::uuid, ${por}::uuid, ${estado}::public.nota_fiscal_estado)`);
    await expect(inserir(quem("fiscal-g").id)).rejects.toThrow();
    await expect(inserir(p.id, "excluida")).rejects.toThrow();
    await expect(inserir(p.id)).resolves.toBe(1);
  });

  it("o INSERT da nota cria exatamente um marco de registro, com o autor e o instante da própria linha", async () => {
    const id = await registrar(entrada(), "fiscal-m", null, ["Aviso do arquivo."]);
    const marcos = await root.$queryRaw<{ tipo: string; por_id: string; em: Date; dados: { avisos: string[] } }[]>`
      SELECT h.tipo, h.por_id, h.em, h.dados FROM public.historico_de_nota_fiscal h WHERE h.nota_fiscal_id = ${id}::uuid`;
    expect(marcos).toHaveLength(1);
    expect(marcos[0]).toMatchObject({ tipo: "registrada", por_id: quem("fiscal-m").id, em: AGORA, dados: { avisos: ["Aviso do arquivo."] } });
  });

  it("um comando que insere várias notas cria um marco por nota", async () => {
    const base = proximo;
    proximo += 3;
    await comoRuntime("fiscal-m", (tx) => tx.$executeRaw`
      INSERT INTO public.notas_fiscais (tipo, company_id, modelo, numero, emitida_em, valor, client_id, registrada_por_id)
      SELECT 'entrada', 'plugga', 'nfe', (${base}::int + g)::text, ${AGORA}, 10, ${ids.clienteA}::uuid, ${quem("fiscal-m").id}::uuid FROM generate_series(0, 2) g`);
    const porNota = await root.$queryRaw<{ numero: string; marcos: number }[]>`
      SELECT n.numero, count(h.id)::int AS marcos FROM public.notas_fiscais n LEFT JOIN public.historico_de_nota_fiscal h ON h.nota_fiscal_id = n.id AND h.tipo = 'registrada'
      WHERE n.numero IN (${String(base)}, ${String(base + 1)}, ${String(base + 2)}) AND n.company_id = 'plugga' GROUP BY n.numero ORDER BY n.numero`;
    expect(porNota.map((n) => n.marcos)).toEqual([1, 1, 1]);
  });

  it("o marco de registro não se grava à mão, por papel nenhum, nem em duplicidade pelo dono", async () => {
    const id = await registrar(saida(), "fiscal-m");
    const manual = (por: string) => comoRuntime(por, (tx) => tx.$executeRaw`
      INSERT INTO public.historico_de_nota_fiscal (nota_fiscal_id, tipo, por_id) VALUES (${id}::uuid, 'registrada', ${quem(por).id}::uuid)`);
    for (const por of ["fiscal-m", "fiscal-g", "admin", "pagar", "receber", "sem-tela"]) await expect(manual(por), por).rejects.toThrow();
    // Na mesma transação em que a nota nasce, o autor também não consegue escrever o marco: ele é do gatilho.
    const outra = randomUUID();
    await expect(comoRuntime("fiscal-m", async (tx) => {
      await tx.$executeRaw`INSERT INTO public.notas_fiscais (id, tipo, company_id, modelo, numero, emitida_em, valor, client_id, registrada_por_id)
        VALUES (${outra}::uuid, 'entrada', 'plugga', 'nfe', ${numero()}, ${AGORA}, 10, ${ids.clienteA}::uuid, ${quem("fiscal-m").id}::uuid)`;
      await tx.$executeRaw`INSERT INTO public.historico_de_nota_fiscal (nota_fiscal_id, tipo, por_id) VALUES (${outra}::uuid, 'registrada', ${quem("fiscal-m").id}::uuid)`;
    })).rejects.toThrow();
    // O banco só admite um marco de registro por nota, mesmo para o dono.
    await expect(root.$executeRaw`INSERT INTO public.historico_de_nota_fiscal (nota_fiscal_id, tipo, por_id) VALUES (${id}::uuid, 'registrada', ${quem("fiscal-m").id}::uuid)`).rejects.toThrow();
    // E ninguém, a não ser o dono do banco, executa a função do gatilho.
    await expect(comoRuntime("fiscal-g", (tx) => tx.$queryRawUnsafe("SELECT public.notas_fiscais_registrar_marco()"))).rejects.toThrow();
  });

  it("os marcos de alteração só se gravam pela gerência Fiscal, em nome dela", async () => {
    const id = await registrar(saida(), "fiscal-m");
    const marco = (por: string, tipo: string, autor = por) => comoRuntime(por, (tx) => tx.$executeRaw`
      INSERT INTO public.historico_de_nota_fiscal (nota_fiscal_id, tipo, por_id) VALUES (${id}::uuid, ${tipo}, ${quem(autor).id}::uuid)`);
    const alteracoes = ["corrigida", "arquivo_substituido", "cancelada", "excluida", "vinculada", "desvinculada"];
    // Quem só lê as saídas, quem não tem tela e quem registrou sem ser gerente não gravam marco nenhum.
    for (const por of ["pagar", "sem-tela", "fiscal-m"]) for (const tipo of alteracoes) await expect(marco(por, tipo), `${por} / ${tipo}`).rejects.toThrow();
    // O autor tem de ser a própria sessão.
    await expect(marco("fiscal-g", "corrigida", "fiscal-m")).rejects.toThrow();
    for (const tipo of alteracoes) await expect(marco("fiscal-g", tipo), tipo).resolves.toBe(1);
  });

  // ---------------------------------------------------------------- unicidade

  it("número repetido na entrada (mesma empresa, tipo, modelo e série) é recusado com a mensagem clara", async () => {
    const n = numero();
    await registrar(entrada({ numero: n, serie: "2" }));
    const erro = await registrar(entrada({ numero: n, serie: "2", contraparteId: ids.clienteB })).catch((e: unknown) => e);
    expect(erro).toBeInstanceOf(Conflito);
    expect((erro as Conflito).mensagemParaUsuario).toBe(`A Plugga já emitiu a nota nº ${n}, em 20/11/2026, para ${marca} Cliente A.`);
    expect((erro as Conflito).detalhes?.[0]?.campo).toBe("numero");
  });

  it("o mesmo número vale em outra série, outro modelo ou outra empresa", async () => {
    const n = numero();
    await registrar(entrada({ numero: n, serie: "3" }));
    await expect(registrar(entrada({ numero: n, serie: "4" }))).resolves.toBeTruthy();
    await expect(registrar(entrada({ numero: n, serie: "3", modelo: "nfse" }))).resolves.toBeTruthy();
  });

  it("na saída o emitente é o fornecedor: o mesmo número de outro fornecedor vale; do mesmo, não", async () => {
    const n = numero();
    await registrar(saida({ numero: n }));
    await expect(registrar(saida({ numero: n, contraparteId: ids.fornecedorB }))).resolves.toBeTruthy();
    const erro = await registrar(saida({ numero: n })).catch((e: unknown) => e);
    expect((erro as Conflito).mensagemParaUsuario).toBe(`A nota nº ${n} de ${marca} Fornecedor A já está registrada na Waze Energia, emitida em 20/11/2026.`);
  });

  it("a chave de acesso é única", async () => {
    const chave = String(Math.floor(Math.random() * 1e15)).padStart(44, "7");
    const primeira = await registrar(entrada({ chaveDeAcesso: chave }));
    const erro = await registrar(saida({ chaveDeAcesso: chave })).catch((e: unknown) => e);
    expect(erro).toBeInstanceOf(Conflito);
    expect((erro as Conflito).detalhes?.[0]?.campo).toBe("chaveDeAcesso");
    // Excluída por engano, libera a chave.
    await excluir(primeira);
    await expect(registrar(saida({ chaveDeAcesso: chave }))).resolves.toBeTruthy();
  });

  it("a chave repetida de uma nota de outra empresa não revela número, empresa nem data; da mesma empresa, sim", async () => {
    const chave = chaveNova();
    const n = numero();
    await registrar(entrada({ chaveDeAcesso: chave, numero: n }));
    const deOutraEmpresa = await registrar(saida({ chaveDeAcesso: chave })).catch((e: unknown) => e);
    expect(deOutraEmpresa).toBeInstanceOf(Conflito);
    expect((deOutraEmpresa as Conflito).mensagemParaUsuario).toBe("Esta chave de acesso já está registrada.");
    expect(JSON.stringify((deOutraEmpresa as Conflito).detalhes)).not.toContain(n);
    const daMesmaEmpresa = await registrar(entrada({ chaveDeAcesso: chave, serie: "9" })).catch((e: unknown) => e);
    expect((daMesmaEmpresa as Conflito).mensagemParaUsuario).toBe(`Esta chave de acesso já está registrada na nota nº ${n}.`);
    // Quem só vê o outro lado não enxerga a nota: a resposta também é a genérica (e nunca o número).
    const outroLado = await registrar(saida({ chaveDeAcesso: chave }), "pagar").catch((e: unknown) => e);
    expect(outroLado).toBeInstanceOf(AcessoNegado);
  });

  it("duas gravações ao mesmo tempo: só uma passa", async () => {
    const n = numero();
    const resultados = await Promise.allSettled([registrar(entrada({ numero: n })), registrar(entrada({ numero: n, contraparteId: ids.clienteB }))]);
    expect(resultados.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect(resultados.filter((r) => r.status === "rejected")).toHaveLength(1);
  });

  it("a excluída libera o número; a cancelada continua ocupando", async () => {
    const n = numero();
    await excluir(await registrar(entrada({ numero: n })));
    const nova = await registrar(entrada({ numero: n }));
    await cancelar(nova);
    await expect(registrar(entrada({ numero: n }))).rejects.toBeInstanceOf(Conflito);
  });

  // ---------------------------------------------------------------- vínculo

  it("o lançamento tem de ser da mesma empresa e do mesmo sentido, do mesmo cliente, e acompanha uma nota só", async () => {
    const cobranca = await lancamento("entrada");
    const outroSentido = await lancamento("saida");
    const outraEmpresa = await lancamento("entrada", { empresa: "waze" });
    await expect(registrar(entrada({ lancamentoId: outroSentido.id }))).rejects.toThrow("mesma empresa e do mesmo sentido");
    await expect(registrar(entrada({ lancamentoId: outraEmpresa.id }))).rejects.toThrow("mesma empresa e do mesmo sentido");
    await expect(registrar(entrada({ lancamentoId: cobranca.id, contraparteId: ids.clienteB }))).rejects.toThrow("outro cliente");
    await expect(registrar(entrada({ lancamentoId: randomUUID() }))).rejects.toThrow("não encontrado");
    const id = await registrar(entrada({ lancamentoId: cobranca.id }));
    const nota = await ver(id);
    expect(nota.lancamento).toMatchObject({ id: cobranca.id, codigo: `CR-${String(cobranca.numero).padStart(4, "0")}`, etapa: "nf_emitida", cancelado: false });
    const segunda = await registrar(entrada({ lancamentoId: cobranca.id })).catch((e: unknown) => e);
    expect(segunda).toBeInstanceOf(Conflito);
    expect((segunda as Conflito).mensagemParaUsuario).toMatch(/já tem a nota nº/);
  });

  it("o banco recusa o vínculo de outra empresa ou de outro sentido mesmo sem passar pela aplicação", async () => {
    const cobranca = await lancamento("entrada");
    const p = quem("fiscal-g");
    const inserir = (empresa: string, tipo: string, extra: string) => root.$executeRawUnsafe(`
      INSERT INTO public.notas_fiscais (tipo, company_id, modelo, numero, emitida_em, valor, ${extra === "f" ? "fornecedor_id" : "client_id"}, lancamento_id, registrada_por_id)
      VALUES ('${tipo}', '${empresa}', 'nfe', '${numero()}', now(), 10, '${extra === "f" ? ids.fornecedorA : ids.clienteA}', '${cobranca.id}', '${p.id}')`);
    await expect(inserir("waze", "entrada", "c")).rejects.toThrow();
    await expect(inserir("plugga", "saida", "f")).rejects.toThrow();
    await expect(inserir("plugga", "entrada", "c")).resolves.toBe(1);
  });

  it("o lançamento cancelado não recebe nota", async () => {
    const l = await lancamento("entrada");
    await root.lancamento.update({ where: { id: l.id }, data: { canceladoEm: AGORA, cancelamentoMotivo: "teste" } });
    await expect(registrar(entrada({ lancamentoId: l.id }))).rejects.toThrow("cancelado");
  });

  // Solta, `tem_tela` roda de novo para cada lançamento: 3,6 mil passavam de 14 s, e o limite da transação é de 5 s.
  it("a função dos lançamentos avalia a permissão uma vez por consulta, não por linha", async () => {
    const [funcao] = await root.$queryRaw<{ prosrc: string }[]>`
      SELECT p.prosrc FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
      WHERE n.nspname = 'plugga_security' AND p.proname = 'lancamentos_para_notas'`;
    expect(funcao!.prosrc.match(/tem_tela\(/g)).toHaveLength(2);
    expect(funcao!.prosrc.match(/\(SELECT plugga_security\.tem_tela\(/g)).toHaveLength(2);
  });

  it("as opções oferecem o cliente por busca, o fornecedor, e os lançamentos com o número da nota que já os acompanha", async () => {
    const cobranca = await lancamento("entrada");
    const id = await registrar(entrada({ lancamentoId: cobranca.id, numero: numero() }));
    const nota = await ver(id);
    const ent = await como("fiscal-g", () => repositorio.opcoes(opcoesDasNotasQuerySchema.parse({ tipo: "entrada", empresa: "plugga", busca: `${marca} Cliente` }), quem("fiscal-g").papel));
    expect(ent.contrapartes.map((c) => c.nome).sort()).toEqual([`${marca} Cliente A`, `${marca} Cliente B`]);
    expect(ent.lancamentos.find((l) => l.id === cobranca.id)).toMatchObject({ notaNumero: nota.numero, etapa: "nf_emitida", empresa: "plugga" });
    expect(ent.lancamentos.every((l) => l.empresa === "plugga")).toBe(true);
    const sai = await como("fiscal-g", () => repositorio.opcoes(opcoesDasNotasQuerySchema.parse({ tipo: "saida", busca: `${marca} Fornecedor` }), quem("fiscal-g").papel));
    expect(sai.contrapartes.map((c) => c.nome).sort()).toEqual([`${marca} Fornecedor A`, `${marca} Fornecedor B`]);
    // Sem busca não há cliente a OFERECER (o cadastro é grande demais): as contrapartes pesquisáveis ficam vazias; o cliente dos
    // lançamentos oferecidos vem à parte, em `referenciadas`, só para a tela mostrar o nome ao escolher o lançamento primeiro.
    const semBusca = await como("fiscal-g", () => repositorio.opcoes(opcoesDasNotasQuerySchema.parse({ tipo: "entrada" }), quem("fiscal-g").papel));
    expect(semBusca.contrapartes).toEqual([]);
    const clientesDosLancamentos = new Set(semBusca.lancamentos.map((l) => l.contraparteId).filter(Boolean));
    expect(semBusca.referenciadas.map((c) => c.id).sort()).toEqual([...clientesDosLancamentos].sort());
    expect(semBusca.referenciadas.map((c) => c.id)).toContain(ids.clienteA);
    await expect(como("pagar", () => repositorio.opcoes(opcoesDasNotasQuerySchema.parse({ tipo: "entrada" }), quem("pagar").papel))).rejects.toBeInstanceOf(AcessoNegado);
  });

  it("as opções de saída separam o fornecedor da busca (pesquisável) do fornecedor dos lançamentos oferecidos (só para o nome)", async () => {
    await lancamento("saida", { fornecedorId: ids.fornecedorB });
    const sai = await como("fiscal-g", () => repositorio.opcoes(opcoesDasNotasQuerySchema.parse({ tipo: "saida", busca: `${marca} Fornecedor A` }), quem("fiscal-g").papel));
    // O resultado da busca é só o que casa com ela: o fornecedor B, que só aparece por um lançamento, não é resultado.
    expect(sai.contrapartes.map((c) => c.id)).toEqual([ids.fornecedorA]);
    expect(sai.referenciadas.map((c) => c.id)).toContain(ids.fornecedorB);
    expect(new Set(sai.referenciadas.map((c) => c.id)).size).toBe(sai.referenciadas.length);
  });

  it("a função dos lançamentos, mesmo por ids, respeita empresa, tipo e cliente pedidos", async () => {
    const cobranca = await lancamento("entrada");
    const conta = await lancamento("saida");
    const consulta = (extra: string) => comoRuntime("fiscal-g", (tx) => tx.$queryRawUnsafe<{ id: string }[]>(
      `SELECT id FROM plugga_security.lancamentos_para_notas(ARRAY['${cobranca.id}', '${conta.id}']::uuid[], NULL, ${extra})`));
    expect((await consulta("NULL, NULL, NULL")).map((l) => l.id).sort()).toEqual([cobranca.id, conta.id].sort());
    expect((await consulta("'entrada'::public.financeiro_tipo_lancamento, NULL, NULL")).map((l) => l.id)).toEqual([cobranca.id]);
    expect((await consulta("NULL, 'waze', NULL")).map((l) => l.id)).toEqual([conta.id]);
    expect((await consulta(`NULL, NULL, '${ids.clienteB}'::uuid`)).map((l) => l.id)).toEqual([]);
    expect((await consulta(`NULL, NULL, '${ids.clienteA}'::uuid`)).map((l) => l.id)).toEqual([cobranca.id]);
  });

  // ---------------------------------------------------------------- corrigir

  it("corrigir guarda o antes e o depois de cada campo e o motivo; sem mudança é recusado", async () => {
    const id = await registrar(entrada({ serie: "5" }));
    const antes = await ver(id);
    const nota = await corrigir(id, { motivo: "Valor e série digitados errado.", valor: "2700.50", serie: null, contraparteId: ids.clienteB }).then(() => ver(id));
    expect(nota).toMatchObject({ valor: "2700.50", serie: null, contraparte: { id: ids.clienteB } });
    const item = nota.historico[0]!;
    expect(item).toMatchObject({ tipo: "corrigida", texto: "Valor e série digitados errado." });
    expect(item.campos).toEqual({
      valor: { de: "2640.00", para: "2700.50" },
      serie: { de: "5", para: null },
      contraparte: { de: `${marca} Cliente A`, para: `${marca} Cliente B` },
    });
    expect(antes.registrada.em).toBe(nota.registrada.em);
    await expect(corrigir(id, { motivo: "nada", valor: "2700.50" })).rejects.toThrow("Nada");
    const evento = await root.eventLog.findFirstOrThrow({ where: { entityId: id, eventName: "financeiro.nota_fiscal.corrigida" } });
    expect(evento.payload).toEqual({ campos: ["serie", "valor", "contraparte"], vinculo: false, comArquivo: false });
  });

  it("a nota com XML de NF-e guarda o número, a série e a chave do XML, e a correção dessas três só vale com o XML novo", async () => {
    const n = numero();
    const chave = chaveNova();
    const id = await registrar(entrada({ numero: n, serie: "1", chaveDeAcesso: chave }), "fiscal-g", { chave: `financeiro/notas-fiscais/plugga/${marca}/x.xml`, nome: "x.xml", tamanho: 500, tipo: "application/xml", identidade: { numero: n, serie: "1", chave } });
    const [guardado] = await root.$queryRaw<{ xml_numero: string; xml_serie: string; xml_chave: string }[]>`SELECT xml_numero, xml_serie, xml_chave FROM public.notas_fiscais WHERE id = ${id}::uuid`;
    expect(guardado).toEqual({ xml_numero: n, xml_serie: "1", xml_chave: chave });
    // Corrigir o número sem mandar o XML novo é recusado, e nada muda.
    const novoNumero = numero();
    await expect(corrigir(id, { motivo: "Número errado.", numero: novoNumero })).rejects.toThrow("XML anexado");
    await expect(corrigir(id, { motivo: "Série errada.", serie: "2" })).rejects.toBeInstanceOf(RequisicaoInvalida);
    await expect(corrigir(id, { motivo: "Sem série.", serie: null }), "apagar a série que o XML confirma").rejects.toThrow("série");
    await expect(corrigir(id, { motivo: "Chave errada.", chaveDeAcesso: chaveNova() })).rejects.toBeInstanceOf(RequisicaoInvalida);
    expect((await ver(id)).numero).toBe(n);
    // Outros campos seguem livres, e apagar a chave não contradiz o XML.
    await expect(corrigir(id, { motivo: "Valor.", valor: "9.00" })).resolves.toBeUndefined();
    // Com o XML da nota corrigida, na mesma correção: vale, e a identidade guardada passa a ser a nova.
    const novo = xmlDaNota({ numero: novoNumero, serie: "1", chave });
    await como("fiscal-g", () => repositorio.corrigir(id, editarNotaSchema.parse({ motivo: "Número errado.", numero: novoNumero }), quem("fiscal-g").principal, quem("fiscal-g").papel, AGORA, novo.troca));
    expect(novo.vistas).toEqual([{ numero: novoNumero, serie: "1", chaveDeAcesso: chave }]);
    const depois = await ver(id);
    expect(depois.numero).toBe(novoNumero);
    expect(depois.arquivo).toMatchObject({ formato: "xml" });
    expect(depois.historico.map((h) => h.tipo)).toEqual(expect.arrayContaining(["corrigida", "arquivo_substituido"]));
    // Um XML que não bate com a correção desfaz a correção inteira.
    const errado = xmlDaNota({ numero: numero(), serie: "1", chave });
    await expect(como("fiscal-g", () => repositorio.corrigir(id, editarNotaSchema.parse({ motivo: "Valor.", valor: "11.00", numero: numero() }), quem("fiscal-g").principal, quem("fiscal-g").papel, AGORA, errado.troca))).rejects.toBeInstanceOf(ArquivoRecusado);
    expect((await ver(id)).valor).toBe("9.00");
  });

  it("a nota com XML de NF-e só aceita, na correção ou na troca, outro XML de NF-e: PDF ou XML de outro tipo é recusado", async () => {
    const n = numero();
    const chave = chaveNova();
    const id = await registrar(entrada({ numero: n, serie: "1", chaveDeAcesso: chave }), "fiscal-g", { chave: `financeiro/notas-fiscais/plugga/${marca}/y.xml`, nome: "y.xml", tamanho: 500, tipo: "application/xml", identidade: { numero: n, serie: "1", chave } });
    const pdf: TrocaDeArquivo = { arquivo: { chave: `financeiro/notas-fiscais/plugga/${marca}/${randomUUID()}.pdf`, nome: "d.pdf", tamanho: 100, tipo: "application/pdf", identidade: null }, avisos: [], conferir: () => undefined };
    const outroTipo: TrocaDeArquivo = { arquivo: { ...pdf.arquivo, chave: `financeiro/notas-fiscais/plugga/${marca}/${randomUUID()}.xml`, nome: "m.xml", tipo: "application/xml" }, avisos: ["O XML não é de NF-e."], conferir: () => undefined };
    const novoNumero = numero();
    const executor = quem("fiscal-g");
    // Corrigir o número com um PDF, ou com XML de outro tipo, não vale (nem apaga a identidade do XML anexado).
    for (const troca of [pdf, outroTipo]) {
      await expect(como("fiscal-g", () => repositorio.corrigir(id, editarNotaSchema.parse({ motivo: "Número errado.", numero: novoNumero }), executor.principal, executor.papel, AGORA, troca)), troca.arquivo.nome).rejects.toThrow("XML da NF-e");
      await expect(como("fiscal-g", () => repositorio.trocarArquivo(id, troca, executor.principal, executor.papel, AGORA)), troca.arquivo.nome).rejects.toThrow("XML da NF-e");
    }
    const intacta = await ver(id);
    expect(intacta).toMatchObject({ numero: n, arquivo: { nome: "y.xml", formato: "xml" } });
    const [guardado] = await root.$queryRaw<{ xml_numero: string | null }[]>`SELECT xml_numero FROM public.notas_fiscais WHERE id = ${id}::uuid`;
    expect(guardado?.xml_numero).toBe(n);
    // O XML de NF-e que bate com os valores novos vale (já coberto acima), e uma nota sem XML de NF-e aceita PDF.
    const semXml = await registrar(entrada());
    await expect(como("fiscal-g", () => repositorio.trocarArquivo(semXml, pdf, executor.principal, executor.papel, AGORA))).resolves.toBeUndefined();
  });

  it("a nota com XML de NF-e tem a série do XML: no registro sem série ela vem do XML, e uma série diferente é recusada", async () => {
    const n = numero();
    const chave = chaveNova();
    const xml = { chave: `financeiro/notas-fiscais/plugga/${marca}/s.xml`, nome: "s.xml", tamanho: 500, tipo: "application/xml" as const, identidade: { numero: n, serie: "3", chave } };
    const id = await registrar(entrada({ numero: n, chaveDeAcesso: chave }), "fiscal-g", xml);
    const nota = await ver(id);
    expect(nota.serie).toBe("3");
    expect(nota.historico[0]).toMatchObject({ tipo: "registrada", avisos: ["A série 3 foi preenchida a partir do XML da NF-e."] });
    // Série informada igual à do XML: sem aviso. Diferente: recusada.
    const m = numero();
    const igual = await registrar(entrada({ numero: m, serie: "3", chaveDeAcesso: chaveNova() }), "fiscal-g", { ...xml, chave: `financeiro/notas-fiscais/plugga/${marca}/t.xml`, identidade: { numero: m, serie: "3", chave: chaveNova() } });
    expect((await ver(igual)).historico[0]?.avisos).toEqual([]);
    await expect(registrar(entrada({ serie: "2" }), "fiscal-g", xml)).rejects.toThrow("série");
  });

  it("PATCH com NF-e válida não apaga nem troca a série; sem arquivo, também não; o que não toca a série passa", async () => {
    const n = numero();
    const chave = chaveNova();
    const id = await registrar(entrada({ numero: n, serie: "1", chaveDeAcesso: chave }), "fiscal-g", { chave: `financeiro/notas-fiscais/plugga/${marca}/u.xml`, nome: "u.xml", tamanho: 500, tipo: "application/xml", identidade: { numero: n, serie: "1", chave } });
    const g = quem("fiscal-g");
    const comArquivo = (dados: Record<string, unknown>, serie = "1") => como("fiscal-g", () => repositorio.corrigir(id, editarNotaSchema.parse(dados), g.principal, g.papel, AGORA, xmlDaNota({ numero: n, serie, chave }).troca));
    // Apagar a série junto de uma NF-e válida, ou trocá-la por outra que o XML não confirma, é recusado.
    await expect(comArquivo({ motivo: "Sem série.", serie: null })).rejects.toThrow("série");
    await expect(comArquivo({ motivo: "Série 2.", serie: "2" })).rejects.toThrow("série");
    // A NF-e nova de outra série, sem a correção tocar a série, também não passa: a série da nota é a do XML que fica.
    await expect(comArquivo({ motivo: "Valor.", valor: "7.00" }, "9")).rejects.toBeInstanceOf(ArquivoRecusado);
    // Sem arquivo, apagar a série é recusado; o que não toca a série passa.
    await expect(corrigir(id, { motivo: "Sem série.", serie: null })).rejects.toThrow("série");
    await expect(corrigir(id, { motivo: "Valor.", valor: "8.00" })).resolves.toBeUndefined();
    expect(await ver(id)).toMatchObject({ serie: "1", valor: "8.00" });
  });

  it("a nota cadastrada sem série mas com NF-e anexada recebe a série do XML na primeira correção que não a toca, com marco; a troca do arquivo também preenche", async () => {
    const chave = chaveNova();
    const n = numero();
    const id = randomUUID();
    // Uma nota antiga: tem o XML de NF-e (identidade guardada) mas nasceu sem série.
    await root.$executeRaw`INSERT INTO public.notas_fiscais (id, tipo, company_id, modelo, numero, chave_acesso, emitida_em, valor, client_id, arquivo_chave, arquivo_nome, arquivo_tamanho, arquivo_tipo, xml_numero, xml_serie, xml_chave, registrada_por_id)
      VALUES (${id}::uuid, 'entrada', 'plugga', 'nfe', ${n}, ${chave}, ${AGORA}, 10, ${ids.clienteA}::uuid, ${`financeiro/notas-fiscais/plugga/${marca}/${id}.xml`}, 'a.xml', 500, 'application/xml', ${n}, '4', ${chave}, ${quem("fiscal-g").id}::uuid)`;
    expect((await ver(id)).serie).toBeNull();
    await expect(corrigir(id, { motivo: "Valor.", valor: "11.00" })).resolves.toBeUndefined();
    const nota = await ver(id);
    expect(nota).toMatchObject({ serie: "4", valor: "11.00" });
    expect(nota.historico.find((h) => h.tipo === "corrigida")?.campos).toMatchObject({ serie: { de: null, para: "4" }, valor: { de: "10.00", para: "11.00" } });
    // Trocar o arquivo de uma nota sem série por um XML de NF-e também preenche a série, com marco.
    const m = numero();
    const semSerie = await registrar(entrada({ numero: m }));
    const xml = xmlDaNota({ numero: m, serie: "6", chave: chaveNova() });
    await como("fiscal-g", () => repositorio.trocarArquivo(semSerie, xml.troca, quem("fiscal-g").principal, quem("fiscal-g").papel, AGORA));
    const trocada = await ver(semSerie);
    expect(trocada.serie).toBe("6");
    expect(trocada.historico.map((h) => h.tipo)).toEqual(expect.arrayContaining(["corrigida", "arquivo_substituido"]));
  });

  it("trocar o XML confere a identidade com a nota como ela está sob o lock, não como estava na leitura anterior", async () => {
    const n = numero();
    const chave = chaveNova();
    const id = await registrar(entrada({ numero: n, serie: "1", chaveDeAcesso: chave }));
    // Uma correção muda o número antes da troca...
    const outroNumero = numero();
    await corrigir(id, { motivo: "Número errado.", numero: outroNumero });
    // ...e o XML do número antigo, que a leitura anterior aprovaria, é recusado: a conferência vê o número novo.
    const antigo = xmlDaNota({ numero: n, serie: "1", chave });
    await expect(como("fiscal-g", () => repositorio.trocarArquivo(id, antigo.troca, quem("fiscal-g").principal, quem("fiscal-g").papel, AGORA))).rejects.toBeInstanceOf(ArquivoRecusado);
    expect(antigo.vistas).toEqual([{ numero: outroNumero, serie: "1", chaveDeAcesso: chave }]);
    expect((await ver(id)).arquivo).toBeNull();
    // O XML do número certo passa, e a nota fica com a identidade dele.
    const certo = xmlDaNota({ numero: outroNumero, serie: "1", chave });
    await como("fiscal-g", () => repositorio.trocarArquivo(id, certo.troca, quem("fiscal-g").principal, quem("fiscal-g").papel, AGORA));
    expect((await ver(id)).arquivo).toMatchObject({ formato: "xml" });
    const [guardado] = await root.$queryRaw<{ xml_numero: string }[]>`SELECT xml_numero FROM public.notas_fiscais WHERE id = ${id}::uuid`;
    expect(guardado?.xml_numero).toBe(outroNumero);
  });

  it("corrigir o número para um que já existe é recusado como no registro", async () => {
    const n = numero();
    await registrar(entrada({ numero: n }));
    const id = await registrar(entrada());
    await expect(corrigir(id, { motivo: "Número errado.", numero: n })).rejects.toBeInstanceOf(Conflito);
    const proprio = await ver(id);
    await expect(corrigir(id, { motivo: "Mesmo número, outro valor.", numero: proprio.numero, valor: "1.00" })).resolves.toBeUndefined();
  });

  it("corrigir o vínculo registra vinculada e desvinculada, e uma nota só segura um lançamento", async () => {
    const a = await lancamento("entrada");
    const b = await lancamento("entrada");
    const id = await registrar(entrada({ lancamentoId: a.id }));
    await corrigir(id, { motivo: "Era a outra cobrança.", lancamentoId: b.id });
    const nota = await ver(id);
    expect(nota.lancamento?.id).toBe(b.id);
    expect(nota.historico[0]).toMatchObject({ tipo: "vinculada", campos: { lancamento: { de: `CR-${String(a.numero).padStart(4, "0")}`, para: `CR-${String(b.numero).padStart(4, "0")}` } } });
    await corrigir(id, { motivo: "Sem cobrança.", lancamentoId: null });
    expect((await ver(id)).historico[0]).toMatchObject({ tipo: "desvinculada" });
    // O lançamento solto fica livre para outra nota.
    await expect(registrar(entrada({ lancamentoId: b.id }))).resolves.toBeTruthy();
  });

  it("o vínculo não sai de um lançamento que já passou da etapa da NF", async () => {
    const l = await lancamento("entrada", { etapa: "boleto_gerado" });
    const id = await registrar(entrada({ lancamentoId: l.id }));
    await expect(corrigir(id, { motivo: "Soltar.", lancamentoId: null })).rejects.toBeInstanceOf(EstadoInvalido);
  });

  it("corrigir, cancelar e excluir são da gerência: a tela Fiscal sem gerência, Contas a receber e a pagar não alteram", async () => {
    const id = await registrar(entrada());
    for (const por of ["fiscal-m", "receber"]) {
      await expect(corrigir(id, { motivo: "Tentativa.", valor: "1.00" }, por)).rejects.toBeInstanceOf(AcessoNegado);
      await expect(cancelar(id, por)).rejects.toBeInstanceOf(AcessoNegado);
      await expect(excluir(id, por)).rejects.toBeInstanceOf(AcessoNegado);
    }
    expect((await ver(id, "fiscal-m")).pode).toEqual({ corrigir: false, cancelar: false, excluir: false });
    await expect(corrigir(id, { motivo: "Admin pode.", valor: "1.00" }, "admin")).resolves.toBeUndefined();
  });

  it("no banco, o UPDATE é da gerência e nada se apaga", async () => {
    const id = await registrar(entrada());
    const atualizar = (por: string) => comoRuntime(por, (tx) => tx.$executeRaw`UPDATE public.notas_fiscais SET valor = 5 WHERE id = ${id}::uuid`);
    expect(await atualizar("fiscal-m")).toBe(0);
    expect(await atualizar("receber")).toBe(0);
    expect(await atualizar("fiscal-g")).toBe(1);
    for (const por of ["fiscal-g", "admin"]) {
      await expect(comoRuntime(por, (tx) => tx.$executeRaw`DELETE FROM public.notas_fiscais WHERE id = ${id}::uuid`)).rejects.toThrow();
      await expect(comoRuntime(por, (tx) => tx.$executeRaw`DELETE FROM public.historico_de_nota_fiscal`)).rejects.toThrow();
      await expect(comoRuntime(por, (tx) => tx.$executeRaw`UPDATE public.historico_de_nota_fiscal SET texto = 'x'`)).rejects.toThrow();
    }
  });

  it("tipo, empresa e quem registrou não mudam, nem pelo banco", async () => {
    const id = await registrar(entrada());
    for (const coluna of ["tipo = 'saida'", "company_id = 'waze'", "registrada_em = now() - interval '1 day'"]) {
      await expect(root.$executeRawUnsafe(`UPDATE public.notas_fiscais SET ${coluna} WHERE id = '${id}'`)).rejects.toThrow();
    }
  });

  // ---------------------------------------------------------------- cancelar e excluir

  it("cancelar com motivo deixa a nota na lista, com selo, sem vínculo, e libera o lançamento", async () => {
    const l = await lancamento("entrada");
    const id = await registrar(entrada({ lancamentoId: l.id }));
    await cancelar(id);
    const nota = await ver(id);
    expect(nota).toMatchObject({ estado: "cancelada", lancamento: null, cancelada: { motivo: "Emitida em duplicidade." }, pode: { corrigir: false, cancelar: false, excluir: false } });
    expect(nota.historico[0]).toMatchObject({ tipo: "cancelada", texto: "Emitida em duplicidade.", campos: { lancamento: { de: `CR-${String(l.numero).padStart(4, "0")}`, para: null } } });
    await expect(registrar(entrada({ lancamentoId: l.id }))).resolves.toBeTruthy();
    // Cancelada não muda mais: nem pela aplicação, nem pelo banco.
    await expect(corrigir(id, { motivo: "Tarde demais.", valor: "1.00" })).rejects.toBeInstanceOf(EstadoInvalido);
    await expect(cancelar(id)).rejects.toBeInstanceOf(EstadoInvalido);
    await expect(excluir(id)).rejects.toBeInstanceOf(EstadoInvalido);
    await expect(root.$executeRawUnsafe(`UPDATE public.notas_fiscais SET valor = 9 WHERE id = '${id}'`)).rejects.toThrow("não muda mais");
  });

  it.each(["cancelar", "excluir"])("estorno de despesa mantém a nota e libera %s", async (acao) => {
    const { id } = await lancamento("saida");
    await root.lancamento.update({ where: { id }, data: { etapa: "paga", aprovadoEm: AGORA, forma: "pix", pagoEm: AGORA, pagamentoRegistradoEm: AGORA } });
    const nota = await registrar(saida({ lancamentoId: id }));
    const antes = await ver(nota);
    const agir = acao === "cancelar" ? cancelar : excluir;
    // Só a conciliação impede desvincular a nota de uma saída.
    expect(antes.pode).toMatchObject({ cancelar: true, excluir: true });
    await agirNaFicha(id, { acao: "estornar_pagamento", motivo: "Data errada", pagamentoVisto: (await ficha(id, "admin")).pagamentoVisto }, "admin");
    expect(await ver(nota)).toMatchObject({ id: nota, numero: antes.numero, valor: antes.valor, lancamento: { id }, pode: { cancelar: true, excluir: true } });
    await agir(nota);
  });

  it("cancelar ou excluir é recusado quando o lançamento já passou da etapa da NF", async () => {
    for (const etapa of ["boleto_gerado", "enviada", "recebida"]) {
      const l = await lancamento("entrada", { etapa });
      const id = await registrar(entrada({ lancamentoId: l.id }));
      await expect(cancelar(id)).rejects.toThrow("já passou da etapa da NF");
      await expect(excluir(id)).rejects.toThrow("já passou da etapa da NF");
      // A tela não oferece o que o servidor vai recusar; corrigir continua.
      expect((await ver(id)).pode).toEqual({ corrigir: true, cancelar: false, excluir: false });
    }
    // Na conta a pagar não há boleto nem envio: a mensagem fala do pagamento.
    const paga = await lancamento("saida");
    const dia = new Date("2025-06-16T04:00:00Z");
    await root.lancamento.update({ where: { id: paga.id }, data: { etapa: "conciliada", aprovadoEm: AGORA, forma: "pix", pagoEm: dia, pagamentoRegistradoEm: AGORA, conciliadoEm: AGORA } });
    const daPaga = await registrar(saida({ lancamentoId: paga.id }));
    await expect(cancelar(daPaga)).rejects.toThrow(`CP-${String(paga.numero).padStart(4, "0")} já foi paga e conciliada com o extrato: a nota não pode ser cancelada.`);
    await expect(excluir(daPaga)).rejects.toThrow("já foi paga e conciliada com o extrato: a nota não pode ser excluída.");
    expect((await ver(daPaga)).pode).toEqual({ corrigir: true, cancelar: false, excluir: false });
    const emitida = await lancamento("entrada", { etapa: "nf_emitida" });
    await expect(cancelar(await registrar(entrada({ lancamentoId: emitida.id })))).resolves.toBeUndefined();
  });

  it("cobrança cancelada não está mais em boleto nem envio: a nota continua viva até alguém cancelá-la ou excluí-la", async () => {
    for (const [etapa, encerrar, estado] of [["boleto_gerado", cancelar, "cancelada"], ["enviada", excluir, "excluida"]] as const) {
      const l = await lancamento("entrada", { etapa });
      const id = await registrar(entrada({ lancamentoId: l.id }));
      await root.lancamento.update({ where: { id: l.id }, data: { canceladoEm: AGORA, cancelamentoMotivo: "Contrato encerrado." } });
      // Cancelar a conta não mexe na nota.
      expect(await ver(id)).toMatchObject({ estado: "viva", pode: { corrigir: true, cancelar: true, excluir: true } });
      await encerrar(id);
      expect((await root.$queryRaw<{ estado: string; lancamento_id: string | null }[]>`SELECT estado, lancamento_id FROM public.notas_fiscais WHERE id = ${id}::uuid`)[0]).toEqual({ estado, lancamento_id: null });
      expect(await etapaDe(l.id)).toBe(etapa);
    }
  });

  it("excluir some da lista e da ficha, fica no histórico do banco e libera o lançamento", async () => {
    const l = await lancamento("saida");
    const id = await registrar(saida({ lancamentoId: l.id }));
    await excluir(id);
    await expect(ver(id)).rejects.toBeInstanceOf(NaoEncontrado);
    expect((await listar({ lado: "saida" })).itens.some((n) => n.id === id)).toBe(false);
    const [linha] = await root.$queryRaw<{ estado: string; exclusao_motivo: string; lancamento_id: string | null }[]>`SELECT estado, exclusao_motivo, lancamento_id FROM public.notas_fiscais WHERE id = ${id}::uuid`;
    expect(linha).toEqual({ estado: "excluida", exclusao_motivo: "Registrada por engano.", lancamento_id: null });
    const historico = await root.$queryRaw<{ tipo: string }[]>`SELECT tipo FROM public.historico_de_nota_fiscal WHERE nota_fiscal_id = ${id}::uuid ORDER BY em, tipo`;
    expect(historico.map((h) => h.tipo).sort()).toEqual(["excluida", "registrada"]);
    await expect(registrar(saida({ lancamentoId: l.id }))).resolves.toBeTruthy();
  });

  it("trocar o arquivo guarda a troca no histórico e a nota segue viva", async () => {
    const id = await registrar(saida());
    const novo: ArquivoGuardadoDaNota = { chave: `financeiro/notas-fiscais/${marca}/${randomUUID()}.xml`, nome: "nota.xml", tamanho: 900, tipo: "application/xml" };
    const troca: TrocaDeArquivo = { arquivo: novo, avisos: [], conferir: () => undefined };
    await como("fiscal-g", () => repositorio.trocarArquivo(id, troca, quem("fiscal-g").principal, quem("fiscal-g").papel, AGORA));
    const nota = await ver(id);
    expect(nota.arquivo).toEqual({ nome: "nota.xml", formato: "xml", tamanho: 900 });
    expect(nota.historico[0]).toMatchObject({ tipo: "arquivo_substituido", campos: { arquivo: { de: null, para: "nota.xml" } } });
    expect(await como("fiscal-g", () => repositorio.arquivoDaNota(id, quem("fiscal-g").papel))).toEqual(novo);
    await expect(como("fiscal-m", () => repositorio.trocarArquivo(id, troca, quem("fiscal-m").principal, quem("fiscal-m").papel, AGORA))).rejects.toBeInstanceOf(AcessoNegado);
  });

  // ---------------------------------------------------------------- a ficha da cobrança e a nota

  it("registrar a NF pela ficha cria a nota viva vinculada, leva a cobrança a NF emitida na mesma transação e a ficha a lê", async () => {
    const cobranca = await lancamento("entrada");
    const n = numero();
    await agirNaFicha(cobranca.id, { acao: "registrar_nf", numero: n, emitidaEm: "2026-11-20", valor: "2500.00", modelo: "nfse", serie: "2" });
    expect(await etapaDe(cobranca.id)).toBe("nf_emitida");
    const f = await ficha(cobranca.id);
    expect(f.etapa).toBe("nf_emitida");
    expect(f.nf).toMatchObject({ numero: n, legado: false, registrada: { por: { id: quem("receber").id } } });
    const [nota] = (await listar({ lado: "entrada", busca: n })).itens;
    expect(nota).toMatchObject({ id: f.nf?.notaId, numero: n, serie: "2", modelo: "nfse", valor: "2500.00", emitidaEm: "2026-11-20", estado: "viva", empresa: "plugga", contraparte: { id: ids.clienteA }, lancamento: { id: cobranca.id, etapa: "nf_emitida" } });
    expect(f.linhaDoTempo.map((e) => e.resumo)).toContain(`NF nº ${n} registrada`);
    expect((await historicoDoLancamento(cobranca.id)).map((h) => h.tipo)).toEqual(["nf_vinculada"]);
    // As colunas antigas ficam só para leitura: a ficha não as escreve mais.
    const [legado] = await root.$queryRaw<{ nf_numero: string | null }[]>`SELECT nf_numero FROM public.lancamentos WHERE id = ${cobranca.id}::uuid`;
    expect(legado?.nf_numero).toBeNull();
  });

  it("a ação registrar_nf devolve o id da nota CRIADA nela (o do INSERT da transação), mesmo que outra nota seja vinculada depois", async () => {
    const cobranca = await lancamento("entrada");
    const n1 = numero();
    const id1 = randomUUID();
    const arquivo = (id: string): ArquivoGuardadoDaNota => ({ chave: `financeiro/notas-fiscais/plugga/${id}/a.pdf`, nome: "a.pdf", tamanho: 100, tipo: "application/pdf" });
    const registrar = (id: string, numeroDaNf: string, notaId: string) =>
      como("receber", () => financeiro.executarAcao(id, acaoDoLancamentoSchema.parse({ acao: "registrar_nf", numero: numeroDaNf }), quem("receber").principal, papelNoFinanceiro(quem("receber").principal.acesso), AGORA, { id: notaId, arquivo: arquivo(notaId), avisos: [] }));
    const primeira = await registrar(cobranca.id, n1, id1);
    expect(primeira).toEqual({ notaFiscalCriada: { id: id1 } });
    expect((await ver(id1)).numero).toBe(n1);

    // Sem o objeto da nota na ação (id gerado no repositório), o id devolvido ainda é o da linha inserida.
    const semArquivo = await lancamento("entrada");
    const n0 = numero();
    const devolvida = await agirNaFicha(semArquivo.id, { acao: "registrar_nf", numero: n0 });
    expect(devolvida.notaFiscalCriada?.id).toBeTruthy();
    expect((await ver(devolvida.notaFiscalCriada!.id)).numero).toBe(n0);

    // Outra nota passa a acompanhar a cobrança: a ficha mostra a nova, mas a resposta da primeira ação já deu o id da que ELA criou.
    await cancelar(id1);
    const n2 = numero();
    const id2 = randomUUID();
    const segunda = await registrar(cobranca.id, n2, id2);
    expect(segunda).toEqual({ notaFiscalCriada: { id: id2 } });
    expect((await ficha(cobranca.id)).nf).toMatchObject({ notaId: id2 });
    expect(primeira.notaFiscalCriada?.id).toBe(id1);
    expect((await ver(id1)).estado).toBe("cancelada");

  });

  it("o arquivo da NF é o arquivo DA NOTA: a nota nasce com ele, a ficha o mostra e o lançamento não ganha anexo; a duplicidade desfaz tudo", async () => {
    const cobranca = await lancamento("entrada");
    const n = numero();
    const notaId = randomUUID();
    const arquivo: ArquivoGuardadoDaNota = { chave: `financeiro/notas-fiscais/plugga/${notaId}/d.pdf`, nome: "DANFE 410.pdf", tamanho: 100, tipo: "application/pdf" };
    const quemRegistra = quem("receber");
    const registrarComArquivo = (id: string, numeroDaNf: string, nota: { id: string; arquivo: ArquivoGuardadoDaNota; avisos: string[] }) =>
      como("receber", () => financeiro.executarAcao(id, acaoDoLancamentoSchema.parse({ acao: "registrar_nf", numero: numeroDaNf }), quemRegistra.principal, papelNoFinanceiro(quemRegistra.principal.acesso), AGORA, nota));
    await registrarComArquivo(cobranca.id, n, { id: notaId, arquivo, avisos: ["Aviso do arquivo."] });
    const f = await ficha(cobranca.id);
    expect(f.nf).toMatchObject({ notaId, legado: false, arquivo: { nome: "DANFE 410.pdf", formato: "pdf", tamanho: 100 } });
    expect(f.arquivos.filter((a) => a.tipo === "nf")).toEqual([]);
    expect((await ver(notaId)).arquivo).toEqual({ nome: "DANFE 410.pdf", formato: "pdf", tamanho: 100 });
    expect((await ver(notaId)).historico.at(-1)).toMatchObject({ tipo: "registrada", avisos: ["Aviso do arquivo."] });
    // Número repetido: a ação inteira falha, e nem a nota, nem o arquivo, nem a etapa mudam.
    const outra = await lancamento("entrada");
    const segundoId = randomUUID();
    const segundo = { ...arquivo, chave: `financeiro/notas-fiscais/plugga/${segundoId}/e.pdf` };
    await expect(registrarComArquivo(outra.id, n, { id: segundoId, arquivo: segundo, avisos: [] })).rejects.toBeInstanceOf(Conflito);
    const sobras = await root.$queryRaw<{ total: number }[]>`SELECT count(*)::int AS total FROM public.notas_fiscais WHERE id = ${segundoId}::uuid OR arquivo_chave = ${segundo.chave}`;
    expect(sobras[0]?.total).toBe(0);
    expect(await etapaDe(outra.id)).toBe("gerada");
    expect((await ficha(outra.id)).arquivos).toEqual([]);
  });

  it("sem emissão, valor e modelo na ação, a nota nasce com hoje, o valor da cobrança e NFS-e", async () => {
    const cobranca = await lancamento("entrada");
    const n = numero();
    await agirNaFicha(cobranca.id, { acao: "registrar_nf", numero: n });
    const [nota] = (await listar({ lado: "entrada", busca: n })).itens;
    expect(nota).toMatchObject({ emitidaEm: "2026-11-27", valor: "2640.00", modelo: "nfse", serie: null });
  });

  it("o número repetido na ficha é recusado com a mensagem clara e a cobrança segue gerada", async () => {
    const n = numero();
    await registrar(entrada({ numero: n, modelo: "nfse" }));
    const cobranca = await lancamento("entrada");
    const erro = await agirNaFicha(cobranca.id, { acao: "registrar_nf", numero: n }).catch((e: unknown) => e);
    expect(erro).toBeInstanceOf(Conflito);
    expect(await etapaDe(cobranca.id)).toBe("gerada");
    expect((await listar({ lado: "entrada", busca: n })).itens).toHaveLength(1);
    // Pagar não registra NF de cobrança.
    await expect(agirNaFicha(cobranca.id, { acao: "registrar_nf", numero: numero() }, "pagar")).rejects.toBeInstanceOf(NaoEncontrado);
  });

  it("vincular a nota a uma cobrança gerada leva a cobrança a NF emitida, mesmo por quem só tem a tela Fiscal", async () => {
    const cobranca = await lancamento("entrada");
    const id = await registrar(entrada());
    await corrigir(id, { motivo: "É desta cobrança.", lancamentoId: cobranca.id });
    expect(await etapaDe(cobranca.id)).toBe("nf_emitida");
    expect((await historicoDoLancamento(cobranca.id)).map((h) => h.tipo)).toEqual(["nf_vinculada"]);
    // Registrar a nota já vinculada também leva.
    const outra = await lancamento("entrada");
    await registrar(entrada({ lancamentoId: outra.id }));
    expect(await etapaDe(outra.id)).toBe("nf_emitida");
    // A cobrança que já passou da gerada não volta nem avança por um vínculo novo.
    const adiante = await lancamento("entrada", { etapa: "enviada" });
    await registrar(entrada({ lancamentoId: adiante.id }));
    expect(await etapaDe(adiante.id)).toBe("enviada");
    expect(await historicoDoLancamento(adiante.id)).toEqual([]);
  });

  it("cancelar, excluir ou desvincular a nota em NF emitida devolve a cobrança a gerada, com histórico; trocar o vínculo move a etapa", async () => {
    const a = await lancamento("entrada");
    const b = await lancamento("entrada");
    const c = await lancamento("entrada");
    const idA = await registrar(entrada({ lancamentoId: a.id }));
    expect(await etapaDe(a.id)).toBe("nf_emitida");
    await cancelar(idA);
    expect(await etapaDe(a.id)).toBe("gerada");
    expect((await historicoDoLancamento(a.id)).map((h) => [h.tipo, h.dados.motivo])).toEqual([["nf_vinculada", undefined], ["nf_desvinculada", "cancelada"]]);
    const idB = await registrar(entrada({ lancamentoId: b.id }));
    await excluir(idB);
    expect(await etapaDe(b.id)).toBe("gerada");
    expect((await historicoDoLancamento(b.id)).at(-1)?.dados.motivo).toBe("excluida");
    const idC = await registrar(entrada({ lancamentoId: c.id }));
    const d = await lancamento("entrada");
    await corrigir(idC, { motivo: "Era a outra.", lancamentoId: d.id });
    expect([await etapaDe(c.id), await etapaDe(d.id)]).toEqual(["gerada", "nf_emitida"]);
    await corrigir(idC, { motivo: "Sem cobrança.", lancamentoId: null });
    expect(await etapaDe(d.id)).toBe("gerada");
    const ficha = await como("receber", () => financeiro.obter(d.id, papelNoFinanceiro(quem("receber").principal.acesso), AGORA));
    expect(ficha.linhaDoTempo.map((e) => e.resumo)).toEqual(expect.arrayContaining([expect.stringMatching(/^NF nº \d+ registrada$/), expect.stringMatching(/^NF nº \d+ desvinculada da cobrança$/)]));
  });

  it("o banco não deixa a nota sair de uma cobrança que já passou da NF, por nenhum caminho", async () => {
    const l = await lancamento("entrada", { etapa: "boleto_gerado" });
    const id = await registrar(entrada({ lancamentoId: l.id }));
    await expect(root.$executeRaw`UPDATE public.notas_fiscais SET lancamento_id = NULL WHERE id = ${id}::uuid`).rejects.toThrow("sustenta a cobrança");
    await expect(root.$executeRaw`UPDATE public.notas_fiscais SET estado = 'cancelada', cancelada_em = now(), cancelada_por_id = ${quem("fiscal-g").id}::uuid, cancelamento_motivo = 'x', lancamento_id = NULL WHERE id = ${id}::uuid`).rejects.toThrow("sustenta a cobrança");
    expect(await etapaDe(l.id)).toBe("boleto_gerado");
  });

  it("o registro anterior ao cadastro de notas é só leitura: aparece como legado e não volta a etapa se uma nota vinculada depois sair", async () => {
    const l = await lancamento("entrada", { etapa: "nf_emitida" });
    await root.$executeRaw`UPDATE public.lancamentos SET nf_numero = 'NFS-e 9', nf_registrada_em = ${AGORA}, nf_registrada_por_id = ${quem("fiscal-g").id}::uuid WHERE id = ${l.id}::uuid`;
    const f = await ficha(l.id);
    expect(f.nf).toMatchObject({ numero: "NFS-e 9", notaId: null, legado: true });
    expect(f.linhaDoTempo.map((e) => e.resumo)).toContain("NF NFS-e 9 registrada (registro anterior ao cadastro de notas)");
    const id = await registrar(entrada({ lancamentoId: l.id }));
    expect(await etapaDe(l.id)).toBe("nf_emitida");
    expect((await ficha(l.id)).nf).toMatchObject({ legado: false, notaId: id });
    await cancelar(id);
    expect(await etapaDe(l.id)).toBe("nf_emitida");
    expect((await ficha(l.id)).nf).toMatchObject({ numero: "NFS-e 9", legado: true });
  });

  // ---------------------------------------------------------------- concorrência: a cobrança e a nota

  it("a nota que sai de uma cobrança enquanto o boleto entra não é solta: a trava da cobrança serializa e o gatilho confere o estado sob ela", async () => {
    const l = await lancamento("entrada");
    const id = await registrar(entrada({ lancamentoId: l.id }));
    expect(await etapaDe(l.id)).toBe("nf_emitida");
    // O boleto está sendo registrado (a ficha tem a cobrança travada) quando alguém cancela a nota.
    const boleto = await seguraTransacao(
      async (tx) => { await tx.$queryRaw`SELECT id FROM public.lancamentos WHERE id = ${l.id}::uuid FOR UPDATE`; },
      async (tx) => { await tx.$executeRaw`UPDATE public.lancamentos SET etapa = 'boleto_gerado' WHERE id = ${l.id}::uuid`; },
    );
    const cancelando = cancelar(id).then(() => null, (e: unknown) => e);
    await esperarPorTrava();
    boleto.liberar();
    await boleto.feita;
    const erro = await cancelando;
    expect(String(erro)).toMatch(/sustenta a cobran/);
    expect(await etapaDe(l.id)).toBe("boleto_gerado");
    expect((await ver(id)).estado).toBe("viva");
  });

  it("a nota não se vincula a uma cobrança cancelada no meio do caminho: o gatilho confere o cancelamento sob a trava", async () => {
    const l = await lancamento("entrada");
    const id = await registrar(entrada());
    const cancelamento = await seguraTransacao(
      async (tx) => { await tx.$queryRaw`SELECT id FROM public.lancamentos WHERE id = ${l.id}::uuid FOR UPDATE`; },
      async (tx) => { await tx.$executeRaw`UPDATE public.lancamentos SET cancelado_em = now(), cancelamento_motivo = 'teste' WHERE id = ${l.id}::uuid`; },
    );
    // A conferência da API enxerga a cobrança ainda sem cancelamento (ele não foi confirmado) e segue até o gatilho.
    const vinculando = corrigir(id, { motivo: "É desta cobrança.", lancamentoId: l.id }).then(() => null, (e: unknown) => e);
    await esperarPorTrava();
    cancelamento.liberar();
    await cancelamento.feita;
    expect(String(await vinculando)).toMatch(/cancelado não recebe nota/);
    expect((await ver(id)).lancamento).toBeNull();
    // Registrar já vinculada, com a cobrança cancelada, também é recusado.
    await expect(registrar(entrada({ lancamentoId: l.id }))).rejects.toThrow("cancelado");
  });

  it("a cobrança ganhando a nota por duas vias ao mesmo tempo termina com uma só nota viva e a etapa certa", async () => {
    const l = await lancamento("entrada");
    const n = numero();
    const resultados = await Promise.allSettled([
      agirNaFicha(l.id, { acao: "registrar_nf", numero: n }),
      registrar(entrada({ numero: numero(), lancamentoId: l.id })),
    ]);
    expect(resultados.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    const vivas = await root.$queryRaw<{ total: number }[]>`SELECT count(*)::int AS total FROM public.notas_fiscais WHERE lancamento_id = ${l.id}::uuid AND estado = 'viva'`;
    expect(vivas[0]?.total).toBe(1);
    expect(await etapaDe(l.id)).toBe("nf_emitida");
  });

  it("uma ordem só de travas: identidade fiscal, depois a nota, depois a cobrança — a ficha espera pela identidade sem segurar a cobrança", async () => {
    const l = await lancamento("entrada");
    const n = numero();
    // A tela Fiscal tem a identidade da nota (o número, o emitente) e vai pedir a cobrança: a ficha, que pede as duas, não pode
    // segurar a cobrança enquanto espera pela identidade, ou as duas esperariam uma pela outra.
    const identidade = await seguraTransacao(
      async (tx) => { await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${chaveDaTravaDaIdentidade({ empresa: "plugga", tipo: "entrada", modelo: "nfse", serie: null, fornecedorId: null, numero: n })}))`; },
      async () => undefined,
    );
    const ficha = agirNaFicha(l.id, { acao: "registrar_nf", numero: n }).then(() => null, (e: unknown) => e);
    expect(await esperarPorTrava()).toBe("advisory");
    // A cobrança está livre: quem tem a identidade (a tela) a consegue travar sem esperar.
    await expect(root.$transaction(async (tx) => { await tx.$queryRaw`SELECT id FROM public.lancamentos WHERE id = ${l.id}::uuid FOR UPDATE NOWAIT`; }, { timeout: 5_000 })).resolves.toBeUndefined();
    identidade.liberar();
    await identidade.feita;
    expect(await ficha).toBeNull();
    expect(await etapaDe(l.id)).toBe("nf_emitida");
  });

  it("corrigir e trocar o arquivo também pegam a identidade ANTES da nota: esperam por ela sem segurar a linha da nota", async () => {
    const lerNota = (id: string) => root.$transaction(async (tx) => { await tx.$queryRaw`SELECT id FROM public.notas_fiscais WHERE id = ${id}::uuid FOR UPDATE NOWAIT`; }, { timeout: 5_000 });
    const seguraIdentidade = (n: string, serie: string | null = null) => seguraTransacao(
      async (tx) => { await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${chaveDaTravaDaIdentidade({ empresa: "plugga", tipo: "entrada", modelo: "nfe", serie, fornecedorId: null, numero: n })}))`; },
      async () => undefined,
    );
    // Corrigir o número: a identidade nova é a que se espera; a nota segue livre enquanto isso.
    const id = await registrar(entrada());
    const novoNumero = numero();
    const outraTela = await seguraIdentidade(novoNumero);
    const corrigindo = corrigir(id, { motivo: "Número errado.", numero: novoNumero }).then(() => null, (e: unknown) => e);
    expect(await esperarPorTrava()).toBe("advisory");
    await expect(lerNota(id)).resolves.toBeUndefined();
    outraTela.liberar();
    await outraTela.feita;
    expect(await corrigindo).toBeNull();
    expect((await ver(id)).numero).toBe(novoNumero);
    // Trocar o arquivo de uma nota sem série por um XML de NF-e: a identidade com a série do XML.
    const n = numero();
    const semSerie = await registrar(entrada({ numero: n }));
    const xml = xmlDaNota({ numero: n, serie: "6", chave: chaveNova() });
    const comSerie = await seguraIdentidade(n, "6");
    const trocando = como("fiscal-g", () => repositorio.trocarArquivo(semSerie, xml.troca, quem("fiscal-g").principal, quem("fiscal-g").papel, AGORA)).then(() => null, (e: unknown) => e);
    expect(await esperarPorTrava()).toBe("advisory");
    await expect(lerNota(semSerie)).resolves.toBeUndefined();
    comSerie.liberar();
    await comSerie.feita;
    expect(await trocando).toBeNull();
    expect((await ver(semSerie)).serie).toBe("6");
  });

  it("se a nota mudou de identidade enquanto a correção esperava, ela recusa em vez de gravar sob uma identidade que não travou", async () => {
    const n = numero();
    const id = await registrar(entrada({ numero: n }));
    const outraTela = await seguraTransacao(
      async (tx) => { await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${chaveDaTravaDaIdentidade({ empresa: "plugga", tipo: "entrada", modelo: "nfe", serie: null, fornecedorId: null, numero: n })}))`; },
      async () => undefined,
    );
    const corrigindo = corrigir(id, { motivo: "Valor.", valor: "9.00" }).then(() => null, (e: unknown) => e);
    await esperarPorTrava();
    await root.$executeRaw`UPDATE public.notas_fiscais SET numero = ${numero()} WHERE id = ${id}::uuid`;
    outraTela.liberar();
    await outraTela.feita;
    const erro = await corrigindo;
    expect(erro).toBeInstanceOf(EstadoInvalido);
    expect(String(erro)).toMatch(/mudou/);
    expect((await ver(id)).valor).toBe("2640.00");
  });

  it("toda troca por XML de NF-e pega a identidade antes da nota, mesmo sem série a preencher", async () => {
    const n = numero();
    const chave = chaveNova();
    const id = await registrar(entrada({ numero: n, serie: "1", chaveDeAcesso: chave }));
    const xml = xmlDaNota({ numero: n, serie: "1", chave });
    const outraTela = await seguraTransacao(
      async (tx) => { await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${chaveDaTravaDaIdentidade({ empresa: "plugga", tipo: "entrada", modelo: "nfe", serie: "1", fornecedorId: null, numero: n })}))`; },
      async () => undefined,
    );
    const trocando = como("fiscal-g", () => repositorio.trocarArquivo(id, xml.troca, quem("fiscal-g").principal, quem("fiscal-g").papel, AGORA)).then(() => null, (e: unknown) => e);
    expect(await esperarPorTrava()).toBe("advisory");
    // A nota segue livre enquanto a troca espera a identidade.
    await expect(root.$transaction(async (tx) => { await tx.$queryRaw`SELECT id FROM public.notas_fiscais WHERE id = ${id}::uuid FOR UPDATE NOWAIT`; }, { timeout: 5_000 })).resolves.toBeUndefined();
    outraTela.liberar();
    await outraTela.feita;
    expect(await trocando).toBeNull();
    expect((await ver(id)).arquivo).toMatchObject({ formato: "xml" });
  });

  it("trocar o arquivo recusa se o modelo ou o fornecedor da nota mudaram durante a espera: confere a identidade canônica inteira sob o lock", async () => {
    const n = numero();
    const id = await registrar(saida({ numero: n }));
    const xml = xmlDaNota({ numero: n, serie: "6", chave: chaveNova() });
    const outraTela = await seguraTransacao(
      async (tx) => { await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${chaveDaTravaDaIdentidade({ empresa: "waze", tipo: "saida", modelo: "nfe", serie: "6", fornecedorId: ids.fornecedorA, numero: n })}))`; },
      async () => undefined,
    );
    const trocando = como("fiscal-g", () => repositorio.trocarArquivo(id, xml.troca, quem("fiscal-g").principal, quem("fiscal-g").papel, AGORA)).then(() => null, (e: unknown) => e);
    await esperarPorTrava();
    // Enquanto espera, outro caminho muda o modelo e o fornecedor da nota (série e número seguem os mesmos).
    await root.$executeRaw`UPDATE public.notas_fiscais SET modelo = 'nfse', fornecedor_id = ${ids.fornecedorB}::uuid WHERE id = ${id}::uuid`;
    outraTela.liberar();
    await outraTela.feita;
    const erro = await trocando;
    expect(erro).toBeInstanceOf(EstadoInvalido);
    expect(String(erro)).toMatch(/mudou/);
    expect((await ver(id)).arquivo).toBeNull();
  });

  it("a ficha e a tela registrando a mesma nota ao mesmo tempo nunca dão deadlock: um vence, o outro recebe um conflito claro", async () => {
    for (let rodada = 0; rodada < 8; rodada++) {
      const l = await lancamento("entrada");
      const n = numero();
      const [pelaFicha, pelaTela] = await Promise.allSettled([
        agirNaFicha(l.id, { acao: "registrar_nf", numero: n }),
        registrar(entrada({ numero: n, modelo: "nfse", lancamentoId: l.id })),
      ]);
      const falhas = [pelaFicha, pelaTela].filter((r): r is PromiseRejectedResult => r.status === "rejected");
      expect([pelaFicha, pelaTela].filter((r) => r.status === "fulfilled")).toHaveLength(1);
      expect(String(falhas[0]!.reason), "sem deadlock").not.toMatch(/deadlock|40P01/i);
      // Quem perde recebe o conflito de número (a nota já existe) ou o de etapa (a cobrança já tem a NF): conforme quem chegou primeiro.
      expect([Conflito, EstadoInvalido].some((tipo) => falhas[0]!.reason instanceof tipo), String(falhas[0]!.reason)).toBe(true);
    }
  });

  // ---------------------------------------------------------------- lista e RLS por tela

  it("a lista filtra por empresa, período de emissão e busca (número ou nome), e a mais recente vem primeiro", async () => {
    // Janeiro de 2026 é só deste teste: as outras notas da suíte são de novembro.
    const janela = { de: "2026-01-01", ate: "2026-01-31" };
    const na = numero();
    const nb = numero();
    const a = await registrar(entrada({ emitidaEm: "2026-01-05", numero: na }));
    const b = await registrar(entrada({ emitidaEm: "2026-01-06", numero: nb, contraparteId: ids.clienteB }));
    const c = await registrar(entrada({ emitidaEm: "2026-01-06", numero: numero(), empresa: "waze", contraparteId: ids.clienteB }));
    const ids_ = async (q: Record<string, unknown>) => (await listar({ lado: "entrada", ...janela, ...q })).itens.map((n) => n.id);
    expect(await ids_({})).toEqual([c, b, a]);
    expect(await ids_({ empresa: "plugga" })).toEqual([b, a]);
    expect(await ids_({ de: "2026-01-06", ate: "2026-01-06" })).toEqual([c, b]);
    expect(await ids_({ de: "2026-01-05", ate: "2026-01-05" })).toEqual([a]);
    expect(await ids_({ busca: `${nb.slice(0, 3)}.${nb.slice(3)}` })).toEqual([b]);
    expect(await ids_({ busca: `${marca} Cliente B` })).toEqual([c, b]);
    const s1 = await registrar(saida({ emitidaEm: "2026-01-07" }));
    expect((await listar({ lado: "saida", ...janela, busca: `${marca} Fornecedor A` })).itens.map((n) => n.id)).toEqual([s1]);
    expect((await listar({ lado: "entrada", ...janela, busca: `${marca} Fornecedor A` })).itens).toEqual([]);
  });

  it("o resumo dos dois lados ignora a cancelada, a busca e a excluída, e o saldo é entradas menos saídas", async () => {
    await registrar(entrada({ emitidaEm: "2026-11-20", valor: "100.00" }));
    const recorte = { de: "2026-11-20", ate: "2026-11-20", empresa: "plugga" };
    const antes = await listar({ lado: "entrada", ...recorte });
    const cancelada = await registrar(entrada({ emitidaEm: "2026-11-20", valor: "50.00" }));
    await cancelar(cancelada);
    const excluida = await registrar(entrada({ emitidaEm: "2026-11-20", valor: "70.00" }));
    await excluir(excluida);
    const depois = await listar({ lado: "entrada", ...recorte });
    expect(depois.resumo.entradas?.quantidade).toBe(antes.resumo.entradas!.quantidade);
    expect(depois.resumo.entradas?.total).toBe(antes.resumo.entradas!.total);
    expect(depois.itens.some((n) => n.id === cancelada && n.estado === "cancelada")).toBe(true);
    expect(depois.itens.some((n) => n.id === excluida)).toBe(false);
    expect(depois.total).toBe(antes.total + 1);
    const saldo = new Prisma.Decimal(depois.resumo.entradas!.total).minus(depois.resumo.saidas!.total).toFixed(2);
    expect(depois.resumo.saldo).toBe(saldo);
  });

  it("cada tela vê o seu lado: Fiscal os dois; Contas a receber só as entradas; Contas a pagar só as saídas; sem tela, nenhum", async () => {
    const e = await registrar(entrada());
    const s = await registrar(saida());
    expect((await ver(e, "receber")).id).toBe(e);
    await expect(ver(s, "receber")).rejects.toBeInstanceOf(NaoEncontrado);
    expect((await ver(s, "pagar")).id).toBe(s);
    await expect(ver(e, "pagar")).rejects.toBeInstanceOf(NaoEncontrado);
    await expect(ver(e, "sem-tela")).rejects.toBeInstanceOf(NaoEncontrado);
    // Leve de propósito: a máquina carregada (vários agentes) estourava os 5 s da transação interativa. O que se confere é o recorte por tela, não o
    // volume: poucas linhas na lista (o resumo é do recorte todo, não do limite) e, no banco, só as duas notas deste teste.
    const comoReceber = await listar({ lado: "entrada", limite: 5 }, "receber");
    expect(comoReceber.resumo).toMatchObject({ saidas: null, saldo: null });
    expect(comoReceber.resumo.entradas).not.toBeNull();
    await expect(listar({ lado: "saida" }, "receber")).rejects.toBeInstanceOf(AcessoNegado);
    await expect(listar({ lado: "entrada" }, "sem-tela")).rejects.toBeInstanceOf(AcessoNegado);
    await expect(listar({ lado: "entrada" }, "pagar")).rejects.toBeInstanceOf(AcessoNegado);
    // No banco, a sessão sem tela não enxerga linha nenhuma.
    expect(await comoRuntime("sem-tela", (tx) => tx.$queryRaw`SELECT id FROM public.notas_fiscais WHERE id IN (${e}::uuid, ${s}::uuid)`)).toEqual([]);
    expect((await comoRuntime("pagar", (tx) => tx.$queryRaw<{ id: string }[]>`SELECT id FROM public.notas_fiscais WHERE id IN (${e}::uuid, ${s}::uuid)`)).map((l) => l.id)).toEqual([s]);
  });

  it("quem tem a tela Fiscal lê o nome de quem registrou, e as funções do banco devolvem o mínimo e nada sem tela", async () => {
    const nota = await ver(await registrar(entrada(), "fiscal-m"), "fiscal-g");
    expect(nota.registrada.por?.nome).toBe(`${marca} fiscal-m`);
    const clientes = (nome: string) => comoRuntime(nome, (tx) => tx.$queryRaw<{ name: string }[]>`SELECT name FROM plugga_security.clientes_para_notas(${`${marca} Cliente`}, NULL::uuid[], true)`);
    expect((await clientes("fiscal-g")).length).toBe(2);
    expect((await clientes("receber")).length).toBe(2);
    expect(await clientes("pagar")).toEqual([]);
    expect(await clientes("sem-tela")).toEqual([]);
    const lancs = (nome: string) => comoRuntime(nome, (tx) => tx.$queryRaw<{ id: string }[]>`SELECT id FROM plugga_security.lancamentos_para_notas(NULL::uuid[], NULL, NULL, NULL, NULL)`);
    expect((await lancs("fiscal-g")).length).toBeGreaterThan(0);
    expect(await lancs("sem-tela")).toEqual([]);
    const soSaidas = await comoRuntime("pagar", (tx) => tx.$queryRaw<{ tipo: string }[]>`SELECT DISTINCT tipo FROM plugga_security.lancamentos_para_notas(NULL::uuid[], NULL, NULL, NULL, NULL)`);
    expect(soSaidas.map((l) => l.tipo)).toEqual(["saida"]);
  });

  // ---------------------------------------------------------------- lista da Entrega 5: situação, ordem, página, categoria, motivos e .zip

  const arquivoDe = (nome: string, tipo: "application/pdf" | "application/xml" = "application/pdf"): ArquivoGuardadoDaNota => ({ chave: `financeiro/notas-fiscais/${marca}/${randomUUID()}-${nome}`, nome, tamanho: 500, tipo });
  const idsDa = async (q: Record<string, unknown>, por = "fiscal-g") => (await listar(q, por)).itens.map((n) => n.id);

  it("a situação filtra a lista e o total: todas traz a viva e a cancelada; sem lançamento e sem arquivo, só a viva; canceladas, só a cancelada", async () => {
    // Março de 2025 é só deste teste.
    const janela = { lado: "entrada", de: "2025-03-01", ate: "2025-03-31" };
    const l = await lancamento("entrada");
    const l2 = await lancamento("entrada");
    const completa = await registrar(entrada({ emitidaEm: "2025-03-10", lancamentoId: l.id }), "fiscal-g", arquivoDe("a.pdf"));
    const semLancamento = await registrar(entrada({ emitidaEm: "2025-03-11" }), "fiscal-g", arquivoDe("b.pdf"));
    const semArquivo = await registrar(entrada({ emitidaEm: "2025-03-12", lancamentoId: l2.id }));
    const cancelada = await registrar(entrada({ emitidaEm: "2025-03-13" }));
    await cancelar(cancelada);
    await excluir(await registrar(entrada({ emitidaEm: "2025-03-14" })));

    expect((await idsDa(janela)).sort()).toEqual([completa, semLancamento, semArquivo, cancelada].sort());
    expect((await idsDa({ ...janela, situacao: "todas" })).sort()).toEqual([completa, semLancamento, semArquivo, cancelada].sort());
    // A cancelada não tem lançamento nem arquivo, mas não é pendência: só a viva entra em "sem lançamento" e "sem arquivo".
    expect(await idsDa({ ...janela, situacao: "sem_lancamento" })).toEqual([semLancamento]);
    expect(await idsDa({ ...janela, situacao: "sem_arquivo" })).toEqual([semArquivo]);
    expect(await idsDa({ ...janela, situacao: "canceladas" })).toEqual([cancelada]);
    // O total acompanha o filtro, a busca e a página: é o da paginação.
    expect((await listar({ ...janela })).total).toBe(4);
    expect((await listar({ ...janela, situacao: "sem_lancamento" })).total).toBe(1);
    expect((await listar({ ...janela, situacao: "canceladas" })).total).toBe(1);
    const pagina = await listar({ ...janela, limite: 1, deslocamento: 2 });
    expect(pagina.itens).toHaveLength(1);
    expect(pagina.total).toBe(4);
    const busca = await listar({ ...janela, situacao: "todas", busca: `${marca} Cliente B` });
    expect(busca).toMatchObject({ itens: [], total: 0 });
    // O resumo dos cartões não muda com a situação nem com a página.
    const base = await listar({ ...janela });
    for (const situacao of ["sem_lancamento", "sem_arquivo", "canceladas"]) expect((await listar({ ...janela, situacao })).resumo).toEqual(base.resumo);
    // A situação vale para os dois lados e para quem só vê um deles.
    expect(await idsDa({ ...janela, situacao: "canceladas" }, "receber")).toEqual([cancelada]);
    await expect(listar({ lado: "saida", situacao: "canceladas" }, "receber")).rejects.toBeInstanceOf(AcessoNegado);
  });

  it("a ordem da lista: emissão, número (como inteiro) e valor, nos dois sentidos, com desempate estável", async () => {
    const janela = { lado: "saida", de: "2025-04-01", ate: "2025-04-30" };
    // O fornecedor B é só deste teste na janela; o número 9 vem antes do 10 e do 100 (inteiro, não texto).
    const nove = await registrar(saida({ contraparteId: ids.fornecedorB, numero: "9", emitidaEm: "2025-04-05", valor: "300.00", serie: "7" }));
    const dez = await registrar(saida({ contraparteId: ids.fornecedorB, numero: "10", emitidaEm: "2025-04-20", valor: "100.00", serie: "7" }));
    const cem = await registrar(saida({ contraparteId: ids.fornecedorB, numero: "100", emitidaEm: "2025-04-12", valor: "200.00", serie: "7" }));
    const mesmoDia = await registrar(saida({ contraparteId: ids.fornecedorB, numero: "11", emitidaEm: "2025-04-12", valor: "200.00", serie: "7" }));
    expect(await idsDa(janela)).toEqual([dez, cem, mesmoDia, nove]);
    expect(await idsDa({ ...janela, ordenar: "emissao", ordem: "desc" })).toEqual([dez, cem, mesmoDia, nove]);
    expect(await idsDa({ ...janela, ordenar: "emissao", ordem: "asc" })).toEqual([nove, cem, mesmoDia, dez]);
    expect(await idsDa({ ...janela, ordenar: "numero", ordem: "asc" })).toEqual([nove, dez, mesmoDia, cem]);
    expect(await idsDa({ ...janela, ordenar: "numero", ordem: "desc" })).toEqual([cem, mesmoDia, dez, nove]);
    expect(await idsDa({ ...janela, ordenar: "valor", ordem: "desc" })).toEqual([nove, cem, mesmoDia, dez]);
    expect(await idsDa({ ...janela, ordenar: "valor", ordem: "asc" })).toEqual([dez, cem, mesmoDia, nove]);
  });

  it("as páginas da lista não repetem nem pulam nota, em qualquer ordem, e o total é o mesmo em todas", async () => {
    const janela = { lado: "entrada", de: "2025-05-01", ate: "2025-05-31" };
    // Cinco notas do mesmo dia e do mesmo valor: o desempate decide a ordem, e ela não pode mudar entre uma página e outra.
    for (let i = 0; i < 5; i++) await registrar(entrada({ emitidaEm: "2025-05-15", valor: "10.00" }));
    for (const ordenar of ["emissao", "numero", "valor"]) {
      for (const ordem of ["asc", "desc"]) {
        const inteira = await idsDa({ ...janela, ordenar, ordem });
        expect(inteira).toHaveLength(5);
        const paginas: string[] = [];
        for (let deslocamento = 0; deslocamento < 6; deslocamento += 2) {
          const pagina = await listar({ ...janela, ordenar, ordem, limite: 2, deslocamento });
          expect(pagina.total).toBe(5);
          paginas.push(...pagina.itens.map((n) => n.id));
        }
        expect(paginas).toEqual(inteira);
      }
    }
  });

  it("o lançamento da nota traz o nome da categoria, inclusive para quem só tem a tela Fiscal; sem categoria, nulo", async () => {
    const cobranca = await lancamento("entrada");
    const id = await registrar(entrada({ lancamentoId: cobranca.id, emitidaEm: "2025-06-10" }));
    const categoria = `${marca} 9.07.`;
    const daFicha = await ver(id, "receber");
    expect(daFicha.lancamento?.categoria?.startsWith(categoria)).toBe(true);
    expect((await listar({ lado: "entrada", de: "2025-06-10", ate: "2025-06-10" }, "receber")).itens.find((n) => n.id === id)?.lancamento?.categoria?.startsWith(categoria)).toBe(true);
    // Quem só tem a tela Fiscal recebe a categoria pela função do banco (SECURITY DEFINER), com as mesmas regras de acesso de antes.
    const doFiscal = (await ver(id, "fiscal-g")).lancamento;
    expect(doFiscal).toMatchObject({ codigo: `CR-${String(cobranca.numero).padStart(4, "0")}` });
    expect(doFiscal?.categoria?.startsWith(categoria)).toBe(true);
    const sem = await lancamento("saida");
    await root.lancamento.update({ where: { id: sem.id }, data: { categoriaId: null } });
    const idSaida = await registrar(saida({ lancamentoId: sem.id, emitidaEm: "2025-06-10" }));
    expect((await ver(idSaida, "pagar")).lancamento?.categoria).toBeNull();
  });

  it("as opções dos lançamentos trazem o dia de recebimento (nulo se ainda não recebeu), também para a tela Fiscal", async () => {
    const aberta = await lancamento("entrada");
    const recebida = await lancamento("entrada", { etapa: "recebida" });
    const opcoes = await como("fiscal-g", () => repositorio.opcoes(opcoesDasNotasQuerySchema.parse({ tipo: "entrada", empresa: "plugga" }), quem("fiscal-g").papel));
    expect(opcoes.lancamentos.find((l) => l.id === aberta.id)?.liquidadoEm).toBeNull();
    expect(opcoes.lancamentos.find((l) => l.id === recebida.id)?.liquidadoEm).toBe("2025-06-16");
  });

  it("as opções trazem os motivos de cancelamento já usados: do mais recente ao mais antigo, sem repetição e sem o texto padrão da exclusão", async () => {
    const cancelarComo = async (id: string, motivo: string, minutos: number, por = "fiscal-g") =>
      como(por, () => repositorio.cancelar(id, motivo, quem(por).principal, quem(por).papel, new Date(AGORA.getTime() + minutos * 60_000)));
    const unico = `${marca} motivo`;
    await cancelarComo(await registrar(entrada({ emitidaEm: "2025-07-01" })), `${unico} um`, 61);
    await cancelarComo(await registrar(entrada({ emitidaEm: "2025-07-01" })), `${unico} dois`, 62);
    await cancelarComo(await registrar(entrada({ emitidaEm: "2025-07-01" })), `  ${unico.toUpperCase()}   UM `, 63);
    await cancelarComo(await registrar(entrada({ emitidaEm: "2025-07-01" })), "Registrada por engano.", 64);
    await cancelarComo(await registrar(saida({ emitidaEm: "2025-07-01" })), `${unico} só da saída`, 65);
    const opcoes = (tipo: "entrada" | "saida", por: string) => como(por, () => repositorio.opcoes(opcoesDasNotasQuerySchema.parse({ tipo }), quem(por).papel));
    const doFiscal = (await opcoes("entrada", "fiscal-g")).motivosDeCancelamento;
    // O mais recente de cada texto: "um" na grafia do terceiro cancelamento (sem repetir o primeiro) e o texto padrão fora.
    expect(doFiscal.slice(0, 3)).toEqual([`${unico} só da saída`, `${unico.toUpperCase()} UM`, `${unico} dois`]);
    expect(doFiscal.map((m) => m.toLowerCase()).filter((m) => m === `${unico} um`)).toHaveLength(1);
    expect(doFiscal.some((m) => m.toLowerCase().includes("registrada por engano"))).toBe(false);
    expect(new Set(doFiscal.map((m) => m.toLowerCase())).size).toBe(doFiscal.length);
    expect(doFiscal.length).toBeLessThanOrEqual(30);
    // Quem só alcança um lado só recebe os motivos desse lado.
    const doReceber = (await opcoes("entrada", "receber")).motivosDeCancelamento;
    expect(doReceber).toContain(`${unico} dois`);
    expect(doReceber).not.toContain(`${unico} só da saída`);
    const doPagar = (await opcoes("saida", "pagar")).motivosDeCancelamento;
    expect(doPagar[0]).toBe(`${unico} só da saída`);
    expect(doPagar).not.toContain(`${unico} dois`);
  });

  it("os arquivos para o .zip: só nota com arquivo no formato pedido, viva ou cancelada, nunca a excluída, e só dos lados que a pessoa alcança", async () => {
    const pdf = await registrar(entrada({ emitidaEm: "2025-08-10", numero: "1287" }), "fiscal-g", arquivoDe("danfe.pdf"));
    const xml = await registrar(entrada({ emitidaEm: "2025-08-09" }), "fiscal-g", arquivoDe("nota.xml", "application/xml"));
    const semArquivo = await registrar(entrada({ emitidaEm: "2025-08-08" }));
    const cancelada = await registrar(entrada({ emitidaEm: "2025-08-07" }), "fiscal-g", arquivoDe("cancelada.pdf"));
    await cancelar(cancelada);
    const excluida = await registrar(entrada({ emitidaEm: "2025-08-06" }), "fiscal-g", arquivoDe("excluida.pdf"));
    await excluir(excluida);
    const daSaida = await registrar(saida({ emitidaEm: "2025-08-05" }), "fiscal-g", arquivoDe("saida.pdf"));
    const todas = [pdf, xml, semArquivo, cancelada, excluida, daSaida, randomUUID()];
    const zip = (formato: "todos" | "pdf" | "xml", por = "fiscal-g", dos = todas) => como(por, () => repositorio.arquivosParaZip(dos, formato, quem(por).papel));

    // Do dia de emissão mais antigo ao mais recente.
    const todos = await zip("todos");
    expect(todos.map((a) => a.nome)).toEqual(["saida.pdf", "cancelada.pdf", "nota.xml", "danfe.pdf"]);
    expect(todos[3]).toMatchObject({ tamanho: 500, tipo: "application/pdf", nomeNoZip: `2025-08-10 · NF nº 1287 · ${marca} Cliente A.pdf` });
    expect(todos[0]!.nomeNoZip).toBe(`2025-08-05 · NF nº ${(await ver(daSaida)).numero} · ${marca} Fornecedor A.pdf`);
    expect(todos[2]!.nomeNoZip.endsWith(".xml")).toBe(true);
    expect((await zip("pdf")).map((a) => a.nome)).toEqual(["saida.pdf", "cancelada.pdf", "danfe.pdf"]);
    expect((await zip("xml")).map((a) => a.nome)).toEqual(["nota.xml"]);
    // Quem só alcança as entradas não recebe o arquivo da saída (nem sabe que ela existe); quem só alcança as saídas, o inverso; sem tela, nada.
    expect((await zip("todos", "receber")).map((a) => a.nome)).toEqual(["cancelada.pdf", "nota.xml", "danfe.pdf"]);
    expect((await zip("todos", "pagar")).map((a) => a.nome)).toEqual(["saida.pdf"]);
    expect(await zip("todos", "sem-tela")).toEqual([]);
    expect(await zip("todos", "fiscal-g", [])).toEqual([]);
    expect(await zip("pdf", "fiscal-g", [xml, semArquivo, excluida])).toEqual([]);
  });

});
