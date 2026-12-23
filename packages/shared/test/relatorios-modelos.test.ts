import assert from "node:assert/strict";
import { test } from "node:test";

import {
  agrupamentoDoRelatorio, baseDoRelatorio, criarRelatorioSchema, definicaoDoRelatorioSchema, editarRelatorioSchema, filtrosDoRelatorioSchema,
  janelaDoRelatorio, lancamentosDaLinhaSchema, listarRelatoriosSalvosRespostaSchema, modelosDeRelatorio, modelosDoRelatorio,
  obterModeloDoRelatorio, opcoesDosRelatoriosSchema, periodoDoRelatorioSchema, relatorioSalvoSchema, resolverAtalhoDoPeriodo,
  ladosDoRelatorio, LIMITE_DOS_MODELOS_DA_EQUIPE, listarRelatoriosSalvosQuerySchema, resolverPeriodo, resultadoDoRelatorioSchema, resumoDoRelatorioSchema, tipoDoRelatorio,
} from "../dist/relatorios-do-financeiro.js";

const ID = "6f1c2d3e-4a5b-4c6d-8e9f-0a1b2c3d4e5f";
const OUTRO = "7a2b3c4d-5e6f-4a7b-8c9d-0e1f2a3b4c5d";
const AUTOR = { id: ID, nome: "Maria Souza" };
const MES = { atalho: "mes" };

const mensagens = (r: { error?: { issues: { path: PropertyKey[]; message: string }[] } }) => (r.error?.issues ?? []).map((i) => `${i.path.join(".")}: ${i.message}`);
const uuids = (n: number) => Array.from({ length: n }, (_, i) => `00000000-0000-4000-8000-${String(i).padStart(12, "0")}`);

// ---------------------------------------------------------------- os 8 modelos

test("os 8 modelos têm id, nome, descrição e os campos que aceitam (PLU-360 R2)", () => {
  assert.deepEqual([...modelosDeRelatorio], ["categorias", "impostos", "fornecedor", "cliente", "projeto", "fluxo", "abertas", "comparativo"]);
  assert.deepEqual(modelosDoRelatorio.map((m) => m.id), [...modelosDeRelatorio]);
  assert.equal(new Set(modelosDoRelatorio.map((m) => m.nome)).size, 8);
  for (const modelo of modelosDoRelatorio) {
    assert.ok(modelo.nome && modelo.descricao, modelo.id);
    for (const universal of ["empresa", "agrupamento", "janela"]) assert.ok(modelo.campos.includes(universal as never), `${modelo.id} ${universal}`);
    assert.equal(new Set(modelo.campos).size, modelo.campos.length, modelo.id);
  }
  assert.equal(obterModeloDoRelatorio("impostos").nome, "Impostos por modalidade");
  assert.deepEqual(modelosDoRelatorio.map((m) => [m.id, m.tipoFixo, m.baseFixa]), [
    ["categorias", null, null], ["impostos", "saida", "realizado"], ["fornecedor", "saida", null], ["cliente", "entrada", null],
    ["projeto", null, null], ["fluxo", null, "realizado"], ["abertas", null, "vencimento"], ["comparativo", null, null],
  ]);
});

test("o lado, a base, o agrupamento e a janela vêm do modelo e dos filtros (PLU-360 R2)", () => {
  assert.equal(tipoDoRelatorio("impostos", {}), "saida");
  assert.equal(tipoDoRelatorio("cliente", {}), "entrada");
  assert.equal(tipoDoRelatorio("categorias", {}), null);
  assert.equal(tipoDoRelatorio("categorias", { tipo: "entrada" }), "entrada");
  assert.equal(baseDoRelatorio("abertas", { base: "competencia" }), "vencimento");
  assert.equal(baseDoRelatorio("categorias", {}), "realizado");
  assert.equal(baseDoRelatorio("categorias", { base: "competencia" }), "competencia");
  assert.equal(agrupamentoDoRelatorio("fornecedor", {}), "fornecedor");
  assert.equal(agrupamentoDoRelatorio("fornecedor", { agrupamento: "periodo" }), "periodo");
  assert.equal(janelaDoRelatorio("fluxo", {}), "mes");
  assert.equal(janelaDoRelatorio("fluxo", { janela: "semana" }), "semana");
  assert.equal(janelaDoRelatorio("categorias", { janela: "semana" }), null);
});

// ---------------------------------------------------------------- filtros

