import { alcancaTela, type Acesso, type CompraDoProjeto, type EntradaDoProjeto, type MaterialDoProjeto, type SaidaDoProjeto } from "@plugga/shared";
import { ArrowLeft, ArrowUp, Banknote, Download, Eye, FileText, History, Pencil, Paperclip, Plus, Trash2 } from "lucide-react";

import { podeAbrirPagina } from "../../../lib/acesso-paginas";
import { hrefDeCompras } from "../../../lib/compras";
import { hrefDeEstoque } from "../../../lib/estoque";
import { podeCriarPedido, podeVerCompras } from "../../../lib/papel-em-compras";
import type { ItemDoMenu } from "../../clientes/base/menu-de-acoes";
import type { ModoDaJanelaDoLancamento } from "./janela-de-lancamento-do-projeto";

/** As janelas que a janela do projeto abre por cima de si. */
export type JanelaAberta =
  | { tipo: "novo-lancamento" }
  | { tipo: "lancamento"; id: string; modo: ModoDaJanelaDoLancamento }
  | { tipo: "nota"; id: string; lado: "entrada" | "saida"; notaDaConta: string | null }
  | { tipo: "receber"; entrada: EntradaDoProjeto }
  | { tipo: "cancelar-entrada"; entrada: EntradaDoProjeto }
  | { tipo: "cancelar-despesa"; saida: SaidaDoProjeto }
  | { tipo: "devolver"; material: MaterialDoProjeto }
  | { tipo: "pedir-compra"; material: MaterialDoProjeto }
  | { tipo: "nova-cotacao"; compra: CompraDoProjeto }
  | { tipo: "cancelar-pedido"; compra: CompraDoProjeto }
  | { tipo: "editar-pedido"; id: string };

/** O que a pessoa alcança, para o menu só oferecer o que ela consegue fazer (a API confere de novo). */
export type PermissoesDoProjeto = {
  receber: boolean;
  pagar: boolean;
  /** Lê as notas recebidas (tela Fiscal ou Contas a pagar); a nota da entrada é lida pelo lançamento, que só Contas a receber abre. */
  notaDeSaida: boolean;
  estoque: boolean;
  compras: boolean;
  criaPedido: boolean;
  /** "Novo lançamento": só em projeto ativo e para quem cria entrada ou saída. */
  novoLancamento: boolean;
};

export function permissoesDoProjeto(acesso: Acesso | undefined, ativo: boolean): PermissoesDoProjeto {
  const receber = alcancaTela(acesso, "financeiro.receber");
  const pagar = alcancaTela(acesso, "financeiro.pagar");
  return {
    receber,
    pagar,
    notaDeSaida: pagar || alcancaTela(acesso, "financeiro.fiscal"),
    estoque: acesso ? podeAbrirPagina(acesso, "/suprimentos/estoque") : false,
    compras: acesso ? podeVerCompras(acesso) : false,
    criaPedido: acesso ? podeCriarPedido(acesso) : false,
    novoLancamento: ativo && (receber || pagar),
  };
}

/** O que cada menu faz fora dele: abrir uma janela, baixar o comprovante, abrir outra tela em outra aba, ir para a aba Saídas. */
export type EfeitosDoMenu = {
  abrir: (janela: JanelaAberta) => void;
  baixarComprovante: (lancamentoId: string) => void;
  abrirEmOutraAba: (href: string) => void;
  avisar: (texto: string) => void;
  verContaEmSaidas: (saidaId: string) => void;
};

const item = (rotulo: string, icone: ItemDoMenu["icone"], aoEscolher: () => void, extra: Partial<ItemDoMenu> = {}): ItemDoMenu => ({ rotulo, icone, aoEscolher, ...extra });

export function acaoDeVerEntrada(e: EntradaDoProjeto, fx: EfeitosDoMenu): () => void {
  return () => fx.abrir({ tipo: "lancamento", id: e.id, modo: "detalhes" });
}

/** Entradas (Figma 06K): pendente → Ver detalhes, Registrar recebimento, Editar, Anexar arquivo e Cancelar entrada; recebida → Ver detalhes, Baixar comprovante e Ver nota fiscal. */
export function itensDaEntrada(e: EntradaDoProjeto, pode: PermissoesDoProjeto, fx: EfeitosDoMenu): ItemDoMenu[] {
  // Sem Contas a receber a API recusa o lançamento, o comprovante e a nota: o menu não os oferece.
  if (!pode.receber) return [];
  const ver = item("Ver detalhes", Eye, acaoDeVerEntrada(e, fx));
  if (e.situacao === "recebida") {
    return [ver, item("Baixar comprovante", Download, () => fx.baixarComprovante(e.id)), item("Ver nota fiscal", FileText, () => fx.abrir({ tipo: "nota", id: e.id, lado: "entrada", notaDaConta: null }))];
  }
  if (e.situacao !== "a_receber") return [ver];
  return [
    ver,
    item("Registrar recebimento", Banknote, () => fx.abrir({ tipo: "receber", entrada: e })),
    item("Editar", Pencil, () => fx.abrir({ tipo: "lancamento", id: e.id, modo: "editar" })),
    item("Anexar arquivo", Paperclip, () => fx.abrir({ tipo: "lancamento", id: e.id, modo: "anexos" })),
    item("Cancelar entrada", Trash2, () => fx.abrir({ tipo: "cancelar-entrada", entrada: e }), { perigo: true, divisorAntes: true }),
  ];
}

