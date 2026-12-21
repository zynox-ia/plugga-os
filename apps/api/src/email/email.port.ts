export type EmailTemplate = "invite" | "reset" | "access";

export interface TransactionalEmail {
  to: string;
  template: EmailTemplate;
  variables: {
    name?: string;
    /** Single-use link carrying the opaque token (invite/reset) or the app's address. Never logged. */
    link: string;
    /** Only for the links that expire. */
    expiresInMinutes?: number;
  };
}

/**
 * Port consumed by the auth flows (ADR-0010). No auth flow imports an email SDK
 * directly. Adapters: noop (default, never sends) and brevo (client account in
 * staging/prod). The Mailpit adapter was removed on 2026-08-10.
 */
export abstract class EmailPort {
  abstract sendTransactional(email: TransactionalEmail): Promise<void>;
}