test("o filtro de um modelo recusa o campo que o modelo não aceita (PLU-360 R2)", () => {
  const casos: [string, Record<string, unknown>][] = [
    ["impostos", { cliente: [ID] }],
    ["impostos", { grupo: ["2.01"] }],
    ["impostos", { base: "vencimento" }],
    ["impostos", { tipo: "entrada" }],
    ["fornecedor", { cliente: [ID] }],
    ["cliente", { fornecedor: [ID] }],
    ["projeto", { conta: [ID] }],
    ["fluxo", { base: "competencia" }],
    ["fluxo", { situacao: "aberta" }],
    ["abertas", { grupo: ["2.01"] }],
    ["abertas", { base: "realizado" }],
    ["comparativo", { cliente: [ID] }],
  ];
  for (const [modelo, filtros] of casos) {
    assert.equal(filtrosDoRelatorioSchema(modelo as never).safeParse(filtros).success, false, `${modelo} ${JSON.stringify(filtros)}`);
  }
  // O que o modelo aceita passa.
  assert.equal(filtrosDoRelatorioSchema("categorias").safeParse({ empresa: ["plugga"], base: "vencimento", situacao: "vencida", cliente: [ID], conta: [OUTRO], tipo: "saida" }).success, true);
  assert.equal(filtrosDoRelatorioSchema("fluxo").safeParse({ janela: "dia", conta: [ID], grupo: ["2.01"], categoria: ["2.01.03"], tipo: "entrada" }).success, true);
  assert.equal(filtrosDoRelatorioSchema("abertas").safeParse({ tipo: "saida", situacao: "vencida", fornecedor: [ID], projeto: [OUTRO], agrupamento: "atraso" }).success, true);
  assert.equal(filtrosDoRelatorioSchema("impostos").safeParse({ categoria: ["2.04.01"], fornecedor: [ID], projeto: [ID], conta: [ID] }).success, true);
  assert.equal(filtrosDoRelatorioSchema("categorias").safeParse({}).success, true);
});

test("o campo de fora do modelo na definição vira erro no caminho do filtro, com mensagem clara (PLU-360 R2)", () => {
  const r = definicaoDoRelatorioSchema.safeParse({ modelo: "impostos", filtros: { cliente: [ID] }, periodo: MES });
  assert.equal(r.success, false);
  assert.deepEqual(mensagens(r), ['filtros.cliente: O filtro "cliente" não vale no modelo "Impostos por modalidade".']);
  assert.equal(definicaoDoRelatorioSchema.safeParse({ modelo: "impostos", filtros: { inventado: 1 }, periodo: MES }).success, false);
  assert.equal(definicaoDoRelatorioSchema.safeParse({ modelo: "relatorio", filtros: {}, periodo: MES }).success, false);
  assert.equal(definicaoDoRelatorioSchema.safeParse({ modelo: "impostos", filtros: {}, periodo: MES, extra: 1 }).success, false);
});

test("cada lista de filtro tem até 50 opções (PLU-360 R2)", () => {
  const schema = filtrosDoRelatorioSchema("categorias");
  for (const campo of ["cliente", "fornecedor", "projeto", "conta"]) {
    assert.equal(schema.safeParse({ [campo]: uuids(50) }).success, true, `${campo} 50`);
    const r = schema.safeParse({ [campo]: uuids(51) });
    assert.equal(r.success, false, `${campo} 51`);
    assert.ok(mensagens(r)[0]?.includes("até 50"), campo);
  }
  const codigos = (n: number, formato: (i: number) => string) => Array.from({ length: n }, (_, i) => formato(i));
  assert.equal(schema.safeParse({ grupo: codigos(50, (i) => `${i % 10}.${String(i).padStart(2, "0")}`) }).success, true);
  assert.equal(schema.safeParse({ grupo: codigos(51, (i) => `${i % 10}.${String(i).padStart(2, "0")}`) }).success, false);
  assert.equal(schema.safeParse({ categoria: codigos(50, (i) => `2.${String(i).padStart(2, "0")}.01`) }).success, true);
  assert.equal(schema.safeParse({ categoria: codigos(51, (i) => `2.${String(i).padStart(2, "0")}.01`) }).success, false);
  // Só as duas empresas; id e código com formato.
  assert.equal(schema.safeParse({ empresa: ["plugga", "waze"] }).success, true);
  assert.equal(schema.safeParse({ empresa: ["plugga", "waze", "plugga"] }).success, false);
  assert.equal(schema.safeParse({ empresa: ["outra"] }).success, false);
  assert.equal(schema.safeParse({ cliente: ["nao-e-id"] }).success, false);
  assert.equal(schema.safeParse({ categoria: ["Material"] }).success, false);
  assert.equal(schema.safeParse({ grupo: ["2.01.01"] }).success, false);
  // O valor único não é lista.
  assert.equal(schema.safeParse({ cliente: ID }).success, false);
});

