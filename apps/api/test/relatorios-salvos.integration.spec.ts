import { randomBytes, randomUUID } from "node:crypto";

import { BadRequestException } from "@nestjs/common";
import {
  criarRelatorioSchema,
  editarRelatorioSchema,
  listarRelatoriosSalvosRespostaSchema,
  relatorioSalvoSchema,
  resolverPeriodo,
  type CriarRelatorio,
  type DefinicaoDoRelatorio,
  type EditarRelatorio,
  type ResumoDoRelatorio,
} from "@plugga/shared";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { AuditAppender } from "../src/audit/audit-appender.js";
import { AcessoNegado, NaoEncontrado } from "../src/common/errors/dominio.js";
import { ZodValidationPipe } from "../src/common/zod-validation.pipe.js";
import type { AuthPrincipal } from "../src/core/auth/auth.types.js";
import { PrismaRelatoriosSalvosRepository } from "../src/financeiro/prisma-relatorios-salvos.repository.js";
import { RelatoriosSalvosService } from "../src/financeiro/relatorios-salvos.service.js";
import type { ResumidorDeRelatorios } from "../src/financeiro/relatorios-salvos.rules.js";
import { contextoBanco } from "../src/prisma/contexto-banco.js";
import { PrismaService } from "../src/prisma/prisma.service.js";
import { assertSafeTestDatabaseUrl } from "./safe-test-environment";

/**
 * Relatórios e modelos da equipe do Financeiro (PLU-360, R4) contra o Postgres. O CRUD roda no login real da
 * aplicação (sem ser dono nem BYPASSRLS), pela sessão de cada pessoa: quem decide o que se lê, edita e apaga é o RLS
 * da tabela, não o controlador. O resumo da lista é do motor da R3a (porta `ResumidorDeRelatorios`): aqui entra um
 * resumidor de teste, que não calcula nada, só prova a ligação.
 *
 *     pnpm --filter @plugga/api test:financeiro
 */
const HABILITADO = process.env.RUN_FINANCEIRO_INTEGRATION_TESTS === "true";
const PRAZO_MS = 90_000;
const AGORA = new Date("2037-04-02T14:00:00Z");

const periodoDeTeste = { atalho: "anterior" } as const;
const resumoVazio = (definicao: DefinicaoDoRelatorio, hoje: string): ResumoDoRelatorio => ({
  periodo: resolverPeriodo(definicao.periodo, hoje), base: "realizado", tipo: null,
  entradas: { total: "0.00", quantidade: 0, maiorCategoria: null }, saidas: { total: "0.00", quantidade: 0, maiorCategoria: null }, saldo: "0.00",
  miniatura: { modelo: "categorias", entradas: { total: "0.00", partes: [] }, saidas: { total: "0.00", partes: [] } },
});

