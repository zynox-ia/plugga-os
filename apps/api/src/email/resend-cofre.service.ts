import { Inject, Injectable } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { eventNames } from "@plugga/shared";

import { AuditPort } from "../audit/audit.port";
import { SegredoRepository } from "../llm/segredo.repository.js";
import { EmailCofreService, type MaterialCifrado } from "./email-cofre.service";

export const CHAVE_RESEND = "email.resend";

/** Como `BrevoLeitura`, pela função `plugga_security.config_resend()`. */
export abstract class ResendLeitura {
  abstract lerCifrado(): Promise<MaterialCifrado | null>;
}

/** Resend conectado pela tela; as regras do cofre estão em `EmailCofreService`. */
@Injectable()
export class ResendCofreService extends EmailCofreService {
  constructor(
    @Inject(SegredoRepository) segredos: SegredoRepository,
    @Inject(ResendLeitura) leitura: ResendLeitura,
    @Inject(AuditPort) auditoria: AuditPort,
    @Inject(ConfigService) config: ConfigService,
  ) {
    super(
      {
        nome: "Resend",
        chaveLogica: CHAVE_RESEND,
        provedorDoAmbiente: "resend",
        variavelDaChave: "RESEND_API_KEY",
        eventoConectado: eventNames.emailResendConectado,
        eventoDesconectado: eventNames.emailResendDesconectado,
      },
      segredos,
      leitura,
      auditoria,
      config,
    );
  }
}
