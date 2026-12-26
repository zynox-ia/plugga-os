import {
  acoesDoLancamento,
  alcancaDepartamento,
  alcancaTela,
  podeNoRecurso,
  colunaDaEtapa,
  etapasLiquidadas,
  type Acesso,
  type AcaoDoLancamento,
  type CobrancasDoCliente,
  type ColunaDoQuadroDeLancamentos,
  type ColunaDoQuadroFinanceiro,
  type DiferencaDaCorrecao,
  type DiferencaDoRecebimento,
  type EtapaDeLancamento,
  type FormaDoLancamento,
  type NomeDaAcaoDoLancamento,
  type OrdemDaListaDeLancamentos,
  type OrigemDoLancamento,
  type SituacaoDoFiltroFinanceiro,
  type TipoDeLancamento,
} from "@plugga/shared";

import { diaEmManaus, inicioDoDiaEmManaus } from "../compras/dias-uteis";

/**
 * Regras puras do Financeiro (PLU-336): quem alcança o quê, as transições de
 * etapa, o prazo e a tradução do filtro de Situação. Sem banco nem relógio
 * implícito: `agora` entra como parâmetro.
 */

// ---------------------------------------------------------------- acesso

export type PapelNoFinanceiro = {
  /** Vê e opera as saídas (`financeiro.pagar`). */
  saidas: boolean;
  /** Vê e opera as entradas (`financeiro.receber`). */
  entradas: boolean;
  /** Gerente do Financeiro, Admin ou Desenvolvedor: aprova. */
  gerente: boolean;
  /** Os tipos que a pessoa vê e não mexe. */
  soLe?: readonly TipoDeLancamento[];
};

/**
 * As origens que nascem pagas (ou recebidas) na Conciliação (PLU-339, C5). A saída delas não
 * passa pela aprovação F2: `pagoSemAprovacao` é a marca consultável disso.
 */
export const origensPagasSemAprovacao = ["tarifa_bancaria", "conciliacao"] as const;
export const pagoSemAprovacao = (l: { tipo: TipoDeLancamento; origem: string }): boolean =>
  l.tipo === "saida" && (origensPagasSemAprovacao as readonly string[]).includes(l.origem);

export function papelNoFinanceiro(acesso: Acesso | undefined): PapelNoFinanceiro {
  if (!acesso) return { saidas: false, entradas: false, gerente: false };
  const soLe = ([["saida", "financeiro.pagar"], ["entrada", "financeiro.receber"]] as const)
    .filter(([, tela]) => alcancaTela(acesso, tela) && !podeNoRecurso(acesso, tela, "editar")).map(([tipo]) => tipo);
  return {
    ...(soLe.length > 0 ? { soLe } : {}),
    saidas: alcancaTela(acesso, "financeiro.pagar"),
    entradas: alcancaTela(acesso, "financeiro.receber"),
    gerente: acesso.plataforma !== null || alcancaDepartamento(acesso, "financeiro", "gerente"),
  };
}

export const alcancaTipo = (papel: PapelNoFinanceiro, tipo: TipoDeLancamento): boolean =>
  tipo === "saida" ? papel.saidas : papel.entradas;

/** Além de ver, mexe: quem só lê o tipo não executa, edita nem classifica. */
export const operaTipo = (papel: PapelNoFinanceiro, tipo: TipoDeLancamento): boolean =>
  alcancaTipo(papel, tipo) && !papel.soLe?.includes(tipo);

/** Os tipos que a pessoa vê nos Lançamentos, já cruzados com o filtro Tipo. */
export function tiposVisiveis(papel: PapelNoFinanceiro, filtro: "todos" | TipoDeLancamento): TipoDeLancamento[] {
  const pedidos: TipoDeLancamento[] = filtro === "todos" ? ["saida", "entrada"] : [filtro];
  return pedidos.filter((tipo) => alcancaTipo(papel, tipo));
}

// ---------------------------------------------------------------- estado

// No lote, forma e banco vêm do lançamento travado e podem ainda não ter sido preenchidos.
export type AcaoParaPlanejar = AcaoDoLancamento | { acao: "registrar_pagamento"; forma: FormaDoLancamento | null; contaCorrenteId: string | null; pagoEm: string };

type PedidoDaConta = { numero: number; canceladoEm: Date | null; etapa: string; _count: { recebimentos: number } };

export type EstadoDoLancamento = {
  pedidoDeCompra?: PedidoDaConta | null;
  houveEstorno?: boolean;
  origem?: OrigemDoLancamento;
  pagoEm?: Date | null;
  tipo: TipoDeLancamento;
  etapa: EtapaDeLancamento;
  canceladoEm: Date | null;
  vencimento: Date;
  /** Quantas baixas a cobrança tem: ativas, registradas (com as estornadas), as que ainda se estornam e os recebimentos ativos. Sem ela, nenhuma. */
  contagemDeBaixas?: { ativas: number; registradas: number; estornaveis: number; recebimentos: number };
};

export const estaLiquidado = (etapa: EtapaDeLancamento): boolean => etapasLiquidadas.includes(etapa);

/** Em andamento: nem liquidado nem cancelado. É o que vence e o que se cancela. */
export const emAberto = (l: Pick<EstadoDoLancamento, "etapa" | "canceladoEm">): boolean =>
  l.canceladoEm === null && !estaLiquidado(l.etapa);

/** Dias de calendário de Manaus de `agora` até o vencimento (negativo = vencido). */
export function diasParaVencer(vencimento: Date, agora: Date): number {
  const hoje = inicioDoDiaEmManaus(diaEmManaus(agora)).getTime();
  const dia = inicioDoDiaEmManaus(diaEmManaus(vencimento)).getTime();
  return Math.round((dia - hoje) / 86_400_000);
}

export type Prazo = { situacao: "no_prazo" | "vence_hoje" | "vencido"; dias: number };

/** Nulo quando o lançamento não vence mais (liquidado ou cancelado). */
export function prazoDoLancamento(l: EstadoDoLancamento, agora: Date): Prazo | null {
  if (!emAberto(l)) return null;
  const dias = diasParaVencer(l.vencimento, agora);
  return { situacao: dias < 0 ? "vencido" : dias === 0 ? "vence_hoje" : "no_prazo", dias };
}

