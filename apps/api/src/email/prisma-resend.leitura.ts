import { Injectable } from "@nestjs/common";

import { PrismaAuthService } from "../prisma/prisma-auth.service";
import type { MaterialCifrado } from "./email-cofre.service";
import { ResendLeitura } from "./resend-cofre.service";

/** Lê só o texto cifrado, pelo pool de autenticação, que não alcança a tabela. */
@Injectable()
export class PrismaResendLeitura extends ResendLeitura {
  constructor(private readonly prisma: PrismaAuthService) {
    super();
  }

  async lerCifrado(): Promise<MaterialCifrado | null> {
    const [linha] = await this.prisma.$queryRaw<MaterialCifrado[]>`SELECT * FROM plugga_security.config_resend()`;
    return linha ?? null;
  }
}
