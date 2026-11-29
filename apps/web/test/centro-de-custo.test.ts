import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, it } from "node:test";

import {
  listarProjetosDoCentroRespostaSchema,
  projetoDoCentroRespostaSchema,
  type Acesso,
  type ListarProjetosDoCentroResposta,
  type ProjetoDoCentro,
  type ProjetoDoCentroResumo,
  type Tela,
} from "@plugga/shared";

import { fechadaPeloPortaoDoFinanceiro, podeAbrirPagina } from "../app/lib/acesso-paginas.ts";
import {
  anelDoOrcamento,
  barraDoOrcamento,
  centavosDoDecimal,
  centavosDoDecimalDaApi,
  centavosDoTexto,
  comEntradasNovas,
  comSaidasNovas,
  consultaDosProjetos,
  contagemDasCompras,
  ehIdDeProjeto,
  entradaNova,
  etapaDaCompra,
  GRUPOS_DA_SAIDA,
  GRUPOS_PARA_ESCOLHER,
  hrefDoProjeto,
  hrefDosProjetos,
  iniciais,
  lerFiltrosDosProjetos,
  listaDoContrato,
  nomeDoCliente,
  notasDosTotais,
  notasDoResumo,
  prazoDoVencimento,
  problemasDaNovaDespesa,
  problemasDaNovaEntrada,
  projetoDoContrato,
  projetoDoResumo,
  projetosPorCliente,
  projetoVazio,
  reais,
  reaisNaNota,
  resumoComNovas,
  saidaNova,
  saidasPorGrupo,
  totaisComNovas,
  usoDoMaterial,
  vencimentosDoProjeto,
  type Projeto,
  type ProjetoCompleto,
} from "../app/lib/centro-de-custo.ts";
import * as recursos from "../app/lib/recursos.ts";

const so = (...telas: Tela[]): Acesso => ({ plataforma: null, departamentos: [{ departamento: "financeiro", nivel: "membro", telas }] });
const ROTA = "/financeiro/centro-de-custo";

// ------------------------------------------------------------------ fixtures sintéticas (só neste teste)

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const CLIENTE = { id: id(1), nome: "Cliente Sintético Alfa" };
const RESP = { id: id(2), nome: "Responsável Sintética" };

const resumoVazio = { recebido: "0.00", aReceber: "0.00", pago: "0.00", aPagar: "0.00", material: "0.00", gasto: "0.00", resultado: "0.00", resultadoPrevisto: "0.00", comprometido: "0.00", orcamentoConsumido: null };

/**
 * O projeto A: recebido 25.000,00 e a receber 5.000,00; pago 12.000,00 (material 8.000,00 + serviços 4.000,00) e a pagar 3.000,00
 * (2.900,00 de serviços e 100,00 a classificar); material do estoque 2.500,00; orçamento 40.000,00. A cancelada não conta em nada.
 * gasto = 12.000 + 2.500 = 14.500; resultado = 25.000 − 14.500 = 10.500; comprometido = 12.000 + 3.000 + 2.500 = 17.500;
 * previsto = 25.000 + 5.000 − 17.500 = 12.500; 17.500 / 40.000 = 44%.
 */
const A_RESUMO: ProjetoDoCentroResumo = {
  id: id(10), nome: "Projeto Sintético A", empresa: "plugga", cliente: CLIENTE, classe: "fisico", tipo: "Energia solar", situacao: "em_andamento",
  responsavel: RESP, inicio: "2026-03-02", orcamento: "40000.00",
  resumo: { recebido: "25000.00", aReceber: "5000.00", pago: "12000.00", aPagar: "3000.00", material: "2500.00", gasto: "14500.00", resultado: "10500.00", resultadoPrevisto: "12500.00", comprometido: "17500.00", orcamentoConsumido: { percentual: 44, estourou: false } },
  contagens: { entradas: 2, saidas: 3, material: 2, compras: 2 },
};
const A: ProjetoDoCentro = {
  ...A_RESUMO,
  entradas: [
    { id: id(100), codigo: "CR-0001", descricao: "Entrada sintética", vencimento: "2026-04-10", recebidaEm: "2026-04-09", situacao: "recebida", valor: "25000.00", observacao: null },
    { id: id(101), codigo: "CR-0002", descricao: "Parcela sintética", vencimento: "2026-12-10", recebidaEm: null, situacao: "a_receber", valor: "5000.00", observacao: "Observação sintética" },
    { id: id(102), codigo: "CR-0003", descricao: "Cobrança em dobro", vencimento: "2026-04-10", recebidaEm: null, situacao: "cancelada", valor: "9999.00", observacao: null },
  ],
  saidas: [
    { id: id(110), codigo: "CP-0001", descricao: "Módulos", favorecido: "Fornecedor Sintético", grupo: "material", categoria: { id: id(900), codigo: "5.1", nome: "Material" }, vencimento: "2026-04-20", pagaEm: "2026-04-19", situacao: "paga", valor: "8000.00", origem: { tipo: "pedido_de_compra", codigo: "PC-0001" }, observacao: null },
    { id: id(111), codigo: "CP-0002", descricao: "Laudo", favorecido: "Laudos Sintéticos", grupo: "servicos", categoria: null, vencimento: "2026-05-02", pagaEm: "2026-05-02", situacao: "paga", valor: "4000.00", origem: { tipo: "avulsa" }, observacao: null },
    { id: id(112), codigo: "CP-0003", descricao: "Obra civil", favorecido: "Empreiteiro Sintético", grupo: "servicos", categoria: null, vencimento: "2026-12-05", pagaEm: null, situacao: "a_pagar", valor: "2900.00", origem: { tipo: "avulsa" }, observacao: null },
    { id: id(113), codigo: "CP-0004", descricao: "Frete em dobro", favorecido: "Transportadora Sintética", grupo: "outras", categoria: null, vencimento: "2026-04-21", pagaEm: null, situacao: "cancelada", valor: "620.00", origem: { tipo: "avulsa" }, observacao: null },
    { id: id(114), codigo: "CP-0005", descricao: "Despesa sem categoria", favorecido: "Fornecedor Sintético", grupo: "a_classificar", categoria: null, vencimento: "2026-12-07", pagaEm: null, situacao: "a_pagar", valor: "100.00", origem: { tipo: "avulsa" }, observacao: null },
  ],
  material: [
    { id: id(120), item: "EST-0001", nome: "Cabo solar 6 mm", quantidade: "120", unidade: "m", custoUnitario: "12.3456", valor: "1481.47", data: "2026-04-15", registradaPor: "Almoxarife Sintético" },
    { id: id(121), item: "EST-0002", nome: "Conector MC4", quantidade: "2.500", unidade: "un", custoUnitario: "407.4120", valor: "1018.53", data: "2026-04-16", registradaPor: null },
  ],
  compras: [
    { id: id(130), codigo: "PC-0001", titulo: "Módulos fotovoltaicos", fornecedor: "Fornecedor Sintético", etapa: "concluido", valor: "8000.00", custo: { tipo: "conta", codigo: "CP-0001" } },
    { id: id(131), codigo: "PC-0002", titulo: "Estrutura de fixação", fornecedor: null, etapa: "cotacoes", valor: null, custo: { tipo: "ainda_sem_conta" } },
  ],
};

