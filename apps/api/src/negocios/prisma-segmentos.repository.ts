import { Inject, Injectable } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import {
  companyKeys,
  leadSegmentSchema,
  listLeadSegmentsResponseSchema,
  type CreateLeadSegmentRequest,
  type LeadSegment,
  type ListLeadSegmentsResponse,
} from "@plugga/shared";

import { AuditAppender } from "../audit/audit-appender";
import { AcessoNegado, Conflito } from "../common/errors/dominio";
import type { AuthPrincipal } from "../core/auth/auth.types";
import { lerAcessoComercial } from "../pipelines/acesso-comercial";
import { podeCriarEm, podeVer, type AcessoComercial } from "../pipelines/pipelines.rules";
import { PrismaService } from "../prisma/prisma.service";
import { SegmentosRepository } from "./segmentos.repository";

const JA_CADASTRADO = "Este segmento já está cadastrado.";

/** O catálogo é um só para o CRM: cadastra quem gere o CRM de qualquer empresa do grupo. */
const podeCadastrar = (acesso: AcessoComercial): boolean => companyKeys.some((empresa) => podeCriarEm(acesso, empresa));

@Injectable()
export class PrismaSegmentosRepository extends SegmentosRepository {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(AuditAppender) private readonly auditoria: AuditAppender,
  ) {
    super();
  }

  async list(principal: AuthPrincipal): Promise<ListLeadSegmentsResponse> {
    const { acesso, segmentos } = await this.prisma.comContexto(async (tx) => {
      const acessoAtual = await lerAcessoComercial(tx, principal.id);
      if (!podeVer(acessoAtual)) throw new AcessoNegado("Sem acesso aos leads do CRM.");
      return { acesso: acessoAtual, segmentos: await tx.leadSegment.findMany({ select: { id: true, name: true } }) };
    });
    return listLeadSegmentsResponseSchema.parse({
      segments: [...segmentos].sort((a, b) => a.name.localeCompare(b.name, "pt-BR")),
      canConfigure: podeCadastrar(acesso),
    });
  }

  async create(input: CreateLeadSegmentRequest, principal: AuthPrincipal): Promise<LeadSegment> {
    try {
      const criado = await this.prisma.comContexto(async (tx) => {
        const acesso = await lerAcessoComercial(tx, principal.id);
        if (!podeCadastrar(acesso)) throw new AcessoNegado("É necessário acesso de gestão do CRM para cadastrar segmentos.");
        const repetido = await tx.leadSegment.findFirst({ where: { name: { equals: input.name, mode: "insensitive" } }, select: { id: true } });
        if (repetido) throw new Conflito(JA_CADASTRADO);
        const segmento = await tx.leadSegment.create({ data: { name: input.name, createdById: principal.id }, select: { id: true, name: true } });
        await this.auditoria.append(tx, {
          eventName: "commercial.lead_segment.created",
          entityType: "lead_segment",
          entityId: segmento.id,
          actorType: principal.kind === "user" ? "user" : "agent",
          actorId: principal.id,
          payload: { segmentId: segmento.id },
          occurredAt: new Date(),
        });
        return segmento;
      });
      return leadSegmentSchema.parse(criado);
    } catch (erro) {
      // Dois cadastros ao mesmo tempo: quem perde esbarra no índice único.
      if (erro instanceof Prisma.PrismaClientKnownRequestError && erro.code === "P2002") throw new Conflito(JA_CADASTRADO);
      throw erro;
    }
  }
}
