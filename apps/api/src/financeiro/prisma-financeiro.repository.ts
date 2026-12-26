import { randomUUID } from "node:crypto";

import { Inject, Injectable, Logger, Optional } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import {
  LIMITE_DA_LISTA_DE_LANCAMENTOS,
  LIMITE_DE_CARDS_POR_COLUNA,
  colunasDoQuadroDeLancamentos,
  criarNotaSchema,
  type AcaoDoLancamento,
  type AcaoEmLote,
  type CaixaDiaADia,
  type ColunaDoQuadroDeLancamentos,
  type CompanyKey,
  type CriarCobranca,
  type CriarContaAPagar,
  type EditarLancamento,
  type Lancamento,
  type LancamentoResumo,
  type ListarLancamentosQuery,
  type ListarLancamentosResposta,
  type NomeDeEventoDoCatalogo,
  type OpcoesDoFinanceiro,
  type QuadroFinanceiro,
  type QuadroFinanceiroQuery,
  type ResultadoDoLote,
  type ResumoDosLancamentos,
  type TipoDeAnexo,
  type EnviarAnexo,
  type TipoDeLancamento,
  formasDoLancamento,
} from "@plugga/shared";

import { AuditAppender } from "../audit/audit-appender";
import { AcessoNegado, Conflito, ErroDeDominio, EstadoInvalido, NaoEncontrado, RequisicaoInvalida } from "../common/errors/dominio";
import { diaEmManaus, inicioDoDiaEmManaus, inicioDoDiaSeguinteEmManaus } from "../compras/dias-uteis";
import type { AuthPrincipal } from "../core/auth/auth.types";
import { travarPedidoDeCompra } from "../compras/trava-do-pedido";
import { travarSituacaoDaConta } from "./trava-da-conta-corrente";
import { PrismaService } from "../prisma/prisma.service";
import { corrigirRecebimento, estornarBaixa, gravarRecebimento, lerBaixas, problemaDoSaldoVisto, quitarRestante, semRecusa } from "./baixas-da-cobranca";
import { nomeDosAbatimentos, planejarBaixa, problemaDoSaldoEsperado, problemaDoValorAcimaDoSaldo, resumirBaixas, type BaixaDaCobranca } from "./baixas.rules";
import { emReais, linhaDoTempo, nomePadronizadoDoComprovante } from "./financeiro.detalhe";
import {
  acoesPermitidas,
  regraDaContaDoPedido,
  type AcaoParaPlanejar,
  problemaDoComprovanteDaBaixa,
  codigoDoLancamento,
  colunaDoLancamento,
  condicaoDaSituacao,
  emCobranca,
  etapasEmAberto,
  fimDoMesEmManaus,
  montarCaixaDiaADia,
  inicioDoMesEmManaus,
  motivosDeRecusaDistintos,
  numeroDaBusca,
  operaTipo,
  ordenarLancamentos,
  outraPernaDaTransferencia,
  codigoDaTransferencia,
  ehTransferencia,
  origensPagasSemAprovacao,
  pagoSemAprovacao,
  planejarAcao,
  podeEditar,
  podeEditarProjeto,
  podeExecutar,
  podeEstornarPagamento,
  problemaDoEstorno,
  problemaDaEdicao,
  prazoDoLancamento,
  tiposVisiveis,
  pendenciasDoLancamento,
  type AnexosAtuais,
  type LinhaParaOrdenar,
  type PapelNoFinanceiro,
  type Plano,
} from "./financeiro.rules";
import { ONDE_EM_ABERTO, ondeDaColunaDoQuadro, ondeDoStatus } from "./status-dos-lancamentos";
import { paraCategoria, paraConta, paraGrupo } from "./prisma-cadastros-do-financeiro.repository";
import { papelNasNotas } from "./notas-fiscais.rules";
import { PrismaNotasFiscaisRepository, type ArquivoGuardadoDaNota } from "./prisma-notas-fiscais.repository";
import { ReflexosDoLancamento, type MudancaDoLancamento } from "./reflexo-do-lancamento";

/** O fato de cada ação de etapa, para os conectores. */
const MUDANCA_DO_PLANO: Record<Plano["tipo"], MudancaDoLancamento> = {
  aprovar: "aprovado",
  cancelar: "cancelado",
  corrigir_valor: "valor_corrigido",
  registrar_nf: "nf_registrada",
  registrar_boleto: "boleto_registrado",
  registrar_envio: "enviado",
  registrar_cobranca: "cobranca_registrada",
  registrar_pagamento: "pago",
  estornar_pagamento: "pagamento_estornado",
  registrar_recebimento: "recebido",
  quitar_restante: "recebido",
  corrigir_recebimento: "valor_corrigido",
  estornar_baixa: "baixa_estornada",
};

const PESSOA = { select: { id: true, name: true } } as const;
const PEDIDO_DA_CONTA = { select: { id: true, numero: true, etapa: true, canceladoEm: true, _count: { select: { recebimentos: true } } } } as const;
const ESTORNOS = { where: { tipo: "pagamento_estornado" } } as const;
const INCLUDE_DO_LANCAMENTO = {
  fornecedor: { select: { id: true, nome: true } },
  categoria: { select: { id: true, codigo: true, nome: true, tipo: true, natureza: true } },
  contaCorrente: { select: { id: true, nome: true } },
  // O projeto (centro de custo, PLU-362): quem lê Lançamentos lê as obras (`rls_ler`).
  obra: { select: { id: true, nome: true } },
  pedidoDeCompra: PEDIDO_DA_CONTA,
  criadoPor: PESSOA,
  responsavel: PESSOA,
  aprovadoPor: PESSOA,
  pagamentoRegistradoPor: PESSOA,
  recebimentoRegistradoPor: PESSOA,
  conciliadoPor: PESSOA,
  canceladoPor: PESSOA,
  // O comprovante atual (nome e tamanho), para a lista e o "Pagar em lote": uma consulta para todas as linhas, sem N+1. O detalhe traz todos os anexos no lugar.
  anexos: { where: { tipo: "comprovante", substituidoEm: null }, select: { id: true, tipo: true, substituidoEm: true, enviadoEm: true, arquivoNome: true, arquivoTamanho: true }, orderBy: { enviadoEm: "desc" } },
  // A contagem dos anexos atuais, para o card.
  _count: { select: { anexos: { where: { substituidoEm: null } }, ucs: true } },
  // A perna de uma transferência entre contas (C6): as duas contas e as duas pernas.
  transferencia: { select: { id: true, numero: true, contaOrigem: { select: { id: true, nome: true } }, contaDestino: { select: { id: true, nome: true } }, pernas: { select: { id: true, tipo: true } } } },
} satisfies Prisma.LancamentoInclude;
type LinhaDoLancamento = Prisma.LancamentoGetPayload<{ include: typeof INCLUDE_DO_LANCAMENTO }>;

/** O detalhe da ficha: o resumo, os anexos, o histórico e os marcos da entrada. */
const INCLUDE_DO_DETALHE = {
  ...INCLUDE_DO_LANCAMENTO,
  _count: { select: { ...INCLUDE_DO_LANCAMENTO._count.select, historico: ESTORNOS } },
  nfRegistradaPor: PESSOA,
  boletoRegistradoPor: PESSOA,
  enviadoPor: PESSOA,
  anexos: { include: { enviadoPor: PESSOA, substituidoPor: PESSOA }, orderBy: { enviadoEm: "desc" } },
  historico: { include: { por: PESSOA }, orderBy: { em: "desc" }, take: 200 },
  ucs: { select: { consumerUnitId: true } },
  baixas: { include: { contaCorrente: { select: { id: true, nome: true } }, registradaPor: PESSOA, estornadaPor: PESSOA }, orderBy: [{ registradaEm: "desc" }, { id: "desc" }] },
} satisfies Prisma.LancamentoInclude;
type LinhaDoDetalhe = Prisma.LancamentoGetPayload<{ include: typeof INCLUDE_DO_DETALHE }>;

/** Os anexos de que as transições dependem (comprovante e boleto atuais, e se o boleto é novo). */
async function anexosAtuais(tx: Prisma.TransactionClient, lancamentoId: string): Promise<AnexosAtuais> {
  const [atuais, lancamento, correcao] = await Promise.all([
    tx.anexoDeLancamento.findMany({ where: { lancamentoId, substituidoEm: null, tipo: { in: ["comprovante", "boleto"] } }, select: { id: true, tipo: true, enviadoEm: true } }),
    tx.lancamento.findUnique({ where: { id: lancamentoId }, select: { boletoRegistradoEm: true } }),
    tx.historicoDeLancamento.findFirst({ where: { lancamentoId, tipo: "valor_corrigido" }, orderBy: { em: "desc" }, select: { em: true } }),
  ]);
  const boleto = atuais.find((a) => a.tipo === "boleto");
  const referencia = Math.max(lancamento?.boletoRegistradoEm?.getTime() ?? 0, correcao?.em.getTime() ?? 0);
  const comprovante = atuais.find((a) => a.tipo === "comprovante");
  return { comprovante: Boolean(comprovante), ...(comprovante ? { comprovanteId: comprovante.id } : {}), boleto: Boolean(boleto), boletoNovo: Boolean(boleto && boleto.enviadoEm.getTime() > referencia) };
}

/** O que as transições precisam saber das baixas da cobrança. */
const contarBaixas = (baixas: readonly Pick<BaixaDaCobranca, "tipo" | "estornadaEm" | "conciliadaEm">[]) => ({
  ativas: baixas.filter((b) => b.estornadaEm === null).length,
  registradas: baixas.length,
  estornaveis: baixas.filter((b) => b.estornadaEm === null && b.conciliadaEm === null).length,
  recebimentos: baixas.filter((b) => b.estornadaEm === null && b.tipo === "recebimento").length,
});

const DIA_MS = 86_400_000;
/** O que o .zip de comprovantes lê de cada anexo atual: o arquivo e o que nomeia o item. */
const SELECT_DO_COMPROVANTE_NO_ZIP = {
  arquivoChave: true, arquivoNome: true, arquivoTamanho: true, arquivoTipo: true, enviadoEm: true,
  lancamento: { select: { tipo: true, numero: true, origem: true, valor: true, valorRecebido: true, liquidadoEm: true, clientId: true, fornecedor: { select: { nome: true } } } },
} satisfies Prisma.AnexoDeLancamentoSelect;
/** O código que a linha do lote mostra quando o lançamento não existe ou não é da pessoa (nada que revele qual dos dois). */
const CODIGO_DO_LANCAMENTO_NAO_ENCONTRADO = "—";

// Um novo pagamento exige outro arquivo, mesmo com valor, data e relógio idênticos.
function versaoDoPagamento(l: { updatedAt: Date; valor: Prisma.Decimal }, comprovanteId?: string): string {
  return [l.updatedAt.toISOString(), l.valor.toFixed(2), comprovanteId].join("/");
}

/** O comprovante atual (o mais recente que não foi substituído) entre os anexos lidos, no formato do resumo. */
function comprovanteAtual(anexos: readonly { tipo: string; substituidoEm: Date | null; enviadoEm: Date; arquivoNome: string; arquivoTamanho: number }[]): { nome: string; tamanho: number } | null {
  const atual = anexos.filter((a) => a.tipo === "comprovante" && a.substituidoEm === null).sort((a, b) => b.enviadoEm.getTime() - a.enviadoEm.getTime())[0];
  return atual ? { nome: atual.arquivoNome, tamanho: atual.arquivoTamanho } : null;
}

/** O arquivo de um anexo no armazenamento. */
export type ArquivoDoLancamento = { chave: string; nome: string; tamanho: number; tipo: string };
/**
 * Como o lançamento novo nasce: o id (o do arquivo, que já está guardado com ele no caminho), o comprovante, se veio, e se já nasce
 * liquidado ("Pago" do Novo lançamento: a despesa paga com a aprovação da Gerente, a receita recebida por inteiro hoje).
 */
export type NascimentoDoLancamento = { id: string; comprovante: ArquivoDoLancamento | null; jaLiquidado: boolean; agora: Date };
const ZERO = new Prisma.Decimal(0);
const pessoa = (u: { id: string; name: string } | null) => (u ? { id: u.id, nome: u.name } : null);
const dia = (data: Date) => diaEmManaus(data);
type NomesDeClientes = Map<string, string>;
/** A nota que a ação "registrar NF" cria: o id e o arquivo (já no armazenamento) vêm do serviço, que os descarta se a ação falhar. */
export type NotaDaAcao = { id: string; arquivo: ArquivoGuardadoDaNota; avisos: string[] };
/** A NF viva vinculada à cobrança, como a ficha a mostra. */
type NotaDaFicha = { id: string; numero: string; serie: string | null; registrada_em: Date; registrada_por_id: string; registrada_por_nome: string | null; arquivo_nome: string | null; arquivo_tamanho: number | null; arquivo_tipo: string | null };
type PedidosDasContas = Map<string, { id: string; numero: number; valor: string }>;

