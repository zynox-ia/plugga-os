import { Inject, Injectable } from "@nestjs/common";

import { EmailCofreService, type MaterialCifrado } from "./email-cofre.service";

/** Como `BrevoLeitura`, pela função `plugga_security.config_resend()`. */
export abstract class ResendLeitura {
  abstract lerCifrado(): Promise<MaterialCifrado | null>;
}

@Injectable()
export class ResendCofreService extends EmailCofreService {
  constructor(@Inject(ResendLeitura) leitura: ResendLeitura) {
    super("Resend", leitura);
  }
}
