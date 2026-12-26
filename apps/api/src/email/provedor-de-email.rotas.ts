import { BadGatewayException, ServiceUnavailableException } from "@nestjs/common";

import { chaveMestraConfigurada } from "../llm/cripto.js";

/** O que as rotas `/email/brevo` e `/email/resend` têm em comum. */

export function exigirCofre(): void {
  if (!chaveMestraConfigurada()) {
    throw new ServiceUnavailableException(
      "o cofre não está configurado: defina SECRETS_ENCRYPTION_KEY no ambiente " +
        "(gere com `openssl rand -base64 32`) e reinicie a API",
    );
  }
}

/** Só o status do provedor volta; nunca o corpo da resposta, a chave ou o remetente. */
export async function enviarTeste(
  provedor: string,
  enviar: () => Promise<void>,
  explicarRecusa: (status: number) => string,
): Promise<{ enviado: true }> {
  try {
    await enviar();
  } catch (erro) {
    const status = erro instanceof Error ? /HTTP (\d{3})/.exec(erro.message)?.[1] : undefined;
    throw new BadGatewayException(
      status ? explicarRecusa(Number(status)) : `não foi possível falar com o ${provedor}; tente de novo em instantes`,
    );
  }
  return { enviado: true };
}
