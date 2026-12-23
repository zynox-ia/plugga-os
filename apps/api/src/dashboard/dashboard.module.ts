import { Module } from "@nestjs/common";

import { CoreModule } from "../core/core.module";
import { FinanceiroModule } from "../financeiro/financeiro.module";
import { PrismaModule } from "../prisma/prisma.module";
import { TarefasModule } from "../tarefas/tarefas.module";
import { DashboardController } from "./dashboard.controller";
import { DashboardService, RELOGIO_DO_DASHBOARD } from "./dashboard.service";
import { PrismaDashboardRepository } from "./prisma-dashboard.repository";

@Module({
  imports: [CoreModule, PrismaModule, FinanceiroModule, TarefasModule],
  controllers: [DashboardController],
  providers: [DashboardService, PrismaDashboardRepository, { provide: RELOGIO_DO_DASHBOARD, useValue: () => new Date() }],
})
export class DashboardModule {}
