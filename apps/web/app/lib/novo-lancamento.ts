import type { CompanyKey, CriarCobranca, FormaDoLancamento } from "@plugga/shared";

import { cobrancaVazia, corpoDaCobranca, type CamposDaCobranca } from "./cobranca-manual.ts";
import { contaAPagarVazia, corpoDaNovaContaAPagar, type CamposDaContaAPagar } from "./ficha-do-lancamento.ts";

/**
 * A janela "Novo lançamento" da Visão geral (Figma 01B a 01D): uma só janela para a despesa (conta a pagar) e a
 * receita (cobrança de cliente). A regra de cada campo é a das duas telas que ela substitui; o que muda aqui é o
 * Responsável, o Status e o comprovante na criação.
 */

export type TipoDoNovoLancamento = "saida" | "entrada";
export type StatusDoNovoLancamento = "pendente" | "pago";

/** "Em atraso" não é escolha: o lançamento aparece em atraso sozinho quando o vencimento passa sem pagamento (decisão do André, 21/12/2026). */
export const STATUS_DO_NOVO_LANCAMENTO: readonly { value: StatusDoNovoLancamento; label: string }[] = [
  { value: "pendente", label: "Pendente" },
  { value: "pago", label: "Pago" },
];

/** O que a pessoa pode: a despesa nasce paga só para quem aprova e paga (a Gerente); a receita, para quem registra recebimento. A API confere de novo. */
export type PermissaoDoNovoLancamento = { gerente: boolean; recebe: boolean };

/**
 * O "Pago" cria e já liquida: na despesa, o pagamento de hoje (com o comprovante, que é obrigatório); na receita, o recebimento
 * total de hoje (com o banco onde entrou). "Pendente" está sempre disponível e é o padrão.
 */
export function statusDisponivel(status: StatusDoNovoLancamento, tipo: TipoDoNovoLancamento, permissao: PermissaoDoNovoLancamento): boolean {
  if (status === "pendente") return true;
  return tipo === "saida" ? permissao.gerente : permissao.recebe;
}

export const MOTIVO_DO_PAGO_INDISPONIVEL: Record<TipoDoNovoLancamento, string> = {
  saida: "Só a Gerente do Financeiro cria a despesa já paga.",
  entrada: "Só quem registra recebimentos cria a receita já paga.",
};

export type CamposDoNovoLancamento = {
  tipo: TipoDoNovoLancamento;
  status: StatusDoNovoLancamento;
  valor: string;
  vencimento: string;
  empresa: CompanyKey | null;
  /** Despesa. */
  fornecedorId: string;
  forma: FormaDoLancamento | "";
  /** Receita. */
  clientId: string;
  competencia: string;
  ucIds: string[];
  descricao: string;
  responsavelId: string;
  categoriaId: string;
  projetoId: string;
  contaCorrenteId: string;
  observacao: string;
};

export function novoLancamentoVazio(hoje: string, responsavelId: string): CamposDoNovoLancamento {
  const despesa = contaAPagarVazia();
  const receita = cobrancaVazia(hoje);
  return {
    tipo: "saida", status: "pendente", valor: "", vencimento: "", empresa: null,
    fornecedorId: "", forma: despesa.forma, clientId: "", competencia: receita.competencia, ucIds: [],
    descricao: "", responsavelId, categoriaId: "", projetoId: "", contaCorrenteId: "", observacao: "",
  };
}

const daDespesa = (c: CamposDoNovoLancamento): CamposDaContaAPagar => ({
  empresa: c.empresa, fornecedorId: c.fornecedorId, categoriaId: c.categoriaId, contaCorrenteId: c.contaCorrenteId, descricao: c.descricao,
  valor: c.valor, vencimento: c.vencimento, forma: c.forma, observacao: c.observacao, projetoId: c.projetoId,
});

const daReceita = (c: CamposDoNovoLancamento): CamposDaCobranca => ({
  empresa: c.empresa, clientId: c.clientId, competencia: c.competencia, categoriaId: c.categoriaId, contaCorrenteId: c.contaCorrenteId, descricao: c.descricao,
  valor: c.valor, vencimento: c.vencimento, ucIds: c.ucIds, observacao: c.observacao, projetoId: c.projetoId,
});

export type CorpoDoNovoLancamento =
  | { tipo: "saida"; rota: "/api/financeiro/lancamentos"; corpo: Record<string, unknown> }
  | { tipo: "entrada"; rota: "/api/financeiro/cobrancas"; corpo: CriarCobranca };

/**
 * O corpo da criação, ou o que falta (com o nome do campo da janela). O "Pago" pede o que a API pede: permissão, o comprovante
 * na despesa e o banco na receita.
 */
export function corpoDoNovoLancamento(c: CamposDoNovoLancamento, extras: { temComprovante: boolean; permissao: PermissaoDoNovoLancamento }): { pedido?: CorpoDoNovoLancamento; porCampo: Record<string, string> } {
  const porCampo: Record<string, string> = {};
  const pago = c.status === "pago";
  if (pago && !statusDisponivel("pago", c.tipo, extras.permissao)) porCampo.status = MOTIVO_DO_PAGO_INDISPONIVEL[c.tipo];
  const responsavel = c.responsavelId ? { responsavelId: c.responsavelId } : {};
  const liquidar = pago ? { status: "pago" as const } : {};
  if (c.tipo === "saida") {
    const { corpo, porCampo: faltas } = corpoDaNovaContaAPagar(daDespesa(c));
    Object.assign(porCampo, faltas);
    if (pago && !extras.temComprovante) porCampo.arquivo = "Anexe o comprovante: sem ele a despesa não nasce paga.";
    return Object.keys(porCampo).length || !corpo ? { porCampo } : { porCampo, pedido: { tipo: "saida", rota: "/api/financeiro/lancamentos", corpo: { ...corpo, ...responsavel, ...liquidar } } };
  }
  const { corpo, porCampo: faltas } = corpoDaCobranca(daReceita(c));
  Object.assign(porCampo, faltas);
  if (pago && !c.contaCorrenteId) porCampo.contaCorrenteId = "Escolha o banco onde o dinheiro entrou.";
  return Object.keys(porCampo).length || !corpo ? { porCampo } : { porCampo, pedido: { tipo: "entrada", rota: "/api/financeiro/cobrancas", corpo: { ...corpo, ...responsavel, ...liquidar } } };
}

/** Ao trocar a empresa, o que depende dela (categoria, banco, centro de custo) volta a vazio. */
export const semDependenciasDaEmpresa = { categoriaId: "", contaCorrenteId: "", projetoId: "" } as const;

/** O subtítulo do cabeçalho muda com o tipo. */
export const SUBTITULO_DO_TIPO: Record<TipoDoNovoLancamento, string> = { saida: "Cadastre uma conta a pagar", entrada: "Cadastre uma cobrança de cliente" };
export const ROTULO_DO_BOTAO: Record<TipoDoNovoLancamento, string> = { saida: "Criar despesa", entrada: "Criar receita" };

const MESES = ["Janeiro", "Fevereiro", "Março", "Abril", "Maio", "Junho", "Julho", "Agosto", "Setembro", "Outubro", "Novembro", "Dezembro"] as const;

/** "2026-12" → "Dezembro de 2026" (como o campo Competência do Figma). */
export function competenciaPorExtenso(competencia: string): string {
  const [ano, mes] = competencia.split("-").map(Number) as [number, number];
  return `${MESES[mes - 1]} de ${ano}`;
}
