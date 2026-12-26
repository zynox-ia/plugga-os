import { randomBytes, randomUUID } from "node:crypto";

import { Prisma, PrismaClient } from "@prisma/client";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { assertSafeTestDatabaseUrl } from "./safe-test-environment";

const HABILITADO = process.env.RUN_RLS_INTEGRATION_TESTS === "true";
const PRAZO = 60_000;

// A conexão administrativa prepara fixtures; as asserções usam OUTRO login,
// sem ser dono e sem SET ROLE. Nunca executar em banco compartilhado/produção.
describe.skipIf(!HABILITADO)("RLS: permissões no login real da aplicação", { timeout: PRAZO }, () => {
  const root = new PrismaClient();
  const marca = `rls_${randomBytes(8).toString("hex")}`;
  const logins = { app: `${marca}_app`, auth: `${marca}_auth`, jobs: `${marca}_jobs` };
  const clientes: Partial<Record<keyof typeof logins, PrismaClient>> = {};
  const pessoas = new Map<string, { id: string; hash: string }>();
  const registros = new Map<string, string>();
  const contatos = new Map<string, string>();
  const unidades = new Map<string, string>();
  const idsUsuarios: string[] = [];
  const clientesExtras: string[] = [];
  let ambienteValidado = false;
  let pipelineId: string;
  let etapaId: string;
  let empresaId: string;

  const app = () => clientes.app!;
  const contexto = <T>(pessoa: string, operacao: (tx: Prisma.TransactionClient) => Promise<T>) =>
    app().$transaction(async (tx) => {
      await tx.$executeRaw`SELECT set_config('plugga.session_hash', ${pessoas.get(pessoa)!.hash}, true)`;
      return operacao(tx);
    });
  const meusClientes = (tx: Prisma.TransactionClient) => tx.client.findMany({
    where: { id: { in: [...registros.values()] } }, orderBy: { name: "asc" }, select: { id: true },
  });
  const idsVisiveis = async (pessoa: string) => (await contexto(pessoa, meusClientes)).map((c) => c.id);

  beforeAll(async () => {
    assertSafeTestDatabaseUrl(process.env.DATABASE_URL!, process.env.CI === "true", process.env.PLUGGA_TEST_DB_PORT);
    ambienteValidado = true;
    await root.$connect();
    const [executor] = await root.$queryRaw<{ superuser: boolean }[]>`SELECT rolsuper AS superuser FROM pg_roles WHERE rolname = current_user`;
    expect(executor?.superuser, "Fixtures exigem root do banco local isolado").toBe(true);
    for (const [pool, nome] of Object.entries(logins)) {
      // O identificador tem apenas prefixo fixo + hex gerado; senha só em memória.
      if (!/^rls_[a-f0-9]+_(app|auth|jobs)$/.test(nome)) throw new Error("Login de fixture inválido");
      const senha = randomBytes(32).toString("hex");
      await root.$transaction(async (tx) => {
        await tx.$executeRaw`SELECT set_config('plugga.test_role', ${nome}, true)`;
        await tx.$executeRaw`SELECT set_config('plugga.test_password', ${senha}, true)`;
        await tx.$executeRawUnsafe(`DO $fixture$ BEGIN EXECUTE format('CREATE ROLE %I LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS PASSWORD %L', current_setting('plugga.test_role'), current_setting('plugga.test_password')); END $fixture$`);
      });
      const grupo = { app: "plugga_runtime", auth: "plugga_auth_runtime", jobs: "plugga_jobs_runtime" }[pool]!;
      await root.$executeRawUnsafe(`GRANT ${grupo} TO "${nome}"`);
      const url = new URL(process.env.DATABASE_URL!);
      url.username = nome;
      url.password = senha;
      url.searchParams.set("connection_limit", "2");
      clientes[pool as keyof typeof logins] = new PrismaClient({ datasources: { db: { url: url.toString() } } });
    }
    empresaId = marca;
    await root.company.create({ data: { id: empresaId, name: marca } });
    for (const nome of ["a", "b", "gerente", "misto", "admin", "dev", "sem-tela", "financeiro", "pipeline", "contratos"]) {
      const pessoa = await root.user.create({ data: { name: marca, email: `${marca}-${nome}@teste.local` } });
      idsUsuarios.push(pessoa.id);
      const hash = randomBytes(32).toString("hex");
      pessoas.set(nome, { id: pessoa.id, hash });
      await root.session.create({ data: { userId: pessoa.id, tokenHash: hash, expiresAt: new Date(Date.now() + 3_600_000), absoluteExpiresAt: new Date(Date.now() + 7_200_000) } });
      if (["admin", "dev"].includes(nome)) {
        const key = nome === "dev" ? "desenvolvedor" : "admin";
        const papel = await root.role.upsert({ where: { key }, create: { key, name: key }, update: {} });
        await root.userPlatformRole.createMany({ data: [
          { userId: pessoa.id, roleId: papel.id },
          ...(nome === "dev" ? [{ userId: pessoa.id, roleId: (await root.role.findUniqueOrThrow({ where: { key: "admin" } })).id }] : []),
        ] });
      } else {
        await root.userDepartamento.create({ data: {
          userId: pessoa.id, departamento: nome === "financeiro" ? "financeiro" : "crm",
          nivel: ["gerente", "misto", "financeiro"].includes(nome) ? "gerente" : "membro",
          telas: ["misto", "sem-tela"].includes(nome) ? [] : nome === "financeiro" ? ["financeiro.receber"]
            : nome === "pipeline" ? ["crm.pipelines"] : nome === "contratos" ? ["crm.contratos"] : ["crm.clientes", "crm.pipelines", "crm.contratos"],
        } });
      }
    }
    await root.userDepartamento.create({ data: { userId: pessoas.get("misto")!.id, departamento: "energia-opm", nivel: "membro", telas: ["energia-opm.ciclos"] } });
    for (const nome of ["a", "b", "misto"]) {
      const cliente = await root.client.create({ data: { name: `${marca}-${nome}`, ownerId: pessoas.get(nome)!.id } });
      registros.set(nome, cliente.id);
      const contato = await root.clientContact.create({ data: { name: marca, clientId: cliente.id } });
      contatos.set(nome, contato.id);
      const unidade = await root.consumerUnit.create({ data: { clientId: cliente.id, code: `${marca}-${nome}`, distributor: marca } });
      unidades.set(nome, unidade.id);
    }
    const pipeline = await root.pipeline.create({ data: { companyId: empresaId, name: marca, valueLabel: "Valor", color: "blue", wonLabel: "Ganho", lostLabel: "Perdido", stages: { create: { name: marca, color: "blue", position: 0 } } }, include: { stages: true } });
    pipelineId = pipeline.id;
    etapaId = pipeline.stages[0]!.id;
    for (const nome of ["a", "b"]) {
      await root.pipelineMember.create({ data: { pipelineId, userId: pessoas.get(nome)!.id, role: "vendedor" } });
      const negocio = await root.deal.create({ data: {
        title: marca, ownerId: pessoas.get(nome)!.id, createdById: pessoas.get(nome === "a" ? "b" : "a")!.id,
        pipelineId, stageId: etapaId, clientId: registros.get(nome)!, profile: { create: { name: marca, personType: "pj" } },
        history: { create: { kind: "created", actorId: pessoas.get(nome === "a" ? "b" : "a")!.id } },
      } });
      if (nome === "b") await root.dealConsumerUnit.create({ data: { dealId: negocio.id, consumerUnitId: unidades.get(nome)! } });
    }
  }, PRAZO);

  afterAll(async () => {
    for (const cliente of Object.values(clientes)) await cliente.$disconnect();
    if (!ambienteValidado) {
      await root.$disconnect();
      return;
    }
    if (pipelineId) {
      await root.deal.deleteMany({ where: { pipelineId } });
      await root.pipeline.delete({ where: { id: pipelineId } });
    }
    await root.client.deleteMany({ where: { id: { in: [...registros.values(), ...clientesExtras] } } });
    await root.user.deleteMany({ where: { id: { in: idsUsuarios } } });
    if (empresaId) {
      await root.grupoDeCategorias.deleteMany({ where: { companyId: empresaId } });
      await root.company.delete({ where: { id: empresaId } });
    }
    // Não apagar papéis/catálogos preexistentes nem o event_log append-only.
    for (const nome of Object.values(logins)) await root.$executeRawUnsafe(`DROP ROLE IF EXISTS "${nome}"`);
    await root.$disconnect();
  }, PRAZO);

  it("habilita e força RLS em todos os modelos e mantém os grupos sem bypass", async () => {
    const tabelas = Prisma.dmmf.datamodel.models.map((m) => m.dbName ?? m.name);
    expect(tabelas).toHaveLength(129);
    expect(tabelas).toContain("grupos_de_categorias");
    expect(tabelas).toContain("relatorios_do_financeiro");
    expect(tabelas).toEqual(expect.arrayContaining(["omie_lancamentos", "omie_categorias", "omie_contas_correntes", "extratos_bancarios", "movimentos_do_extrato", "transferencias"]));
    expect(tabelas).toEqual(expect.arrayContaining(["marcos_de_obra", "documentos_de_obra"]));
    expect(tabelas).toContain("pedidos_de_agente");
    expect(tabelas).toEqual(expect.arrayContaining(["distribuidoras", "protocolos", "verificacoes_de_protocolo"]));
    expect(tabelas).toContain("conexoes_google_calendar");
    expect(tabelas).toEqual(expect.arrayContaining(["activities", "activity_rounds", "activity_changes", "activity_round_evidence"]));
    const flags = await root.$queryRaw<{ nome: string; ativo: boolean; forcado: boolean }[]>`
      SELECT c.relname AS nome, c.relrowsecurity AS ativo, c.relforcerowsecurity AS forcado
      FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
      WHERE n.nspname = 'public' AND c.relname = ANY(${tabelas}::text[])`;
    expect(flags).toHaveLength(tabelas.length);
    expect(flags.every((f) => f.ativo && f.forcado)).toBe(true);
    const grupos = await root.$queryRaw<{ seguro: boolean }[]>`SELECT NOT rolsuper AND NOT rolbypassrls AND NOT rolcanlogin AS seguro FROM pg_roles WHERE rolname IN ('plugga_runtime', 'plugga_auth_runtime', 'plugga_jobs_runtime')`;
    expect(grupos).toHaveLength(3);
    expect(grupos.every((g) => g.seguro)).toBe(true);
    const [login] = await app().$queryRaw<{ seguro: boolean; semDono: boolean; semDdl: boolean }[]>`
      SELECT NOT r.rolsuper AND NOT r.rolbypassrls AND NOT r.rolcreaterole AND NOT r.rolcreatedb AS seguro,
        NOT EXISTS (SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace WHERE n.nspname = 'public' AND c.relkind = 'r' AND pg_has_role(current_user, c.relowner, 'MEMBER')) AS "semDono",
        NOT has_schema_privilege(current_user, 'public', 'CREATE') AND NOT has_database_privilege(current_user, current_database(), 'CREATE') AND NOT has_table_privilege(current_user, 'clients', 'TRUNCATE') AS "semDdl"
      FROM pg_roles r WHERE r.rolname = current_user`;
    expect(login).toEqual({ seguro: true, semDono: true, semDdl: true });
    expect(await root.$queryRaw`SELECT
      has_function_privilege(${logins.app}, 'plugga_security.converter_lead_snapshot(uuid)', 'EXECUTE') AS app,
      has_function_privilege(${logins.auth}, 'plugga_security.converter_lead_snapshot(uuid)', 'EXECUTE') AS auth,
      has_function_privilege(${logins.jobs}, 'plugga_security.converter_lead_snapshot(uuid)', 'EXECUTE') AS jobs
    `).toEqual([{ app: true, auth: false, jobs: false }]);
    expect(await root.$queryRaw`SELECT to_regprocedure('plugga_security.converter_lead_snapshot(uuid,boolean)') IS NULL AS ausente`).toEqual([{ ausente: true }]);
    expect(await root.$queryRaw`SELECT prosecdef AS definer FROM pg_proc
      WHERE oid = 'plugga_security.validar_escrita_crm()'::regprocedure`).toEqual([{ definer: false }]);
  });

  it("sem contexto e GUCs forjadas não concedem leitura nem escrita", async () => {
    expect(await app().client.findMany()).toEqual([]);
    await expect(app().client.create({ data: { name: marca } })).rejects.toThrow();
    const linhas = await app().$transaction(async (tx) => {
      await tx.$executeRaw`SELECT set_config('app.user_id', ${pessoas.get("admin")!.id}, true), set_config('plugga.user_id', ${pessoas.get("admin")!.id}, true), set_config('plugga.session_hash', ${randomUUID()}, true), set_config('app.system', 'true', true), set_config('plugga.system', 'true', true)`;
      return tx.client.findMany();
    });
    expect(linhas).toEqual([]);
  });

  it("a tela permite ler e trabalhar registros de outros responsáveis sem apagar autoria", async () => {
    expect(await idsVisiveis("a")).toEqual([...registros.values()]);
    await contexto("a", async (tx) => {
      expect(await tx.client.updateMany({ where: { id: registros.get("b")! }, data: { notes: marca } })).toMatchObject({ count: 1 });
      const contatos = await tx.$queryRaw<{ id: string }[]>`SELECT c.id FROM public.clients c JOIN public.client_contacts cc ON cc.client_id = c.id WHERE c.id = ${registros.get("b")!}::uuid`;
      expect(contatos).toEqual([{ id: registros.get("b") }]);
      const negocios = await tx.deal.findMany({ where: { pipelineId }, include: { profile: true, history: { include: { actor: { select: { id: true, name: true } } } } } });
      expect(negocios).toHaveLength(2);
      const alheio = negocios.find((negocio) => negocio.ownerId === pessoas.get("b")!.id)!;
      expect(alheio.createdById).toBe(pessoas.get("a")!.id);
      expect(alheio.history[0]!.actor).toMatchObject({ id: pessoas.get("a")!.id });
      await tx.deal.update({ where: { id: alheio.id }, data: { title: `${marca} editado` } });
    });
    await expect(contexto("a", (tx) => tx.client.create({ data: { name: marca, ownerId: pessoas.get("b")!.id } }))).rejects.toThrow();
    await expect(contexto("a", (tx) => tx.client.update({ where: { id: registros.get("a")! }, data: { ownerId: pessoas.get("b")!.id } }))).rejects.toThrow();
    await contexto("a", (tx) => tx.clientContact.update({ where: { id: contatos.get("b")! }, data: { name: marca } }));
    expect(await contexto("sem-tela", (tx) => tx.deal.findMany({ where: { pipelineId } }))).toEqual([]);
  });

  it("permite CRUD próprio e escrita de gestão", async () => {
    await contexto("a", async (tx) => {
      const novo = await tx.client.create({ data: { name: marca, ownerId: pessoas.get("a")!.id } });
      clientesExtras.push(novo.id);
      await tx.client.update({ where: { id: novo.id }, data: { notes: "sintético" } });
      await tx.client.delete({ where: { id: novo.id } });
    });
    expect(await contexto("gerente", (tx) => tx.client.updateMany({ where: { id: registros.get("b")! }, data: { notes: "gestão sintética" } }))).toMatchObject({ count: 1 });
  });

  it("Pipelines converte o snapshot sem ler Clientes, contatos ou UCs e preserva vínculos já convertidos", async () => {
    const negocio = await root.deal.create({ data: {
      title: marca, ownerId: pessoas.get("b")!.id, pipelineId, stageId: etapaId,
      profile: { create: { name: `Snapshot ${randomUUID()}`, personType: "pj", email: `${randomUUID()}@sintetico.invalid` } },
      leadContacts: { create: { name: "Contato do snapshot", email: `${randomUUID()}@sintetico.invalid` } },
    }, include: { profile: true, leadContacts: true } });
    try {
      await contexto("pipeline", async (tx) => {
        await tx.$executeRaw`SELECT plugga_security.converter_lead_snapshot(${negocio.id}::uuid)`;
        expect(await tx.client.findMany()).toEqual([]);
        expect(await tx.clientContact.findMany()).toEqual([]);
        expect(await tx.consumerUnit.findMany()).toEqual([]);
        expect(await tx.dealConsumerUnit.findMany({ where: { deal: { pipelineId } } })).toEqual([]);
        const membros = await tx.pipelineMember.findMany({ where: { pipelineId }, include: { user: { select: { id: true, name: true, status: true } } } });
        expect(membros).toHaveLength(2);
      });
      const convertido = await root.deal.findUniqueOrThrow({ where: { id: negocio.id } });
      const clienteId = convertido.clientId!;
      clientesExtras.push(clienteId);
      const cliente = await root.client.findUniqueOrThrow({ where: { id: clienteId }, include: { contacts: true } });
      expect(cliente).toMatchObject({ name: negocio.profile!.name, email: negocio.profile!.email, ownerId: pessoas.get("b")!.id });
      expect(cliente.contacts[0]).toMatchObject({ name: negocio.leadContacts[0]!.name, email: negocio.leadContacts[0]!.email });
      await root.client.update({ where: { id: clienteId }, data: { name: "Cadastro alterado depois", email: "novo@sintetico.invalid" } });
      await contexto("pipeline", async (tx) => {
        const visivel = await tx.deal.findUniqueOrThrow({ where: { id: negocio.id }, include: { profile: true, leadContacts: true, client: true } });
        expect(visivel.client).toBeNull();
        expect(visivel.profile).toEqual(negocio.profile);
        expect(visivel.leadContacts).toEqual(negocio.leadContacts);
        await tx.deal.update({ where: { id: negocio.id }, data: { title: "Lead editado depois da conversão" } });
        await tx.$executeRaw`SELECT plugga_security.converter_lead_snapshot(${negocio.id}::uuid)`;
      });
      expect((await root.deal.findUniqueOrThrow({ where: { id: negocio.id } })).clientId).toBe(clienteId);
      expect(await root.dealHistory.count({ where: { dealId: negocio.id, kind: "client_converted" } })).toBe(1);
      expect(await root.eventLog.count({ where: { entityId: negocio.id, eventName: "commercial.deal.client_converted" } })).toBe(1);
      await expect(contexto("pipeline", (tx) => tx.client.create({ data: { name: marca, ownerId: pessoas.get("pipeline")!.id } }))).rejects.toThrow();
      await expect(contexto("pipeline", (tx) => tx.clientContact.create({ data: { clientId: clienteId, name: marca } }))).rejects.toThrow();
      await expect(contexto("pipeline", (tx) => tx.client.update({ where: { id: clienteId }, data: { notes: marca } }))).rejects.toThrow();
      await expect(contexto("pipeline", (tx) => tx.deal.update({ where: { id: negocio.id }, data: { clientId: registros.get("b")! } }))).rejects.toThrow();
      await expect(contexto("pipeline", (tx) => tx.deal.update({ where: { id: negocio.id }, data: { clientId: null } }))).rejects.toThrow();
      await expect(contexto("pipeline", (tx) => tx.deal.update({ where: { id: negocio.id }, data: { contactId: contatos.get("b")! } }))).rejects.toThrow();
      await expect(contexto("pipeline", (tx) => tx.deal.create({ data: { title: marca, ownerId: pessoas.get("pipeline")!.id, pipelineId, stageId: etapaId, clientId: clienteId } }))).rejects.toThrow();
    } finally {
      await root.deal.delete({ where: { id: negocio.id } });
    }
  });

  it("executa a fatura sem abrir catálogo técnico, outras chaves ou configuração", async () => {
    const integracaoAnterior = await root.integration.findUnique({ where: { key: "openrouter" } });
    const chaveAnterior = await root.segredoDoSistema.findUnique({ where: { chave: "openrouter.api_key" } });
    try {
      await root.integration.upsert({ where: { key: "openrouter" }, create: { key: "openrouter", name: marca, owner: marca, mode: "read_only" }, update: { mode: "read_only" } });
      await root.segredoDoSistema.upsert({ where: { chave: "openrouter.api_key" }, create: { chave: "openrouter.api_key", valorCifrado: "cifra-sintetica", iv: "iv-sintetico", tag: "tag-sintetica", ultimosQuatro: "fake" }, update: { valorCifrado: "cifra-sintetica", iv: "iv-sintetico", tag: "tag-sintetica" } });
      await contexto("a", async (tx) => {
        expect(await tx.integration.findMany()).toEqual([]);
        expect(await tx.segredoDoSistema.findMany()).toEqual([]);
        expect(await tx.$queryRaw`SELECT plugga_security.modo_integracao('openrouter') AS mode`).toEqual([{ mode: "read_only" }]);
        expect(await tx.$queryRaw`SELECT plugga_security.modo_integracao('outra-integracao') AS mode`).toEqual([{ mode: null }]);
        expect(await tx.$queryRaw`SELECT * FROM plugga_security.chave_fatura()`).toEqual([{ valorCifrado: "cifra-sintetica", iv: "iv-sintetico", tag: "tag-sintetica" }]);
        expect(await tx.integration.updateMany({ where: { key: "openrouter" }, data: { mode: "write" } })).toMatchObject({ count: 0 });
      });
      expect(await contexto("sem-tela", (tx) => tx.$queryRaw`SELECT * FROM plugga_security.chave_fatura()`)).toEqual([]);
      expect(await contexto("financeiro", (tx) => tx.$queryRaw`SELECT plugga_security.modo_integracao('openrouter') AS mode`)).toEqual([{ mode: null }]);
    } finally {
      if (integracaoAnterior) await root.integration.update({ where: { id: integracaoAnterior.id }, data: { mode: integracaoAnterior.mode } });
      else await root.integration.deleteMany({ where: { key: "openrouter" } });
      if (chaveAnterior) await root.segredoDoSistema.update({ where: { id: chaveAnterior.id }, data: chaveAnterior });
      else await root.segredoDoSistema.deleteMany({ where: { chave: "openrouter.api_key" } });
    }
  });

  it("segredos técnicos (email.*) são só do desenvolvedor; as demais chaves seguem com o admin", async () => {
    const tecnica = `email.${marca}`;
    const comum = `comum.${marca}`;
    const outrasTecnicas = [`google.${marca}`, `integracao.${marca}`, `openrouter.${marca}`];
    const material = { valorCifrado: "cifra-sintetica", iv: "iv-sintetico", tag: "tag-sintetica", ultimosQuatro: "fake" };
    try {
      await root.segredoDoSistema.createMany({ data: [{ chave: tecnica, ...material }, { chave: comum, ...material }, ...outrasTecnicas.map((chave) => ({ chave, ...material }))] });
      for (const chave of outrasTecnicas) {
        expect(await contexto("admin", (tx) => tx.segredoDoSistema.findMany({ where: { chave } }))).toEqual([]);
        await expect(contexto("admin", (tx) => tx.segredoDoSistema.create({ data: { chave: `${chave}.novo`, ...material } }))).rejects.toThrow();
        expect(await contexto("dev", (tx) => tx.segredoDoSistema.findMany({ where: { chave }, select: { chave: true } }))).toEqual([{ chave }]);
      }

      // Admin não enxerga nem toca o segredo técnico; a chave comum continua dele.
      const doAdmin = await contexto("admin", (tx) => tx.segredoDoSistema.findMany({ where: { chave: { in: [tecnica, comum] } }, select: { chave: true } }));
      expect(doAdmin.map((linha) => linha.chave)).toEqual([comum]);
      await expect(contexto("admin", (tx) => tx.segredoDoSistema.create({ data: { chave: `email.${marca}.novo`, ...material } }))).rejects.toThrow();
      expect(await contexto("admin", (tx) => tx.segredoDoSistema.updateMany({ where: { chave: tecnica }, data: { ultimosQuatro: "troc" } }))).toMatchObject({ count: 0 });
      expect(await contexto("admin", (tx) => tx.segredoDoSistema.deleteMany({ where: { chave: tecnica } }))).toMatchObject({ count: 0 });
      expect(await contexto("admin", (tx) => tx.segredoDoSistema.updateMany({ where: { chave: comum }, data: { ultimosQuatro: "ok01" } }))).toMatchObject({ count: 1 });

      // Desenvolvedor lê e grava os dois.
      const doDev = await contexto("dev", (tx) => tx.segredoDoSistema.findMany({ where: { chave: { in: [tecnica, comum] } }, select: { chave: true } }));
      expect(doDev.map((linha) => linha.chave).sort()).toEqual([comum, tecnica].sort());
      expect(await contexto("dev", (tx) => tx.segredoDoSistema.updateMany({ where: { chave: tecnica }, data: { ultimosQuatro: "dev1" } }))).toMatchObject({ count: 1 });

      // Quem não é da plataforma não vê nenhum dos dois.
      expect(await contexto("gerente", (tx) => tx.segredoDoSistema.findMany({ where: { chave: { in: [tecnica, comum] } } }))).toEqual([]);
    } finally {
      await root.segredoDoSistema.deleteMany({ where: { chave: { in: [tecnica, comum, `email.${marca}.novo`, ...outrasTecnicas, ...outrasTecnicas.map((c) => `${c}.novo`)] } } });
    }
  });

  it("email.resend é só do desenvolvedor, e config_resend entrega só o texto cifrado ao pool de autenticação", async () => {
    const chave = "email.resend";
    const anterior = await root.segredoDoSistema.findUnique({ where: { chave } });
    const material = { valorCifrado: "cifra-sintetica", iv: "iv-sintetico", tag: "tag-sintetica", ultimosQuatro: "fake" };
    const cifrado = [{ valorCifrado: "cifra-sintetica", iv: "iv-sintetico", tag: "tag-sintetica" }];
    const ler = (cliente: PrismaClient) => cliente.$queryRaw<{ valorCifrado: string; iv: string; tag: string }[]>`SELECT * FROM plugga_security.config_resend()`;
    try {
      await root.segredoDoSistema.deleteMany({ where: { chave } });
      await expect(contexto("admin", (tx) => tx.segredoDoSistema.create({ data: { chave, ...material } }))).rejects.toThrow();
      await contexto("dev", (tx) => tx.segredoDoSistema.create({ data: { chave, ...material } }));
      expect(await contexto("dev", (tx) => tx.segredoDoSistema.findMany({ where: { chave }, select: { chave: true } }))).toEqual([{ chave }]);
      for (const pessoa of ["admin", "gerente", "a"]) {
        expect(await contexto(pessoa, (tx) => tx.segredoDoSistema.findMany({ where: { chave } }))).toEqual([]);
        expect(await contexto(pessoa, (tx) => tx.segredoDoSistema.deleteMany({ where: { chave } }))).toMatchObject({ count: 0 });
      }

      expect(await ler(clientes.auth!)).toEqual(cifrado);
      // A função não dá acesso à tabela, e os outros pools não a executam, nem com sessão de desenvolvedor.
      await expect(clientes.auth!.segredoDoSistema.findMany({ where: { chave } })).rejects.toThrow();
      await expect(contexto("dev", (tx) => tx.$queryRaw`SELECT * FROM plugga_security.config_resend()`)).rejects.toThrow();
      await expect(ler(clientes.jobs!)).rejects.toThrow();
      const [forma] = await root.$queryRaw<{ definer: boolean; fixo: boolean; publico: boolean }[]>`
        SELECT p.prosecdef AS definer, coalesce(p.proconfig::text LIKE '%search_path=pg_catalog, pg_temp%', false) AS fixo,
               EXISTS (SELECT 1 FROM aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a WHERE a.grantee = 0 AND a.privilege_type = 'EXECUTE') AS publico
          FROM pg_proc p WHERE p.oid = 'plugga_security.config_resend()'::regprocedure`;
      expect(forma).toEqual({ definer: true, fixo: true, publico: false });
    } finally {
      await root.segredoDoSistema.deleteMany({ where: { chave } });
      if (anterior) await root.segredoDoSistema.create({ data: anterior });
    }
  });

  it("integracao_ativa só diz 'ligada ou não' a quem tem sessão e nunca abre o cofre", async () => {
    const chave = `integracao.${marca}`;
    const consulta = (pessoa: string) => contexto(pessoa, (tx) => tx.$queryRaw<{ ativa: boolean }[]>`SELECT plugga_security.integracao_ativa(${marca}) AS ativa`);
    try {
      expect(await consulta("a")).toEqual([{ ativa: false }]);
      await root.segredoDoSistema.create({ data: { chave, valorCifrado: "cifra-sintetica", iv: "iv-sintetico", tag: "tag-sintetica", ultimosQuatro: "" } });

      // Qualquer pessoa com sessão vê "ligada", mesmo sem alcançar a tabela.
      for (const pessoa of ["a", "gerente", "admin", "dev", "sem-tela"]) expect(await consulta(pessoa)).toEqual([{ ativa: true }]);
      expect(await contexto("a", (tx) => tx.segredoDoSistema.findMany({ where: { chave } }))).toEqual([]);
      expect(await contexto("a", (tx) => tx.$queryRaw<{ ativa: boolean }[]>`SELECT plugga_security.integracao_ativa('outra-coisa') AS ativa`)).toEqual([{ ativa: false }]);

      // Sem sessão válida, nunca.
      const semSessao = await app().$transaction(async (tx) => {
        await tx.$executeRaw`SELECT set_config('plugga.session_hash', ${randomUUID()}, true)`;
        return tx.$queryRaw<{ ativa: boolean }[]>`SELECT plugga_security.integracao_ativa(${marca}) AS ativa`;
      });
      expect(semSessao).toEqual([{ ativa: false }]);
    } finally {
      await root.segredoDoSistema.deleteMany({ where: { chave } });
    }
  });

  it("config_telegram entrega só o texto cifrado à aplicação e às rotinas; o pool de autenticação não executa", async () => {
    const chave = "integracao.telegram";
    const anterior = await root.segredoDoSistema.findUnique({ where: { chave } });
    const material = { valorCifrado: "cifra-sintetica", iv: "iv-sintetico", tag: "tag-sintetica", ultimosQuatro: "fake" };
    const ler = (cliente: PrismaClient) => cliente.$queryRaw<{ valorCifrado: string; iv: string; tag: string }[]>`SELECT * FROM plugga_security.config_telegram()`;
    try {
      await root.segredoDoSistema.upsert({ where: { chave }, create: { chave, ...material }, update: material });

      expect(await ler(clientes.jobs!)).toEqual([{ valorCifrado: "cifra-sintetica", iv: "iv-sintetico", tag: "tag-sintetica" }]);
      expect(await contexto("a", (tx) => tx.$queryRaw`SELECT * FROM plugga_security.config_telegram()`)).toEqual([{ valorCifrado: "cifra-sintetica", iv: "iv-sintetico", tag: "tag-sintetica" }]);
      // A função devolve texto cifrado, não dá acesso à tabela.
      expect(await contexto("a", (tx) => tx.segredoDoSistema.findMany({ where: { chave } }))).toEqual([]);
      await expect(ler(clientes.auth!)).rejects.toThrow();
    } finally {
      if (anterior) await root.segredoDoSistema.update({ where: { id: anterior.id }, data: anterior });
      else await root.segredoDoSistema.deleteMany({ where: { chave } });
    }
  });

  it("config_autentique entrega só a conta da empresa pedida, nada para empresa desconhecida e nada ao pool de autenticação", async () => {
    const chaves = ["integracao.autentique.plugga", "integracao.autentique.waze", "integracao.autentique.outra"];
    const anteriores = await root.segredoDoSistema.findMany({ where: { chave: { in: chaves } } });
    const linha = (chave: string) => ({ chave, valorCifrado: `cifra-${chave}`, iv: "iv-sintetico", tag: "tag-sintetica", ultimosQuatro: "fake" });
    const ler = (cliente: PrismaClient, empresa: string) => cliente.$queryRaw<{ valorCifrado: string }[]>`SELECT * FROM plugga_security.config_autentique(${empresa})`;
    try {
      await root.segredoDoSistema.deleteMany({ where: { chave: { in: chaves } } });
      await root.segredoDoSistema.createMany({ data: chaves.map(linha) });

      // Cada empresa recebe só a própria conta, nunca a da outra.
      expect(await ler(clientes.jobs!, "plugga")).toEqual([{ valorCifrado: "cifra-integracao.autentique.plugga", iv: "iv-sintetico", tag: "tag-sintetica" }]);
      expect(await ler(clientes.jobs!, "waze")).toEqual([{ valorCifrado: "cifra-integracao.autentique.waze", iv: "iv-sintetico", tag: "tag-sintetica" }]);
      expect(await contexto("a", (tx) => tx.$queryRaw<{ valorCifrado: string }[]>`SELECT * FROM plugga_security.config_autentique('waze')`)).toEqual([{ valorCifrado: "cifra-integracao.autentique.waze", iv: "iv-sintetico", tag: "tag-sintetica" }]);
      // Empresa fora da lista não devolve nada, mesmo com a linha existindo no cofre; curinga e injeção também não.
      for (const empresa of ["outra", "%", "plugga' OR '1'='1", ""]) expect(await ler(clientes.jobs!, empresa)).toEqual([]);
      // A função devolve texto cifrado, não dá acesso à tabela; o pool de autenticação não a executa.
      expect(await contexto("a", (tx) => tx.segredoDoSistema.findMany({ where: { chave: { in: chaves } } }))).toEqual([]);
      await expect(ler(clientes.auth!, "plugga")).rejects.toThrow();
    } finally {
      await root.segredoDoSistema.deleteMany({ where: { chave: { in: chaves } } });
      if (anteriores.length > 0) await root.segredoDoSistema.createMany({ data: anteriores });
    }
  });

  it("config_omie entrega só o texto cifrado à aplicação e às rotinas; o pool de autenticação não executa", async () => {
    const chave = "integracao.omie";
    const anterior = await root.segredoDoSistema.findUnique({ where: { chave } });
    const material = { valorCifrado: "cifra-sintetica", iv: "iv-sintetico", tag: "tag-sintetica", ultimosQuatro: "fake" };
    const ler = (cliente: PrismaClient) => cliente.$queryRaw<{ valorCifrado: string; iv: string; tag: string }[]>`SELECT * FROM plugga_security.config_omie()`;
    try {
      await root.segredoDoSistema.upsert({ where: { chave }, create: { chave, ...material }, update: material });

      expect(await ler(clientes.jobs!)).toEqual([{ valorCifrado: "cifra-sintetica", iv: "iv-sintetico", tag: "tag-sintetica" }]);
      expect(await contexto("a", (tx) => tx.$queryRaw`SELECT * FROM plugga_security.config_omie()`)).toEqual([{ valorCifrado: "cifra-sintetica", iv: "iv-sintetico", tag: "tag-sintetica" }]);
      // A função devolve texto cifrado, não dá acesso à tabela; quem não gere o OMIE não a lê nem a grava.
      expect(await contexto("a", (tx) => tx.segredoDoSistema.findMany({ where: { chave } }))).toEqual([]);
      // Desde a PLU-342 (D6), Admin e Gerente do Financeiro gerem as credenciais do OMIE, inclusive a conta
      // única antiga, que eles movem para a Plugga. As outras chaves técnicas seguem só do desenvolvedor.
      expect(await contexto("admin", (tx) => tx.segredoDoSistema.findMany({ where: { chave }, select: { chave: true } }))).toEqual([{ chave }]);
      expect(await contexto("admin", (tx) => tx.segredoDoSistema.findMany({ where: { chave: "openrouter.api_key" } }))).toEqual([]);
      await expect(ler(clientes.auth!)).rejects.toThrow();
    } finally {
      if (anterior) await root.segredoDoSistema.update({ where: { id: anterior.id }, data: anterior });
      else await root.segredoDoSistema.deleteMany({ where: { chave } });
    }
  });

  it("a conversão restrita é atômica, exige sessão/tela e não deixa cliente após rollback", async () => {
    const email = `${randomUUID()}@sintetico.invalid`;
    const negocio = await root.deal.create({ data: {
      title: marca, ownerId: pessoas.get("b")!.id, pipelineId, stageId: etapaId,
      profile: { create: { name: `Rollback ${randomUUID()}`, personType: "pj", email } },
    } });
    try {
      await expect(app().$executeRaw`SELECT plugga_security.converter_lead_snapshot(${negocio.id}::uuid)`).rejects.toThrow();
      await expect(contexto("sem-tela", (tx) => tx.$executeRaw`SELECT plugga_security.converter_lead_snapshot(${negocio.id}::uuid)`)).rejects.toThrow();
      await expect(contexto("pipeline", async (tx) => {
        await tx.$executeRaw`SELECT plugga_security.converter_lead_snapshot(${negocio.id}::uuid)`;
        throw new Error("rollback sintético da conversão");
      })).rejects.toThrow("rollback sintético da conversão");
      expect((await root.deal.findUniqueOrThrow({ where: { id: negocio.id } })).clientId).toBeNull();
      expect(await root.client.count({ where: { email } })).toBe(0);
      expect(await root.dealHistory.count({ where: { dealId: negocio.id, kind: "client_converted" } })).toBe(0);
      expect(await root.eventLog.count({ where: { entityId: negocio.id } })).toBe(0);
    } finally {
      await root.deal.delete({ where: { id: negocio.id } });
    }
  });

  it("a RPC permite converter o snapshot de outro responsável e só revela criação a quem tem Clientes", async () => {
    const negocios = [];
    try {
      for (const operador of ["a", "pipeline"]) {
        const negocio = await root.deal.create({ data: {
          title: marca, ownerId: pessoas.get("b")!.id, pipelineId, stageId: etapaId,
          profile: { create: { name: `Conversao ${randomUUID()}`, personType: "pj", email: `${randomUUID()}@sintetico.invalid` } },
        } });
        negocios.push(negocio);
        const resultado = await contexto(operador, (tx) => tx.$queryRaw<Array<{ criado: boolean | null }>>`SELECT plugga_security.converter_lead_snapshot(${negocio.id}::uuid) AS criado`);
        expect(resultado).toEqual([{ criado: operador === "a" ? true : null }]);
        const convertido = await root.deal.findUniqueOrThrow({ where: { id: negocio.id } });
        clientesExtras.push(convertido.clientId!);
        expect((await root.client.findUniqueOrThrow({ where: { id: convertido.clientId! } })).ownerId).toBe(pessoas.get("b")!.id);
        expect(await contexto("a", (tx) => tx.$queryRaw`SELECT plugga_security.converter_lead_snapshot(${negocio.id}::uuid) AS criado`)).toEqual([{ criado: false }]);
        expect(await contexto("pipeline", (tx) => tx.$queryRaw`SELECT plugga_security.converter_lead_snapshot(${negocio.id}::uuid) AS criado`)).toEqual([{ criado: null }]);
      }
      // A exceção limitada ao snapshot não concede atribuição explícita a terceiros.
      await expect(contexto("a", (tx) => tx.client.create({ data: { name: marca, ownerId: pessoas.get("b")!.id } }))).rejects.toThrow("ATRIBUICAO_REQUER_GESTAO");
    } finally {
      await root.deal.deleteMany({ where: { id: { in: negocios.map((n) => n.id) } } });
    }
  });

  it("a licença de Clientes permite criar do snapshot sem contornar documento único; Pipelines exige resolução", async () => {
    const nome = `Duplicata ${randomUUID()}`;
    const existente = await root.client.create({ data: { name: nome, ownerId: pessoas.get("b")!.id } });
    clientesExtras.push(existente.id);
    const negocio = await root.deal.create({ data: {
      title: marca, ownerId: pessoas.get("b")!.id, pipelineId, stageId: etapaId,
      profile: { create: { name: nome, personType: "pj", email: `${randomUUID()}@sintetico.invalid` } },
    } });
    let comDocumentoId: string | undefined;
    try {
      await expect(contexto("pipeline", (tx) => tx.$executeRaw`SELECT plugga_security.converter_lead_snapshot(${negocio.id}::uuid)`)).rejects.toThrow("CONVERSAO_REQUER_CLIENTES");
      expect(await contexto("a", (tx) => tx.$queryRaw`SELECT plugga_security.converter_lead_snapshot(${negocio.id}::uuid) AS criado`)).toEqual([{ criado: true }]);
      const clienteId = (await root.deal.findUniqueOrThrow({ where: { id: negocio.id } })).clientId!;
      clientesExtras.push(clienteId);
      expect(clienteId).not.toBe(existente.id);
      expect(await root.client.count({ where: { name: nome } })).toBe(2);
      const documento = randomUUID().replaceAll("-", "");
      await root.client.update({ where: { id: existente.id }, data: { document: documento } });
      const cadastroAntes = await root.client.findUniqueOrThrow({ where: { id: existente.id } });
      const comDocumento = await root.deal.create({ data: {
        title: marca, ownerId: pessoas.get("b")!.id, pipelineId, stageId: etapaId,
        profile: { create: { name: `Outro snapshot ${randomUUID()}`, personType: "pj", document: documento, email: `${randomUUID()}@sintetico.invalid` } },
      } });
      comDocumentoId = comDocumento.id;
      expect(await contexto("a", (tx) => tx.$queryRaw`SELECT plugga_security.converter_lead_snapshot(${comDocumento.id}::uuid) AS criado`)).toEqual([{ criado: false }]);
      expect((await root.deal.findUniqueOrThrow({ where: { id: comDocumento.id } })).clientId).toBe(existente.id);
      expect(await root.client.findUniqueOrThrow({ where: { id: existente.id } })).toEqual(cadastroAntes);
      expect(await root.client.count({ where: { document: documento } })).toBe(1);
    } finally {
      await root.deal.deleteMany({ where: { id: { in: [negocio.id, ...(comDocumentoId ? [comDocumentoId] : [])] } } });
    }
  });

  it("a deduplicação por documento converge entre pipelines sem revelar nem alterar o cadastro encontrado", async () => {
    const documento = randomUUID().replaceAll("-", "");
    const nomeDoCadastro = `Cadastro ${randomUUID()}`;
    const existente = await root.client.create({ data: { name: nomeDoCadastro, document: documento, ownerId: pessoas.get("b")!.id } });
    clientesExtras.push(existente.id);
    const outroPipeline = await root.pipeline.create({ data: {
      companyId: empresaId, name: `${marca} alternativo`, color: "blue", valueLabel: "Valor", wonLabel: "Ganho", lostLabel: "Perdido",
      stages: { create: { name: marca, color: "blue", position: 0 } },
    }, include: { stages: true } });
    const negocios = [];
    try {
      for (const { funil, etapa } of [{ funil: pipelineId, etapa: etapaId }, { funil: outroPipeline.id, etapa: outroPipeline.stages[0]!.id }]) {
        negocios.push(await root.deal.create({ data: {
          title: marca, ownerId: pessoas.get("b")!.id, pipelineId: funil, stageId: etapa,
          profile: { create: { name: `Snapshot ${randomUUID()}`, personType: "pj", document: documento, email: `${randomUUID()}@sintetico.invalid` } },
          leadContacts: { create: { name: "Contato que não deve alterar cadastro existente", email: `${randomUUID()}@sintetico.invalid` } },
        } }));
      }
      await Promise.all(negocios.map((negocio) => contexto("pipeline", (tx) => tx.$executeRaw`SELECT plugga_security.converter_lead_snapshot(${negocio.id}::uuid)`)));
      expect(await root.client.count({ where: { document: documento } })).toBe(1);
      expect(await root.client.findUniqueOrThrow({ where: { id: existente.id } })).toEqual(existente);
      expect(await root.clientContact.count({ where: { clientId: existente.id } })).toBe(0);
      expect((await root.deal.findMany({ where: { id: { in: negocios.map((n) => n.id) } } })).every((n) => n.clientId === existente.id)).toBe(true);
      expect(await idsVisiveis("pipeline")).toEqual([]);
      // Sem cliente anterior: a mesma corrida também precisa convergir pelo índice único.
      const novoDocumento = randomUUID().replaceAll("-", "");
      for (const negocio of negocios) {
        await root.deal.update({ where: { id: negocio.id }, data: { clientId: null } });
        await root.leadProfile.update({ where: { dealId: negocio.id }, data: { document: novoDocumento } });
      }
      await Promise.all(negocios.map((negocio) => contexto("pipeline", (tx) => tx.$executeRaw`SELECT plugga_security.converter_lead_snapshot(${negocio.id}::uuid)`)));
      const novo = await root.client.findUniqueOrThrow({ where: { document: novoDocumento } });
      clientesExtras.push(novo.id);
      expect(await root.client.count({ where: { document: novoDocumento } })).toBe(1);
      expect((await root.deal.findMany({ where: { id: { in: negocios.map((n) => n.id) } } })).every((n) => n.clientId === novo.id)).toBe(true);
    } finally {
      await root.deal.deleteMany({ where: { id: { in: negocios.map((n) => n.id) } } });
      await root.pipeline.delete({ where: { id: outroPipeline.id } });
    }
  });

  it.each(["email", "telefone", "nome"])("duplicata possível por %s exige Clientes sem expor candidatos", async (criterio) => {
    const email = `${randomUUID()}@sintetico.invalid`;
    const telefone = `92${String(BigInt(`0x${randomBytes(5).toString("hex")}`)).padStart(9, "9").slice(-9)}`;
    const nome = `Duplicata ${randomUUID()}`;
    const cliente = await root.client.create({ data: {
      name: criterio === "nome" ? `${nome} matriz` : `Cadastro ${randomUUID()}`,
      phone: criterio === "telefone" ? `+55${telefone}` : null,
      ownerId: pessoas.get("b")!.id,
      contacts: criterio === "email" ? { create: { name: "Contato cadastral", email } } : undefined,
    } });
    clientesExtras.push(cliente.id);
    const negocio = await root.deal.create({ data: {
      title: marca, ownerId: pessoas.get("b")!.id, pipelineId, stageId: etapaId,
      profile: { create: { name: criterio === "nome" ? nome : `Snapshot ${randomUUID()}`, personType: "pj", email, phone: telefone } },
    } });
    try {
      await expect(contexto("pipeline", (tx) => tx.$executeRaw`SELECT plugga_security.converter_lead_snapshot(${negocio.id}::uuid)`)).rejects.toThrow("CONVERSAO_REQUER_CLIENTES");
      expect((await root.deal.findUniqueOrThrow({ where: { id: negocio.id } })).clientId).toBeNull();
      expect(await root.dealHistory.count({ where: { dealId: negocio.id, kind: "client_converted" } })).toBe(0);
      expect(await root.eventLog.count({ where: { entityId: negocio.id } })).toBe(0);
      expect(await contexto("pipeline", (tx) => tx.client.findMany({ where: { id: cliente.id } }))).toEqual([]);
    } finally {
      await root.deal.delete({ where: { id: negocio.id } });
    }
  });

  it("Contratos e Financeiro recebem só id/nome dos clientes de seus contratos, em lote", async () => {
    const contratos = await Promise.all(["a", "b"].map((nome) => root.contract.create({ data: {
      ownerId: pessoas.get(nome)!.id, clientId: registros.get(nome)!,
    } })));
    const ids = contratos.map((c) => c.id);
    try {
      for (const pessoa of ["contratos", "financeiro"]) {
        await contexto(pessoa, async (tx) => {
          expect(await tx.contract.findMany({ where: { id: { in: ids } }, select: { id: true } })).toHaveLength(2);
          expect(await tx.client.findMany()).toEqual([]);
          expect(await tx.clientContact.findMany()).toEqual([]);
          expect(await tx.$queryRaw`SELECT plugga_security.cliente_para_contrato(${registros.get("misto")!}::uuid) AS permitido`).toEqual([{ permitido: false }]);
          const linhas = await tx.$queryRaw<Array<{ contract_id: string; id: string; name: string }>>`SELECT * FROM plugga_security.clientes_dos_contratos(${ids}::uuid[])`;
          expect(linhas).toHaveLength(2);
          for (const linha of linhas) expect(Object.keys(linha).sort()).toEqual(["contract_id", "id", "name"]);
          expect(linhas.map((linha) => linha.id).sort()).toEqual([registros.get("a"), registros.get("b")].sort());
        });
      }
      expect(await contexto("pipeline", (tx) => tx.$queryRaw`SELECT * FROM plugga_security.clientes_dos_contratos(${ids}::uuid[])`)).toEqual([]);
      expect(await contexto("sem-tela", (tx) => tx.$queryRaw`SELECT * FROM plugga_security.clientes_dos_contratos(${ids}::uuid[])`)).toEqual([]);
    } finally {
      await root.contract.deleteMany({ where: { id: { in: ids } } });
    }
  });

  it("Contratos sem Pipelines preserva oportunidade existente, mas não cria nem troca esse vínculo", async () => {
    const oportunidades = [randomUUID(), randomUUID()];
    const contratos = [randomUUID(), randomUUID()];
    const ator = pessoas.get("contratos")!.id;
    try {
      for (const id of oportunidades) await root.opportunity.create({ data: {
        id, title: marca, product: marca, status: "ganha", ownerId: pessoas.get("b")!.id, clientId: registros.get("a")!,
      } });
      await root.contract.create({ data: { id: contratos[0]!, ownerId: ator, clientId: registros.get("a")!, opportunityId: oportunidades[0]! } });
      expect(await contexto("contratos", (tx) => tx.opportunity.findMany({ where: { id: { in: oportunidades } } }))).toEqual([]);
      await expect(contexto("contratos", (tx) => tx.contract.create({ data: {
        id: contratos[1]!, ownerId: ator, clientId: registros.get("a")!, opportunityId: oportunidades[1]!,
      } }))).rejects.toThrow("VINCULO_OPORTUNIDADE_REQUER_PIPELINES");
      await expect(contexto("contratos", (tx) => tx.contract.update({ where: { id: contratos[0]! }, data: { opportunityId: oportunidades[1]! } }))).rejects.toThrow("VINCULO_OPORTUNIDADE_REQUER_PIPELINES");
      await expect(contexto("contratos", (tx) => tx.contract.update({ where: { id: contratos[0]! }, data: { opportunityId: null } }))).rejects.toThrow("VINCULO_OPORTUNIDADE_REQUER_PIPELINES");
      await contexto("contratos", (tx) => tx.contract.update({ where: { id: contratos[0]! }, data: { status: "revisao_interna", opportunityId: oportunidades[0]! } }));
      await root.userDepartamento.update({ where: { userId_departamento: { userId: ator, departamento: "crm" } }, data: { telas: ["crm.contratos", "crm.pipelines"] } });
      await contexto("contratos", (tx) => tx.contract.create({ data: {
        id: contratos[1]!, ownerId: ator, clientId: registros.get("a")!, opportunityId: oportunidades[1]!,
      } }));
      await root.userDepartamento.update({ where: { userId_departamento: { userId: ator, departamento: "crm" } }, data: { telas: ["crm.contratos"] } });
      expect(await contexto("contratos", (tx) => tx.contract.update({ where: { id: contratos[1]! }, data: { status: "revisao_interna", opportunityId: oportunidades[1]! } }))).toMatchObject({ opportunityId: oportunidades[1] });
    } finally {
      await root.userDepartamento.update({ where: { userId_departamento: { userId: ator, departamento: "crm" } }, data: { telas: ["crm.contratos"] } });
      await root.contract.deleteMany({ where: { id: { in: contratos } } });
      await root.opportunity.deleteMany({ where: { id: { in: oportunidades } } });
    }
  });

  it("WITH CHECK preserva a coerência entre cliente, contato e UC sem restringir pelo responsável", async () => {
    const negocio = await root.deal.findFirstOrThrow({ where: { pipelineId, ownerId: pessoas.get("a")!.id } });
    await expect(contexto("a", (tx) => tx.deal.update({ where: { id: negocio.id }, data: { contactId: contatos.get("b")! } }))).rejects.toThrow();
    await expect(contexto("a", (tx) => tx.dealConsumerUnit.create({ data: { dealId: negocio.id, consumerUnitId: unidades.get("b")! } }))).rejects.toThrow();
    await contexto("a", async (tx) => {
      await tx.deal.update({ where: { id: negocio.id }, data: { clientId: registros.get("b")!, contactId: contatos.get("b")! } });
      await tx.dealConsumerUnit.create({ data: { dealId: negocio.id, consumerUnitId: unidades.get("b")! } });
      await tx.deal.update({ where: { id: negocio.id }, data: { clientId: registros.get("a")!, contactId: contatos.get("a")! } });
      await tx.dealConsumerUnit.create({ data: { dealId: negocio.id, consumerUnitId: unidades.get("a")! } });
    });
    const pipeline = await contexto("gerente", (tx) => tx.pipeline.findUnique({ where: { id: pipelineId }, include: { members: { include: { user: { select: { id: true, name: true, status: true } } } } } }));
    expect(pipeline?.members).toHaveLength(2);
  });

  it("WITH CHECK permite vínculos da tela e recusa cliente incoerente com a oportunidade", async () => {
    const oportunidades = [randomUUID(), randomUUID(), randomUUID()];
    const contratos = [randomUUID(), randomUUID(), randomUUID(), randomUUID()];
    const a = pessoas.get("a")!.id;
    const b = pessoas.get("b")!.id;
    try {
      await contexto("a", (tx) => tx.opportunity.create({ data: {
        id: oportunidades[0]!, title: marca, product: marca, ownerId: a, clientId: registros.get("a")!,
      } }));
      await root.opportunity.create({ data: {
        id: oportunidades[1]!, title: marca, product: marca, ownerId: b, clientId: registros.get("b")!,
      } });
      await contexto("a", (tx) => tx.opportunity.create({ data: {
        id: oportunidades[2]!, title: marca, product: marca, ownerId: a, clientId: registros.get("b")!,
      } }));
      await contexto("a", (tx) => tx.opportunity.update({ where: { id: oportunidades[0]! }, data: { clientId: registros.get("b")! } }));
      expect((await root.opportunity.findUniqueOrThrow({ where: { id: oportunidades[0]! } })).clientId).toBe(registros.get("b"));
      await contexto("a", (tx) => tx.opportunity.update({ where: { id: oportunidades[0]! }, data: { clientId: registros.get("a")! } }));
      expect((await root.opportunity.findUniqueOrThrow({ where: { id: oportunidades[0]! } })).clientId).toBe(registros.get("a"));

      await contexto("a", (tx) => tx.contract.create({ data: {
        id: contratos[0]!, ownerId: a, clientId: registros.get("a")!, opportunityId: oportunidades[0]!,
      } }));
      await expect(contexto("a", (tx) => tx.contract.create({ data: {
        id: contratos[1]!, ownerId: a, clientId: registros.get("a")!, opportunityId: oportunidades[1]!,
      } }))).rejects.toThrow();
      await expect(contexto("a", (tx) => tx.contract.update({ where: { id: contratos[0]! }, data: { opportunityId: oportunidades[1]! } }))).rejects.toThrow();
      expect((await root.contract.findUniqueOrThrow({ where: { id: contratos[0]! } })).opportunityId).toBe(oportunidades[0]);

      await expect(contexto("gerente", (tx) => tx.contract.create({ data: {
        id: contratos[2]!, ownerId: a, clientId: registros.get("a")!, opportunityId: oportunidades[1]!,
      } }))).rejects.toThrow();
      await contexto("gerente", (tx) => tx.contract.create({ data: {
        id: contratos[3]!, ownerId: a, clientId: registros.get("b")!, opportunityId: oportunidades[1]!,
      } }));
      expect(await root.contract.count({ where: { id: { in: contratos } } })).toBe(2);
    } finally {
      await root.contract.deleteMany({ where: { id: { in: contratos } } });
      await root.opportunity.deleteMany({ where: { id: { in: oportunidades } } });
    }
  });

  it("a tela, e não o nível ou o responsável, determina a leitura do cadastro", async () => {
    expect(await idsVisiveis("gerente")).toHaveLength(3);
    expect(await idsVisiveis("a")).toHaveLength(3);
    expect(await idsVisiveis("misto")).toEqual([]);
    expect(await idsVisiveis("sem-tela")).toEqual([]);
    expect(await idsVisiveis("pipeline")).toEqual([]);
    expect(await idsVisiveis("contratos")).toEqual([]);
    expect(await idsVisiveis("admin")).toHaveLength(3);
    expect(await idsVisiveis("dev")).toHaveLength(3);
    expect(await idsVisiveis("financeiro")).toEqual([]);
  });

  it("editar outro responsável não concede atribuição a terceiros nem reabilita destinatário inelegível", async () => {
    const a = pessoas.get("a")!.id;
    const b = pessoas.get("b")!.id;
    const negocio = await root.deal.findFirstOrThrow({ where: { pipelineId, ownerId: a } });
    const oportunidade = await root.opportunity.create({ data: { title: marca, product: marca, ownerId: a } });
    const contrato = await root.contract.create({ data: { ownerId: a, clientId: registros.get("a")! } });
    const atribuir = (ownerId: string) => [
      (tx: Prisma.TransactionClient) => tx.client.updateMany({ where: { id: registros.get("a")! }, data: { ownerId } }),
      (tx: Prisma.TransactionClient) => tx.deal.updateMany({ where: { id: negocio.id }, data: { ownerId } }),
      (tx: Prisma.TransactionClient) => tx.opportunity.updateMany({ where: { id: oportunidade.id }, data: { ownerId } }),
      (tx: Prisma.TransactionClient) => tx.contract.updateMany({ where: { id: contrato.id }, data: { ownerId } }),
    ];
    try {
      for (const operacao of atribuir(b)) await expect(contexto("a", operacao)).rejects.toThrow("ATRIBUICAO_REQUER_GESTAO");
      await root.user.update({ where: { id: b }, data: { status: "disabled" } });
      for (const operacao of atribuir(b)) await expect(contexto("gerente", operacao)).rejects.toThrow("RESPONSAVEL_INELEGIVEL");
      expect(await contexto("pipeline", (tx) => tx.user.findUnique({ where: { id: b }, select: { id: true, name: true, status: true } }))).toMatchObject({ id: b, status: "disabled" });
      await root.user.update({ where: { id: b }, data: { status: "active" } });
      for (const operacao of atribuir(b)) expect(await contexto("gerente", operacao)).toMatchObject({ count: 1 });
      await expect(contexto("gerente", (tx) => tx.contract.updateMany({ where: { id: contrato.id }, data: { ownerId: pessoas.get("pipeline")!.id } }))).rejects.toThrow("RESPONSAVEL_INELEGIVEL");
      await expect(contexto("gerente", (tx) => tx.client.updateMany({ where: { id: registros.get("a")! }, data: { ownerId: pessoas.get("pipeline")!.id } }))).rejects.toThrow("RESPONSAVEL_INELEGIVEL");
    } finally {
      await root.user.update({ where: { id: b }, data: { status: "active" } });
      await root.client.update({ where: { id: registros.get("a")! }, data: { ownerId: a } });
      await root.deal.update({ where: { id: negocio.id }, data: { ownerId: a } });
      await root.contract.delete({ where: { id: contrato.id } });
      await root.opportunity.delete({ where: { id: oportunidade.id } });
    }
  });

  it("revoga tela, sessão expirada e usuário inativo na próxima consulta", async () => {
    const id = pessoas.get("a")!.id;
    await root.userDepartamento.update({ where: { userId_departamento: { userId: id, departamento: "crm" } }, data: { telas: [] } });
    expect(await idsVisiveis("a")).toEqual([]);
    await root.userDepartamento.update({ where: { userId_departamento: { userId: id, departamento: "crm" } }, data: { telas: ["crm.clientes", "crm.pipelines"] } });
    await root.user.update({ where: { id }, data: { status: "inactive" } });
    expect(await idsVisiveis("a")).toEqual([]);
    await root.user.update({ where: { id }, data: { status: "active" } });
    await root.session.update({ where: { tokenHash: pessoas.get("a")!.hash }, data: { absoluteExpiresAt: new Date(0) } });
    expect(await idsVisiveis("a")).toEqual([]);
    await root.session.update({ where: { tokenHash: pessoas.get("a")!.hash }, data: { absoluteExpiresAt: new Date(Date.now() + 7_200_000) } });
  });

  it("contextos concorrentes não vazam e SET LOCAL termina junto da transação", async () => {
    const resultado = await Promise.all(Array.from({ length: 12 }, (_, i) => idsVisiveis(i % 2 ? "pipeline" : "a")));
    resultado.forEach((ids, i) => expect(ids).toEqual(i % 2 ? [] : [...registros.values()]));
    expect(await app().client.count()).toBe(0);
    await expect(contexto("a", async () => { throw new Error("rollback sintético"); })).rejects.toThrow("rollback sintético");
    expect(await app().client.count()).toBe(0);
  });

  it("auth, jobs e runtime têm superfícies distintas e não escalam ACL", async () => {
    await expect(app().session.findMany()).rejects.toThrow();
    await expect(app().userCredential.findMany()).rejects.toThrow();
    await expect(app().authToken.findMany()).rejects.toThrow();
    await expect(app().userIdentity.findMany()).rejects.toThrow();
    await expect(contexto("admin", (tx) => tx.user.update({ where: { id: pessoas.get("b")!.id }, data: { status: "inactive" } }))).rejects.toThrow();
    await expect(contexto("admin", (tx) => tx.userDepartamento.deleteMany({ where: { userId: pessoas.get("b")!.id } }))).rejects.toThrow();
    await expect(clientes.auth!.client.findMany()).rejects.toThrow();
    await expect(clientes.jobs!.user.findMany()).rejects.toThrow();
    await expect(clientes.jobs!.client.findMany()).rejects.toThrow();
    expect(await clientes.auth!.session.count({ where: { userId: { in: idsUsuarios } } })).toBe(idsUsuarios.length);
    expect(await clientes.jobs!.jobRun.findMany({ where: { jobKey: marca } })).toEqual([]);
    expect(await contexto("pipeline", (tx) => tx.user.findMany({ where: { id: pessoas.get("b")!.id }, select: { id: true, name: true, status: true } }))).toHaveLength(1);
    await expect(contexto("pipeline", (tx) => tx.user.findMany({ select: { email: true } }))).rejects.toThrow();
    await expect(contexto("admin", (tx) => tx.user.findMany({ select: { email: true } }))).rejects.toThrow();
  });

  it("fornecedores: lê quem tem Fornecedores, Compras ou Financeiro; só Fornecedores escreve; ninguém apaga", async () => {
    for (const [nome, telas] of [["fornecedores", ["suprimentos.fornecedores"]], ["compras", ["suprimentos.compras"]]] as const) {
      const pessoa = await root.user.create({ data: { name: marca, email: `${marca}-${nome}@teste.local` } });
      idsUsuarios.push(pessoa.id);
      const hash = randomBytes(32).toString("hex");
      pessoas.set(nome, { id: pessoa.id, hash });
      await root.session.create({ data: { userId: pessoa.id, tokenHash: hash, expiresAt: new Date(Date.now() + 3_600_000), absoluteExpiresAt: new Date(Date.now() + 7_200_000) } });
      await root.userDepartamento.create({ data: { userId: pessoa.id, departamento: "suprimentos", nivel: "membro", telas: [...telas] } });
    }
    const existente = await root.fornecedor.create({ data: { nome: marca, categoria: "outros" } });
    const ids = [existente.id];
    const deste = { id: existente.id };
    try {
      for (const nome of ["fornecedores", "compras", "financeiro", "admin"]) {
        expect(await contexto(nome, (tx) => tx.fornecedor.findUnique({ where: deste, select: { id: true } })), nome).toEqual(deste);
      }
      for (const nome of ["a", "gerente", "sem-tela"]) {
        expect(await contexto(nome, (tx) => tx.fornecedor.findUnique({ where: deste, select: { id: true } })), nome).toBeNull();
      }

      const criado = await contexto("fornecedores", (tx) => tx.fornecedor.create({ data: { nome: `${marca}-novo`, categoria: "servico" }, select: { id: true } }));
      ids.push(criado.id);
      expect((await contexto("fornecedores", (tx) => tx.fornecedor.updateMany({ where: deste, data: { ativo: false } }))).count).toBe(1);

      await expect(contexto("compras", (tx) => tx.fornecedor.create({ data: { nome: `${marca}-compras`, categoria: "servico" } }))).rejects.toThrow();
      await expect(contexto("financeiro", (tx) => tx.fornecedor.create({ data: { nome: `${marca}-fin`, categoria: "servico" } }))).rejects.toThrow();
      expect((await contexto("compras", (tx) => tx.fornecedor.updateMany({ where: deste, data: { ativo: true } }))).count).toBe(0);
      expect((await contexto("financeiro", (tx) => tx.fornecedor.updateMany({ where: deste, data: { ativo: true } }))).count).toBe(0);

      // Sem política de DELETE: fornecedor sai de uso por inativação, nem a plataforma apaga.
      for (const nome of ["fornecedores", "admin"]) {
        expect((await contexto(nome, (tx) => tx.fornecedor.deleteMany({ where: deste }))).count, nome).toBe(0);
      }
      expect(await root.fornecedor.findUnique({ where: deste, select: { ativo: true } })).toEqual({ ativo: false });
    } finally {
      await root.fornecedor.deleteMany({ where: { id: { in: ids } } });
    }
  });

  it("compras: lê Compras e Financeiro, cria só Compras, move Compras e Financeiro, ninguém apaga; diretório e clientes só o necessário", async () => {
    const operador = await root.user.create({ data: { name: `${marca}-op`, email: `${marca}-op@teste.local` } });
    idsUsuarios.push(operador.id);
    const hash = randomBytes(32).toString("hex");
    pessoas.set("op", { id: operador.id, hash });
    await root.session.create({ data: { userId: operador.id, tokenHash: hash, expiresAt: new Date(Date.now() + 3_600_000), absoluteExpiresAt: new Date(Date.now() + 7_200_000) } });
    await root.userDepartamento.create({ data: { userId: operador.id, departamento: "suprimentos", nivel: "membro", telas: ["suprimentos.compras"] } });
    const clienteId = registros.get("b")!;
    const pedido = await root.pedidoDeCompra.create({ data: {
      companyId: empresaId, titulo: marca, destino: "cliente", clientId: clienteId, solicitanteId: operador.id, prazoEntregaDesejado: new Date(),
    }, select: { id: true } });
    const deste = { id: pedido.id };
    const novo = { companyId: empresaId, titulo: `${marca}-novo`, destino: "interno" as const, prazoEntregaDesejado: new Date() };
    try {
      for (const nome of ["op", "financeiro", "admin"]) {
        expect(await contexto(nome, (tx) => tx.pedidoDeCompra.findUnique({ where: deste, select: { id: true } })), nome).toEqual(deste);
      }
      for (const nome of ["a", "gerente", "sem-tela"]) {
        expect(await contexto(nome, (tx) => tx.pedidoDeCompra.findUnique({ where: deste, select: { id: true } })), nome).toBeNull();
      }

      await expect(contexto("op", (tx) => tx.pedidoDeCompra.create({ data: { ...novo, solicitanteId: operador.id }, select: { id: true } }))).resolves.toBeDefined();
      await expect(contexto("financeiro", (tx) => tx.pedidoDeCompra.create({ data: { ...novo, solicitanteId: operador.id } }))).rejects.toThrow();
      expect((await contexto("financeiro", (tx) => tx.pedidoDeCompra.updateMany({ where: deste, data: { aprovadoEm: new Date() } }))).count).toBe(1);
      expect((await contexto("a", (tx) => tx.pedidoDeCompra.updateMany({ where: deste, data: { aprovadoEm: null } }))).count).toBe(0);
      for (const nome of ["op", "admin"]) {
        expect((await contexto(nome, (tx) => tx.pedidoDeCompra.deleteMany({ where: deste }))).count, nome).toBe(0);
      }

      // Comprovante: envia quem paga (Financeiro); Compras lê, mas não envia; ninguém apaga.
      const comprovante = { pedidoId: pedido.id, arquivoChave: marca, arquivoNome: "c.pdf", arquivoTamanho: 1, arquivoTipo: "application/pdf" };
      await expect(contexto("op", (tx) => tx.comprovanteDePagamento.create({ data: comprovante }))).rejects.toThrow();
      const enviado = await contexto("financeiro", (tx) => tx.comprovanteDePagamento.create({ data: comprovante, select: { id: true } }));
      expect(await contexto("op", (tx) => tx.comprovanteDePagamento.findUnique({ where: enviado, select: { id: true } }))).toEqual(enviado);
      expect(await contexto("a", (tx) => tx.comprovanteDePagamento.findUnique({ where: enviado, select: { id: true } }))).toBeNull();
      // Sem GRANT de DELETE: a tentativa é recusada, nem chega à política.
      await expect(contexto("admin", (tx) => tx.comprovanteDePagamento.deleteMany({ where: enviado }))).rejects.toThrow(/permission denied/);

      // Quem tem Fornecedores lê as cotações e os pedidos (desempenho do fornecedor, PLU-334), sem mover.
      const fornecedor = await root.fornecedor.create({ data: { nome: `${marca}-cot`, categoria: "outros" }, select: { id: true } });
      const cotacao = await root.cotacaoDeCompra.create({ data: { pedidoId: pedido.id, fornecedorId: fornecedor.id, valor: 1, arquivoChave: marca, arquivoNome: "c.pdf" }, select: { id: true } });
      expect(await contexto("fornecedores", (tx) => tx.cotacaoDeCompra.findUnique({ where: cotacao, select: { id: true } }))).toEqual(cotacao);
      expect(await contexto("fornecedores", (tx) => tx.pedidoDeCompra.findUnique({ where: deste, select: { id: true } }))).toEqual(deste);
      // Pedido sem cotação nenhuma não é lido por quem tem só Fornecedores.
      const semCotacao = await root.pedidoDeCompra.create({ data: { companyId: empresaId, titulo: `${marca}-sem-cot`, destino: "interno", solicitanteId: operador.id, prazoEntregaDesejado: new Date() }, select: { id: true } });
      expect(await contexto("fornecedores", (tx) => tx.pedidoDeCompra.findUnique({ where: semCotacao, select: { id: true } }))).toBeNull();
      expect(await contexto("op", (tx) => tx.pedidoDeCompra.findUnique({ where: semCotacao, select: { id: true } }))).toEqual(semCotacao);
      expect((await contexto("fornecedores", (tx) => tx.pedidoDeCompra.updateMany({ where: deste, data: { titulo: "x" } }))).count).toBe(0);
      expect(await contexto("a", (tx) => tx.cotacaoDeCompra.findUnique({ where: cotacao, select: { id: true } }))).toBeNull();

      // Diretório: quem lê Compras vê as pessoas dos pedidos; o CRM não.
      expect(await contexto("financeiro", (tx) => tx.user.findUnique({ where: { id: operador.id }, select: { id: true } }))).toEqual({ id: operador.id });
      expect(await contexto("a", (tx) => tx.user.findUnique({ where: { id: operador.id }, select: { id: true } }))).toBeNull();

      // Clientes do destino: só id e nome, só para quem lê Compras, e só os referenciados.
      const nomes = (nome: string, alvos: string[]) => contexto(nome, (tx) => tx.$queryRaw<{ id: string; name: string }[]>`
        SELECT id, name FROM plugga_security.clientes_para_compras(NULL, ${alvos}::uuid[])`);
      expect(await nomes("op", [clienteId, registros.get("a")!])).toEqual([{ id: clienteId, name: `${marca}-b` }]);
      expect(await nomes("a", [clienteId])).toEqual([]);
      expect(await contexto("op", (tx) => tx.client.findUnique({ where: { id: clienteId }, select: { id: true } }))).toBeNull();
    } finally {
      // Evidência não sai em cascata (ON DELETE RESTRICT): comprovantes antes dos pedidos.
      await root.comprovanteDePagamento.deleteMany({ where: { pedido: { titulo: { startsWith: marca } } } });
      await root.cotacaoDeCompra.deleteMany({ where: { pedido: { titulo: { startsWith: marca } } } });
      await root.fornecedor.deleteMany({ where: { nome: `${marca}-cot` } });
      await root.pedidoDeCompra.deleteMany({ where: { titulo: { startsWith: marca } } });
    }
  });

  it("estoque: lê Estoque, Compras e Financeiro; cadastra só Estoque; movimentação só se insere; nada se apaga", async () => {
    const pessoa = await root.user.create({ data: { name: `${marca}-est`, email: `${marca}-est@teste.local` } });
    idsUsuarios.push(pessoa.id);
    const hash = randomBytes(32).toString("hex");
    pessoas.set("estoque", { id: pessoa.id, hash });
    await root.session.create({ data: { userId: pessoa.id, tokenHash: hash, expiresAt: new Date(Date.now() + 3_600_000), absoluteExpiresAt: new Date(Date.now() + 7_200_000) } });
    await root.userDepartamento.create({ data: { userId: pessoa.id, departamento: "suprimentos", nivel: "membro", telas: ["suprimentos.estoque"] } });
    const item = await root.itemDeEstoque.create({ data: { companyId: empresaId, codigo: "RLS-1", nome: marca, categoria: "outros", unidade: "un" }, select: { id: true } });
    const pedido = await root.pedidoDeCompra.create({ data: { companyId: empresaId, titulo: `${marca}-est`, destino: "interno", solicitanteId: pessoa.id, prazoEntregaDesejado: new Date() }, select: { id: true } });
    try {
      for (const nome of ["estoque", "financeiro", "admin"]) {
        expect(await contexto(nome, (tx) => tx.itemDeEstoque.findUnique({ where: item, select: { id: true } })), nome).toEqual(item);
      }
      for (const nome of ["a", "gerente", "sem-tela"]) {
        expect(await contexto(nome, (tx) => tx.itemDeEstoque.findUnique({ where: item, select: { id: true } })), nome).toBeNull();
      }
      // Estoque lê o pedido que reserva (só leitura); o CRM não.
      expect(await contexto("estoque", (tx) => tx.pedidoDeCompra.findUnique({ where: pedido, select: { id: true } }))).toEqual(pedido);
      expect(await contexto("a", (tx) => tx.pedidoDeCompra.findUnique({ where: pedido, select: { id: true } }))).toBeNull();
      await expect(contexto("estoque", (tx) => tx.pedidoDeCompra.updateMany({ where: pedido, data: { titulo: "x" } }))).resolves.toEqual({ count: 0 });

      const novo = await contexto("estoque", (tx) => tx.itemDeEstoque.create({ data: { companyId: empresaId, codigo: "RLS-2", nome: `${marca}-2`, categoria: "outros", unidade: "un" }, select: { id: true } }));
      await expect(contexto("financeiro", (tx) => tx.itemDeEstoque.create({ data: { companyId: empresaId, codigo: "RLS-3", nome: `${marca}-3`, categoria: "outros", unidade: "un" } }))).rejects.toThrow();

      const movimento = { itemId: novo.id, tipo: "entrada" as const, data: new Date("2026-11-23T00:00:00Z"), quantidade: 1, custoUnitario: 1, origem: "outra" as const, saldoDepois: 1, registradaPorId: pessoa.id };
      const criado = await contexto("estoque", (tx) => tx.movimentacaoDeEstoque.create({ data: movimento, select: { id: true } }));
      await expect(contexto("estoque", (tx) => tx.movimentacaoDeEstoque.update({ where: criado, data: { quantidade: 2 } }))).rejects.toThrow();
      // Sem GRANT de DELETE: recusado antes de chegar à política.
      await expect(contexto("admin", (tx) => tx.movimentacaoDeEstoque.deleteMany({ where: criado }))).rejects.toThrow(/permission denied/);
      await expect(contexto("admin", (tx) => tx.itemDeEstoque.deleteMany({ where: item }))).rejects.toThrow(/permission denied/);
      // O diretório mostra quem registrou a movimentação para quem tem Estoque.
      expect(await contexto("estoque", (tx) => tx.user.findUnique({ where: { id: pessoa.id }, select: { id: true } }))).toEqual({ id: pessoa.id });
    } finally {
      await root.$transaction(async (tx) => {
        await tx.$executeRawUnsafe("SET LOCAL session_replication_role = replica");
        await tx.movimentacaoDeEstoque.deleteMany({ where: { item: { nome: { startsWith: marca } } } });
        await tx.itemDeEstoque.deleteMany({ where: { nome: { startsWith: marca } } });
        await tx.pedidoDeCompra.deleteMany({ where: pedido });
      });
    }
  });

  it("financeiro: a saída é de Contas a pagar, a entrada de Contas a receber; a Conciliação lê as duas; nada se apaga", async () => {
    const criarPessoa = async (nome: string, telas: string[]) => {
      const pessoa = await root.user.create({ data: { name: `${marca}-${nome}`, email: `${marca}-${nome}@teste.local` } });
      idsUsuarios.push(pessoa.id);
      const hash = randomBytes(32).toString("hex");
      pessoas.set(nome, { id: pessoa.id, hash });
      await root.session.create({ data: { userId: pessoa.id, tokenHash: hash, expiresAt: new Date(Date.now() + 3_600_000), absoluteExpiresAt: new Date(Date.now() + 7_200_000) } });
      await root.userDepartamento.create({ data: { userId: pessoa.id, departamento: "financeiro", nivel: "membro", telas } });
      return pessoa;
    };
    const pagador = await criarPessoa("pagar", ["financeiro.pagar"]);
    await criarPessoa("conciliacao", ["financeiro.conciliacao"]);
    const fornecedor = await root.fornecedor.create({ data: { nome: `${marca}-fin-forn`, categoria: "servico" }, select: { id: true } });
    const despesa = await root.categoriaFinanceira.create({ data: { companyId: empresaId, codigo: "9.9.1", nome: `${marca}-desp`, tipo: "despesa", natureza: "outros", grupoNome: "RLS" }, select: { id: true } });
    const receita = await root.categoriaFinanceira.create({ data: { companyId: empresaId, codigo: "9.9.2", nome: `${marca}-rec`, tipo: "receita", natureza: "receita", grupoNome: "RLS" }, select: { id: true } });
    const comum = { companyId: empresaId, valor: 10, vencimento: new Date(), origem: "avulsa" as const };
    const saida = await root.lancamento.create({ data: { ...comum, tipo: "saida", fornecedorId: fornecedor.id, categoriaId: despesa.id, descricao: `${marca}-saida`, etapa: "aberta", criadoPorId: pagador.id }, select: { id: true } });
    const entrada = await root.lancamento.create({ data: { ...comum, tipo: "entrada", clientId: registros.get("a")!, categoriaId: receita.id, descricao: `${marca}-entrada`, competencia: "2026-11", etapa: "gerada", origem: "cobranca_manual" }, select: { id: true } });
    const ver = (nome: string, alvo: { id: string }) => contexto(nome, (tx) => tx.lancamento.findUnique({ where: alvo, select: { id: true } }));
    try {
      expect(await ver("pagar", saida)).toEqual(saida);
      expect(await ver("pagar", entrada)).toBeNull();
      // "financeiro" é gerente com só Contas a receber: o nível não abre o outro tipo.
      expect(await ver("financeiro", entrada)).toEqual(entrada);
      expect(await ver("financeiro", saida)).toBeNull();
      for (const nome of ["conciliacao", "admin"]) {
        expect(await ver(nome, saida), nome).toEqual(saida);
        expect(await ver(nome, entrada), nome).toEqual(entrada);
      }
      for (const nome of ["a", "gerente", "sem-tela"]) {
        expect(await ver(nome, saida), nome).toBeNull();
      }
      // Os cadastros do Financeiro são do Plugga OS (S3b): lê qualquer tela do Financeiro;
      // grava só a gerência ("financeiro" é gerente com Contas a receber) e a plataforma; nada se apaga.
      expect(await contexto("pagar", (tx) => tx.categoriaFinanceira.findUnique({ where: despesa, select: { id: true } }))).toEqual(despesa);
      expect(await contexto("a", (tx) => tx.categoriaFinanceira.findUnique({ where: despesa, select: { id: true } }))).toBeNull();
      const novaCategoria = (codigo: string) => ({ companyId: empresaId, codigo, nome: `${marca}-${codigo}`, tipo: "despesa" as const, natureza: "outros" as const, grupoNome: "RLS" });
      await expect(contexto("pagar", (tx) => tx.categoriaFinanceira.create({ data: novaCategoria("9.9.3") }))).rejects.toThrow(/row-level security/);
      await expect(contexto("financeiro", (tx) => tx.categoriaFinanceira.create({ data: novaCategoria("9.9.4"), select: { id: true } }))).resolves.toMatchObject({ id: expect.any(String) });
      await expect(contexto("admin", (tx) => tx.categoriaFinanceira.create({ data: novaCategoria("9.9.5"), select: { id: true } }))).resolves.toMatchObject({ id: expect.any(String) });
      expect((await contexto("pagar", (tx) => tx.categoriaFinanceira.updateMany({ where: despesa, data: { ativa: false } }))).count).toBe(0);
      expect((await contexto("financeiro", (tx) => tx.categoriaFinanceira.updateMany({ where: despesa, data: { nome: `${marca}-desp-2` } }))).count).toBe(1);
      await expect(contexto("admin", (tx) => tx.categoriaFinanceira.updateMany({ where: despesa, data: { codigo: "9.9.9" } }))).rejects.toThrow(/permission denied/);
      await expect(contexto("admin", (tx) => tx.categoriaFinanceira.deleteMany({ where: despesa }))).rejects.toThrow(/permission denied/);

      // Quem só tem Contas a pagar cria saída, não entrada, e não altera a entrada.
      const novaSaida = { ...comum, tipo: "saida" as const, fornecedorId: fornecedor.id, categoriaId: despesa.id, descricao: `${marca}-saida-2`, etapa: "aberta" as const };
      await expect(contexto("pagar", (tx) => tx.lancamento.create({ data: novaSaida, select: { id: true } }))).resolves.toMatchObject({ id: expect.any(String) });
      await expect(contexto("pagar", (tx) => tx.lancamento.create({ data: { ...comum, tipo: "entrada", clientId: registros.get("a")!, categoriaId: receita.id, descricao: `${marca}-entrada-2`, competencia: "2026-12", etapa: "gerada", origem: "cobranca_manual" } }))).rejects.toThrow();
      expect((await contexto("pagar", (tx) => tx.lancamento.updateMany({ where: entrada, data: { descricao: "x" } }))).count).toBe(0);
      await expect(contexto("admin", (tx) => tx.lancamento.deleteMany({ where: saida }))).rejects.toThrow(/permission denied/);

      // Anexos e linha do tempo seguem o acesso do lançamento; o anexo não se apaga.
      const anexo = { lancamentoId: saida.id, tipo: "comprovante" as const, arquivoChave: `${marca}/c.pdf`, arquivoNome: "c.pdf", arquivoTamanho: 1, arquivoTipo: "application/pdf" };
      const criado = await contexto("pagar", (tx) => tx.anexoDeLancamento.create({ data: anexo, select: { id: true } }));
      await expect(contexto("financeiro", (tx) => tx.anexoDeLancamento.create({ data: { ...anexo, arquivoChave: `${marca}/d.pdf` } }))).rejects.toThrow();
      expect(await contexto("financeiro", (tx) => tx.anexoDeLancamento.findUnique({ where: criado, select: { id: true } }))).toBeNull();
      await contexto("pagar", (tx) => tx.historicoDeLancamento.create({ data: { lancamentoId: saida.id, tipo: "editado" } }));
      expect(await contexto("financeiro", (tx) => tx.historicoDeLancamento.count({ where: { lancamentoId: saida.id } }))).toBe(0);
      await expect(contexto("admin", (tx) => tx.anexoDeLancamento.deleteMany({ where: criado }))).rejects.toThrow(/permission denied/);
      // O Financeiro não lê `clients` (é do CRM), mas recebe o nome do cliente cobrado pela função.
      expect(await contexto("financeiro", (tx) => tx.client.findUnique({ where: { id: registros.get("a")! }, select: { id: true } }))).toBeNull();
      // Pelo id: o cliente cobrado e o ativo (para a cobrança manual); o inativo sem cobrança, não.
      const inativo = await root.client.create({ data: { name: `${marca}-inativo`, active: false }, select: { id: true } });
      clientesExtras.push(inativo.id);
      const nomes = await contexto("financeiro", (tx) => tx.$queryRaw<{ id: string }[]>`SELECT id FROM plugga_security.clientes_para_financeiro(NULL, ${[registros.get("a")!, registros.get("b")!, inativo.id]}::uuid[])`);
      expect(nomes.map((n) => n.id).sort()).toEqual([registros.get("a")!, registros.get("b")!].sort());
      expect(await contexto("pagar", (tx) => tx.$queryRaw<{ id: string }[]>`SELECT id FROM plugga_security.clientes_para_financeiro(NULL, ${[registros.get("a")!]}::uuid[])`)).toEqual([]);
      // Mais de 50 clientes: todos voltam pelo id (senão a linha fica sem nome) e pela busca (senão a lista esconde registros).
      const muitos = Array.from({ length: 60 }, (_, i) => ({ id: randomUUID(), name: `${marca}-muitos-${i}` }));
      clientesExtras.push(...muitos.map((c) => c.id));
      await root.client.createMany({ data: muitos });
      const [porId, porNome] = await contexto("financeiro", (tx) => Promise.all([
        tx.$queryRaw<{ id: string }[]>`SELECT id FROM plugga_security.clientes_para_financeiro(NULL, ${muitos.map((c) => c.id)}::uuid[])`,
        tx.$queryRaw<{ id: string }[]>`SELECT id FROM plugga_security.clientes_para_financeiro(${`${marca}-muitos`}, NULL::uuid[])`,
      ]));
      expect([porId.length, porNome.length]).toEqual([60, 60]);
      // O diretório mostra quem criou o lançamento para quem tem Financeiro.
      expect(await contexto("conciliacao", (tx) => tx.user.findUnique({ where: { id: pagador.id }, select: { id: true } }))).toEqual({ id: pagador.id });
      // Fora do Financeiro e de Compras, quem só fez um marco de lançamento não aparece.
      expect(await contexto("a", (tx) => tx.user.findUnique({ where: { id: pagador.id }, select: { id: true } }))).toBeNull();
    } finally {
      await root.$transaction(async (tx) => {
        await tx.$executeRawUnsafe("SET LOCAL session_replication_role = replica");
        await tx.anexoDeLancamento.deleteMany({ where: { lancamento: { descricao: { startsWith: marca } } } });
        await tx.historicoDeLancamento.deleteMany({ where: { lancamento: { descricao: { startsWith: marca } } } });
        await tx.baixaDoLancamento.deleteMany({ where: { lancamento: { descricao: { startsWith: marca } } } });
        await tx.lancamento.deleteMany({ where: { descricao: { startsWith: marca } } });
      });
      await root.categoriaFinanceira.deleteMany({ where: { nome: { startsWith: marca } } });
      await root.fornecedor.deleteMany({ where: fornecedor });
    }
  });

  it("centro de custo (PLU-362): a tela não tem política em tabela nenhuma, lê só pelas funções, e as tabelas filhas seguem fechadas para ela", async () => {
    const criarPessoa = async (nome: string, telas: string[]) => {
      const pessoa = await root.user.create({ data: { name: `${marca}-${nome}`, email: `${marca}-${nome}@teste.local` } });
      idsUsuarios.push(pessoa.id);
      const hash = randomBytes(32).toString("hex");
      pessoas.set(nome, { id: pessoa.id, hash });
      await root.session.create({ data: { userId: pessoa.id, tokenHash: hash, expiresAt: new Date(Date.now() + 3_600_000), absoluteExpiresAt: new Date(Date.now() + 7_200_000) } });
      await root.userDepartamento.create({ data: { userId: pessoa.id, departamento: "financeiro", nivel: "membro", telas } });
      return pessoa;
    };
    const responsavel = await criarPessoa("cc-responsavel", []);
    await criarPessoa("cc", ["financeiro.centro-de-custo"]);
    await criarPessoa("cc-pagar", ["financeiro.pagar"]);
    const fornecedor = await root.fornecedor.create({ data: { nome: `${marca}-cc-forn`, categoria: "servico" }, select: { id: true } });
    const despesa = await root.categoriaFinanceira.create({ data: { companyId: empresaId, codigo: "9.8.1", nome: `${marca}-cc-desp`, tipo: "despesa", natureza: "material", grupoNome: "RLS" }, select: { id: true } });
    const outraDespesa = await root.categoriaFinanceira.create({ data: { companyId: empresaId, codigo: "9.8.2", nome: `${marca}-cc-outra`, tipo: "despesa", natureza: "outros", grupoNome: "RLS" }, select: { id: true } });
    const receita = await root.categoriaFinanceira.create({ data: { companyId: empresaId, codigo: "9.8.3", nome: `${marca}-cc-rec`, tipo: "receita", natureza: "receita", grupoNome: "RLS" }, select: { id: true } });
    const projeto = await root.obra.create({ data: { companyId: empresaId, nome: `${marca}-cc-projeto`, clientId: registros.get("a")!, responsavelId: responsavel.id }, select: { id: true } });
    const comum = { companyId: empresaId, valor: 10, vencimento: new Date(), origem: "avulsa" as const };
    const saidaComProjeto = await root.lancamento.create({ data: { ...comum, tipo: "saida", fornecedorId: fornecedor.id, categoriaId: despesa.id, obraId: projeto.id, descricao: `${marca}-cc-saida`, etapa: "aberta" }, select: { id: true } });
    const saidaSemProjeto = await root.lancamento.create({ data: { ...comum, tipo: "saida", fornecedorId: fornecedor.id, categoriaId: outraDespesa.id, descricao: `${marca}-cc-saida-solta`, etapa: "aberta" }, select: { id: true } });
    const entradaComProjeto = await root.lancamento.create({ data: { ...comum, tipo: "entrada", clientId: registros.get("a")!, categoriaId: receita.id, obraId: projeto.id, descricao: `${marca}-cc-entrada`, competencia: "2026-11", etapa: "gerada", origem: "cobranca_manual" }, select: { id: true } });
    const entradaSemProjeto = await root.lancamento.create({ data: { ...comum, tipo: "entrada", clientId: registros.get("a")!, categoriaId: receita.id, descricao: `${marca}-cc-entrada-solta`, competencia: "2026-12", etapa: "gerada", origem: "cobranca_manual" }, select: { id: true } });
    const pedido = await root.pedidoDeCompra.create({ data: { companyId: empresaId, titulo: `${marca}-cc-pedido`, destino: "obra", obraId: projeto.id, solicitanteId: responsavel.id, prazoEntregaDesejado: new Date() }, select: { id: true } });
    const pedidoInterno = await root.pedidoDeCompra.create({ data: { companyId: empresaId, titulo: `${marca}-cc-pedido-interno`, destino: "interno", solicitanteId: responsavel.id, prazoEntregaDesejado: new Date() }, select: { id: true } });
    const item = await root.itemDeEstoque.create({ data: { companyId: empresaId, codigo: "RLS-CC", nome: `${marca}-cc-item`, categoria: "outros", unidade: "un" }, select: { id: true } });
    const itemSemSaida = await root.itemDeEstoque.create({ data: { companyId: empresaId, codigo: "RLS-CC2", nome: `${marca}-cc-item2`, categoria: "outros", unidade: "un" }, select: { id: true } });
    const saida = (obraId: string | null) => ({ itemId: item.id, tipo: "saida" as const, data: new Date(), quantidade: 1, destino: "interno" as const, saldoDepois: 5, registradaPorId: responsavel.id, ...(obraId ? { destino: "obra" as const, obraId } : {}) });
    const saidaDoProjeto = await root.movimentacaoDeEstoque.create({ data: saida(projeto.id), select: { id: true } });
    const saidaSemDestino = await root.movimentacaoDeEstoque.create({ data: saida(null), select: { id: true } });
    // As filhas do lançamento e da obra, que as políticas antigas abriam à tela por herdar a visibilidade da linha-mãe.
    const anexo = await root.anexoDeLancamento.create({ data: { lancamentoId: saidaComProjeto.id, tipo: "comprovante", arquivoChave: `${marca}/cc.pdf`, arquivoNome: "cc.pdf", arquivoTamanho: 1, arquivoTipo: "application/pdf" }, select: { id: true } });
    const historico = await root.historicoDeLancamento.create({ data: { lancamentoId: saidaComProjeto.id, tipo: "editado" }, select: { id: true } });
    await root.ucDeLancamento.create({ data: { lancamentoId: saidaComProjeto.id, consumerUnitId: unidades.get("a")! } });
    const envio = await root.omieEnvio.create({ data: { lancamentoId: saidaComProjeto.id, companyId: empresaId, operacao: "upsert" }, select: { id: true } });
    await root.omieLancamento.upsert({ where: { lancamentoId: saidaComProjeto.id }, create: { lancamentoId: saidaComProjeto.id, companyId: empresaId }, update: {} });
    await root.omieCategoria.create({ data: { categoriaId: despesa.id, companyId: empresaId, omieCodigo: `${marca}-cc` } });
    const marco = await root.marcoDeObra.create({ data: { obraId: projeto.id, ordem: 1, nome: `${marca}-cc-marco`, previstoEm: new Date() }, select: { id: true } });
    const documento = await root.documentoDeObra.create({ data: { obraId: projeto.id, serieId: randomUUID(), versao: 1, categoria: "outro", arquivoChave: `${marca}/cc-doc.pdf`, arquivoNome: "doc.pdf", arquivoTamanho: 1, arquivoTipo: "application/pdf" }, select: { id: true } });
    const ver = (nome: string, leitura: (tx: Prisma.TransactionClient) => Promise<unknown>) => contexto(nome, leitura);
    const lancamento = (nome: string, alvo: { id: string }) => ver(nome, (tx) => tx.lancamento.findUnique({ where: alvo, select: { id: true } }));
    const funcao = <T extends object>(nome: string, consulta: Prisma.Sql) => contexto(nome, (tx) => tx.$queryRaw<T[]>(consulta));
    try {
      // 1. A tela não lê NADA direto: nem os lançamentos com projeto, nem o projeto, o pedido, a saída do estoque, o item
      // ou a categoria (a leitura dela é só pelas funções, abaixo). Quem tem Contas a pagar segue vendo só a saída.
      for (const alvo of [saidaComProjeto, saidaSemProjeto, entradaComProjeto, entradaSemProjeto]) expect(await lancamento("cc", alvo), "cc").toBeNull();
      expect(await lancamento("cc-pagar", saidaComProjeto)).toEqual(saidaComProjeto);
      expect(await lancamento("cc-pagar", entradaComProjeto)).toBeNull();
      for (const nome of ["a", "sem-tela"]) {
        expect(await lancamento(nome, saidaComProjeto), nome).toBeNull();
        expect(await lancamento(nome, entradaComProjeto), nome).toBeNull();
      }
      expect(await ver("cc", (tx) => tx.obra.findUnique({ where: projeto, select: { id: true } }))).toBeNull();
      expect(await ver("cc-pagar", (tx) => tx.obra.findUnique({ where: projeto, select: { id: true } }))).toEqual(projeto);
      expect(await ver("cc", (tx) => tx.pedidoDeCompra.findUnique({ where: pedido, select: { id: true } }))).toBeNull();
      expect(await ver("cc", (tx) => tx.movimentacaoDeEstoque.findUnique({ where: saidaDoProjeto, select: { id: true } }))).toBeNull();
      expect(await ver("cc", (tx) => tx.itemDeEstoque.findUnique({ where: item, select: { id: true } }))).toBeNull();
      expect(await ver("cc", (tx) => tx.categoriaFinanceira.findUnique({ where: despesa, select: { id: true } }))).toBeNull();
      expect(await ver("cc", (tx) => tx.categoriaFinanceira.findUnique({ where: receita, select: { id: true } }))).toBeNull();
      // Cliente, fornecedor e diretório seguem fechados: os nomes vêm só pela função.
      expect(await ver("cc", (tx) => tx.client.findUnique({ where: { id: registros.get("a")! }, select: { id: true } }))).toBeNull();
      expect(await ver("cc", (tx) => tx.fornecedor.findUnique({ where: fornecedor, select: { id: true } }))).toBeNull();

      // 2. As filhas seguem fechadas para a tela, e abertas para quem as lê de verdade (Contas a pagar; quem vê a obra).
      const filhas = (tx: Prisma.TransactionClient) => Promise.all([
        tx.anexoDeLancamento.count({ where: { id: anexo.id } }),
        tx.historicoDeLancamento.count({ where: { id: historico.id } }),
        tx.ucDeLancamento.count({ where: { lancamentoId: saidaComProjeto.id } }),
        tx.omieEnvio.count({ where: { id: envio.id } }),
        tx.omieLancamento.count({ where: { lancamentoId: saidaComProjeto.id } }),
        tx.omieCategoria.count({ where: { categoriaId: despesa.id } }),
        tx.marcoDeObra.count({ where: { id: marco.id } }),
        tx.documentoDeObra.count({ where: { id: documento.id } }),
      ]);
      expect(await ver("cc", filhas)).toEqual([0, 0, 0, 0, 0, 0, 0, 0]);
      expect(await ver("cc-pagar", filhas)).toEqual([1, 1, 1, 1, 1, 1, 1, 1]);
      // ...e a tela não escreve nelas: inserir na filha de um lançamento que ela não enxerga é recusado, e o que existe não muda.
      await expect(contexto("cc", (tx) => tx.anexoDeLancamento.create({ data: { lancamentoId: saidaComProjeto.id, tipo: "comprovante", arquivoChave: `${marca}/cc2.pdf`, arquivoNome: "cc2.pdf", arquivoTamanho: 1, arquivoTipo: "application/pdf" } }))).rejects.toThrow(/row-level security/);
      await expect(contexto("cc", (tx) => tx.historicoDeLancamento.create({ data: { lancamentoId: saidaComProjeto.id, tipo: "editado" } }))).rejects.toThrow(/row-level security/);
      await expect(contexto("cc", (tx) => tx.ucDeLancamento.create({ data: { lancamentoId: entradaComProjeto.id, consumerUnitId: unidades.get("a")! } }))).rejects.toThrow(/row-level security/);
      await expect(contexto("cc", (tx) => tx.omieEnvio.create({ data: { lancamentoId: saidaComProjeto.id, companyId: empresaId, operacao: "cancelar" } }))).rejects.toThrow();
      expect((await contexto("cc", (tx) => tx.omieEnvio.updateMany({ where: { id: envio.id }, data: { estado: "descartado" } }))).count).toBe(0);
      expect((await contexto("cc", (tx) => tx.anexoDeLancamento.updateMany({ where: { id: anexo.id }, data: { arquivoNome: "x" } }))).count).toBe(0);
      expect((await contexto("cc", (tx) => tx.marcoDeObra.updateMany({ where: { id: marco.id }, data: { nome: "x" } }))).count).toBe(0);
      expect((await contexto("cc", (tx) => tx.documentoDeObra.updateMany({ where: { id: documento.id }, data: { arquivoNome: "x" } }))).count).toBe(0);

      // 3. As funções: a tela lê o projeto, as duas pontas dos lançamentos, as saídas do estoque e os pedidos DELE; ninguém mais.
      type Linha = { id: string };
      const doProjeto = (nome: string) => Promise.all([
        funcao<Linha>(nome, Prisma.sql`SELECT id FROM plugga_security.centro_de_custo_obra(${projeto.id}::uuid)`),
        funcao<Linha>(nome, Prisma.sql`SELECT id FROM plugga_security.centro_de_custo_lancamentos(${projeto.id}::uuid)`),
        funcao<Linha>(nome, Prisma.sql`SELECT id FROM plugga_security.centro_de_custo_material(${projeto.id}::uuid)`),
        funcao<Linha>(nome, Prisma.sql`SELECT id FROM plugga_security.centro_de_custo_compras(${projeto.id}::uuid)`),
        funcao<Linha>(nome, Prisma.sql`SELECT id FROM plugga_security.centro_de_custo_lista(NULL, NULL, ${`${marca}-cc-projeto`}::text, ARRAY[]::text[], ARRAY[]::text[])`),
      ]);
      const [obra, lancamentos, material, compras, lista] = await doProjeto("cc");
      expect(obra.map((l) => l.id)).toEqual([projeto.id]);
      expect(lancamentos.map((l) => l.id).sort()).toEqual([saidaComProjeto.id, entradaComProjeto.id].sort());
      expect(material.map((l) => l.id)).toEqual([saidaDoProjeto.id]);
      expect(compras.map((l) => l.id)).toEqual([pedido.id]);
      expect(lista.map((l) => l.id)).toEqual([projeto.id]);
      // O pedido interno, a saída sem projeto e o lançamento solto não aparecem em lugar nenhum.
      expect([...lancamentos, ...compras, ...material].some((l) => [saidaSemProjeto.id, entradaSemProjeto.id, pedidoInterno.id, saidaSemDestino.id].includes(l.id))).toBe(false);
      for (const nome of ["cc-pagar", "a", "sem-tela", "financeiro"]) {
        expect((await doProjeto(nome)).map((linhas) => linhas.length), nome).toEqual([0, 0, 0, 0, 0]);
      }
      expect((await doProjeto("admin")).map((linhas) => linhas.length)).toEqual([1, 2, 1, 1, 1]);
      // Sem sessão (sem a GUC do contexto) as funções também não devolvem nada.
      expect(await app().$queryRaw<Linha[]>`SELECT id FROM plugga_security.centro_de_custo_lancamentos(${projeto.id}::uuid)`).toEqual([]);

      const nomes = (nome: string, alvo: string | null) => contexto(nome, (tx) => tx.$queryRaw<{ tipo: string; id: string; nome: string }[]>`SELECT tipo, id, nome FROM plugga_security.nomes_do_centro_de_custo(${alvo}::uuid)`);
      const nomesDoProjeto = await nomes("cc", projeto.id);
      expect(nomesDoProjeto.map((n) => [n.tipo, n.id]).sort()).toEqual([["cliente", registros.get("a")!], ["fornecedor", fornecedor.id], ["pessoa", responsavel.id]].sort());
      expect((await nomes("cc", null)).map((n) => n.tipo).sort()).toEqual(expect.arrayContaining(["cliente", "pessoa"]));
      for (const nome of ["cc-pagar", "a", "sem-tela", "financeiro"]) expect(await nomes(nome, projeto.id), nome).toEqual([]);
      expect((await nomes("admin", projeto.id)).length).toBe(3);

      // 4. Só leitura: nada de inserir, mudar ou apagar, nem lançamento, nem projeto, nem estoque, nem pedido.
      const novo = { ...comum, tipo: "saida" as const, fornecedorId: fornecedor.id, categoriaId: despesa.id, obraId: projeto.id, descricao: `${marca}-cc-nova`, etapa: "aberta" as const };
      await expect(contexto("cc", (tx) => tx.lancamento.create({ data: novo }))).rejects.toThrow(/row-level security/);
      await expect(contexto("cc", (tx) => tx.lancamento.create({ data: { ...novo, tipo: "entrada", fornecedorId: null, clientId: registros.get("a")!, categoriaId: receita.id, competencia: "2027-01", etapa: "gerada", origem: "cobranca_manual" } }))).rejects.toThrow(/row-level security/);
      expect((await contexto("cc", (tx) => tx.lancamento.updateMany({ where: { id: saidaComProjeto.id }, data: { descricao: "x" } }))).count).toBe(0);
      expect((await contexto("cc", (tx) => tx.lancamento.updateMany({ where: { id: entradaComProjeto.id }, data: { obraId: null } }))).count).toBe(0);
      await expect(contexto("cc", (tx) => tx.lancamento.deleteMany({ where: { id: saidaComProjeto.id } }))).rejects.toThrow(/permission denied/);
      expect((await contexto("cc", (tx) => tx.obra.updateMany({ where: projeto, data: { nome: "x" } }))).count).toBe(0);
      await expect(contexto("cc", (tx) => tx.obra.create({ data: { companyId: empresaId, nome: `${marca}-cc-obra-nova` } }))).rejects.toThrow(/row-level security/);
      await expect(contexto("cc", (tx) => tx.movimentacaoDeEstoque.create({ data: { ...saida(projeto.id), itemId: itemSemSaida.id } }))).rejects.toThrow(/row-level security/);
      expect((await contexto("cc", (tx) => tx.pedidoDeCompra.updateMany({ where: pedido, data: { titulo: "x" } }))).count).toBe(0);
      expect((await contexto("cc", (tx) => tx.itemDeEstoque.updateMany({ where: item, data: { nome: "x" } }))).count).toBe(0);

      // 5. A forma no catálogo: nenhuma política cita a tela do Centro de custo; as funções são DEFINER, de SQL estático,
      // com o search_path fixo, sem EXECUTE para PUBLIC e com EXECUTE para o grupo da aplicação.
      const [contagem] = await root.$queryRaw<{ politicas: number }[]>`
        SELECT count(*)::int AS politicas FROM pg_policies WHERE schemaname = 'public' AND (coalesce(qual, '') || coalesce(with_check, '')) LIKE '%financeiro.centro-de-custo%'`;
      expect(contagem?.politicas).toBe(0);
      const formas = await root.$queryRaw<{ nome: string; definer: boolean; fixo: boolean; estatica: boolean; publico: boolean; runtime: boolean }[]>`
        SELECT p.proname AS nome, p.prosecdef AS definer,
               coalesce(p.proconfig::text LIKE '%search_path=pg_catalog, pg_temp%', false) AS fixo,
               l.lanname = 'sql' AS estatica,
               EXISTS (SELECT 1 FROM aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a WHERE a.grantee = 0 AND a.privilege_type = 'EXECUTE') AS publico,
               has_function_privilege('plugga_runtime', p.oid, 'EXECUTE') AS runtime
          FROM pg_proc p JOIN pg_language l ON l.oid = p.prolang
         WHERE p.pronamespace = 'plugga_security'::regnamespace
           AND p.proname IN ('centro_de_custo_lista', 'centro_de_custo_obra', 'centro_de_custo_lancamentos', 'centro_de_custo_material', 'centro_de_custo_compras', 'nomes_do_centro_de_custo')
         ORDER BY p.proname`;
      expect(formas.map((f) => f.nome)).toEqual(["centro_de_custo_compras", "centro_de_custo_lancamentos", "centro_de_custo_lista", "centro_de_custo_material", "centro_de_custo_obra", "nomes_do_centro_de_custo"]);
      for (const f of formas) expect(f, f.nome).toMatchObject({ definer: true, fixo: true, estatica: true, publico: false, runtime: true });
    } finally {
      await root.$transaction(async (tx) => {
        await tx.$executeRawUnsafe("SET LOCAL session_replication_role = replica");
        await tx.omieEnvio.deleteMany({ where: { lancamentoId: saidaComProjeto.id } });
        await tx.omieLancamento.deleteMany({ where: { lancamentoId: saidaComProjeto.id } });
        await tx.omieCategoria.deleteMany({ where: { categoriaId: despesa.id } });
        await tx.ucDeLancamento.deleteMany({ where: { lancamentoId: saidaComProjeto.id } });
        await tx.anexoDeLancamento.deleteMany({ where: { lancamento: { descricao: { startsWith: marca } } } });
        await tx.historicoDeLancamento.deleteMany({ where: { lancamento: { descricao: { startsWith: marca } } } });
        await tx.baixaDoLancamento.deleteMany({ where: { lancamento: { descricao: { startsWith: marca } } } });
        await tx.lancamento.deleteMany({ where: { descricao: { startsWith: marca } } });
        await tx.movimentacaoDeEstoque.deleteMany({ where: { itemId: { in: [item.id, itemSemSaida.id] } } });
        await tx.itemDeEstoque.deleteMany({ where: { id: { in: [item.id, itemSemSaida.id] } } });
        await tx.pedidoDeCompra.deleteMany({ where: { id: { in: [pedido.id, pedidoInterno.id] } } });
        await tx.documentoDeObra.deleteMany({ where: { obraId: projeto.id } });
        await tx.marcoDeObra.deleteMany({ where: { obraId: projeto.id } });
        await tx.obra.deleteMany({ where: { id: projeto.id } });
      });
      await root.categoriaFinanceira.deleteMany({ where: { nome: { startsWith: marca } } });
      await root.fornecedor.deleteMany({ where: fornecedor });
    }
  });

  it("relatórios salvos do Financeiro (PLU-360): a tela lê e cria; só o autor ou a gerência edita e apaga; o autor não muda; a função de nomes exige a tela", async () => {
    const criarPessoa = async (nome: string, nivel: "membro" | "gerente", telas: string[]) => {
      const pessoa = await root.user.create({ data: { name: `${marca}-${nome}`, email: `${marca}-${nome}@teste.local` } });
      idsUsuarios.push(pessoa.id);
      const hash = randomBytes(32).toString("hex");
      pessoas.set(nome, { id: pessoa.id, hash });
      await root.session.create({ data: { userId: pessoa.id, tokenHash: hash, expiresAt: new Date(Date.now() + 3_600_000), absoluteExpiresAt: new Date(Date.now() + 7_200_000) } });
      await root.userDepartamento.create({ data: { userId: pessoa.id, departamento: "financeiro", nivel, telas } });
      return pessoa.id;
    };
    const tela = ["financeiro.relatorios"];
    const autor = await criarPessoa("rel-autor", "membro", tela);
    const colega = await criarPessoa("rel-colega", "membro", tela);
    await criarPessoa("rel-gerente", "gerente", tela);
    await criarPessoa("rel-gerente-pagar", "gerente", ["financeiro.pagar"]);
    await criarPessoa("rel-pagar", "membro", ["financeiro.pagar"]);
    type Id = { id: string }[];
    const inserir = (quem: string, criadoPor: string, nome: string) => contexto(quem, (tx) => tx.$queryRaw<Id>`
      INSERT INTO relatorios_do_financeiro (criado_por_id, especie, nome, modelo, filtros, atalho)
      VALUES (${criadoPor}::uuid, 'relatorio', ${`${marca}-${nome}`}, 'categorias', '{}'::jsonb, 'mes') RETURNING id`);
    const ler = (quem: string) => contexto(quem, (tx) => tx.$queryRaw<Id>`SELECT id FROM relatorios_do_financeiro WHERE nome LIKE ${`${marca}-%`}`);
    const renomear = (quem: string, id: string, nome: string) => contexto(quem, (tx) => tx.$queryRaw<Id>`UPDATE relatorios_do_financeiro SET nome = ${`${marca}-${nome}`} WHERE id = ${id}::uuid RETURNING id`);
    const apagar = (quem: string, id: string) => contexto(quem, (tx) => tx.$queryRaw<Id>`DELETE FROM relatorios_do_financeiro WHERE id = ${id}::uuid RETURNING id`);
    const nomeNoBanco = async (id: string) => (await root.relatorioDoFinanceiro.findUnique({ where: { id }, select: { nome: true } }))?.nome ?? null;
    try {
      // Criar: a tela, e o autor é a própria sessão.
      const [proprio] = await inserir("rel-autor", autor, "meu");
      await expect(inserir("rel-autor", colega, "em-nome-do-colega")).rejects.toThrow();
      await expect(inserir("rel-pagar", pessoas.get("rel-pagar")!.id, "sem-a-tela")).rejects.toThrow();
      await expect(inserir("rel-gerente-pagar", pessoas.get("rel-gerente-pagar")!.id, "gerente-sem-a-tela")).rejects.toThrow();
      // Ler: quem tem a tela vê o de todos; quem não tem não vê linha alguma.
      expect((await ler("rel-colega")).map((r) => r.id)).toContain(proprio!.id);
      expect(await ler("rel-pagar")).toEqual([]);
      expect(await ler("rel-gerente-pagar")).toEqual([]);
      // Editar e apagar: o colega com a tela, não; quem é da gerência mas sem a tela, não; o banco decide, não o controlador.
      expect(await renomear("rel-colega", proprio!.id, "do-colega")).toEqual([]);
      expect(await apagar("rel-colega", proprio!.id)).toEqual([]);
      expect(await renomear("rel-gerente-pagar", proprio!.id, "gerente-sem-a-tela")).toEqual([]);
      expect(await apagar("rel-gerente-pagar", proprio!.id)).toEqual([]);
      expect(await nomeNoBanco(proprio!.id)).toBe(`${marca}-meu`);
      // O autor edita o próprio; o autor não se troca (nem o autor passa o relatório adiante).
      expect(await renomear("rel-autor", proprio!.id, "meu-renomeado")).toEqual([{ id: proprio!.id }]);
      await expect(contexto("rel-autor", (tx) => tx.$executeRaw`UPDATE relatorios_do_financeiro SET criado_por_id = ${colega}::uuid WHERE id = ${proprio!.id}::uuid`)).rejects.toThrow();
      await expect(root.$executeRaw`UPDATE relatorios_do_financeiro SET criado_por_id = ${colega}::uuid WHERE id = ${proprio!.id}::uuid`).rejects.toThrow();
      await expect(root.$executeRaw`UPDATE relatorios_do_financeiro SET especie = 'modelo' WHERE id = ${proprio!.id}::uuid`).rejects.toThrow();
      expect((await root.relatorioDoFinanceiro.findUniqueOrThrow({ where: { id: proprio!.id } })).criadoPorId).toBe(autor);
      // A gerência do Financeiro com a tela edita e apaga o de outra pessoa, sem virar o autor.
      expect(await renomear("rel-gerente", proprio!.id, "da-gerencia")).toEqual([{ id: proprio!.id }]);
      expect((await root.relatorioDoFinanceiro.findUniqueOrThrow({ where: { id: proprio!.id } })).criadoPorId).toBe(autor);
      expect(await apagar("rel-gerente", proprio!.id)).toEqual([{ id: proprio!.id }]);
      const [outro] = await inserir("rel-colega", colega, "do-colega");
      expect(await apagar("rel-colega", outro!.id)).toEqual([{ id: outro!.id }]);
      // O nome do autor: só para quem tem a tela, e só de quem criou algum relatório.
      const [vivo] = await inserir("rel-autor", autor, "para-os-nomes");
      const nomes = (quem: string, alvos: string[]) => contexto(quem, (tx) => tx.$queryRaw<{ id: string; nome: string }[]>`SELECT id, nome FROM plugga_security.nomes_dos_autores_de_relatorios(${alvos}::uuid[])`);
      expect(vivo).toBeDefined();
      expect(await nomes("rel-colega", [autor, colega])).toEqual([{ id: autor, nome: `${marca}-rel-autor` }]);
      expect(await nomes("rel-pagar", [autor])).toEqual([]);
      expect(await nomes("rel-gerente-pagar", [autor])).toEqual([]);
      expect(await app().$queryRaw`SELECT id FROM plugga_security.nomes_dos_autores_de_relatorios(ARRAY[${autor}]::uuid[])`).toEqual([]);
      const [forma] = await root.$queryRaw<{ definer: boolean; fixo: boolean; publico: boolean; runtime: boolean }[]>`
        SELECT p.prosecdef AS definer, coalesce(p.proconfig::text LIKE '%search_path=pg_catalog, pg_temp%', false) AS fixo,
               EXISTS (SELECT 1 FROM aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a WHERE a.grantee = 0 AND a.privilege_type = 'EXECUTE') AS publico,
               has_function_privilege('plugga_runtime', p.oid, 'EXECUTE') AS runtime
          FROM pg_proc p WHERE p.oid = 'plugga_security.nomes_dos_autores_de_relatorios(uuid[])'::regprocedure`;
      expect(forma).toEqual({ definer: true, fixo: true, publico: false, runtime: true });
      // Nenhuma política nova nas tabelas-base: a leitura dos lançamentos não ganhou a tela Relatórios.
      const [politicas] = await root.$queryRaw<{ n: number }[]>`
        SELECT count(*)::int AS n FROM pg_policies
         WHERE schemaname = 'public' AND tablename <> 'relatorios_do_financeiro' AND (coalesce(qual, '') || coalesce(with_check, '')) LIKE '%financeiro.relatorios%'`;
      expect(politicas?.n).toBe(0);
    } finally {
      await root.relatorioDoFinanceiro.deleteMany({ where: { nome: { startsWith: marca } } });
    }
  });

  it("relatórios, motor (PLU-360 R3a): quem tem só Relatórios lê os dois lados pelas funções, não lê as tabelas-base e não escreve em nada", async () => {
    const criarPessoa = async (nome: string, telas: string[]) => {
      const pessoa = await root.user.create({ data: { name: `${marca}-${nome}`, email: `${marca}-${nome}@teste.local` } });
      idsUsuarios.push(pessoa.id);
      const hash = randomBytes(32).toString("hex");
      pessoas.set(nome, { id: pessoa.id, hash });
      await root.session.create({ data: { userId: pessoa.id, tokenHash: hash, expiresAt: new Date(Date.now() + 3_600_000), absoluteExpiresAt: new Date(Date.now() + 7_200_000) } });
      await root.userDepartamento.create({ data: { userId: pessoa.id, departamento: "financeiro", nivel: "membro", telas } });
    };
    await criarPessoa("rm-so-relatorios", ["financeiro.relatorios"]);
    await criarPessoa("rm-pagar", ["financeiro.pagar"]);
    const fornecedor = await root.fornecedor.create({ data: { nome: `${marca}-rm-forn`, categoria: "servico" }, select: { id: true } });
    const despesa = await root.categoriaFinanceira.create({ data: { companyId: empresaId, codigo: "9.7.1", nome: `${marca}-rm-desp`, tipo: "despesa", natureza: "outros", grupoNome: "RLS" }, select: { id: true } });
    const receita = await root.categoriaFinanceira.create({ data: { companyId: empresaId, codigo: "9.7.2", nome: `${marca}-rm-rec`, tipo: "receita", natureza: "receita", grupoNome: "RLS" }, select: { id: true } });
    const dia = new Date("2034-06-15T04:00:00Z");
    const comum = { companyId: empresaId, valor: 10, vencimento: dia, origem: "avulsa" as const };
    const saida = await root.lancamento.create({ data: { ...comum, tipo: "saida", fornecedorId: fornecedor.id, categoriaId: despesa.id, descricao: `${marca}-rm-saida`, etapa: "aberta" }, select: { id: true } });
    const entrada = await root.lancamento.create({ data: { ...comum, tipo: "entrada", clientId: registros.get("a")!, categoriaId: receita.id, descricao: `${marca}-rm-entrada`, competencia: "2034-06", etapa: "gerada", origem: "cobranca_manual" }, select: { id: true } });
    // Linhas que existem de verdade nas tabelas filhas que o S1 do Centro de custo mostrou ficarem expostas por uma política de SELECT em lancamentos.
    const ucDaSaida = await root.ucDeLancamento.create({ data: { lancamentoId: saida.id, consumerUnitId: unidades.get("a")! } });
    const envioDaSaida = await root.omieEnvio.create({ data: { lancamentoId: saida.id, companyId: empresaId, operacao: "upsert" }, select: { id: true } });
    const doBanco = (nome: string) => contexto(nome, (tx) => tx.$queryRaw<{ lado: string; quantidade: number }[]>`
      SELECT lado, quantidade FROM plugga_security.relatorio_resultado(
        ARRAY['entrada','saida']::text[], ARRAY[${empresaId}]::text[], 'vencimento', ${dia}::timestamptz, ${new Date("2034-06-16T04:00:00Z")}::timestamptz, '', '',
        ${new Date("2034-06-01T04:00:00Z")}::timestamptz, NULL::text, 'categorias', ARRAY[]::text[], ARRAY[]::text[], ARRAY[]::uuid[], ARRAY[]::uuid[], ARRAY[]::uuid[], ARRAY[]::uuid[],
        NULL::text, false) ORDER BY lado`);
    try {
      // A tela lê os dois lados pela função, sem Contas a pagar nem a receber...
      expect(await doBanco("rm-so-relatorios")).toEqual([{ lado: "entrada", quantidade: 1 }, { lado: "saida", quantidade: 1 }]);
      // ...mas nenhuma tabela-base diretamente.
      for (const alvo of [saida, entrada]) expect(await contexto("rm-so-relatorios", (tx) => tx.lancamento.findUnique({ where: alvo, select: { id: true } }))).toBeNull();
      for (const nome of ["rm-so-relatorios"]) {
        expect(await contexto(nome, (tx) => tx.categoriaFinanceira.findUnique({ where: despesa, select: { id: true } }))).toBeNull();
        expect(await contexto(nome, (tx) => tx.fornecedor.findUnique({ where: fornecedor, select: { id: true } }))).toBeNull();
        expect(await contexto(nome, (tx) => tx.client.findUnique({ where: { id: registros.get("a")! }, select: { id: true } }))).toBeNull();
      }
      // Quem tem só Contas a pagar (sem a tela) não recebe nada da função, e continua vendo só a saída pela política de sempre.
      expect(await doBanco("rm-pagar")).toEqual([]);
      expect(await contexto("rm-pagar", (tx) => tx.lancamento.findUnique({ where: entrada, select: { id: true } }))).toBeNull();
      // Só leitura: nem lançamento novo, nem mudança, nem exclusão, nem nas filhas.
      await expect(contexto("rm-so-relatorios", (tx) => tx.lancamento.create({ data: { ...comum, tipo: "saida", fornecedorId: fornecedor.id, categoriaId: despesa.id, descricao: `${marca}-rm-nova`, etapa: "aberta" } }))).rejects.toThrow(/row-level security/);
      expect((await contexto("rm-so-relatorios", (tx) => tx.lancamento.updateMany({ where: { id: saida.id }, data: { descricao: "x" } }))).count).toBe(0);
      await expect(contexto("rm-so-relatorios", (tx) => tx.lancamento.deleteMany({ where: { id: saida.id } }))).rejects.toThrow(/permission denied/);
      await expect(contexto("rm-so-relatorios", (tx) => tx.anexoDeLancamento.create({ data: { lancamentoId: saida.id, tipo: "comprovante", arquivoChave: `${marca}/rm.pdf`, arquivoNome: "rm.pdf", arquivoTamanho: 1, arquivoTipo: "application/pdf" } }))).rejects.toThrow(/row-level security/);
      await expect(contexto("rm-so-relatorios", (tx) => tx.historicoDeLancamento.create({ data: { lancamentoId: saida.id, tipo: "editado" } }))).rejects.toThrow(/row-level security/);
      expect((await contexto("rm-so-relatorios", (tx) => tx.categoriaFinanceira.updateMany({ where: { id: despesa.id }, data: { nome: "x" } }))).count).toBe(0);
      // Nem nas UCs do lançamento nem na fila do OMIE: não lê, não cria, não altera e não apaga, com o login runtime.
      expect(await contexto("rm-so-relatorios", (tx) => Promise.all([tx.ucDeLancamento.count({ where: { lancamentoId: saida.id } }), tx.omieEnvio.count({ where: { id: envioDaSaida.id } })]))).toEqual([0, 0]);
      await expect(contexto("rm-so-relatorios", (tx) => tx.ucDeLancamento.create({ data: { lancamentoId: entrada.id, consumerUnitId: unidades.get("a")! } }))).rejects.toThrow(/row-level security/);
      await expect(contexto("rm-so-relatorios", (tx) => tx.omieEnvio.create({ data: { lancamentoId: saida.id, companyId: empresaId, operacao: "cancelar" } }))).rejects.toThrow();
      expect((await contexto("rm-so-relatorios", (tx) => tx.omieEnvio.updateMany({ where: { id: envioDaSaida.id }, data: { estado: "descartado" } }))).count).toBe(0);
      await expect(contexto("rm-so-relatorios", (tx) => tx.ucDeLancamento.deleteMany({ where: { lancamentoId: saida.id } }))).rejects.toThrow(/permission denied/);
      await expect(contexto("rm-so-relatorios", (tx) => tx.omieEnvio.deleteMany({ where: { id: envioDaSaida.id } }))).rejects.toThrow(/permission denied/);
      // As linhas seguem como estavam, vistas pelo dono do banco.
      expect(await root.omieEnvio.findUniqueOrThrow({ where: { id: envioDaSaida.id }, select: { estado: true } })).toEqual({ estado: "pendente" });
      expect(await root.ucDeLancamento.count({ where: { lancamentoId: ucDaSaida.lancamentoId } })).toBe(1);
    } finally {
      await root.$transaction(async (tx) => {
        await tx.$executeRawUnsafe("SET LOCAL session_replication_role = replica");
        await tx.omieEnvio.deleteMany({ where: { lancamentoId: saida.id } });
        await tx.omieLancamento.deleteMany({ where: { lancamentoId: saida.id } });
        await tx.ucDeLancamento.deleteMany({ where: { lancamentoId: saida.id } });
        await tx.baixaDoLancamento.deleteMany({ where: { lancamento: { descricao: { startsWith: `${marca}-rm-` } } } });
        await tx.lancamento.deleteMany({ where: { descricao: { startsWith: `${marca}-rm-` } } });
      });
      await root.categoriaFinanceira.deleteMany({ where: { id: { in: [despesa.id, receita.id] } } });
      await root.fornecedor.deleteMany({ where: fornecedor });
    }
  });

  it("omie por empresa: o par e a conferência são de quem gere o OMIE; o uso só sai do par conferido", async () => {
    const membro = await root.user.create({ data: { name: `${marca}-omie-membro`, email: `${marca}-omie-membro@teste.local` } });
    idsUsuarios.push(membro.id);
    const hash = randomBytes(32).toString("hex");
    pessoas.set("omie-membro", { id: membro.id, hash });
    await root.session.create({ data: { userId: membro.id, tokenHash: hash, expiresAt: new Date(Date.now() + 3_600_000), absoluteExpiresAt: new Date(Date.now() + 7_200_000) } });
    await root.userDepartamento.create({ data: { userId: membro.id, departamento: "financeiro", nivel: "membro", telas: ["financeiro.pagar"] } });
    const par = (chave: string) => ({ chave, valorCifrado: "x", iv: "y", tag: "z", ultimosQuatro: "0000", atualizadoPor: "rls" });
    const conexaoDa = (empresa: string, segredoAtualizadoEm: Date) => ({ companyId: empresa, segredoAtualizadoEm });
    try {
      // "financeiro" é Gerente do Financeiro: grava o par da empresa e a conta antiga, não outras chaves técnicas.
      await contexto("financeiro", (tx) => tx.segredoDoSistema.create({ data: par("integracao.omie.waze") }));
      await contexto("financeiro", (tx) => tx.segredoDoSistema.create({ data: par("integracao.omie") }));
      await expect(contexto("financeiro", (tx) => tx.segredoDoSistema.create({ data: par("integracao.autentique.waze") }))).rejects.toThrow();
      await expect(contexto("omie-membro", (tx) => tx.segredoDoSistema.create({ data: par("integracao.omie.plugga") }))).rejects.toThrow();
      await expect(contexto("a", (tx) => tx.segredoDoSistema.create({ data: par("integracao.omie.plugga") }))).rejects.toThrow();
      expect(await contexto("omie-membro", (tx) => tx.segredoDoSistema.findUnique({ where: { chave: "integracao.omie.waze" }, select: { chave: true } }))).toBeNull();

      const gravado = await root.segredoDoSistema.findUniqueOrThrow({ where: { chave: "integracao.omie.waze" }, select: { atualizadoEm: true } });
      await contexto("financeiro", (tx) => tx.omieConexao.create({ data: conexaoDa("waze", gravado.atualizadoEm) }));
      await expect(contexto("omie-membro", (tx) => tx.omieConexao.updateMany({ where: { companyId: "waze" }, data: { bloqueio: "sem_cnpj" } }))).resolves.toEqual({ count: 0 });
      await expect(contexto("admin", (tx) => tx.omieConexao.deleteMany({ where: { companyId: "waze" } }))).rejects.toThrow(/permission denied/);

      // Uso: nada sai antes da confirmação, nem de uma versão anterior do par.
      const uso = (nome: string) => contexto(nome, (tx) => tx.$queryRaw<unknown[]>`SELECT * FROM plugga_security.config_omie(${"waze"}::text)`);
      expect(await uso("financeiro")).toHaveLength(0);
      await root.omieConexao.update({ where: { companyId: "waze" }, data: { ultimoTesteEm: new Date(), ultimoTeste: [], confirmadaEm: new Date(), cnpjConfirmado: "99999002000103" } });
      expect(await uso("financeiro")).toHaveLength(1);
      await root.segredoDoSistema.update({ where: { chave: "integracao.omie.waze" }, data: { valorCifrado: "x2" } });
      expect(await uso("financeiro")).toHaveLength(0);

      // O CNPJ de referência é só da plataforma, pela função.
      await expect(contexto("financeiro", (tx) => tx.$executeRaw`SELECT plugga_security.definir_cnpj_da_empresa(${empresaId}, ${"99999003000148"})`)).rejects.toThrow();
      await contexto("admin", (tx) => tx.$executeRaw`SELECT plugga_security.definir_cnpj_da_empresa(${empresaId}, ${"99999003000148"})`);
      expect((await root.company.findUniqueOrThrow({ where: { id: empresaId }, select: { cnpj: true } })).cnpj).toBe("99999003000148");
    } finally {
      await root.omieConexao.deleteMany({ where: { companyId: "waze" } });
      await root.segredoDoSistema.deleteMany({ where: { chave: { in: ["integracao.omie.waze", "integracao.omie", "integracao.autentique.waze", "integracao.omie.plugga"] } } });
      await root.company.update({ where: { id: empresaId }, data: { cnpj: null } });
    }
  });

  it("separa leitura técnica, catálogos ativos e domínios ainda fechados", async () => {
    const evento = await root.eventLog.create({ data: {
      eventName: "commercial.deal.created", entityType: "deal", entityId: randomUUID(), actorType: "system",
      payload: {}, occurredAt: new Date(),
    }, select: { id: true } });
    // A mesma linha existe e é legível pela persona técnica. A negação não
    // depende de varrer eventos de outras execuções no banco compartilhado.
    expect(await contexto("a", (tx) => tx.eventLog.findUnique({ where: { id: evento.id }, select: { id: true } }))).toBeNull();
    expect(await contexto("admin", (tx) => tx.eventLog.findUnique({ where: { id: evento.id }, select: { id: true } }))).toBeNull();
    expect(await contexto("dev", (tx) => tx.eventLog.findUnique({ where: { id: evento.id }, select: { id: true } }))).toEqual(evento);
    expect(await contexto("a", (tx) => tx.company.findMany({ where: { id: empresaId } }))).toHaveLength(1);
    expect(await app().company.count()).toBe(0);
    expect(await contexto("gerente", (tx) => tx.obra.findMany())).toEqual([]);
    expect(await contexto("gerente", (tx) => tx.segredoDoSistema.findMany())).toEqual([]);
    expect(await contexto("admin", (tx) => tx.jobRun.findMany())).toEqual([]);
    await expect(contexto("admin", (tx) => tx.jobRun.create({ data: { jobKey: marca, status: "queued", triggeredBy: marca } }))).rejects.toThrow();
    const criado = await clientes.jobs!.jobRun.create({ data: { jobKey: marca, status: "queued", triggeredBy: marca } });
    try {
      expect(await contexto("dev", (tx) => tx.jobRun.findUnique({ where: { id: criado.id } }))).toMatchObject({ id: criado.id });
      expect(await contexto("admin", (tx) => tx.jobRun.findUnique({ where: { id: criado.id } }))).toBeNull();
    } finally {
      await root.jobRun.delete({ where: { id: criado.id } });
    }
  });

  // Por volume, sem medir tempo: conta quantas vezes a permissão é executada ao ler centenas de linhas. Avaliada por
  // consulta são poucas execuções, qualquer que seja o volume; avaliada por linha, seria pelo menos uma por registro.
  it("a leitura da configuração dos tipos de ordem pergunta o departamento uma vez por consulta", async () => {
    const [politica] = await root.$queryRaw<{ qual: string }[]>`
      SELECT qual FROM pg_policies WHERE schemaname = 'public' AND tablename = 'configuracoes_de_tipo_de_ordem' AND policyname = 'rls_ler'`;
    expect(politica?.qual).toMatch(/^\( SELECT plugga_security\.no_departamento\('engenharia-obras'::text\) AS no_departamento\)$/);
  });

  it("ler centenas de linhas não executa a permissão uma vez por linha", async () => {
    const VOLUME = 200;
    const marcaVolume = `${marca}-volume`;
    const ids = Array.from({ length: VOLUME }, () => randomUUID());
    const negocios = Array.from({ length: VOLUME }, () => randomUUID());
    const dono = pessoas.get("a")!.id;
    clientesExtras.push(...ids);
    try {
      await root.client.createMany({ data: ids.map((id) => ({ id, name: marcaVolume })) });
      await root.clientContact.createMany({ data: ids.map((clientId) => ({ clientId, name: marca })) });
      await root.deal.createMany({ data: negocios.map((id, i) => ({ id, title: marcaVolume, ownerId: dono, createdById: dono, pipelineId, stageId: etapaId, clientId: ids[i]! })) });
      await root.leadProfile.createMany({ data: negocios.map((dealId) => ({ dealId, name: marca, personType: "pj" as const })) });
      await root.leadContact.createMany({ data: negocios.map((dealId) => ({ dealId, name: marca })) });
      const funcoes = ["tem_tela(text[],boolean)", "negocio(uuid)", "cliente(uuid,boolean)", "registro(uuid,text[])"];
      // track_functions só o superusuário liga; vale para esta transação.
      await root.$transaction(async (tx) => {
        await tx.$executeRawUnsafe("SET LOCAL track_functions = 'all'");
        await tx.$executeRawUnsafe(`SET LOCAL ROLE "${logins.app}"`);
        await tx.$executeRaw`SELECT set_config('plugga.session_hash', ${pessoas.get("a")!.hash}, true)`;
        const executadas = async () => (await tx.$queryRaw<{ total: number }[]>`SELECT coalesce(sum(pg_stat_get_xact_function_calls(to_regprocedure('plugga_security.' || f))), 0)::int AS total FROM unnest(${funcoes}::text[]) f`)[0]!.total;
        const antes = await executadas();
        expect(await tx.client.findMany({ where: { id: { in: ids } }, include: { contacts: true } })).toHaveLength(VOLUME);
        expect(await tx.leadProfile.findMany({ where: { dealId: { in: negocios } } })).toHaveLength(VOLUME);
        expect(await tx.leadContact.findMany({ where: { dealId: { in: negocios } } })).toHaveLength(VOLUME);
        const total = (await executadas()) - antes;
        expect(total).toBeGreaterThan(0);
        expect(total).toBeLessThan(20);
      }, { timeout: PRAZO });
    } finally {
      await root.deal.deleteMany({ where: { id: { in: negocios } } });
    }
  });

  // tem_tela numa política (ou numa função, fora de (SELECT …)) é executada uma vez por linha: em `clients`, 2,5 s
  // para contar 1.300 linhas. Envolvida em (SELECT …), é avaliada uma vez por consulta.
  it("nenhuma política lê chamando tem_tela uma vez por linha", async () => {
    const politicas = await root.$queryRaw<{ politica: string; usando: string }[]>`
      SELECT tablename || '.' || policyname AS politica, qual AS usando
        FROM pg_policies WHERE schemaname = 'public' AND qual LIKE '%tem_tela(%' ORDER BY 1`;
    expect(politicas.length).toBeGreaterThan(0);
    expect(politicas.filter((p) => chamadasSoltas(p.usando) > 0).map((p) => p.politica),
      "Envolva a chamada: (SELECT plugga_security.tem_tela(ARRAY[...]))").toEqual([]);
  });

  it("função nova ou alterada com tem_tela fora de (SELECT …) precisa de revisão", async () => {
    const funcoes = await root.$queryRaw<{ nome: string; corpo: string }[]>`
      SELECT p.proname AS nome, p.prosrc AS corpo FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
       WHERE n.nspname IN ('public', 'plugga_security') AND p.prosrc LIKE '%tem_tela%' ORDER BY 1`;
    const soltas = Object.fromEntries(funcoes.map((f) => [f.nome, chamadasSoltas(f.corpo)] as const).filter(([, n]) => n > 0));
    expect(soltas, "Em OR com coluna, na lista do SELECT ou em CASE por linha, use (SELECT plugga_security.tem_tela(...)); "
      + "se a chamada é avaliada uma vez só, registre-a em CHAMADAS_REVISADAS").toEqual(CHAMADAS_REVISADAS);
  });
});

