import assert from "node:assert/strict";
import { it } from "node:test";

import { dadosDosRelatorios } from "../app/lib/prototipo-relatorios-exemplos.ts";
import {
  filtrosIniciais, gerarRelatorio, modelos, periodoDoModelo, periodoLegivel, planoDeContas, reais, type CategoriaDoPlano,
} from "../app/lib/prototipo-relatorios.ts";

const hoje = "2026-11-29";

/** Um cadastro de teste: os grupos e as categorias vêm sempre do cadastro, nunca do gerador. */
const categoria = (empresa: CategoriaDoPlano["empresa"], codigo: string, nome: string, grupo: string, natureza: CategoriaDoPlano["natureza"], ativa = true): CategoriaDoPlano => ({
  empresa, codigo, nome, natureza, ativa, tipo: codigo.startsWith("1.") ? "receita" : "despesa", grupo: { codigo: codigo.slice(0, 4), nome: grupo },
});
const categorias = (["plugga", "waze"] as const).flatMap((empresa) => [
  categoria(empresa, "1.01.01", "Instalação solar", "Receitas operacionais", "receita"),
  categoria(empresa, "1.01.02", "Manutenção", "Receitas operacionais", "receita"),
  categoria(empresa, "2.01.01", "Materiais", "Operação", "material"),
  categoria(empresa, "2.05.01", "ICMS", "Impostos", "imposto"),
  categoria(empresa, "2.05.02", "ISS", "Impostos", "imposto"),
  categoria(empresa, "2.05.03", "PIS e COFINS", "Impostos", "imposto"),
  categoria(empresa, "2.09.01", "Fora de uso", "Antigas", "outros", false),
]);
const { lancamentos } = dadosDosRelatorios(hoje, categorias);

it("gera os lançamentos sobre o cadastro, sempre iguais e só nas categorias ativas", () => {
  assert.deepEqual(dadosDosRelatorios(hoje, categorias).lancamentos, lancamentos);
  const usadas = new Set(lancamentos.map(({ empresa, codigoDaCategoria }) => `${empresa}|${codigoDaCategoria}`));
  assert.equal(usadas.size, categorias.filter(({ ativa }) => ativa).length);
  assert.ok(lancamentos.every(({ categoria: nome }) => nome !== "Fora de uso"));
  assert.ok(lancamentos.every(({ realizado }) => !realizado || realizado <= hoje));
  assert.deepEqual(dadosDosRelatorios(hoje, []).lancamentos, []);
});

it("abre os impostos em modalidades e reconcilia cada valor com os lançamentos", () => {
  const resultado = gerarRelatorio("categorias", filtrosIniciais("categorias", hoje), lancamentos, hoje);
  const impostos = resultado.saidas.grupos.find(({ nome }) => nome === "Impostos")!;
  assert.deepEqual(impostos.linhas.map(({ nome }) => nome).sort(), ["ICMS", "ISS", "PIS e COFINS"]);
  assert.ok(impostos.linhas.every((linha, i, todas) => i === 0 || todas[i - 1]!.total >= linha.total));
  assert.equal(impostos.total, impostos.linhas.reduce((soma, linha) => soma + linha.total, 0));
  for (const linha of impostos.linhas) {
    assert.equal(linha.total, linha.lancamentos.reduce((soma, item) => soma + item.valor, 0));
    assert.ok(linha.lancamentos.every((item) => item.categoria === linha.nome && item.natureza === linha.natureza));
  }
  assert.equal(resultado.saldo, resultado.entradas.total - resultado.saidas.total);
});

it("aceita um único dia, combina filtros e respeita a base de data escolhida", () => {
  const item = lancamentos.find((linha) => linha.categoria === "ISS" && linha.realizado?.startsWith("2026-11"))!;
  const filtros = { ...filtrosIniciais("categorias", hoje), de: item.realizado!, ate: item.realizado!,
    empresa: item.empresa, grupo: "Impostos", categoria: "ISS", conta: item.conta };
  assert.equal(gerarRelatorio("categorias", filtros, [item], hoje).saidas.total, item.valor);
  assert.equal(gerarRelatorio("categorias", { ...filtros, base: "vencimento", de: "2026-11-30", ate: "2026-11-30" }, [item], hoje).saidas.total, 0);
  assert.equal(gerarRelatorio("categorias", { ...filtros, empresa: "outra" }, [item], hoje).saidas.total, 0);
});

