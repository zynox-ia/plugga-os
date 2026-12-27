import assert from "node:assert/strict";
import { describe, it } from "node:test";

import type { FornecedorNaLista } from "@plugga/shared";

import {
  barrasDoAno,
  ORDEM_INICIAL,
  ordenarFornecedores,
  paginar,
  proximaOrdemDeFornecedores,
  resultadoNaFicha,
  resumoDoAno,
  textoDeVitorias,
  textoDoPrazo,
} from "../app/lib/fornecedores-tela.ts";

const fornecedor = (nome: string, dados: Partial<FornecedorNaLista> = {}): FornecedorNaLista => ({
  id: nome, nome, nomeFantasia: null, documento: null, categoria: "kit_solar", contatoNome: null, telefone: null, email: null,
  formasDePagamento: [], cotacoes: 0, cidade: null, uf: null, ativo: true, updatedAt: "2026-12-01T00:00:00.000Z",
  compradoNoAno: null, prazoMedioDeEntregaDias: null, vitorias: 0, cotacoesRecentes: [], ...dados,
});

describe("resumo do ano", () => {
  it("sem compra no ano não inventa zero nem destaque", () => {
    assert.deepEqual(resumoDoAno({ total: null, porCategoria: [], maisComprado: null }), { total: null, porCategoria: [], maisComprado: null });
  });

  it("calcula a parte de cada categoria e de quem mais vendeu sobre as somas da API", () => {
    const resumo = resumoDoAno({
      total: "400.00",
      porCategoria: [{ categoria: "kit_solar", valor: "250.00" }, { categoria: "servico", valor: "150.00" }],
      maisComprado: fornecedor("B", { compradoNoAno: "250.00" }),
    });
    assert.equal(resumo.total, 400);
    assert.deepEqual(resumo.porCategoria, [{ categoria: "kit_solar", valor: 250, percentual: 63 }, { categoria: "servico", valor: 150, percentual: 38 }]);
    assert.equal(resumo.maisComprado?.fornecedor.nome, "B");
    assert.equal(resumo.maisComprado?.percentual, 63);
  });
});

describe("ordem", () => {
  const itens = [
    fornecedor("Zeta", { compradoNoAno: "10.00", prazoMedioDeEntregaDias: 9 }),
    fornecedor("Inativo", { compradoNoAno: "999.00", ativo: false }),
    fornecedor("Beta"),
    fornecedor("Alfa", { compradoNoAno: "50.00", prazoMedioDeEntregaDias: 2 }),
  ];
  const nomes = (lista: FornecedorNaLista[]) => lista.map((f) => f.nome);

  it("começa pelo maior comprado, com sem compra e inativos no fim", () => {
    assert.deepEqual(nomes(ordenarFornecedores(itens, ORDEM_INICIAL)), ["Alfa", "Zeta", "Beta", "Inativo"]);
  });

  it("por entrega cresce; quem não informou continua no fim nas duas direções", () => {
    const entrega = proximaOrdemDeFornecedores(ORDEM_INICIAL, "entrega");
    assert.equal(entrega.direcao, "asc");
    assert.deepEqual(nomes(ordenarFornecedores(itens, entrega)), ["Alfa", "Zeta", "Beta", "Inativo"]);
    assert.deepEqual(nomes(ordenarFornecedores(itens, proximaOrdemDeFornecedores(entrega, "entrega"))), ["Zeta", "Alfa", "Beta", "Inativo"]);
  });
});

describe("textos", () => {
  it("vitórias e prazo ficam vazios sem dado", () => {
    assert.equal(textoDeVitorias(0, 0), null);
    assert.equal(textoDeVitorias(2, 5), "venceu 2 de 5");
    assert.equal(textoDoPrazo(null), null);
    assert.equal(textoDoPrazo(1), "1 dia");
    assert.equal(textoDoPrazo(4.5, true), "4,5 dias úteis");
  });

  it("cotação não vencedora de pedido aberto está em análise", () => {
    const pedido = { id: "p", numero: 1, titulo: "t", empresa: "plugga" as const };
    assert.equal(resultadoNaFicha({ resultado: "venceu", pedido: { ...pedido, situacao: "concluido" } }), "venceu");
    assert.equal(resultadoNaFicha({ resultado: "nao_venceu", pedido: { ...pedido, situacao: "cotacoes" } }), "em_analise");
    assert.equal(resultadoNaFicha({ resultado: "escolhida", pedido: { ...pedido, situacao: "aprovacao_compra" } }), "em_analise");
    assert.equal(resultadoNaFicha({ resultado: "nao_venceu", pedido: { ...pedido, situacao: "cancelado" } }), "nao_venceu");
  });

  it("barras do ano: mês sem compra fica sem barra e o maior em destaque", () => {
    const barras = barrasDoAno(["100.00", null, "200.00"]);
    assert.deepEqual(barras.slice(0, 3).map((b) => [b.altura, b.destaque]), [[50, false], [0, false], [100, true]]);
    assert.equal(barras.length, 12);
  });

  it("pagina e diz o trecho mostrado", () => {
    const p = paginar([1, 2, 3, 4, 5, 6, 7], 2, 6);
    assert.deepEqual([p.visiveis, p.atual, p.paginas, p.texto], [[7], 2, 2, "Mostrando 7–7 de 7"]);
    assert.equal(paginar([1], 9, 6).atual, 1);
  });
});
