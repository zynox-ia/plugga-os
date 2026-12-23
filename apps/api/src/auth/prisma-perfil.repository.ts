import { Inject, Injectable } from "@nestjs/common";
import type { Prisma } from "@prisma/client";
import type { EdicaoDoPerfil, TipoDaFotoDoPerfil } from "@plugga/shared";

import { AuditAppender } from "../audit/audit-appender";
import { PrismaAuthService } from "../prisma/prisma-auth.service";
import { PerfilRepository, type FotoDoPerfil, type PerfilRecord } from "./perfil.repository";

const campos = { name: true, email: true, celular: true, cargo: true, fusoHorario: true, fotoEm: true } satisfies Prisma.UserSelect;

@Injectable()
export class PrismaPerfilRepository extends PerfilRepository {
  constructor(
    @Inject(PrismaAuthService) private readonly prisma: PrismaAuthService,
    @Inject(AuditAppender) private readonly appender: AuditAppender,
  ) {
    super();
  }

  ler(userId: string): Promise<PerfilRecord | null> {
    return this.prisma.user.findUnique({ where: { id: userId }, select: campos });
  }

  gravar(userId: string, dados: EdicaoDoPerfil): Promise<PerfilRecord | null> {
    return this.prisma.$transaction(async (tx) => {
      const atual = await tx.user.findUnique({ where: { id: userId }, select: campos });
      if (!atual) return null;
      const alterados = (["name", "celular", "cargo", "fusoHorario"] as const).filter((campo) => atual[campo] !== dados[campo]);
      if (alterados.length === 0) return atual;
      const { name, celular, cargo, fusoHorario } = dados;
      const gravado = await tx.user.update({ where: { id: userId }, data: { name, celular, cargo, fusoHorario }, select: campos });
      await this.registrar(tx, userId, alterados);
      return gravado;
    });
  }

  lerFoto(userId: string): Promise<FotoDoPerfil | null> {
    return this.prisma.fotoDoUsuario.findUnique({ where: { userId }, select: { tipo: true, bytes: true } });
  }

  gravarFoto(userId: string, foto: { tipo: TipoDaFotoDoPerfil; bytes: Buffer } | null): Promise<PerfilRecord | null> {
    return this.prisma.$transaction(async (tx) => {
      const existe = await tx.user.findUnique({ where: { id: userId }, select: { id: true } });
      if (!existe) return null;
      if (foto) {
        const dados = { tipo: foto.tipo, bytes: Uint8Array.from(foto.bytes) };
        await tx.fotoDoUsuario.upsert({ where: { userId }, create: { userId, ...dados }, update: dados });
      } else {
        await tx.fotoDoUsuario.deleteMany({ where: { userId } });
      }
      const gravado = await tx.user.update({ where: { id: userId }, data: { fotoEm: foto ? new Date() : null }, select: campos });
      await this.registrar(tx, userId, ["foto"]);
      return gravado;
    });
  }

  private registrar(tx: Prisma.TransactionClient, userId: string, alterados: readonly string[]): Promise<void> {
    return this.appender.append(tx, {
      eventName: "auth.profile.updated",
      entityType: "user",
      entityId: userId,
      actorType: "user",
      actorId: userId,
      payload: { campos: [...alterados] },
    });
  }
}