/** O projeto interno: sem cliente, sem orçamento, sem nada vinculado. */
const INTERNO_RESUMO: ProjetoDoCentroResumo = {
  id: id(11), nome: "Projeto Interno Sintético", empresa: "waze", cliente: null, classe: "servico", tipo: "Interno", situacao: "nao_iniciado",
  responsavel: null, inicio: null, orcamento: null, resumo: resumoVazio, contagens: { entradas: 0, saidas: 0, material: 0, compras: 0 },
};

/** Um projeto que passou do orçamento: 18.000,00 comprometidos para 10.000,00. */
const ESTOURADO_RESUMO: ProjetoDoCentroResumo = {
  id: id(12), nome: "Projeto Estourado Sintético", empresa: "waze", cliente: { id: id(3), nome: "Cliente Sintético Beta" }, classe: "fisico", tipo: "Projeto", situacao: "concluido",
  responsavel: RESP, inicio: "2026-01-05", orcamento: "10000.00",
  resumo: { ...resumoVazio, recebido: "1000.00", pago: "18000.00", gasto: "18000.00", resultado: "-17000.00", resultadoPrevisto: "-17000.00", comprometido: "18000.00", orcamentoConsumido: { percentual: 180, estourou: true } },
  contagens: { entradas: 1, saidas: 1, material: 0, compras: 0 },
};

const LISTA: ListarProjetosDoCentroResposta = {
  hoje: "2026-11-27",
  itens: [A_RESUMO, INTERNO_RESUMO, ESTOURADO_RESUMO],
  total: 3,
  totais: { recebido: "26000.00", aReceber: "5000.00", gasto: "32500.00", aPagar: "3000.00", resultado: "-6500.00", acimaDoOrcamento: 1 },
  clientes: [CLIENTE, { id: id(3), nome: "Cliente Sintético Beta" }],
};

const completo = (): ProjetoCompleto => projetoDoContrato(A);
const resumoDe = (p: ProjetoDoCentroResumo): Projeto => projetoDoResumo(p);
const soma = (valores: number[]) => valores.reduce((t, v) => t + v, 0);
const nbsp = (t: string) => t.split(String.fromCharCode(160)).join(" ");

describe("o Centro de custo vale em produção pelo portão do Financeiro e pela tela (PLU-362, F6)", () => {
  it("não há mais trava de desenvolvimento nem exemplos", () => {
    assert.equal("prototipoDoCentroDeCustoHabilitado" in recursos, false);
    assert.equal("itemDoCentroDeCusto" in recursos, false);
    const lib = path.join(import.meta.dirname, "../app/lib");
    assert.equal(existsSync(path.join(lib, "prototipo-centro-de-custo-exemplos.ts")), false);
    assert.equal(existsSync(path.join(lib, "prototipo-centro-de-custo.ts")), false);
  });

  it("abre no desenvolvimento e nos testes, só com a tela Centro de custo", () => {
    for (const caminho of [ROTA, hrefDoProjeto(id(10))]) {
      for (const NODE_ENV of ["development", "test"]) {
        assert.equal(podeAbrirPagina(so("financeiro.centro-de-custo"), caminho, { NODE_ENV }), true, `${NODE_ENV} ${caminho}`);
        for (const tela of ["financeiro.pagar", "financeiro.receber", "financeiro.conciliacao", "financeiro.fiscal", "financeiro.relatorios"] as const) {
          assert.equal(podeAbrirPagina(so(tela), caminho, { NODE_ENV }), false, `${tela} ${caminho}`);
        }
        assert.equal(podeAbrirPagina(so(), caminho, { NODE_ENV }), false);
      }
    }
    assert.equal(podeAbrirPagina({ plataforma: null, departamentos: [{ departamento: "financeiro", nivel: "gerente" }] }, ROTA, { NODE_ENV: "development" }), true);
    assert.equal(podeAbrirPagina({ plataforma: "admin", departamentos: [] }, ROTA, { NODE_ENV: "development" }), true);
    assert.equal(podeAbrirPagina({ plataforma: null, departamentos: [{ departamento: "crm", nivel: "gerente" }] }, ROTA, { NODE_ENV: "development" }), false);
  });

  it("em produção, o portão do Financeiro fechado fecha a tela; ligado pela variável (a CI), a tela abre para quem a tem", () => {
    const fechado = { NODE_ENV: "production" };
    const ligado = { NODE_ENV: "production", NEXT_PUBLIC_FINANCEIRO_HABILITADO: "true" };
    for (const caminho of [ROTA, hrefDoProjeto(id(10)), "/financeiro/%63entro-de-custo", "/financeiro/Centro-de-Custo/"]) {
      assert.equal(fechadaPeloPortaoDoFinanceiro(caminho, fechado), true, caminho);
      assert.equal(fechadaPeloPortaoDoFinanceiro(caminho, ligado), false, caminho);
      assert.equal(podeAbrirPagina(so("financeiro.centro-de-custo"), caminho, fechado), false, caminho);
    }
    assert.equal(podeAbrirPagina(so("financeiro.centro-de-custo"), ROTA, ligado), true);
    assert.equal(podeAbrirPagina(so("financeiro.centro-de-custo"), hrefDoProjeto(id(10)), ligado), true);
    assert.equal(podeAbrirPagina(so("financeiro.pagar"), ROTA, ligado), false, "outra tela do Financeiro não abre o Centro de custo");
    assert.equal(podeAbrirPagina(so("financeiro.centro-de-custo"), "/financeiro/lancamentos", ligado), false);
  });

  it("sem NODE_ENV conhecido, o portão fica fechado (falha fechada)", () => {
    for (const NODE_ENV of [undefined, "", "staging"]) {
      assert.equal(fechadaPeloPortaoDoFinanceiro(ROTA, NODE_ENV === undefined ? {} : { NODE_ENV }), true, String(NODE_ENV));
    }
  });
});