/** Ordem da lista: em aberto por vencimento, depois liquidados do mais recente, depois cancelados. */
const ORDEM_EM_ABERTO: Prisma.LancamentoOrderByWithRelationInput[] = [{ vencimento: "asc" }, { createdAt: "asc" }];
const ORDEM_LIQUIDADOS: Prisma.LancamentoOrderByWithRelationInput[] = [{ liquidadoEm: { sort: "desc", nulls: "last" } }, { createdAt: "desc" }];
const ORDEM_CANCELADOS: Prisma.LancamentoOrderByWithRelationInput[] = [{ canceladoEm: "desc" }];

/**
 * Persistência do Financeiro (PLU-336). Toda leitura já vem recortada pelo RLS
 * (saída de `pagar`, entrada de `receber`); o filtro por tipo daqui é o da tela
 * de Lançamentos, que não mostra à Conciliação o que ela não opera.
 */
@Injectable()
export class PrismaFinanceiroRepository {
  private readonly logger = new Logger(PrismaFinanceiroRepository.name);

  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(AuditAppender) private readonly auditoria: AuditAppender,
    // Sem ninguém inscrito (nos testes do núcleo, por exemplo), nada é refletido.
    @Optional() @Inject(ReflexosDoLancamento) private readonly reflexos: ReflexosDoLancamento = new ReflexosDoLancamento(),
    // A NF da cobrança é uma nota do cadastro de Notas fiscais (PLU-361), criada na transação da ação.
    @Optional() @Inject(PrismaNotasFiscaisRepository) private readonly notas: PrismaNotasFiscaisRepository = new PrismaNotasFiscaisRepository(prisma, auditoria),
  ) {}

  // ------------------------------------------------------------ leitura

  async listar(query: ListarLancamentosQuery, papel: PapelNoFinanceiro, agora: Date): Promise<ListarLancamentosResposta> {
    const tipos = tiposVisiveis(papel, query.tipo);
    const alcance = { saidas: papel.saidas, entradas: papel.entradas };
    const resumo = await this.resumo(papel, query.empresa, agora);
    const tamanho = query.tamanho;
    if (tipos.length === 0) return { itens: [], total: 0, pagina: query.pagina, tamanho: tamanho ?? 1, paginas: 1, totais: { entradas: "0.00", saidas: "0.00" }, resumo, alcance };

    const where = await this.filtro(query, tipos, agora);
    const soCancelados = condicaoDaSituacao(query.situacao).cancelado || query.status === "cancelados";
    // Sem `tamanho` a lista vem inteira até o teto, como sempre veio (a `pagina` só vale paginando).
    const pagina = tamanho ? query.pagina : 1;
    const deslocamento = tamanho ? (pagina - 1) * tamanho : 0;
    const limite = tamanho ?? LIMITE_DA_LISTA_DE_LANCAMENTOS;
    const { linhas, total, somas } = query.ordem
      ? await this.lerOrdenado(where, query.ordem, query.direcao, deslocamento, limite, agora)
      : await this.lerNaOrdemDaTela(where, soCancelados, deslocamento, limite);
    const [clientes, pedidos] = await Promise.all([this.nomesDeClientes(linhas.map((l) => l.clientId)), this.pedidosDasContas(linhas)]);
    const itens = linhas.map((l) => this.paraResumo(l, clientes, agora, papel, pedidos));
    const somaDo = (tipo: TipoDeLancamento) => (somas.find((s) => s.tipo === tipo)?._sum.valorVigente ?? ZERO).toFixed(2);
    return {
      itens,
      total,
      pagina,
      tamanho: tamanho ?? Math.max(1, itens.length),
      paginas: tamanho ? Math.max(1, Math.ceil(total / tamanho)) : 1,
      totais: { entradas: somaDo("entrada"), saidas: somaDo("saida") },
      resumo,
      alcance,
    };
  }

  /**
   * A ordem de sempre da tela, sem cabeçalho clicado: em aberto por vencimento, depois o liquidado do mais recente (ou só o cancelado,
   * do mais recente). São recortes em sequência; `deslocamento` e `limite` fatiam o conjunto como se fosse uma lista só, e a soma do
   * filtro inteiro (`somas`) não depende da página.
   */
  private async lerNaOrdemDaTela(where: Prisma.LancamentoWhereInput, soCancelados: boolean, deslocamento: number, limite: number) {
    const recortes: { where: Prisma.LancamentoWhereInput; orderBy: Prisma.LancamentoOrderByWithRelationInput[] }[] = soCancelados
      ? [{ where, orderBy: ORDEM_CANCELADOS }]
      : [
          { where: { AND: [where, { etapa: { in: etapasEmAberto } }] }, orderBy: ORDEM_EM_ABERTO },
          { where: { AND: [where, { etapa: { notIn: etapasEmAberto } }] }, orderBy: ORDEM_LIQUIDADOS },
        ];
    return this.prisma.comContexto(async (tx) => {
      const [contagens, somas] = await Promise.all([
        Promise.all(recortes.map((r) => tx.lancamento.count({ where: r.where }))),
        tx.lancamento.groupBy({ by: ["tipo"], where, _sum: { valorVigente: true } }),
      ]);
      let pular = deslocamento;
      let faltam = limite;
      const linhas: LinhaDoLancamento[] = [];
      for (const [i, recorte] of recortes.entries()) {
        const quantos = contagens[i] ?? 0;
        if (faltam <= 0) break;
        if (pular >= quantos) {
          pular -= quantos;
          continue;
        }
        const lidas = await tx.lancamento.findMany({ where: recorte.where, include: INCLUDE_DO_LANCAMENTO, orderBy: recorte.orderBy, skip: pular, take: faltam });
        linhas.push(...lidas);
        faltam -= lidas.length;
        pular = 0;
      }
      return { linhas, total: contagens.reduce((n, c) => n + c, 0), somas };
    });
  }

  /**
   * Com um cabeçalho clicado: o filtro inteiro entra na ordenação em memória (id, estado e o que a coluna compara; leve, sem anexos nem
   * histórico), e só a página pedida volta com o resumo completo. O favorecido, o status e o nome do responsável não existem como coluna
   * (o cliente vem pela função do CRM e o status é calculado), por isso a ordem não é do banco.
   */
  private async lerOrdenado(where: Prisma.LancamentoWhereInput, ordem: NonNullable<ListarLancamentosQuery["ordem"]>, direcao: "asc" | "desc", deslocamento: number, limite: number, agora: Date) {
    const [leves, somas] = await this.prisma.comContexto((tx) => Promise.all([
      tx.lancamento.findMany({
        where,
        select: {
          id: true, tipo: true, etapa: true, canceladoEm: true, vencimento: true, createdAt: true, valorVigente: true, clientId: true, descricao: true,
          fornecedor: { select: { nome: true } },
          responsavel: { select: { name: true } },
          transferencia: { select: { contaOrigem: { select: { nome: true } }, contaDestino: { select: { nome: true } } } },
        },
      }),
      tx.lancamento.groupBy({ by: ["tipo"], where, _sum: { valorVigente: true } }),
    ]));
    const clientes = ordem === "lancamento" ? await this.nomesDeClientes(leves.map((l) => l.clientId)) : new Map<string, string>();
    const paraOrdenar: LinhaParaOrdenar[] = leves.map((l) => ({
      id: l.id,
      tipo: l.tipo,
      etapa: l.etapa,
      canceladoEm: l.canceladoEm,
      vencimento: l.vencimento,
      createdAt: l.createdAt,
      valor: l.valorVigente.toFixed(2),
      // O texto que a linha mostra em cima (a tela de Lançamentos): a despesa, a descrição; a receita, o cliente; na perna da transferência, a outra conta.
      favorecido: l.transferencia
        ? (l.tipo === "saida" ? l.transferencia.contaDestino : l.transferencia.contaOrigem).nome
        : l.tipo === "saida" ? l.descricao || l.fornecedor?.nome || "Fornecedor" : (l.clientId && clientes.get(l.clientId)) || "Cliente",
      responsavel: l.responsavel?.name ?? null,
    }));
    const idsDaPagina = ordenarLancamentos(paraOrdenar, ordem, direcao, agora).slice(deslocamento, deslocamento + limite);
    const lidas = idsDaPagina.length === 0 ? [] : await this.prisma.comContexto((tx) => tx.lancamento.findMany({ where: { id: { in: idsDaPagina } }, include: INCLUDE_DO_LANCAMENTO }));
    const posicao = new Map(idsDaPagina.map((id, i) => [id, i]));
    return { linhas: lidas.sort((a, b) => (posicao.get(a.id) ?? 0) - (posicao.get(b.id) ?? 0)), total: leves.length, somas };
  }

  async quadro(query: QuadroFinanceiroQuery, papel: PapelNoFinanceiro, agora: Date): Promise<QuadroFinanceiro> {
    const tipos = tiposVisiveis(papel, query.tipo);
    const alcance = { saidas: papel.saidas, entradas: papel.entradas };
    const vazio = (id: ColunaDoQuadroDeLancamentos) => ({ id, quantidade: 0, totalEntradas: "0.00", totalSaidas: "0.00", itens: [] });
    if (tipos.length === 0) return { colunas: colunasDoQuadroDeLancamentos.map(vazio), alcance };

    const base = await this.filtro(query, tipos, agora);
    const inicioDoMes = inicioDoDiaEmManaus(inicioDoMesEmManaus(agora));
    const ordemDaColuna: Record<ColunaDoQuadroDeLancamentos, Prisma.LancamentoOrderByWithRelationInput[]> = {
      para_aprovar: ORDEM_EM_ABERTO,
      em_aberto: ORDEM_EM_ABERTO,
      pago: ORDEM_LIQUIDADOS,
      conciliado: [{ conciliadoEm: "desc" }],
    };
    const colunas = await this.prisma.comContexto((tx) => Promise.all(colunasDoQuadroDeLancamentos.map(async (id) => {
      const where: Prisma.LancamentoWhereInput = { AND: [base, ondeDaColunaDoQuadro(id, inicioDoMes)] };
      const [linhas, somas] = await Promise.all([
        tx.lancamento.findMany({ where, include: INCLUDE_DO_LANCAMENTO, orderBy: ordemDaColuna[id], take: LIMITE_DE_CARDS_POR_COLUNA }),
        tx.lancamento.groupBy({ by: ["tipo"], where, _sum: { valorVigente: true }, _count: { _all: true } }),
      ]);
      const somaDo = (tipo: TipoDeLancamento) => somas.find((s) => s.tipo === tipo);
      return {
        id,
        linhas,
        quantidade: somas.reduce((n, s) => n + s._count._all, 0),
        totalEntradas: (somaDo("entrada")?._sum.valorVigente ?? ZERO).toFixed(2),
        totalSaidas: (somaDo("saida")?._sum.valorVigente ?? ZERO).toFixed(2),
      };
    })));
    const todas = colunas.flatMap((c) => c.linhas);
    const [clientes, pedidos] = await Promise.all([this.nomesDeClientes(todas.map((l) => l.clientId)), this.pedidosDasContas(todas)]);
    return {
      colunas: colunas.map(({ linhas, ...coluna }) => ({ ...coluna, itens: linhas.map((l) => this.paraResumo(l, clientes, agora, papel, pedidos)) })),
      alcance,
    };
  }

  async obter(id: string, papel: PapelNoFinanceiro, agora: Date): Promise<Lancamento> {
    const [linha, nota] = await this.prisma.comContexto(async (tx) => [
      await tx.lancamento.findUnique({ where: { id }, include: INCLUDE_DO_DETALHE }),
      (await tx.$queryRaw<NotaDaFicha[]>`
        SELECT n.id, n.numero, n.serie, n.registrada_em, n.registrada_por_id, u.name AS registrada_por_nome, n.arquivo_nome, n.arquivo_tamanho, n.arquivo_tipo
        FROM public.notas_fiscais n LEFT JOIN public.users u ON u.id = n.registrada_por_id
        WHERE n.lancamento_id = ${id}::uuid AND n.estado = 'viva'`)[0] ?? null,
    ] as const);
    // Fora do tipo que a pessoa opera é como se não existisse (a Conciliação lê pelo RLS, não por aqui).
    if (!linha || !tiposVisiveis(papel, "todos").includes(linha.tipo)) throw new NaoEncontrado("Lançamento não encontrado.");
    // O estorno limpa o marco corrente. A ficha recompõe cada pagamento anterior pelo registro do estorno.
    const ids = linha.historico.flatMap((h) => {
      if (h.tipo !== "pagamento_estornado") return [];
      const id = (h.dados as { pagamentoRegistradoPorId?: string | null })?.pagamentoRegistradoPorId;
      return id ? [id] : [];
    });
    const [clientes, ucs, pedidos, pagadores] = await Promise.all([
      this.nomesDeClientes([linha.clientId]), this.ucsDosClientes(linha.clientId ? [linha.clientId] : []), this.pedidosDasContas([linha]),
      ids.length ? this.prisma.comContexto((tx) => tx.user.findMany({ where: { id: { in: ids } }, ...PESSOA })) : [],
    ]);
    return this.paraDetalhe(linha, clientes, ucs, papel, agora, pedidos, nota, new Map(pagadores.map((p) => [p.id, p])));
  }

  /**
   * O saldo de cada conta ativa (PLU-339, C4): o saldo inicial (o fim do dia dele) mais todo o
   * dinheiro que andou depois desse dia (o pago e cada recebimento, no dia e na conta dele), porque é o pagamento, e não a
   * conciliação, que move o dinheiro. `saldoConciliado`: só o conferido com o extrato, para a
   * Conciliação mostrar a diferença. Sem saldo inicial, os dois são nulos.
   */
  private async saldosDasContas(tx: Prisma.TransactionClient, empresa?: CompanyKey): Promise<{ id: string; saldo: Prisma.Decimal | null; saldoConciliado: Prisma.Decimal | null }[]> {
    return tx.$queryRaw<{ id: string; saldo: Prisma.Decimal | null; saldoConciliado: Prisma.Decimal | null }[]>`
      SELECT c.id,
        CASE WHEN c.saldo_inicial IS NULL THEN NULL ELSE c.saldo_inicial + COALESCE(SUM(
          m.valor), 0) END AS saldo,
        CASE WHEN c.saldo_inicial IS NULL THEN NULL ELSE c.saldo_inicial + COALESCE(SUM(
          m.valor) FILTER (WHERE m.conciliado), 0) END AS "saldoConciliado"
      FROM public.contas_correntes c
      LEFT JOIN (
        SELECT l.conta_corrente_id, l.liquidado_em AS dia, -l.valor AS valor, l.etapa = 'conciliada' AS conciliado
          FROM public.lancamentos l WHERE l.tipo = 'saida' AND l.etapa IN ('paga', 'conciliada') AND l.cancelado_em IS NULL
        UNION ALL
        SELECT b.conta_corrente_id, b.dia, b.valor, b.conciliada_em IS NOT NULL
          FROM public.baixas_do_lancamento b WHERE b.tipo = 'recebimento' AND b.estornada_em IS NULL
      ) m ON m.conta_corrente_id = c.id AND c.saldo_inicial_em IS NOT NULL AND m.dia > c.saldo_inicial_em
      WHERE c.ativa AND (${empresa ?? null}::text IS NULL OR c.company_id = ${empresa ?? null}::text)
      GROUP BY c.id, c.saldo_inicial`;
  }

  /** `papel`: o saldo calculado da conta só para quem alcança os dois tipos (senão, pelo RLS, ele seria parcial). */
  async opcoes(papel: PapelNoFinanceiro): Promise<OpcoesDoFinanceiro> {
    const veSaldo = papel.saidas && papel.entradas;
    const [categorias, grupos, contas, fornecedores, saldos, projetos, responsaveis, motivos] = await this.prisma.comContexto((tx) => Promise.all([
      tx.categoriaFinanceira.findMany({ orderBy: [{ companyId: "asc" }, { codigo: "asc" }] }),
      tx.grupoDeCategorias.findMany({ orderBy: [{ companyId: "asc" }, { ordem: "asc" }, { codigo: "asc" }] }),
      tx.contaCorrente.findMany({ orderBy: [{ companyId: "asc" }, { nome: "asc" }] }),
      tx.fornecedor.findMany({ where: { ativo: true }, select: { id: true, nome: true }, orderBy: { nome: "asc" } }),
      veSaldo ? this.saldosDasContas(tx) : Promise.resolve([]),
      // Os projetos ativos das duas empresas, para o campo Projeto (PLU-362).
      tx.obra.findMany({ where: { ativa: true }, select: { id: true, nome: true, companyId: true }, orderBy: [{ companyId: "asc" }, { nome: "asc" }] }),
      // As pessoas ativas do Financeiro, para o campo Responsável.
      tx.$queryRaw<{ id: string; name: string }[]>`SELECT id, name FROM plugga_security.pessoas_de_tarefas('financeiro', NULL::uuid[])`,
      // Os motivos já usados ao recusar uma despesa, do uso mais recente ao mais antigo: o texto exato mais recente de cada um (a regra
      // pura tira a repetição por maiúscula, acento e espaço). Quem não alcança as saídas não as lê, e a lista vem vazia.
      papel.saidas
        ? tx.lancamento.groupBy({
          by: ["cancelamentoMotivo"],
          where: { tipo: "saida", canceladoEm: { not: null }, cancelamentoMotivo: { not: null } },
          _max: { canceladoEm: true },
          orderBy: { _max: { canceladoEm: "desc" } },
          take: 300,
        })
        : Promise.resolve([]),
    ]));
    const saldoDa = new Map(saldos.map((c) => [c.id, c]));
    return {
      categorias: categorias.map(paraCategoria),
      grupos: grupos.map(paraGrupo),
      contasCorrentes: contas.map((c) => ({
        ...paraConta(c),
        saldoCalculado: veSaldo ? (saldoDa.get(c.id)?.saldo?.toFixed(2) ?? null) : null,
        saldoConciliado: veSaldo ? (saldoDa.get(c.id)?.saldoConciliado?.toFixed(2) ?? null) : null,
      })),
      fornecedores,
      formasDePagamento: [...formasDoLancamento],
      projetos: projetos.map((p) => ({ id: p.id, nome: p.nome, empresa: p.companyId as CompanyKey })),
      responsaveis: responsaveis.map((r) => ({ id: r.id, nome: r.name })),
      motivosDeRecusa: motivosDeRecusaDistintos(motivos.map((m) => m.cancelamentoMotivo)),
    };
  }

  // ------------------------------------------------------------ escrita

  /**
   * O responsável do lançamento novo: sem escolha, quem cria; outra pessoa tem de ser ativa e do Financeiro
   * (a mesma lista que o campo oferece). Quem cria sempre vale, mesmo sendo Admin, que não está na lista do departamento.
   */
  private async garantirResponsavel(tx: Prisma.TransactionClient, escolhido: string | undefined, principal: AuthPrincipal): Promise<string> {
    if (!escolhido || escolhido === principal.id) return principal.id;
    const [achado] = await tx.$queryRaw<{ id: string }[]>`SELECT id FROM plugga_security.pessoas_de_tarefas('financeiro', NULL::uuid[]) WHERE id = ${escolhido}::uuid`;
    if (!achado) throw new RequisicaoInvalida("Responsável precisa ser uma pessoa ativa do Financeiro.", [{ campo: "responsavelId", problema: "Escolha uma pessoa do Financeiro." }]);
    return escolhido;
  }

  async criarContaAPagar(input: CriarContaAPagar, principal: AuthPrincipal, nascimento?: NascimentoDoLancamento): Promise<string> {
    return this.prisma.comContexto(async (tx) => {
      const agora = nascimento?.agora ?? new Date();
      const jaPaga = nascimento?.jaLiquidado === true;
      await this.garantirFornecedor(tx, input.fornecedorId);
      // Sem categoria (CC14), a conta nasce para ser classificada depois.
      if (input.categoriaId) await this.garantirCategoria(tx, input.categoriaId, input.empresa, "saida");
      await this.garantirConta(tx, input.contaCorrenteId, input.empresa);
      if (input.projetoId) await this.garantirProjeto(tx, input.projetoId, input.empresa);
      const responsavelId = await this.garantirResponsavel(tx, input.responsavelId, principal);
      const criado = await tx.lancamento.create({
        data: {
          ...(nascimento ? { id: nascimento.id } : {}),
          tipo: "saida",
          companyId: input.empresa,
          fornecedorId: input.fornecedorId,
          categoriaId: input.categoriaId ?? null,
          contaCorrenteId: input.contaCorrenteId,
          descricao: input.descricao,
          valor: new Prisma.Decimal(input.valor),
          vencimento: inicioDoDiaEmManaus(input.vencimento),
          forma: input.forma,
          observacao: input.observacao ?? null,
          obraId: input.projetoId ?? null,
          // Já paga: a Gerente aprova e paga na própria criação (um INSERT só); sem isso, nasce aberta e espera a aprovação.
          ...(jaPaga
            ? { etapa: "paga", aprovadoEm: agora, aprovadoPorId: principal.id, pagoEm: inicioDoDiaEmManaus(diaEmManaus(agora)), pagamentoRegistradoEm: agora, pagamentoRegistradoPorId: principal.id }
            : { etapa: "aberta" }),
          origem: "avulsa",
          criadoPorId: principal.id,
          responsavelId,
        },
        select: { id: true, companyId: true },
      });
      await this.gravarComprovanteDaCriacao(tx, criado.id, criado.companyId, nascimento?.comprovante ?? null, principal, agora);
      await this.registrar(tx, "financeiro.lancamento.created", criado.id, criado.companyId, principal, { tipo: "saida", origem: "avulsa", ...(jaPaga ? { jaPago: true } : {}) });
      await this.reflexos.aoMudar(tx, { lancamentoId: criado.id, empresa: criado.companyId, tipo: "saida", etapaAntes: "aberta", mudanca: "criado", porId: principal.id });
      if (jaPaga) {
        await this.registrar(tx, "financeiro.lancamento.aprovado", criado.id, criado.companyId, principal, { naCriacao: true });
        await this.registrar(tx, "financeiro.lancamento.pago", criado.id, criado.companyId, principal, { forma: input.forma, jaPago: true });
        await this.reflexos.aoMudar(tx, { lancamentoId: criado.id, empresa: criado.companyId, tipo: "saida", etapaAntes: "aberta", mudanca: "aprovado", porId: principal.id });
        await this.reflexos.aoMudar(tx, { lancamentoId: criado.id, empresa: criado.companyId, tipo: "saida", etapaAntes: "aprovada", mudanca: "pago", porId: principal.id });
      }
      return criado.id;
    });
  }

  async editar(id: string, input: EditarLancamento, principal: AuthPrincipal, papel: PapelNoFinanceiro): Promise<void> {
    await this.prisma.comContexto(async (tx) => {
      const atual = await this.travar(tx, id, papel);
      // Só conta o que muda de valor: a ficha pode reenviar o formulário inteiro.
      const valorAtual: Record<keyof EditarLancamento, unknown> = {
        fornecedorId: atual.fornecedorId,
        categoriaId: atual.categoriaId,
        contaCorrenteId: atual.contaCorrenteId,
        descricao: atual.descricao,
        vencimento: dia(atual.vencimento),
        forma: atual.forma,
        observacao: atual.observacao,
        projetoId: atual.obraId,
        responsavelId: atual.responsavelId,
      };
      const campos = (Object.keys(input) as (keyof EditarLancamento)[])
        .filter((campo) => input[campo] !== undefined && input[campo] !== valorAtual[campo])
        .sort();
      const problema = problemaDaEdicao(atual, campos, papel);
      if (problema?.codigo === "CONFLITO_ESTADO") throw new EstadoInvalido(problema.mensagem);
      if (problema?.codigo === "ACESSO_NEGADO") throw new AcessoNegado(problema.mensagem);
      if (problema) throw new RequisicaoInvalida(problema.mensagem, problema.campo ? [{ campo: problema.campo, problema: problema.mensagem }] : undefined);
      // Edição sem campo nenhum não grava nem gera evento.
      if (campos.length === 0) return;
      if (input.fornecedorId && campos.includes("fornecedorId")) await this.garantirFornecedor(tx, input.fornecedorId);
      if (input.categoriaId && campos.includes("categoriaId")) await this.garantirCategoria(tx, input.categoriaId, atual.companyId, atual.tipo);
      if (input.contaCorrenteId && campos.includes("contaCorrenteId")) await this.garantirConta(tx, input.contaCorrenteId, atual.companyId);
      if (input.projetoId && campos.includes("projetoId")) await this.garantirProjeto(tx, input.projetoId, atual.companyId);
      // A pessoa precisa ser do Financeiro, como na criação; `null` tira o responsável.
      if (input.responsavelId && campos.includes("responsavelId")) await this.garantirResponsavel(tx, input.responsavelId, principal);
      // Os nomes ficam no registro: a linha do tempo segue certa se o projeto for renomeado depois.
      const nomesDosProjetos = campos.includes("projetoId") ? await this.nomesDosProjetos(tx, [atual.obraId, input.projetoId ?? null]) : null;
      await tx.lancamento.update({
        where: { id },
        data: {
          ...(campos.includes("fornecedorId") ? { fornecedorId: input.fornecedorId } : {}),
          ...(campos.includes("categoriaId") ? { categoriaId: input.categoriaId } : {}),
          ...(campos.includes("contaCorrenteId") ? { contaCorrenteId: input.contaCorrenteId } : {}),
          ...(campos.includes("descricao") ? { descricao: input.descricao } : {}),
          ...(campos.includes("vencimento") && input.vencimento ? { vencimento: inicioDoDiaEmManaus(input.vencimento) } : {}),
          ...(campos.includes("forma") ? { forma: input.forma } : {}),
          ...(campos.includes("observacao") ? { observacao: input.observacao } : {}),
          ...(campos.includes("projetoId") ? { obraId: input.projetoId ?? null } : {}),
          ...(campos.includes("responsavelId") ? { responsavelId: input.responsavelId ?? null } : {}),
        },
      });
      // A troca de projeto tem item próprio na linha do tempo (B3); os outros campos seguem no "editado".
      const outrosCampos = campos.filter((campo) => campo !== "projetoId");
      if (outrosCampos.length > 0) await tx.historicoDeLancamento.create({ data: { lancamentoId: id, tipo: "editado", porId: principal.id, dados: { campos: outrosCampos } } });
      if (nomesDosProjetos) {
        const projeto = (projetoId: string | null) => (projetoId ? { id: projetoId, nome: nomesDosProjetos.get(projetoId) ?? "Projeto" } : null);
        await tx.historicoDeLancamento.create({ data: { lancamentoId: id, tipo: "projeto_alterado", porId: principal.id, dados: { de: projeto(atual.obraId), para: projeto(input.projetoId ?? null) } } });
      }
      await this.registrar(tx, "financeiro.lancamento.updated", id, atual.companyId, principal, { campos });
      await this.reflexos.aoMudar(tx, { lancamentoId: id, empresa: atual.companyId, tipo: atual.tipo, etapaAntes: atual.etapa, mudanca: "editado", porId: principal.id });
    });
  }

  /** Uma transação, com o lançamento travado: estado, acesso, gravação, histórico e evento. */
  async executarAcao(id: string, acao: AcaoDoLancamento, principal: AuthPrincipal, papel: PapelNoFinanceiro, agora: Date, notaDaAcao?: NotaDaAcao): Promise<{ notaFiscalCriada: { id: string } | null }> {
    return this.prisma.comContexto((tx) => this.executarAcaoNaTransacao(tx, id, acao, principal, papel, agora, notaDaAcao));
  }

  async executarAcaoNaTransacao(tx: Prisma.TransactionClient, id: string, acao: AcaoDoLancamento | { acao: "pagar_em_lote"; pagoEm: string }, principal: AuthPrincipal, papel: PapelNoFinanceiro, agora: Date, notaDaAcao?: NotaDaAcao) {
    if (acao.acao === "estornar_pagamento" && !podeEstornarPagamento(papel)) {
      throw new AcessoNegado("Só a gerência do Financeiro pode estornar um pagamento.");
    }
    // O id da nota criada NESTA ação, o que o INSERT devolveu (só em registrar_nf).
    let notaCriada: string | null = null;
    // Ordem única das travas (ver notas-fiscais.rules): registrar a NF pega a identidade fiscal ANTES de travar a cobrança, porque a
    // tela Fiscal pega a identidade e só depois o gatilho trava a cobrança; as duas esperariam uma pela outra.
    if (acao.acao === "registrar_nf") {
      const [empresa] = await tx.$queryRaw<{ company_id: string }[]>`SELECT company_id FROM public.lancamentos WHERE id = ${id}::uuid`;
      if (empresa) {
        await this.notas.travarIdentidade(tx, {
          empresa: empresa.company_id,
          tipo: "entrada",
          modelo: acao.modelo ?? "nfse",
          // Com XML de NF-e, a série da nota é a do XML: a identidade é a que a nota terá.
          serie: acao.serie ?? notaDaAcao?.arquivo.identidade?.serie ?? null,
          fornecedorId: null,
          numero: acao.numero,
          chave: acao.chaveDeAcesso ?? null,
        });
      }
    }
    // Mesma ordem de Compras. A primeira leitura só identifica a trava. Depois da espera, reler
    // lançamento, pedido e entregas, inclusive se Compras cancelou enquanto a conta ainda estava paga.
    const conferirPedido = ["estornar_pagamento", "registrar_pagamento", "pagar_em_lote", "cancelar", "recusar"].includes(acao.acao);
    const vinculo = conferirPedido ? await tx.lancamento.findUnique({ where: { id }, select: { pedidoDeCompraId: true } }) : null;
    if (vinculo?.pedidoDeCompraId) await travarPedidoDeCompra(tx, vinculo.pedidoDeCompraId);
    const atual = await this.travar(tx, id, papel);
    if (ehTransferencia(atual)) throw new EstadoInvalido("A perna de uma transferência entre contas não muda: conta, valor e dia são os da transferência.");
    if (conferirPedido && (vinculo?.pedidoDeCompraId ?? null) !== atual.pedidoDeCompraId) throw new EstadoInvalido("O pedido mudou. Atualize a página.");
    const compra = conferirPedido && atual.pedidoDeCompraId ? await tx.lancamento.findUniqueOrThrow({
      where: { id }, select: { pedidoDeCompra: PEDIDO_DA_CONTA, _count: { select: { historico: ESTORNOS } } },
    }) : null;
    const estado = { ...atual, pedidoDeCompra: compra?.pedidoDeCompra, houveEstorno: Boolean(compra?._count.historico) };
    const paraPlanejar: AcaoParaPlanejar = acao.acao === "pagar_em_lote"
      ? { acao: "registrar_pagamento", forma: atual.forma, contaCorrenteId: atual.contaCorrenteId, pagoEm: acao.pagoEm }
      : acao;
    const baixas = atual.tipo === "entrada" ? await lerBaixas(tx, id) : [];
    // Antes das regras da etapa: a tela velha ouve que está velha, e quem viu quitada não corrige o cobrado da reaberta.
    if (acao.acao === "corrigir_valor" && atual.tipo === "entrada" && acao.saldoEsperado !== undefined && podeExecutar(papel, atual, acao.acao)) {
      const velha = problemaDoSaldoVisto(atual, baixas, acao.saldoEsperado);
      if (velha) semRecusa(velha);
    }
    const anexos = await anexosAtuais(tx, id);
    const plano = semRecusa(planejarAcao({ ...estado, contagemDeBaixas: contarBaixas(baixas) }, paraPlanejar, anexos, agora));
    if ((plano.tipo === "corrigir_recebimento" || plano.tipo === "estornar_baixa") && !podeExecutar(papel, atual, "estornar_baixa")) {
      throw new AcessoNegado("Só a Gerente do Financeiro estorna ou corrige um recebimento.");
    }
    if (!podeExecutar(papel, atual, paraPlanejar.acao)) {
      throw new AcessoNegado(acao.acao === "aprovar" || atual.etapa !== "aberta"
        ? "Só a Gerente do Financeiro aprova a conta, ou cancela e corrige o valor de uma conta aprovada."
        : "Esta ação não está entre as suas.");
    }
    // Quem viu a despesa paga não corrige a conta reaberta por outra pessoa.
    if (acao.acao === "corrigir_valor" && atual.tipo === "saida") {
      const mudou = acao.saldoEsperado !== undefined
        ? !atual.saldoEmAberto.eq(acao.saldoEsperado)
        : atual.etapa === "aprovada" && await tx.historicoDeLancamento.findFirst({ where: { lancamentoId: id, tipo: "pagamento_estornado" }, select: { id: true } });
      if (mudou) throw new EstadoInvalido("O saldo da despesa mudou. Atualize a página.");
    }
    const historico = (tipo: string, dados: Record<string, unknown>, texto: string | null = null) =>
      tx.historicoDeLancamento.create({ data: { lancamentoId: id, tipo, porId: principal.id, dados: dados as Prisma.InputJsonValue, texto, em: agora } });
    const evento = (nome: NomeDeEventoDoCatalogo, payload: Record<string, unknown> = {}) => this.registrar(tx, nome, id, atual.companyId, principal, payload);
    let mudanca = MUDANCA_DO_PLANO[plano.tipo];
    const aplicar = async (): Promise<unknown> => {
      switch (plano.tipo) {
        case "aprovar":
          await tx.lancamento.update({ where: { id }, data: { etapa: plano.etapa, aprovadoEm: agora, aprovadoPorId: principal.id } });
          return evento("financeiro.lancamento.aprovado");
        case "cancelar":
          await tx.lancamento.update({ where: { id }, data: { canceladoEm: agora, canceladoPorId: principal.id, cancelamentoMotivo: plano.motivo } });
          // O motivo fica no lançamento: texto livre não entra no evento.
          return evento("financeiro.lancamento.cancelado", { etapa: atual.etapa, comMotivo: true });
        case "corrigir_valor": {
          // O valor anterior fica na linha do tempo; o pedido de compra da conta não muda (CC17).
          const de = atual.valor.toFixed(2);
          const para = new Prisma.Decimal(plano.valor);
          // A cobrança recebida em parte não encolhe até o que já entrou: quitar é com o desconto, a retenção ou o estorno.
          const { saldo, recebido, abatido, ativas } = resumirBaixas(atual.valor, baixas);
          const jaBaixado = atual.valor.sub(saldo);
          if (jaBaixado.gt(ZERO) && para.lte(jaBaixado)) {
            // O que entrou e o que foi perdoado ou retido são ditos à parte: somados, pareceriam dinheiro recebido.
            const abatimento = `${emReais(abatido.toFixed(2))} de ${nomeDosAbatimentos(ativas.filter((b) => b.tipo !== "recebimento"))}`;
            const oQue = abatido.isZero() ? `já recebeu ${emReais(recebido.toFixed(2))}` : recebido.isZero() ? `já tem ${abatimento}` : `já recebeu ${emReais(recebido.toFixed(2))} e teve ${abatimento}`;
            const problema = `Esta cobrança ${oQue}: o valor novo tem de ser maior.`;
            throw new RequisicaoInvalida(problema, [{ campo: "valor", problema }]);
          }
          if (de === para.toFixed(2)) throw new RequisicaoInvalida("O valor novo é igual ao atual.", [{ campo: "valor", problema: "O valor novo é igual ao atual." }]);
          await tx.lancamento.update({ where: { id }, data: { valor: para } });
          await historico("valor_corrigido", { de, para: para.toFixed(2) }, plano.motivo);
          return evento("financeiro.lancamento.valor_corrigido", { comMotivo: true });
        }
        case "corrigir_recebimento": {
          // Na cobrança recebida, corrige-se o que entrou; o cobrado só muda quando ele é que estava errado.
          const feito = await corrigirRecebimento(tx, { id, empresa: atual.companyId, valor: atual.valor, etapa: atual.etapa }, plano, principal.id, agora);
          await historico("valor_corrigido", {
            de: feito.de.toFixed(2), para: feito.plano.recebimento.toFixed(2), campo: "valorRecebido",
            ...(plano.diferenca ? { diferenca: plano.diferenca.tipo } : {}),
            ...(feito.plano.novoCobrado ? { cobradoDe: atual.valor.toFixed(2), cobradoPara: feito.plano.novoCobrado.toFixed(2) } : {}),
          }, plano.motivo);
          return evento("financeiro.lancamento.valor_corrigido", { comMotivo: true, campo: "valorRecebido", ...(plano.diferenca ? { diferenca: plano.diferenca.tipo } : {}) });
        }
        case "quitar_restante": {
          await quitarRestante(tx, { id, empresa: atual.companyId, valor: atual.valor }, plano, principal.id, agora);
          // O mesmo fato do recebimento com desconto; `restante` diz que não entrou dinheiro. O motivo fica na baixa.
          return evento("financeiro.lancamento.recebido", { diferenca: plano.diferenca.tipo, restante: true });
        }
        case "estornar_baixa": {
          const { baixa } = await estornarBaixa(tx, id, plano.baixaId, plano.motivo, principal.id, agora);
          // O motivo fica na baixa: texto livre não entra no evento.
          return evento("financeiro.lancamento.baixa_estornada", { tipo: baixa.tipo, comMotivo: true });
        }
        case "registrar_nf": {
          // A NF é uma nota viva vinculada a esta cobrança, criada aqui, na mesma transação; o banco leva a cobrança a NF emitida
          // (e registra no histórico) quando a nota nasce. As colunas nf_* antigas ficam só para leitura.
          if (!atual.clientId) throw new EstadoInvalido("A cobrança não tem cliente: a nota fiscal não pode ser registrada.");
          notaCriada = await this.notas.criar(
            notaDaAcao?.id ?? randomUUID(),
            criarNotaSchema.parse({
              tipo: "entrada",
              empresa: atual.companyId,
              modelo: plano.nf.modelo ?? "nfse",
              numero: plano.nf.numero,
              serie: plano.nf.serie,
              chaveDeAcesso: plano.nf.chaveDeAcesso,
              emitidaEm: plano.nf.emitidaEm ?? diaEmManaus(agora),
              valor: plano.nf.valor ?? atual.valor.toFixed(2),
              contraparteId: atual.clientId,
              lancamentoId: id,
            }),
            notaDaAcao?.arquivo ?? null,
            notaDaAcao?.avisos ?? [],
            principal,
            papelNasNotas(principal.acesso),
            agora,
          );
          return evento("financeiro.lancamento.nf_registrada");
        }
        case "registrar_boleto":
          await tx.lancamento.update({ where: { id }, data: { etapa: plano.etapa, boletoRegistradoEm: agora, boletoRegistradoPorId: principal.id } });
          return evento("financeiro.lancamento.boleto_registrado");
        case "registrar_envio":
          await tx.lancamento.update({ where: { id }, data: { etapa: plano.etapa, enviadoEm: agora, envioCanal: plano.canal, enviadoPorId: principal.id } });
          // O canal é texto livre (pode ter telefone ou e-mail): fica no lançamento, não no evento.
          return evento("financeiro.lancamento.enviado");
        case "registrar_cobranca":
          // Não muda a etapa: o contato vai à linha do tempo, com a nota.
          await historico("cobranca_registrada", { canal: plano.canal }, plano.nota);
          return evento("financeiro.lancamento.cobranca_registrada");
        case "estornar_pagamento":
          if (plano.pagamentoVisto !== versaoDoPagamento(atual, anexos.comprovanteId)) {
            throw new EstadoInvalido("O pagamento mudou. Atualize a página antes de estornar.");
          }
          if (!atual.pagoEm || !atual.pagamentoRegistradoEm) throw new EstadoInvalido("O registro do pagamento está incompleto.");
          await historico("pagamento_estornado", {
            pagoEm: dia(atual.pagoEm), contaCorrenteId: atual.contaCorrenteId, forma: atual.forma, valor: atual.valor.toFixed(2),
            pagamentoRegistradoEm: atual.pagamentoRegistradoEm.toISOString(), pagamentoRegistradoPorId: atual.pagamentoRegistradoPorId,
            comprovanteId: anexos.comprovanteId ?? null,
          }, plano.motivo);
          if (anexos.comprovanteId) await tx.anexoDeLancamento.update({
            where: { id: anexos.comprovanteId }, data: { substituidoEm: agora, substituidoPorId: principal.id },
          });
          await tx.lancamento.update({ where: { id }, data: {
            etapa: plano.etapa, pagoEm: null, pagamentoRegistradoEm: null, pagamentoRegistradoPorId: null,
            contaCorrenteId: null, forma: null, conciliacaoMarcada: false,
          } });
          return evento("financeiro.lancamento.pagamento_estornado", { comMotivo: true });
        case "registrar_pagamento":
          if (!atual.saldoEmAberto.eq(atual.valor) || !atual.valorAbatido.isZero()) throw new EstadoInvalido("Confira o saldo desta conta antes de pagar.");
          await travarSituacaoDaConta(tx, plano.contaCorrenteId, "pagar");
          await this.garantirConta(tx, plano.contaCorrenteId, atual.companyId);
          await tx.lancamento.update({
            where: { id },
            data: { etapa: plano.etapa, forma: plano.forma, contaCorrenteId: plano.contaCorrenteId, pagoEm: inicioDoDiaEmManaus(plano.pagoEm), pagamentoRegistradoEm: agora, pagamentoRegistradoPorId: principal.id },
          });
          return evento("financeiro.lancamento.pago", { forma: plano.forma });
        case "registrar_recebimento": {
          await this.garantirConta(tx, plano.contaCorrenteId, atual.companyId);
          const { saldo, ativas } = resumirBaixas(atual.valor, baixas);
          const valor = new Prisma.Decimal(plano.valor);
          const mudou = problemaDoSaldoEsperado(saldo, plano.saldoEsperado, plano.diferenca !== undefined || ativas.length > 0);
          if (mudou) semRecusa(mudou);
          const passa = problemaDoValorAcimaDoSaldo(baixas, saldo, valor);
          if (passa) semRecusa(passa);
          const baixa = semRecusa(planejarBaixa(atual.valor, saldo, valor, plano.diferenca));
          await gravarRecebimento(tx, baixa, { lancamentoId: id, empresa: atual.companyId, contaCorrenteId: plano.contaCorrenteId, dia: inicioDoDiaEmManaus(plano.recebidoEm), porId: principal.id, agora });
          if (!baixa.quita) mudanca = "recebido_em_parte";
          return evento("financeiro.lancamento.recebido", plano.diferenca ? { diferenca: plano.diferenca.tipo } : {});
        }
      }
    };
    await aplicar();
    // Quem estiver inscrito nos reflexos ouve o fato na mesma transação.
    await this.reflexos.aoMudar(tx, { lancamentoId: id, empresa: atual.companyId, tipo: atual.tipo, etapaAntes: atual.etapa, mudanca, porId: principal.id });
    return { notaFiscalCriada: notaCriada ? { id: notaCriada } : null };
  }

  /**
   * A mesma ação em vários lançamentos (Figma 02P e 02Q). Cada um é conferido e gravado à parte, pelo MESMO caminho da ação individual
   * (`executarAcao` e `editar`: uma transação por lançamento, com as mesmas regras, permissões, histórico e evento), e o que falha não
   * desfaz o que passou. Id que não existe ou que a pessoa não alcança volta como "não encontrado", igual nos dois casos.
   */
  async executarLote(lote: AcaoEmLote, principal: AuthPrincipal, papel: PapelNoFinanceiro, agora: Date): Promise<ResultadoDoLote> {
    const ids = [...new Set(lote.ids)];
    const alcancados = tiposVisiveis(papel, "todos");
    const lidos = await this.prisma.comContexto((tx) => tx.lancamento.findMany({
      where: { id: { in: ids } },
      select: { id: true, tipo: true, numero: true, origem: true },
    }));
    const porId = new Map(lidos.filter((l) => alcancados.includes(l.tipo)).map((l) => [l.id, l]));
    const resultados: ResultadoDoLote["resultados"] = [];
    for (const id of ids) {
      const linha = porId.get(id);
      if (!linha) {
        resultados.push({ id, codigo: CODIGO_DO_LANCAMENTO_NAO_ENCONTRADO, ok: false, erro: "Lançamento não encontrado." });
        continue;
      }
      const codigo = codigoDoLancamento(linha.tipo, linha.numero, linha.origem);
      try {
        await this.umDoLote(lote, linha, principal, papel, agora);
        resultados.push({ id, codigo, ok: true });
      } catch (erro) {
        if (!(erro instanceof ErroDeDominio)) this.logger.error(`ação em lote "${lote.acao}" falhou num lançamento: ${erro instanceof Error ? erro.message : String(erro)}`);
        resultados.push({ id, codigo, ok: false, erro: erro instanceof ErroDeDominio ? erro.mensagemParaUsuario : "Não foi possível concluir este lançamento. Tente de novo." });
      }
    }
    const passaram = resultados.filter((r) => r.ok).length;
    return { resultados, passaram, falharam: resultados.length - passaram };
  }

  private async umDoLote(
    lote: AcaoEmLote,
    linha: { id: string; tipo: TipoDeLancamento },
    principal: AuthPrincipal,
    papel: PapelNoFinanceiro,
    agora: Date,
  ): Promise<void> {
    if (!operaTipo(papel, linha.tipo)) throw new AcessoNegado("Você só consulta este tipo de lançamento.");
    switch (lote.acao) {
      case "aprovar":
        if (!papel.gerente) throw new AcessoNegado("Só a Gerente aprova.");
        await this.executarAcao(linha.id, { acao: "aprovar" }, principal, papel, agora);
        return;
      case "registrar_pagamento":
        await this.prisma.comContexto((tx) => this.executarAcaoNaTransacao(tx, linha.id, { acao: "pagar_em_lote", pagoEm: lote.pagoEm }, principal, papel, agora));
        return;
      case "mudar_responsavel":
        await this.editar(linha.id, { responsavelId: lote.responsavelId }, principal, papel);
        return;
    }
  }

  /**
   * Um anexo novo. Um `comprovante`, `nf` ou `boleto` marca o atual do mesmo tipo
   * como substituído (o gatilho do banco só deixa isso); nada se apaga.
   */
  async registrarAnexo(id: string, tipo: TipoDeAnexo, arquivo: ArquivoDoLancamento, principal: AuthPrincipal, papel: PapelNoFinanceiro, agora: Date, baixa?: Omit<EnviarAnexo, "tipo">): Promise<void> {
    return this.prisma.comContexto((tx) => this.registrarAnexoNaTransacao(tx, id, tipo, arquivo, principal, papel, agora, baixa));
  }

  async registrarAnexoNaTransacao(tx: Prisma.TransactionClient, id: string, tipo: TipoDeAnexo, arquivo: ArquivoDoLancamento, principal: AuthPrincipal, papel: PapelNoFinanceiro, agora: Date, baixa?: Omit<EnviarAnexo, "tipo">) {
    const atual = await this.travar(tx, id, papel);
    // A rota aceita a ação em pagar ou em receber: a que vale é a do tipo deste lançamento.
    if (!operaTipo(papel, atual.tipo)) throw new AcessoNegado("Você só consulta este tipo de lançamento.");
    if (atual.canceladoEm) throw new EstadoInvalido("O lançamento está cancelado.");
    // Sob a trava da linha: a aba desatualizada não troca o comprovante de quem já pagou ou recebeu.
    if (baixa?.paraBaixa) {
      const problema = problemaDoComprovanteDaBaixa(atual.etapa, baixa.paraBaixa);
      if (problema) semRecusa(problema);
      if (baixa.saldoEsperado !== undefined) {
        const mudou = problemaDoSaldoEsperado(resumirBaixas(atual.valor, await lerBaixas(tx, id)).saldo, baixa.saldoEsperado, false);
        if (mudou) semRecusa(mudou);
      }
    }
    const anterior = tipo === "documento" ? null : await tx.anexoDeLancamento.findFirst({ where: { lancamentoId: id, tipo, substituidoEm: null }, select: { id: true } });
    if (anterior) await tx.anexoDeLancamento.update({ where: { id: anterior.id }, data: { substituidoEm: agora, substituidoPorId: principal.id } });
    await tx.anexoDeLancamento.create({
      data: { lancamentoId: id, tipo, arquivoChave: arquivo.chave, arquivoNome: arquivo.nome, arquivoTamanho: arquivo.tamanho, arquivoTipo: arquivo.tipo, enviadoPorId: principal.id, enviadoEm: agora },
    });
    await tx.historicoDeLancamento.create({ data: { lancamentoId: id, tipo: anterior ? "anexo_substituido" : "anexo_enviado", porId: principal.id, dados: { anexo: tipo }, em: agora } });
    await this.registrar(tx, anterior ? "financeiro.anexo.substituido" : "financeiro.anexo.enviado", id, atual.companyId, principal, { tipo });
  }

  /**
   * O arquivo de um anexo, se o lançamento for visível para a pessoa. O comprovante
   * de um lançamento liquidado sai com o nome padronizado, como no .zip.
   */
  async arquivoDoAnexo(id: string, anexoId: string, papel: PapelNoFinanceiro): Promise<ArquivoDoLancamento> {
    const anexo = await this.prisma.comContexto((tx) => tx.anexoDeLancamento.findFirst({
      where: { id: anexoId, lancamentoId: id },
      select: {
        tipo: true, substituidoEm: true, arquivoChave: true, arquivoNome: true, arquivoTamanho: true, arquivoTipo: true,
        lancamento: { select: { tipo: true, numero: true, origem: true, valor: true, valorRecebido: true, liquidadoEm: true, clientId: true, fornecedor: { select: { nome: true } } } },
      },
    }));
    if (!anexo || !tiposVisiveis(papel, "todos").includes(anexo.lancamento.tipo)) throw new NaoEncontrado("Anexo não encontrado.");
    const l = anexo.lancamento;
    let nome = anexo.arquivoNome;
    if (anexo.tipo === "comprovante" && !anexo.substituidoEm && l.liquidadoEm) {
      const favorecido = l.tipo === "saida" ? l.fornecedor?.nome ?? "Fornecedor" : (l.clientId && (await this.nomesDeClientes([l.clientId])).get(l.clientId)) || "Cliente";
      nome = nomePadronizadoDoComprovante({ dia: l.liquidadoEm, codigo: codigoDoLancamento(l.tipo, l.numero, l.origem), favorecido, valor: (l.valorRecebido ?? l.valor).toFixed(2), mime: anexo.arquivoTipo });
    }
    return { chave: anexo.arquivoChave, nome, tamanho: anexo.arquivoTamanho, tipo: anexo.arquivoTipo };
  }

  /**
   * Cobrança manual (A7): entrada `gerada`, origem `cobranca_manual`, uma por cliente,
   * empresa e competência (o índice parcial do banco garante; a repetida é 409 com a
   * existente). O cliente tem de estar ativo, a categoria ser de receita da empresa e
   * as UCs serem do cliente.
   */
  /** O comprovante enviado junto com a criação: o anexo e a linha do tempo, na mesma transação do lançamento. */
  private async gravarComprovanteDaCriacao(tx: Prisma.TransactionClient, id: string, empresa: string, comprovante: ArquivoDoLancamento | null, principal: AuthPrincipal, agora: Date): Promise<void> {
    if (!comprovante) return;
    await tx.anexoDeLancamento.create({
      data: { lancamentoId: id, tipo: "comprovante", arquivoChave: comprovante.chave, arquivoNome: comprovante.nome, arquivoTamanho: comprovante.tamanho, arquivoTipo: comprovante.tipo, enviadoPorId: principal.id, enviadoEm: agora },
    });
    await tx.historicoDeLancamento.create({ data: { lancamentoId: id, tipo: "anexo_enviado", porId: principal.id, dados: { anexo: "comprovante" }, em: agora } });
    await this.registrar(tx, "financeiro.anexo.enviado", id, empresa, principal, { tipo: "comprovante" });
  }

  async criarCobranca(input: CriarCobranca, principal: AuthPrincipal, nascimento?: NascimentoDoLancamento): Promise<string> {
    try {
      return await this.prisma.comContexto(async (tx) => {
        const agora = nascimento?.agora ?? new Date();
        const jaRecebida = nascimento?.jaLiquidado === true;
        // As checagens do cliente e das UCs ficam na mesma transação da criação.
        const [cliente] = await tx.$queryRaw<{ ativo: boolean }[]>`SELECT plugga_security.cliente_ativo_para_financeiro(${input.clientId}::uuid) AS ativo`;
        if (!cliente?.ativo) throw new RequisicaoInvalida("Cliente não encontrado ou inativo.", [{ campo: "clientId", problema: "Escolha um cliente ativo do cadastro." }]);
        if (input.ucIds.length > 0) {
          const doCliente = await tx.$queryRaw<{ id: string }[]>`SELECT id FROM plugga_security.ucs_para_financeiro(${[input.clientId]}::uuid[])`;
          if (input.ucIds.some((id) => !doCliente.some((u) => u.id === id))) {
            throw new RequisicaoInvalida("Há UC que não é do cliente.", [{ campo: "ucIds", problema: "Escolha só UCs deste cliente." }]);
          }
        }
        await this.garantirCategoria(tx, input.categoriaId, input.empresa, "entrada");
        if (input.contaCorrenteId) await this.garantirConta(tx, input.contaCorrenteId, input.empresa);
        if (input.projetoId) await this.garantirProjeto(tx, input.projetoId, input.empresa);
        const responsavelId = await this.garantirResponsavel(tx, input.responsavelId, principal);
        const cobrado = new Prisma.Decimal(input.valor);
        const plano = jaRecebida ? semRecusa(planejarBaixa(cobrado, cobrado, new Prisma.Decimal(input.valorRecebido ?? input.valor), input.diferenca)) : null;
        // Recebida por inteiro nasce quitada, e o banco grava a baixa. Com diferença, nasce em aberto e recebe logo abaixo.
        const inteira = plano !== null && plano.quita && plano.abatimentos.length === 0;
        const hoje = inicioDoDiaEmManaus(diaEmManaus(agora));
        const criado = await tx.lancamento.create({
          data: {
            ...(nascimento ? { id: nascimento.id } : {}),
            tipo: "entrada",
            companyId: input.empresa,
            clientId: input.clientId,
            categoriaId: input.categoriaId,
            contaCorrenteId: input.contaCorrenteId ?? null,
            descricao: input.descricao,
            valor: cobrado,
            vencimento: inicioDoDiaEmManaus(input.vencimento),
            competencia: input.competencia,
            observacao: input.observacao ?? null,
            obraId: input.projetoId ?? null,
            // Já recebida: hoje, na conta escolhida (um INSERT só); sem isso, nasce gerada.
            ...(inteira
              ? { etapa: "recebida", recebidoEm: hoje, valorRecebido: plano.recebimento, recebimentoRegistradoEm: agora, recebimentoRegistradoPorId: principal.id }
              : { etapa: "gerada" }),
            origem: "cobranca_manual",
            criadoPorId: principal.id,
            responsavelId,
          },
          select: { id: true, companyId: true },
        });
        if (plano && !inteira) {
          await gravarRecebimento(tx, plano, { lancamentoId: criado.id, empresa: criado.companyId, contaCorrenteId: input.contaCorrenteId ?? null, dia: hoje, porId: principal.id, agora });
        }
        if (input.ucIds.length > 0) await tx.ucDeLancamento.createMany({ data: input.ucIds.map((consumerUnitId) => ({ lancamentoId: criado.id, consumerUnitId })) });
        await this.gravarComprovanteDaCriacao(tx, criado.id, criado.companyId, nascimento?.comprovante ?? null, principal, agora);
        await this.registrar(tx, "financeiro.lancamento.created", criado.id, criado.companyId, principal, { tipo: "entrada", origem: "cobranca_manual", ucs: input.ucIds.length, ...(jaRecebida ? { jaPago: true } : {}) });
        await this.reflexos.aoMudar(tx, { lancamentoId: criado.id, empresa: criado.companyId, tipo: "entrada", etapaAntes: "gerada", mudanca: "criado", porId: principal.id });
        if (jaRecebida) {
          await this.registrar(tx, "financeiro.lancamento.recebido", criado.id, criado.companyId, principal, { jaPago: true, ...(input.diferenca ? { diferenca: input.diferenca.tipo } : {}) });
          await this.reflexos.aoMudar(tx, { lancamentoId: criado.id, empresa: criado.companyId, tipo: "entrada", etapaAntes: "gerada", mudanca: plano?.quita ? "recebido" : "recebido_em_parte", porId: principal.id });
        }
        return criado.id;
      });
    } catch (erro) {
      if (erro instanceof Prisma.PrismaClientKnownRequestError && erro.code === "P2002") {
        const existente = await this.prisma.comContexto((tx) => tx.lancamento.findFirst({
          where: { tipo: "entrada", companyId: input.empresa, clientId: input.clientId, competencia: input.competencia, canceladoEm: null },
          select: { id: true, numero: true },
        }));
        const codigo = existente ? codigoDoLancamento("entrada", existente.numero) : null;
        throw new Conflito(
          codigo ? `Já existe a ${codigo} deste cliente nesta competência.` : "Já existe a cobrança deste cliente nesta competência.",
          [{ campo: "competencia", problema: "Uma cobrança por cliente e competência." }],
          // `codigo` já é a chave do envelope de erro: a existente vai dentro de `existente`.
          existente ? { existente: { codigo, id: existente.id } } : undefined,
        );
      }
      throw erro;
    }
  }

  /** Busca de clientes para a cobrança: só id, nome e as UCs. */
  async buscarClientesComUcs(busca: string): Promise<{ id: string; nome: string; ucs: { id: string; codigo: string }[] }[]> {
    const linhas = await this.prisma.comContexto((tx) => tx.$queryRaw<{ id: string; name: string }[]>`
      SELECT id, name FROM plugga_security.clientes_para_financeiro(${busca}, NULL::uuid[]) LIMIT 50`);
    const ucs = await this.ucsDosClientes(linhas.map((l) => l.id));
    return linhas.map((l) => ({ id: l.id, nome: l.name, ucs: ucs.get(l.id) ?? [] }));
  }

  /**
   * As cobranças (entradas) do cliente ainda não recebidas nem canceladas, só o saldo e o vencimento: a soma
   * e a divisão em vencidas são da regra pura. A transferência entre contas não é cobrança.
   */
  async cobrancasDoCliente(clientId: string): Promise<{ valor: string; vencimento: Date }[]> {
    const linhas = await this.prisma.comContexto((tx) => tx.lancamento.findMany({
      where: { tipo: "entrada", clientId, canceladoEm: null, etapa: { in: etapasEmAberto }, origem: { not: "transferencia" } },
      select: { saldoEmAberto: true, vencimento: true },
    }));
    return linhas.map((l) => ({ valor: l.saldoEmAberto.toFixed(2), vencimento: l.vencimento }));
  }

  /** F4: o valor da cobrança do mesmo cliente e empresa na competência anterior mais recente. */
  async sugestaoDeCobranca(empresa: CompanyKey, clientId: string, competencia: string): Promise<{ valor: string | null; competencia: string | null; codigo: string | null }> {
    const anterior = await this.prisma.comContexto((tx) => tx.lancamento.findFirst({
      where: { tipo: "entrada", companyId: empresa, clientId, canceladoEm: null, competencia: { lt: competencia } },
      orderBy: [{ competencia: "desc" }, { createdAt: "desc" }],
      select: { valor: true, competencia: true, numero: true },
    }));
    return anterior
      ? { valor: anterior.valor.toFixed(2), competencia: anterior.competencia, codigo: codigoDoLancamento("entrada", anterior.numero) }
      : { valor: null, competencia: null, codigo: null };
  }

  /**
   * Os comprovantes ATUAIS dos lançamentos pagos ou recebidos no período (pelo dia do
   * pagamento ou do recebimento), dos tipos que a pessoa alcança, com o nome padronizado.
   */
  async comprovantesDoPeriodo(
    filtro: { empresa?: CompanyKey; de: string; ate: string; tipos: TipoDeLancamento[] },
    limite: number,
  ): Promise<{ total: number; itens: (ArquivoDoLancamento & { nomePadronizado: string; data: Date })[] }> {
    const where: Prisma.AnexoDeLancamentoWhereInput = {
      tipo: "comprovante",
      substituidoEm: null,
      lancamento: {
        tipo: { in: filtro.tipos },
        canceladoEm: null,
        ...(filtro.empresa ? { companyId: filtro.empresa } : {}),
        // Semiaberto, até o início do dia seguinte: a liquidação com hora no último dia também entra.
        OR: [
          { liquidadoEm: { gte: inicioDoDiaEmManaus(filtro.de), lt: inicioDoDiaSeguinteEmManaus(filtro.ate) } },
          // A cobrança recebida em parte ainda não tem dia de quitação: vale o dia de cada recebimento.
          { liquidadoEm: null, baixas: { some: { tipo: "recebimento", estornadaEm: null, dia: { gte: inicioDoDiaEmManaus(filtro.de), lt: inicioDoDiaSeguinteEmManaus(filtro.ate) } } } },
        ],
      },
    };
    const [total, anexos] = await this.prisma.comContexto((tx) => Promise.all([
      tx.anexoDeLancamento.count({ where }),
      tx.anexoDeLancamento.findMany({ where, take: limite + 1, orderBy: [{ lancamento: { liquidadoEm: "asc" } }, { enviadoEm: "asc" }], select: SELECT_DO_COMPROVANTE_NO_ZIP }),
    ]));
    return { total, itens: await this.paraItensDoZip(anexos.slice(0, limite)) };
  }

  /**
   * Os comprovantes ATUAIS dos lançamentos escolhidos na lista (o "Baixar comprovantes" do lote), dos tipos que a pessoa alcança e fora os
   * cancelados. Quem não tem comprovante, não existe ou não é alcançado fica de fora, sem aviso de qual.
   */
  async comprovantesDosIds(ids: string[], tipos: TipoDeLancamento[], limite: number): Promise<{ total: number; itens: (ArquivoDoLancamento & { nomePadronizado: string; data: Date })[] }> {
    const where: Prisma.AnexoDeLancamentoWhereInput = {
      tipo: "comprovante",
      substituidoEm: null,
      lancamento: { id: { in: ids }, tipo: { in: tipos }, canceladoEm: null },
    };
    const [total, anexos] = await this.prisma.comContexto((tx) => Promise.all([
      tx.anexoDeLancamento.count({ where }),
      tx.anexoDeLancamento.findMany({ where, take: limite + 1, orderBy: [{ lancamento: { liquidadoEm: "asc" } }, { enviadoEm: "asc" }], select: SELECT_DO_COMPROVANTE_NO_ZIP }),
    ]));
    return { total, itens: await this.paraItensDoZip(anexos.slice(0, limite)) };
  }

  private async paraItensDoZip(anexos: Prisma.AnexoDeLancamentoGetPayload<{ select: typeof SELECT_DO_COMPROVANTE_NO_ZIP }>[]): Promise<(ArquivoDoLancamento & { nomePadronizado: string; data: Date })[]> {
    const clientes = await this.nomesDeClientes(anexos.map((a) => a.lancamento.clientId));
    return anexos.map((a) => {
      const l = a.lancamento;
      const favorecido = l.tipo === "saida" ? l.fornecedor?.nome ?? "Fornecedor" : (l.clientId && clientes.get(l.clientId)) || "Cliente";
      return {
        chave: a.arquivoChave, nome: a.arquivoNome, tamanho: a.arquivoTamanho, tipo: a.arquivoTipo, data: a.enviadoEm,
        nomePadronizado: nomePadronizadoDoComprovante({ dia: l.liquidadoEm ?? a.enviadoEm, codigo: codigoDoLancamento(l.tipo, l.numero, l.origem), favorecido, valor: (l.valorRecebido ?? l.valor).toFixed(2), mime: a.arquivoTipo }),
      };
    });
  }

  /** As UCs dos clientes, pela função (o Financeiro não lê o CRM). */
  private async ucsDosClientes(clientes: string[]): Promise<Map<string, { id: string; codigo: string }[]>> {
    if (clientes.length === 0) return new Map();
    const linhas = await this.prisma.comContexto((tx) => tx.$queryRaw<{ id: string; client_id: string; code: string }[]>`
      SELECT id, client_id, code FROM plugga_security.ucs_para_financeiro(${clientes}::uuid[])`);
    const porCliente = new Map<string, { id: string; codigo: string }[]>();
    for (const l of linhas) porCliente.set(l.client_id, [...(porCliente.get(l.client_id) ?? []), { id: l.id, codigo: l.code }]);
    return porCliente;
  }

  // ------------------------------------------------------------ apoio

  /** SELECT … FOR UPDATE: duas requisições ao mesmo lançamento passam uma de cada vez. */
  private async travar(tx: Prisma.TransactionClient, id: string, papel: PapelNoFinanceiro) {
    const linhas = await tx.$queryRaw<{ id: string }[]>`SELECT id FROM public.lancamentos WHERE id = ${id}::uuid FOR UPDATE`;
    const linha = linhas.length === 0 ? null : await tx.lancamento.findUnique({
      where: { id },
      select: {
        tipo: true, etapa: true, canceladoEm: true, vencimento: true, companyId: true, origem: true, pedidoDeCompraId: true, clientId: true, valor: true, obraId: true,
        saldoEmAberto: true, valorAbatido: true, updatedAt: true, pagoEm: true, pagamentoRegistradoEm: true, pagamentoRegistradoPorId: true,
        fornecedorId: true, categoriaId: true, contaCorrenteId: true, descricao: true, forma: true, observacao: true, responsavelId: true,
      },
    });
    if (!linha || !tiposVisiveis(papel, "todos").includes(linha.tipo)) throw new NaoEncontrado("Lançamento não encontrado.");
    return linha;
  }


  private async garantirFornecedor(tx: Prisma.TransactionClient, id: string): Promise<void> {
    const f = await tx.fornecedor.findUnique({ where: { id }, select: { ativo: true } });
    if (!f) throw new RequisicaoInvalida("Fornecedor não encontrado.", [{ campo: "fornecedorId", problema: "Escolha um fornecedor do cadastro." }]);
    if (!f.ativo) throw new RequisicaoInvalida("Fornecedor inativo.", [{ campo: "fornecedorId", problema: "O fornecedor está inativo." }]);
  }

  private async garantirCategoria(tx: Prisma.TransactionClient, id: string, empresa: string, tipo: TipoDeLancamento): Promise<void> {
    const c = await tx.categoriaFinanceira.findUnique({ where: { id }, select: { companyId: true, tipo: true, ativa: true } });
    const problema = !c ? "Escolha uma categoria da empresa."
      : c.companyId !== empresa ? "A categoria é de outra empresa."
      : c.tipo !== (tipo === "saida" ? "despesa" : "receita") ? (tipo === "saida" ? "Conta a pagar usa categoria de despesa." : "Cobrança usa categoria de receita.")
      : !c.ativa ? "A categoria está inativa." : null;
    if (problema) throw new RequisicaoInvalida(problema, [{ campo: "categoriaId", problema }]);
  }

  /** O projeto do lançamento: existe, está ativo e é da mesma empresa (PLU-362, D7). O banco repete a regra (FK composta e gatilho). */
  private async garantirProjeto(tx: Prisma.TransactionClient, id: string, empresa: string): Promise<void> {
    const p = await tx.obra.findUnique({ where: { id }, select: { companyId: true, ativa: true } });
    const problema = !p ? "Escolha um projeto da empresa."
      : p.companyId !== empresa ? "O projeto é de outra empresa."
      : !p.ativa ? "O projeto está inativo." : null;
    if (problema) throw new RequisicaoInvalida(problema, [{ campo: "projetoId", problema }]);
  }

  private async nomesDosProjetos(tx: Prisma.TransactionClient, ids: (string | null)[]): Promise<Map<string, string>> {
    const unicos = [...new Set(ids.filter((id): id is string => id !== null))];
    if (unicos.length === 0) return new Map();
    const obras = await tx.obra.findMany({ where: { id: { in: unicos } }, select: { id: true, nome: true } });
    return new Map(obras.map((o) => [o.id, o.nome]));
  }

  private async garantirConta(tx: Prisma.TransactionClient, id: string, empresa: string): Promise<void> {
    const c = await tx.contaCorrente.findUnique({ where: { id }, select: { companyId: true, ativa: true } });
    const problema = !c ? "Escolha uma conta corrente da empresa."
      : c.companyId !== empresa ? "A conta corrente é de outra empresa."
      : !c.ativa ? "A conta corrente está inativa." : null;
    if (problema) throw new RequisicaoInvalida(problema, [{ campo: "contaCorrenteId", problema }]);
  }

  /** O filtro da tela: tipos visíveis, empresa, busca, vencimento e situação. */
  private async filtro(query: ListarLancamentosQuery | QuadroFinanceiroQuery, tipos: TipoDeLancamento[], agora: Date): Promise<Prisma.LancamentoWhereInput> {
    const hoje = inicioDoDiaEmManaus(dia(agora));
    const condicoes: Prisma.LancamentoWhereInput[] = [{ tipo: { in: tipos } }];
    if (query.empresa) condicoes.push({ companyId: query.empresa });
    if ("clientId" in query && query.clientId) condicoes.push({ tipo: "entrada", clientId: query.clientId });

    const situacao = condicaoDaSituacao("situacao" in query ? query.situacao : undefined);
    // O Status da tela (abas e filtro avançado) é outra via para o mesmo recorte; os dois juntos o contrato já recusa.
    const status = "status" in query ? query.status : undefined;
    condicoes.push({ canceladoEm: situacao.cancelado || status === "cancelados" ? { not: null } : null });
    if (status) condicoes.push(ondeDoStatus(status, hoje));
    // Filtros avançados (Figma 02O), comuns à lista e ao quadro.
    if (query.categoriaId) condicoes.push({ categoriaId: query.categoriaId });
    if (query.projetoId) condicoes.push({ obraId: query.projetoId });
    if (query.contaCorrenteId) condicoes.push({ contaCorrenteId: query.contaCorrenteId });
    if (query.responsavelId) condicoes.push({ responsavelId: query.responsavelId });
    // As duas pontas valem inclusive: do início do dia de `venceDe` até o fim do dia de `venceAte`, em Manaus.
    if (query.venceDe) condicoes.push({ vencimento: { gte: inicioDoDiaEmManaus(query.venceDe) } });
    if (query.venceAte) condicoes.push({ vencimento: { lt: inicioDoDiaSeguinteEmManaus(query.venceAte) } });
    if (situacao.tipos) condicoes.push({ tipo: { in: situacao.tipos } });
    if (situacao.etapas) condicoes.push({ etapa: { in: situacao.etapas } });
    if (situacao.emAberto || situacao.vencido) condicoes.push({ etapa: { in: etapasEmAberto } });
    if (situacao.vencido) condicoes.push({ vencimento: { lt: hoje } });
    if (situacao.transferencias) condicoes.push({ origem: "transferencia" });
    if (query.pagoSemAprovacao !== undefined) {
      const semAprovacao: Prisma.LancamentoWhereInput = { tipo: "saida", origem: { in: [...origensPagasSemAprovacao] } };
      condicoes.push(query.pagoSemAprovacao ? semAprovacao : { NOT: semAprovacao });
    }

    if (query.vencimento) {
      condicoes.push({ etapa: { in: etapasEmAberto } }, { canceladoEm: null });
      const ate = (dias: number) => new Date(hoje.getTime() + dias * DIA_MS);
      condicoes.push(
        query.vencimento === "vencidos" ? { vencimento: { lt: hoje } }
          : query.vencimento === "hoje" ? { vencimento: { gte: hoje, lt: ate(1) } }
          : query.vencimento === "7" ? { vencimento: { gte: hoje, lt: ate(8) } }
          : { vencimento: { lte: inicioDoDiaEmManaus(fimDoMesEmManaus(agora)) } },
      );
    }

    if (query.busca && query.busca.length > 0) {
      const busca = query.busca;
      const ou: Prisma.LancamentoWhereInput[] = [
        { descricao: { contains: busca, mode: "insensitive" } },
        { fornecedor: { nome: { contains: busca, mode: "insensitive" } } },
      ];
      const numero = numeroDaBusca(busca);
      if (numero) {
        ou.push({
          numero: numero.numero,
          ...(numero.tipo ? { tipo: numero.tipo } : {}),
          ...(numero.transferencia === true ? { origem: "transferencia" } : numero.transferencia === false ? { origem: { not: "transferencia" } } : {}),
        });
      }
      const clientes = await this.buscarClientes(busca);
      if (clientes.length > 0) ou.push({ clientId: { in: clientes } });
      condicoes.push({ OR: ou });
    }
    return { AND: condicoes };
  }

  /**
   * Metric cards até o fim do mês corrente, do que está em aberto, recortados
   * pela empresa e pelo que a pessoa alcança.
   */
  async resumo(papel: PapelNoFinanceiro, empresa: CompanyKey | undefined, agora: Date): Promise<ResumoDosLancamentos> {
    const ateDia = fimDoMesEmManaus(agora);
    const ate = inicioDoDiaEmManaus(ateDia);
    const hoje = inicioDoDiaEmManaus(dia(agora));
    // A transferência entre contas não é receita nem despesa: fora dos cards (as pernas já nascem liquidadas).
    const base: Prisma.LancamentoWhereInput = { ...ONDE_EM_ABERTO, ...(empresa ? { companyId: empresa } : {}) };
    const tipos = tiposVisiveis(papel, "todos");
    const [ateOFim, vencidos, paraAprovar, saldos] = await this.prisma.comContexto((tx) => Promise.all([
      tx.lancamento.groupBy({ by: ["tipo"], where: { ...base, tipo: { in: tipos }, vencimento: { lte: ate } }, _sum: { saldoEmAberto: true }, _count: { _all: true } }),
      tx.lancamento.groupBy({ by: ["tipo"], where: { ...base, tipo: { in: tipos }, vencimento: { lt: hoje } }, _sum: { saldoEmAberto: true }, _count: { _all: true }, _min: { vencimento: true } }),
      papel.saidas ? tx.lancamento.count({ where: { ...base, tipo: "saida", etapa: "aberta", vencimento: { lte: ate } } }) : Promise.resolve(0),
      this.saldosDasContas(tx, empresa),
    ]));
    const soma = (grupos: { tipo: TipoDeLancamento; _sum: { saldoEmAberto: Prisma.Decimal | null } }[], tipo: TipoDeLancamento) =>
      grupos.find((g) => g.tipo === tipo)?._sum.saldoEmAberto ?? ZERO;
    const quantidade = (tipo: TipoDeLancamento) => ateOFim.find((g) => g.tipo === tipo)?._count._all ?? 0;
    const aReceber = soma(ateOFim, "entrada");
    const aPagar = soma(ateOFim, "saida");
    // O saldo é do Plugga OS (PLU-339, C4): o saldo inicial de cada conta mais o conciliado depois.
    const comSaldo = saldos.filter((c) => c.saldo !== null);
    const saldoNasContas = comSaldo.length > 0 ? comSaldo.reduce((t, c) => t.add(c.saldo!), ZERO) : null;
    const contasSemSaldoInicial = saldos.length - comSaldo.length;
    const vencidoReceber = papel.entradas ? soma(vencidos, "entrada") : null;
    const vencidoPagar = papel.saidas ? soma(vencidos, "saida") : null;
    const maisAntigo = vencidos.map((g) => g._min.vencimento).filter((d): d is Date => d !== null).sort((a, b) => a.getTime() - b.getTime())[0];
    return {
      ate: ateDia,
      aReceber: papel.entradas ? { valor: aReceber.toFixed(2), quantidade: quantidade("entrada") } : null,
      aPagar: papel.saidas ? { valor: aPagar.toFixed(2), quantidade: quantidade("saida"), paraAprovar } : null,
      saldoProjetado: papel.saidas && papel.entradas
        ? { valor: (saldoNasContas ?? ZERO).add(aReceber).sub(aPagar).toFixed(2), saldoNasContas: saldoNasContas?.toFixed(2) ?? null, contasSemSaldoInicial }
        : null,
      vencidos: {
        valor: (vencidoReceber ?? ZERO).add(vencidoPagar ?? ZERO).toFixed(2),
        aReceber: vencidoReceber?.toFixed(2) ?? null,
        aPagar: vencidoPagar?.toFixed(2) ?? null,
        quantidadeAReceber: papel.entradas ? (vencidos.find((g) => g.tipo === "entrada")?._count._all ?? 0) : null,
        quantidadeAPagar: papel.saidas ? (vencidos.find((g) => g.tipo === "saida")?._count._all ?? 0) : null,
        maisAntigo: maisAntigo ? dia(maisAntigo) : null,
      },
    };
  }

  /** O "Caixa dia a dia" da Visão geral: o que vence em aberto, dia a dia, até o fim do mês (ver `montarCaixaDiaADia`). */
  async caixaDiaADia(papel: PapelNoFinanceiro, empresa: CompanyKey | undefined, agora: Date): Promise<CaixaDiaADia> {
    const hoje = dia(agora);
    const ate = fimDoMesEmManaus(agora);
    const base: Prisma.LancamentoWhereInput = { ...ONDE_EM_ABERTO, ...(empresa ? { companyId: empresa } : {}) };
    const tipos = tiposVisiveis(papel, "todos");
    const veSaldo = papel.saidas && papel.entradas;
    const [grupos, saldos] = await this.prisma.comContexto((tx) => Promise.all([
      tipos.length > 0
        ? tx.lancamento.groupBy({ by: ["tipo", "vencimento"], where: { ...base, tipo: { in: tipos }, vencimento: { lte: inicioDoDiaEmManaus(ate) } }, _sum: { saldoEmAberto: true } })
        : Promise.resolve([]),
      veSaldo ? this.saldosDasContas(tx, empresa) : Promise.resolve([]),
    ]));
    const comSaldo = saldos.filter((c) => c.saldo !== null);
    const saldoHoje = comSaldo.length > 0 ? comSaldo.reduce((t, c) => t.add(c.saldo!), ZERO).toFixed(2) : null;
    const somas = grupos.map((g) => ({ tipo: g.tipo, dia: dia(g.vencimento), valor: (g._sum.saldoEmAberto ?? ZERO).toFixed(2) }));
    return { hoje, ate, ...montarCaixaDiaADia(somas, { hoje, ate, saldoHoje, saidas: papel.saidas, entradas: papel.entradas }), alcance: { saidas: papel.saidas, entradas: papel.entradas } };
  }

  private async buscarClientes(busca: string): Promise<string[]> {
    if (busca.trim().length < 2) return [];
    const linhas = await this.prisma.comContexto((tx) => tx.$queryRaw<{ id: string }[]>`
      SELECT id FROM plugga_security.clientes_para_financeiro(${busca}, NULL::uuid[])`);
    return linhas.map((l) => l.id);
  }

  /** O Financeiro não lê `clients` (é do CRM): só id e nome, pela função. */
  private async nomesDeClientes(ids: (string | null)[]): Promise<NomesDeClientes> {
    const unicos = [...new Set(ids.filter((id): id is string => id !== null))];
    if (unicos.length === 0) return new Map();
    const linhas = await this.prisma.comContexto((tx) => tx.$queryRaw<{ id: string; name: string }[]>`
      SELECT id, name FROM plugga_security.clientes_para_financeiro(NULL, ${unicos}::uuid[])`);
    return new Map(linhas.map((l) => [l.id, l.name]));
  }

  /**
   * O pedido de compra de cada conta (W3): número e valor original. Quem só tem o
   * Financeiro não lê Compras, então vem pela função, como o nome dos clientes.
   */
  private async pedidosDasContas(linhas: readonly { pedidoDeCompraId: string | null }[]): Promise<PedidosDasContas> {
    const ids = [...new Set(linhas.map((l) => l.pedidoDeCompraId).filter((id): id is string => id !== null))];
    if (ids.length === 0) return new Map();
    const encontrados = await this.prisma.comContexto((tx) => tx.$queryRaw<{ id: string; numero: number; valor: Prisma.Decimal }[]>`
      SELECT id, numero, valor FROM plugga_security.pedidos_das_contas(${ids}::uuid[])`);
    return new Map(encontrados.map((p) => [p.id, { id: p.id, numero: p.numero, valor: p.valor.toFixed(2) }]));
  }

  private paraResumo(l: LinhaDoLancamento, clientes: NomesDeClientes, agora: Date, papel: PapelNoFinanceiro, pedidos: PedidosDasContas = new Map()): LancamentoResumo {
    const t = l.transferencia;
    // Na perna da transferência, o favorecido é a outra conta.
    const outraConta = t ? (l.tipo === "saida" ? t.contaDestino : t.contaOrigem) : null;
    const favorecido = outraConta
      ? { tipo: "conta" as const, id: outraConta.id, nome: outraConta.nome }
      : l.tipo === "saida"
        ? { tipo: "fornecedor" as const, id: l.fornecedor?.id ?? l.fornecedorId ?? "", nome: l.fornecedor?.nome ?? "Fornecedor" }
        : { tipo: "cliente" as const, id: l.clientId ?? "", nome: (l.clientId && clientes.get(l.clientId)) || "Cliente" };
    return {
      id: l.id,
      tipo: l.tipo,
      codigo: codigoDoLancamento(l.tipo, l.numero, l.origem),
      empresa: l.companyId as CompanyKey,
      etapa: l.etapa,
      coluna: colunaDoLancamento(l.etapa),
      emCobranca: emCobranca(l, agora),
      cancelado: l.canceladoEm !== null,
      favorecido,
      categoria: l.categoria,
      contaCorrente: l.contaCorrente,
      projeto: l.obra,
      responsavel: pessoa(l.responsavel),
      descricao: l.descricao,
      valor: l.valor.toFixed(2),
      saldoEmAberto: l.saldoEmAberto.toFixed(2),
      valorRecebido: l.valorRecebido?.toFixed(2) ?? null,
      valorVigente: l.valorVigente.toFixed(2),
      vencimento: dia(l.vencimento),
      competencia: l.competencia,
      prazo: prazoDoLancamento(l, agora),
      quantidadeDeUcs: l._count.ucs,
      liquidadoEm: l.liquidadoEm ? dia(l.liquidadoEm) : null,
      anexos: l._count.anexos,
      comprovante: comprovanteAtual(l.anexos),
      ...(l.etapa === "paga" && podeEstornarPagamento(papel) && !problemaDoEstorno(l)
        ? { pagamentoVisto: versaoDoPagamento(l, l.anexos.find((a) => a.tipo === "comprovante" && !a.substituidoEm)?.id) } : {}),
      ...(regraDaContaDoPedido(l)?.pagamentoBloqueado ? { pagamentoBloqueado: true as const } : {}),
      origem: { tipo: l.origem, pedidoDeCompra: (l.pedidoDeCompraId && pedidos.get(l.pedidoDeCompraId))
        || (l.pedidoDeCompra && { id: l.pedidoDeCompra.id, numero: l.pedidoDeCompra.numero }) },
      pagoSemAprovacao: pagoSemAprovacao(l),
      ...(t ? { transferencia: { id: t.id, codigo: codigoDaTransferencia(t.numero), sentido: l.tipo } } : {}),
      createdAt: l.createdAt.toISOString(),
      forma: l.forma,
    };
  }

  private paraDetalhe(
    l: LinhaDoDetalhe,
    clientes: NomesDeClientes,
    ucsDoCliente: Map<string, { id: string; codigo: string }[]>,
    papel: PapelNoFinanceiro,
    agora: Date,
    pedidos: PedidosDasContas = new Map(),
    nota: NotaDaFicha | null = null,
    pagadores = new Map<string, { id: string; name: string }>(),
  ): Lancamento {
    const registro = (por: { id: string; name: string } | null, em: Date | null) => (em ? { por: pessoa(por), em: em.toISOString() } : null);
    const resumo = this.paraResumo(l, clientes, agora, papel, pedidos);
    const anexos: AnexosAtuais = {
      comprovante: l.anexos.some((a) => a.tipo === "comprovante" && !a.substituidoEm),
      boleto: l.anexos.some((a) => a.tipo === "boleto" && !a.substituidoEm),
    };
    const diaDoComprovante = l.pagoEm ?? l.recebidoEm;
    const arquivos = l.anexos.map((a) => ({
      id: a.id,
      tipo: a.tipo,
      nome: a.arquivoNome,
      nomePadronizado: a.tipo === "comprovante" && !a.substituidoEm && diaDoComprovante
        ? nomePadronizadoDoComprovante({ dia: diaDoComprovante, codigo: resumo.codigo, favorecido: resumo.favorecido.nome, valor: (l.valorRecebido ?? l.valor).toFixed(2), mime: a.arquivoTipo })
        : null,
      tamanhoBytes: a.arquivoTamanho,
      mime: a.arquivoTipo,
      url: `/financeiro/lancamentos/${l.id}/anexos/${a.id}`,
      enviado: { por: pessoa(a.enviadoPor), em: a.enviadoEm.toISOString() },
      substituido: a.substituidoEm ? { por: pessoa(a.substituidoPor), em: a.substituidoEm.toISOString() } : null,
    }));
    const doCliente = l.clientId ? ucsDoCliente.get(l.clientId) ?? [] : [];
    const listadas = new Set(l.ucs.map((u) => u.consumerUnitId));
    const estado = { ...l, houveEstorno: l._count.historico > 0, contagemDeBaixas: contarBaixas(l.baixas) };
    const estorna = !ehTransferencia(l) && podeExecutar(papel, l, "estornar_baixa");
    return {
      ...resumo,
      baixas: l.baixas.map((b) => ({
        id: b.id,
        tipo: b.tipo,
        valor: b.valor.toFixed(2),
        dia: dia(b.dia),
        contaCorrente: b.contaCorrente,
        motivo: b.motivo,
        corrigeId: b.corrigeId,
        registrada: { por: pessoa(b.registradaPor), em: b.registradaEm.toISOString() },
        conciliada: b.conciliadaEm !== null,
        estornada: b.estornadaEm ? { por: pessoa(b.estornadaPor), em: b.estornadaEm.toISOString(), motivo: b.estornoMotivo ?? "" } : null,
        podeEstornar: estorna && b.estornadaEm === null && b.conciliadaEm === null,
      })),
      recebidoAMenorSemMotivo: l.recebidoAMenorLegado,
      forma: l.forma,
      observacao: l.observacao,
      marcos: {
        criado: { por: pessoa(l.criadoPor), em: l.createdAt.toISOString() },
        aprovado: registro(l.aprovadoPor, l.aprovadoEm),
        pago: l.pagoEm && l.pagamentoRegistradoEm
          ? { por: pessoa(l.pagamentoRegistradoPor), em: l.pagamentoRegistradoEm.toISOString(), pagoEm: dia(l.pagoEm) }
          : null,
        recebido: l.recebidoEm && l.recebimentoRegistradoEm && l.valorRecebido
          ? { por: pessoa(l.recebimentoRegistradoPor), em: l.recebimentoRegistradoEm.toISOString(), recebidoEm: dia(l.recebidoEm), valor: l.valorRecebido.toFixed(2) }
          : null,
        conciliado: registro(l.conciliadoPor, l.conciliadoEm),
        cancelado: l.canceladoEm ? { por: pessoa(l.canceladoPor), em: l.canceladoEm.toISOString(), motivo: l.cancelamentoMotivo ?? "" } : null,
      },
      // A perna da transferência não muda (o par não diverge): sem ações nem edição.
      acoesPermitidas: ehTransferencia(l) ? [] : acoesPermitidas(estado, papel, anexos, agora),
      podeEditar: !ehTransferencia(l) && podeEditar(l, papel),
      podeEditarProjeto: podeEditarProjeto(l, papel),
      updatedAt: l.updatedAt.toISOString(),
      arquivos,
      comprovanteAtual: arquivos.find((a) => a.tipo === "comprovante" && !a.substituido) ?? null,
      linhaDoTempo: linhaDoTempo(l, l.historico.map((h) => ({ tipo: h.tipo, em: h.em, por: h.por, dados: h.dados, texto: h.texto })), pagadores),
      // A nota viva vinculada é a NF; sem ela, o registro anterior ao cadastro de notas (só leitura).
      nf: nota
        ? { numero: nota.numero, serie: nota.serie, notaId: nota.id, legado: false, registrada: { por: nota.registrada_por_nome ? { id: nota.registrada_por_id, nome: nota.registrada_por_nome } : null, em: nota.registrada_em.toISOString() },
            arquivo: nota.arquivo_nome && nota.arquivo_tamanho && nota.arquivo_tipo ? { nome: nota.arquivo_nome, formato: nota.arquivo_tipo === "application/pdf" ? "pdf" as const : "xml" as const, tamanho: nota.arquivo_tamanho } : null }
        : l.nfNumero && l.nfRegistradaEm
          ? { numero: l.nfNumero, serie: null, notaId: null, legado: true, registrada: { por: pessoa(l.nfRegistradaPor), em: l.nfRegistradaEm.toISOString() } }
          : null,
      envio: l.enviadoEm && l.envioCanal ? { por: pessoa(l.enviadoPor), em: l.enviadoEm.toISOString(), canal: l.envioCanal } : null,
      cobrancas: l.historico.filter((h) => h.tipo === "cobranca_registrada").map((h) => ({
        por: pessoa(h.por), em: h.em.toISOString(), canal: String((h.dados as { canal?: string }).canal ?? ""), nota: h.texto,
      })),
      ucs: doCliente.filter((u) => listadas.has(u.id)),
      pendencias: l.canceladoEm || ehTransferencia(l) ? [] : pendenciasDoLancamento(l, anexos),
      // No detalhe, a transferência completa (as duas contas e a outra perna) no lugar da do resumo.
      transferencia: l.transferencia ? this.transferenciaDoDetalhe(l) : undefined,
    };
  }

  private transferenciaDoDetalhe(l: LinhaDoDetalhe): NonNullable<Lancamento["transferencia"]> {
    const t = l.transferencia!;
    return {
      id: t.id, codigo: codigoDaTransferencia(t.numero), sentido: l.tipo, contaOrigem: t.contaOrigem, contaDestino: t.contaDestino,
      outraPerna: outraPernaDaTransferencia(l, t.numero, t.pernas),
    };
  }

  private registrar(
    tx: Prisma.TransactionClient,
    eventName: NomeDeEventoDoCatalogo,
    entityId: string,
    companyId: string,
    principal: AuthPrincipal,
    payload: Record<string, unknown>,
  ): Promise<void> {
    return this.auditoria.append(tx, {
      eventName,
      entityType: "lancamento",
      entityId,
      companyId,
      actorType: principal.kind === "user" ? "user" : "agent",
      actorId: principal.id,
      payload,
      occurredAt: new Date(),
    });
  }
}