/**
 * Cobranças do cliente em aberto (já sem as liquidadas e as canceladas, que o banco filtra) e, entre
 * elas, as vencidas: vencimento antes do dia de hoje em Manaus. O `valor` de cada uma é o saldo; soma em
 * centavos inteiros, e volta com 2 casas.
 */
export function resumirCobrancasDoCliente(linhas: Array<{ valor: string; vencimento: Date }>, agora: Date): CobrancasDoCliente {
  const hoje = inicioDoDiaEmManaus(diaEmManaus(agora)).getTime();
  const vencidas = linhas.filter((l) => l.vencimento.getTime() < hoje);
  const total = (itens: Array<{ valor: string }>) => deCentavos(itens.reduce((soma, l) => soma + emCentavos(l.valor), 0));
  return {
    emAberto: { valor: total(linhas), quantidade: linhas.length },
    vencidas: { valor: total(vencidas), quantidade: vencidas.length },
  };
}

/** "Em cobrança": entrada enviada e vencida. Não é etapa. */
export const emCobranca = (l: EstadoDoLancamento, agora: Date): boolean =>
  l.tipo === "entrada" && l.etapa === "enviada" && l.canceladoEm === null && diasParaVencer(l.vencimento, agora) < 0;

export const colunaDoLancamento = (etapa: EtapaDeLancamento): ColunaDoQuadroFinanceiro => colunaDaEtapa[etapa];

/** A transferência entre contas (C6): TR-0012. */
export const codigoDaTransferencia = (numero: number): string => `TR-${String(numero).padStart(4, "0")}`;

/**
 * CP-0412 para saída e CR-0412 para entrada; o número é global por tipo. A perna de uma
 * transferência (C6) leva o número dela: "TR-0012 · saída" e "TR-0012 · entrada".
 */
export const codigoDoLancamento = (tipo: TipoDeLancamento, numero: number, origem?: string): string =>
  origem === "transferencia"
    ? `${codigoDaTransferencia(numero)} · ${tipo === "saida" ? "saída" : "entrada"}`
    : `${tipo === "saida" ? "CP" : "CR"}-${String(numero).padStart(4, "0")}`;

/**
 * A outra perna de uma transferência, vista de uma delas. O código sai do sentido oposto (é
 * sempre o outro tipo); o id é nulo quando o RLS esconde a outra perna (quem só tem Contas a
 * receber não lê a saída, e vice-versa).
 */
export function outraPernaDaTransferencia(
  perna: { id: string; tipo: TipoDeLancamento },
  numero: number,
  visiveis: readonly { id: string; tipo: TipoDeLancamento }[],
): { id: string | null; codigo: string } {
  const tipo: TipoDeLancamento = perna.tipo === "saida" ? "entrada" : "saida";
  return { id: visiveis.find((p) => p.id !== perna.id && p.tipo === tipo)?.id ?? null, codigo: codigoDoLancamento(tipo, numero, "transferencia") };
}

/** As pernas de uma transferência entre contas: não são receita nem despesa (fora dos cards e das ações). */
export const ehTransferencia = (l: { origem: string }): boolean => l.origem === "transferencia";

/**
 * "CP-0412", "cp 412", "TR-12" ou "412": o número que a busca procura, se houver. Com TR, só as
 * pernas das transferências; com CP ou CR, só fora delas.
 */
export function numeroDaBusca(busca: string): { tipo: TipoDeLancamento | null; numero: number; transferencia?: boolean } | null {
  const m = /^\s*(?:(cp|cr|tr)\s*-?\s*)?0*(\d{1,9})\s*$/i.exec(busca);
  if (!m) return null;
  const prefixo = m[1]?.toLowerCase();
  if (prefixo === "tr") return { tipo: null, numero: Number(m[2]), transferencia: true };
  return { tipo: prefixo === "cp" ? "saida" : prefixo === "cr" ? "entrada" : null, numero: Number(m[2]), ...(prefixo ? { transferencia: false } : {}) };
}

// ---------------------------------------------------------------- ações

/**
 * O que dos anexos importa para as transições (PLU-337). `boletoNovo`: o boleto atual
 * foi anexado depois do registro do boleto e da última correção de valor.
 */
export type AnexosAtuais = { comprovante: boolean; comprovanteId?: string; boleto: boolean; boletoNovo?: boolean };
export const SEM_ANEXOS: AnexosAtuais = { comprovante: false, boleto: false, boletoNovo: false };

export type Recusa = { codigo: "CONFLITO_ESTADO" | "REQUISICAO_INVALIDA"; mensagem: string; campo?: string };

/** O que se grava quando a receita ou a despesa é cancelada sem motivo (a recusa da despesa, na janela própria, leva o motivo digitado). */
export const MOTIVO_DA_RECEITA_CANCELADA_SEM_MOTIVO = "Cancelada sem motivo informado.";

/** O que a ação "registrar NF" diz da nota (PLU-361); o que falta (emissão, valor, modelo) a ficha completa com o lançamento. */
export type NfDaAcao = {
  numero: string;
  serie: string | null;
  chaveDeAcesso: string | null;
  emitidaEm: string | null;
  valor: string | null;
  modelo: "nfe" | "nfse" | "outra" | null;
};

