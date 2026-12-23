import { createHash, randomUUID } from "node:crypto";
import { Inject, Injectable } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import {
  activityHistoryResponseSchema, alcancaTela, completeActivityResponseSchema, podeNoRecurso, createActivitiesBatchResponseSchema, listActivitiesResponseSchema, listStalledDealsResponseSchema,
  type Activity, type ActivityTarget, type CompleteActivityRequest, type CancelActivityRequest, type CompleteActivityResponse,
  type CreateActivitiesBatchRequest, type CreateActivityRequest, type ListActivitiesQuery, type ListActivityHistoryQuery, type ListStalledDealsQuery, type UpdateActivityRequest,
} from "@plugga/shared";
import { AcessoNegado, EstadoInvalido, NaoEncontrado, RequisicaoInvalida } from "../common/errors/dominio";
import type { AuthPrincipal } from "../core/auth/auth.types";
import { SEM_PERMISSAO } from "../core/auth/acesso.guard";
import { exigeAtribuicaoPermitida, gerenciaRegistros } from "../core/auth/escopo-registros";
import { mapAcesso } from "../core/auth/user-access.mapper";
import { PrismaService } from "../prisma/prisma.service";
import { AuditAppender } from "../audit/audit-appender";
import { aoConcluirTarefaDoProcesso } from "../processo-solar/automacoes-solar";
import { travarPipelines } from "../pipelines/travar-pipelines";
import { AtividadesRepository } from "./atividades.repository";
import { diasParado, exigeAtividadeCancelavel, exigeRodadaAberta, idDoItemDoLote, janelaManaus, limiarDeNegocioParado, normalizarLocal, validarAgenda } from "./atividades.rules";
import { actor, INCLUDE_ATIVIDADE, registrarMudancaDeAtividade, target, view, type Row } from "./atividades.persistence";

const notFound = () => new NaoEncontrado("Atividade não encontrada.");
const screen = (value: ActivityTarget) => value.kind === "deal" ? "crm.pipelines" as const : "crm.clientes" as const;