test("a situação só vale fora da base Realizado, e a faixa de atraso só nas contas em aberto (PLU-360 R2)", () => {
  const categorias = filtrosDoRelatorioSchema("categorias");
  assert.equal(categorias.safeParse({ situacao: "aberta" }).success, false);
  assert.equal(categorias.safeParse({ base: "realizado", situacao: "aberta" }).success, false);
  assert.equal(categorias.safeParse({ base: "vencimento", situacao: "aberta" }).success, true);
  assert.equal(categorias.safeParse({ base: "competencia", situacao: "realizada" }).success, true);
  assert.equal(filtrosDoRelatorioSchema("abertas").safeParse({ situacao: "realizada" }).success, false);
  assert.equal(filtrosDoRelatorioSchema("abertas").safeParse({ situacao: "aberta" }).success, true);
  assert.equal(categorias.safeParse({ agrupamento: "atraso" }).success, false);
  assert.equal(filtrosDoRelatorioSchema("abertas").safeParse({ agrupamento: "atraso" }).success, true);
  assert.equal(categorias.safeParse({ agrupamento: "periodo", janela: "semana" }).success, true);
  assert.equal(categorias.safeParse({ agrupamento: "mensal" }).success, false);
  assert.equal(categorias.safeParse({ janela: "ano" }).success, false);
});

// ---------------------------------------------------------------- período

test("o período é um atalho OU datas, nunca os dois nem nenhum (PLU-360 R2)", () => {
  for (const atalho of ["mes", "anterior", "trimestre", "ano"]) assert.deepEqual(periodoDoRelatorioSchema.parse({ atalho }), { atalho });
  assert.deepEqual(periodoDoRelatorioSchema.parse({ de: "2026-11-01", ate: "2026-11-30" }), { de: "2026-11-01", ate: "2026-11-30" });
  assert.equal(periodoDoRelatorioSchema.safeParse({ de: "2026-11-05", ate: "2026-11-05" }).success, true);

  const os_dois = periodoDoRelatorioSchema.safeParse({ atalho: "mes", de: "2026-11-01", ate: "2026-11-30" });
  assert.equal(os_dois.success, false);
  assert.deepEqual(mensagens(os_dois), ["atalho: Escolha um atalho ou informe as datas, não os dois."]);
  assert.equal(periodoDoRelatorioSchema.safeParse({ atalho: "mes", de: "2026-11-01" }).success, false);
  assert.deepEqual(mensagens(periodoDoRelatorioSchema.safeParse({})), ["atalho: Escolha um atalho ou informe as datas."]);
  assert.deepEqual(mensagens(periodoDoRelatorioSchema.safeParse({ de: "2026-11-01" })), ["ate: Informe o início e o fim do período."]);
  assert.deepEqual(mensagens(periodoDoRelatorioSchema.safeParse({ ate: "2026-11-01" })), ["de: Informe o início e o fim do período."]);
  assert.deepEqual(mensagens(periodoDoRelatorioSchema.safeParse({ de: "2026-11-30", ate: "2026-11-01" })), ["ate: O fim do período vem depois do início."]);
  assert.equal(periodoDoRelatorioSchema.safeParse({ atalho: "semana" }).success, false);
  assert.equal(periodoDoRelatorioSchema.safeParse({ atalho: "mes", extra: 1 }).success, false);
  assert.equal(periodoDoRelatorioSchema.safeParse({ de: "2026-02-30", ate: "2026-03-01" }).success, false);
});

test("as datas do período ficam entre 2000-01-01 e 2100-12-31 (PLU-360 R2)", () => {
  assert.equal(periodoDoRelatorioSchema.safeParse({ de: "2000-01-01", ate: "2100-12-31" }).success, true);
  for (const [de, ate] of [["1999-12-31", "2026-11-30"], ["2026-11-01", "2101-01-01"], ["9999-12-31", "9999-12-31"], ["0001-01-01", "0001-01-01"]]) {
    const r = periodoDoRelatorioSchema.safeParse({ de, ate });
    assert.equal(r.success, false, `${de} a ${ate}`);
    assert.ok(r.error?.issues.some((i) => i.message === "Escolha um dia entre 01/01/2000 e 31/12/2100."), `${de} a ${ate}`);
  }
});