export type Plano =
  | { tipo: "aprovar"; etapa: "aprovada" }
  | { tipo: "cancelar"; motivo: string }
  | { tipo: "corrigir_valor"; valor: string; motivo: string }
  | { tipo: "registrar_nf"; etapa: "nf_emitida"; nf: NfDaAcao }
  | { tipo: "registrar_boleto"; etapa: "boleto_gerado" }
  | { tipo: "registrar_envio"; etapa: "enviada"; canal: string }
  | { tipo: "registrar_cobranca"; canal: string; nota: string | null }
  | { tipo: "estornar_pagamento"; etapa: "aprovada"; motivo: string; pagamentoVisto: string }
  | { tipo: "registrar_pagamento"; etapa: "paga"; forma: FormaDoLancamento; contaCorrenteId: string; pagoEm: string }
  | { tipo: "registrar_recebimento"; contaCorrenteId: string; recebidoEm: string; valor: string; diferenca?: DiferencaDoRecebimento; saldoEsperado?: string }
  | { tipo: "corrigir_recebimento"; valor: string; motivo: string; baixaId?: string; diferenca?: DiferencaDaCorrecao; saldoEsperado?: string }
  | { tipo: "quitar_restante"; diferenca: Extract<AcaoDoLancamento, { acao: "quitar_restante" }>["diferenca"]; saldoEsperado: string }
  | { tipo: "estornar_baixa"; baixaId: string; motivo: string };

const conflito = (mensagem: string, campo?: string): Recusa => ({ codigo: "CONFLITO_ESTADO", mensagem, ...(campo ? { campo } : {}) });
const soEntrada = (l: EstadoDoLancamento) => (l.tipo === "entrada" ? null : conflito("Só a cobrança tem esta etapa."));
const etapaExigida = (l: EstadoDoLancamento, etapas: EtapaDeLancamento[], mensagem: string) => (etapas.includes(l.etapa) ? null : conflito(mensagem));

export const podeEstornarPagamento = (papel: PapelNoFinanceiro): boolean => papel.gerente && operaTipo(papel, "saida");

export function problemaDoEstorno(l: EstadoDoLancamento): Recusa | null {
  if (l.canceladoEm !== null) return conflito("O lançamento está cancelado.");
  if (l.tipo !== "saida") return conflito("Só se estorna o pagamento de uma despesa.");
  if (l.origem === "transferencia") return conflito("Transferência entre contas não se estorna aqui.");
  if (l.origem && pagoSemAprovacao({ tipo: l.tipo, origem: l.origem })) return conflito("Esta despesa nasceu paga pelo extrato e não pode ser reaberta.");
  if (l.etapa === "conciliada") return conflito("Desfaça a conciliação antes de estornar o pagamento.");
  if (l.etapa !== "paga") return conflito("Esta despesa não está paga. Atualize a página.");
  if (l.pagoEm === null) return conflito("O registro do pagamento está incompleto.");
  return null;
}

/** Se já houve entrega, a dívida pode continuar mesmo com o pedido cancelado. */
export function regraDaContaDoPedido(l: EstadoDoLancamento) {
  if (l.origem !== "pedido_de_compra") return null;
  const p = l.pedidoDeCompra;
  const entregue = p && (p.etapa === "concluido" || p._count.recebimentos > 0);
  const cancelarSemEntrega = Boolean(p?.canceladoEm && !entregue);
  const podeCancelar = l.etapa === "aprovada" && (cancelarSemEntrega || (entregue && l.houveEstorno));
  const qual = p ? `do pedido PC-${String(p.numero).padStart(4, "0")}` : "de um pedido de compra";
  return {
    pagamentoBloqueado: !p || cancelarSemEntrega,
    recusaDoCancelamento: podeCancelar ? null : entregue
      ? "Só é possível cancelar esta conta após estornar o pagamento."
      : `Esta conta é ${qual}: cancele o pedido em Compras, e a conta é cancelada junto.`,
  };
}

/**
 * O que a ação faz sobre o estado, ou por que não pode. Não olha o acesso. `agora`
 * decide os dias que não podem ser futuros (pagamento e recebimento, em Manaus).
 */
