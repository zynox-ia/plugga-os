import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { createRequire } from "node:module";

import type { Acesso } from "@plugga/shared";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { AuditAppender } from "../src/audit/audit-appender.js";
import { PrismaAuthRepository } from "../src/auth/prisma-auth.repository.js";
import { EstadoInvalido } from "../src/common/errors/dominio.js";
import { PrismaService } from "../src/prisma/prisma.service.js";

/**
 * "Última pessoa administradora" sob concorrência (FR-029), contra o Postgres
 * de verdade. Exige banco no ar:
 *
 *     RUN_ATOMICIDADE_INTEGRATION_TESTS=true pnpm --filter @plugga/api test
 *
 * A regra conta TODOS os admins ativos da plataforma, e o banco compartilhado
 * já tem os admins do seed: com eles ali, "exatamente dois" nunca se
 * reproduziria. Por isso o teste cria um banco PRÓPRIO e descartável no mesmo
 * servidor (migrations aplicadas nele, só os papéis necessários inseridos) e o
 * remove no fim. O banco compartilhado e os admins do seed não são tocados.
 */
const HABILITADO = process.env.RUN_ATOMICIDADE_INTEGRATION_TESTS === "true";

const PRAZO_MS = 120_000;
const RODADAS = 8;

const SEM_ADMIN: Acesso = { plataforma: null, departamentos: [{ departamento: "crm", nivel: "membro" }] };
const COM_ADMIN: Acesso = { plataforma: "admin", departamentos: [] };