test("resolverPeriodo resolve o atalho no calendário de hoje e deixa as datas como estão (PLU-360 R2)", () => {
  // Mês e mês passado, com o mês de 28, 29, 30 e 31 dias.
  assert.deepEqual(resolverPeriodo({ atalho: "mes" }, "2026-11-29"), { de: "2026-11-01", ate: "2026-11-30" });
  assert.deepEqual(resolverPeriodo({ atalho: "mes" }, "2026-12-31"), { de: "2026-12-01", ate: "2026-12-31" });
  assert.deepEqual(resolverPeriodo({ atalho: "mes" }, "2026-02-01"), { de: "2026-02-01", ate: "2026-02-28" });
  assert.deepEqual(resolverPeriodo({ atalho: "mes" }, "2028-02-29"), { de: "2028-02-01", ate: "2028-02-29" });
  assert.deepEqual(resolverPeriodo({ atalho: "anterior" }, "2026-11-29"), { de: "2026-10-01", ate: "2026-10-31" });
  assert.deepEqual(resolverPeriodo({ atalho: "anterior" }, "2026-03-31"), { de: "2026-02-01", ate: "2026-02-28" });
  assert.deepEqual(resolverPeriodo({ atalho: "anterior" }, "2026-01-01"), { de: "2025-12-01", ate: "2025-12-31" });
  assert.deepEqual(resolverPeriodo({ atalho: "anterior" }, "2028-03-15"), { de: "2028-02-01", ate: "2028-02-29" });
  // Ano.
  assert.deepEqual(resolverPeriodo({ atalho: "ano" }, "2026-11-29"), { de: "2026-01-01", ate: "2026-12-31" });
  assert.deepEqual(resolverPeriodo({ atalho: "ano" }, "2026-01-01"), { de: "2026-01-01", ate: "2026-12-31" });
  assert.deepEqual(resolverPeriodo({ atalho: "ano" }, "2026-12-31"), { de: "2026-01-01", ate: "2026-12-31" });
  // Trimestre civil, nos dois limites de cada um.
  const trimestres: [string, string, string][] = [
    ["2026-01-01", "2026-01-01", "2026-03-31"], ["2026-03-31", "2026-01-01", "2026-03-31"],
    ["2026-04-01", "2026-04-01", "2026-06-30"], ["2026-06-30", "2026-04-01", "2026-06-30"],
    ["2026-07-01", "2026-07-01", "2026-09-30"], ["2026-09-30", "2026-07-01", "2026-09-30"],
    ["2026-10-01", "2026-10-01", "2026-12-31"], ["2026-11-29", "2026-10-01", "2026-12-31"], ["2026-12-31", "2026-10-01", "2026-12-31"],
    ["2028-02-29", "2028-01-01", "2028-03-31"],
  ];
  for (const [hoje, de, ate] of trimestres) assert.deepEqual(resolverPeriodo({ atalho: "trimestre" }, hoje), { de, ate }, hoje);
  // Datas fixas passam como estão, e o atalho resolvido continua dentro da faixa do contrato.
  assert.deepEqual(resolverPeriodo({ de: "2026-11-03", ate: "2026-11-17" }, "2030-01-01"), { de: "2026-11-03", ate: "2026-11-17" });
  assert.equal(periodoDoRelatorioSchema.safeParse(resolverPeriodo({ atalho: "anterior" }, "2026-01-15")).success, true);
  assert.deepEqual(resolverAtalhoDoPeriodo("mes", "2026-11-29"), resolverPeriodo({ atalho: "mes" }, "2026-11-29"));
  assert.throws(() => resolverPeriodo({ atalho: "mes" }, "29/11/2026"), RangeError);
});

// ---------------------------------------------------------------- definição, salvo, criar e editar

