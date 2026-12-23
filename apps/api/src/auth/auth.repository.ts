import type { Acesso, Departamento, IdentityProvider, UserStatus } from "@plugga/shared";

/** Tipo de domínio do token de conta; o enum do Prisma fica na camada de persistência. */
export type TipoDeToken = "invite" | "reset";

export interface AuthUserRecord {
  id: string;
  email: string;
  name: string;
  status: string;
  createdAt: Date;
  tipo?: "pessoa" | "agente_ia";
  /** Papel de plataforma + departamentos (`user_departamentos`), como gravado. */
  acesso: Acesso;
  /** Preferências do perfil que a sessão leva à tela. */
  fusoHorario?: string | null;
  fotoEm?: Date | null;
  /** O que a Equipe mostra de cada pessoa. */
  ultimoAcessoEm?: Date | null;
  navegador?: string | null;
  duasEtapas?: boolean;
  convite?: { enviadoEm: Date; expiraEm: Date } | null;
  inativo?: { desde: Date; por: string | null } | null;
}

/** A lista da equipe lê exatamente o mesmo registro; o nome existe pela leitura. */
export type TeamMemberRecord = AuthUserRecord;

export interface CreateSessionData {
  userId: string;
  tokenHash: string;
  expiresAt: Date;
  absoluteExpiresAt: Date;
  ip?: string | null;
  userAgent?: string | null;
}

/** Convite da equipe (`/equipe`). */
export interface CreateInvitedMemberData {
  email: string;
  name: string;
  acesso: Acesso;
}

export interface MemberFilter {
  departamento?: Departamento;
  status?: UserStatus;
}

export interface CreateAuthTokenData {
  userId: string;
  type: TipoDeToken;
  tokenHash: string;
  expiresAt: Date;
}

export interface ValidAuthToken {
  id: string;
  userId: string;
}

export interface SetPasswordOptions {
  activateUser: boolean;
  revokeSessions: boolean;
}

/** Vínculo já existente entre um usuário local e uma conta de provedor federado. */
export interface UserIdentityRecord {
  id: string;
  userId: string;
  provider: IdentityProvider;
  subject: string;
  emailAtLink: string;
  lastObservedEmail: string;
  hostedDomain: string | null;
}

export interface LinkIdentityData {
  userId: string;
  provider: IdentityProvider;
  subject: string;
  /** E-mail normalizado observado no momento do vínculo. */
  email: string;
  hostedDomain: string | null;
  now: Date;
}

/**
 * Por que a corrida existe: dois primeiros logins simultâneos passam os dois
 * pela mesma verificação e chegam os dois na escrita. Quem decide é a constraint
 * única, não a checagem — e o perdedor precisa virar recusa controlada, não 500.
 * `reason` só alimenta a auditoria interna; para quem tentou entrar, todos os
 * motivos são a mesma mensagem genérica.
 */
export type IdentityLinkFailure = "conflict" | "user_not_found" | "user_not_eligible";

export class IdentityLinkError extends Error {
  constructor(readonly reason: IdentityLinkFailure) {
    super(`identity link refused: ${reason}`);
    this.name = "IdentityLinkError";
  }
}

/**
 * Write/read side of the auth lifecycle (credentials, sessions, invite/reset
 * tokens, team administration). The narrow read used on every request lives in
 * the core SessionLookupRepository instead.
 */
export abstract class AuthRepository {
  abstract findUserByEmail(email: string): Promise<AuthUserRecord | null>;
  abstract findUserById(id: string): Promise<AuthUserRecord | null>;
  abstract findPasswordHash(userId: string): Promise<string | null>;
  abstract createSession(data: CreateSessionData): Promise<void>;
  abstract deleteSessionByTokenHash(tokenHash: string): Promise<void>;
  abstract deleteSessionsForUser(userId: string): Promise<void>;
  /** Replaces every pending token of the same type for the same user atomically. */
  abstract replaceAuthToken(data: CreateAuthTokenData): Promise<void>;
  abstract findValidToken(
    tokenHash: string,
    type: TipoDeToken,
    now: Date,
  ): Promise<ValidAuthToken | null>;
  /**
   * Consumes a single-use token and sets the user's password in one
   * transaction. Throws if the token was already consumed (race guard).
   */
  abstract consumeTokenAndSetPassword(
    tokenId: string,
    userId: string,
    passwordHash: string,
    consumedAt: Date,
    options: SetPasswordOptions,
  ): Promise<void>;
  /**
   * Troca a senha de quem já está logado e encerra as OUTRAS sessões na mesma transação,
   * mantendo a que fez a troca (`keepTokenHash`). Serializa com o MFA, como a redefinição.
   */
  abstract changePassword(userId: string, passwordHash: string, keepTokenHash: string): Promise<void>;
  /** Vínculo federado pelo par (provedor, subject) — nunca pelo e-mail. */
  abstract findIdentityBySubject(
    provider: IdentityProvider,
    subject: string,
  ): Promise<UserIdentityRecord | null>;
  /**
   * Cria o vínculo e, se a pessoa ainda estava `invited`, ativa a conta e
   * consome os convites pendentes — tudo em UMA transação. Separar as duas
   * coisas deixaria a janela em que a conta já está ativa mas sem vínculo (ou o
   * inverso), e o convite antigo continuaria sendo uma porta aberta.
   * Lança `IdentityLinkError` em qualquer recusa; nunca sobe erro de driver.
   */
  abstract linkIdentity(data: LinkIdentityData): Promise<AuthUserRecord>;
  /** Metadados observados no login seguinte. Não altera `users.email`/`name`. */
  abstract recordIdentityLogin(
    identityId: string,
    email: string,
    hostedDomain: string | null,
    now: Date,
  ): Promise<void>;
  /** Desativa e grava `auth.user.deactivated` na mesma transação; mesma regra do último admin. */
  abstract deactivateUser(userId: string, actorId: string): Promise<AuthUserRecord | null>;
  /** De volta à ativa com o acesso gravado; quem nunca definiu senha volta como convidado. Nulo se não estava inativa. */
  abstract reactivateUser(userId: string, actorId: string): Promise<AuthUserRecord | null>;
  /** Encerra o convite pendente. Nulo se a pessoa já aceitou (ou não existe). */
  abstract cancelInvite(userId: string, actorId: string): Promise<AuthUserRecord | null>;
  abstract renameUser(userId: string, name: string, actorId: string): Promise<AuthUserRecord | null>;
  /** Remoção lógica preserva autoria e vínculos; status removed nunca autentica. */
  abstract removeUser(userId: string, actorId: string): Promise<AuthUserRecord | null>;
  /**
   * Cria a pessoa convidada já com o acesso. Desenvolvedor leva também a linha
   * `admin`, que é o que a regra do último admin conta.
   */
  abstract createInvitedMember(data: CreateInvitedMemberData, actorId?: string): Promise<AuthUserRecord>;
  /**
   * Substitui o acesso inteiro da pessoa: conceder e revogar são a mesma
   * escrita. Grava `auth.access.changed` na mesma transação e, se rebaixar o
   * último admin ativo, lança `EstadoInvalido` sem escrever nada (FR-029).
   */
  abstract replaceAcesso(userId: string, acesso: Acesso, actorId: string): Promise<AuthUserRecord | null>;
  abstract listMembers(filter: MemberFilter): Promise<TeamMemberRecord[]>;
}