describe("o contrato de exemplo deste teste é válido", () => {
  it("a lista e o detalhe passam nos schemas do servidor", () => {
    assert.doesNotThrow(() => listarProjetosDoCentroRespostaSchema.parse(LISTA));
    assert.doesNotThrow(() => projetoDoCentroRespostaSchema.parse({ hoje: "2026-11-27", projeto: A }));
  });
});

describe("dinheiro: decimal da API ↔ centavos da tela", () => {
  it("converte sem ponto flutuante, com 0, 1 ou 2 casas e com sinal", () => {
    assert.equal(centavosDoDecimalDaApi("1234.50"), 123_450);
    assert.equal(centavosDoDecimalDaApi("1234.5"), 123_450);
    assert.equal(centavosDoDecimalDaApi("7"), 700);
    assert.equal(centavosDoDecimalDaApi("0.07"), 7);
    assert.equal(centavosDoDecimalDaApi("0.00"), 0);
    assert.equal(centavosDoDecimalDaApi("-12.30"), -1_230);
    assert.equal(centavosDoDecimalDaApi("-0.01"), -1);
    // O que dá errado com float: 0,1 + 0,2 e 1,15 × 100.
    assert.equal(centavosDoDecimalDaApi("1.15"), 115);
    assert.equal(centavosDoDecimalDaApi("4.35"), 435);
    assert.equal(centavosDoDecimalDaApi("1234567890.99"), 123_456_789_099);
  });

  it("recusa o que não é decimal (o contrato já barra antes; aqui não passa calado)", () => {
    for (const ruim of ["", "abc", "1,5", "1.234", "1e3", "--1", " 1.00"]) assert.throws(() => centavosDoDecimalDaApi(ruim), /decimal inválido/, ruim);
  });
});

