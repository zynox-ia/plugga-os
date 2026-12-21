import { Module } from "@nestjs/common";

import { CoreModule } from "../core/core.module";
import { EmailModule } from "../email/email.module";
import { PrismaModule } from "../prisma/prisma.module";
import { TarefasModule } from "../tarefas/tarefas.module";
import { MotorDeAvisos } from "./motor-de-avisos";
import { NotificacoesController } from "./notificacoes.controller";
import { NotificacoesRepository } from "./notificacoes.repository";
import { NotificacoesService } from "./notificacoes.service";

/** Notificações: o sino, as escolhas de cada pessoa e o motor que gera os avisos e os e-mails. */
@Module({
  imports: [CoreModule, PrismaModule, EmailModule, TarefasModule],
  controllers: [NotificacoesController],
  providers: [NotificacoesRepository, NotificacoesService, MotorDeAvisos],
})
export class NotificacoesModule {}
