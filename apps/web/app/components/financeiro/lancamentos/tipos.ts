import type { Lancamento, OpcoesDoFinanceiro } from "@plugga/shared";

/** As propriedades das janelas de um lançamento (detalhes da despesa e da receita): a página entrega o lançamento já lido do servidor. */
export type PropsDaJanelaDoLancamento = {
  lancamento: Lancamento;
  /** Nulas quando a leitura falhou: as ações que precisam delas ficam desligadas. */
  opcoes: OpcoesDoFinanceiro | null;
  /** Gerente do Financeiro (ou plataforma). */
  gerente: boolean;
  aoFechar: () => void;
  /** Depois de qualquer ação que gravou: a página recarrega os dados do servidor. */
  aoAtualizar: () => void;
};

/** A janela "Editar lançamento" (a mesma do Novo lançamento, já preenchida). */
export type PropsDaEdicaoDoLancamento = {
  lancamento: Lancamento;
  opcoes: OpcoesDoFinanceiro;
  aoCancelar: () => void;
  aoSalvo: (lancamento: Lancamento) => void;
  /** Gerente do Financeiro: na despesa já aprovada, só ela muda fornecedor, banco, forma e vencimento. Sem ele, vale o que as ações permitidas indicam. */
  gerente?: boolean;
  /** "Corrigir valor" da despesa paga: abre travada em Valor e Motivo da correção; os outros campos ficam só para leitura. */
  somenteValor?: boolean;
  /** Quando o salvamento gravou só uma parte (os dados, mas não a correção do valor): o lançamento como ficou, para a página se atualizar. */
  aoGravouParte?: (lancamento: Lancamento) => void;
};