describe("adaptador contrato → modelo da tela", () => {
  it("o resumo do servidor vira o resumo da tela, em centavos, sem recalcular", () => {
    const p = resumoDe(A_RESUMO);
    assert.deepEqual(p.resumo, {
      recebido: 2_500_000, aReceber: 500_000, pago: 1_200_000, aPagar: 300_000, material: 250_000, gasto: 1_450_000,
      resultado: 1_050_000, resultadoPrevisto: 1_250_000, comprometido: 1_750_000, orcamento: { valor: 4_000_000, percentual: 44, estourou: false },
    });
    assert.equal(p.orcamento, 4_000_000);
    assert.equal(p.responsavel, RESP.nome);
    assert.deepEqual(p.cliente, CLIENTE);
    assert.deepEqual(p.contagens, A_RESUMO.contagens);
    assert.equal(resumoDe(ESTOURADO_RESUMO).resumo.resultado, -1_700_000, "o resultado pode ser negativo");
    assert.equal(resumoDe(ESTOURADO_RESUMO).resumo.orcamento?.estourou, true);
  });

  it("cliente nulo e sem orçamento: o projeto interno", () => {
    const p = resumoDe(INTERNO_RESUMO);
    assert.equal(p.cliente, null);
    assert.equal(nomeDoCliente(p), "Sem cliente");
    assert.equal(p.orcamento, null);
    assert.equal(p.resumo.orcamento, null);
    assert.equal(p.responsavel, null);
    assert.equal(p.inicio, null);
    assert.equal(barraDoOrcamento(p.resumo), null, "sem orçamento, sem barra");
    assert.equal(anelDoOrcamento(p.resumo), null);
    assert.equal(projetoVazio(p), true);
  });

  it("o detalhe traz as linhas em centavos; a observação nula some; o material não tem previsto", () => {
    const p = completo();
    assert.deepEqual(p.entradas.map((e) => [e.codigo, e.valor, e.situacao]), [["CR-0001", 2_500_000, "recebida"], ["CR-0002", 500_000, "a_receber"], ["CR-0003", 999_900, "cancelada"]]);
    assert.equal("observacao" in p.entradas[0]!, false);
    assert.equal(p.entradas[1]!.observacao, "Observação sintética");
    assert.deepEqual(p.saidas.map((s) => [s.codigo, s.grupo, s.valor]), [["CP-0001", "material", 800_000], ["CP-0002", "servicos", 400_000], ["CP-0003", "servicos", 290_000], ["CP-0004", "outras", 62_000], ["CP-0005", "a_classificar", 10_000]]);
    assert.deepEqual(p.saidas[0]!.origem, { tipo: "pedido_de_compra", codigo: "PC-0001" });
    const [cabo, conector] = p.material;
    assert.deepEqual([cabo!.quantidade, cabo!.valor], [120, 148_147]);
    assert.ok(Math.abs(cabo!.custoUnitario - 1_234.56) < 1e-6, "o custo unitário guarda as casas de centavo, em centavos");
    assert.deepEqual([conector!.quantidade, conector!.valor, conector!.registradaPor], [2.5, 101_853, null]);
    assert.ok(Math.abs(conector!.custoUnitario - 40_741.2) < 1e-6);
    assert.equal("previsto" in cabo!, false, "material sem previsto");
    assert.deepEqual(p.compras.map((c) => [c.codigo, c.valor, c.custo.tipo]), [["PC-0001", 800_000, "conta"], ["PC-0002", null, "ainda_sem_conta"]]);
  });

  it("a lista vira projetos, o total, os totais do topo e os clientes do filtro", () => {
    const l = listaDoContrato(LISTA);
    assert.equal(l.hoje, "2026-11-27");
    assert.equal(l.total, 3);
    assert.deepEqual(l.projetos.map((p) => p.nome), ["Projeto Sintético A", "Projeto Interno Sintético", "Projeto Estourado Sintético"]);
    assert.deepEqual(l.totais, { recebido: 2_600_000, aReceber: 500_000, gasto: 3_250_000, aPagar: 300_000, resultado: -650_000, acimaDoOrcamento: 1 });
    assert.deepEqual(l.clientes.map((c) => c.nome), ["Cliente Sintético Alfa", "Cliente Sintético Beta"]);
  });

  it("os totais do servidor batem com a soma dos resumos mostrados (o contrato da lista sem teto)", () => {
    const l = listaDoContrato(LISTA);
    assert.equal(l.totais.recebido, soma(l.projetos.map((p) => p.resumo.recebido)));
    assert.equal(l.totais.gasto, soma(l.projetos.map((p) => p.resumo.gasto)));
    assert.equal(l.totais.resultado, soma(l.projetos.map((p) => p.resumo.resultado)));
    assert.equal(l.totais.acimaDoOrcamento, l.projetos.filter((p) => p.resumo.orcamento?.estourou).length);
  });

  it("as linhas do detalhe somam o resumo do servidor (cancelado fora)", () => {
    const p = completo();
    const conta = <T extends { situacao: string }>(linhas: T[], situacao: string, valor: (l: T) => number) => soma(linhas.filter((l) => l.situacao === situacao).map(valor));
    assert.equal(p.resumo.recebido, conta(p.entradas, "recebida", (e) => e.valor));
    assert.equal(p.resumo.aReceber, conta(p.entradas, "a_receber", (e) => e.valor));
    assert.equal(p.resumo.pago, conta(p.saidas, "paga", (s) => s.valor));
    assert.equal(p.resumo.material, 250_000);
    assert.equal(p.resumo.material, soma(p.material.map((m) => m.valor)));
    assert.equal(p.resumo.gasto, p.resumo.pago + p.resumo.material);
    assert.equal(p.resumo.resultado, p.resumo.recebido - p.resumo.gasto);
    assert.equal(p.resumo.resultadoPrevisto, p.resumo.recebido + p.resumo.aReceber - p.resumo.comprometido);
  });
});

describe("saídas por grupo: os do servidor, com Outras e A classificar, sem Frete", () => {
  it("a ordem e os nomes dos grupos", () => {
    assert.deepEqual(GRUPOS_DA_SAIDA.map((g) => g.rotulo), [
      "Material e equipamentos", "Mão de obra", "Serviços de terceiros", "Locação de equipamentos", "Impostos e taxas", "Outras despesas", "A classificar",
    ]);
    assert.equal(GRUPOS_DA_SAIDA.some((g) => /frete/i.test(g.rotulo) || (g.id as string) === "frete"), false);
    assert.equal(GRUPOS_PARA_ESCOLHER.some((g) => g.id === "a_classificar"), false, "o formulário não oferece 'a classificar'");
    assert.equal(GRUPOS_PARA_ESCOLHER.length, 6);
  });

  it("agrupa pela ordem fixa; o total e o percentual não contam a cancelada, que segue na lista do grupo", () => {
    const grupos = saidasPorGrupo(completo());
    assert.deepEqual(grupos.map((g) => g.grupo), ["material", "servicos", "outras", "a_classificar"]);
    const servicos = grupos.find((g) => g.grupo === "servicos")!;
    assert.equal(servicos.total, 690_000);
    const outras = grupos.find((g) => g.grupo === "outras")!;
    assert.equal(outras.saidas.length, 1);
    assert.equal(outras.total, 0, "a única saída do grupo está cancelada");
    assert.equal(outras.percentual, 0);
    // Os grupos somam o mesmo que Pago + A pagar do resumo (o que não está cancelado).
    const r = completo().resumo;
    assert.equal(soma(grupos.map((g) => g.total)), r.pago + r.aPagar);
    assert.equal(grupos.reduce((t, g) => t + g.percentual, 0) >= 99, true);
    assert.deepEqual(saidasPorGrupo({ saidas: [] }), []);
  });
});

describe("visão por cliente: o projeto interno vai para 'Sem cliente'", () => {
  it("agrupa por cliente, soma o resumo do servidor e deixa 'Sem cliente' por último", () => {
    const projetos = [INTERNO_RESUMO, A_RESUMO, ESTOURADO_RESUMO, { ...A_RESUMO, id: id(13), nome: "Outro do Alfa" }].map(resumoDe);
    const grupos = projetosPorCliente(projetos);
    assert.deepEqual(grupos.map((g) => [g.cliente.nome, g.projetos.length]), [["Cliente Sintético Alfa", 2], ["Cliente Sintético Beta", 1], ["Sem cliente", 1]]);
    const alfa = grupos[0]!;
    assert.equal(alfa.resultado, 2 * 1_050_000);
    assert.equal(alfa.recebido, 2 * 2_500_000);
    assert.deepEqual(grupos[2]!.empresas, ["waze"]);
    assert.deepEqual([...alfa.empresas], ["plugga"]);
  });
});

