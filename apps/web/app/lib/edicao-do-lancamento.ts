import type { Lancamento } from "@plugga/shared";

import { decimalDigitado } from "./compras.ts";
import { camposTravadosNaAprovada, corpoDaCorrecao, valorAtualDaCorrecao } from "./ficha-do-lancamento.ts";
import type { CamposDoNovoLancamento } from "./novo-lancamento.ts";

/**
 * Editar lançamento: a janela do Novo lançamento já preenchida. O PATCH leva só o que mudou; o valor não vai nele: muda pela ação
 * `corrigir_valor`, que pede o motivo (o "Motivo da correção" aparece quando o valor muda). A empresa, o tipo, o cliente e a competência
 * não se editam.
 */

const formatado = (valor: string) => Number(valor).toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** Os campos da janela com o que o lançamento tem hoje. */
export function camposParaEdicao(l: Lancamento): CamposDoNovoLancamento {
  return {
    tipo: l.tipo, status: l.liquidadoEm ? "pago" : "pendente", valor: formatado(l.valor), vencimento: l.vencimento, empresa: l.empresa,
    fornecedorId: l.tipo === "saida" ? l.favorecido.id : "", forma: l.forma ?? "", clientId: l.tipo === "entrada" ? l.favorecido.id : "",
    competencia: l.competencia ?? "", ucIds: l.ucs.map((u) => u.id), descricao: l.descricao, responsavelId: l.responsavel?.id ?? "",
    categoriaId: l.categoria?.id ?? "", projetoId: l.projeto?.id ?? "", contaCorrenteId: l.contaCorrente?.id ?? "", observacao: l.observacao ?? "",
  };
}

/** O que a edição pode mexer neste lançamento, para esta pessoa. */
export type PermissoesDaEdicao = {
  /** A ação `corrigir_valor` está entre as permitidas. */
  podeCorrigirValor: boolean;
  /** Na saída aprovada, só a Gerente muda fornecedor, banco, forma e vencimento. */
  camposTravados: boolean;
  /** O centro de custo muda (não muda na conta da compra, na transferência nem no cancelado). */
  projetoMuda: boolean;
  /** A janela do "Corrigir valor" da despesa paga: só valor e motivo. */
  somenteValor: boolean;
  /** O fornecedor vem da cotação na conta da compra. */
  fornecedorFixo: boolean;
};

export function permissoesDaEdicao(l: Lancamento, gerenteInformado: boolean | undefined, somenteValor = false): PermissoesDaEdicao {
  // Sem a informação, deduz: só a Gerente cancela a saída aprovada.
  const gerente = gerenteInformado ?? l.acoesPermitidas.includes("cancelar");
  return {
    podeCorrigirValor: l.acoesPermitidas.includes("corrigir_valor"),
    camposTravados: camposTravadosNaAprovada(l, gerente),
    projetoMuda: l.podeEditarProjeto !== false,
    somenteValor,
    fornecedorFixo: l.origem.tipo === "pedido_de_compra",
  };
}

export type CorpoDaEdicao = {
  /** O PATCH, só com o que mudou (vazio: nada a salvar). */
  corpo: Record<string, unknown>;
  /** A correção do valor, quando o valor mudou: a ação e o motivo. */
  correcao: { acao: "corrigir_valor"; valor: string; motivo: string; baixaId?: string; saldoEsperado?: string } | null;
  porCampo: Record<string, string>;
};

