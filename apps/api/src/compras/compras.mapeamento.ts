import type { pagamentoAtual } from "./pagamento-da-compra";
import { saldoManual } from "./recebimento";
import type { Prisma } from "@prisma/client";
import {
  etapasDeCompra,
  type ArquivoDeCompra,
  type CotacaoDeCompra,
  type EtapaDeCompra,
  type PassagemDeEtapa,
  type PedidoDeCompra,
  type PedidoDeCompraResumo,
  type QuadroDeComprasResposta,
} from "@plugga/shared";

import { coberturaPeloEstoque } from "../estoque/estoque.rules";
import { acoesPermitidas, aceitaCotacao, problemaDaEdicao, situacaoDoPedido, somarValores, type PapelEmCompras } from "./compras.rules";
import { diaEmManaus, situacaoDoPrazo } from "./dias-uteis";

/**
 * Conversão das linhas do banco nos contratos de Compras (PLU-327). Pura: o
 * nome dos clientes chega pronto (vem de uma função de segurança, não de join)
 * e o instante "agora" é parâmetro.
 */

const PESSOA = { select: { id: true, name: true } } as const;

export const INCLUDE_DO_RESUMO = {
  solicitante: PESSOA,
  responsavel: PESSOA,
  obra: { select: { id: true, nome: true } },
  etapas: { where: { saiuEm: null }, select: { entrouEm: true, prazoEm: true } },
  _count: { select: { cotacoes: true, recebimentos: true } },
} satisfies Prisma.PedidoDeCompraInclude;

/** O resumo com o que o card mostra. O Prisma busca cada relação em lote, sem uma consulta por pedido. */
export const INCLUDE_DO_CARTAO = {
  ...INCLUDE_DO_RESUMO,
  itens: {
    orderBy: [{ createdAt: "asc" }, { id: "asc" }],
    select: {
      quantidade: true,
      unidade: true,
      itemDeEstoque: { select: { id: true, categoria: true, unidade: true, emEstoque: true, reservado: true, ativo: true, companyId: true } },
    },
  },
  cotacoes: { select: { id: true, valor: true, valorFrete: true, condicoesPagamento: true, fornecedor: { select: { nome: true } } } },
} satisfies Prisma.PedidoDeCompraInclude;

/** Cadastros que a pessoa abre fora de Compras: decidem os detalhes que só eles mostram. */
export type CadastrosVisiveis = { fornecedores: boolean; estoque: boolean };
const NENHUM_CADASTRO: CadastrosVisiveis = { fornecedores: false, estoque: false };

export const INCLUDE_DO_DETALHE = {
  solicitante: PESSOA,
  responsavel: PESSOA,
  criadoPor: PESSOA,
  estoqueDecididoPor: PESSOA,
  selecionouCotacao: PESSOA,
  aprovou: PESSOA,
  pagamentoRegistradoPor: PESSOA,
  recebimentoConfirmadoPor: PESSOA,
  canceladoPor: PESSOA,
  obra: { select: { id: true, nome: true } },
  itens: { orderBy: [{ createdAt: "asc" }, { id: "asc" }], include: { itemDeEstoque: { select: { id: true, codigo: true, nome: true, categoria: true } } } },
  cotacoes: { include: { fornecedor: { select: { id: true, nome: true, ativo: true, categoria: true } }, criadoPor: PESSOA }, orderBy: { createdAt: "asc" } },
  etapas: { include: { responsavel: PESSOA, saiuPor: PESSOA }, orderBy: { entrouEm: "asc" } },
  notas: true,
  recebimentos: { include: { registradoPor: PESSOA, linhas: true }, orderBy: [{ registradoEm: "asc" }, { id: "asc" }] },
  movimentacoesDeEstoque: { where: { tipo: "entrada", origem: "compra" }, select: { itemId: true, quantidade: true } },
  // Só o atual: os substituídos ficam guardados, mas a tela mostra o vigente.
  comprovantes: { where: { substituidoEm: null }, take: 1 },
} satisfies Prisma.PedidoDeCompraInclude;