it("cada modelo gera dados no recorte inicial e respeita seu agrupamento", () => {
  for (const { id } of modelos) {
    const resultado = gerarRelatorio(id, filtrosIniciais(id, hoje), lancamentos, hoje);
    assert.ok(resultado.entradas.total + resultado.saidas.total > 0, id);
  }
  const tributos = gerarRelatorio("impostos", filtrosIniciais("impostos", hoje), lancamentos, hoje);
  assert.ok(tributos.saidas.grupos.flatMap(({ linhas }) => linhas).every(({ natureza }) => natureza === "imposto"));
  const aberto = gerarRelatorio("abertas", filtrosIniciais("abertas", hoje), lancamentos, hoje);
  assert.ok(aberto.saidas.grupos.some(({ nome }) => nome === "1 a 30 dias de atraso"));
  const fluxo = filtrosIniciais("fluxo", hoje);
  assert.equal(gerarRelatorio("fluxo", fluxo, lancamentos, hoje).saidas.grupos[0]?.nome, "Novembro de 2026");
  assert.match(gerarRelatorio("fluxo", { ...fluxo, granularidade: "semana" }, lancamentos, hoje).saidas.grupos[0]!.nome, /^Semana de /);
  const comparativo = gerarRelatorio("comparativo", filtrosIniciais("comparativo", hoje), lancamentos, hoje);
  assert.deepEqual(comparativo.saidas.grupos.map(({ nome }) => nome), ["Outubro de 2026", "Novembro de 2026"]);
  assert.deepEqual(periodoDoModelo("trimestre", hoje), { de: "2026-10-01", ate: "2026-12-31" });
});

it("permite analisar apenas saídas agrupadas por fornecedor em uma configuração livre", () => {
  const filtros = { ...filtrosIniciais("categorias", hoje), tipo: "saida", agrupamento: "fornecedor", empresa: "plugga" };
  const { entradas, saidas } = gerarRelatorio("categorias", filtros, lancamentos, hoje);
  assert.equal(entradas.total, 0);
  assert.ok(saidas.grupos.length > 1);
  assert.ok(saidas.grupos.flatMap((grupo) => grupo.linhas).flatMap((linha) => linha.lancamentos)
    .every((item) => item.empresa === "plugga" && item.fornecedor));
});

it("agrupa por mês na base selecionada, preservando os filtros do modelo", () => {
  const filtros = { de: "2026-10-01", ate: "2026-11-30", base: "competencia", agrupamento: "periodo", situacao: "vencida" };
  const resultado = gerarRelatorio("projeto", filtros, lancamentos, hoje);
  assert.deepEqual(resultado.saidas.grupos.map(({ nome }) => nome), ["Outubro de 2026", "Novembro de 2026"]);
  assert.ok(resultado.saidas.grupos.every(({ linhas }) => linhas.every(({ lancamentos }) =>
    lancamentos.every(({ projeto, realizado }) => projeto && !realizado))));
});

it("monta a árvore do plano de contas pelo código, somando as duas empresas e mostrando as categorias zeradas", () => {
  const resultado = gerarRelatorio("categorias", { ...filtrosIniciais("categorias", hoje), tipo: "saida" }, lancamentos, hoje);
  const itens = resultado.saidas.grupos.flatMap(({ linhas }) => linhas.flatMap((linha) => linha.lancamentos));
  const plano = planoDeContas(categorias, itens);
  assert.deepEqual(plano.saidas.grupos.map(({ codigo, nome }) => `${codigo} ${nome}`), ["2.01 Operação", "2.05 Impostos"]);
  assert.deepEqual(plano.saidas.grupos[1]!.categorias.map(({ codigo }) => codigo), ["2.05.01", "2.05.02", "2.05.03"]);
  assert.equal(plano.saidas.total, resultado.saidas.total);
  assert.ok(plano.saidas.grupos.every((grupo) => grupo.total === grupo.categorias.reduce((soma, c) => soma + c.total, 0)));
  assert.equal(plano.entradas.total, 0);
  assert.deepEqual(plano.entradas.grupos[0]!.categorias.map(({ nome, total }) => [nome, total]), [["Instalação solar", 0], ["Manutenção", 0]]);
  const daWaze = planoDeContas(categorias, [], "waze");
  assert.equal(daWaze.saidas.grupos.flatMap(({ categorias: doGrupo }) => doGrupo).length, 4);
});

it("escreve o período e o sinal negativo como o Centro de custo", () => {
  assert.equal(periodoLegivel("2026-11-01", "2026-11-30"), "Novembro de 2026");
  assert.equal(periodoLegivel("2026-01-01", "2026-12-31"), "Ano de 2026");
  assert.equal(periodoLegivel("2026-11-03", "2026-11-17"), "3 a 17 nov 2026");
  assert.equal(periodoLegivel("2026-10-01", "2026-11-30"), "1 out a 30 nov 2026");
  assert.equal(periodoLegivel("2026-11-12", "2026-11-12"), "12 nov 2026");
  assert.equal(reais(-961_960), "− R$ 9.619,60");
  assert.equal(reais(961_960), "R$ 9.619,60");
});
