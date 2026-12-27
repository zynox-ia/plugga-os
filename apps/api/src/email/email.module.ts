import { Module } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";

import { AuditModule } from "../audit/audit.module";
import { CoreModule } from "../core/core.module";
import { PrismaSegredoRepository } from "../llm/prisma-segredo.repository.js";
import { SegredoRepository } from "../llm/segredo.repository.js";
import { PrismaModule } from "../prisma/prisma.module";
import { BrevoCofreService, BrevoLeitura } from "./brevo-cofre.service";
import { BrevoController } from "./brevo.controller";
import { BrevoEmailAdapter } from "./brevo-email.adapter";
import { EmailPort } from "./email.port";
import { EmailRoteadorAdapter } from "./email-roteador.adapter";
import { EmailStatusController } from "./email-status.controller";
import { NoopEmailAdapter } from "./noop-email.adapter";
import { PrismaBrevoLeitura } from "./prisma-brevo.leitura";
import { PrismaResendLeitura } from "./prisma-resend.leitura";
import { ResendCofreService, ResendLeitura } from "./resend-cofre.service";
import { ResendController } from "./resend.controller";
import { ResendEmailAdapter } from "./resend-email.adapter";

@Module({
  imports: [AuditModule, CoreModule, PrismaModule],
  controllers: [EmailStatusController, BrevoController, ResendController],
  providers: [
    NoopEmailAdapter,
    BrevoEmailAdapter,
    BrevoCofreService,
    { provide: SegredoRepository, useClass: PrismaSegredoRepository },
    { provide: BrevoLeitura, useClass: PrismaBrevoLeitura },
    ResendEmailAdapter,
    ResendCofreService,
    { provide: ResendLeitura, useClass: PrismaResendLeitura },
    {
      provide: EmailPort,
      useFactory: (
        config: ConfigService,
        noop: NoopEmailAdapter,
        brevo: BrevoEmailAdapter,
        cofreDoBrevo: BrevoCofreService,
        resend: ResendEmailAdapter,
        cofreDoResend: ResendCofreService,
      ): EmailPort => {
        const provider = config.get<string>("EMAIL_PROVIDER", "noop");
        // A rotação explícita no servidor substitui chave e remetente sem consultar os cofres.
        if (provider === "resend" && config.get<string>("RESEND_API_KEY")) {
          return new ResendEmailAdapter(config);
        }
        const doAmbiente = new Map<string, EmailPort>([["noop", noop], ["brevo", brevo], ["resend", resend]]).get(provider);
        // Fail safe: um provedor desconhecido nunca pode enviar por acidente.
        if (!doAmbiente) throw new Error(`EMAIL_PROVIDER='${provider}' is not a valid email provider (noop|brevo|resend)`);
        return new EmailRoteadorAdapter([{ cofre: cofreDoResend, porta: resend }, { cofre: cofreDoBrevo, porta: brevo }], doAmbiente);
      },
      inject: [ConfigService, NoopEmailAdapter, BrevoEmailAdapter, BrevoCofreService, ResendEmailAdapter, ResendCofreService],
    },
  ],
  exports: [EmailPort],
})
export class EmailModule {}