@Injectable()
export class PrismaAtividadesRepository extends AtividadesRepository {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(AuditAppender) private readonly auditoria: AuditAppender = new AuditAppender(),
  ) { super(); }

  async create(input: CreateActivityRequest, principal: AuthPrincipal): Promise<Activity> {
    return this.prisma.comContexto(async (tx) => {
      const current = await this.principal(tx, principal);
      return this.createWithin(tx, input, current, new Date());
    });
  }

  async createBatch(input: CreateActivitiesBatchRequest, principal: AuthPrincipal) {
    // Até 200 criações numa transação só: o prazo padrão de 5 s não basta.
    return this.prisma.comContexto(async (tx) => {
      const current = await this.principal(tx, principal);
      const { requestId, dealIds, ownerId, ...content } = input;
      // Ordem fixa nos bloqueios dos negócios: dois lotes simultâneos não se travam.
      const ids = [...dealIds].sort();
      const donos = new Map((await tx.deal.findMany({ where: { id: { in: ids } }, select: { id: true, ownerId: true } })).map((deal) => [deal.id, deal.ownerId]));
      const now = new Date();
      const activities: Activity[] = [];
      for (const dealId of ids) {
        const dono = donos.get(dealId);
        if (!dono) throw new NaoEncontrado("Negócio não encontrado.");
        activities.push(await this.createWithin(tx, { ...content, requestId: idDoItemDoLote(requestId, dealId), target: { kind: "deal", dealId }, ownerId: ownerId ?? dono }, current, now));
      }
      return createActivitiesBatchResponseSchema.parse({ activities });
    }, { timeout: 30_000 });
  }

  async get(id: string, principal: AuthPrincipal): Promise<Activity> {
    return this.prisma.comContexto(async (tx) => {
      const current = await this.principal(tx, principal);
      const row = await tx.activity.findUnique({ where: { id }, include: INCLUDE_ATIVIDADE });
      if (!row) throw notFound();
      await this.authorizeTarget(tx, target(row), current);
      return view(row);
    });
  }

  async list(query: ListActivitiesQuery, principal: AuthPrincipal) {
    return this.prisma.comContexto(async (tx) => {
      const current = await this.principal(tx, principal);
      const requestedTarget: ActivityTarget | null = query.dealId ? { kind: "deal", dealId: query.dealId } : query.clientId ? { kind: "client", clientId: query.clientId } : null;
      if (requestedTarget) await this.authorizeTarget(tx, requestedTarget, current);
      if (query.scope === "team" && !gerenciaRegistros(current, "crm", requestedTarget ? [screen(requestedTarget)] : ["crm.pipelines", "crm.clientes"])) {
        throw new AcessoNegado("Somente a gestão pode consultar atividades da equipe.");
      }
      const allowed = [
        ...(alcancaTela(current.acesso, "crm.pipelines") ? [Prisma.sql`a.deal_id IS NOT NULL`] : []),
        ...(alcancaTela(current.acesso, "crm.clientes") ? [Prisma.sql`a.client_id IS NOT NULL`] : []),
      ];
      if (!allowed.length) throw notFound();
      const filters = [Prisma.sql`(${Prisma.join(allowed, " OR ")})`];
      if (query.dealId) filters.push(Prisma.sql`a.deal_id = ${query.dealId}::uuid`);
      if (query.clientId) filters.push(Prisma.sql`a.client_id = ${query.clientId}::uuid`);
      if (query.scope === "mine") filters.push(Prisma.sql`r.owner_id = ${current.id}::uuid`);
      if (query.cursor) filters.push(Prisma.sql`a.id > ${query.cursor}::uuid`);
      // Lead arquivado não deixa nada pendente nas listas gerais; o que já foi feito continua contando.
      if (!query.dealId) filters.push(Prisma.sql`(r.ended_at IS NOT NULL OR NOT EXISTS (SELECT 1 FROM public.deals d WHERE d.id = a.deal_id AND d.archived_at IS NOT NULL))`);
      const now = new Date(); const range = janelaManaus(now);
      if (query.bucket === "completed") filters.push(Prisma.sql`r.status = 'done'`);
      else if (query.bucket === "cancelled") filters.push(Prisma.sql`r.status = 'cancelled'`);
      else if (query.bucket !== "all") {
        filters.push(Prisma.sql`r.ended_at IS NULL`);
        if (query.bucket === "overdue") filters.push(Prisma.sql`r.due_at < ${now}`);
        if (query.bucket === "today") filters.push(Prisma.sql`r.due_at >= ${range.today} AND r.due_at < ${range.tomorrow}`);
        if (query.bucket === "next7") filters.push(Prisma.sql`r.due_at >= ${range.tomorrow} AND r.due_at < ${range.afterNext7}`);
      }
      const ids = await tx.$queryRaw<{ id: string }[]>(Prisma.sql`
        SELECT a.id FROM public.activities a JOIN public.activity_rounds r ON r.activity_id = a.id AND r.number = a.current_round_number
        WHERE ${Prisma.join(filters, " AND ")} ORDER BY a.id ASC LIMIT ${query.limit + 1}`);
      const page = ids.slice(0, query.limit);
      const rows = await tx.activity.findMany({ where: { id: { in: page.map((row) => row.id) } }, orderBy: { id: "asc" }, include: INCLUDE_ATIVIDADE });
      return listActivitiesResponseSchema.parse({ activities: rows.map(view), nextCursor: ids.length > query.limit ? page.at(-1)!.id : null });
    });
  }

  async update(id: string, input: UpdateActivityRequest, principal: AuthPrincipal): Promise<Activity> {
    return this.prisma.comContexto(async (tx) => {
      const current = await this.principal(tx, principal);
      const row = await this.lock(tx, id, current); const round = row.rounds[0]!;
      exigeRodadaAberta(row.version, input.version, round.endedAt);
      if (row.origin === "process" && [input.ownerId, input.startsAt, input.dueAt].some((value) => value !== undefined)) {
        throw new RequisicaoInvalida("Responsável e prazo desta atividade são definidos pelo processo.");
      }
      const startsAt = input.startsAt === undefined ? round.startsAt : new Date(input.startsAt);
      const dueAt = input.dueAt === undefined ? round.dueAt : input.dueAt === null ? null : new Date(input.dueAt);
      validarAgenda(startsAt, dueAt);
      if (input.ownerId !== undefined && input.ownerId !== round.ownerId) await this.authorizeOwner(tx, input.ownerId, target(row), current);
      await this.cas(tx, id, input.version, {
        title: input.title, notes: input.notes, priority: input.priority,
        ...(input.location !== undefined ? { location: normalizarLocal(input.location) } : {}),
      });
      await tx.activityRound.update({ where: { id: round.id }, data: { startsAt, dueAt, status: input.status, ownerId: input.ownerId } });
      return this.record(tx, id, "updated", current, new Date());
    });
  }

  async complete(id: string, input: CompleteActivityRequest, principal: AuthPrincipal): Promise<CompleteActivityResponse> {
    return this.prisma.comContexto(async (tx) => {
      const current = await this.principal(tx, principal);
      // Tarefa do processo pode mover o card: trava o pipeline antes do negócio,
      // na mesma ordem do executor de transições, para não haver deadlock.
      const previa = await tx.activity.findUnique({ where: { id }, select: { origin: true, deal: { select: { pipelineId: true } } } });
      if (previa?.origin === "process" && previa.deal) await travarPipelines(tx, [previa.deal.pipelineId]);
      const row = await this.lock(tx, id, current); const round = row.rounds[0]!;
      exigeRodadaAberta(row.version, input.version, round.endedAt);
      if (round.id !== input.roundId) throw new EstadoInvalido("A rodada da atividade mudou. Recarregue.");
      await this.validateEvidence(tx, row, input.outcome.documentIds);
      const now = new Date();
      const nextActivity = input.nextAction ? await this.createWithin(tx, {
        ...input.nextAction, requestId: randomUUID(), target: target(row),
      }, current, now) : null;
      await this.cas(tx, id, input.version, {});
      // Inserir antes de encerrar: RLS recusa anexar evidência a rodada já fechada.
      if (input.outcome.documentIds.length) await tx.activityRoundEvidence.createMany({ data: input.outcome.documentIds.map((leadDocumentId) => ({ roundId: round.id, leadDocumentId })) });
      await tx.activityRound.update({ where: { id: round.id }, data: {
        status: "done", endedAt: now, endReason: "completed", completedAt: now,
        completedByType: actor(current).type, completedById: current.id, outcomeSummary: input.outcome.summary.trim() || null, nextActivityId: nextActivity?.id ?? null,
      } });
      const activity = await this.record(tx, id, "completed", current, now);
      // Tarefa do processo Solar: a conclusão do Atendimento avança o card na mesma transação.
      if (row.origin === "process") await aoConcluirTarefaDoProcesso(tx, this.auditoria, current, now, row);
      return completeActivityResponseSchema.parse({ activity, nextActivity });
    });
  }

  async cancel(id: string, input: CancelActivityRequest, principal: AuthPrincipal): Promise<Activity> {
    return this.prisma.comContexto(async (tx) => {
      const current = await this.principal(tx, principal);
      const row = await this.lock(tx, id, current); const round = row.rounds[0]!;
      exigeRodadaAberta(row.version, input.version, round.endedAt);
      if (round.id !== input.roundId) throw new EstadoInvalido("A rodada da atividade mudou. Recarregue.");
      exigeAtividadeCancelavel(row.origin);
      const now = new Date();
      await this.cas(tx, id, input.version, {});
      await tx.activityRound.update({ where: { id: round.id }, data: { status: "cancelled", endedAt: now, endReason: "cancelled", cancelReason: input.reason?.trim() || null } });
      return this.record(tx, id, "cancelled", current, now);
    });
  }

  async stalledDeals(query: ListStalledDealsQuery, principal: AuthPrincipal) {
    return this.prisma.comContexto(async (tx) => {
      const current = await this.principal(tx, principal);
      if (!alcancaTela(current.acesso, "crm.pipelines")) throw notFound();
      if (query.scope === "team" && !gerenciaRegistros(current, "crm", ["crm.pipelines"])) {
        throw new AcessoNegado("Somente a gestão pode consultar os negócios da equipe.");
      }
      const now = new Date(); const limiar = limiarDeNegocioParado(now, query.days);
      const rows = await tx.$queryRaw<{ id: string; title: string; stage_name: string; pipeline_id: string; pipeline_name: string; owner_id: string; owner_name: string | null; created_at: Date; last_at: Date | null }[]>(Prisma.sql`
        SELECT d.id, d.title, s.name AS stage_name, p.id AS pipeline_id, p.name AS pipeline_name, d.owner_id, u.name AS owner_name, d.created_at, m.last_at
        FROM public.deals d
        JOIN public.pipeline_stages s ON s.id = d.stage_id
        JOIN public.pipelines p ON p.id = d.pipeline_id
        LEFT JOIN public.users u ON u.id = d.owner_id
        LEFT JOIN LATERAL (
          SELECT MAX(COALESCE(r.completed_at, r.due_at)) AS last_at
          FROM public.activities a JOIN public.activity_rounds r ON r.activity_id = a.id AND r.number = a.current_round_number
          WHERE a.deal_id = d.id AND r.status <> 'cancelled'
        ) m ON true
        WHERE d.status = 'open' AND d.archived_at IS NULL
          ${query.scope === "mine" ? Prisma.sql`AND d.owner_id = ${current.id}::uuid` : Prisma.empty}
          AND NOT EXISTS (
            SELECT 1 FROM public.activities a2 JOIN public.activity_rounds r2 ON r2.activity_id = a2.id AND r2.number = a2.current_round_number
            WHERE a2.deal_id = d.id AND r2.ended_at IS NULL AND (r2.due_at IS NULL OR r2.due_at >= ${now})
          )
          AND GREATEST(d.created_at, COALESCE(m.last_at, d.created_at)) <= ${limiar}
        ORDER BY GREATEST(d.created_at, COALESCE(m.last_at, d.created_at)) ASC, d.id ASC
        LIMIT ${query.limit}`);
      return listStalledDealsResponseSchema.parse({ deals: rows.map((row) => {
        const { ultimoMovimento, dias } = diasParado(row.created_at, row.last_at ? [row.last_at] : [], now);
        return { dealId: row.id, title: row.title, stageName: row.stage_name, pipelineId: row.pipeline_id, pipelineName: row.pipeline_name,
          ownerId: row.owner_id, ownerName: row.owner_name, lastActivityAt: ultimoMovimento.toISOString(), daysIdle: dias };
      }) });
    });
  }

  async history(id: string, query: ListActivityHistoryQuery, principal: AuthPrincipal) {
    return this.prisma.comContexto(async (tx) => {
      const current = await this.principal(tx, principal);
      const row = await tx.activity.findUnique({ where: { id } });
      if (!row) throw notFound();
      await this.authorizeTarget(tx, target(row), current);
      const cursor = query.cursor ? await tx.activityChange.findFirst({ where: { id: query.cursor, activityId: id } }) : null;
      if (query.cursor && !cursor) throw new RequisicaoInvalida("Cursor de histórico inválido.");
      const rows = await tx.activityChange.findMany({ where: { activityId: id, version: { gt: cursor?.version ?? 0 } }, orderBy: { version: "asc" }, take: query.limit + 1 });
      const page = rows.slice(0, query.limit);
      return activityHistoryResponseSchema.parse({ entries: page.map((entry) => ({
        id: entry.id, kind: entry.kind, occurredAt: entry.occurredAt.toISOString(), actor: { type: entry.actorType, id: entry.actorId }, snapshot: entry.snapshot,
      })), nextCursor: rows.length > query.limit ? page.at(-1)!.id : null });
    });
  }

  private async principal(tx: Prisma.TransactionClient, principal: AuthPrincipal): Promise<AuthPrincipal> {
    const user = await tx.user.findUnique({ where: { id: principal.id }, select: { status: true, platformRoles: { include: { role: true } }, departamentos: true } });
    if (!user || user.status !== "active") throw notFound();
    return { ...principal, acesso: mapAcesso(user) };
  }

  /** Sem a tela do alvo é 404; com `acao` (escrita), a permissão é a dessa tela, não a de qualquer outra da rota (403). */
  private async authorizeTarget(tx: Prisma.TransactionClient, value: ActivityTarget, principal: AuthPrincipal, acao?: "criar" | "editar"): Promise<void> {
    if (!alcancaTela(principal.acesso, screen(value))) throw notFound();
    const rows = value.kind === "deal"
      ? await tx.$queryRaw<{ id: string }[]>(Prisma.sql`SELECT id FROM public.deals WHERE id = ${value.dealId}::uuid ${acao ? Prisma.sql`FOR UPDATE` : Prisma.empty}`)
      : await tx.$queryRaw<{ id: string }[]>(Prisma.sql`SELECT id FROM public.clients WHERE id = ${value.clientId}::uuid ${acao ? Prisma.sql`FOR UPDATE` : Prisma.empty}`);
    if (!rows.length) throw notFound();
    if (acao && !podeNoRecurso(principal.acesso, screen(value), acao)) throw new AcessoNegado(SEM_PERMISSAO);
  }

  private async authorizeOwner(tx: Prisma.TransactionClient, ownerId: string, value: ActivityTarget, principal: AuthPrincipal): Promise<void> {
    const tela = screen(value);
    exigeAtribuicaoPermitida(principal, ownerId, "crm", [tela]);
    const owner = await tx.user.findFirst({ where: { id: ownerId, status: "active", OR: [
      { platformRoles: { some: { role: { key: { in: ["admin", "desenvolvedor"] } } } } },
      { departamentos: { some: { departamento: "crm", telas: { has: tela } } } },
    ] }, select: { id: true } });
    if (!owner) throw new RequisicaoInvalida("Escolha uma pessoa ativa com acesso à tela do alvo.", [{ campo: "ownerId", problema: "responsável inelegível" }]);
  }

  private async lock(tx: Prisma.TransactionClient, id: string, principal: AuthPrincipal): Promise<Row> {
    const initial = await tx.activity.findUnique({ where: { id } });
    if (!initial) throw notFound();
    await this.authorizeTarget(tx, target(initial), principal, "editar");
    await tx.$queryRaw`SELECT id FROM public.activities WHERE id = ${id}::uuid FOR UPDATE`;
    const row = await tx.activity.findUnique({ where: { id }, include: INCLUDE_ATIVIDADE });
    if (!row) throw notFound();
    return row;
  }

  private async cas(tx: Prisma.TransactionClient, id: string, version: number, data: Prisma.ActivityUpdateManyMutationInput): Promise<void> {
    const changed = await tx.activity.updateMany({ where: { id, version }, data: { ...data, version: { increment: 1 } } });
    if (changed.count !== 1) throw new EstadoInvalido("A atividade mudou. Recarregue antes de continuar.");
  }

  private async createWithin(tx: Prisma.TransactionClient, input: CreateActivityRequest, principal: AuthPrincipal, now: Date): Promise<Activity> {
    await this.authorizeTarget(tx, input.target, principal, "criar");
    const who = actor(principal);
    const hash = createHash("sha256").update(JSON.stringify(input)).digest("hex");
    // Serializa uma intenção sem depender de TTL nem abortar o tx com P2002.
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`${who.type}:${principal.id}:${input.requestId}`}, 0))`;
    const existing = await tx.activity.findUnique({ where: { createdByType_createdById_creationRequestId: { createdByType: who.type, createdById: principal.id, creationRequestId: input.requestId } }, include: INCLUDE_ATIVIDADE });
    if (existing) {
      if (existing.creationHash !== hash) throw new EstadoInvalido("A chave desta criação já foi usada com outros dados.");
      return view(existing);
    }
    await this.authorizeOwner(tx, input.ownerId, input.target, principal);
    const dueAt = input.dueAt ? new Date(input.dueAt) : null;
    validarAgenda(new Date(input.startsAt), dueAt);
    const created = await tx.activity.create({ data: {
      dealId: input.target.kind === "deal" ? input.target.dealId : null, clientId: input.target.kind === "client" ? input.target.clientId : null,
      type: input.type, title: input.title, notes: input.notes, location: normalizarLocal(input.location), priority: input.priority,
      createdByType: who.type, createdById: principal.id, creationRequestId: input.requestId, creationHash: hash, createdAt: now,
      rounds: { create: { number: 1, ownerId: input.ownerId, startsAt: new Date(input.startsAt), dueAt, openedAt: now, openedByType: who.type, openedById: principal.id } },
    } });
    return this.record(tx, created.id, "created", principal, now);
  }

  private async validateEvidence(tx: Prisma.TransactionClient, row: Row, ids: string[]): Promise<void> {
    if (!ids.length) return;
    if (!row.dealId || new Set(ids).size !== ids.length) throw new RequisicaoInvalida("Use documentos do próprio negócio.");
    const documents = await tx.$queryRaw<{ id: string }[]>(Prisma.sql`
      SELECT id FROM public.lead_documents WHERE id IN (${Prisma.join(ids.map((id) => Prisma.sql`${id}::uuid`))})
        AND deal_id = ${row.dealId}::uuid AND upload_state = 'ready' AND archived_at IS NULL FOR SHARE`);
    if (documents.length !== ids.length) throw new RequisicaoInvalida("Use documentos disponíveis do próprio negócio.", [{ campo: "outcome.documentIds", problema: "documento inválido ou indisponível" }]);
  }

  private record(tx: Prisma.TransactionClient, id: string, kind: "created" | "updated" | "completed" | "cancelled", principal: AuthPrincipal, now: Date): Promise<Activity> {
    return registrarMudancaDeAtividade(tx, id, kind, principal, now);
  }
}