export function planejarAcao(l: EstadoDoLancamento, acao: AcaoParaPlanejar, anexos: AnexosAtuais, agora: Date): Plano | Recusa {
  if (l.canceladoEm !== null) return conflito("O lançamento está cancelado.");
  const hoje = diaEmManaus(agora);
  switch (acao.acao) {
    case "aprovar":
      if (l.tipo !== "saida") return conflito("Só conta a pagar é aprovada.");
      if (l.etapa !== "aberta") return conflito("A conta já foi aprovada.");
      return { tipo: "aprovar", etapa: "aprovada" };
    case "cancelar":
    case "recusar": {
      // Recusar é da despesa: faz o mesmo que cancelá-la, mas o motivo é obrigatório (travado aqui e no contrato; a janela "Recusar despesa" o pede).
      if (acao.acao === "recusar" && l.tipo !== "saida") return conflito("Só conta a pagar se recusa.");
      if (estaLiquidado(l.etapa)) return conflito(l.tipo === "saida" ? "Conta já paga não se cancela." : "Cobrança já recebida não se cancela.");
      if ((l.contagemDeBaixas?.ativas ?? 0) > 0) {
        return conflito((l.contagemDeBaixas?.recebimentos ?? 0) > 0
          ? "Esta cobrança já recebeu uma parte: estorne o recebimento antes de cancelar."
          : "Esta cobrança tem um desconto ou imposto retido: estorne antes de cancelar.");
      }
      // Recusar é decidir antes de aprovar. Se outra pessoa (ou outra aba) já aprovou, avisa em vez de cancelar por baixo; cancelar a aprovada é da gerência.
      if (acao.acao === "recusar" && l.etapa !== "aberta") return conflito("Esta despesa já foi aprovada: atualize a página antes de decidir.");
      const motivo = acao.motivo?.trim();
      if (acao.acao === "recusar" && !motivo) return { codigo: "REQUISICAO_INVALIDA", mensagem: "Informe o motivo da recusa.", campo: "motivo" };
      const regra = regraDaContaDoPedido(l);
      if (regra?.recusaDoCancelamento) return conflito(regra.recusaDoCancelamento);
      if (regra && !motivo) return { codigo: "REQUISICAO_INVALIDA", mensagem: "Informe o motivo do cancelamento.", campo: "motivo" };
      return { tipo: "cancelar", motivo: motivo || MOTIVO_DA_RECEITA_CANCELADA_SEM_MOTIVO };
    }
    case "corrigir_valor":
      // O liquidado e ainda não conciliado se corrige (o "Valor diferente" da Conciliação: juros,
      // multa ou desconto). Depois de conciliado, o par com o extrato vem antes: desfaz primeiro.
      if (l.etapa === "conciliada") return conflito("Depois de conciliado, o valor não se corrige: desfaça a conciliação primeiro.");
      // Na cobrança recebida (ou com o recebimento escolhido) corrige-se o que entrou; o que a diferença é, a regra das baixas decide.
      if (l.tipo === "entrada" && (acao.baixaId !== undefined || l.etapa === "recebida")) {
        return {
          tipo: "corrigir_recebimento", valor: acao.valor, motivo: acao.motivo,
          ...(acao.baixaId === undefined ? {} : { baixaId: acao.baixaId }), ...(acao.diferenca === undefined ? {} : { diferenca: acao.diferenca }),
          ...(acao.saldoEsperado === undefined ? {} : { saldoEsperado: acao.saldoEsperado }),
        };
      }
      if (acao.baixaId !== undefined || acao.diferenca !== undefined) {
        return { codigo: "REQUISICAO_INVALIDA", mensagem: "A diferença só existe na correção de um recebimento.", campo: "diferenca" };
      }
      // Decisão (a) do Coordenador: depois do boleto, o boleto com o valor antigo não
      // serve; corrigir exige anexar o boleto novo antes (o antigo fica substituído).
      if (l.tipo === "entrada" && (l.etapa === "boleto_gerado" || l.etapa === "enviada") && !anexos.boletoNovo) {
        return conflito("Anexe o boleto com o valor novo antes de corrigir.", "boleto");
      }
      return { tipo: "corrigir_valor", valor: acao.valor, motivo: acao.motivo };
    case "registrar_nf":
      return soEntrada(l) ?? etapaExigida(l, ["gerada"], "A NF é registrada na cobrança gerada.") ?? {
        tipo: "registrar_nf",
        etapa: "nf_emitida",
        nf: { numero: acao.numero, serie: acao.serie ?? null, chaveDeAcesso: acao.chaveDeAcesso ?? null, emitidaEm: acao.emitidaEm ?? null, valor: acao.valor ?? null, modelo: acao.modelo ?? null },
      };
    case "registrar_boleto":
      return soEntrada(l) ?? etapaExigida(l, ["nf_emitida"], "O boleto vem depois da NF.")
        ?? (anexos.boleto ? { tipo: "registrar_boleto", etapa: "boleto_gerado" } : conflito("Anexe o boleto antes de registrá-lo.", "boleto"));
    case "registrar_envio":
      return soEntrada(l) ?? etapaExigida(l, ["boleto_gerado"], "A cobrança é enviada depois do boleto.") ?? { tipo: "registrar_envio", etapa: "enviada", canal: acao.canal };
    case "registrar_cobranca":
      return soEntrada(l) ?? etapaExigida(l, ["enviada"], "Cobrança registra-se na cobrança enviada.") ?? { tipo: "registrar_cobranca", canal: acao.canal, nota: acao.nota ?? null };
    case "estornar_pagamento": {
      const problema = problemaDoEstorno(l);
      if (problema) return problema;
      if (!acao.motivo.trim()) return { codigo: "REQUISICAO_INVALIDA", mensagem: "Informe o motivo do estorno.", campo: "motivo" };
      return { tipo: "estornar_pagamento", etapa: "aprovada", motivo: acao.motivo.trim(), pagamentoVisto: acao.pagamentoVisto };
    }
    case "registrar_pagamento":
      if (l.tipo !== "saida") return conflito("Só conta a pagar é paga.");
      if (l.etapa !== "aprovada") return conflito(l.etapa === "aberta" ? "A conta precisa ser aprovada antes de paga." : "A conta já foi paga.");
      if (regraDaContaDoPedido(l)?.pagamentoBloqueado) return conflito(l.pedidoDeCompra
        ? "O pedido foi cancelado sem entrega. Peça à gerência do Financeiro que cancele a conta."
        : "Não foi possível conferir o pedido desta conta. Atualize a página.");
      if (!acao.forma || !acao.contaCorrenteId) return conflito("Complete a forma e a conta do pagamento no lançamento.");
      if (acao.pagoEm > hoje) return { codigo: "REQUISICAO_INVALIDA", mensagem: "O dia do pagamento não pode ser futuro.", campo: "pagoEm" };
      if (!anexos.comprovante) return conflito("Anexe o comprovante antes de pagar.", "comprovante");
      return { tipo: "registrar_pagamento", etapa: "paga", forma: acao.forma, contaCorrenteId: acao.contaCorrenteId, pagoEm: acao.pagoEm };
    case "registrar_recebimento":
      // A que já teve baixa (nasceu recebida em parte, ou foi reaberta por um estorno) recebe em qualquer etapa em aberto.
      if (l.tipo === "entrada" && estaLiquidado(l.etapa)) return conflito("A cobrança já foi recebida.");
      return soEntrada(l) ?? ((l.contagemDeBaixas?.registradas ?? 0) > 0 ? null : etapaExigida(l, ["boleto_gerado", "enviada"], "A cobrança recebe-se depois do boleto."))
        ?? (acao.recebidoEm > hoje
          ? { codigo: "REQUISICAO_INVALIDA", mensagem: "O dia do recebimento não pode ser futuro.", campo: "recebidoEm" }
          : {
              tipo: "registrar_recebimento", contaCorrenteId: acao.contaCorrenteId, recebidoEm: acao.recebidoEm, valor: acao.valor,
              ...(acao.diferenca === undefined ? {} : { diferenca: acao.diferenca }), ...(acao.saldoEsperado === undefined ? {} : { saldoEsperado: acao.saldoEsperado }),
            });
    case "quitar_restante":
      // Perdoar o resto é de quem já recebeu uma parte; sem dinheiro nenhum, a cobrança se cancela.
      if (l.tipo === "entrada" && estaLiquidado(l.etapa)) return conflito("A cobrança já foi recebida.");
      return soEntrada(l) ?? ((l.contagemDeBaixas?.recebimentos ?? 0) > 0
        ? { tipo: "quitar_restante", diferenca: acao.diferenca, saldoEsperado: acao.saldoEsperado }
        : conflito((l.contagemDeBaixas?.ativas ?? 0) > 0
          ? "Esta cobrança não tem recebimento: estorne o desconto ou o imposto retido e cancele."
          : "Esta cobrança não tem recebimento: para desistir dela, cancele."));
    case "estornar_baixa":
      return soEntrada(l) ?? ((l.contagemDeBaixas?.estornaveis ?? 0) > 0
        ? { tipo: "estornar_baixa", baixaId: acao.baixaId, motivo: acao.motivo }
        : conflito((l.contagemDeBaixas?.ativas ?? 0) > 0 ? "O recebimento está conciliado com o extrato: desfaça a conciliação primeiro." : "Esta cobrança não tem recebimento a estornar."));
  }
}

