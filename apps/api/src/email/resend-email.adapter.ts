import { Inject, Injectable, Logger, Optional } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";

import { maskEmail } from "../common/mascara-email";
import { EmailPort, type TransactionalEmail } from "./email.port";
import { renderTemplate } from "./email.templates";
import { ResendCofreService } from "./resend-cofre.service";

const RESEND_API_URL = "https://api.resend.com/emails";

type Mensagem = { to: string; subject: string; html: string; text: string };

/**
 * Envio pela API do Resend (POST /emails), com a chave do cofre ou a
 * do ambiente. Basta uma chave "Sending access": nada aqui lista domínios nem
 * consulta a conta. Só o status HTTP sai num erro, nunca o corpo da resposta.
 */
@Injectable()
export class ResendEmailAdapter extends EmailPort {
  private readonly logger = new Logger(ResendEmailAdapter.name);

  constructor(
    @Inject(ConfigService) private readonly config: ConfigService,
    @Optional() @Inject(ResendCofreService) private readonly cofre?: ResendCofreService,
  ) {
    super();
  }

  async sendTransactional(email: TransactionalEmail): Promise<void> {
    const conexao = await this.conexao();
    // A validação do ambiente já exige a chave quando o provedor é resend.
    if (!conexao.apiKey) throw new Error("RESEND_API_KEY is required to send via the resend provider");

    const { subject, html, text } = renderTemplate(email);
    const response = await this.postar(conexao, { to: email.to, subject, html, text }).catch((cause: unknown) => {
      // Nunca expor o token/link: só que a entrega falhou.
      throw new Error(`resend request failed for template=${email.template}`, { cause });
    });

    if (!response.ok) {
      this.logger.error(`resend rejected email: template=${email.template} to=${maskEmail(email.to)} status=${response.status}`);
      throw new Error(`resend returned HTTP ${response.status} for template=${email.template}`);
    }

    this.logger.log(`email sent via resend: template=${email.template} to=${maskEmail(email.to)}`);
  }

  private async conexao(): Promise<{ apiKey: string | undefined; nome: string; email: string }> {
    const doCofre = await this.cofre?.credenciais();
    if (doCofre) return { apiKey: doCofre.chave, nome: doCofre.remetenteNome, email: doCofre.remetenteEmail };
    return {
      apiKey: this.config.get<string>("RESEND_API_KEY"),
      nome: this.config.get<string>("EMAIL_FROM_NAME", "plugga-os"),
      email: this.config.get<string>("EMAIL_FROM_ADDRESS", "no-reply@plugga.local"),
    };
  }

  private postar(conexao: { apiKey?: string; nome: string; email: string }, mensagem: Mensagem): Promise<Response> {
    return fetch(RESEND_API_URL, {
      method: "POST",
      headers: {
        authorization: `Bearer ${conexao.apiKey}`,
        "content-type": "application/json",
        accept: "application/json",
        // Obrigatório: o Resend responde 403 a pedido sem User-Agent.
        "user-agent": "plugga-os",
      },
      body: JSON.stringify({
        from: remetente(conexao.nome, conexao.email),
        to: [mensagem.to],
        subject: mensagem.subject,
        html: mensagem.html,
        text: mensagem.text,
      }),
      // Um Resend pendurado não pode segurar convite nem redefinição.
      signal: AbortSignal.timeout(10_000),
    });
  }
}

/**
 * `Nome <endereço>`, o formato do `from` no Resend. Nome com caractere reservado
 * do cabeçalho vai entre aspas, para não virar outro endereço.
 */
function remetente(nome: string, email: string): string {
  const limpo = nome.replace(/\p{Cc}+/gu, " ").trim();
  const exibido = /[()<>[\]:;@\\,."]/.test(limpo) ? `"${limpo.replace(/["\\]/g, "\\$&")}"` : limpo;
  return `${exibido} <${email}>`;
}