export type LinhaDoResumo = Prisma.PedidoDeCompraGetPayload<{ include: typeof INCLUDE_DO_RESUMO }>;
export type LinhaDoCartao = Prisma.PedidoDeCompraGetPayload<{ include: typeof INCLUDE_DO_CARTAO }>;
export type LinhaDoDetalhe = Prisma.PedidoDeCompraGetPayload<{ include: typeof INCLUDE_DO_DETALHE }>;
export type NomesDeClientes = ReadonlyMap<string, string>;

type Usuario = { id: string; name: string } | null;
const pessoa = (usuario: Usuario) => (usuario ? { id: usuario.id, nome: usuario.name } : null);
const registro = (usuario: Usuario, em: Date | null) => (em ? { por: pessoa(usuario), em: em.toISOString() } : null);
const valor = (decimal: Prisma.Decimal | null) => (decimal === null ? null : decimal.toFixed(2));

export const urlDoAnexoDaCotacao = (pedidoId: string, cotacaoId: string) => `/suprimentos/compras/pedidos/${pedidoId}/cotacoes/${cotacaoId}/arquivo`;
export const urlDoComprovante = (pedidoId: string) => `/suprimentos/compras/pedidos/${pedidoId}/comprovante`;

function destino(linha: { reposicaoEstoque: boolean; destino: LinhaDoResumo["destino"]; obra: { id: string; nome: string } | null; clientId: string | null }, clientes: NomesDeClientes) {
  return {
    tipo: linha.reposicaoEstoque ? "estoque" as const : linha.destino,
    obra: linha.obra ? { id: linha.obra.id, nome: linha.obra.nome } : null,
    cliente: linha.clientId ? { id: linha.clientId, nome: clientes.get(linha.clientId) ?? "Cliente" } : null,
  };
}

export function paraResumo(linha: LinhaDoResumo, clientes: NomesDeClientes, agora: Date): PedidoDeCompraResumo {
  const aberta = linha.etapas[0] ?? null;
  const situacao = situacaoDoPedido(linha);
  const emAndamento = situacao === "em_andamento" && aberta;
  return {
    id: linha.id,
    empresa: linha.companyId as PedidoDeCompraResumo["empresa"],
    numero: linha.numero,
    titulo: linha.titulo,
    destino: destino(linha, clientes),
    etapa: linha.etapa,
    situacao,
    responsavel: pessoa(linha.responsavel),
    solicitante: pessoa(linha.solicitante)!,
    valor: valor(linha.valorFaturado ?? linha.valorCotado ?? linha.valorOrcado),
    prazoEntregaDesejado: diaEmManaus(linha.prazoEntregaDesejado),
    entrouNaEtapaEm: emAndamento ? aberta.entrouEm.toISOString() : null,
    prazoDaEtapaEm: emAndamento ? aberta.prazoEm.toISOString() : null,
    situacaoDoPrazo: emAndamento ? situacaoDoPrazo(aberta.prazoEm, agora) : null,
    cotacoes: linha._count.cotacoes,
    createdAt: linha.createdAt.toISOString(),
  };
}

export function paraCartao(linha: LinhaDoCartao, clientes: NomesDeClientes, papel: PapelEmCompras, cadastros: CadastrosVisiveis, agora: Date): PedidoDeCompraResumo {
  const situacao = situacaoDoPedido(linha);
  const emAndamento = situacao === "em_andamento";
  const estado = { etapa: linha.etapa, canceladoEm: linha.canceladoEm };
  const unico = linha.itens.length === 1 ? linha.itens[0]! : null;
  const escolhida = linha.cotacoes.find((item) => item.id === linha.cotacaoSelecionadaId) ?? null;
  const total = (item: LinhaDoCartao["cotacoes"][number]) => somarValores(valor(item.valor)!, valor(item.valorFrete));
  return {
    ...paraResumo(linha, clientes, agora),
    cartao: {
      entregas: linha._count.recebimentos,
      itens: { total: linha.itens.length, quantidade: unico ? unico.quantidade.toString() : null, unidade: unico?.unidade ?? null },
      categoria: cadastros.estoque ? (linha.itens.find((item) => item.itemDeEstoque)?.itemDeEstoque?.categoria ?? null) : null,
      cotacoes: emAndamento && linha.etapa === "cotacoes"
        ? linha.cotacoes.map((item) => ({ fornecedor: item.fornecedor.nome, total: total(item), selecionada: item === escolhida })).sort((a, b) => Number(a.total) - Number(b.total))
        : [],
      fornecedor: escolhida?.fornecedor.nome ?? null,
      condicoesPagamento: escolhida?.condicoesPagamento ?? null,
      cobertura: emAndamento && !linha.reposicaoEstoque && linha.etapa === "analise_estoque" ? coberturaDoCartao(linha) : null,
      concluidoEm: linha.concluidoEm?.toISOString() ?? null,
      acoesPermitidas: acoesPermitidas(estado, papel),
      podeEditar: papel.operaCompras && problemaDaEdicao(estado, false) === null,
      podeRegistrarCotacao: papel.operaCompras && aceitaCotacao(estado),
    },
  };
}

