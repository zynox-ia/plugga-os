import { Inject, Injectable } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { eventNames } from "@plugga/shared";

import { AuditPort } from "../audit/audit.port";
import { SegredoRepository } from "../llm/segredo.repository.js";
import { EmailCofreService, type CredenciaisDeEmail, type MaterialCifrado } from "./email-cofre.service";

export const CHAVE_BREVO = "email.brevo";

export type CredenciaisDoBrevo = CredenciaisDeEmail;
export type { MaterialCifrado };

/**
 * Leitura do material cifrado para o envio. É abstração porque o envio roda no
 * pool de autenticação (sem principal, sem tabelas de negócio) e só alcança o
 * cofre pela função `plugga_security.config_brevo()`, que devolve texto cifrado.
 */
export abstract class BrevoLeitura {
  abstract lerCifrado(): Promise<MaterialCifrado | null>;
}

/** Brevo conectado pela tela; as regras do cofre estão em `EmailCofreService`. */
@Injectable()
export class BrevoCofreService extends EmailCofreService {
  constructor(
    @Inject(SegredoRepository) segredos: SegredoRepository,
    @Inject(BrevoLeitura) leitura: BrevoLeitura,
    @Inject(AuditPort) auditoria: AuditPort,
    @Inject(ConfigService) config: ConfigService,
  ) {
    super(
      {
        nome: "Brevo",
        chaveLogica: CHAVE_BREVO,
        provedorDoAmbiente: "brevo",
        variavelDaChave: "BREVO_API_KEY",
        eventoConectado: eventNames.emailBrevoConectado,
        eventoDesconectado: eventNames.emailBrevoDesconectado,
      },
      segredos,
      leitura,
      auditoria,
      config,
    );
  }
}
