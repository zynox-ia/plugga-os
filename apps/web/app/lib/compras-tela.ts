import {
  etapasDeCompra,
  rotulosDaEtapaDeCompra,
  rotulosDoDestinoDeCompra,
  type CartaoDoPedido,
  type EtapaDeCompra,
  type NomeDaAcaoDoPedido,
  type PedidoDeCompra,
  type PedidoDeCompraResumo,
  type QuadroDeComprasResposta,
} from "@plugga/shared";

import { diaCurto, hojeEmManaus, numeroDoPedido, quantidadeLegivel, type SituacaoDaLista } from "./compras.ts";
import { diasUteisEntre, prazoDaEtapaAtual } from "./ficha-do-pedido.ts";

/**
 * Regras das telas novas de Compras (Figma 01A a 01O): o que o quadro, a lista e
 * as janelas escrevem a partir do que a API devolve. Sem React, para testar direto.
 */

/** No quadro e nas trilhas a etapa cabe curta; na ficha vai o nome do contrato. */
export const ROTULO_DA_ETAPA_NA_TRILHA: Record<EtapaDeCompra, string> = {
  pedido_gerado: "Pedido gerado",
  analise_estoque: "Estoque",
  cotacoes: "Cotações",
  aprovacao_compra: "Aprovação",
  pagamento: "Pagamento",
  retirada: "Retirada",
  concluido: "Concluído",
};

export const ROTULO_DA_COLUNA: Record<EtapaDeCompra, string> = { ...rotulosDaEtapaDeCompra, aprovacao_compra: "Aprovação" };

/** Onde o material vai parar, só o nome: a obra, o cliente, o estoque ou o uso interno. */
export function nomeDoDestino(d: PedidoDeCompraResumo["destino"]): string {
  if (d.tipo === "obra") return d.obra?.nome ?? rotulosDoDestinoDeCompra.obra;
  if (d.tipo === "cliente") return d.cliente?.nome ?? rotulosDoDestinoDeCompra.cliente;
  return d.tipo === "estoque" ? "Estoque" : "Uso interno";
}

/** "300 m" com um item; "3 itens" com mais de um. */
export function textoDosItens(itens: CartaoDoPedido["itens"] | undefined): string {
  if (!itens) return "";
  if (itens.quantidade) return quantidadeLegivel(itens.quantidade, itens.unidade ?? "un");
  return itens.total === 1 ? "1 item" : `${itens.total} itens`;
}

export type TomDoPrazo = "normal" | "hoje" | "atrasado" | "concluido" | "cancelado";

/** A pílula de prazo do card e da lista: "Vence hoje", "22 dez", "há 1 dia", "8 dez" (concluído) ou "Cancelado". */
export function prazoCurto(p: Pick<PedidoDeCompraResumo, "situacao" | "situacaoDoPrazo" | "prazoDaEtapaEm"> & { cartao?: Pick<CartaoDoPedido, "concluidoEm"> | undefined }, agora: Date = new Date()): { texto: string; tom: TomDoPrazo } | null {
  if (p.situacao === "cancelado") return { texto: "Cancelado", tom: "cancelado" };
  if (p.situacao === "concluido") {
    const fim = p.cartao?.concluidoEm;
    return { texto: fim ? diaCurto(hojeEmManaus(new Date(fim))) : "Concluído", tom: "concluido" };
  }
  if (!p.prazoDaEtapaEm || !p.situacaoDoPrazo) return null;
  if (p.situacaoDoPrazo === "vence_hoje") return { texto: "Vence hoje", tom: "hoje" };
  const dia = hojeEmManaus(new Date(p.prazoDaEtapaEm));
  if (p.situacaoDoPrazo === "vencido") {
    const atraso = Math.max(1, diasUteisEntre(dia, hojeEmManaus(agora)));
    return { texto: `há ${atraso} ${atraso === 1 ? "dia" : "dias"}`, tom: "atrasado" };
  }
  return { texto: diaCurto(dia), tom: "normal" };
}

