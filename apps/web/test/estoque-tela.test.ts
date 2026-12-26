import assert from "node:assert/strict";
import { describe, it } from "node:test";

import type { ItemDeEstoqueNaLista } from "@plugga/shared";

import { barraDaPrevia, corpoDoPedidoDeReposicao, curvaDoValor, juntarHistorico, ladoDaMovimentacao, textoDaMovimentacao, ordenarItens, pedidosDeReposicao, valorEstimado, ORDEM_DO_ESTOQUE, paraRepor, prateleira, quandoMoveu, resumoDoEstoque, textoDoMinimo } from "../app/lib/estoque-tela.ts";

const item = (nome: string, disponivel: number, minimo: number, extra: Partial<ItemDeEstoqueNaLista> = {}): ItemDeEstoqueNaLista => ({
  id: nome, empresa: "waze", codigo: nome, nome, categoria: "kit_solar", unidade: "un", estoqueMinimo: String(minimo), ativo: true, ultimaMovimentacaoEm: null,
  saldo: { emEstoque: String(disponivel), reservado: "0", disponivel: String(disponivel), custoMedio: "10.00", valor: (disponivel * 10).toFixed(2),
    situacao: disponivel <= 0 ? "zerado" : disponivel < minimo ? "abaixo_do_minimo" : "normal", faltaParaOMinimo: String(Math.max(0, minimo - disponivel)) },
  ...extra,
});

describe("estoque: tela", () => {
  const itens = [item("Cabo", 30, 100), item("Disjuntor", 0, 20), item("Módulo", 48, 20), item("Velho", 0, 5, { ativo: false })];

  it("repor traz o zerado antes do abaixo do mínimo e ignora inativo", () => {
    assert.deepEqual(paraRepor(itens).map((i) => i.nome), ["Disjuntor", "Cabo"]);
  });

  it("resumo soma o valor e conta as situações", () => {
    assert.deepEqual(resumoDoEstoque(itens.slice(0, 3)), { valor: 780, normais: 1, baixos: 1, zerados: 1 });
  });

  it("barras: o mínimo fica no meio, zerado sem altura", () => {
    assert.deepEqual(prateleira(itens.slice(0, 3))[0]!.barras.map((b) => b.altura), [15, 0, 100]);
  });

  it("barras: com muitos itens ficam os que mais pedem atenção, na ordem da lista, e o total é dito", () => {
    const muitos = [
      item("Folgado", 900, 10), item("Sem mínimo", 5, 0), item("Zerado", 0, 0), item("Baixo", 3, 10), item("No limite", 11, 10),
      ...Array.from({ length: 8 }, (_, i) => item(`Normal ${i}`, 40 + i, 10)),
    ];
    const [grupo] = prateleira(muitos);
    assert.equal(grupo!.total, 13);
    assert.deepEqual(grupo!.barras.map((b) => b.id), ["Zerado", "Baixo", "No limite", "Normal 0", "Normal 1", "Normal 2", "Normal 3", "Normal 4"]);
    assert.equal(prateleira(muitos.slice(0, 3))[0]!.total, 3);
  });

  it("frase do mínimo e data do último movimento", () => {
    assert.equal(textoDoMinimo(itens[0]!), "Mínimo 100 un · faltam 70 un");
    assert.equal(textoDoMinimo(item("X", 1, 0)), "Sem mínimo definido");
    assert.equal(quandoMoveu("2026-12-21T03:00:00Z", "2026-12-21"), "20 dez");
    assert.equal(quandoMoveu("2026-12-21T12:00:00Z", "2026-12-21"), "hoje");
    assert.equal(quandoMoveu(null, "2026-12-21"), null);
  });

  it("inativo fica no fim em qualquer ordem", () => {
    assert.equal(ordenarItens(itens, ORDEM_DO_ESTOQUE).at(-1)!.nome, "Velho");
    assert.equal(ordenarItens(itens, { coluna: "valor", direcao: "desc" }).at(-1)!.nome, "Velho");
  });
});

