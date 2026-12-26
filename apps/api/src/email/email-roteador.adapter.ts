import { Injectable } from "@nestjs/common";

import { EmailPort, type TransactionalEmail } from "./email.port";

/** Um provedor que se conecta pela tela: o cofre diz se está conectado, a porta envia. */
export type ProvedorConectavel = { cofre: { credenciais(): Promise<unknown> }; porta: EmailPort };

/**
 * Escolhe o provedor a cada envio: o primeiro da lista que estiver conectado pela
 * tela; sem nenhum, vale o `EMAIL_PROVIDER` do ambiente (padrão `noop`, que nunca
 * envia). Desconectar pela tela volta, portanto, ao que havia antes. Um envio vai
 * por um provedor só: a recusa dele é erro, nunca troca silenciosa.
 */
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