/** O comprovante que sobe para pagar ou receber não entra na conta já liquidada: trocaria o de quem pagou. */
export function problemaDoComprovanteDaBaixa(etapa: EtapaDeLancamento, paraBaixa: "pagamento" | "recebimento"): Recusa | null {
  if (!estaLiquidado(etapa)) return null;
  return { codigo: "CONFLITO_ESTADO", mensagem: `${paraBaixa === "pagamento" ? "A conta já foi paga" : "A cobrança já foi recebida"}. O comprovante não foi enviado.` };
}

/**
 * Acesso por ação. Aprovar é da Gerente do Financeiro (F2). Cancelar ou corrigir o
 * valor da saída já aprovada também, porque mexe numa aprovação dela; corrigir o valor
 * do que já foi pago ou recebido também, nos dois tipos, e estornar uma baixa. O resto basta alcançar o tipo
 * (pagar e receber são de qualquer membro).
 */
export function podeExecutar(papel: PapelNoFinanceiro, l: Pick<EstadoDoLancamento, "tipo" | "etapa">, acao: NomeDaAcaoDoLancamento): boolean {
  if (!operaTipo(papel, l.tipo)) return false;
  switch (acao) {
    case "aprovar":
    case "estornar_baixa":
      return papel.gerente;
    case "estornar_pagamento":
      return l.tipo === "saida" && podeEstornarPagamento(papel);
    case "cancelar":
    case "recusar":
      return l.tipo === "saida" && l.etapa !== "aberta" ? papel.gerente : true;
    case "corrigir_valor":
      return (l.tipo === "saida" && l.etapa !== "aberta") || estaLiquidado(l.etapa) ? papel.gerente : true;
    default:
      return true;
  }
}

/** Um exemplo válido de cada ação, para perguntar ao `planejarAcao` se cabe agora. */
function exemploDe(acao: NomeDaAcaoDoLancamento, agora: Date): AcaoDoLancamento {
  const ontem = diaEmManaus(new Date(agora.getTime() - 86_400_000));
  const id = "00000000-0000-0000-0000-000000000000";
  switch (acao) {
    case "cancelar":
    case "recusar": return { acao, motivo: "x" };
    case "corrigir_valor": return { acao, valor: "1.00", motivo: "x" };
    case "registrar_nf": return { acao, numero: "1" };
    case "registrar_envio": return { acao, canal: "x" };
    case "registrar_cobranca": return { acao, canal: "x", nota: null };
    case "registrar_pagamento": return { acao, forma: "pix", contaCorrenteId: id, pagoEm: ontem };
    case "registrar_recebimento": return { acao, contaCorrenteId: id, recebidoEm: ontem, valor: "1.00" };
    case "quitar_restante": return { acao, diferenca: { tipo: "desconto", motivo: "x" }, saldoEsperado: "1.00" };
    case "estornar_pagamento": return { acao, pagamentoVisto: "x", motivo: "x" };
    case "estornar_baixa": return { acao, baixaId: id, motivo: "x" };
    default: return { acao } as AcaoDoLancamento;
  }
}

/**
 * O que a pessoa pode disparar agora: estado certo e acesso. Alimenta `acoesPermitidas`.
 * O pagamento aparece mesmo sem o comprovante anexado: a tela o habilita depois do anexo.
 */
export function acoesPermitidas(l: EstadoDoLancamento, papel: PapelNoFinanceiro, anexos: AnexosAtuais, agora: Date): NomeDaAcaoDoLancamento[] {
  const comTudo = { comprovante: true, boleto: true, boletoNovo: true };
  return acoesDoLancamento.filter((acao) => {
    if (!podeExecutar(papel, l, acao)) return false;
    // O que só depende de um anexo aparece mesmo sem ele: a tela habilita depois do anexo.
    const dependeDeAnexo = acao === "registrar_pagamento" || acao === "registrar_boleto" || acao === "corrigir_valor";
    const plano = planejarAcao(l, exemploDe(acao, agora), dependeDeAnexo ? comTudo : anexos, agora);
    return !("codigo" in plano);
  });
}

/** O painel "O que falta", na ordem do fluxo. */
export function pendenciasDoLancamento(
  l: EstadoDoLancamento & { categoriaId?: string | null },
  anexos: AnexosAtuais,
): { texto: string; feito: boolean; opcional?: boolean }[] {
  const passou = (etapas: readonly EtapaDeLancamento[]) => etapas.includes(l.etapa);
  if (l.tipo === "saida") {
    return [
      // A despesa pode nascer sem categoria (CC14): a classificação entra no painel, sem travar o fluxo.
      ...(l.categoriaId === null ? [{ texto: "Classificar a categoria", feito: false }] : []),
      { texto: "Aprovar", feito: passou(["aprovada", "paga", "conciliada"]) },
      { texto: "Anexar o comprovante", feito: anexos.comprovante },
      { texto: "Registrar o pagamento", feito: passou(["paga", "conciliada"]) },
      { texto: "Conciliar com o extrato", feito: l.etapa === "conciliada" },
    ];
  }
  return [
    { texto: "Emitir a NF", feito: passou(["nf_emitida", "boleto_gerado", "enviada", "recebida", "conciliada"]) },
    { texto: "Gerar o boleto", feito: passou(["boleto_gerado", "enviada", "recebida", "conciliada"]) },
    { texto: "Enviar ao cliente", feito: passou(["enviada", "recebida", "conciliada"]) },
    { texto: "Anexar o comprovante do recebimento", feito: anexos.comprovante, opcional: true },
    { texto: "Registrar o recebimento", feito: passou(["recebida", "conciliada"]) },
    { texto: "Conciliar com o extrato", feito: l.etapa === "conciliada" },
  ];
}