describe("estoque: pedir compra", () => {
  const linhas = [{ item: item("Cabo", 30, 100), quantidade: "70" }, { item: item("Papel", 2, 5, { empresa: "plugga" }), quantidade: "3" }, { item: item("Disjuntor", 0, 20), quantidade: "20" }];

  it("junta por empresa, ou separa por item", () => {
    assert.deepEqual(pedidosDeReposicao(linhas, "junto").map((p) => [p.empresa, p.linhas.length]), [["waze", 2], ["plugga", 1]]);
    assert.equal(pedidosDeReposicao(linhas, "separado").length, 3);
  });

  it("monta o pedido de reposição com o item vinculado", () => {
    const corpo = corpoDoPedidoDeReposicao(pedidosDeReposicao(linhas, "junto")[1]!, { prazo: "2027-01-08", responsavelId: null, observacao: " " });
    assert.deepEqual(corpo, { empresa: "plugga", titulo: "Reposição de estoque: Papel · Papel", descricao: null, destino: "estoque", prazoEntregaDesejado: "2027-01-08", responsavelId: null,
      itens: [{ descricao: "Papel", quantidade: "3", unidade: "un", itemDeEstoqueId: "Papel" }] });
  });

  it("estima pelo custo médio e fica vazio sem custo", () => {
    assert.equal(valorEstimado([{ item: item("Cabo", 30, 100), numero: 70 }]), 700);
    const semCusto = item("Novo", 0, 5);
    assert.equal(valorEstimado([{ item: { ...semCusto, saldo: { ...semCusto.saldo, custoMedio: null } }, numero: 5 }]), null);
  });
});

describe("estoque: histórico do item", () => {
  it("junta a página mais antiga sem repetir o dia da emenda", () => {
    assert.deepEqual(juntarHistorico([{ id: "c" }, { id: "b" }], [{ id: "b" }, { id: "a" }]).map((m) => m.id), ["c", "b", "a"]);
  });
});

describe("estoque: prévia da movimentação", () => {
  it("separa o que fica do que entra ou sai, com o mínimo na mesma escala", () => {
    assert.deepEqual(barraDaPrevia(120, 160, 40), { fica: 75, diferenca: 25, sentido: "entra", minimo: 25 });
    assert.deepEqual(barraDaPrevia(100, 80, 0), { fica: 80, diferenca: 20, sentido: "sai", minimo: null });
  });
});

describe("estoque: movimentações", () => {
  it("separa o que entrou do que saiu, com o ajuste pelo sinal", () => {
    const lado = (tipo: string, quantidade = "1") => ladoDaMovimentacao({ tipo, quantidade });
    assert.deepEqual([lado("entrada"), lado("liberacao"), lado("saida"), lado("reserva"), lado("ajuste", "2"), lado("ajuste", "-2")], ["entrou", "entrou", "saiu", "saiu", "entrou", "saiu"]);
  });

  it("escreve o motivo do ajuste, o projeto e o pedido na linha do cartão", () => {
    const base = { tipo: "saida", origem: null, destino: null, obra: null, pedido: null, observacao: null, origemOuDestino: "Interno · Escritório" } as const;
    const obra = { id: "o", nome: "Hotel Mar Verde" };
    assert.equal(textoDaMovimentacao(base), "Interno · Escritório");
    assert.equal(textoDaMovimentacao({ ...base, tipo: "ajuste", observacao: "Contagem do mês" }), "Contagem do mês");
    assert.equal(textoDaMovimentacao({ ...base, tipo: "entrada", origem: "devolucao", obra }), "Voltou de Hotel Mar Verde");
    assert.equal(textoDaMovimentacao({ ...base, destino: "obra", obra, pedido: { id: "p", numero: 7 } }), "Hotel Mar Verde · PC-0007");
  });

  it("desenha a curva do menor ao maior valor e fica no meio sem variação", () => {
    assert.deepEqual(curvaDoValor([100, 300]).pontos, [{ x: 0, y: 85 }, { x: 100, y: 25 }]);
    assert.deepEqual(curvaDoValor([50, 50, 50]).pontos.map((p) => p.y), [55, 55, 55]);
    assert.match(curvaDoValor([1, 2, 3]).linha, /^M0 85C25 85 25 55 50 55/);
  });
});
