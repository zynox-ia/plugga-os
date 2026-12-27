import { Inject, Injectable } from "@nestjs/common";

import { EmailCofreService, type MaterialCifrado } from "./email-cofre.service";

export type { MaterialCifrado };

/**
 * Leitura do material cifrado para o envio. É abstração porque o envio roda no
 * pool de autenticação (sem principal, sem tabelas de negócio) e só alcança o
 * cofre pela função `plugga_security.config_brevo()`, que devolve texto cifrado.
 */
export abstract class BrevoLeitura {
  abstract lerCifrado(): Promise<MaterialCifrado | null>;
}

@Injectable()
export class BrevoCofreService extends EmailCofreService {
  constructor(@Inject(BrevoLeitura) leitura: BrevoLeitura) {
    super("Brevo", leitura);
  }
}
