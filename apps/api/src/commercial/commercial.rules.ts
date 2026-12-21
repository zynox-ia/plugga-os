import { EstadoInvalido, RequisicaoInvalida } from "../common/errors/dominio";
import { CONTRACT_STATUS_SEQUENCE, type ContractStatus, type OpportunityStatus } from "@plugga/shared";

/** Statuses in which an opportunity is still an open, working decision. */
export const OPEN_OPPORTUNITY_STATUSES = new Set<OpportunityStatus>(["aberta"]);

/**
 * Contract statuses where the active-opportunity blocking rule applies: a
 * contract being worked (not a bare draft, not already closed) may never sit
 * without an owner and a next action. "rascunho" and "encerrado" are exempt —
 * a draft has no urgency yet, and a closed contract has no future action.
 */
export const CONTRACT_STATUSES_REQUIRING_OWNER_AND_NEXT_ACTION = new Set<ContractStatus>([
  "revisao_interna",
  "aguardando_assinatura",
  "ativo",
  "vencendo",
]);

/**
 * Pure guard functions shared by the Prisma repository (real enforcement) and
 * the in-memory test double (apps/api/test/commercial.e2e.spec.ts), so both
 * apply exactly the same business rules instead of the test double silently
 * drifting from production behavior.
 */

export function assertOpportunityOpen(status: OpportunityStatus): void {
  if (!OPEN_OPPORTUNITY_STATUSES.has(status)) {
    throw new EstadoInvalido("oportunidade já foi decidida");
  }
}

export function assertOpportunityHasOwnerAndNextAction(
  ownerId: string | null | undefined,
  nextActionAt: Date | null | undefined,
): void {
  if (!ownerId || !nextActionAt) {
    throw new RequisicaoInvalida("oportunidade aberta não pode ficar sem responsável e sem próxima ação");
  }
}

/**
 * Estados de contrato vigente: só deles se pode encerrar direto, sem passar pelos
 * intermediários da sequência. Rascunho se exclui e contrato ainda em revisão ou
 * em assinatura não chegou a vigorar.
 */
export const CONTRACT_STATUSES_CLOSABLE = new Set<ContractStatus>(["ativo", "vencendo"]);

export function assertContractTransitionAllowed(current: ContractStatus, target: ContractStatus): void {
  // Mesmo-status é permitido nos demais estados (atualizar responsável/próxima
  // ação sem transicionar), mas encerrado é terminal: aceitar encerrado →
  // encerrado permitiria reescrever datas e assinatura de contrato já fechado.
  if (current === "encerrado") {
    throw new EstadoInvalido("o contrato já está encerrado e não admite novas transições");
  }
  // Encerrar não segue a sequência: de qualquer estado vigente vai direto.
  if (target === "encerrado") {
    if (CONTRACT_STATUSES_CLOSABLE.has(current)) return;
    throw new EstadoInvalido(
      `só contrato vigente (ativo ou vencendo) se encerra; "${current}" ainda não vigorou${current === "rascunho" ? " — rascunho se exclui" : ""}`,
    );
  }
  const currentIndex = CONTRACT_STATUS_SEQUENCE.indexOf(current);
  const targetIndex = CONTRACT_STATUS_SEQUENCE.indexOf(target);
  if (targetIndex !== currentIndex && targetIndex !== currentIndex + 1) {
    const nextValid = CONTRACT_STATUS_SEQUENCE[currentIndex + 1];
    throw new EstadoInvalido(
      nextValid
        ? `não é possível pular de "${current}" para "${target}"; o próximo estado válido é "${nextValid}"`
        : "o contrato já está encerrado e não admite novas transições",
    );
  }
}

/**
 * Só rascunho se exclui: depois de enviado para revisão ou assinatura o contrato
 * já tem histórico e pode ter documento na Autentique; daí em diante só se encerra.
 */
export function assertContractCanBeDeleted(status: ContractStatus): void {
  if (status !== "rascunho") {
    throw new EstadoInvalido("só contrato em rascunho pode ser excluído; contrato já enviado ou assinado se encerra");
  }
}

/** O motivo do encerramento é opcional e, quando vem, fica no contrato e na auditoria; nas demais mudanças ele não existe. */
export function assertContractCloseReason(target: ContractStatus, reason: string | null | undefined): void {
  const informado = typeof reason === "string" && reason.trim().length > 0;
  if (target !== "encerrado" && informado) {
    throw new RequisicaoInvalida("o motivo só vale ao encerrar o contrato");
  }
}

export function assertContractCanActivate(signedAt: Date | null | undefined): void {
  if (!signedAt) {
    throw new EstadoInvalido(
      "contrato não pode ficar ativo sem assinatura confirmada; permaneça em aguardando_assinatura",
    );
  }
}

export function assertContractHasOwnerAndNextAction(
  status: ContractStatus,
  ownerId: string | null | undefined,
  nextActionAt: Date | null | undefined,
): void {
  if (CONTRACT_STATUSES_REQUIRING_OWNER_AND_NEXT_ACTION.has(status) && (!ownerId || !nextActionAt)) {
    throw new RequisicaoInvalida("contrato em andamento não pode ficar sem responsável e sem próxima ação");
  }
}

/**
 * Data de referência do contrato para o filtro de período: a assinatura; enquanto não assinado,
 * a criação. O repositório Prisma e o dublê dos testes usam esta mesma regra.
 */
export function referenciaDoContrato(contrato: { signedAt: string | Date | null; createdAt: string | Date }): number {
  return new Date(contrato.signedAt ?? contrato.createdAt).getTime();
}

/** Período inclusivo; limite ausente não restringe. */
export function contratoDentroDoPeriodo(contrato: { signedAt: string | Date | null; createdAt: string | Date }, from?: string, to?: string): boolean {
  const referencia = referenciaDoContrato(contrato);
  return (!from || referencia >= new Date(from).getTime()) && (!to || referencia <= new Date(to).getTime());
}

const semAcento = (texto: string) => texto.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

/** Busca da lista de contratos: título, código ou cliente, sem acento nem caixa. Termo vazio casa tudo. */
export function contratoCombinaComBusca(contrato: { title: string | null; code: string; clientName: string }, termo: string): boolean {
  const procurado = semAcento(termo.trim());
  return !procurado || semAcento(`${contrato.title ?? ""}\n${contrato.code}\n${contrato.clientName}`).includes(procurado);
}
