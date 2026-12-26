export type EmailTemplate = "invite" | "reset" | "access" | "notices";

/** Um aviso dentro do e-mail de notificações. */
export interface EmailNotice {
  title: string;
  detail: string;
  link: string;
}

export interface TransactionalEmail {
  to: string;
  template: EmailTemplate;
  variables: {
    name?: string;
    /** Single-use link carrying the opaque token (invite/reset) or the app's address. Never logged. */
    link: string;
    /** Only for the links that expire. */
    expiresInMinutes?: number;
    /** Only for `notices`: what happened, one line each. */
    notices?: readonly EmailNotice[];
  };
}

/**
 * Port consumed by the auth flows (ADR-0010). No auth flow imports an email SDK
 * directly. Adapters: noop (default, never sends), brevo and resend (client
 * accounts in staging/prod). The Mailpit adapter was removed on 2026-08-10.
 */
export abstract class EmailPort {
  abstract sendTransactional(email: TransactionalEmail): Promise<void>;

  /** Whether an email sent now would really leave (false for the noop adapter). */
  async ativo(): Promise<boolean> {
    return true;
  }
}