/**
 * Chamadas fora de (SELECT …) que foram revisadas: num WHERE com AND e argumentos constantes o PostgreSQL avalia uma
 * vez (One-Time Filter); nas demais a função devolve uma linha só, ou é um IF de gatilho. As funções que recebem a
 * linha (cliente, registro, cliente_para_contrato…) custam por linha em quem as chama: isso não se resolve aqui dentro.
 */
const CHAMADAS_REVISADAS: Record<string, number> = {
  chave_fatura: 1,
  chave_natural_para_engenharia: 2,
  cliente: 1,
  cliente_ativo_para_financeiro: 1,
  cliente_para_contrato: 2,
  clientes_dos_contratos: 1,
  clientes_para_compras: 1,
  clientes_para_financeiro: 1,
  clientes_para_notas: 1,
  clientes_para_protocolos: 1,
  concluir_visita_solar: 1,
  contas_da_compra_sem_projeto: 1,
  converter_lead_snapshot: 5,
  entidade_do_agente: 5,
  leads_das_ordens: 1,
  modo_integracao: 1,
  nomes_das_obras: 2,
  obra_coerente: 1,
  omie_pausar_por_desconexao: 1,
  omie_retomar_empresa: 1,
  oportunidade_para_contrato: 1,
  pedidos_para_entrada_do_item: 1,
  pessoas_dos_protocolos: 1,
  registro: 1,
  responsaveis_de_obra: 1,
  tecnicos_para_visita_crm: 1,
  ucs_para_financeiro: 1,
  ucs_para_protocolos: 1,
  validar_escrita_crm: 3,
  vinculos_do_item_de_estoque: 1,
  vinculos_negocio: 1,
};

/** Quantas chamadas de tem_tela estão fora de um subselect sem FROM, ignorando comentários e literais. */
function chamadasSoltas(sql: string): number {
  const texto = sql.replace(/--.*$/gm, "").replace(/'(?:[^']|'')*'/g, "''");
  const chamada = /(?:plugga_security\.)?tem_tela\s*\(/y;
  const pilha: boolean[] = [];
  let soltas = 0;
  for (let i = 0; i < texto.length; i++) {
    if (texto[i] === "(") {
      let nivel = 0, fim = i;
      for (; fim < texto.length; fim++) {
        if (texto[fim] === "(") nivel++;
        else if (texto[fim] === ")" && --nivel === 0) break;
      }
      const grupo = texto.slice(i, fim);
      pilha.push(/^\(\s*SELECT\b/i.test(grupo) && !/\bFROM\b/i.test(grupo));
    } else if (texto[i] === ")") pilha.pop();
    else {
      chamada.lastIndex = i;
      if (chamada.test(texto) && !/[\w.]/.test(texto[i - 1] ?? " ") && !pilha.some(Boolean)) soltas++;
    }
  }
  return soltas;
}