export function acaoDeVerSaida(s: SaidaDoProjeto, fx: EfeitosDoMenu): () => void {
  return () => fx.abrir({ tipo: "lancamento", id: s.id, modo: "detalhes" });
}

/** Saídas (Figma 06K): pendente → Ver detalhes, Registrar pagamento, Editar, Anexar arquivo e Cancelar despesa; paga → Ver detalhes, Baixar comprovante e Ver nota fiscal. */
export function itensDaSaida(s: SaidaDoProjeto, pode: PermissoesDoProjeto, fx: EfeitosDoMenu): ItemDoMenu[] {
  // Sem Contas a pagar a API recusa o lançamento e o comprovante; a nota recebida também abre para a tela Fiscal.
  const daNota = pode.notaDeSaida ? [item("Ver nota fiscal", FileText, () => fx.abrir({ tipo: "nota", id: s.id, lado: "saida", notaDaConta: s.notaId }))] : [];
  if (!pode.pagar) return s.situacao === "paga" ? daNota : [];
  const ver = item("Ver detalhes", Eye, acaoDeVerSaida(s, fx));
  if (s.situacao === "paga") return [ver, item("Baixar comprovante", Download, () => fx.baixarComprovante(s.id)), ...daNota];
  // Para pedidos, a ficha do lançamento consulta as entregas e o estorno antes de oferecer pagamento e cancelamento.
  if (s.situacao !== "a_pagar") return [ver];
  const avulsa = s.origem.tipo === "avulsa";
  return [
    ver,
    ...(avulsa ? [item("Registrar pagamento", Banknote, () => fx.abrir({ tipo: "lancamento", id: s.id, modo: "pagamento" }))] : []),
    item("Editar", Pencil, () => fx.abrir({ tipo: "lancamento", id: s.id, modo: "editar" })),
    item("Anexar arquivo", Paperclip, () => fx.abrir({ tipo: "lancamento", id: s.id, modo: "anexos" })),
    ...(avulsa ? [item("Cancelar despesa", Trash2, () => fx.abrir({ tipo: "cancelar-despesa", saida: s }), { perigo: true, divisorAntes: true })] : []),
  ];
}

export function acaoDeVerMaterial(m: MaterialDoProjeto, pode: PermissoesDoProjeto, fx: EfeitosDoMenu): () => void {
  return () => (pode.estoque ? fx.abrirEmOutraAba(hrefDeEstoque({}, m.itemId)) : fx.avisar("Você não tem acesso ao Estoque."));
}

/** Material (Figma 06K): Ver item, Devolver ao estoque, Ver movimentações e, com o estoque zerado ou abaixo do mínimo, Pedir compra. */
export function itensDoMaterial(m: MaterialDoProjeto, pode: PermissoesDoProjeto, fx: EfeitosDoMenu): ItemDoMenu[] {
  const ver = item("Ver item", Eye, acaoDeVerMaterial(m, pode, fx));
  if (!pode.estoque) return [ver];
  const itens = [
    ver,
    item("Devolver ao estoque", ArrowLeft, () => fx.abrir({ tipo: "devolver", material: m })),
    item("Ver movimentações", History, () => fx.abrirEmOutraAba(hrefDeEstoque({ visao: "movimentacoes", itemId: m.itemId }))),
  ];
  if (m.situacaoDoEstoque !== "normal" && pode.criaPedido) itens.push(item("Pedir compra", Plus, () => fx.abrir({ tipo: "pedir-compra", material: m })));
  return itens;
}

export function acaoDeVerCompra(c: CompraDoProjeto, pode: PermissoesDoProjeto, fx: EfeitosDoMenu): () => void {
  return () => (pode.compras ? fx.abrirEmOutraAba(hrefDeCompras({ visao: "lista", situacao: "todos" }, c.id)) : fx.avisar("Você não tem acesso a Compras."));
}

/** Compras (Figma 06K): Ver pedido, Nova cotação, Editar e Cancelar pedido; o concluído só tem Ver pedido e Ver conta em Saídas. */
export function itensDaCompra(c: CompraDoProjeto, saidaDaConta: SaidaDoProjeto | null, pode: PermissoesDoProjeto, fx: EfeitosDoMenu): ItemDoMenu[] {
  const ver = item("Ver pedido", Eye, acaoDeVerCompra(c, pode, fx));
  if (c.etapa === "concluido") {
    return saidaDaConta ? [ver, item("Ver conta em Saídas", ArrowUp, () => fx.verContaEmSaidas(saidaDaConta.id))] : [ver];
  }
  if (!pode.compras) return [ver];
  return [
    ver,
    item("Nova cotação", Plus, () => fx.abrir({ tipo: "nova-cotacao", compra: c })),
    item("Editar", Pencil, () => fx.abrir({ tipo: "editar-pedido", id: c.id })),
    item("Cancelar pedido", Trash2, () => fx.abrir({ tipo: "cancelar-pedido", compra: c }), { perigo: true, divisorAntes: true }),
  ];
}