export const estaAtrasado = (p: Pick<PedidoDeCompraResumo, "situacao" | "situacaoDoPrazo">): boolean =>
  p.situacao === "em_andamento" && p.situacaoDoPrazo === "vencido";

/** Quantas das 7 etapas o pedido já alcançou (os traços da coluna Etapa). Concluído enche todos. */
export const etapasAlcancadas = (etapa: EtapaDeCompra): number => etapasDeCompra.indexOf(etapa) + 1;

/**
 * As linhas de cada aba da lista (Figma 01C). "Em andamento" e "Atrasados" vêm da mesma
 * consulta: atraso é do prazo da etapa, que a API já calcula por pedido.
 */
export function pedidosDaAba(aba: SituacaoDaLista, listas: { emAndamento: PedidoDeCompraResumo[]; concluidos: PedidoDeCompraResumo[]; todos: PedidoDeCompraResumo[] }): PedidoDeCompraResumo[] {
  if (aba === "em_andamento") return listas.emAndamento;
  if (aba === "atrasado") return listas.emAndamento.filter(estaAtrasado);
  if (aba === "concluido") return listas.concluidos;
  return listas.todos;
}

export type ColunaOrdenavel = "pedido" | "etapa" | "prazo" | "valor";
export type Ordem = { coluna: ColunaOrdenavel; direcao: "asc" | "desc" } | null;

/** Crescente, decrescente e volta à ordem da API (mais novo primeiro). */
export function proximaOrdem(atual: Ordem, coluna: ColunaOrdenavel): Ordem {
  if (atual?.coluna !== coluna) return { coluna, direcao: "asc" };
  return atual.direcao === "asc" ? { coluna, direcao: "desc" } : null;
}

export function ordenarPedidos(pedidos: PedidoDeCompraResumo[], ordem: Ordem): PedidoDeCompraResumo[] {
  if (!ordem) return pedidos;
  const sentido = ordem.direcao === "asc" ? 1 : -1;
  const chave = (p: PedidoDeCompraResumo): string | number | null =>
    ordem.coluna === "pedido" ? p.titulo.toLocaleLowerCase("pt-BR")
      : ordem.coluna === "etapa" ? etapasAlcancadas(p.etapa)
        : ordem.coluna === "prazo" ? (p.situacao === "em_andamento" ? p.prazoDaEtapaEm : null)
          : p.valor === null ? null : Number(p.valor);
  return [...pedidos].sort((a, b) => {
    const x = chave(a); const y = chave(b);
    // Sem valor ou sem prazo fica no fim nos dois sentidos.
    if (x === null || y === null) return x === y ? 0 : x === null ? 1 : -1;
    return sentido * (typeof x === "string" ? x.localeCompare(y as string, "pt-BR") : x - (y as number));
  });
}

export const PEDIDOS_POR_PAGINA = 10;

export function pagina<T>(itens: T[], atual: number): { itens: T[]; pagina: number; paginas: number; de: number; ate: number } {
  const paginas = Math.max(1, Math.ceil(itens.length / PEDIDOS_POR_PAGINA));
  const n = Math.min(Math.max(1, atual), paginas);
  const inicio = (n - 1) * PEDIDOS_POR_PAGINA;
  const fatia = itens.slice(inicio, inicio + PEDIDOS_POR_PAGINA);
  return { itens: fatia, pagina: n, paginas, de: fatia.length ? inicio + 1 : 0, ate: inicio + fatia.length };
}

/** O cartão "Comprando agora" da lista: o valor e os pedidos das etapas em andamento, sem os concluídos. */
export function andamentoDasCompras(colunas: QuadroDeComprasResposta["colunas"]): { total: number; pedidos: number } {
  const abertas = colunas.filter((c) => c.etapa !== "concluido");
  return { total: abertas.reduce((s, c) => s + Number(c.valorTotal || 0), 0), pedidos: abertas.reduce((s, c) => s + c.quantidade, 0) };
}