/** As mesmas regras da análise na ficha (`atendimento`), resumidas para o card. */
function coberturaDoCartao(linha: LinhaDoCartao) {
  const cobertura = coberturaPeloEstoque(linha.itens.map((item) => ({ quantidade: item.quantidade, unidade: item.unidade, item: item.itemDeEstoque })), linha.companyId);
  const unico = linha.itens.length === 1 ? linha.itens[0]! : null;
  return {
    atendeTudo: cobertura.atendeTudo,
    itensAtendidos: cobertura.linhas.filter((item) => item.motivo === null).length,
    unico: unico ? { pedido: unico.quantidade.toString(), disponivel: cobertura.linhas[0]!.disponivel?.toString() ?? null, unidade: unico.unidade } : null,
  };
}

function arquivo(nome: string, tamanho: number | null, tipo: string | null, url: string): ArquivoDeCompra {
  return { nome, tamanhoBytes: tamanho ?? 1, tipo: tipo ?? "application/octet-stream", url };
}

function cotacao(pedidoId: string, linha: LinhaDoDetalhe["cotacoes"][number], selecionadaId: string | null, cadastros: CadastrosVisiveis): CotacaoDeCompra {
  const frete = valor(linha.valorFrete);
  const principal = valor(linha.valor)!;
  return {
    id: linha.id,
    fornecedor: { id: linha.fornecedor.id, nome: linha.fornecedor.nome, ativo: linha.fornecedor.ativo, categoria: cadastros.fornecedores ? linha.fornecedor.categoria : null },
    valor: principal,
    valorFrete: frete,
    valorTotal: somarValores(principal, frete),
    prazoEntregaDias: linha.prazoEntregaDias,
    condicoesPagamento: linha.condicoesPagamento,
    arquivo: arquivo(linha.arquivoNome, linha.arquivoTamanho, linha.arquivoTipo, urlDoAnexoDaCotacao(pedidoId, linha.id)),
    selecionada: linha.id === selecionadaId,
    criada: { por: pessoa(linha.criadoPor), em: linha.createdAt.toISOString() },
  };
}

function passagem(linha: LinhaDoDetalhe["etapas"][number], agora: Date): PassagemDeEtapa {
  return {
    etapa: linha.etapa as PassagemDeEtapa["etapa"],
    entrouEm: linha.entrouEm.toISOString(),
    prazoDiasUteis: linha.prazoDiasUteis,
    prazoEm: linha.prazoEm.toISOString(),
    saiuEm: linha.saiuEm?.toISOString() ?? null,
    cumpriuPrazo: linha.cumpriuPrazo,
    situacaoDoPrazo: linha.saiuEm ? null : situacaoDoPrazo(linha.prazoEm, agora),
    responsavel: pessoa(linha.responsavel),
    observacao: linha.observacao,
  };
}

/**
 * Cada passagem de aprovação que voltou para cotações é uma revisão; o motivo fica
 * na passagem. A dedução vale porque só a ação `revisar` faz essa transição
 * (`planejarAcao`): se outra ação passar a fazer o mesmo caminho, isto precisa
 * olhar outro sinal (por exemplo, o tipo da ação gravado na passagem).
 */
