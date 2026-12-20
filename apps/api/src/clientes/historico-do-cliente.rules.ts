import type { ClientHistoryEvent } from "@plugga/shared";

/**
 * Linha do tempo do cliente (item 54): só leitura, montada de registros que já existem — contratos, propostas e
 * atividades. Nada é guardado à parte nem inventado: cada evento tem uma data e um registro por trás. Função pura:
 * o repositório lê, esta função decide os títulos e a ordem.
 */

/** Teto de eventos devolvidos: os mais recentes. */
export const LIMITE_DO_HISTORICO = 100;

type Autor = { id: string; name: string } | null;

export type ContratoDoHistorico = {
  id: string;
  createdAt: Date;
  signedAt: Date | null;
  closedAt: Date | null;
  owner: Autor;
};

export type PropostaDoHistorico = {
  id: string;
  number: number;
  dealId: string;
  createdAt: Date;
  /** Cada versão gerada vira um evento ("gerada"). */
  versions: Array<{ version: number; createdAt: Date }>;
};

export type AtividadeDoHistorico = {
  id: string;
  title: string;
  dealId: string | null;
  createdAt: Date;
  creator: Autor;
  /** Rodadas concluídas: cada uma vira um evento "concluída". */
  completions: Array<{ roundId: string; completedAt: Date; completedBy: Autor }>;
};

export type FontesDoHistorico = {
  contratos: ContratoDoHistorico[];
  propostas: PropostaDoHistorico[];
  atividades: AtividadeDoHistorico[];
};

export function montarHistoricoDoCliente(fontes: FontesDoHistorico, limite = LIMITE_DO_HISTORICO): ClientHistoryEvent[] {
  const eventos: ClientHistoryEvent[] = [];
  const evento = (e: Omit<ClientHistoryEvent, "occurredAt"> & { occurredAt: Date }): void => {
    eventos.push({ ...e, occurredAt: e.occurredAt.toISOString() });
  };

  for (const contrato of fontes.contratos) {
    const base = { source: "contrato" as const, entityId: contrato.id, dealId: null, author: contrato.owner };
    evento({ ...base, id: `contrato:${contrato.id}:criado`, kind: "contrato_criado", title: "Contrato criado", occurredAt: contrato.createdAt });
    if (contrato.signedAt) evento({ ...base, id: `contrato:${contrato.id}:assinado`, kind: "contrato_assinado", title: "Contrato assinado", occurredAt: contrato.signedAt });
    if (contrato.closedAt) evento({ ...base, id: `contrato:${contrato.id}:encerrado`, kind: "contrato_encerrado", title: "Contrato encerrado", occurredAt: contrato.closedAt });
  }

  for (const proposta of fontes.propostas) {
    const base = { source: "proposta" as const, entityId: proposta.id, dealId: proposta.dealId, author: null };
    evento({ ...base, id: `proposta:${proposta.id}:criada`, kind: "proposta_criada", title: `Proposta nº ${proposta.number} criada`, occurredAt: proposta.createdAt });
    for (const versao of proposta.versions) {
      evento({
        ...base,
        id: `proposta:${proposta.id}:versao:${versao.version}`,
        kind: "proposta_gerada",
        title: versao.version <= 1 ? `Proposta nº ${proposta.number} gerada` : `Proposta nº ${proposta.number} gerada (versão ${versao.version})`,
        occurredAt: versao.createdAt,
      });
    }
  }

  for (const atividade of fontes.atividades) {
    const base = { source: "atividade" as const, entityId: atividade.id, dealId: atividade.dealId };
    evento({ ...base, id: `atividade:${atividade.id}:criada`, kind: "atividade_criada", title: `Atividade criada: ${atividade.title}`, author: atividade.creator, occurredAt: atividade.createdAt });
    for (const conclusao of atividade.completions) {
      evento({ ...base, id: `atividade:${atividade.id}:concluida:${conclusao.roundId}`, kind: "atividade_concluida", title: `Atividade concluída: ${atividade.title}`, author: conclusao.completedBy, occurredAt: conclusao.completedAt });
    }
  }

  // Mais recente primeiro; na mesma hora, a ordem do id mantém o resultado estável.
  return eventos
    .sort((a, b) => (a.occurredAt === b.occurredAt ? a.id.localeCompare(b.id) : a.occurredAt < b.occurredAt ? 1 : -1))
    .slice(0, limite);
}