/** Editar vale antes de liquidar e fora do cancelado, para quem alcança o tipo. */
export const podeEditar = (l: EstadoDoLancamento, papel: PapelNoFinanceiro): boolean => operaTipo(papel, l.tipo) && emAberto(l);

/**
 * O que a aprovação da Gerente cobre (F2): para quem e de onde sai o dinheiro, e
 * quando. Na saída já aprovada, só ela muda esses campos; senão a aprovação seria
 * contornável por uma edição antes de pagar.
 */
export const camposDaAprovacao = ["fornecedorId", "contaCorrenteId", "forma", "vencimento"] as const;

export type ProblemaDaEdicao = { codigo: "CONFLITO_ESTADO" | "REQUISICAO_INVALIDA" | "ACESSO_NEGADO"; mensagem: string; campo?: string };

/**
 * O projeto (centro de custo) muda em qualquer etapa, inclusive já pago ou recebido (B3, PLU-362), menos no cancelado;
 * na conta da compra ele vem do pedido e na transferência entre contas não existe.
 */
export const podeEditarProjeto = (l: EstadoDoLancamento & { origem: OrigemDoLancamento }, papel: PapelNoFinanceiro): boolean =>
  operaTipo(papel, l.tipo) && l.canceladoEm === null && l.origem !== "pedido_de_compra" && l.origem !== "transferencia";

/** Por que a edição não pode, ou nulo. `campos` são os nomes dos campos enviados. */
export function problemaDaEdicao(
  l: EstadoDoLancamento & { origem: OrigemDoLancamento },
  campos: readonly string[],
  papel: PapelNoFinanceiro,
): ProblemaDaEdicao | null {
  const comProjeto = campos.includes("projetoId");
  if (comProjeto) {
    if (l.canceladoEm !== null) return { codigo: "CONFLITO_ESTADO", mensagem: "Lançamento cancelado não muda de projeto.", campo: "projetoId" };
    if (l.origem === "pedido_de_compra") return { codigo: "REQUISICAO_INVALIDA", mensagem: "O projeto desta conta vem do pedido de compra e não muda aqui.", campo: "projetoId" };
    if (l.origem === "transferencia") return { codigo: "REQUISICAO_INVALIDA", mensagem: "Transferência entre contas não tem projeto.", campo: "projetoId" };
  }
  // Já pago ou recebido, só o projeto se muda.
  const soProjeto = comProjeto && campos.length === 1;
  if (!podeEditar(l, papel) && !(soProjeto && podeEditarProjeto(l, papel))) {
    return { codigo: "CONFLITO_ESTADO", mensagem: comProjeto ? "Depois de pago ou recebido, só o projeto muda." : "Lançamento pago, recebido ou cancelado não se edita." };
  }
  if (campos.includes("fornecedorId") && l.tipo !== "saida") {
    return { codigo: "REQUISICAO_INVALIDA", mensagem: "Cobrança não tem fornecedor.", campo: "fornecedorId" };
  }
  // Na conta que nasceu do pedido, o fornecedor é o da cotação aprovada.
  if (campos.includes("fornecedorId") && l.origem === "pedido_de_compra") {
    return { codigo: "REQUISICAO_INVALIDA", mensagem: "O fornecedor vem da cotação aprovada do pedido de compra.", campo: "fornecedorId" };
  }
  if (l.tipo === "saida" && l.etapa === "aprovada" && !papel.gerente && campos.some((c) => (camposDaAprovacao as readonly string[]).includes(c))) {
    return { codigo: "ACESSO_NEGADO", mensagem: "Na conta aprovada, só a Gerente do Financeiro muda fornecedor, conta, forma ou vencimento." };
  }
  return null;
}

// ---------------------------------------------------------------- filtro de Situação

/**
 * Condição de cada id do filtro de Situação, em termos neutros para o
 * repositório traduzir: tipos, etapas e vencido. `cancelado` é o único que
 * mostra cancelados; os demais excluem.
 */
export type CondicaoDaSituacao = {
  tipos?: TipoDeLancamento[];
  etapas?: EtapaDeLancamento[];
  /** true: só em aberto e vencido antes de hoje. */
  vencido?: boolean;
  /** true: só em aberto. */
  emAberto?: boolean;
  /** true: só as pernas das transferências entre contas (C6). */
  transferencias?: boolean;
  cancelado: boolean;
};

export function condicaoDaSituacao(situacao: SituacaoDoFiltroFinanceiro | undefined): CondicaoDaSituacao {
  switch (situacao) {
    case undefined:
      return { cancelado: false };
    case "pagar":
      return { tipos: ["saida"], emAberto: true, cancelado: false };
    case "pagar-aberto":
      return { tipos: ["saida"], etapas: ["aberta"], cancelado: false };
    case "pagar-aprovado":
      return { tipos: ["saida"], etapas: ["aprovada"], cancelado: false };
    case "pagar-vencido":
      return { tipos: ["saida"], vencido: true, cancelado: false };
    case "receber":
      return { tipos: ["entrada"], emAberto: true, cancelado: false };
    case "receber-gerado":
      return { tipos: ["entrada"], etapas: ["gerada", "nf_emitida", "boleto_gerado"], cancelado: false };
    case "receber-cobranca":
      return { tipos: ["entrada"], etapas: ["enviada"], cancelado: false };
    case "receber-vencido":
      return { tipos: ["entrada"], vencido: true, cancelado: false };
    case "concluido":
      return { etapas: ["paga", "recebida", "conciliada"], cancelado: false };
    case "pago":
      return { tipos: ["saida"], etapas: ["paga"], cancelado: false };
    case "recebido":
      return { tipos: ["entrada"], etapas: ["recebida"], cancelado: false };
    case "conciliado":
      return { etapas: ["conciliada"], cancelado: false };
    case "vencidos":
      return { vencido: true, cancelado: false };
    case "cancelado":
      return { cancelado: true };
    case "transferencias":
      return { transferencias: true, cancelado: false };
  }
}

