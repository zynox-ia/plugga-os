import { randomBytes, randomUUID } from "node:crypto";
import type { Prisma } from "@prisma/client";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  cancelActivityRequestSchema, completeActivityRequestSchema, createActivitiesBatchRequestSchema, createActivityRequestSchema, listActivitiesQuerySchema, listStalledDealsQuerySchema,
  type Activity, type ActivityTarget,
} from "@plugga/shared";
import { PrismaAtividadesRepository } from "../src/atividades/prisma-atividades.repository";
import { AcessoNegado, EstadoInvalido, NaoEncontrado, RequisicaoInvalida } from "../src/common/errors/dominio";
import type { AuthPrincipal } from "../src/core/auth/auth.types";
import { contextoBanco } from "../src/prisma/contexto-banco";
import { PrismaService } from "../src/prisma/prisma.service";
import { assertSafeTestDatabaseUrl } from "./safe-test-environment";

class RuntimePrisma extends PrismaService {
  failHistory = false;
  override comContexto<T>(fn: (tx: Prisma.TransactionClient) => Promise<T>): Promise<T> {
    return super.comContexto(async (tx) => {
      await tx.$executeRawUnsafe("SET LOCAL ROLE plugga_runtime");
      if (!this.failHistory) return fn(tx);
      // Falha após escritas reais: comprova rollback, sem alterar o schema de teste.
      return fn(new Proxy(tx, { get(target, key) {
        if (key !== "activityChange") return Reflect.get(target, key);
        return new Proxy(target.activityChange, { get(delegate, property) {
          if (property === "create") return () => { throw new Error("falha sintética de histórico"); };
          return Reflect.get(delegate, property);
        } });
      } }));
    });
  }
}

