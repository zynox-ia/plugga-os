import { Controller, Get, Inject, UseGuards } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { emailStatusSchema, type EmailStatus } from "@plugga/shared";

import { SessionAuthGuard } from "../core/auth/session-auth.guard";
import { Plataforma } from "../core/auth/acesso.decorator";
import { AcessoGuard } from "../core/auth/acesso.guard";

@Plataforma("desenvolvedor")
@Controller("email")
@UseGuards(SessionAuthGuard, AcessoGuard)
export class EmailStatusController {
  constructor(@Inject(ConfigService) private readonly config: ConfigService) {}

  /**
   * Not sourced from the `integrations` table (ADR-0005's mock/read_only/
   * bridge/write cutover doesn't apply to email delivery) — just reports the
   * selected EMAIL_PROVIDER adapter (ADR-0010) and whether it can currently
   * deliver. Never an address, key, or other secret.
   */
  @Get("status")
  status(): EmailStatus {
    const provider = this.config.get<EmailStatus["provider"]>("EMAIL_PROVIDER", "noop");
    const variavelDaChave = { noop: null, brevo: "BREVO_API_KEY", resend: "RESEND_API_KEY" }[provider];
    const configured = Boolean(variavelDaChave && this.config.get<string>(variavelDaChave));

    return emailStatusSchema.parse({ provider, configured });
  }
}
