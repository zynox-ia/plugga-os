import { categoriasDeItemDeEstoque, type CategoriaDeItemDeEstoque, type ItemDeEstoqueNaLista, type Movimentacao } from "@plugga/shared";

import { numeroDoPedido } from "./compras.ts";
import { qtd } from "./estoque.ts";

/** Contas da tela de Estoque (Figma 03A a 03N). Só arruma o que a API já calculou. */

export const POR_PAGINA = { cards: 6, lista: 10 } as const;

export const precisaRepor = (i: Pick<ItemDeEstoqueNaLista, "ativo" | "saldo">) => i.ativo && i.saldo.situacao !== "normal";

/** O que falta repor, do mais urgente ao menos: sem nada primeiro, depois quem está mais longe do mínimo. */
export function paraRepor(itens: readonly ItemDeEstoqueNaLista[]): ItemDeEstoqueNaLista[] {
  const sobra = (i: ItemDeEstoqueNaLista) => (Number(i.estoqueMinimo) > 0 ? Number(i.saldo.disponivel) / Number(i.estoqueMinimo) : 0);
  return itens.filter(precisaRepor).sort((a, b) => sobra(a) - sobra(b) || a.nome.localeCompare(b.nome, "pt-BR"));
}

/** Valor em estoque e quantos itens em cada situação, dos itens ativos recebidos. */
export function resumoDoEstoque(itens: readonly ItemDeEstoqueNaLista[]) {
  const de = (s: ItemDeEstoqueNaLista["saldo"]["situacao"]) => itens.filter((i) => i.saldo.situacao === s).length;
  return {
    valor: itens.reduce((soma, i) => soma + Math.round(Number(i.saldo.valor) * 100), 0) / 100,
    normais: de("normal"),
    baixos: de("abaixo_do_minimo"),
    zerados: de("zerado"),
  };
}

/** Mais que isso por categoria, as barras viram riscos. */
export const BARRAS_POR_CATEGORIA = 8;

/** Menor = pede mais atenção: zerado, abaixo do mínimo, o mais perto do mínimo e, por último, sem mínimo. */
function atencao(i: ItemDeEstoqueNaLista): [number, number] {
  const minimo = Number(i.estoqueMinimo);
  const folga = minimo > 0 ? Number(i.saldo.disponivel) / minimo : 0;
  const grupo = i.saldo.situacao === "zerado" ? 0 : i.saldo.situacao === "abaixo_do_minimo" ? 1 : minimo > 0 ? 2 : 3;
  return [grupo, folga];
}

/** Os que entram no gráfico, na ordem em que vieram. */
function osDoGrafico(itens: ItemDeEstoqueNaLista[]): ItemDeEstoqueNaLista[] {
  if (itens.length <= BARRAS_POR_CATEGORIA) return itens;
  const escolhidos = new Set([...itens].sort((a, b) => { const [x, y] = [atencao(a), atencao(b)]; return x[0] - y[0] || x[1] - y[1]; }).slice(0, BARRAS_POR_CATEGORIA));
  return itens.filter((i) => escolhidos.has(i));
}

/**
 * As barras do painel "Valor em estoque", por categoria: a linha tracejada no
 * meio é o mínimo, a barra é o disponível. Sem mínimo, a barra não diz nada
 * sobre falta: fica em três quartos quando há saldo.
 */
export function prateleira(itens: readonly ItemDeEstoqueNaLista[]) {
  return categoriasDeItemDeEstoque.map((categoria: CategoriaDeItemDeEstoque) => {
    const daCategoria = itens.filter((i) => i.categoria === categoria);
    return { categoria, total: daCategoria.length, barras: osDoGrafico(daCategoria).map((i) => {
      const disponivel = Math.max(0, Number(i.saldo.disponivel));
      const minimo = Number(i.estoqueMinimo);
      const altura = disponivel <= 0 ? 0 : minimo > 0 ? Math.min(100, (disponivel / (minimo * 2)) * 100) : 75;
      return { id: i.id, nome: i.nome, situacao: i.saldo.situacao, altura: Math.round(altura), texto: `${i.nome}: ${qtd(disponivel, i.unidade)} disponíveis` };
    }) };
  }).filter((g) => g.barras.length);
}