/** Valida a edição e separa o PATCH da correção do valor. Os erros levam o nome do campo da janela (`motivoDaCorrecao` é o do motivo). */
export function corpoDaEdicaoDoLancamento(l: Lancamento, depois: CamposDoNovoLancamento, permissoes: PermissoesDaEdicao, motivoDaCorrecao: string): CorpoDaEdicao {
  const antes = camposParaEdicao(l);
  const porCampo: Record<string, string> = {};
  const corpo: Record<string, unknown> = {};
  const saida = l.tipo === "saida";

  if (!permissoes.somenteValor) {
    if (!depois.descricao.trim()) porCampo.descricao = "Descreva o que pagar.";
    else if (depois.descricao.trim().length > 200) porCampo.descricao = "Use até 200 caracteres.";
    if (!depois.vencimento) porCampo.vencimento = "Informe o vencimento (dd/mm/aaaa).";
    // A conta que nasceu sem categoria se edita sem ela; a que tinha não fica sem.
    if (!depois.categoriaId && antes.categoriaId) porCampo.categoriaId = "Escolha a categoria.";
    if (saida) {
      if (!depois.contaCorrenteId) porCampo.contaCorrenteId = "Escolha o banco.";
      if (!depois.forma) porCampo.forma = "Escolha a forma de pagamento.";
      if (!depois.fornecedorId) porCampo.fornecedorId = "Escolha o fornecedor.";
    }
    if (depois.observacao.trim().length > 2000) porCampo.observacao = "Use até 2000 caracteres.";

    const livres = ["categoriaId", "contaCorrenteId"] as const;
    for (const campo of livres) if (depois[campo] !== antes[campo] && depois[campo]) corpo[campo] = depois[campo];
    if (!permissoes.camposTravados) {
      if (depois.vencimento !== antes.vencimento && depois.vencimento) corpo.vencimento = depois.vencimento;
      if (saida && depois.forma !== antes.forma && depois.forma) corpo.forma = depois.forma;
      if (saida && !permissoes.fornecedorFixo && depois.fornecedorId !== antes.fornecedorId && depois.fornecedorId) corpo.fornecedorId = depois.fornecedorId;
    }
    if (depois.descricao.trim() !== antes.descricao.trim() && depois.descricao.trim()) corpo.descricao = depois.descricao.trim();
    if (depois.observacao.trim() !== antes.observacao.trim()) corpo.observacao = depois.observacao.trim() || null;
    if (permissoes.projetoMuda && depois.projetoId !== antes.projetoId) corpo.projetoId = depois.projetoId || null;
    if (depois.responsavelId !== antes.responsavelId) corpo.responsavelId = depois.responsavelId || null;
  }

  // Na edição parcial (a despesa paga) o centro de custo segue livre: a regra B3 deixa mudar em qualquer etapa menos cancelado.
  if (permissoes.somenteValor && permissoes.projetoMuda && depois.projetoId !== antes.projetoId) corpo.projetoId = depois.projetoId || null;

  // O valor: só muda pela correção, com o motivo.
  let correcao: CorpoDaEdicao["correcao"] = null;
  const novo = decimalDigitado(depois.valor);
  const mudouOValor = permissoes.podeCorrigirValor && (novo === null || Number(novo) !== Number(l.valor));
  if (mudouOValor) {
    const r = corpoDaCorrecao({ valor: depois.valor, motivo: motivoDaCorrecao }, valorAtualDaCorrecao(l));
    if (r.porCampo.valor) porCampo.valor = r.porCampo.valor;
    if (r.porCampo.motivo) porCampo.motivoDaCorrecao = r.porCampo.motivo;
    // O saldo que a pessoa vê vai junto: se mudou desde que a janela abriu, a API pede para atualizar. E o recebimento que ela
    // corrige: com um só ativo é ele; com mais de um, a API responde que é preciso escolher. Em aberto não vai: o valor da janela é o cobrado.
    const ativos = (l.etapa === "recebida" ? (l.baixas ?? []) : []).filter((b) => b.tipo === "recebimento" && !b.estornada);
    if (r.corpo) correcao = { acao: "corrigir_valor", valor: r.corpo.valor, motivo: r.corpo.motivo, ...(ativos.length === 1 ? { baixaId: ativos[0]!.id } : {}), ...(l.saldoEmAberto === undefined ? {} : { saldoEsperado: l.saldoEmAberto }) };
  }
  if (Object.keys(porCampo).length) return { corpo: {}, correcao: null, porCampo };
  return { corpo, correcao, porCampo };
}

/** O valor mudou em relação ao do lançamento (o campo "Motivo da correção" aparece). */
export function valorMudou(l: Pick<Lancamento, "valor">, digitado: string): boolean {
  const novo = decimalDigitado(digitado);
  return novo === null ? digitado.trim() !== "" : Number(novo) !== Number(l.valor);
}
