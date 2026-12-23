import { Inject, Injectable } from "@nestjs/common";
import type { PoliticaDeDuasEtapas } from "@plugga/shared";

import { AuditAppender } from "../audit/audit-appender";
import { PrismaAuthService } from "../prisma/prisma-auth.service";

export abstract class SegurancaRepository {
  abstract politica(): Promise<PoliticaDeDuasEtapas>;
  /** Grava os dois grupos e audita na mesma transação. */
  abstract gravarPolitica(actorId: string, politica: PoliticaDeDuasEtapas): Promise<void>;
  abstract senhaAlteradaEm(userId: string): Promise<Date | null>;
  abstract temSegundoFator(userId: string): Promise<boolean>;
}

@Injectable()
export class PrismaSegurancaRepository extends SegurancaRepository {
  constructor(
    @Inject(PrismaAuthService) private readonly prisma: PrismaAuthService,
    @Inject(AuditAppender) private readonly appender: AuditAppender,
  ) {
    super();
  }

  async politica(): Promise<PoliticaDeDuasEtapas> {
    const linhas = await this.prisma.politicaDeDuasEtapas.findMany({ where: { obrigatoria: true }, select: { grupo: true } });
    const obrigatorios = new Set(linhas.map((linha) => linha.grupo));
    return { administradores: obrigatorios.has("administradores"), comercial: obrigatorios.has("comercial") };
  }

  async gravarPolitica(actorId: string, politica: PoliticaDeDuasEtapas): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      for (const grupo of ["administradores", "comercial"] as const) {
        const dados = { obrigatoria: politica[grupo], atualizadaPor: actorId, atualizadaEm: new Date() };
        await tx.politicaDeDuasEtapas.upsert({ where: { grupo }, create: { grupo, ...dados }, update: dados });
      }
      await this.appender.append(tx, {
        eventName: "auth.mfa.policy_changed",
        entityType: "politica_de_duas_etapas",
        entityId: "equipe",
        actorType: "user",
        actorId,
        payload: { ...politica },
      });
    });
  }

  async senhaAlteradaEm(userId: string): Promise<Date | null> {
    return (await this.prisma.userCredential.findUnique({ where: { userId }, select: { updatedAt: true } }))?.updatedAt ?? null;
  }

  async temSegundoFator(userId: string): Promise<boolean> {
    return Boolean((await this.prisma.userMfa.findUnique({ where: { userId }, select: { encryptedSecret: true } }))?.encryptedSecret);
  }
}
