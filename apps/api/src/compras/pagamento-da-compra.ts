import type { Prisma } from "@prisma/client";
import type { AcaoDoPedido, ContaAPagarDoPedido, NomeDaAcaoDoPedido } from "@plugga/shared";
import { AcessoNegado, EstadoInvalido } from "../common/errors/dominio";
import type { AuthPrincipal } from "../core/auth/auth.types";
import { papelNoFinanceiro } from "../financeiro/financeiro.rules";
import type { PrismaFinanceiroRepository } from "../financeiro/prisma-financeiro.repository";
import { papelEmCompras, podeExecutar } from "./compras.rules";
import type { LinhaDoDetalhe } from "./compras.mapeamento";
import { diaEmManaus } from "./dias-uteis";

type Tx = Prisma.TransactionClient;
type Pedido = { id: string; companyId: string };
type Pagamento = Extract<AcaoDoPedido, { acao: "registrar_pagamento" | "seguir_para_retirada" }>;

export function situacaoFinanceira(pedido: { etapa: string; origemAtendimento: string | null; baixaConfirmadaEm: Date | null; _count?: { recebimentos: number }; recebimentos?: unknown[] }, conta: ContaAPagarDoPedido | null, acoes: NomeDaAcaoDoPedido[], temBanco: boolean) {
  const paga = conta && !conta.cancelado && (conta.etapa === "paga" || conta.etapa === "conciliada");
  const pendente = pedido.origemAtendimento === "aquisicao" && ["retirada", "concluido"].includes(pedido.etapa) && !paga;
  const parcial = (pedido._count?.recebimentos ?? pedido.recebimentos?.length ?? 0) > 0;
  return {
    ...(conta?.cancelado && { contaCancelada: true }),
    pagamentoPendente: pendente,
    acoesPermitidas: acoes.flatMap((acao): NomeDaAcaoDoPedido[] => {
      if (acao === "cancelar" && parcial && pendente && conta && !conta.cancelado) return [];
      if (acao === "confirmar_recebimento" && pendente && pedido.baixaConfirmadaEm) return [];
      if (acao !== "registrar_pagamento") return [acao];
      if (paga) return ["seguir_para_retirada"];
      return temBanco && conta?.etapa === "aprovada" && !conta.cancelado ? [acao] : [];
    }),
  };
}

type RegistroDoPedido = Pick<LinhaDoDetalhe, "id" | "companyId" | "etapa" | "canceladoEm" | "baixaConfirmadaEm" |
  "pagamentoRegistradoEm" | "pagamentoRegistradoPor" | "formaPagamento" | "pagamentoObservacao" | "comprovantes">;

/** Ficha e download escolhem a mesma origem. Só a tela Contas a pagar permite ler um novo anexo do Financeiro. */
export async function pagamentoAtual(tx: Tx, pedido: RegistroDoPedido, conta: ContaAPagarDoPedido | null) {
  if (conta?.cancelado) return null;
  const paga = conta?.etapa === "paga" || conta?.etapa === "conciliada";
  const proprio = pedido.comprovantes[0] ?? null;
  if (pedido.etapa === "pagamento" && !paga && !pedido.canceladoEm) {
    if (!proprio) return null;
    // Se o Financeiro pagou e estornou antes de avançar o pedido, só um envio posterior aparece como pendente.
    if (conta) {
      const aceita = await tx.lancamento.findFirst({
        where: { id: conta.id, etapa: "aprovada", historico: { none: { tipo: "pagamento_estornado", em: { gte: proprio.enviadoEm } } } },
        select: { id: true },
      });
      if (!aceita) return null;
    }
    return { pendente: true as const, arquivo: proprio };
  }
  if (!paga && (pedido.baixaConfirmadaEm || !pedido.pagamentoRegistradoEm)) return null;

  // O mesmo contexto de RLS decide o que pode sair pelas duas rotas, inclusive no acesso só de leitura.
  const [acesso] = await tx.$queryRaw<{ veConta: boolean; doPedido: boolean }[]>`
    SELECT (SELECT plugga_security.tem_tela(ARRAY['financeiro.pagar'])) AS "veConta",
           plugga_security.registro_da_compra_visivel(${pedido.id}::uuid) AS "doPedido"`;
  const doPedido = acesso?.doPedido;
  const financeiro = paga && acesso?.veConta ? await tx.lancamento.findFirst({
    where: { id: conta.id, pedidoDeCompraId: pedido.id, companyId: pedido.companyId, canceladoEm: null, etapa: { in: ["paga", "conciliada"] } },
    select: { pagoEm: true, forma: true, pagamentoRegistradoEm: true, pagamentoRegistradoPor: { select: { id: true, name: true } },
      anexos: { where: { tipo: "comprovante", substituidoEm: null }, take: 1 } },
  }) : null;
  if (!doPedido && !financeiro) return null;

  const baixa = doPedido && !pedido.baixaConfirmadaEm ? null : financeiro;
  const origem = baixa ?? pedido;
  return {
    pendente: false as const,
    forma: baixa ? baixa.forma : pedido.formaPagamento,
    em: origem.pagamentoRegistradoEm, por: origem.pagamentoRegistradoPor,
    observacao: doPedido ? pedido.pagamentoObservacao : null,
    arquivo: financeiro?.anexos[0] ?? (doPedido ? proprio : null),
    pagoEm: financeiro?.pagoEm ? diaEmManaus(financeiro.pagoEm) : undefined,
  };
}