describe("filtros e endereços", () => {
  it("o endereço guarda os filtros e descarta o que não é válido", () => {
    const filtros = lerFiltrosDosProjetos({ visao: "clientes", empresa: "waze", cliente: id(1), situacao: "em_andamento", busca: "  usina " });
    assert.deepEqual(filtros, { visao: "clientes", empresa: "waze", cliente: id(1), situacao: "em_andamento", busca: "usina" });
    assert.equal(hrefDosProjetos(filtros), `/financeiro/centro-de-custo?visao=clientes&empresa=waze&cliente=${id(1)}&situacao=em_andamento&busca=usina`);
    assert.deepEqual(lerFiltrosDosProjetos({ visao: "quadro", empresa: "outra", cliente: "x", situacao: "toString" }), { visao: "cards" });
    assert.equal(lerFiltrosDosProjetos({ visao: "lista" }).visao, "lista");
    assert.equal(lerFiltrosDosProjetos({ busca: "x".repeat(300) }).busca?.length, 120);
    assert.equal(lerFiltrosDosProjetos({ busca: "   " }).busca, undefined);
    // A ficha em modal vai no endereço, com os filtros da lista por baixo.
    assert.equal(hrefDosProjetos({ visao: "cards", empresa: "plugga" }, id(10)), `/financeiro/centro-de-custo?empresa=plugga&projeto=${id(10)}`);
    assert.equal(hrefDosProjetos({ visao: "cards" }), "/financeiro/centro-de-custo");
    assert.equal(hrefDoProjeto("a b"), "/financeiro/centro-de-custo/a%20b");
  });

  it("a consulta da API leva empresa, clienteId, situação e busca (a visão é só da tela)", () => {
    assert.deepEqual(consultaDosProjetos({ visao: "lista", empresa: "waze", cliente: id(1), situacao: "concluido", busca: "CP-0233" }), { empresa: "waze", clienteId: id(1), situacao: "concluido", busca: "CP-0233" });
    assert.deepEqual(consultaDosProjetos({ visao: "cards" }), { empresa: undefined, clienteId: undefined, situacao: undefined, busca: undefined });
  });

  it("só um uuid vale como id de projeto ou de cliente", () => {
    assert.equal(ehIdDeProjeto(id(10)), true);
    for (const ruim of [undefined, "", "usina-solar", "../../x", `${id(10)}/x`, "00000000-0000-4000-8000-00000000000g"]) assert.equal(ehIdDeProjeto(ruim), false, String(ruim));
  });
});

describe("valores em reais", () => {
  it("com o sinal de menos tipográfico no negativo; na nota, sem centavos a partir de R$ 1.000", () => {
    assert.equal(nbsp(reais(123_456)), "R$ 1.234,56");
    assert.equal(nbsp(reais(-5_000)), "− R$ 50,00");
    assert.equal(nbsp(reaisNaNota(3_253_314)), "R$ 32.533");
    assert.equal(nbsp(reaisNaNota(100_000)), "R$ 1.000");
    assert.equal(nbsp(reaisNaNota(99_999)), "R$ 999,99");
    assert.equal(nbsp(reaisNaNota(0)), "R$ 0,00");
    assert.equal(nbsp(reaisNaNota(-1_348_800)), "− R$ 13.488");
  });
});

describe("nova entrada a partir do centro de custo (por enquanto só em memória)", () => {
  const campos = { descricao: "4ª parcela · comissionamento", competencia: "2026-11", valor: "1.234,56", vencimento: "2026-12-20", observacao: "" };

  it("o valor digitado vira centavos; vazio, zero ou inválido não serve", () => {
    assert.equal(centavosDoTexto("1.234,56"), 123_456);
    assert.equal(centavosDoTexto("890"), 89_000);
    assert.equal(centavosDoTexto("0,5"), 50);
    for (const ruim of ["", "0", "0,00", "abc", "1,234", "-5"]) assert.equal(centavosDoTexto(ruim), null, ruim);
  });

  it("pede descrição, competência, valor e vencimento, sem vencimento no passado", () => {
    assert.deepEqual(problemasDaNovaEntrada(campos, "2026-11-27"), {});
    const vazia = problemasDaNovaEntrada({ descricao: " ", competencia: "", valor: "", vencimento: "", observacao: "" }, "2026-11-27");
    assert.deepEqual(Object.keys(vazia).sort(), ["competencia", "descricao", "valor", "vencimento"]);
    assert.equal(problemasDaNovaEntrada({ ...campos, vencimento: "2026-11-26" }, "2026-11-27").vencimento, "o vencimento não pode ser antes de hoje.");
  });

  it("nasce a receber, marcada como nova, e entra no resumo da lista e do detalhe sem mexer no recebido", () => {
    const nova = entradaNova(campos, 1);
    assert.equal(nova.situacao, "a_receber");
    assert.equal(nova.valor, 123_456);
    assert.equal(nova.nova, true);
    const lista = resumoDe(A_RESUMO);
    const antes = lista.resumo;
    const depois = comEntradasNovas(lista, [nova]);
    assert.equal(depois.resumo.aReceber, antes.aReceber + 123_456);
    assert.equal(depois.resumo.recebido, antes.recebido, "a receber não muda o recebido");
    assert.equal(depois.resumo.resultado, antes.resultado);
    assert.equal(depois.resumo.resultadoPrevisto, antes.resultadoPrevisto + 123_456);
    assert.equal(depois.contagens.entradas, lista.contagens.entradas + 1);
    assert.equal("entradas" in depois, false, "a lista não tem linhas");
    assert.equal(comEntradasNovas(lista, []), lista, "sem novas, o mesmo projeto");
    const detalhe = comEntradasNovas(completo(), [nova]);
    assert.equal(detalhe.entradas[0], nova, "no detalhe, a nova vem primeiro");
    assert.equal(detalhe.entradas.length, 4);
    assert.equal(projetoVazio(comEntradasNovas(resumoDe(INTERNO_RESUMO), [nova])), false, "o projeto vazio deixa de ser vazio");
  });
});

