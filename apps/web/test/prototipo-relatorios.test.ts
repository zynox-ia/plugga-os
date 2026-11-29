import assert from "node:assert/strict";
import { it } from "node:test";

import { dadosDosRelatorios } from "../app/lib/prototipo-relatorios-exemplos.ts";
import { gerarRelatorio, filtrosIniciais, modelos, periodoDoModelo } from "../app/lib/prototipo-relatorios.ts";

const hoje = "2026-11-29";
const { lancamentos } = dadosDosRelatorios(hoje);

it("abre os impostos em modalidades e reconcilia cada valor com os lançamentos", () => {
  const resultado = gerarRelatorio("categorias", filtrosIniciais("categorias", hoje), lancamentos, hoje);
  const impostos = resultado.saidas.grupos.find(({ nome }) => nome === "Impostos")!;
  assert.deepEqual(impostos.linhas.map(({ nome }) => nome), ["ICMS", "ISS", "PIS e COFINS"]);
  assert.equal(impostos.total, impostos.linhas.reduce((soma, linha) => soma + linha.total, 0));
  for (const linha of impostos.linhas) {
    assert.equal(linha.total, linha.lancamentos.reduce((soma, item) => soma + item.valor, 0));
    assert.ok(linha.lancamentos.every((item) => item.categoria === linha.nome));
  }
  assert.equal(resultado.saldo, resultado.entradas.total - resultado.saidas.total);
});

it("aceita um único dia, combina filtros e respeita a base de data escolhida", () => {
  const item = lancamentos.find((linha) => linha.categoria === "ISS" && linha.realizado?.startsWith("2026-11"))!;
  const filtros = { ...filtrosIniciais("categorias", hoje), de: item.realizado!, ate: item.realizado!,
    empresa: item.empresa, grupo: "Impostos", categoria: "ISS", conta: item.conta };
  assert.equal(gerarRelatorio("categorias", filtros, [item], hoje).saidas.total, item.valor);
  assert.equal(gerarRelatorio("categorias", { ...filtros, base: "vencimento" }, [item], hoje).saidas.total, 0);
  assert.equal(gerarRelatorio("categorias", { ...filtros, empresa: "outra" }, [item], hoje).saidas.total, 0);
});

it("cada modelo gera dados no recorte inicial e respeita seu agrupamento", () => {
  for (const { id } of modelos) {
    const resultado = gerarRelatorio(id, filtrosIniciais(id, hoje), lancamentos, hoje);
    assert.ok(resultado.entradas.total + resultado.saidas.total > 0, id);
  }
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
  const filtros = { ...filtrosIniciais("categorias", hoje), tipo: "saida", agrupamento: "fornecedor", empresa: "Plugga" };
  const { entradas, saidas } = gerarRelatorio("categorias", filtros, lancamentos, hoje);
  assert.equal(entradas.total, 0);
  assert.ok(saidas.grupos.some(({ nome }) => nome === "Prefeitura de Manaus"));
  assert.ok(saidas.grupos.flatMap((grupo) => grupo.linhas).flatMap((linha) => linha.lancamentos)
    .every((item) => item.empresa === "Plugga"));
});

it("agrupa por mês na base selecionada, preservando os filtros do modelo", () => {
  const filtros = { de: "2026-10-01", ate: "2026-11-30", base: "competencia", agrupamento: "periodo", situacao: "vencida" };
  const resultado = gerarRelatorio("projeto", filtros, lancamentos, hoje);
  assert.deepEqual(resultado.saidas.grupos.map(({ nome }) => nome), ["Outubro de 2026", "Novembro de 2026"]);
  assert.ok(resultado.saidas.grupos.every(({ linhas }) => linhas.every(({ lancamentos }) =>
    lancamentos.every(({ projeto, realizado }) => projeto && !realizado))));
});