test("criar e editar mandam o nome e a definição; a espécie padrão é relatório (PLU-360 R2)", () => {
  const definicao = { modelo: "fornecedor", filtros: { base: "vencimento", situacao: "vencida", fornecedor: [ID] }, periodo: MES };
  const criado = criarRelatorioSchema.parse({ nome: "  Fornecedores do mês  ", ...definicao });
  assert.equal(criado.nome, "Fornecedores do mês");
  assert.equal(criado.especie, "relatorio");
  assert.deepEqual(criado.periodo, MES);
  assert.equal(criarRelatorioSchema.parse({ especie: "modelo", nome: "Modelo", ...definicao }).especie, "modelo");
  assert.equal(criarRelatorioSchema.safeParse({ especie: "rascunho", nome: "x", ...definicao }).success, false);
  assert.equal(criarRelatorioSchema.safeParse({ nome: "   ", ...definicao }).success, false);
  assert.equal(criarRelatorioSchema.safeParse({ nome: "x".repeat(101), ...definicao }).success, false);
  assert.equal(criarRelatorioSchema.safeParse({ nome: "x".repeat(100), ...definicao }).success, true);
  assert.equal(criarRelatorioSchema.safeParse({ ...definicao }).success, false);
  assert.equal(criarRelatorioSchema.safeParse({ nome: "x", ...definicao, autor: AUTOR }).success, false);
  // O campo de fora do modelo, a lista longa e o período inválido são recusados também ao criar e editar.
  assert.equal(criarRelatorioSchema.safeParse({ nome: "x", ...definicao, filtros: { cliente: [ID] } }).success, false);
  assert.equal(criarRelatorioSchema.safeParse({ nome: "x", ...definicao, filtros: { fornecedor: uuids(51) } }).success, false);
  assert.equal(criarRelatorioSchema.safeParse({ nome: "x", ...definicao, periodo: { atalho: "mes", de: "2026-11-01", ate: "2026-11-30" } }).success, false);
  assert.equal(editarRelatorioSchema.safeParse({ nome: "Novo nome", ...definicao, periodo: { de: "2026-10-01", ate: "2026-10-31" } }).success, true);
  assert.equal(editarRelatorioSchema.safeParse({ nome: "Novo nome", ...definicao, especie: "modelo" }).success, false);
  assert.equal(editarRelatorioSchema.safeParse({ nome: "Novo nome" }).success, false);
  assert.equal(editarRelatorioSchema.safeParse({ nome: "x", ...definicao, filtros: { grupo: ["2.01"], cliente: [ID] } }).success, false);
});

test("o relatório salvo leva a espécie, o autor, as datas e o período como atalho ou datas (PLU-360 R2)", () => {
  const base = {
    id: ID, especie: "relatorio", nome: "Fechamento", modelo: "categorias", filtros: { empresa: ["waze"], categoria: ["2.01.01"] },
    periodo: { atalho: "anterior" }, autor: AUTOR, createdAt: "2026-11-29T14:00:00.000Z", updatedAt: "2026-11-29T15:30:00.000Z",
  };
  assert.deepEqual(relatorioSalvoSchema.parse(base).periodo, { atalho: "anterior" });
  assert.deepEqual(relatorioSalvoSchema.parse({ ...base, especie: "modelo", periodo: { de: "2026-01-01", ate: "2026-03-31" } }).periodo, { de: "2026-01-01", ate: "2026-03-31" });
  assert.equal(relatorioSalvoSchema.safeParse({ ...base, autor: null }).success, false);
  assert.equal(relatorioSalvoSchema.safeParse({ ...base, autor: { id: ID } }).success, false);
  assert.equal(relatorioSalvoSchema.safeParse({ ...base, updatedAt: "ontem" }).success, false);
  assert.equal(relatorioSalvoSchema.safeParse({ ...base, modelo: "impostos", filtros: { cliente: [ID] } }).success, false);
  assert.equal(relatorioSalvoSchema.safeParse({ ...base, periodo: { atalho: "mes", de: "2026-11-01", ate: "2026-11-30" } }).success, false);

  const resumo = {
    periodo: { de: "2026-10-01", ate: "2026-10-31" }, base: "realizado", tipo: null,
    entradas: { total: "1000.00", quantidade: 2, maiorCategoria: { nome: "Venda", total: "800.00", percentual: "80.0" } },
    saidas: { total: "400.50", quantidade: 3, maiorCategoria: null }, saldo: "599.50",
    miniatura: { modelo: "categorias", entradas: null, saidas: null },
  };
  const lista = listarRelatoriosSalvosRespostaSchema.parse({ hoje: "2026-11-29", itens: [{ relatorio: base, resumo }], total: 1 });
  assert.equal(lista.itens[0]?.relatorio.nome, "Fechamento");
  assert.equal(listarRelatoriosSalvosRespostaSchema.safeParse({ hoje: "2026-11-29", itens: [{ relatorio: base }], total: 1 }).success, false);
});