/** A frase embaixo da barra de nível. */
export function textoDoMinimo(i: Pick<ItemDeEstoqueNaLista, "estoqueMinimo" | "unidade" | "saldo">): string {
  if (Number(i.estoqueMinimo) <= 0) return "Sem mínimo definido";
  const minimo = `Mínimo ${qtd(i.estoqueMinimo, i.unidade)}`;
  return Number(i.saldo.faltaParaOMinimo) > 0 ? `${minimo} · faltam ${qtd(i.saldo.faltaParaOMinimo, i.unidade)}` : minimo;
}

export type ColunaDoEstoque = "item" | "disponivel" | "situacao" | "valor";
export type OrdemDoEstoque = { coluna: ColunaDoEstoque; direcao: "asc" | "desc" };
export const ORDEM_DO_ESTOQUE: OrdemDoEstoque = { coluna: "item", direcao: "asc" };

export const proximaOrdemDoEstoque = (atual: OrdemDoEstoque, coluna: ColunaDoEstoque): OrdemDoEstoque =>
  atual.coluna === coluna ? { coluna, direcao: atual.direcao === "asc" ? "desc" : "asc" } : { coluna, direcao: coluna === "valor" ? "desc" : "asc" };

const PESO_DA_SITUACAO = { zerado: 0, abaixo_do_minimo: 1, normal: 2 } as const;

/** Inativos (que só a busca traz) sempre no fim; empate pelo nome. */
export function ordenarItens(itens: readonly ItemDeEstoqueNaLista[], ordem: OrdemDoEstoque): ItemDeEstoqueNaLista[] {
  const sinal = ordem.direcao === "asc" ? 1 : -1;
  const valor = (i: ItemDeEstoqueNaLista) =>
    ordem.coluna === "disponivel" ? Number(i.saldo.disponivel) : ordem.coluna === "valor" ? Number(i.saldo.valor) : ordem.coluna === "situacao" ? PESO_DA_SITUACAO[i.saldo.situacao] : 0;
  return [...itens].sort((a, b) => {
    if (a.ativo !== b.ativo) return a.ativo ? -1 : 1;
    const nomes = a.nome.localeCompare(b.nome, "pt-BR");
    return ordem.coluna === "item" ? sinal * nomes : sinal * (valor(a) - valor(b)) || nomes;
  });
}

const MESES = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];

/** Coluna "Movimentado": "hoje" ou "21 nov"; sem movimento, nulo. `hoje` é o dia de Manaus (AAAA-MM-DD). */
export function quandoMoveu(instante: string | null, hoje: string): string | null {
  if (!instante) return null;
  const dia = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Manaus", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(instante));
  if (dia === hoje) return "hoje";
  const [ano, mes, d] = dia.split("-");
  return `${Number(d)} ${MESES[Number(mes) - 1]}${ano === hoje.slice(0, 4) ? "" : ` ${ano}`}`;
}

// ---------------------------------------------------------------- pedir compra (Figma 03N)

export type LinhaDaReposicao = { item: ItemDeEstoqueNaLista; quantidade: string };
export type ModoDeReposicao = "junto" | "separado";
export type PedidoDaReposicao = { chave: string; empresa: ItemDeEstoqueNaLista["empresa"]; linhas: LinhaDaReposicao[] };

/** Um pedido por empresa (ou um por item): cada pedido de compra é de uma empresa só. */
export function pedidosDeReposicao(linhas: readonly LinhaDaReposicao[], modo: ModoDeReposicao): PedidoDaReposicao[] {
  if (modo === "separado") return linhas.map((l) => ({ chave: l.item.id, empresa: l.item.empresa, linhas: [l] }));
  return (["waze", "plugga"] as const).map((empresa) => ({ chave: empresa, empresa, linhas: linhas.filter((l) => l.item.empresa === empresa) })).filter((p) => p.linhas.length);
}

/** Valor estimado pelo custo médio; nulo quando nenhum item tem custo, para não mostrar zero inventado. */
export function valorEstimado(linhas: readonly { item: ItemDeEstoqueNaLista; numero: number | null }[]): number | null {
  const comCusto = linhas.filter((l) => l.item.saldo.custoMedio !== null && l.numero !== null);
  return comCusto.length ? Math.round(comCusto.reduce((soma, l) => soma + Number(l.item.saldo.custoMedio) * l.numero!, 0) * 100) / 100 : null;
}

