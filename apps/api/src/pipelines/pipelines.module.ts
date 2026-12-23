import { Module } from "@nestjs/common";

import { AuditModule } from "../audit/audit.module";
import { CoreModule } from "../core/core.module";
import { PrismaModule } from "../prisma/prisma.module";
import { MetaDaPrevisaoController } from "./meta-da-previsao.controller";
import { MetaDaPrevisaoRepository } from "./meta-da-previsao.repository";
import { MetaDaPrevisaoService } from "./meta-da-previsao.service";
import { PipelinesController } from "./pipelines.controller";
import { PipelinesRepository } from "./pipelines.repository";
import { PipelinesService } from "./pipelines.service";
import { PrismaMetaDaPrevisaoRepository } from "./prisma-meta-da-previsao.repository";
import { PrismaPipelinesRepository } from "./prisma-pipelines.repository";

@Module({
  imports: [AuditModule, CoreModule, PrismaModule],
  controllers: [PipelinesController, MetaDaPrevisaoController],
  providers: [MetaDaPrevisaoService, { provide: MetaDaPrevisaoRepository, useClass: PrismaMetaDaPrevisaoRepository }, PipelinesService, { provide: PipelinesRepository, useClass: PrismaPipelinesRepository }],
})
export class PipelinesModule {}
