import type { Prisma } from "@prisma/client";

/**
 * FOR SHARE exige a política de UPDATE, reservada à gerência. Quem só paga
 * também precisa esperar uma inativação e reler a conta antes da baixa.
 * Pagamentos compartilham a trava. Alterar a situação exige exclusividade.
 */
export async function travarSituacaoDaConta(tx: Prisma.TransactionClient, id: string, uso: "pagar" | "alterar") {
  const chave = `conta.corrente.${id.toLowerCase()}`;
  if (uso === "alterar") await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${chave}))`;
  else await tx.$executeRaw`SELECT pg_advisory_xact_lock_shared(hashtext(${chave}))`;
}