/** Etapas em aberto (nem liquidadas): o que vence. */
export const etapasEmAberto: EtapaDeLancamento[] = ["aberta", "aprovada", "gerada", "nf_emitida", "boleto_gerado", "enviada"];

/** Último dia do mês de `agora` em Manaus, "aaaa-mm-dd". */
export function fimDoMesEmManaus(agora: Date): string {
  const [ano, mes] = diaEmManaus(agora).split("-").map(Number) as [number, number];
  const ultimo = new Date(Date.UTC(ano, mes, 0)).getUTCDate();
  return `${ano}-${String(mes).padStart(2, "0")}-${String(ultimo).padStart(2, "0")}`;
}

/** Primeiro dia do mês de `agora` em Manaus, "aaaa-mm-dd". */
export const inicioDoMesEmManaus = (agora: Date): string => `${diaEmManaus(agora).slice(0, 7)}-01`;

// ---------------------------------------------------------------- caixa dia a dia (Visão geral)

/** Um dia somado: o valor em aberto que vence nele (`dia` "aaaa-mm-dd"), por tipo. */
export type VencimentoSomado = { tipo: TipoDeLancamento; dia: string; valor: string };

const emCentavos = (valor: string): number => {
  const negativo = valor.trim().startsWith("-");
  const [inteiro = "0", fracao = "0"] = valor.trim().replace("-", "").split(".");
  const total = Number(inteiro) * 100 + Number(fracao.padEnd(2, "0").slice(0, 2));
  return negativo ? -total : total;
};
const deCentavos = (total: number): string => `${total < 0 ? "-" : ""}${Math.trunc(Math.abs(total) / 100)}.${String(Math.abs(total) % 100).padStart(2, "0")}`;

/** Os dias de `de` a `ate`, inclusive, "aaaa-mm-dd". */
export function diasEntre(de: string, ate: string): string[] {
  const [ano, mes, d] = de.split("-").map(Number) as [number, number, number];
  const dias: string[] = [];
  for (let n = 0; ; n += 1) {
    const data = new Date(Date.UTC(ano, mes - 1, d + n)).toISOString().slice(0, 10);
    if (data > ate) return dias;
    dias.push(data);
  }
}

/**
 * Monta o "Caixa dia a dia": um ponto para os vencidos (antes de `hoje`), um para `hoje` e um por dia até `ate`.
 * O saldo de cada ponto é `saldoHoje` mais as entradas menos as saídas até ele (os vencidos entram no primeiro);
 * só existe para quem alcança os dois tipos, e o último ponto fecha igual ao saldo projetado do resumo.
 */
export function montarCaixaDiaADia(
  somas: readonly VencimentoSomado[],
  { hoje, ate, saldoHoje, saidas, entradas }: { hoje: string; ate: string; saldoHoje: string | null; saidas: boolean; entradas: boolean },
): { dias: { dia: string | null; entradas: string | null; saidas: string | null; saldo: string | null }[] } {
  const pontos: (string | null)[] = [null, ...diasEntre(hoje, ate)];
  const total = (tipo: TipoDeLancamento, ponto: string | null) =>
    somas.filter((s) => s.tipo === tipo && (ponto === null ? s.dia < hoje : s.dia === ponto)).reduce((t, s) => t + emCentavos(s.valor), 0);
  let saldo = saldoHoje === null ? 0 : emCentavos(saldoHoje);
  return {
    dias: pontos.map((ponto) => {
      const entrou = entradas ? total("entrada", ponto) : 0;
      const saiu = saidas ? total("saida", ponto) : 0;
      saldo += entrou - saiu;
      return {
        dia: ponto,
        entradas: entradas ? deCentavos(entrou) : null,
        saidas: saidas ? deCentavos(saiu) : null,
        saldo: entradas && saidas ? deCentavos(saldo) : null,
      };
    }),
  };
}

// ---------------------------------------------------------------- lançamento que nasce já pago (Novo lançamento)

export type PlanoDaCriacao = { jaLiquidado: boolean } | { codigo: "ACESSO_NEGADO" | "REQUISICAO_INVALIDA"; mensagem: string; campo?: string };

/**
 * O "Pago" do Novo lançamento (decisão do André, 21/12/2026): na despesa, cria e já registra o pagamento de hoje, com o comprovante
 * no mesmo envio e só para quem aprova e paga (a Gerente do Financeiro); na receita, é o recebimento total de hoje, com a mesma
 * permissão do registro de recebimento e a conta onde entrou. "Pendente" não pede nada. Vale na API, não só na tela.
 */
export function planejarCriacao(
  tipo: TipoDeLancamento,
  papel: PapelNoFinanceiro,
  c: { status?: "pendente" | "pago" | undefined; temComprovante: boolean; contaCorrenteId?: string | null | undefined },
): PlanoDaCriacao {
  if (c.status !== "pago") return { jaLiquidado: false };
  if (tipo === "saida") {
    if (!papel.saidas || !papel.gerente) return { codigo: "ACESSO_NEGADO", mensagem: "Só a Gerente do Financeiro cria a despesa já paga: ela aprova e paga." };
    if (!c.temComprovante) return { codigo: "REQUISICAO_INVALIDA", mensagem: "Anexe o comprovante: sem ele a despesa não nasce paga.", campo: "arquivo" };
    return { jaLiquidado: true };
  }
  if (!podeExecutar(papel, { tipo: "entrada", etapa: "enviada" }, "registrar_recebimento")) return { codigo: "ACESSO_NEGADO", mensagem: "Registrar o recebimento é de quem tem a tela Contas a receber." };
  if (!c.contaCorrenteId) return { codigo: "REQUISICAO_INVALIDA", mensagem: "Escolha o banco onde o dinheiro entrou.", campo: "contaCorrenteId" };
  return { jaLiquidado: true };
}