test("na lista, o resumo que não pôde ser calculado vem nulo com o erro do card, e só nesse caso (PLU-360 R3b)", () => {
  const relatorio = {
    id: ID, especie: "relatorio", nome: "Fluxo do ano", modelo: "fluxo", filtros: { janela: "dia" },
    periodo: { de: "2020-01-01", ate: "2026-12-31" }, autor: AUTOR, createdAt: "2026-11-29T14:00:00.000Z", updatedAt: "2026-11-29T15:30:00.000Z",
  };
  const resumo = { periodo: { de: "2020-01-01", ate: "2026-12-31" }, base: "realizado", tipo: null, entradas: null, saidas: null, saldo: null, miniatura: { modelo: "fluxo", janela: "dia", pontos: [] } };
  const lista = (item: object) => listarRelatoriosSalvosRespostaSchema.safeParse({ hoje: "2026-11-29", itens: [item], total: 1 });
  const erro = "O relatório mostra até 366 janelas, e o período escolhido tem 2557 dias. Reduza o período ou agrupe por semana ou por mês.";
  // O erro e o resumo nulo vão juntos; o resumo sozinho segue como era.
  assert.equal(lista({ relatorio, resumo: null, erro }).success, true);
  assert.equal(lista({ relatorio, resumo }).success, true);
  assert.equal(lista({ relatorio, resumo: null }).success, false);
  assert.equal(lista({ relatorio, resumo, erro }).success, false);
  assert.equal(lista({ relatorio, resumo: null, erro: "" }).success, false);
  assert.equal(lista({ relatorio }).success, false);
});

// ---------------------------------------------------------------- resultado, resumo, lançamentos e opções

const linha = (nome: string, total: string, quantidade: number) => ({ chave: `l-${nome}`, codigo: "2.01.01", nome, natureza: "material", total, quantidade });
const lado = (total: string) => ({
  total, quantidade: 3, realizado: "40.00", emAberto: "60.00",
  grupos: [{ chave: "g1", codigo: "2.01", nome: "Materiais", inicio: null, total, quantidade: 3, linhas: [linha("Cabos", total, 3)] }],
});
const planoDoLado = (total: string) => ({
  total, quantidade: 3,
  grupos: [{ codigo: "2.01", nome: "Materiais", total, quantidade: 3, categorias: [
    { codigo: "2.01.01", nome: "Cabos", natureza: "material", total, quantidade: 3 },
    { codigo: "2.01.02", nome: "Inversores", natureza: "material", total: "0.00", quantidade: 0 },
  ] }],
});
const resultado = {
  hoje: "2026-11-29", modelo: "categorias", periodo: { de: "2026-11-01", ate: "2026-11-30" }, base: "realizado", tipo: null,
  agrupamento: "categorias", janela: null, saidasPeloVencimento: false,
  entradas: lado("300.00"), saidas: lado("100.00"), saldo: "200.00",
  plano: { entradas: planoDoLado("300.00"), saidas: planoDoLado("100.00") },
};

test("o resultado tem os lados, os grupos, as linhas, o saldo e o plano zerado (PLU-360 R2)", () => {
  const ok = resultadoDoRelatorioSchema.parse(resultado);
  assert.equal(ok.plano.saidas?.grupos[0]?.categorias[1]?.quantidade, 0);
  assert.equal(ok.entradas?.grupos[0]?.linhas[0]?.natureza, "material");
  // O saldo é decimal com sinal e 2 casas.
  assert.equal(resultadoDoRelatorioSchema.parse({ ...resultado, saldo: "-120.50" }).saldo, "-120.50");
  for (const saldo of ["1,50", "120.5", "120", "--1.00", "abc"]) assert.equal(resultadoDoRelatorioSchema.safeParse({ ...resultado, saldo }).success, false, saldo);
  // Total, linha e quantidade não aceitam sinal, vírgula nem fração.
  assert.equal(resultadoDoRelatorioSchema.safeParse({ ...resultado, entradas: { ...lado("300.00"), total: "-1.00" } }).success, false);
  assert.equal(resultadoDoRelatorioSchema.safeParse({ ...resultado, entradas: { ...lado("300,00") } }).success, false);
  assert.equal(resultadoDoRelatorioSchema.safeParse({ ...resultado, entradas: { ...lado("300.00"), quantidade: -1 } }).success, false);
  assert.equal(resultadoDoRelatorioSchema.safeParse({ ...resultado, entradas: { ...lado("300.00"), quantidade: 1.5 } }).success, false);
  // Sem categoria / sem fornecedor: código e natureza nulos; o grupo do período leva o primeiro dia da janela.
  const semCategoria = { chave: "sem", codigo: null, nome: "Sem categoria", natureza: null, total: "10.00", quantidade: 1 };
  const porJanela = { chave: "2026-11-01", codigo: null, nome: "Novembro de 2026", inicio: "2026-11-01", total: "10.00", quantidade: 1, linhas: [semCategoria] };
  assert.equal(resultadoDoRelatorioSchema.safeParse({
    ...resultado, agrupamento: "periodo", janela: "mes", entradas: { ...lado("10.00"), grupos: [porJanela] },
  }).success, true);
});