/** O corpo do `POST /suprimentos/compras/pedidos`; o título segue o que a API usa ao abrir pedido por item. */
export function corpoDoPedidoDeReposicao(pedido: PedidoDaReposicao, extras: { prazo: string; responsavelId: string | null; observacao: string }) {
  const [primeiro] = pedido.linhas;
  const titulo = pedido.linhas.length === 1 ? `Reposição de estoque: ${primeiro!.item.codigo} · ${primeiro!.item.nome}` : `Reposição de estoque: ${pedido.linhas.length} itens`;
  return {
    empresa: pedido.empresa,
    titulo: titulo.slice(0, 200),
    descricao: extras.observacao.trim() || null,
    destino: "interno" as const,
    itens: pedido.linhas.map((l) => ({ descricao: l.item.nome, quantidade: l.quantidade, unidade: l.item.unidade, itemDeEstoqueId: l.item.id })),
    prazoEntregaDesejado: extras.prazo,
    responsavelId: extras.responsavelId,
  };
}

// ---------------------------------------------------------------- detalhes do item (Figma 03G)

/** Junta a página seguinte do histórico, sem repetir o dia da emenda. */
export function juntarHistorico<M extends { id: string }>(atuais: readonly M[], novas: readonly M[]): M[] {
  const vistas = new Set(atuais.map((m) => m.id));
  return [...atuais, ...novas.filter((m) => !vistas.has(m.id))];
}

// ---------------------------------------------------------------- movimentar (Figma 03H a 03K)

/** As partes da barra "hoje → depois", em % : o que fica, a diferença (entrou ou saiu) e o traço do mínimo. */
export function barraDaPrevia(hoje: number, depois: number, minimo: number): { fica: number; diferenca: number; sentido: "entra" | "sai"; minimo: number | null } {
  const referencia = Math.max(minimo * 2, hoje, depois, 1);
  const pct = (v: number) => Math.max(0, Math.min(100, (v / referencia) * 100));
  return { fica: pct(Math.min(hoje, depois)), diferenca: pct(Math.abs(depois - hoje)), sentido: depois >= hoje ? "entra" : "sai", minimo: minimo > 0 ? pct(minimo) : null };
}

// ---------------------------------------------------------------- movimentações (Figma 03C)

/** De que lado da linha do tempo a movimentação entra: o que entrou ou o que saiu (ou ficou reservado). */
export function ladoDaMovimentacao(m: { tipo: string; quantidade: string }): "entrou" | "saiu" {
  if (m.tipo === "entrada" || m.tipo === "liberacao") return "entrou";
  if (m.tipo === "ajuste") return Number(m.quantidade) > 0 ? "entrou" : "saiu";
  return "saiu";
}

/** A linha de baixo do cartão: o motivo do ajuste, o projeto de onde voltou ou para onde foi, ou o texto da API. */
export function textoDaMovimentacao(m: Pick<Movimentacao, "tipo" | "origem" | "destino" | "obra" | "pedido" | "observacao" | "origemOuDestino">): string {
  if (m.tipo === "ajuste") return m.observacao ?? m.origemOuDestino;
  if (m.obra && m.origem === "devolucao") return `Voltou de ${m.obra.nome}`;
  if (m.obra && m.destino === "obra") return m.pedido ? `${m.obra.nome} · ${numeroDoPedido(m.pedido.numero)}` : m.obra.nome;
  return m.origemOuDestino;
}

/** Os pontos do gráfico em % (x da esquerda, y do topo) e a curva num quadro de 100 × 100. */
export function curvaDoValor(valores: readonly number[]): { pontos: { x: number; y: number }[]; linha: string } {
  const [menor, maior] = [Math.min(...valores), Math.max(...valores)];
  const faixa = maior - menor;
  // Folga em cima para a marca e embaixo para a linha não colar no eixo; sem variação, a linha fica no meio.
  const pontos = valores.map((v, i) => ({ x: (i / Math.max(1, valores.length - 1)) * 100, y: faixa === 0 ? 55 : 85 - ((v - menor) / faixa) * 60 }));
  const linha = pontos.map((p, i) => {
    if (i === 0) return `M${p.x} ${p.y}`;
    const meio = (pontos[i - 1]!.x + p.x) / 2;
    return `C${meio} ${pontos[i - 1]!.y} ${meio} ${p.y} ${p.x} ${p.y}`;
  }).join("");
  return { pontos, linha };
}