/** A busca do quadro é local: número, título e destino. */
export function casaComBusca(p: Pick<PedidoDeCompraResumo, "numero" | "titulo" | "destino">, busca: string): boolean {
  const q = busca.trim().toLocaleLowerCase("pt-BR");
  if (!q) return true;
  return `${numeroDoPedido(p.numero)} ${p.numero} ${p.titulo} ${nomeDoDestino(p.destino)}`.toLocaleLowerCase("pt-BR").includes(q);
}

export type JanelaDaEtapa = "analise_estoque" | "analise_compra" | "comparar" | "cotacao" | "aprovar" | "pagamento" | "retirada";
export type AcaoDoCartao = { rotulo: string; janela: JanelaDaEtapa; iniciarAnalise?: true };

/**
 * O botão do card (um por card, só o que a pessoa pode fazer agora). Quem não pode agir
 * não vê botão: a API decide por etapa e papel (`acoesPermitidas`).
 */
export function acaoDoCartao(p: Pick<PedidoDeCompraResumo, "etapa" | "situacao" | "cartao">): AcaoDoCartao | null {
  const c = p.cartao;
  if (!c || p.situacao !== "em_andamento") return null;
  const pode = (a: NomeDaAcaoDoPedido) => c.acoesPermitidas.includes(a);
  switch (p.etapa) {
    case "pedido_gerado": return pode("iniciar_analise") ? { rotulo: "Conferir estoque", janela: "analise_estoque", iniciarAnalise: true } : null;
    case "analise_estoque":
      if (!pode("decidir_estoque")) return null;
      return c.cobertura?.atendeTudo ? { rotulo: "Usar estoque", janela: "analise_estoque" } : { rotulo: "Pedir cotação", janela: "analise_compra" };
    case "cotacoes":
      if (c.cotacoes.length > 0) return { rotulo: "Comparar cotações", janela: "comparar" };
      return c.podeRegistrarCotacao ? { rotulo: "Adicionar cotação", janela: "cotacao" } : null;
    case "aprovacao_compra": return pode("aprovar") ? { rotulo: "Aprovar compra", janela: "aprovar" } : null;
    case "pagamento": return pode("seguir_para_retirada") ? { rotulo: "Seguir para Retirada", janela: "pagamento" } : pode("registrar_pagamento") ? { rotulo: "Registrar pagamento", janela: "pagamento" } : null;
    case "retirada": return pode("confirmar_recebimento") ? { rotulo: "Confirmar retirada", janela: "retirada" } : null;
    default: return null;
  }
}

/** Opções do motivo da devolução (Figma 01M) e o texto que vai para a API. */
export const MOTIVOS_DA_DEVOLUCAO = [
  "Pedir mais um orçamento", "Preço acima do esperado", "Prazo não atende",
  "Item ou quantidade errada", "Condição de pagamento não atende",
] as const;
export const OUTRO_MOTIVO = "Outro";

export function motivoDaDevolucao(escolha: string, digitado: string): string | null {
  const texto = escolha === OUTRO_MOTIVO ? digitado.trim() : escolha.trim();
  return texto || null;
}

export type ResultadoDoLote = { trocados: string[]; falharam: { id: string; numero: number; erro: string }[] };

/** Um PATCH por pedido: a falha de um não desfaz os outros, e a mensagem diz quais mudaram e quais não. */
export function textoDoLote(resultado: ResultadoDoLote, numeros: ReadonlyMap<string, number>): string {
  const lista = (ids: string[]) => ids.map((id) => numeroDoPedido(numeros.get(id) ?? 0)).join(", ");
  const trocados = resultado.trocados.length ? `Responsável trocado em ${lista(resultado.trocados)}.` : "";
  const falhas = resultado.falharam.map((f) => `${numeroDoPedido(f.numero)} não mudou: ${f.erro}`).join(" ");
  return [trocados, falhas].filter(Boolean).join(" ");
}

