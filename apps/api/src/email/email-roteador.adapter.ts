import { Injectable } from "@nestjs/common";

import { EmailPort, type TransactionalEmail } from "./email.port";

export type ProvedorConectavel = { cofre: { credenciais(): Promise<unknown> }; porta: EmailPort };

/** Primeiro cofre legível ou ambiente. A recusa do provedor nunca dispara outro envio. */
@Injectable()
export class EmailRoteadorAdapter extends EmailPort {
  constructor(
    /** Em ordem de preferência. */
    private readonly conectaveis: readonly ProvedorConectavel[],
    readonly padrao: EmailPort,
  ) {
    super();
  }

  private async conectado(): Promise<EmailPort | null> {
    for (const { cofre, porta } of this.conectaveis) {
      if (await cofre.credenciais()) return porta;
    }
    return null;
  }

  async sendTransactional(email: TransactionalEmail): Promise<void> {
    return ((await this.conectado()) ?? this.padrao).sendTransactional(email);
  }

  override async ativo(): Promise<boolean> {
    return (await this.conectado()) !== null || this.padrao.ativo();
  }
}