describe.skipIf(!HABILITADO)("último administrador sob concorrência", () => {
  const urlBase = process.env.DATABASE_URL ?? "";
  const nomeDoBanco = `ultimo_admin_${randomUUID().replaceAll("-", "").slice(0, 12)}`;
  const urlDoBanco = urlBase.replace(/\/[^/?]+(\?|$)/, `/${nomeDoBanco}$1`);

  const manutencao = new PrismaService({ datasourceUrl: urlBase });
  let prisma: PrismaService;
  let repositorio: PrismaAuthRepository;
  let ator: string;
  let a: string;
  let b: string;

  beforeAll(async () => {
    await manutencao.$connect();
    await manutencao.$executeRawUnsafe(`CREATE DATABASE "${nomeDoBanco}"`);
    execFileSync(process.execPath, [createRequire(import.meta.url).resolve("prisma/build/index.js"), "migrate", "deploy"], {
      env: { ...process.env, DATABASE_URL: urlDoBanco },
      stdio: "pipe",
    });
    prisma = new PrismaService({ datasourceUrl: urlDoBanco });
    await prisma.$connect();
    repositorio = new PrismaAuthRepository(prisma, new AuditAppender());
    await prisma.role.createMany({
      data: [
        { key: "admin", name: "Administrador" },
        { key: "desenvolvedor", name: "Desenvolvedor" },
      ],
      skipDuplicates: true,
    });
    const criar = async (nome: string) =>
      (await prisma.user.create({ data: { email: `${nome}@teste.local`, name: nome, status: "active" } })).id;
    ator = await criar("ator");
    a = await criar("a");
    b = await criar("b");
  }, PRAZO_MS);

  afterAll(async () => {
    await prisma?.$disconnect();
    await manutencao.$executeRawUnsafe(`DROP DATABASE IF EXISTS "${nomeDoBanco}" WITH (FORCE)`);
    await manutencao.$disconnect();
  }, PRAZO_MS);

  /** Estado de partida de cada rodada: A e B admins ativos, e mais ninguém. */
  async function prepararDoisAdmins(): Promise<void> {
    await prisma.userPlatformRole.deleteMany({});
    await prisma.userDepartamento.deleteMany({});
    await prisma.user.updateMany({ data: { status: "active" } });
    const admin = await prisma.role.findUniqueOrThrow({ where: { key: "admin" } });
    await prisma.userPlatformRole.createMany({
      data: [
        { userId: a, roleId: admin.id },
        { userId: b, roleId: admin.id },
      ],
    });
  }

  async function adminsAtivos(): Promise<number> {
    return prisma.userPlatformRole.count({
      where: { role: { key: "admin" }, user: { status: "active" } },
    });
  }

  function umaPassaEUmaFalha(resultados: PromiseSettledResult<unknown>[]): void {
    const falhas = resultados.filter((r): r is PromiseRejectedResult => r.status === "rejected");
    expect(resultados.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect(falhas).toHaveLength(1);
    expect(falhas[0]?.reason).toBeInstanceOf(EstadoInvalido);
  }

  it(
    "dois rebaixamentos simultâneos dos dois únicos admins deixam um",
    async () => {
      for (let i = 0; i < RODADAS; i += 1) {
        await prepararDoisAdmins();
        const resultados = await Promise.allSettled([
          repositorio.replaceAcesso(a, SEM_ADMIN, ator),
          repositorio.replaceAcesso(b, SEM_ADMIN, ator),
        ]);
        umaPassaEUmaFalha(resultados);
        expect(await adminsAtivos()).toBe(1);
      }
    },
    PRAZO_MS,
  );

  it(
    "duas desativações simultâneas dos dois únicos admins deixam um",
    async () => {
      for (let i = 0; i < RODADAS; i += 1) {
        await prepararDoisAdmins();
        const resultados = await Promise.allSettled([
          repositorio.deactivateUser(a, ator),
          repositorio.deactivateUser(b, ator),
        ]);
        umaPassaEUmaFalha(resultados);
        expect(await adminsAtivos()).toBe(1);
      }
    },
    PRAZO_MS,
  );

  it(
    "rebaixar um e desativar o outro ao mesmo tempo deixa um",
    async () => {
      for (let i = 0; i < RODADAS; i += 1) {
        await prepararDoisAdmins();
        const resultados = await Promise.allSettled([
          repositorio.replaceAcesso(a, SEM_ADMIN, ator),
          repositorio.deactivateUser(b, ator),
        ]);
        umaPassaEUmaFalha(resultados);
        expect(await adminsAtivos()).toBe(1);
      }
    },
    PRAZO_MS,
  );

  it(
    "o evento sai com a escrita, e a recusa não grava nada",
    async () => {
      await prepararDoisAdmins();
      const nomes = ["auth.access.changed", "auth.user.deactivated"];
      const antes = await prisma.eventLog.count({ where: { eventName: { in: nomes } } });
      const ultimo = await prisma.eventLog.findFirst({
        where: { eventName: { in: nomes } },
        orderBy: { occurredAt: "desc" },
      });

      await repositorio.replaceAcesso(a, SEM_ADMIN, ator);
      await expect(repositorio.deactivateUser(b, ator)).rejects.toBeInstanceOf(EstadoInvalido);
      await expect(repositorio.replaceAcesso(b, SEM_ADMIN, ator)).rejects.toBeInstanceOf(EstadoInvalido);

      const eventos = await prisma.eventLog.findMany({ where: { eventName: { in: nomes } } });
      expect(eventos).toHaveLength(antes + 1);
      expect(eventos.filter((e) => e.id !== ultimo?.id && e.occurredAt >= (ultimo?.occurredAt ?? new Date(0)) && e.entityId === a && e.eventName === "auth.access.changed")).toHaveLength(1);
      expect((await prisma.user.findUniqueOrThrow({ where: { id: b } })).status).toBe("active");

      // Promover continua livre, e com dois admins o rebaixamento volta a ser possível.
      await expect(repositorio.replaceAcesso(a, COM_ADMIN, ator)).resolves.not.toBeNull();
      await expect(repositorio.deactivateUser(b, ator)).resolves.not.toBeNull();
    },
    PRAZO_MS,
  );

  it("inativar, reativar e cancelar convite, com o que a Equipe mostra de cada pessoa", async () => {
    await prepararDoisAdmins();
    const criar = async (status: string) => (await prisma.user.create({ data: { email: `${randomUUID()}@teste.local`, name: "Pessoa", status } })).id;
    const pessoa = await criar("active");
    await prisma.userCredential.create({ data: { userId: pessoa, passwordHash: "x" } });
    await repositorio.replaceAcesso(pessoa, { plataforma: null, departamentos: [{ departamento: "crm", nivel: "leitura", telas: ["crm.contratos"], permissoes: { "crm.contratos": ["criar"] } }] }, ator);

    // O último acesso acompanha a sessão e continua depois que ela acaba.
    const agora = new Date("2026-12-21T12:00:00Z");
    await repositorio.createSession({ userId: pessoa, tokenHash: randomUUID(), expiresAt: agora, absoluteExpiresAt: agora, userAgent: "navegador" });
    const inativa = await repositorio.deactivateUser(pessoa, ator);
    expect(inativa).toMatchObject({ status: "disabled", navegador: "navegador", inativo: { por: "ator" }, duasEtapas: false });
    expect(inativa?.ultimoAcessoEm).toBeInstanceOf(Date);
    expect(await prisma.session.count({ where: { userId: pessoa } })).toBe(0);

    const volta = await repositorio.reactivateUser(pessoa, ator);
    expect(volta).toMatchObject({ status: "active", inativo: null, acesso: { departamentos: [{ nivel: "leitura", permissoes: { "crm.contratos": ["criar"] } }] } });
    expect(await repositorio.reactivateUser(pessoa, ator)).toBeNull();

    // Quem nunca definiu senha volta como convite, e o convite só se cancela enquanto pendente.
    const convidada = await criar("disabled");
    expect((await repositorio.reactivateUser(convidada, ator))?.status).toBe("invited");
    expect(await repositorio.cancelInvite(pessoa, ator)).toBeNull();
    expect((await repositorio.cancelInvite(convidada, ator))?.status).toBe("removed");
  });
});