test("o lado só é nulo quando o modelo não o usa; o saldo e o plano acompanham, sem estado 'sem acesso' (PLU-360 R2)", () => {
  const soSaidas = { ...resultado, modelo: "fornecedor", tipo: "saida", entradas: null, saldo: null, plano: { entradas: null, saidas: planoDoLado("100.00") } };
  assert.equal(resultadoDoRelatorioSchema.safeParse(soSaidas).success, true);
  // Saldo com um lado só, ou sem saldo nos dois lados, ou plano de um lado que o resultado não tem: recusado.
  assert.equal(resultadoDoRelatorioSchema.safeParse({ ...soSaidas, saldo: "-100.00" }).success, false);
  assert.equal(resultadoDoRelatorioSchema.safeParse({ ...resultado, saldo: null }).success, false);
  assert.equal(resultadoDoRelatorioSchema.safeParse({ ...soSaidas, plano: { entradas: planoDoLado("300.00"), saidas: planoDoLado("100.00") } }).success, false);
  assert.equal(resultadoDoRelatorioSchema.safeParse({ ...resultado, plano: { entradas: null, saidas: planoDoLado("100.00") } }).success, false);
});

test("o resumo do card traz os totais, o saldo e a maior categoria; o de um lado só não tem saldo (PLU-360 R2)", () => {
  const doisLados = {
    periodo: { de: "2026-11-01", ate: "2026-11-30" }, base: "vencimento", tipo: null,
    entradas: { total: "300.00", quantidade: 3, maiorCategoria: { nome: "Venda", total: "300.00", percentual: "100.0" } },
    saidas: { total: "100.00", quantidade: 1, maiorCategoria: null }, saldo: "200.00",
    miniatura: { modelo: "categorias", entradas: { total: "300.00", partes: [{ nome: "Venda", total: "300.00", percentual: "100.0", outros: false }] }, saidas: null },
  };
  assert.equal(resumoDoRelatorioSchema.safeParse(doisLados).success, true);
  assert.equal(resumoDoRelatorioSchema.safeParse({ ...doisLados, tipo: "saida", entradas: null, saldo: null }).success, true);
  assert.equal(resumoDoRelatorioSchema.safeParse({ ...doisLados, saldo: "200" }).success, false);
  assert.equal(resumoDoRelatorioSchema.safeParse({ ...doisLados, entradas: { ...doisLados.entradas, maiorCategoria: { nome: "V", total: "1.00", percentual: "100" } } }).success, false);
  assert.equal(resumoDoRelatorioSchema.safeParse({ ...doisLados, periodo: { atalho: "mes" } }).success, false);
  // A miniatura é obrigatória e é do modelo: sem ela, ou com a forma de outro modelo, o resumo é recusado.
  assert.equal(resumoDoRelatorioSchema.safeParse({ ...doisLados, miniatura: undefined }).success, false);
  assert.equal(resumoDoRelatorioSchema.safeParse({ ...doisLados, miniatura: { modelo: "fluxo", entradas: null } }).success, false);
});

test("os lançamentos da linha trazem o que a linha expandida mostra, com decimal (PLU-360 R2)", () => {
  const item = {
    id: ID, codigo: "CP-0412", tipo: "saida", empresa: "plugga", descricao: "Cabo solar 6 mm", favorecido: "Fornecedor X", situacao: "realizada",
    dia: "2026-11-10", vencimento: "2026-11-08", liquidadoEm: "2026-11-10", valor: "1234.50",
  };
  assert.equal(lancamentosDaLinhaSchema.parse({ itens: [item], total: 1, soma: "1234.50" }).itens[0]?.codigo, "CP-0412");
  assert.equal(lancamentosDaLinhaSchema.safeParse({ itens: [{ ...item, favorecido: null, liquidadoEm: null, situacao: "vencida" }], total: 700, soma: "9.00" }).success, true);
  assert.equal(lancamentosDaLinhaSchema.safeParse({ itens: [{ ...item, valor: "1.234,50" }], total: 1, soma: "1234.50" }).success, false);
  assert.equal(lancamentosDaLinhaSchema.safeParse({ itens: [{ ...item, situacao: "paga" }], total: 1, soma: "1.00" }).success, false);
  assert.equal(lancamentosDaLinhaSchema.safeParse({ itens: [item], total: 1, soma: "1234.505" }).success, false);
  assert.equal(lancamentosDaLinhaSchema.safeParse({ itens: [{ ...item, dia: "10/11/2026" }], total: 1, soma: "1.00" }).success, false);
});

