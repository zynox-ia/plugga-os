import { Module } from "@nestjs/common";

import { AuditModule } from "../audit/audit.module";
import { CoreModule } from "../core/core.module";
import { PrismaModule } from "../prisma/prisma.module";
import { ProcessoSolarController } from "./processo-solar.controller";
import { PrismaProcessoSolarRepository } from "./prisma-processo-solar.repository";
import { ProcessoSolarRepository } from "./processo-solar.repository";
import { ProcessoSolarService } from "./processo-solar.service";
import { VisitaSolarService } from "./visita-solar.service";
import { VisitaSolarRepository } from "./visita-solar.repository";
import { PrismaVisitaSolarRepository } from "./prisma-visita-solar.repository";

@Module({
  imports: [AuditModule, CoreModule, PrismaModule],
  controllers: [ProcessoSolarController],
  providers: [ProcessoSolarService, VisitaSolarService, { provide: ProcessoSolarRepository, useClass: PrismaProcessoSolarRepository }, { provide: VisitaSolarRepository, useClass: PrismaVisitaSolarRepository }],
})
export class ProcessoSolarModule {}
