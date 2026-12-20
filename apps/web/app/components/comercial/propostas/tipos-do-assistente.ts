import type { CidadeDaProposta, LeadParaProposta, Proposta } from "../../../lib/propostas";
import type { RascunhoDaProposta } from "../../../lib/propostas-rascunho";
import type { CotacaoDeFornecedor, EntradasDaProposta, ErroDoKit, ResultadoDaProposta } from "../../../lib/propostas-solar";

/** Um item do Estoque (a API real de Suprimentos) como o assistente o usa: saldo disponível e custo médio por unidade, em centavos. */
export type ItemDeEstoqueDaProposta = { id: string; codigo: string; nome: string; unidade: string; disponivel: number; custoCentavos: number | null };

/** O que cada passo do assistente da Nova proposta recebe do modal. */
export type PropsDoPasso = {
  r: RascunhoDaProposta;
  /** Troca o rascunho inteiro (quando a mudança mexe em vários campos). */
  trocar: (novo: RascunhoDaProposta) => void;
  mudar: (parcial: Partial<RascunhoDaProposta>) => void;
  leads: readonly LeadParaProposta[];
  cidades: readonly CidadeDaProposta[];
  cotacoes: readonly CotacaoDeFornecedor[];
  estoque: readonly ItemDeEstoqueDaProposta[];
  propostas: readonly Proposta[];
  entradas: EntradasDaProposta;
  resultado: ResultadoDaProposta;
  /** Depois de tentar seguir com algo faltando, os campos que faltam mostram o erro. */
  tentou: boolean;
  /** O kit que os passos montam não vale (sem módulo, sem inversor ou com capacidade curta). */
  erroDoKit: ErroDoKit | null;
  /** A "Nova versão" parte de uma proposta existente: o destinatário não muda. */
  travado: boolean;
  hoje: string;
};
