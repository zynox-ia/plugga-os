import type { EmailNotice, TransactionalEmail } from "./email.port";

/**
 * Server-side rendered content for a transactional email. Templates live in the
 * OS (versioned) and are provider-agnostic (ADR-0010): the same rendered output
 * is what Brevo delivers, and what the noop adapter would have delivered. We
 * never rely on the Brevo template editor, so switching providers never changes
 * the content.
 */
export interface RenderedEmail {
  subject: string;
  html: string;
  text: string;
}

const SENDER_LABEL = "plugga-os";

/**
 * Renders the PT-BR invite/reset email from the port's variables. The link
 * carries an opaque single-use token — it is placed only in the recipient's
 * message body and is never logged (ADR-0007).
 */
export function renderTemplate(email: TransactionalEmail): RenderedEmail {
  const greetingName = email.variables.name?.trim() || "olá";
  const link = email.variables.link;
  if (email.template === "access") return renderAccess(greetingName, link);
  if (email.template === "notices") return renderNotices(greetingName, link, email.variables.notices ?? []);
  const expiry = formatExpiry(email.variables.expiresInMinutes ?? 0);

  if (email.template === "invite") {
    return renderInvite(greetingName, link, expiry);
  }

  return renderReset(greetingName, link, expiry);
}

/** Aviso de que a gestão mudou o acesso da pessoa. O que mudou fica no sistema, não no e-mail. */
function renderAccess(name: string, link: string): RenderedEmail {
  const subject = `Seu acesso ao ${SENDER_LABEL} mudou`;
  const intro = "A gestão da equipe atualizou o que você pode ver e fazer no plugga-os. O novo acesso já está valendo.";
  const cta = "Abrir o plugga-os";
  const validity = "Se algo que você precisa deixou de aparecer, fale com a gestão da sua equipe.";
  return { subject, html: layout({ heading: subject, name, intro, cta, link, validity }), text: plain({ name, intro, cta, link, validity }) };
}

/** Avisos do sistema reunidos num e-mail só. `link` é o endereço das preferências. */
function renderNotices(name: string, link: string, notices: readonly EmailNotice[]): RenderedEmail {
  const [first] = notices;
  const subject = notices.length === 1 && first ? first.title : `${notices.length} avisos no ${SENDER_LABEL}`;
  const intro = notices.length === 1 ? "Há um aviso para você no plugga-os." : `Há ${notices.length} avisos para você no plugga-os.`;
  const cta = "Escolher o que recebo";
  const validity = "Você recebe este e-mail porque escolheu ser avisado por e-mail. Mude quando quiser em Configurações, na aba Notificações.";
  const rows = notices.map((notice) => `
            <tr><td style="border-top:1px solid #e4e7eb;padding:12px 0;font-size:14px;line-height:1.5;">
              <a href="${escapeAttribute(notice.link)}" style="color:#2f6f4f;font-weight:bold;text-decoration:none;">${escapeHtml(notice.title)}</a><br />${escapeHtml(notice.detail)}
            </td></tr>`).join("");
  return {
    subject,
    html: layout({ heading: subject, name, intro, cta, link, validity, rows }),
    text: [SENDER_LABEL, "", `Olá, ${name}!`, "", intro, "", ...notices.flatMap((notice) => [notice.title, notice.detail, notice.link, ""]), `${cta}: ${link}`, "", validity].join("\n"),
  };
}

function renderInvite(name: string, link: string, expiry: string): RenderedEmail {
  const subject = `Convite para acessar o ${SENDER_LABEL}`;
  const intro =
    "Você foi convidado(a) para acessar o plugga-os. Para definir sua senha e ativar o acesso, use o link abaixo.";
  const cta = "Definir minha senha";
  const validity = `Este convite é válido por ${expiry} e só pode ser usado uma vez.`;

  return {
    subject,
    html: layout({ heading: subject, name, intro, cta, link, validity }),
    text: plain({ name, intro, cta, link, validity }),
  };
}

function renderReset(name: string, link: string, expiry: string): RenderedEmail {
  const subject = `Redefinição de senha — ${SENDER_LABEL}`;
  const intro =
    "Recebemos um pedido para redefinir a senha da sua conta no plugga-os. Se foi você, use o link abaixo para escolher uma nova senha.";
  const cta = "Redefinir minha senha";
  const validity = `Este link é válido por ${expiry} e só pode ser usado uma vez. Se você não fez este pedido, ignore este e-mail — sua senha atual continua válida.`;

  return {
    subject,
    html: layout({ heading: subject, name, intro, cta, link, validity }),
    text: plain({ name, intro, cta, link, validity }),
  };
}

interface Content {
  heading?: string;
  name: string;
  intro: string;
  cta: string;
  link: string;
  validity: string;
  /** Linhas prontas (já escapadas) entre a abertura e o botão. */
  rows?: string;
}

function layout(content: Content): string {
  const heading = escapeHtml(content.heading ?? SENDER_LABEL);
  const name = escapeHtml(content.name);
  const intro = escapeHtml(content.intro);
  const cta = escapeHtml(content.cta);
  const validity = escapeHtml(content.validity);
  const href = escapeAttribute(content.link);
  const linkText = escapeHtml(content.link);

  return `<!doctype html>
<html lang="pt-BR">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>${heading}</title>
  </head>
  <body style="margin:0;background:#f4f5f7;font-family:Arial,Helvetica,sans-serif;color:#1f2933;">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="padding:24px 0;">
      <tr>
        <td align="center">
          <table role="presentation" width="480" cellpadding="0" cellspacing="0" style="background:#ffffff;border-radius:8px;padding:32px;">
            <tr><td style="font-size:18px;font-weight:bold;padding-bottom:16px;">${SENDER_LABEL}</td></tr>
            <tr><td style="font-size:16px;padding-bottom:12px;">Olá, ${name}!</td></tr>
            <tr><td style="font-size:14px;line-height:1.5;padding-bottom:20px;">${intro}</td></tr>${content.rows ?? ""}
            <tr>
              <td style="padding-bottom:20px;">
                <a href="${href}" style="display:inline-block;background:#2f6f4f;color:#ffffff;text-decoration:none;padding:12px 20px;border-radius:6px;font-size:14px;">${cta}</a>
              </td>
            </tr>
            <tr><td style="font-size:12px;line-height:1.5;color:#52606d;padding-bottom:16px;">Se o botão não funcionar, copie e cole este endereço no navegador:<br /><a href="${href}" style="color:#2f6f4f;word-break:break-all;">${linkText}</a></td></tr>
            <tr><td style="font-size:12px;line-height:1.5;color:#52606d;">${validity}</td></tr>
          </table>
        </td>
      </tr>
    </table>
  </body>
</html>`;
}

function plain(content: Content): string {
  return [
    `${SENDER_LABEL}`,
    "",
    `Olá, ${content.name}!`,
    "",
    content.intro,
    "",
    `${content.cta}: ${content.link}`,
    "",
    content.validity,
  ].join("\n");
}

function formatExpiry(minutes: number): string {
  if (minutes % (24 * 60) === 0) {
    const days = minutes / (24 * 60);
    return days === 1 ? "1 dia" : `${days} dias`;
  }
  if (minutes % 60 === 0) {
    const hours = minutes / 60;
    return hours === 1 ? "1 hora" : `${hours} horas`;
  }
  return minutes === 1 ? "1 minuto" : `${minutes} minutos`;
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function escapeAttribute(value: string): string {
  return escapeHtml(value);
}