// ---------------------------------------------------------------- lista: coluna do quadro, ordem por status e motivos de recusa

/**
 * A coluna do Quadro de Lançamentos (Figma 02C) em que o lançamento cai: a despesa na etapa aberta espera a Gerente; o que está em aberto
 * é a despesa aprovada e a receita de qualquer etapa antes do recebimento; pago é o pago ou recebido ainda não conciliado. O cancelado e a
 * transferência entre contas não entram no quadro. O mesmo recorte, em SQL, é `ondeDaColunaDoQuadro` (prisma-financeiro.repository).
 */
export function colunaDoQuadroDeLancamentos(l: { tipo: TipoDeLancamento; etapa: EtapaDeLancamento }): ColunaDoQuadroDeLancamentos {
  if (l.etapa === "conciliada") return "conciliado";
  if (l.etapa === "paga" || l.etapa === "recebida") return "pago";
  if (l.tipo === "saida") return l.etapa === "aberta" ? "para_aprovar" : "em_aberto";
  return "em_aberto";
}

/**
 * O Status que a lista mostra na linha, na ordem em que a coluna ordena (crescente): em atraso, para aprovar, pendente (o resto do
 * aberto), pago ou recebido, conciliado e cancelado. O cancelado vem por último qualquer que seja a etapa em que parou.
 */
export type StatusDaLinha = "atraso" | "para_aprovar" | "pendente" | "pago" | "conciliado" | "cancelado";
export const statusDaLinhaEmOrdem: readonly StatusDaLinha[] = ["atraso", "para_aprovar", "pendente", "pago", "conciliado", "cancelado"];

export function statusDaLinha(l: EstadoDoLancamento, agora: Date): StatusDaLinha {
  if (l.canceladoEm !== null) return "cancelado";
  if (l.etapa === "conciliada") return "conciliado";
  if (estaLiquidado(l.etapa)) return "pago";
  if (diasParaVencer(l.vencimento, agora) < 0) return "atraso";
  return l.tipo === "saida" && l.etapa === "aberta" ? "para_aprovar" : "pendente";
}

/** O que a ordenação em memória precisa de cada lançamento do filtro (o `valor` com 2 casas, como a API o devolve). */
export type LinhaParaOrdenar = EstadoDoLancamento & { id: string; createdAt: Date; valor: string; favorecido: string; responsavel: string | null };

const comparaNomes = new Intl.Collator("pt-BR", { sensitivity: "base", numeric: true }).compare;
const comparaNumeros = (a: number, b: number) => (a < b ? -1 : a > b ? 1 : 0);

/**
 * Os ids na ordem pedida pelo cabeçalho da coluna. `lancamento` ordena pelo texto que a linha mostra em cima (a descrição da despesa, o cliente da receita ou a outra conta da
 * transferência); `valor`, pelo valor do lançamento (sempre positivo: a lista é que mostra o sinal); `status`, pela ordem de
 * `statusDaLinhaEmOrdem`; `responsavel`, pelo nome, e quem não tem responsável fica sempre no fim. O desempate é estável e não depende
 * da direção: vencimento, criação e id.
 */
export function ordenarLancamentos(linhas: readonly LinhaParaOrdenar[], ordem: OrdemDaListaDeLancamentos, direcao: "asc" | "desc", agora: Date): string[] {
  const sentido = direcao === "desc" ? -1 : 1;
  const comparar = (a: LinhaParaOrdenar, b: LinhaParaOrdenar): number => {
    let principal = 0;
    switch (ordem) {
      case "lancamento":
        principal = sentido * comparaNomes(a.favorecido, b.favorecido);
        break;
      case "vencimento":
        principal = sentido * comparaNumeros(a.vencimento.getTime(), b.vencimento.getTime());
        break;
      case "valor":
        principal = sentido * comparaNumeros(emCentavos(a.valor), emCentavos(b.valor));
        break;
      case "status":
        principal = sentido * comparaNumeros(statusDaLinhaEmOrdem.indexOf(statusDaLinha(a, agora)), statusDaLinhaEmOrdem.indexOf(statusDaLinha(b, agora)));
        break;
      case "responsavel":
        if (a.responsavel === null || b.responsavel === null) principal = a.responsavel === b.responsavel ? 0 : a.responsavel === null ? 1 : -1;
        else principal = sentido * comparaNomes(a.responsavel, b.responsavel);
        break;
    }
    return principal
      || comparaNumeros(a.vencimento.getTime(), b.vencimento.getTime())
      || comparaNumeros(a.createdAt.getTime(), b.createdAt.getTime())
      || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
  };
  return [...linhas].sort(comparar).map((l) => l.id);
}

/** O motivo sem diferença de maiúscula, acento ou espaço sobrando: a chave para não repetir "Fatura duplicada" e "fatura  duplicada ". */
export const chaveDoMotivo = (motivo: string): string =>
  motivo.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase().replace(/\s+/g, " ").trim();

export const LIMITE_DE_MOTIVOS_DE_RECUSA = 30;

/**
 * Os motivos de recusa para a lista da janela "Recusar despesa": recebe os textos do mais recente ao mais antigo e devolve até 30, sem
 * repetição (a grafia que vale é a do uso mais recente) e sem o texto padrão da receita cancelada sem motivo.
 */
export function motivosDeRecusaDistintos(textos: readonly (string | null)[], limite: number = LIMITE_DE_MOTIVOS_DE_RECUSA): string[] {
  const vistos = new Set<string>([chaveDoMotivo(MOTIVO_DA_RECEITA_CANCELADA_SEM_MOTIVO)]);
  const motivos: string[] = [];
  for (const texto of textos) {
    const limpo = texto?.replace(/\s+/g, " ").trim();
    if (!limpo) continue;
    const chave = chaveDoMotivo(limpo);
    if (vistos.has(chave)) continue;
    vistos.add(chave);
    motivos.push(limpo);
    if (motivos.length >= limite) break;
  }
  return motivos;
}