describe("nova despesa a partir do centro de custo (por enquanto só em memória)", () => {
  const campos = { projetoId: id(10), categoria: "servicos" as const, favorecido: "Laudos & Cia", competencia: "2026-11", vencimento: "2026-12-05", descricao: "Laudo de aterramento", valor: "1234.56", observacao: "" };
  const ids = [id(10), id(11), id(12)];

  it("o valor do campo de moeda (decimal em reais) vira centavos; vazio, zero ou inválido não serve", () => {
    assert.equal(centavosDoDecimal("1234.56"), 123_456);
    assert.equal(centavosDoDecimal("890.00"), 89_000);
    assert.equal(centavosDoDecimal("0.50"), 50);
    assert.equal(centavosDoDecimal("25000"), 2_500_000);
    for (const ruim of ["", "0", "0.00", "abc", "1,234", "-5.00", "1.234.56"]) assert.equal(centavosDoDecimal(ruim), null, ruim);
  });

  it("pede projeto, categoria, fornecedor, competência, vencimento, descrição e valor; só os grupos do formulário valem", () => {
    assert.deepEqual(problemasDaNovaDespesa(campos, ids), {});
    const vazia = problemasDaNovaDespesa({ projetoId: "", categoria: "", favorecido: " ", competencia: "", vencimento: "", descricao: " ", valor: "", observacao: "" }, ids);
    assert.deepEqual(Object.keys(vazia).sort(), ["categoria", "competencia", "descricao", "favorecido", "projetoId", "valor", "vencimento"]);
    assert.equal(problemasDaNovaDespesa({ ...campos, projetoId: "nao-existe" }, ids).projetoId, "escolha um projeto da lista.");
    assert.equal(problemasDaNovaDespesa({ ...campos, vencimento: "2026-02-30" }, ids).vencimento, "escolha um vencimento válido.");
    assert.equal(problemasDaNovaDespesa({ ...campos, categoria: "outras" }, ids).categoria, undefined);
    assert.equal(problemasDaNovaDespesa({ ...campos, categoria: "a_classificar" }, ids).categoria, "escolha a categoria.");
    assert.equal(problemasDaNovaDespesa({ ...campos, categoria: "frete" as never }, ids).categoria, "escolha a categoria.", "Frete saiu");
  });

  it("o vencimento no passado vale (a conta nasce vencida), como na conta a pagar do Financeiro", () => {
    assert.deepEqual(problemasDaNovaDespesa({ ...campos, vencimento: "2026-01-10" }, ids), {});
  });

  it("nasce a pagar, avulsa e marcada como nova, e entra no resumo, no grupo e nos vencimentos", () => {
    const nova = saidaNova(campos, 7);
    assert.equal(nova.situacao, "a_pagar");
    assert.equal(nova.valor, 123_456);
    assert.equal(nova.grupo, "servicos");
    assert.equal(nova.favorecido, "Laudos & Cia");
    assert.deepEqual(nova.origem, { tipo: "avulsa" });
    assert.equal(nova.nova, true);
    const p = completo();
    const depois = comSaidasNovas(p, [nova]);
    assert.equal(depois.resumo.aPagar, p.resumo.aPagar + 123_456);
    assert.equal(depois.resumo.gasto, p.resumo.gasto, "a pagar não muda o que já saiu");
    assert.equal(depois.resumo.comprometido, p.resumo.comprometido + 123_456);
    assert.equal(depois.resumo.resultadoPrevisto, p.resumo.resultadoPrevisto - 123_456);
    assert.equal(depois.resumo.orcamento?.percentual, Math.round(((1_750_000 + 123_456) / 4_000_000) * 100));
    assert.equal(saidasPorGrupo(depois).find((g) => g.grupo === "servicos")?.saidas[0]?.id, nova.id);
    assert.equal(vencimentosDoProjeto(depois, "2026-11-27").some((v) => v.tipo === "saida" && v.nova === true && v.descricao === "Laudo de aterramento"), true);
    assert.equal(comSaidasNovas(p, []), p, "sem novas, o mesmo projeto");
  });

  it("o resumo com novas fecha as contas e o orçamento estoura quando passa do limite", () => {
    const r = resumoDe(ESTOURADO_RESUMO).resumo;
    const com = resumoComNovas(r, [], [saidaNova({ ...campos, valor: "100.00" }, 1)]);
    assert.equal(com.comprometido, 1_810_000);
    assert.equal(com.orcamento?.percentual, 181);
    assert.equal(com.orcamento?.estourou, true);
    const semOrcamento = resumoDe(INTERNO_RESUMO).resumo;
    assert.equal(resumoComNovas(semOrcamento, [entradaNova({ descricao: "x", competencia: "2026-11", valor: "10,00", vencimento: "2026-12-01", observacao: "" }, 2)], []).orcamento, null);
  });

  it("os cartões do topo acompanham o que se criou nos projetos mostrados", () => {
    const antes = listaDoContrato(LISTA);
    const nova = saidaNova({ ...campos, projetoId: id(10), valor: "100.00" }, 3);
    const depois = antes.projetos.map((p) => (p.id === id(10) ? comSaidasNovas(p, [nova]) : p));
    const t = totaisComNovas(antes.totais, antes.projetos, depois);
    assert.equal(t.aPagar, antes.totais.aPagar + 10_000);
    assert.equal(t.recebido, antes.totais.recebido);
    assert.equal(t.acimaDoOrcamento, antes.totais.acimaDoOrcamento);
    // Uma despesa que estoura o orçamento do projeto A entra na contagem dos acima do orçamento.
    const grande = antes.projetos.map((p) => (p.id === id(10) ? comSaidasNovas(p, [saidaNova({ ...campos, valor: "30000.00" }, 4)]) : p));
    assert.equal(totaisComNovas(antes.totais, antes.projetos, grande).acimaDoOrcamento, antes.totais.acimaDoOrcamento + 1);
  });
});