function revisoes(etapas: LinhaDoDetalhe["etapas"]) {
  return etapas.flatMap((etapa, i) => {
    const seguinte = etapas[i + 1];
    if (etapa.etapa !== "aprovacao_compra" || !etapa.saiuEm || seguinte?.etapa !== "cotacoes") return [];
    return [{ por: pessoa(etapa.saiuPor), em: etapa.saiuEm.toISOString(), motivo: etapa.observacao ?? "" }];
  });
}

export function paraDetalhe(linha: LinhaDoDetalhe, clientes: NomesDeClientes, papel: PapelEmCompras, agora: Date, cadastros: CadastrosVisiveis = NENHUM_CADASTRO, baixa: Awaited<ReturnType<typeof pagamentoAtual>> = null): PedidoDeCompra {
  const situacao = situacaoDoPedido(linha);
  // A numeração das notas segue o primeiro uso, inclusive quando uma nota se repete.
  const porId = new Map(linha.notas.map((n) => [n.id, n]));
  const notas = [...new Set(linha.recebimentos.map((r) => r.notaId))].flatMap((id) => id ? porId.get(id) ?? [] : []);
  const atual = baixa?.arquivo;
  const comprovante = atual ? { id: atual.id, ...arquivo(atual.arquivoNome, atual.arquivoTamanho, atual.arquivoTipo, urlDoComprovante(linha.id)) } : null;
  const pagamento = baixa && !baixa.pendente && baixa.forma && baixa.em
    ? {
        forma: baixa.forma,
        comprovante,
        observacao: baixa.observacao,
        registrado: registro(baixa.por, baixa.em)!,
      }
    : null;
  const liberacao = linha.baixaConfirmadaEm && linha.etapas.find((item) => item.etapa === "pagamento" && item.saiuEm);
  const analise = linha.etapas.find((item) => item.etapa === "pedido_gerado" && item.saiuEm);
  const estado = { etapa: linha.etapa, canceladoEm: linha.canceladoEm };
  return {
    id: linha.id,
    empresa: linha.companyId as PedidoDeCompra["empresa"],
    numero: linha.numero,
    titulo: linha.titulo,
    descricao: linha.descricao,
    destino: destino(linha, clientes),
    escopoCompra: escopoDaCompra(linha.itens),
    itens: linha.itens.map((item) => ({
      ...(item.quantidadeReservada != null && {
        quantidadeReservada: item.quantidadeReservada.toString(),
        quantidadeComprar: item.quantidade.sub(item.quantidadeReservada).toString(),
      }),
      id: item.id, descricao: item.descricao, quantidade: item.quantidade.toString(), unidade: item.unidade, itemDeEstoque: item.itemDeEstoque ? { id: item.itemDeEstoque.id, codigo: item.itemDeEstoque.codigo, nome: item.itemDeEstoque.nome, categoria: cadastros.estoque ? item.itemDeEstoque.categoria : null } : null })),
    prazoEntregaDesejado: diaEmManaus(linha.prazoEntregaDesejado),
    etapa: linha.etapa,
    situacao,
    origemAtendimento: linha.origemAtendimento,
    valorOrcado: valor(linha.valorOrcado),
    valorCotado: valor(linha.valorCotado),
    valorFaturado: valor(linha.valorFaturado),
    solicitante: pessoa(linha.solicitante)!,
    responsavel: pessoa(linha.responsavel),
    cotacoes: linha.cotacoes.map((item) => cotacao(linha.id, item, linha.cotacaoSelecionadaId, cadastros)),
    cotacaoSelecionadaId: linha.cotacaoSelecionadaId,
    pagamento,
    entradasDisponiveis: Object.fromEntries([...saldoManual(linha.itens, linha.movimentacoesDeEstoque, linha.recebimentos.flatMap((r) => r.linhas))].map(([id, q]) => [id, q.toString()])),
    recebimentos: linha.recebimentos.map((r) => ({
      id: r.id, registrado: registro(r.registradoPor, r.registradoEm)!, recebidoEm: r.recebidoEm.toISOString().slice(0, 10),
      notaId: r.notaId, observacao: r.observacao, divergente: r.divergente,
      linhas: r.linhas.map((l) => ({ itemDoPedidoId: l.itemDoPedidoId, quantidade: l.quantidade.toString(), daReserva: l.daReserva?.toString(), entrada: l.entrada.toString(), aproveitada: l.aproveitada.toString() })),
    })),
    notas: notas.map((n) => ({ id: n.id, valor: n.valor.toFixed(2), arquivo: n.arquivoNome && n.arquivoTamanho && n.arquivoTipo
      ? arquivo(n.arquivoNome, n.arquivoTamanho, n.arquivoTipo, `/suprimentos/compras/pedidos/${linha.id}/notas/${n.id}`) : null })),
    comprovantePendente: baixa?.pendente ? comprovante : null,
    pagoEm: baixa?.pagoEm,
    debitoAutomatico: baixa?.forma === "debito_automatico",
    semComprovanteFinanceiro: baixa?.pagoEm ? !comprovante : undefined,
    passagens: linha.etapas.map((item) => passagem(item, agora)),
    marcos: {
      criado: { por: pessoa(linha.criadoPor), em: linha.createdAt.toISOString() },
      analiseIniciada: analise ? registro(analise.saiuPor, analise.saiuEm) : null,
      estoqueDecidido: registro(linha.estoqueDecididoPor, linha.estoqueDecididoEm),
      cotacaoSelecionada: registro(linha.selecionouCotacao, linha.cotacaoSelecionadaEm),
      aprovado: registro(linha.aprovou, linha.aprovadoEm),
      retiradaLiberada: liberacao ? registro(liberacao.saiuPor, liberacao.saiuEm) : null,
      revisoes: revisoes(linha.etapas),
      recebimentoConfirmado: linha.concluidoEm
        ? { ...registro(linha.recebimentoConfirmadoPor, linha.concluidoEm)!, recebidoEm: diaEmManaus(linha.recebidoEm ?? linha.concluidoEm) }
        : null,
      cancelado: linha.canceladoEm ? { ...registro(linha.canceladoPor, linha.canceladoEm)!, motivo: linha.motivoCancelamento ?? "" } : null,
    },
    acoesPermitidas: acoesPermitidas(estado, papel),
    podeEditar: papel.operaCompras && problemaDaEdicao(estado, false) === null,
    podeRegistrarCotacao: papel.operaCompras && aceitaCotacao(estado),
    createdAt: linha.createdAt.toISOString(),
    updatedAt: linha.updatedAt.toISOString(),
  };
}

