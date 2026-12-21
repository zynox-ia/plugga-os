import type { AcaoDoLancamento, Lancamento, OpcoesDoFinanceiro } from "@plugga/shared";

import { enviar, type RespostaDeEnvio } from "../../../lib/clientes";
import { enviarAcaoComArquivo, enviarAnexo } from "../anexos-do-lancamento";

export { enviarAnexo };

/** O que cada janela de etapa da receita (nota, boleto, envio, recebimento) recebe de `DetalhesDaReceita`. */
export type PropsDaEtapaDaReceita = {
  lancamento: Lancamento;
  /** Voltar para os detalhes, sem gravar. */
  aoVoltar: () => void;
  /** Gravou: o lançamento como a API devolveu. Os detalhes se atualizam e a janela fecha. */
  aoConcluir: (lancamento: Lancamento) => void;
  /** A API disse que a etapa já mudou (409): os detalhes se recarregam. */
  aoConflito: () => void;
};

export type PropsDoRecebimento = PropsDaEtapaDaReceita & { opcoes: OpcoesDoFinanceiro | null };

/** Executa uma ação do lançamento; só "Registrar NF" leva arquivo (multipart). */
export function executarAcao(lancamentoId: string, acao: AcaoDoLancamento, arquivo?: File): Promise<RespostaDeEnvio<Lancamento>> {
  return arquivo ? enviarAcaoComArquivo(lancamentoId, acao, arquivo) : enviar<Lancamento>(`/api/financeiro/lancamentos/${lancamentoId}/acoes`, "POST", acao);
}

export const lerLancamento = (lancamentoId: string): Promise<RespostaDeEnvio<Lancamento>> => enviar<Lancamento>(`/api/financeiro/lancamentos/${lancamentoId}`, "GET");
