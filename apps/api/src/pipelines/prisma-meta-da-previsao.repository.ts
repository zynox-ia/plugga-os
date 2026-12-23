import { Inject, Injectable } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import {
  companyKeys,
  forecastGoalSchema,
  listForecastGoalsResponseSchema,
  type CompanyKey,
  type ForecastGoal,
  type ListForecastGoalsResponse,
  type SetForecastGoalRequest,
} from "@plugga/shared";

import { AuditAppender } from "../audit/audit-appender";
import { AcessoNegado, NaoEncontrado } from "../common/errors/dominio";
import type { AuthPrincipal } from "../core/auth/auth.types";
import { PrismaService } from "../prisma/prisma.service";
import { lerAcessoComercial } from "./acesso-comercial";
import { MetaDaPrevisaoRepository } from "./meta-da-previsao.repository";
import { podeCriarEm, podeVer } from "./pipelines.rules";

const SEM_ACESSO = "Sem acesso aos pipelines do CRM.";

/**
 * Meta do trimestre de cada empresa, usada pela Previsão. Ler vale para quem alcança os pipelines;
 * definir é da gestão do CRM da empresa (a mesma regra de configurar pipelines) e fica na auditoria.
 */
@Injectable()
export class PrismaMetaDaPrevisaoRepository extends MetaDaPrevisaoRepository {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(AuditAppender) private readonly auditoria: AuditAppender,
  ) {
    super();
  }

  async list(principal: AuthPrincipal): Promise<ListForecastGoalsResponse> {
    const { acesso, linhas } = await this.prisma.comContexto(async (tx) => {
      const acessoAtual = await lerAcessoComercial(tx, principal.id);
      if (!podeVer(acessoAtual)) throw new AcessoNegado(SEM_ACESSO);
      return { acesso: acessoAtual, linhas: await tx.forecastGoal.findMany({ include: { updatedBy: { select: { id: true, name: true } } } }) };
    });
    const porEmpresa = new Map(linhas.map((linha) => [linha.companyId, linha]));
    return listForecastGoalsResponseSchema.parse({
      goals: companyKeys.map((empresa) => {
        const linha = porEmpresa.get(empresa);
        return {
          companyId: empresa,
          quarterlyGoal: linha ? linha.quarterlyGoal.toFixed(2) : null,
          updatedAt: linha?.updatedAt.toISOString() ?? null,
          updatedBy: linha?.updatedBy ?? null,
          canConfigure: podeCriarEm(acesso, empresa),
        };
      }),
    });
  }

  /** Define (ou, com nulo, remove) a meta da empresa e devolve o estado resultante. */
  async set(companyId: CompanyKey, input: SetForecastGoalRequest, principal: AuthPrincipal): Promise<ForecastGoal> {
    await this.prisma.comContexto(async (tx) => {
      const acesso = await lerAcessoComercial(tx, principal.id);
      if (!podeVer(acesso)) throw new NaoEncontrado("Empresa não encontrada.");
      if (!podeCriarEm(acesso, companyId)) throw new AcessoNegado("É necessário acesso de gestão do CRM da empresa para definir a meta.");
      const agora = new Date();
      const antes = await tx.forecastGoal.findUnique({ where: { companyId }, select: { quarterlyGoal: true } });
      const igual = antes === null ? input.quarterlyGoal === null : input.quarterlyGoal !== null && antes.quarterlyGoal.equals(new Prisma.Decimal(input.quarterlyGoal));
      if (igual) return;
      if (input.quarterlyGoal === null) await tx.forecastGoal.deleteMany({ where: { companyId } });
      else {
        const dados = { quarterlyGoal: new Prisma.Decimal(input.quarterlyGoal), updatedAt: agora, updatedById: principal.id };
        await tx.forecastGoal.upsert({ where: { companyId }, create: { companyId, ...dados }, update: dados });
      }
      await this.auditoria.append(tx, {
        eventName: "commercial.forecast_goal.updated",
        entityType: "forecast_goal",
        entityId: companyId,
        actorType: principal.kind === "user" ? "user" : "agent",
        actorId: principal.id,
        companyId,
        payload: { companyId, anterior: antes?.quarterlyGoal.toFixed(2) ?? null, atual: input.quarterlyGoal },
        occurredAt: agora,
      });
    });
    const meta = (await this.list(principal)).goals.find((item) => item.companyId === companyId);
    if (!meta) throw new NaoEncontrado("Empresa não encontrada.");
    return forecastGoalSchema.parse(meta);
  }
}