describe("barra do orçamento no estilo do Estoque", () => {
  it("sólido o que saiu, hachurado o a pagar, traço no limite; estouro depois do traço", () => {
    const a = barraDoOrcamento(resumoDe(A_RESUMO).resumo)!;
    assert.equal(a.tom, "normal");
    assert.ok(a.saiu < a.comprometido && a.comprometido < a.limite);
    assert.equal(nbsp(a.legenda), "Orçamento R$ 40.000,00 · 44% consumido");
    const estourado = barraDoOrcamento(resumoDe(ESTOURADO_RESUMO).resumo)!;
    assert.equal(estourado.tom, "estourado");
    assert.ok(estourado.limite < estourado.comprometido && estourado.comprometido <= 100, "o estouro aparece depois do traço do limite");
    assert.equal(nbsp(estourado.legenda), "Orçamento R$ 10.000,00 · R$ 8.000,00 acima");
    const muito = barraDoOrcamento({ ...resumoDe(ESTOURADO_RESUMO).resumo, comprometido: 2_000_000, orcamento: { valor: 1_000_000, percentual: 200, estourou: true } })!;
    assert.deepEqual([muito.comprometido, muito.limite], [100, 50]);
    const atencao = barraDoOrcamento({ ...resumoDe(A_RESUMO).resumo, orcamento: { valor: 1_900_000, percentual: 92, estourou: false } })!;
    assert.equal(atencao.tom, "atencao", "92% fica em atenção");
  });

  it("o anel do orçamento: o que saiu e o comprometido em % do orçamento, até 100; atenção e vermelho só no estouro", () => {
    assert.deepEqual(anelDoOrcamento(resumoDe(A_RESUMO).resumo), { saiu: 36.3, comprometido: 43.8, tom: "normal", livre: 2_250_000 });
    const estourado = anelDoOrcamento(resumoDe(ESTOURADO_RESUMO).resumo)!;
    assert.deepEqual([estourado.comprometido, estourado.tom, estourado.livre], [100, "estourado", 0]);
  });
});

describe("próximos vencimentos do projeto", () => {
  it("o que falta receber e pagar, em ordem de data, com o prazo no tom da Visão geral; cancelado, recebido e pago não entram", () => {
    const v = vencimentosDoProjeto(completo(), "2026-12-03");
    assert.deepEqual(v.map((l) => [l.codigo, l.tipo, l.prazo]), [
      ["CP-0003", "saida", "vence em 2 dias"],
      ["CP-0005", "saida", "vence em 4 dias"],
      ["CR-0002", "entrada", "vence em 7 dias"],
    ]);
    const vencida = vencimentosDoProjeto(completo(), "2026-12-12");
    assert.deepEqual(vencida.map((l) => [l.codigo, l.prazo, l.tom]), [["CP-0003", "vencida há 7 dias", "perigo"], ["CP-0005", "vencida há 5 dias", "perigo"], ["CR-0002", "vencida há 2 dias", "perigo"]]);
    assert.deepEqual([prazoDoVencimento(0), prazoDoVencimento(1).prazo, prazoDoVencimento(-1).prazo], [{ prazo: "vence hoje", tom: "alerta" }, "vence amanhã", "vencida há 1 dia"]);
  });
});

describe("notas curtas dos cartões de resumo: no máximo duas linhas", () => {
  type L = { base: string; extra?: string };
  const txt = (linhas: readonly L[]) => linhas.map((l) => nbsp(l.base + (l.extra ?? "")));

  it("o Gasto e o Recebido têm uma linha só, simétricas; o Resultado, até duas", () => {
    const n = notasDoResumo(resumoDe(A_RESUMO).resumo);
    assert.deepEqual(txt(n.gasto), ["+ R$ 3.000 a pagar"]);
    assert.deepEqual(txt(n.recebido), ["+ R$ 5.000 a receber"]);
    assert.deepEqual(txt(n.resultado), ["recebido − gasto", "previsto R$ 12.500"]);
  });

  it("sem a pagar ou sem a receber, a nota diz que não há nada", () => {
    const r = resumoDe(A_RESUMO).resumo;
    assert.deepEqual(txt(notasDoResumo({ ...r, aPagar: 0 }).gasto), ["nada a pagar"]);
    assert.deepEqual(txt(notasDoResumo({ ...r, aReceber: 0 }).recebido), ["nada a receber"]);
    assert.deepEqual(txt(notasDoResumo({ ...r, aReceber: 0, aPagar: 0 }).resultado), ["recebido − gasto"]);
  });

  it("nenhuma nota passa de duas linhas, e cada linha cabe em ~38 letras", () => {
    for (const p of [A_RESUMO, INTERNO_RESUMO, ESTOURADO_RESUMO].map(resumoDe)) {
      const n = notasDoResumo(p.resumo);
      for (const linhas of [n.recebido, n.gasto, n.resultado]) {
        assert.ok(linhas.length >= 1 && linhas.length <= 2, p.nome);
        for (const l of txt(linhas)) assert.ok(l.length <= 38, `${p.nome}: "${l}"`);
      }
    }
  });

  it("os cartões da lista usam a mesma regra", () => {
    const t = notasDosTotais({ aReceber: 10_849_000, aPagar: 3_395_000 });
    assert.deepEqual(txt(t.recebido), ["+ R$ 108.490 a receber"]);
    assert.deepEqual(txt(t.gasto), ["pago e material", "+ R$ 33.950 a pagar"]);
    assert.deepEqual(txt(t.resultado), ["recebido − gasto"]);
  });
});