/** O prazo da etapa nas janelas: "Venceu há 1 dia", "Vence hoje" ou "até 23 dez". */
export function prazoDaJanela(p: Parameters<typeof prazoDaEtapaAtual>[0], hoje: string): { texto: string; tom: "normal" | "hoje" | "atrasado" } | null {
  const prazo = prazoDaEtapaAtual(p, hoje);
  if (!prazo) return null;
  if (prazo.tom === "hoje") return { texto: "Vence hoje", tom: "hoje" };
  if (prazo.tom === "ok") return { texto: `até ${diaCurto(prazo.ate)}`, tom: "normal" };
  const atraso = Math.max(1, diasUteisEntre(prazo.ate, hoje));
  return { texto: `Venceu há ${atraso} ${atraso === 1 ? "dia" : "dias"}`, tom: "atrasado" };
}

export type PassoDaFicha = "iniciar" | "analise" | "cotacao" | "comparar" | "enviar" | "aprovar" | "pagamento" | "retirada" | "cancelar";
export type ProximoPasso = { titulo: string; texto: string; acao: { rotulo: string; passo: PassoDaFicha } | null };

const EXTENSO = ["Nenhum", "Um", "Dois", "Três", "Quatro", "Cinco", "Seis", "Sete", "Oito", "Nove", "Dez"];

/**
 * O cartão "Próximo passo" da ficha (Figma 01F). O botão só aparece para quem pode agir
 * (`acoesPermitidas`); quem não pode lê de quem é a vez.
 */