/** Uma coluna por etapa, na ordem do fluxo, com contagem, total e situação dos prazos. */
export function montarQuadro(resumos: readonly PedidoDeCompraResumo[]): QuadroDeComprasResposta {
  const porEtapa = new Map<EtapaDeCompra, PedidoDeCompraResumo[]>(etapasDeCompra.map((etapa) => [etapa, []]));
  for (const resumo of resumos) {
    if (resumo.situacao !== "cancelado") porEtapa.get(resumo.etapa)!.push(resumo);
  }
  return {
    colunas: etapasDeCompra.map((etapa) => {
      const pedidos = porEtapa.get(etapa)!;
      return {
        etapa,
        quantidade: pedidos.length,
        valorTotal: pedidos.reduce((total, pedido) => somarValores(total, pedido.valor ?? "0"), "0.00"),
        vencidos: pedidos.filter((pedido) => pedido.situacaoDoPrazo === "vencido").length,
        vencemHoje: pedidos.filter((pedido) => pedido.situacaoDoPrazo === "vence_hoje").length,
        pedidos,
      };
    }),
  };
}

/** A confirmação de uma cotação mista identifica exatamente as linhas e quantidades a comprar. */
export function escopoDaCompra(itens: { id: string; quantidade: Prisma.Decimal; quantidadeReservada: Prisma.Decimal | null }[]) {
  if (!itens.some((i) => i.quantidadeReservada != null)) return undefined;
  return itens.map((i) => i.id + ":" + i.quantidade.sub(i.quantidadeReservada ?? 0).toFixed(3)).sort().join(",");
}