test("as opções dos filtros trazem o plano e as listas com total (PLU-360 R2)", () => {
  const opcoes = {
    plano: [{ empresa: "plugga", codigo: "2.01.01", nome: "Cabos", tipo: "despesa", natureza: "material", grupo: { codigo: "2.01", nome: "Materiais" }, ativa: true }],
    fornecedores: { itens: [{ id: ID, nome: "Fornecedor X" }], total: 1 },
    clientes: { itens: [], total: 0 },
    projetos: { itens: [{ id: OUTRO, nome: "Usina Sul", empresa: "waze" }], total: 1 },
    contas: { itens: [{ id: ID, nome: "Itaú", empresa: "plugga" }], total: 1 },
  };
  assert.equal(opcoesDosRelatoriosSchema.safeParse(opcoes).success, true);
  assert.equal(opcoesDosRelatoriosSchema.safeParse({ ...opcoes, projetos: { itens: [{ id: OUTRO, nome: "Usina Sul" }], total: 1 } }).success, false);
  assert.equal(opcoesDosRelatoriosSchema.safeParse({ ...opcoes, plano: [{ ...opcoes.plano[0], natureza: "outra" }] }).success, false);
  assert.equal(opcoesDosRelatoriosSchema.safeParse({ ...opcoes, clientes: undefined }).success, false);
});

test("os lados do relatório: o tipo menos o que cliente e fornecedor excluem; os dois juntos não deixam lado (PLU-360 rev.)", () => {
  const ID = "00000000-0000-4000-8000-000000000001";
  assert.deepEqual(ladosDoRelatorio("categorias", {}), ["entrada", "saida"]);
  assert.deepEqual(ladosDoRelatorio("categorias", { tipo: "entrada" }), ["entrada"]);
  assert.deepEqual(ladosDoRelatorio("categorias", { cliente: [ID] }), ["entrada"]);
  assert.deepEqual(ladosDoRelatorio("categorias", { fornecedor: [ID] }), ["saida"]);
  assert.deepEqual(ladosDoRelatorio("categorias", { cliente: [ID], fornecedor: [ID] }), []);
  assert.deepEqual(ladosDoRelatorio("impostos", {}), ["saida"]);
  assert.deepEqual(ladosDoRelatorio("cliente", { cliente: [ID] }), ["entrada"]);
  assert.deepEqual(ladosDoRelatorio("fornecedor", { fornecedor: [ID] }), ["saida"]);
  assert.deepEqual(ladosDoRelatorio("categorias", { cliente: [], fornecedor: [] }), ["entrada", "saida"]);
});

test("o modelo da equipe vai sem resumo na lista, e a lista aceita o filtro de espécie (PLU-360 rev.)", () => {
  const modelo = {
    id: ID, especie: "modelo", nome: "Fechamento", modelo: "categorias", filtros: {}, periodo: { atalho: "mes" },
    autor: AUTOR, createdAt: "2026-11-29T14:00:00.000Z", updatedAt: "2026-11-29T15:30:00.000Z",
  };
  const lista = (item: object) => listarRelatoriosSalvosRespostaSchema.safeParse({ hoje: "2026-11-29", itens: [item], total: 1 });
  assert.equal(lista({ relatorio: modelo, resumo: null }).success, true);
  assert.equal(lista({ relatorio: modelo, resumo: null, erro: "x" }).success, false);
  const resumo = { periodo: { de: "2026-11-01", ate: "2026-11-30" }, base: "realizado", tipo: null, entradas: null, saidas: null, saldo: null };
  assert.equal(lista({ relatorio: modelo, resumo }).success, false);
  assert.deepEqual(listarRelatoriosSalvosQuerySchema.parse({ especie: "modelo" }), { especie: "modelo" });
  assert.deepEqual(listarRelatoriosSalvosQuerySchema.parse({}), {});
  assert.equal(listarRelatoriosSalvosQuerySchema.safeParse({ especie: "rascunho" }).success, false);
  assert.equal(listarRelatoriosSalvosQuerySchema.safeParse({ especie: "modelo", x: "1" }).success, false);
  assert.equal(LIMITE_DOS_MODELOS_DA_EQUIPE, 200);
});