export function proximoPasso(p: Pick<PedidoDeCompra, "destino" | "etapa" | "situacao" | "origemAtendimento" | "cotacoes" | "cotacaoSelecionadaId" | "acoesPermitidas" | "podeRegistrarCotacao" | "opcoesPagamento" | "pagamentoPendente" | "contaAPagar" | "recebimentos" | "marcos">): ProximoPasso | null {
  if (p.situacao !== "em_andamento") return null;
  const pode = (a: NomeDaAcaoDoPedido) => p.acoesPermitidas.includes(a);
  if (p.contaAPagar?.cancelado) {
    const parcial = Boolean(p.recebimentos?.length);
    return {
      titulo: "Conta cancelada",
      texto: !pode("cancelar") ? "Aguarde Compras encerrar o pedido."
        : parcial ? "O material já recebido fica registrado. Cancele o restante do pedido." : "A conta foi cancelada no Financeiro. Encerre o pedido em Compras.",
      acao: pode("cancelar") ? { rotulo: parcial ? "Cancelar restante" : "Cancelar pedido", passo: "cancelar" } : null,
    };
  }
  const reposicao = p.destino.tipo === "estoque";
  const passo = (titulo: string, texto: string, acao: ProximoPasso["acao"], deQuem: string): ProximoPasso =>
    ({ titulo, texto: acao ? texto : `${texto} ${deQuem}`, acao });
  switch (p.etapa) {
    case "pedido_gerado":
      return passo("Conferir o estoque", reposicao ? "Confira o saldo antes de comprar para repor o estoque." : "Veja se o material já está no estoque antes de cotar.",
        pode("iniciar_analise") ? { rotulo: "Conferir estoque", passo: "iniciar" } : null, "É a vez de Compras.");
    case "analise_estoque":
      return passo(reposicao ? "Repor o estoque" : "Estoque ou compra", reposicao ? "Confira os itens e siga para cotações." : "Confira quanto o estoque atende e decida o caminho.",
        pode("decidir_estoque") ? { rotulo: "Analisar estoque", passo: "analise" } : null, "É a vez de Compras.");
    case "cotacoes": {
      if (p.cotacoes.length === 0) {
        return passo("Pedir cotações", "Nenhum fornecedor respondeu ainda.",
          p.podeRegistrarCotacao ? { rotulo: "Adicionar cotação", passo: "cotacao" } : null, "É a vez de Compras.");
      }
      const escolhida = p.cotacoes.find((c) => c.id === p.cotacaoSelecionadaId);
      if (escolhida) {
        return passo("Enviar para aprovação", `A escolhida é a de ${escolhida.fornecedor.nome}.`,
          pode("enviar_para_aprovacao") ? { rotulo: "Enviar para aprovação", passo: "enviar" } : null, "É a vez de Compras.");
      }
      const menor = [...p.cotacoes].sort((a, b) => Number(a.valorTotal) - Number(b.valorTotal))[0]!;
      const quantos = p.cotacoes.length;
      return {
        titulo: "Escolher a cotação",
        texto: quantos === 1
          ? `Um fornecedor respondeu: ${menor.fornecedor.nome}.`
          : `${EXTENSO[quantos] ?? quantos} fornecedores responderam. A menor é da ${menor.fornecedor.nome}.`,
        acao: { rotulo: "Comparar cotações", passo: "comparar" },
      };
    }
    case "aprovacao_compra":
      return passo("Aprovar a compra", "Confira a cotação escolhida antes de aprovar.",
        pode("aprovar") ? { rotulo: "Aprovar compra", passo: "aprovar" } : null, "É a vez da gerência do Financeiro.");
    case "pagamento":
      if (pode("seguir_para_retirada")) return passo("Pagamento confirmado", "A conta já foi paga no Financeiro.", { rotulo: "Seguir para Retirada", passo: "pagamento" }, "");
      if (p.opcoesPagamento?.contas.length === 0) return { titulo: "Registrar o pagamento", texto: "Não há conta corrente ativa para esta empresa.", acao: null };
      if (!pode("registrar_pagamento") && (p.contaAPagar === null || p.contaAPagar?.etapa === "aberta")) return { titulo: "Pagamento pendente", texto: "Confira a conta do pedido no Financeiro.", acao: null };
      if (!pode("registrar_pagamento")) return { titulo: "Pagamento", texto: "É a vez do Financeiro.", acao: null };
      return { titulo: "Registrar o pagamento", texto: "A compra foi aprovada.", acao: { rotulo: "Registrar pagamento", passo: "pagamento" } };
    case "retirada": {
      if (p.pagamentoPendente && !pode("confirmar_recebimento")) {
        const estornado = p.marcos?.retiradaLiberada && p.contaAPagar?.etapa === "aprovada";
        return { titulo: estornado ? "Pagamento estornado" : "Pagamento pendente", acao: null,
          texto: p.recebimentos?.length ? "O Financeiro precisa pagar a conta para continuar a retirada ou cancelá-la para encerrar o pedido." : "Regularize a conta no Financeiro antes da retirada." };
      }
      const doEstoque = p.origemAtendimento === "estoque";
      return passo(doEstoque ? "Separar do estoque" : "Confirmar a retirada",
        reposicao ? "Informe a quantidade recebida e o custo unitário para dar entrada no estoque." : doEstoque ? "O material sai do estoque e vai para o destino." : "Confirme quando o material chegar ou for retirado.",
        pode("confirmar_recebimento") ? { rotulo: "Confirmar retirada", passo: "retirada" } : null, "É a vez de Compras.");
    }
    default:
      return null;
  }
}

/** O dia em que cada etapa já cumprida terminou, para a trilha da ficha ("14 dez"). */
export function diasDasEtapas(p: Pick<PedidoDeCompra, "passagens">): Partial<Record<EtapaDeCompra, string>> {
  const dias: Partial<Record<EtapaDeCompra, string>> = {};
  // Da mais antiga para a mais nova: na volta para cotações vale a última saída.
  for (const passagem of [...p.passagens].sort((a, b) => a.entrouEm.localeCompare(b.entrouEm))) {
    if (passagem.saiuEm) dias[passagem.etapa] = diaCurto(hojeEmManaus(new Date(passagem.saiuEm)));
  }
  return dias;
}