describe("identidade da ficha: iniciais, material, compras", () => {
  it("as iniciais de quem não tem avatar: as duas primeiras palavras, com acento e espaços sobrando", () => {
    assert.equal(iniciais("João Ferreira"), "JF");
    assert.equal(iniciais("  clínica   vida plena "), "CV");
    assert.equal(iniciais("Rafael"), "R");
    assert.equal(iniciais(""), "");
    assert.equal(iniciais("Sem cliente"), "SC");
  });

  it("o material mostra a parte do item no custo do material (não há previsto)", () => {
    const p = completo();
    assert.deepEqual(usoDoMaterial(p.material[0]!, p.resumo.material), { percentual: 59, barra: 59, texto: "do custo do material" });
    assert.deepEqual(usoDoMaterial(p.material[1]!, p.resumo.material), { percentual: 41, barra: 41, texto: "do custo do material" });
    assert.deepEqual(usoDoMaterial({ valor: 0 }, 0), { percentual: 0, barra: 0, texto: "do custo do material" });
  });

  it("as compras estão nas 7 etapas reais do pedido, com a posição e o rótulo", () => {
    assert.deepEqual(etapaDaCompra({ etapa: "pedido_gerado" }), { posicao: 1, total: 7, rotulo: "Pedido gerado", concluida: false });
    assert.deepEqual(etapaDaCompra({ etapa: "concluido" }), { posicao: 7, total: 7, rotulo: "Concluído", concluida: true });
    const compras = completo().compras;
    assert.deepEqual(compras.map((c) => etapaDaCompra(c).rotulo), ["Concluído", "Cotações"]);
    assert.deepEqual(contagemDasCompras(compras), { concluidos: 1, emAndamento: 0, emCotacao: 1 });
    assert.deepEqual(contagemDasCompras([]), { concluidos: 0, emAndamento: 0, emCotacao: 0 });
  });
});

describe("a ficha do projeto não leva a outras telas", () => {
  const lerFonte = (arquivo: string) => readFileSync(path.join(import.meta.dirname, "..", "app", "components", "financeiro", arquivo), "utf8");

  it("o código do registro de origem e o nome do cliente são texto: sem link nem rota de origem", () => {
    for (const arquivo of ["registros-do-projeto.tsx", "capa-do-projeto.tsx", "visao-geral-do-projeto.tsx"]) {
      const fonte = lerFonte(arquivo);
      assert.equal(/ROTA_DA_ORIGEM|TelasDeOrigem|\babre\b/.test(fonte), false, `${arquivo}: sem rota de origem`);
      assert.equal(/Cadastro em Projetos/.test(fonte), false, `${arquivo}: sem o link de cadastro`);
    }
    assert.equal(/next\/link/.test(lerFonte("registros-do-projeto.tsx")), false, "registros-do-projeto não usa Link");
    assert.match(lerFonte("capa-do-projeto.tsx"), /<span className=\{styles\.cliente\}>\{nomeDoCliente\(p\)\}<\/span>/);
    const visao = lerFonte("visao-geral-do-projeto.tsx");
    assert.equal((visao.match(/<Link\b/g) ?? []).length, 0);
    assert.equal(/next\/link|\boutros\b|hrefDe\b|AvatarDoCliente/.test(visao), false, "a Visão geral não repete o cliente nem lista outros projetos");
    assert.match(visao, /aria-label="Dados do projeto"/);
  });
});

describe("a tela lê a API e não carrega dados de exemplo (PLU-362, F6)", () => {
  const WEB = path.resolve(import.meta.dirname, "..");
  const ler = (relativo: string) => readFileSync(path.join(WEB, relativo), "utf8").replace(/\r\n/g, "\n");

  for (const pagina of ["app/financeiro/centro-de-custo/page.tsx", "app/financeiro/centro-de-custo/[projeto]/page.tsx"]) {
    it(`${pagina}: guarda da sessão e da tela antes de ler, sem NODE_ENV nem exemplos`, () => {
      const codigo = ler(pagina);
      assert.match(codigo, /await exigirPagina\(/);
      assert.ok(codigo.indexOf("await exigirPagina(") < codigo.indexOf("await fetch"), "a guarda vem antes da leitura");
      assert.doesNotMatch(codigo, /NODE_ENV|exemplos/);
      assert.match(codigo, /EstadoDaApi/, "a falha de leitura é um estado de erro");
    });
  }

  it("a ficha lê o detalhe pelo proxy da própria origem e confere a resposta no schema do contrato", () => {
    const ficha = ler("app/components/financeiro/ficha-do-projeto.tsx");
    assert.match(ficha, /\/api\/financeiro\/centro-de-custo\//);
    assert.match(ficha, /projetoDoCentroRespostaSchema\.safeParse/);
  });

  it("nenhum componente do Centro de custo importa o módulo antigo", () => {
    for (const arquivo of ["centro-de-custo-view", "ficha-do-projeto", "registros-do-projeto", "visao-geral-do-projeto", "capa-do-projeto", "centro-de-custo-partes", "nova-despesa", "nova-entrada-do-projeto", "pagina-do-projeto", "projeto-do-centro-de-custo", "ilustracoes-do-projeto"]) {
      assert.doesNotMatch(ler(`app/components/financeiro/${arquivo}.tsx`), /prototipo-centro-de-custo/, arquivo);
    }
    assert.doesNotMatch(ler("app/lib/centro-de-custo.ts"), /rotótipo|PROTÓTIPO/);
  });
});