export async function opcoesParaPagar(tx: Tx, pedido: Pedido) {
  const conta = await tx.lancamento.findFirst({
    where: { pedidoDeCompraId: pedido.id, companyId: pedido.companyId, tipo: "saida", origem: "pedido_de_compra", canceladoEm: null, etapa: "aprovada" },
    select: { valor: true, vencimento: true, anexos: { where: { tipo: "comprovante", substituidoEm: null }, select: { id: true, arquivoNome: true }, take: 1 } },
  });
  if (!conta) return;
  const contas = await tx.contaCorrente.findMany({
    where: { companyId: pedido.companyId, ativa: true }, select: { id: true, nome: true }, orderBy: [{ nome: "asc" }, { id: "asc" }],
  });
  if (contas.length > 3) {
    const usos = await tx.lancamento.groupBy({
      by: ["contaCorrenteId"], where: { companyId: pedido.companyId, tipo: "saida", pagoEm: { not: null }, canceladoEm: null }, _count: { _all: true },
    });
    const frequencia = new Map(usos.map((u) => [u.contaCorrenteId, u._count._all]));
    contas.sort((a, b) => (frequencia.get(b.id) ?? 0) - (frequencia.get(a.id) ?? 0));
  }
  const anexo = conta.anexos[0];
  return {
    valor: conta.valor.toFixed(2), vencimento: diaEmManaus(conta.vencimento), contas,
    comprovante: anexo ? { id: anexo.id, nome: anexo.arquivoNome } : null,
  };
}

/** O chamador já travou o pedido. O Financeiro, inclusive o lote, serializa nesta mesma linha. */
export async function travarContaDaCompra(tx: Tx, pedido: Pedido, principal: AuthPrincipal) {
  if (!podeExecutar(papelEmCompras(principal.acesso), "registrar_pagamento")) throw new AcessoNegado("Sem permissão para pagar esta conta.");
  const [linha] = await tx.$queryRaw<{ id: string }[]>`
    SELECT id FROM public.lancamentos WHERE pedido_de_compra_id = ${pedido.id}::uuid AND company_id = ${pedido.companyId}
      AND tipo = 'saida' AND origem = 'pedido_de_compra' FOR UPDATE`;
  if (!linha) throw new EstadoInvalido("Confira a conta deste pedido no Financeiro.");
  const conta = await tx.lancamento.findUniqueOrThrow({
    where: { id: linha.id },
    select: { id: true, etapa: true, canceladoEm: true, valor: true, pagoEm: true, forma: true, pagamentoRegistradoEm: true, pagamentoRegistradoPorId: true,
      anexos: { where: { tipo: "comprovante", substituidoEm: null }, select: { id: true }, take: 1 } },
  });
  if (conta.canceladoEm) throw new EstadoInvalido("A conta do pedido está cancelada.");
  return conta;
}

// Um upload concorrente não é o comprovante do pagamento que venceu.
async function retirarPendente(tx: Tx, pedidoId: string, porId: string, agora: Date) {
  await tx.comprovanteDePagamento.updateMany({ where: { pedidoId, substituidoEm: null }, data: { substituidoEm: agora, substituidoPorId: porId } });
}

export async function pagarOuReconhecer(tx: Tx, financeiro: PrismaFinanceiroRepository, pedido: Pedido & { valorCotado: Prisma.Decimal | null }, acao: Pagamento, principal: AuthPrincipal, agora: Date) {
  const conta = await travarContaDaCompra(tx, pedido, principal);
  if (conta.etapa === "paga" || conta.etapa === "conciliada") {
    if (!conta.pagoEm) throw new EstadoInvalido("Confira a data de pagamento no Financeiro.");
    await retirarPendente(tx, pedido.id, principal.id, agora);
    return { resultado: "reconhecimento" as const, campos: { formaPagamento: conta.forma === "debito_automatico" ? null : conta.forma, pagamentoRegistradoEm: conta.pagamentoRegistradoEm,
      pagamentoRegistradoPorId: conta.pagamentoRegistradoPorId, pagamentoObservacao: null, baixaConfirmadaEm: agora } };
  }
  if (acao.acao === "seguir_para_retirada" || conta.etapa !== "aprovada") throw new EstadoInvalido("A conta ainda não está paga. Atualize o pedido.");
  if (!conta.valor.eq(acao.valorEsperado) || (!pedido.valorCotado?.eq(conta.valor) && !acao.confirmaDiferenca)) {
    throw new EstadoInvalido("Confira o valor atualizado da conta antes de pagar.");
  }
  const anexoId = conta.anexos[0]?.id ?? null;
  if (anexoId !== acao.anexoFinanceiroEsperado) throw new EstadoInvalido("O comprovante do Financeiro mudou. Atualize o pedido.");
  const papel = papelNoFinanceiro(principal.acesso);
  const doPedido = acao.comprovanteId !== anexoId;
  if (doPedido) {
    const arquivo = await tx.comprovanteDePagamento.findFirst({ where: { id: acao.comprovanteId, pedidoId: pedido.id, substituidoEm: null } });
    if (!arquivo) throw new EstadoInvalido("Confira o comprovante atual deste pedido.");
    await financeiro.registrarAnexoNaTransacao(tx, conta.id, "comprovante", {
      chave: arquivo.arquivoChave, nome: arquivo.arquivoNome, tamanho: arquivo.arquivoTamanho, tipo: arquivo.arquivoTipo,
    }, principal, papel, agora, { paraBaixa: "pagamento" });
  }
  if (!doPedido) await retirarPendente(tx, pedido.id, principal.id, agora);
  await financeiro.executarAcaoNaTransacao(tx, conta.id, {
    acao: "registrar_pagamento", forma: acao.forma, contaCorrenteId: acao.contaCorrenteId, pagoEm: acao.pagoEm,
  }, principal, papel, agora);
  return { resultado: "baixa" as const, campos: { baixaConfirmadaEm: agora } };
}