describe.skipIf(process.env.RUN_ACTIVITIES_INTEGRATION_TESTS !== "true")("atividades: PostgreSQL runtime, CAS e atomicidade", { timeout: 30_000 }, () => {
  const db = new PrismaService();
  const runtime = new RuntimePrisma();
  const repo = new PrismaAtividadesRepository(runtime);
  const prefix = `activities-${randomUUID().slice(0, 8)}`;
  const users: { principal: AuthPrincipal; sessionHash: string }[] = [];
  let member: AuthPrincipal; let manager: AuthPrincipal; let outsider: AuthPrincipal; let clientOnly: AuthPrincipal;
  let dealId: string; let otherDealId: string; let clientId: string; let pipelineId: string;
  const as = <T>(actor: AuthPrincipal, fn: () => Promise<T>) => contextoBanco.run({ sessionHash: users.find((u) => u.principal.id === actor.id)!.sessionHash }, fn);
  async function person(level: "membro" | "gerente", screens: string[], permissoes?: Record<string, string[]>) {
    const user = await db.user.create({ data: { name: `${prefix} pessoa`, email: `${prefix}-${users.length}@teste.local`,
      departamentos: { create: { departamento: "crm", nivel: level, telas: screens, ...(permissoes ? { permissoes } : {}) } } } });
    const principal: AuthPrincipal = { id: user.id, kind: "user", acesso: { plataforma: null, departamentos: [] } };
    const sessionHash = randomBytes(32).toString("hex");
    await db.session.create({ data: { userId: user.id, tokenHash: sessionHash, expiresAt: new Date(Date.now() + 3_600_000), absoluteExpiresAt: new Date(Date.now() + 7_200_000) } });
    users.push({ principal, sessionHash }); return principal;
  }
  const schedule = () => ({ ownerId: member.id, startsAt: "2026-11-09T13:00:00Z", dueAt: "2026-11-09T13:00:00Z" });
  const input = (target: ActivityTarget = { kind: "deal", dealId: dealId }) => createActivityRequestSchema.parse({
    requestId: randomUUID(), target, type: "call", title: `${prefix} Contato`, ...schedule(),
  });
  const create = () => as(member, () => repo.create(input(), member));
  const done = (activity: Activity, next = false, documentIds: string[] = []) => completeActivityRequestSchema.parse({
    version: activity.version, roundId: activity.currentRound.id, outcome: { summary: "Contato confirmou a próxima conversa", documentIds },
    ...(next ? { nextAction: { type: "task", title: `${prefix} Próxima`, ...schedule() } } : {}),
  });
  async function document(id: string) {
    return db.leadDocument.create({ data: { dealId: id, category: "outros", originalName: "sintetico.pdf", safeName: "sintetico.pdf", detectedMime: "application/pdf", sizeBytes: 10,
      storageBucket: "activities-test", storageKey: randomUUID(), sha256: randomBytes(32).toString("hex"), uploadState: "ready" } });
  }
  beforeAll(async () => {
    assertSafeTestDatabaseUrl(process.env.DATABASE_URL!, process.env.CI === "true", process.env.PLUGGA_TEST_DB_PORT);
    await db.$connect(); await runtime.$connect();
    await db.company.upsert({ where: { id: "plugga" }, create: { id: "plugga", name: "Plugga" }, update: {} });
    member = await person("membro", ["crm.pipelines"]); manager = await person("gerente", ["crm.pipelines", "crm.clientes"]);
    outsider = await person("membro", []); clientOnly = await person("membro", ["crm.clientes"]);
    const pipeline = await db.pipeline.create({ data: { name: prefix, companyId: "plugga", valueLabel: "Valor", color: "#0077FF", wonLabel: "Ganho", lostLabel: "Perdido",
      stages: { create: [{ name: "Contato", color: "#0077FF", position: 0 }] } }, include: { stages: true } });
    pipelineId = pipeline.id;
    const createDeal = () => db.deal.create({ data: { title: prefix, pipelineId, stageId: pipeline.stages[0]!.id, ownerId: member.id } });
    dealId = (await createDeal()).id; otherDealId = (await createDeal()).id;
    clientId = (await db.client.create({ data: { name: prefix } })).id;
  });
  afterAll(async () => {
    runtime.failHistory = false;
    const ids = (await db.activity.findMany({ where: { title: { startsWith: prefix } }, select: { id: true } })).map((a) => a.id);
    const rounds = (await db.activityRound.findMany({ where: { activityId: { in: ids } }, select: { id: true } })).map((r) => r.id);
    await db.activityRoundEvidence.deleteMany({ where: { roundId: { in: rounds } } });
    await db.activityChange.deleteMany({ where: { activityId: { in: ids } } });
    await db.activityRound.deleteMany({ where: { activityId: { in: ids } } });
    await db.activity.deleteMany({ where: { id: { in: ids } } });
    await db.leadDocument.deleteMany({ where: { dealId: { in: [dealId, otherDealId].filter(Boolean) } } });
    await db.deal.deleteMany({ where: { title: { startsWith: prefix } } });
    if (pipelineId) await db.pipeline.delete({ where: { id: pipelineId } });
    if (clientId) await db.client.delete({ where: { id: clientId } });
    await db.user.deleteMany({ where: { email: { startsWith: prefix } } });
    await runtime.$disconnect(); await db.$disconnect();
  });

  it("criação concorrente é idempotente, persiste sem Client e histórico não vaza para eventos", async () => {
    const draft = input();
    const [a, b] = await Promise.all([as(member, () => repo.create(draft, member)), as(member, () => repo.create(draft, member))]);
    expect(a.id).toBe(b.id); expect(a.currentRound.status).toBe("todo");
    expect(a.currentRound.startsAt).toBe(a.currentRound.dueAt);
    expect(await as(member, () => new PrismaAtividadesRepository(runtime).get(a.id, member))).toEqual(a);
    expect((await db.deal.findUniqueOrThrow({ where: { id: dealId } })).clientId).toBeNull();
    expect(await db.activityRound.count({ where: { activityId: a.id } })).toBe(1);
    expect(await db.activityChange.count({ where: { activityId: a.id } })).toBe(1);
    await expect(as(member, () => repo.create({ ...draft, title: "Outra intenção" }, member))).rejects.toBeInstanceOf(EstadoInvalido);
    expect(await db.eventLog.count({ where: { entityId: a.id } })).toBe(0);
  });

  it("atividade de lead arquivado sai das pendentes sem ser apagada e volta ao restaurar", async () => {
    const a = await create();
    const listar = async (filtro: Record<string, string>) => (await as(member, () => repo.list(listActivitiesQuerySchema.parse({ limit: "100", ...filtro }), member))).activities.map((x) => x.id);
    const gerais = [{ scope: "mine", bucket: "overdue" }, { scope: "mine", bucket: "all" }];
    await db.deal.update({ where: { id: dealId }, data: { archivedAt: new Date() } });
    try {
      for (const filtro of gerais) expect(await listar(filtro), filtro.bucket).not.toContain(a.id);
      // A ficha do próprio lead continua mostrando o que ele tem; nada foi cancelado.
      expect(await listar({ scope: "target", dealId, bucket: "all" })).toContain(a.id);
      expect((await db.activityRound.findFirstOrThrow({ where: { activityId: a.id } })).status).toBe("todo");
    } finally {
      await db.deal.update({ where: { id: dealId }, data: { archivedAt: null } });
    }
    for (const filtro of gerais) expect(await listar(filtro), filtro.bucket).toContain(a.id);
    // A concluída segue a mesma regra: nas listas gerais ela ficaria sem o nome do lead.
    const concluida = await create();
    await as(member, () => repo.complete(concluida.id, done(concluida), member));
    await db.deal.update({ where: { id: dealId }, data: { archivedAt: new Date() } });
    try {
      for (const bucket of ["all", "completed"]) expect(await listar({ scope: "mine", bucket }), bucket).not.toContain(concluida.id);
      expect(await listar({ scope: "target", dealId, bucket: "all" })).toContain(concluida.id);
    } finally {
      await db.deal.update({ where: { id: dealId }, data: { archivedAt: null } });
    }
  });

  it("CAS concorrente admite uma atualização, e target mostra responsáveis diferentes", async () => {
    const a = await create();
    const results = await Promise.allSettled([
      as(member, () => repo.update(a.id, { version: a.version, status: "doing" }, member)),
      as(member, () => repo.update(a.id, { version: a.version, notes: "Outro comando" }, member)),
    ]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect(results.filter((r) => r.status === "rejected")).toHaveLength(1);
    const current = await as(member, () => repo.get(a.id, member)); expect(current.version).toBe(a.version + 1);
    await as(manager, () => repo.create({ ...input(), ownerId: manager.id }, manager));
    const list = await as(member, () => repo.list(listActivitiesQuerySchema.parse({ scope: "target", dealId }), member));
    expect(list.activities.some((x) => x.currentRound.ownerId === manager.id)).toBe(true);
    await expect(as(member, () => repo.list(listActivitiesQuerySchema.parse({ scope: "team" }), member))).rejects.toBeInstanceOf(AcessoNegado);
  });

  it("conclusões concorrentes geram uma próxima ação e encerramento preserva histórico", async () => {
    const a = await create();
    const results = await Promise.allSettled([as(member, () => repo.complete(a.id, done(a, true), member)), as(member, () => repo.complete(a.id, done(a, true), member))]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    const current = await as(member, () => repo.get(a.id, member));
    expect(current.currentRound).toMatchObject({ status: "done", endReason: "completed", completedBy: { id: member.id, type: "user" } });
    expect(current.currentRound.nextActivityId).toBeTruthy();
    const history = await as(member, () => repo.history(a.id, { limit: 30 }, member));
    expect(history.entries.map((e) => e.kind)).toEqual(["created", "completed"]);
    expect(history.entries[0]!.snapshot.currentRound.status).toBe("todo");
    await expect(as(member, () => repo.update(a.id, { version: current.version, notes: "Apagar passado" }, member))).rejects.toBeInstanceOf(EstadoInvalido);
    await expect(as(member, () => runtime.comContexto((tx) => tx.activityRound.update({ where: { id: current.currentRound.id }, data: { dueAt: new Date() } })))).rejects.toThrow();
    await expect(as(member, () => runtime.comContexto((tx) => tx.activityChange.updateMany({ where: { activityId: a.id }, data: { kind: "updated" } })))).rejects.toThrow();
  });

  it("cancelar exige motivo, encerra a rodada sem resultado, vai ao histórico e não admite nova ação", async () => {
    const a = await as(member, () => repo.create({ ...input(), location: "  Sala de reunião  " }, member));
    expect(a.location).toBe("Sala de reunião");
    expect(() => cancelActivityRequestSchema.parse({ version: a.version, roundId: a.currentRound.id, reason: "ok" })).toThrow();
    const cancel = cancelActivityRequestSchema.parse({ version: a.version, roundId: a.currentRound.id, reason: "Cliente desmarcou" });
    const cancelled = await as(member, () => repo.cancel(a.id, cancel, member));
    expect(cancelled.currentRound).toMatchObject({ status: "cancelled", endReason: "cancelled", cancelReason: "Cliente desmarcou", completedAt: null, outcome: null });
    const history = await as(member, () => repo.history(a.id, { limit: 30 }, member));
    expect(history.entries.map((e) => e.kind)).toEqual(["created", "cancelled"]);
    await expect(as(member, () => repo.cancel(a.id, cancel, member))).rejects.toBeInstanceOf(EstadoInvalido);
    await expect(as(member, () => repo.complete(a.id, done(cancelled), member))).rejects.toBeInstanceOf(EstadoInvalido);
    const listed = await as(member, () => repo.list(listActivitiesQuerySchema.parse({ scope: "target", dealId, bucket: "cancelled", limit: 100 }), member));
    expect(listed.activities.map((i) => i.id)).toContain(a.id);
    const open = await as(member, () => repo.list(listActivitiesQuerySchema.parse({ scope: "target", dealId, bucket: "overdue", limit: 100 }), member));
    expect(open.activities.map((i) => i.id)).not.toContain(a.id);
  });

  it("negócios parados: só abertos, sem atividade por vir e com último movimento há mais de 7 dias", async () => {
    const stage = (await db.pipelineStage.findFirstOrThrow({ where: { pipelineId } })).id;
    const old = new Date(Date.now() - 20 * 86_400_000);
    const deal = (title: string, createdAt: Date, status: "open" | "lost" = "open") => db.deal.create({ data: { title: `${prefix} ${title}`, pipelineId, stageId: stage, ownerId: member.id, createdAt, status } });
    const parado = await deal("parado", old); const recente = await deal("recente", new Date()); const perdido = await deal("perdido", old, "lost");
    const arquivado = await deal("arquivado", old);
    await db.deal.update({ where: { id: arquivado.id }, data: { archivedAt: new Date() } });
    const agendado = await deal("agendado", old);
    await as(member, () => repo.create({ ...input({ kind: "deal", dealId: agendado.id }), startsAt: new Date(Date.now() + 86_400_000).toISOString(), dueAt: new Date(Date.now() + 2 * 86_400_000).toISOString() }, member));
    const feito = await deal("feito-recente", old);
    const a = await as(member, () => repo.create({ ...input({ kind: "deal", dealId: feito.id }), startsAt: new Date(Date.now() - 3 * 86_400_000).toISOString(), dueAt: new Date(Date.now() - 3 * 86_400_000).toISOString() }, member));
    await as(member, () => repo.complete(a.id, done(a), member));
    const lista = await as(member, () => repo.stalledDeals(listStalledDealsQuerySchema.parse({ limit: 200 }), member));
    const ids = lista.deals.map((d) => d.dealId);
    expect(ids).toContain(parado.id); expect(ids).not.toContain(arquivado.id);
    expect(ids).not.toEqual(expect.arrayContaining([recente.id])); expect(ids).not.toContain(perdido.id);
    expect(ids).not.toContain(agendado.id); expect(ids).not.toContain(feito.id);
    expect(lista.deals.find((d) => d.dealId === parado.id)).toMatchObject({ daysIdle: 20, ownerId: member.id, pipelineId });
    await expect(as(member, () => repo.stalledDeals(listStalledDealsQuerySchema.parse({ scope: "team" }), member))).rejects.toBeInstanceOf(AcessoNegado);
    await expect(as(outsider, () => repo.stalledDeals(listStalledDealsQuerySchema.parse({}), outsider))).rejects.toBeInstanceOf(NaoEncontrado);
  });

  it("conclui sem resultado e cancela sem motivo, guardando NULL", async () => {
    const paraConcluir = await create();
    const concluida = await as(member, () => repo.complete(paraConcluir.id, completeActivityRequestSchema.parse({ version: paraConcluir.version, roundId: paraConcluir.currentRound.id, outcome: {} }), member));
    expect(concluida.activity.currentRound).toMatchObject({ status: "done", outcome: { summary: "", documentIds: [] } });
    const paraCancelar = await create();
    const cancelada = await as(member, () => repo.cancel(paraCancelar.id, cancelActivityRequestSchema.parse({ version: paraCancelar.version, roundId: paraCancelar.currentRound.id, reason: " " }), member));
    expect(cancelada.currentRound).toMatchObject({ status: "cancelled", cancelReason: null, outcome: null });
    const rodadas = await db.activityRound.findMany({ where: { activityId: { in: [paraConcluir.id, paraCancelar.id] } } });
    expect(rodadas.every((r) => r.outcomeSummary === null && r.cancelReason === null)).toBe(true);
  });

  it("cria em lote uma atividade por negócio, para o dono, sem duplicar na repetição e tudo ou nada", async () => {
    const pedido = createActivitiesBatchRequestSchema.parse({ requestId: randomUUID(), dealIds: [dealId, otherDealId], title: `${prefix} lote`, startsAt: "2026-12-21T13:00:00Z" });
    const primeira = await as(member, () => repo.createBatch(pedido, member));
    expect(primeira.activities.map((a) => a.target)).toEqual(expect.arrayContaining([{ kind: "deal", dealId }, { kind: "deal", dealId: otherDealId }]));
    expect(primeira.activities.every((a) => a.type === "task" && a.currentRound.ownerId === member.id && a.currentRound.dueAt === null)).toBe(true);
    const repetida = await as(member, () => repo.createBatch(pedido, member));
    expect(repetida.activities.map((a) => a.id)).toEqual(primeira.activities.map((a) => a.id));
    const antes = await db.activity.count({ where: { title: `${prefix} lote` } });
    await expect(as(member, () => repo.createBatch({ ...pedido, requestId: randomUUID(), dealIds: [dealId, randomUUID()] }, member))).rejects.toBeInstanceOf(NaoEncontrado);
    expect(await db.activity.count({ where: { title: `${prefix} lote` } })).toBe(antes);
    await expect(as(outsider, () => repo.createBatch({ ...pedido, requestId: randomUUID() }, outsider))).rejects.toBeInstanceOf(NaoEncontrado);
  });

  it("tipos novos e atividade sem prazo: nunca atrasada, aceita prazo depois e não esconde negócio parado", async () => {
    for (const type of ["email", "whatsapp", "internal_task"] as const) {
      const criada = await as(member, () => repo.create({ ...input(), type, title: `${prefix} ${type}` }, member));
      expect(criada.type).toBe(type);
    }
    const semPrazo = await as(member, () => repo.create(createActivityRequestSchema.parse({
      requestId: randomUUID(), target: { kind: "deal", dealId }, type: "internal_task", title: `${prefix} sem prazo`, ownerId: member.id, startsAt: "2020-01-01T13:00:00Z",
    }), member));
    expect(semPrazo.currentRound.dueAt).toBeNull();
    const atrasadas = await as(member, () => repo.list(listActivitiesQuerySchema.parse({ scope: "target", dealId, bucket: "overdue", limit: 100 }), member));
    expect(atrasadas.activities.map((x) => x.id)).not.toContain(semPrazo.id);
    const todas = await as(member, () => repo.list(listActivitiesQuerySchema.parse({ scope: "target", dealId, bucket: "all", limit: 100 }), member));
    expect(todas.activities.map((x) => x.id)).toContain(semPrazo.id);
    const comPrazo = await as(member, () => repo.update(semPrazo.id, { version: semPrazo.version, dueAt: "2020-01-02T13:00:00.000Z" }, member));
    expect(comPrazo.currentRound.dueAt).toBe("2020-01-02T13:00:00.000Z");
    await expect(as(member, () => repo.update(semPrazo.id, { version: comPrazo.version, dueAt: "2019-01-01T00:00:00.000Z" }, member))).rejects.toBeInstanceOf(RequisicaoInvalida);
    const semDeNovo = await as(member, () => repo.update(semPrazo.id, { version: comPrazo.version, dueAt: null }, member));
    expect(semDeNovo.currentRound.dueAt).toBeNull();
    const concluida = await as(member, () => repo.complete(semPrazo.id, done(semDeNovo, true), member));
    expect(concluida.activity.currentRound.status).toBe("done");
    // O próximo passo aqui tem prazo; uma tarefa sem prazo ainda aberta conta como atividade por vir.
    const parado = await db.deal.create({ data: { title: `${prefix} parado-sem-prazo`, pipelineId, stageId: (await db.pipelineStage.findFirstOrThrow({ where: { pipelineId } })).id, ownerId: member.id, createdAt: new Date(Date.now() - 30 * 86_400_000) } });
    await as(member, () => repo.create(createActivityRequestSchema.parse({
      requestId: randomUUID(), target: { kind: "deal", dealId: parado.id }, type: "task", title: `${prefix} aberta sem prazo`, ownerId: member.id, startsAt: "2020-01-01T13:00:00Z",
    }), member));
    const lista = await as(member, () => repo.stalledDeals(listStalledDealsQuerySchema.parse({ limit: 200 }), member));
    expect(lista.deals.map((d) => d.dealId)).not.toContain(parado.id);
  });

  it("falha depois da escrita da próxima atividade reverte toda a conclusão", async () => {
    const a = await create(); const beforeCount = await db.activity.count({ where: { dealId } });
    runtime.failHistory = true;
    try { await expect(as(member, () => repo.complete(a.id, done(a, true), member))).rejects.toThrow("falha sintética"); }
    finally { runtime.failHistory = false; }
    expect(await as(member, () => repo.get(a.id, member))).toEqual(a);
    expect(await db.activity.count({ where: { dealId } })).toBe(beforeCount);
  });

  it("evidência exige documento utilizável do mesmo Deal e RLS é real nos filhos", async () => {
    const a = await create(); const own = await document(dealId); const foreign = await document(otherDealId);
    await expect(as(member, () => repo.complete(a.id, done(a, false, [foreign.id]), member))).rejects.toBeInstanceOf(RequisicaoInvalida);
    await expect(as(member, () => runtime.comContexto((tx) => tx.activityRoundEvidence.create({ data: { roundId: a.currentRound.id, leadDocumentId: foreign.id } })))).rejects.toThrow();
    await db.leadDocument.update({ where: { id: own.id }, data: { archivedAt: new Date() } });
    await expect(as(member, () => repo.complete(a.id, done(a, false, [own.id]), member))).rejects.toBeInstanceOf(RequisicaoInvalida);
    await db.leadDocument.update({ where: { id: own.id }, data: { archivedAt: null } });
    const completed = await as(member, () => repo.complete(a.id, done(a, false, [own.id]), member));
    expect(completed.activity.currentRound.outcome?.documentIds).toEqual([own.id]);
    const lateOwnDocument = await document(dealId);
    await expect(as(member, () => runtime.comContexto((tx) => tx.activityRoundEvidence.create({ data: { roundId: a.currentRound.id, leadDocumentId: lateOwnDocument.id } })))).rejects.toThrow();
    await expect(as(member, () => runtime.comContexto((tx) => tx.activityRoundEvidence.deleteMany({ where: { roundId: a.currentRound.id } })))).rejects.toThrow();
    await expect(as(outsider, () => repo.get(a.id, outsider))).rejects.toBeInstanceOf(NaoEncontrado);
    const invisible = await as(outsider, () => runtime.comContexto(async (tx) => ({
      roots: await tx.activity.findMany({ where: { id: a.id } }), rounds: await tx.activityRound.findMany({ where: { activityId: a.id } }),
      history: await tx.activityChange.findMany({ where: { activityId: a.id } }), evidence: await tx.activityRoundEvidence.findMany({ where: { roundId: a.currentRound.id } }),
    })));
    expect(Object.values(invisible).every((rows) => rows.length === 0)).toBe(true);
  });

  it("cada escrita pede a ação na tela do alvo, não em qualquer uma das duas", async () => {
    const duas = ["crm.pipelines", "crm.clientes"];
    const soClientes = await person("membro", duas, { "crm.pipelines": [] });
    const soLeads = await person("membro", duas, { "crm.clientes": [] });
    const editaLeads = await person("membro", duas, { "crm.pipelines": ["editar"] });
    const meu = (quem: AuthPrincipal, target: ActivityTarget) => ({ ...input(target), ownerId: quem.id });
    const lead: ActivityTarget = { kind: "deal", dealId };
    const cliente: ActivityTarget = { kind: "client", clientId };
    for (const [quem, recusado, aceito, dono] of [[soClientes, lead, cliente, member], [soLeads, cliente, lead, clientOnly]] as const) {
      const alheia = await as(dono, () => repo.create(meu(dono, recusado), dono));
      await expect(as(quem, () => repo.create(meu(quem, recusado), quem))).rejects.toBeInstanceOf(AcessoNegado);
      await expect(as(quem, () => repo.update(alheia.id, { version: alheia.version, status: "doing" }, quem))).rejects.toBeInstanceOf(AcessoNegado);
      await expect(as(quem, () => repo.complete(alheia.id, done(alheia), quem))).rejects.toBeInstanceOf(AcessoNegado);
      await expect(as(quem, () => repo.cancel(alheia.id, cancelActivityRequestSchema.parse({ version: alheia.version, roundId: alheia.currentRound.id, reason: "sem permissão" }), quem))).rejects.toBeInstanceOf(AcessoNegado);
      // Ler continua valendo, e nada mudou.
      expect((await as(quem, () => repo.get(alheia.id, quem))).version).toBe(alheia.version);
      expect((await as(quem, () => repo.create(meu(quem, aceito), quem))).target).toEqual(aceito);
    }
    const conteudo = { type: "call" as const, title: `${prefix} Contato`, startsAt: schedule().startsAt, dueAt: schedule().dueAt };
    await expect(as(soClientes, () => repo.createBatch(createActivitiesBatchRequestSchema.parse({ ...conteudo, requestId: randomUUID(), dealIds: [dealId] }), soClientes))).rejects.toBeInstanceOf(AcessoNegado);
    // Concluir pede "editar"; agendar a próxima ação junto é criar.
    const a = await create();
    const comProxima = completeActivityRequestSchema.parse({ ...done(a), nextAction: { type: "task", title: `${prefix} Próxima`, ...schedule(), ownerId: editaLeads.id } });
    await expect(as(editaLeads, () => repo.complete(a.id, comProxima, editaLeads))).rejects.toBeInstanceOf(AcessoNegado);
    expect((await as(editaLeads, () => repo.complete(a.id, done(a), editaLeads))).activity.currentRound.status).toBe("done");
    // Quem não vê a tela do alvo continua sem saber que a atividade existe.
    const escondida = await create();
    await expect(as(clientOnly, () => repo.update(escondida.id, { version: escondida.version, status: "doing" }, clientOnly))).rejects.toBeInstanceOf(NaoEncontrado);
  });

  it("alvo Client respeita sua tela, sem acesso a Deal ou criação de cadastro", async () => {
    const draft = { ...input({ kind: "client", clientId }), ownerId: clientOnly.id };
    await expect(as(member, () => repo.create(draft, member))).rejects.toBeInstanceOf(NaoEncontrado);
    const a = await as(clientOnly, () => repo.create(draft, clientOnly));
    expect(a.target).toEqual({ kind: "client", clientId });
    const dealActivity = await create();
    await expect(as(clientOnly, () => repo.get(dealActivity.id, clientOnly))).rejects.toBeInstanceOf(NaoEncontrado);
    await expect(as(member, () => repo.create({ ...input(), ownerId: manager.id }, member))).rejects.toBeInstanceOf(AcessoNegado);
  });

  it("RLS: cada tela enxerga só as atividades do seu alvo, e sem tela nada de atividade, pipeline ou etapa", async () => {
    const deNegocio = await create();
    const deCliente = await as(clientOnly, () => repo.create({ ...input({ kind: "client", clientId }), ownerId: clientOnly.id }, clientOnly));
    const enxerga = (quem: AuthPrincipal) => as(quem, () => runtime.comContexto(async (tx) => ({
      atividades: (await tx.activity.findMany({ where: { id: { in: [deNegocio.id, deCliente.id] } }, select: { id: true } })).map((a) => a.id).sort(),
      rodadas: await tx.activityRound.count({ where: { activityId: { in: [deNegocio.id, deCliente.id] } } }),
      pipelines: await tx.pipeline.count({ where: { id: pipelineId } }),
      etapas: await tx.pipelineStage.count({ where: { pipelineId } }),
    })));
    expect(await enxerga(member)).toEqual({ atividades: [deNegocio.id], rodadas: 1, pipelines: 1, etapas: 1 });
    expect(await enxerga(clientOnly)).toEqual({ atividades: [deCliente.id], rodadas: 1, pipelines: 0, etapas: 0 });
    expect(await enxerga(manager)).toEqual({ atividades: [deNegocio.id, deCliente.id].sort(), rodadas: 2, pipelines: 1, etapas: 1 });
    expect(await enxerga(outsider)).toEqual({ atividades: [], rodadas: 0, pipelines: 0, etapas: 0 });
  });

  it("paginação do alvo é estável e acesso revogado não usa principal antigo", async () => {
    await create(); await create();
    const first = await as(member, () => repo.list(listActivitiesQuerySchema.parse({ scope: "target", dealId, limit: 1 }), member));
    expect(first.nextCursor).toBeTruthy();
    const next = await as(member, () => repo.list(listActivitiesQuerySchema.parse({ scope: "target", dealId, cursor: first.nextCursor, limit: 1 }), member));
    expect(next.activities[0]!.id).not.toBe(first.activities[0]!.id);
    const a = await as(manager, () => repo.create({ ...input(), ownerId: manager.id }, manager));
    await db.userDepartamento.update({ where: { userId_departamento: { userId: manager.id, departamento: "crm" } }, data: { telas: [] } });
    try { await expect(as(manager, () => repo.get(a.id, manager))).rejects.toBeInstanceOf(NaoEncontrado); }
    finally { await db.userDepartamento.update({ where: { userId_departamento: { userId: manager.id, departamento: "crm" } }, data: { telas: ["crm.pipelines", "crm.clientes"] } }); }
  });
});