describe.skipIf(!HABILITADO)("relatórios salvos do financeiro no Postgres", () => {
  const prisma = new PrismaService();
  const marca = `rs-${randomUUID().slice(0, 8)}`;
  const login = `${marca.replace(/-/g, "_")}_app`;
  const quemSao = ["admin", "autor", "colega", "gerente", "gerentePagar", "pagar", "crm"] as const;
  type Quem = (typeof quemSao)[number];
  const sessoes = Object.fromEntries(quemSao.map((q) => [q, randomBytes(32).toString("hex")])) as Record<Quem, string>;
  const pessoas = Object.fromEntries(quemSao.map((q) => [q, ""])) as Record<Quem, string>;
  let restrito: PrismaService;
  let servico: RelatoriosSalvosService;
  let repositorio: PrismaRelatoriosSalvosRepository;
  /** O que o resumidor de teste recebeu da última chamada: as definições, na ordem da lista, e o hoje. */
  let recebidoPeloResumidor: { definicoes: readonly DefinicaoDoRelatorio[]; hoje: string } | null = null;
  const resumidor: ResumidorDeRelatorios = {
    resumir: async (definicoes, hoje) => {
      recebidoPeloResumidor = { definicoes, hoje };
      return definicoes.map((d) => resumoVazio(d, hoje));
    },
  };

  const como = <T>(quem: Quem, fazer: () => Promise<T>) => contextoBanco.run({ sessionHash: sessoes[quem], agentHash: undefined }, fazer);
  const principal = (quem: Quem): AuthPrincipal => ({ id: pessoas[quem], kind: "user", acesso: { plataforma: null, departamentos: [] } });
  const nome = (texto: string) => `${marca} ${texto}`;
  const entrada = (texto: string, extra: Partial<CriarRelatorio> = {}): CriarRelatorio =>
    criarRelatorioSchema.parse({ nome: nome(texto), modelo: "categorias", filtros: {}, periodo: periodoDeTeste, ...extra });
  const criar = (quem: Quem, texto: string, extra: Partial<CriarRelatorio> = {}) => como(quem, () => servico.criar(entrada(texto, extra), principal(quem)));
  const editarComo = (quem: Quem, id: string, extra: Partial<EditarRelatorio> & { nome: string }) =>
    como(quem, () => servico.editar(id, editarRelatorioSchema.parse({ modelo: "categorias", filtros: {}, periodo: periodoDeTeste, ...extra }), principal(quem)));
  const eventosDe = (id: string) => prisma.eventLog.findMany({ where: { entityId: id }, orderBy: { occurredAt: "asc" } });
  const nasLinhas = (id: string) => prisma.relatorioDoFinanceiro.findUnique({ where: { id } });

  beforeAll(async () => {
    assertSafeTestDatabaseUrl(process.env.DATABASE_URL!, process.env.CI === "true", process.env.PLUGGA_TEST_DB_PORT);
    await prisma.$connect();
    const papelAdmin = await prisma.role.upsert({ where: { key: "admin" }, create: { key: "admin", name: "Admin" }, update: {} });
    const tela = ["financeiro.relatorios"];
    const perfis: Record<Quem, readonly [string, "membro" | "gerente", string[]] | null> = {
      admin: null,
      autor: ["financeiro", "membro", tela],
      colega: ["financeiro", "membro", tela],
      gerente: ["financeiro", "gerente", tela],
      gerentePagar: ["financeiro", "gerente", ["financeiro.pagar"]],
      pagar: ["financeiro", "membro", ["financeiro.pagar"]],
      crm: ["crm", "membro", ["crm.clientes"]],
    };
    for (const quem of quemSao) {
      const perfil = perfis[quem];
      const pessoa = await prisma.user.create({ data: { email: `${marca}-${quem}@teste.local`, name: `${marca} ${quem}`, ...(perfil ? {} : { platformRoles: { create: { roleId: papelAdmin.id } } }) } });
      if (perfil) await prisma.userDepartamento.create({ data: { userId: pessoa.id, departamento: perfil[0], nivel: perfil[1], telas: perfil[2] } });
      await prisma.session.create({ data: { userId: pessoa.id, tokenHash: sessoes[quem], expiresAt: new Date(Date.now() + 3_600_000), absoluteExpiresAt: new Date(Date.now() + 7_200_000) } });
      pessoas[quem] = pessoa.id;
    }
    // O login real da aplicação: sem ser dono, sem BYPASSRLS, no grupo de runtime.
    const senha = randomBytes(32).toString("hex");
    if (!/^rs_[a-f0-9]+_app$/.test(login)) throw new Error("Login de fixture inválido");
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
    repositorio = new PrismaRelatoriosSalvosRepository(restrito, new AuditAppender());
    servico = new RelatoriosSalvosService(repositorio, resumidor, () => AGORA);
  }, PRAZO_MS);

  afterAll(async () => {
    await restrito?.$disconnect();
    await prisma.relatorioDoFinanceiro.deleteMany({ where: { nome: { startsWith: marca } } });
    await prisma.session.deleteMany({ where: { tokenHash: { in: Object.values(sessoes) } } });
    await prisma.user.deleteMany({ where: { email: { startsWith: marca } } });
    await prisma.$executeRawUnsafe(`DROP ROLE IF EXISTS "${login}"`);
    await prisma.$disconnect();
  }, PRAZO_MS);

  it("o autor cria, abre, edita e apaga; o autor da resposta traz o nome, as datas são do banco e o evento leva só nomes de campos", async () => {
    const criado = relatorioSalvoSchema.parse(await criar("autor", "CRUD", {
      filtros: { empresa: ["plugga"], categoria: ["2.01.01", "2.01.02"], situacao: undefined, base: "vencimento" },
      periodo: { atalho: "trimestre" },
    }));
    expect(criado).toMatchObject({
      especie: "relatorio", nome: nome("CRUD"), modelo: "categorias", periodo: { atalho: "trimestre" },
      filtros: { empresa: ["plugga"], categoria: ["2.01.01", "2.01.02"], base: "vencimento" }, autor: { id: pessoas.autor, nome: `${marca} autor` },
    });
    expect(await como("autor", () => servico.obter(criado.id))).toEqual(criado);
    expect(Date.parse(criado.createdAt)).toBeGreaterThan(Date.now() - 60_000);
    expect(criado.updatedAt).toBe(criado.createdAt);

    // Editar: manda o nome e a definição inteira; o atalho vira datas fixas, os filtros e o modelo mudam, a espécie e o autor ficam.
    const editado = await editarComo("autor", criado.id, {
      nome: nome("CRUD renomeado"), modelo: "fornecedor", filtros: { fornecedor: [randomUUID()], agrupamento: "categorias" },
      periodo: { de: "2037-01-01", ate: "2037-03-31" },
    });
    expect(editado).toMatchObject({
      id: criado.id, especie: "relatorio", nome: nome("CRUD renomeado"), modelo: "fornecedor", periodo: { de: "2037-01-01", ate: "2037-03-31" },
      autor: { id: pessoas.autor, nome: `${marca} autor` }, createdAt: criado.createdAt,
    });
    expect(Date.parse(editado.updatedAt)).toBeGreaterThan(Date.parse(criado.updatedAt));
    const linha = await nasLinhas(criado.id);
    expect(linha).toMatchObject({ atalho: null, criadoPorId: pessoas.autor, especie: "relatorio" });
    expect(linha?.de?.toISOString().slice(0, 10)).toBe("2037-01-01");
    expect(linha?.ate?.toISOString().slice(0, 10)).toBe("2037-03-31");

    // Voltar a um atalho zera as datas (o CHECK do banco exige um OU o outro).
    const denovo = await editarComo("autor", criado.id, { nome: nome("CRUD renomeado"), modelo: "categorias", filtros: {}, periodo: { atalho: "ano" } });
    expect(denovo.periodo).toEqual({ atalho: "ano" });
    expect(await nasLinhas(criado.id)).toMatchObject({ atalho: "ano", de: null, ate: null });

    await como("autor", () => servico.apagar(criado.id, principal("autor")));
    await expect(como("autor", () => servico.obter(criado.id))).rejects.toBeInstanceOf(NaoEncontrado);
    expect(await nasLinhas(criado.id)).toBeNull();

    // A auditoria: criado, alterado (só os nomes dos campos) e excluído; nunca o nome do relatório nem os filtros.
    const eventos = await eventosDe(criado.id);
    expect(eventos.map((e) => e.eventName)).toEqual(["financeiro.relatorio.created", "financeiro.relatorio.updated", "financeiro.relatorio.updated", "financeiro.relatorio.deleted"]);
    expect(eventos[0]?.payload).toEqual({ especie: "relatorio", modelo: "categorias" });
    expect(eventos[1]?.payload).toEqual({ especie: "relatorio", modelo: "fornecedor", campos: ["nome", "modelo", "periodo", "filtros.agrupamento", "filtros.base", "filtros.categoria", "filtros.empresa", "filtros.fornecedor"] });
    expect(eventos[2]?.payload).toEqual({ especie: "relatorio", modelo: "categorias", campos: ["modelo", "periodo", "filtros.agrupamento", "filtros.fornecedor"] });
    expect(eventos[3]?.payload).toEqual({ especie: "relatorio", modelo: "categorias" });
    for (const e of eventos) {
      expect(e).toMatchObject({ entityType: "relatorio_do_financeiro", actorId: pessoas.autor, actorType: "user" });
      expect(JSON.stringify(e.payload)).not.toContain(marca);
    }
  }, PRAZO_MS);

  it("o modelo da equipe é a mesma tabela com a espécie `modelo`; a espécie não muda na edição", async () => {
    const modelo = await criar("autor", "modelo", { especie: "modelo", modelo: "fluxo", filtros: { conta: [randomUUID()] }, periodo: { atalho: "mes" } });
    expect(modelo).toMatchObject({ especie: "modelo", modelo: "fluxo" });
    const editado = await editarComo("autor", modelo.id, { nome: nome("modelo editado"), modelo: "fluxo", filtros: {}, periodo: { atalho: "mes" } });
    expect(editado.especie).toBe("modelo");
    await expect(prisma.$executeRaw`UPDATE relatorios_do_financeiro SET especie = 'relatorio' WHERE id = ${modelo.id}::uuid`).rejects.toThrow();
  }, PRAZO_MS);

  it("outra pessoa com a tela vê, abre e usa o relatório (com o nome do autor), mas não edita nem apaga, e o banco é quem recusa", async () => {
    const meu = await criar("autor", "do autor", { filtros: { empresa: ["waze"] } });
    // Vê na lista e abre, com o autor.
    const lista = await como("colega", () => servico.listar());
    const item = lista.itens.find((i) => i.relatorio.id === meu.id);
    expect(item?.relatorio.autor).toEqual({ id: pessoas.autor, nome: `${marca} autor` });
    expect(await como("colega", () => servico.obter(meu.id))).toEqual(meu);
    // Não edita nem apaga: 403 do serviço (a tradução da recusa do RLS)...
    await expect(editarComo("colega", meu.id, { nome: nome("do colega") })).rejects.toBeInstanceOf(AcessoNegado);
    await expect(como("colega", () => servico.apagar(meu.id, principal("colega")))).rejects.toBeInstanceOf(AcessoNegado);
    expect(await nasLinhas(meu.id)).toMatchObject({ nome: nome("do autor"), criadoPorId: pessoas.autor });
    // ... e a recusa é do banco: o mesmo UPDATE e DELETE direto, com o login runtime e sem controlador, não alcançam a linha.
    const direto = <T>(sql: (tx: Parameters<Parameters<PrismaService["comContexto"]>[0]>[0]) => Promise<T>) => como("colega", () => restrito.comContexto(sql));
    expect(await direto((tx) => tx.relatorioDoFinanceiro.updateMany({ where: { id: meu.id }, data: { nome: nome("forçado") } }))).toEqual({ count: 0 });
    expect(await direto((tx) => tx.relatorioDoFinanceiro.deleteMany({ where: { id: meu.id } }))).toEqual({ count: 0 });
    expect(await nasLinhas(meu.id)).toMatchObject({ nome: nome("do autor") });
    // Cria o próprio, em nome próprio; em nome do autor, não.
    const delaColega = await criar("colega", "do colega");
    expect(delaColega.autor.id).toBe(pessoas.colega);
    await expect(direto((tx) => tx.relatorioDoFinanceiro.create({ data: { criadoPorId: pessoas.autor, especie: "relatorio", nome: nome("em nome do autor"), modelo: "categorias", atalho: "mes" } }))).rejects.toThrow();
    // E o autor também não mexe no do colega.
    await expect(editarComo("autor", delaColega.id, { nome: nome("invadido") })).rejects.toBeInstanceOf(AcessoNegado);
  }, PRAZO_MS);

  it("a gerência do Financeiro com a tela edita e apaga o de qualquer pessoa, sem virar a autora; a gerência sem a tela Relatórios não", async () => {
    const dele = await criar("autor", "da gerência");
    const editado = await editarComo("gerente", dele.id, { nome: nome("da gerência, editado"), filtros: { empresa: ["plugga"] } });
    expect(editado).toMatchObject({ nome: nome("da gerência, editado"), autor: { id: pessoas.autor, nome: `${marca} autor` } });
    expect(await nasLinhas(dele.id)).toMatchObject({ criadoPorId: pessoas.autor });
    // O evento é de quem fez, não do autor.
    expect((await eventosDe(dele.id)).at(-1)).toMatchObject({ eventName: "financeiro.relatorio.updated", actorId: pessoas.gerente });
    // Sem a tela Relatórios, ser da gerência do Financeiro não abre nada: nem ler.
    await expect(como("gerentePagar", () => servico.obter(dele.id))).rejects.toBeInstanceOf(NaoEncontrado);
    await expect(editarComo("gerentePagar", dele.id, { nome: nome("invadido") })).rejects.toBeInstanceOf(NaoEncontrado);
    await como("gerente", () => servico.apagar(dele.id, principal("gerente")));
    expect(await nasLinhas(dele.id)).toBeNull();
    expect((await eventosDe(dele.id)).at(-1)).toMatchObject({ eventName: "financeiro.relatorio.deleted", actorId: pessoas.gerente });
    // O administrador da plataforma também.
    const doAdmin = await criar("colega", "do admin");
    expect((await editarComo("admin", doAdmin.id, { nome: nome("do admin, editado") })).autor.id).toBe(pessoas.colega);
  }, PRAZO_MS);

  it("o autor não se troca: nem pelo login runtime (sem a coluna) nem pelo dono do banco (gatilho)", async () => {
    const meu = await criar("autor", "autor fixo");
    await expect(como("autor", () => restrito.comContexto((tx) => tx.$executeRaw`UPDATE relatorios_do_financeiro SET criado_por_id = ${pessoas.colega}::uuid WHERE id = ${meu.id}::uuid`))).rejects.toThrow();
    await expect(como("gerente", () => restrito.comContexto((tx) => tx.$executeRaw`UPDATE relatorios_do_financeiro SET criado_por_id = ${pessoas.gerente}::uuid WHERE id = ${meu.id}::uuid`))).rejects.toThrow();
    await expect(prisma.relatorioDoFinanceiro.update({ where: { id: meu.id }, data: { criadoPorId: pessoas.colega } })).rejects.toThrow(/não mudam/);
    expect((await nasLinhas(meu.id))?.criadoPorId).toBe(pessoas.autor);
  }, PRAZO_MS);

  it("sem a tela Relatórios: 0 linhas, nada se abre, nada se cria; a função de nomes não devolve ninguém", async () => {
    const existente = await criar("autor", "fechado");
    for (const quem of ["pagar", "crm", "gerentePagar"] as const) {
      const lista = await como(quem, () => servico.listar());
      expect(lista.itens, quem).toEqual([]);
      expect(lista.total, quem).toBe(0);
      await expect(como(quem, () => servico.obter(existente.id)), quem).rejects.toBeInstanceOf(NaoEncontrado);
      await expect(criar(quem, "sem a tela"), quem).rejects.toThrow();
      expect(await como(quem, () => restrito.comContexto((tx) => tx.$queryRaw`SELECT id FROM plugga_security.nomes_dos_autores_de_relatorios(ARRAY[${pessoas.autor}]::uuid[])`)), quem).toEqual([]);
    }
    expect(await prisma.relatorioDoFinanceiro.count({ where: { nome: { startsWith: marca }, criadoPorId: { in: [pessoas.pagar, pessoas.crm, pessoas.gerentePagar] } } })).toBe(0);
    // Quem tem a tela lê os nomes só de quem criou relatório.
    const nomes = await como("colega", () => restrito.comContexto((tx) => tx.$queryRaw<{ id: string; nome: string }[]>`SELECT id, nome FROM plugga_security.nomes_dos_autores_de_relatorios(ARRAY[${pessoas.autor}, ${pessoas.pagar}]::uuid[])`));
    expect(nomes).toEqual([{ id: pessoas.autor, nome: `${marca} autor` }]);
  }, PRAZO_MS);

  it("a lista vem dos mais recentes e leva o resumo de cada um, na ordem, calculado pela porta (o hoje é o de Manaus)", async () => {
    const a = await criar("autor", "lista A", { periodo: { atalho: "mes" } });
    const b = await criar("colega", "lista B", { periodo: { de: "2037-03-01", ate: "2037-03-31" } });
    await editarComo("autor", a.id, { nome: nome("lista A, editada"), periodo: { atalho: "mes" }, filtros: { empresa: ["plugga"] } });
    const resposta = listarRelatoriosSalvosRespostaSchema.parse(await como("colega", () => servico.listar("relatorio")));
    expect(resposta.hoje).toBe("2037-04-02");
    const meus = resposta.itens.filter((i) => [a.id, b.id].includes(i.relatorio.id));
    // O editado por último é o primeiro (updated_at desc).
    expect(meus.map((i) => i.relatorio.id)).toEqual([a.id, b.id]);
    expect(resposta.total).toBeGreaterThanOrEqual(2);
    // A porta recebeu as definições da lista, na ordem, e o hoje; o resumo de cada item é o que ela devolveu para a sua definição.
    expect(recebidoPeloResumidor?.hoje).toBe("2037-04-02");
    expect(recebidoPeloResumidor?.definicoes).toHaveLength(resposta.itens.length);
    expect(recebidoPeloResumidor?.definicoes.map((d) => d.modelo)).toEqual(resposta.itens.map((i) => i.relatorio.modelo));
    expect(meus[0]?.resumo?.periodo).toEqual({ de: "2037-04-01", ate: "2037-04-30" });
    expect(meus[1]?.resumo?.periodo).toEqual({ de: "2037-03-01", ate: "2037-03-31" });
    // O limite da lista corta os mais antigos, e o total diz quantos existem.
    const cortada = await como("colega", () => repositorio.listar(2));
    expect(cortada.itens).toHaveLength(2);
    expect(cortada.total).toBeGreaterThanOrEqual(2);
    expect(cortada.itens.map((i) => i.id)).toEqual(resposta.itens.slice(0, 2).map((i) => i.relatorio.id));
  }, PRAZO_MS);

  it("cada espécie tem o próprio teto: 201+ relatórios novos não escondem o modelo e os modelos não ocupam vaga de card", async () => {
    // Direto no banco, em massa e no passado (2001–2002), para a lista real não mudar para as outras suítes: o modelo é o mais
    // antigo, atrás de 205 relatórios; 205 modelos de massa mostram o teto próprio dos modelos.
    // (O gatilho do banco leva o updated_at a now() em todo UPDATE; por isso o antigo já nasce no passado.)
    const [inserido] = await prisma.$queryRaw<{ id: string }[]>`
      INSERT INTO relatorios_do_financeiro (criado_por_id, especie, nome, modelo, filtros, atalho, created_at, updated_at)
      VALUES (${pessoas.autor}::uuid, 'modelo', ${nome("modelo antigo")}, 'fluxo', '{}'::jsonb, 'mes', timestamptz '2001-01-01 00:00:00+00', timestamptz '2001-01-01 00:00:00+00')
      RETURNING id::text`;
    if (!inserido) throw new Error("o INSERT do modelo antigo não devolveu o id");
    const antigo = { id: inserido.id };
    const massa = (especie: string, quantos: number, inicio: string) => prisma.$executeRaw`
      INSERT INTO relatorios_do_financeiro (criado_por_id, especie, nome, modelo, filtros, atalho, created_at, updated_at)
      SELECT ${pessoas.autor}::uuid, ${especie}, ${marca} || ' massa ' || ${especie} || ' ' || n, 'categorias', '{}'::jsonb, 'mes',
             ${inicio}::timestamptz, ${inicio}::timestamptz + (n || ' minutes')::interval
      FROM generate_series(1, ${quantos}::int) n`;
    await massa("relatorio", 205, "2002-01-01 00:00:00+00");
    await massa("modelo", 205, "2001-06-01 00:00:00+00");
    const relatoriosNoBanco = await prisma.relatorioDoFinanceiro.count({ where: { especie: "relatorio" } });
    const modelosNoBanco = await prisma.relatorioDoFinanceiro.count({ where: { especie: "modelo" } });

    // Os relatórios: 200 (o teto), todos relatórios, só eles resumidos, e o total diz que existem mais.
    const relatorios = listarRelatoriosSalvosRespostaSchema.parse(await como("colega", () => servico.listar("relatorio")));
    expect(relatorios.itens).toHaveLength(200);
    expect(relatorios.itens.every((i) => i.relatorio.especie === "relatorio" && i.resumo !== null)).toBe(true);
    expect(relatorios.total).toBe(relatoriosNoBanco);
    expect(relatorios.total).toBeGreaterThanOrEqual(205);
    expect(recebidoPeloResumidor?.definicoes).toHaveLength(200);

    // Os modelos: o teto é deles, sem resumo, e o resumidor não é chamado para nenhum. O modelo antigo fica de fora só pelo
    // teto dos modelos (205 mais novos), nunca pelos relatórios.
    const modelos = listarRelatoriosSalvosRespostaSchema.parse(await como("colega", () => servico.listar("modelo")));
    expect(modelos.itens).toHaveLength(200);
    expect(modelos.itens.every((i) => i.relatorio.especie === "modelo" && i.resumo === null && i.erro === undefined)).toBe(true);
    expect(modelos.total).toBe(modelosNoBanco);
    expect(recebidoPeloResumidor?.definicoes).toHaveLength(0);

    // Sem os 205 modelos de massa (o caso real: poucos modelos), o modelo mais antigo aparece mesmo atrás de 205 relatórios.
    await prisma.relatorioDoFinanceiro.deleteMany({ where: { nome: { startsWith: `${marca} massa modelo` } } });
    const soModelos = await como("colega", () => servico.listar("modelo"));
    expect(soModelos.itens.map((i) => i.relatorio.id)).toContain(antigo.id);
    const misturada = await como("colega", () => servico.listar());
    expect(misturada.itens.map((i) => i.relatorio.id)).not.toContain(antigo.id);
    await prisma.relatorioDoFinanceiro.deleteMany({ where: { nome: { startsWith: `${marca} massa` } } });
  }, PRAZO_MS);

  it("um resumidor que devolve menos resumos que relatórios não vira lista pela metade", async () => {
    await criar("autor", "para o resumidor");
    const quebrado = new RelatoriosSalvosService(repositorio, { resumir: async () => [] }, () => AGORA);
    await expect(como("autor", () => quebrado.listar())).rejects.toThrow(/número de resumos/);
  }, PRAZO_MS);

  describe("filtros inválidos para o modelo viram 400 antes de chegar ao banco", () => {
    const criarPipe = new ZodValidationPipe(criarRelatorioSchema);
    const editarPipe = new ZodValidationPipe(editarRelatorioSchema);
    const base = { nome: "x", modelo: "categorias", filtros: {}, periodo: { atalho: "mes" } };
    const invalidos: [string, Record<string, unknown>][] = [
      ["campo que o modelo não aceita", { ...base, modelo: "impostos", filtros: { base: "vencimento" } }],
      ["filtro de cliente num modelo de saídas", { ...base, modelo: "fornecedor", filtros: { cliente: [randomUUID()] } }],
      ["lista com mais de 50 ids", { ...base, filtros: { projeto: Array.from({ length: 51 }, () => randomUUID()) } }],
      ["id que não é uuid", { ...base, filtros: { conta: ["nao-e-uuid"] } }],
      ["situação com a base Realizado", { ...base, filtros: { base: "realizado", situacao: "aberta" } }],
      ["atalho e datas juntos", { ...base, periodo: { atalho: "mes", de: "2037-01-01", ate: "2037-01-31" } }],
      ["período sem atalho nem datas", { ...base, periodo: {} }],
      ["data final antes da inicial", { ...base, periodo: { de: "2037-02-01", ate: "2037-01-01" } }],
      ["data fora de 2000–2100", { ...base, periodo: { de: "1999-12-31", ate: "2037-01-01" } }],
      ["modelo desconhecido", { ...base, modelo: "balanco" }],
      ["espécie desconhecida", { ...base, especie: "rascunho" }],
      ["nome em branco", { ...base, nome: "   " }],
      ["nome com mais de 100 caracteres", { ...base, nome: "n".repeat(101) }],
      ["campo extra", { ...base, autor: "outra pessoa" }],
    ];
    for (const [descricao, corpo] of invalidos) {
      it(`POST: ${descricao}`, () => {
        expect(() => criarPipe.transform(corpo)).toThrow(BadRequestException);
      });
    }
    it("PATCH: não aceita a espécie nem o autor (não mudam) e confere os filtros do modelo", () => {
      expect(() => editarPipe.transform({ ...base, especie: "modelo" })).toThrow(BadRequestException);
      expect(() => editarPipe.transform({ ...base, criadoPorId: randomUUID() })).toThrow(BadRequestException);
      expect(() => editarPipe.transform({ ...base, modelo: "impostos", filtros: { situacao: "vencida" } })).toThrow(BadRequestException);
      expect(editarPipe.transform(base)).toMatchObject({ nome: "x", modelo: "categorias" });
    });
  });

  it("o período é um atalho OU duas datas, também no banco (CHECK), e o nome, o modelo e a espécie têm os limites do contrato", async () => {
    const linha = { criadoPorId: pessoas.autor, especie: "relatorio", nome: nome("check"), modelo: "categorias" };
    const tenta = (extra: Record<string, unknown>) => prisma.relatorioDoFinanceiro.create({ data: { ...linha, ...extra } });
    const dia = (texto: string) => new Date(`${texto}T00:00:00Z`);
    await expect(tenta({ atalho: "mes", de: dia("2037-01-01"), ate: dia("2037-01-31") })).rejects.toThrow();
    await expect(tenta({ atalho: "mes", de: dia("2037-01-01") })).rejects.toThrow();
    await expect(tenta({})).rejects.toThrow();
    await expect(tenta({ de: dia("2037-01-01") })).rejects.toThrow();
    await expect(tenta({ ate: dia("2037-01-31") })).rejects.toThrow();
    await expect(tenta({ de: dia("2037-02-01"), ate: dia("2037-01-31") })).rejects.toThrow();
    await expect(tenta({ de: dia("1999-12-31"), ate: dia("2037-01-31") })).rejects.toThrow();
    await expect(tenta({ de: dia("2037-01-01"), ate: dia("2101-01-01") })).rejects.toThrow();
    await expect(tenta({ atalho: "semana" })).rejects.toThrow();
    await expect(tenta({ atalho: "mes", especie: "rascunho" })).rejects.toThrow();
    await expect(tenta({ atalho: "mes", modelo: "balanco" })).rejects.toThrow();
    await expect(tenta({ atalho: "mes", nome: "   " })).rejects.toThrow();
    await expect(tenta({ atalho: "mes", nome: "n".repeat(101) })).rejects.toThrow();
    await expect(tenta({ atalho: "mes", filtros: [] })).rejects.toThrow();
    // O válido entra: atalho, ou as duas datas (os dois dias inclusos, até no mesmo dia).
    const comAtalho = await tenta({ atalho: "mes" });
    const comDatas = await tenta({ de: dia("2037-01-31"), ate: dia("2037-01-31"), nome: nome("check datas") });
    expect([comAtalho.atalho, comDatas.atalho]).toEqual(["mes", null]);
    await expect(prisma.relatorioDoFinanceiro.update({ where: { id: comAtalho.id }, data: { de: dia("2037-01-01"), ate: dia("2037-01-31") } })).rejects.toThrow();
  }, PRAZO_MS);
});
