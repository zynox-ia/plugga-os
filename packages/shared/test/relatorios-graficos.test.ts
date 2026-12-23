import assert from "node:assert/strict";
import test from "node:test";

import {
  agruparOutros, centavosDoDecimal, decimalDosCentavos, fluxoDoRelatorioSchema, fluxoDoResultado, margemDoResultado, miniaturaDoResultado, partesDoLado,
  percentualDosCentavos, unidadeDasPartes,
} from "../dist/relatorios-graficos.js";
import { miniaturaDoRelatorioSchema, resultadoDoRelatorioSchema } from "../dist/relatorios-do-financeiro.js";

const linha = (chave: string, nome: string, total: string, quantidade = 1) => ({ chave, codigo: chave === "sem" ? null : "2.01.01", nome, natureza: null, total, quantidade });
const grupo = (chave: string, nome: string, total: string, linhas = [linha(`${chave}-l`, `Linha de ${nome}`, total)], inicio: string | null = null) =>
  ({ chave, codigo: null, nome, inicio, total, quantidade: linhas.reduce((s, l) => s + l.quantidade, 0), linhas });
const lado = (grupos: ReturnType<typeof grupo>[], realizado = "0.00") => {
  const total = decimalDosCentavos(grupos.reduce((s, g) => s + centavosDoDecimal(g.total), 0n));
  return { total, quantidade: grupos.reduce((s, g) => s + g.quantidade, 0), realizado, emAberto: decimalDosCentavos(centavosDoDecimal(total) - centavosDoDecimal(realizado)), grupos };
};
const resultado = (sobre: Record<string, unknown>) => {
  const entradas = (sobre.entradas ?? null) as ReturnType<typeof lado> | null;
  const saidas = (sobre.saidas ?? null) as ReturnType<typeof lado> | null;
  return {
    hoje: "2026-12-21", modelo: "categorias", periodo: { de: "2026-12-01", ate: "2026-12-31" }, base: "vencimento", tipo: null, agrupamento: "categorias", janela: null, saidasPeloVencimento: false,
    entradas, saidas, saldo: entradas && saidas ? decimalDosCentavos(centavosDoDecimal(entradas.total) - centavosDoDecimal(saidas.total)) : null,
    plano: { entradas: entradas ? { total: entradas.total, quantidade: entradas.quantidade, grupos: [] } : null, saidas: saidas ? { total: saidas.total, quantidade: saidas.quantidade, grupos: [] } : null },
    ...sobre,
  } as never;
};

const ENTRADAS = () => lado([grupo("a", "Projetos", "214552.00"), grupo("b", "Energia", "107276.00"), grupo("c", "Postos", "57764.00"), grupo("d", "Manutenção", "33008.00")]);
const SAIDAS = () => lado([grupo("e", "Materiais", "131318.00"), grupo("f", "Equipe", "80582.00"), grupo("g", "Administrativo", "50736.00"), grupo("h", "Impostos", "35814.00")]);

test("a aritmética de centavos é exata, com sinal, e o percentual arredonda a metade para cima", () => {
  assert.equal(centavosDoDecimal("1234.50"), 123450n);
  assert.equal(centavosDoDecimal("-0.05"), -5n);
  assert.equal(centavosDoDecimal("7"), 700n);
  assert.equal(centavosDoDecimal("7.5"), 750n);
  assert.equal(decimalDosCentavos(-123450n), "-1234.50");
  assert.equal(decimalDosCentavos(5n), "0.05");
  assert.equal(percentualDosCentavos(11415000n, 41260000n), "27.7");
  assert.equal(percentualDosCentavos(1n, 8n), "12.5");
  assert.equal(percentualDosCentavos(1n, 16n), "6.3");
  assert.equal(percentualDosCentavos(-800n, 10000n), "-8.0");
  assert.equal(percentualDosCentavos(5n, 0n), "0.0");
  assert.equal(percentualDosCentavos(5n, -3n), "0.0");
  assert.equal(percentualDosCentavos(1n, 100000n), "0.0");
});

test("as fatias: do maior para o menor, Sem X por último, e a categoria soma o mesmo nome nos grupos quando a unidade é a categoria", () => {
  const l = lado([
    grupo("g1", "Grupo 1", "30.00", [linha("c1", "ISS", "20.00"), linha("c2", "ICMS", "10.00")]),
    grupo("g2", "Grupo 2", "50.00", [linha("c1", "ISS", "50.00")]),
    grupo("sem", "Sem categoria", "900.00", [linha("sem", "Sem categoria", "900.00")]),
  ]);
  assert.deepEqual(partesDoLado(l, "grupo").map((p) => [p.nome, p.total, p.percentual]), [["Grupo 2", "50.00", "5.1"], ["Grupo 1", "30.00", "3.1"], ["Sem categoria", "900.00", "91.8"]]);
  const porCategoria = partesDoLado(l, "categoria");
  assert.deepEqual(porCategoria.map((p) => [p.nome, p.total, p.quantidade]), [["ISS", "70.00", 2], ["ICMS", "10.00", 1], ["Sem categoria", "900.00", 1]]);
});

test("a unidade das fatias: categoria no período, na faixa de atraso e em Impostos por categoria; grupo nos demais", () => {
  assert.equal(unidadeDasPartes({ modelo: "categorias", agrupamento: "categorias" }), "grupo");
  assert.equal(unidadeDasPartes({ modelo: "fornecedor", agrupamento: "fornecedor" }), "grupo");
  assert.equal(unidadeDasPartes({ modelo: "impostos", agrupamento: "categorias" }), "categoria");
  assert.equal(unidadeDasPartes({ modelo: "impostos", agrupamento: "fornecedor" }), "grupo");
  assert.equal(unidadeDasPartes({ modelo: "fluxo", agrupamento: "periodo" }), "categoria");
  assert.equal(unidadeDasPartes({ modelo: "abertas", agrupamento: "atraso" }), "categoria");
});

test("Outros soma o resto das fatias, com o percentual sobre o total do lado, e não aparece sem resto", () => {
  const partes = partesDoLado(lado(Array.from({ length: 6 }, (_, i) => grupo(`g${i}`, `G${i}`, `${60 - i * 10}.00`))), "grupo");
  assert.equal(agruparOutros(partes.slice(0, 4), 4, "260.00").some((p) => p.outros), false);
  const agrupadas = agruparOutros(partes, 4, "210.00");
  assert.equal(agrupadas.length, 5);
  assert.deepEqual(agrupadas[4], { chave: "outros", nome: "Outros", total: "30.00", quantidade: 2, percentual: "14.3", outros: true });
  assert.deepEqual(agrupadas.slice(0, 4).map((p) => p.outros), [false, false, false, false]);
});

test("o fluxo: origens, destinos com a Sobra, percentuais sobre as entradas e a margem; o desenho passa pelo contrato", () => {
  const fluxo = fluxoDoResultado(resultado({ entradas: ENTRADAS(), saidas: SAIDAS() }));
  assert.ok(fluxo);
  assert.equal(fluxoDoRelatorioSchema.safeParse(fluxo).success, true);
  assert.deepEqual([fluxo.entradas, fluxo.saidas, fluxo.resultado, fluxo.margem, fluxo.base], ["412600.00", "298450.00", "114150.00", "27.7", "412600.00"]);
  assert.deepEqual(fluxo.origens.map((p) => [p.nome, p.percentual, p.especie]), [["Projetos", "52.0", "parte"], ["Energia", "26.0", "parte"], ["Postos", "14.0", "parte"], ["Manutenção", "8.0", "parte"]]);
  assert.deepEqual(fluxo.destinos.map((p) => [p.nome, p.total, p.percentual, p.especie]), [
    ["Materiais", "131318.00", "31.8", "parte"], ["Equipe", "80582.00", "19.5", "parte"], ["Administrativo", "50736.00", "12.3", "parte"], ["Impostos", "35814.00", "8.7", "parte"], ["Sobra", "114150.00", "27.7", "sobra"],
  ]);
});

test("o fluxo com saída maior que a entrada fecha com a Falta na origem, e a margem é negativa", () => {
  const fluxo = fluxoDoResultado(resultado({ entradas: lado([grupo("a", "A", "100.00")]), saidas: lado([grupo("b", "B", "125.00")]) }));
  assert.ok(fluxo);
  assert.deepEqual(fluxo.origens.map((p) => [p.nome, p.total, p.percentual, p.especie]), [["A", "100.00", "80.0", "parte"], ["Falta", "25.00", "20.0", "falta"]]);
  assert.deepEqual(fluxo.destinos.map((p) => p.especie), ["parte"]);
  assert.equal(fluxo.resultado, "-25.00");
  assert.equal(fluxo.margem, "-25.0");
  assert.equal(fluxo.base, "125.00");
});

test("o fluxo agrupa o excesso em Outros e some sem os dois lados ou sem valor", () => {
  const muitos = lado(Array.from({ length: 7 }, (_, i) => grupo(`g${i}`, `G${i}`, `${70 - i * 10}.00`)));
  const fluxo = fluxoDoResultado(resultado({ entradas: muitos, saidas: lado([grupo("b", "B", "10.00")]) }), 3);
  assert.deepEqual(fluxo?.origens.map((p) => p.especie), ["parte", "parte", "parte", "outros"]);
  assert.equal(fluxoDoResultado(resultado({ entradas: ENTRADAS() })), null);
  assert.equal(fluxoDoResultado(resultado({ saidas: SAIDAS() })), null);
  assert.equal(fluxoDoResultado(resultado({ entradas: lado([]), saidas: lado([]) })), null);
  assert.equal(margemDoResultado(resultado({ entradas: ENTRADAS(), saidas: SAIDAS() })), "27.7");
  assert.equal(margemDoResultado(resultado({ entradas: ENTRADAS() })), null);
  assert.equal(margemDoResultado(resultado({ entradas: lado([]), saidas: SAIDAS() })), null);
});

const passa = (r: unknown) => {
  const miniatura = miniaturaDoResultado(r as never);
  assert.equal(miniaturaDoRelatorioSchema.safeParse(miniatura).success, true, JSON.stringify(miniatura));
  return miniatura;
};

test("miniatura de Entradas e saídas por categoria: o total e as quatro maiores fatias de cada lado, com Outros", () => {
  const m = passa(resultado({ entradas: ENTRADAS(), saidas: lado([...SAIDAS().grupos, grupo("i", "Pequeno", "1000.00")]) }));
  assert.equal(m.modelo, "categorias");
  if (m.modelo !== "categorias") return;
  assert.deepEqual(m.entradas?.partes.map((p) => [p.nome, p.percentual]), [["Projetos", "52.0"], ["Energia", "26.0"], ["Postos", "14.0"], ["Manutenção", "8.0"]]);
  assert.equal(m.saidas?.partes.length, 5);
  assert.deepEqual(m.saidas?.partes[4], { nome: "Outros", total: "1000.00", percentual: "0.3", outros: true });
  assert.equal(m.saidas?.total, "299450.00");
});

test("miniatura sem dados: totais zerados e listas vazias, e o lado que o relatório não lê vem nulo", () => {
  const vazio = passa(resultado({ entradas: lado([]), saidas: null }));
  assert.deepEqual(vazio, { modelo: "categorias", entradas: { total: "0.00", partes: [] }, saidas: null });
  assert.deepEqual(passa(resultado({ modelo: "fluxo", agrupamento: "periodo", janela: "semana", entradas: lado([]), saidas: lado([]) })), { modelo: "fluxo", janela: "semana", pontos: [] });
  assert.deepEqual(passa(resultado({ modelo: "abertas", agrupamento: "atraso", entradas: lado([]), saidas: lado([]) })), { modelo: "abertas", faixas: [] });
  assert.deepEqual(passa(resultado({ modelo: "projeto", agrupamento: "projeto", entradas: lado([]), saidas: lado([]) })), { modelo: "projeto", entradas: { total: "0.00", partes: [] }, saidas: { total: "0.00", partes: [] } });
});

test("miniatura de Impostos: o anel é por categoria (a modalidade), somando a mesma categoria em todos os grupos", () => {
  const saidas = lado([
    grupo("g1", "Impostos", "70.00", [linha("iss", "ISS", "40.00"), linha("icms", "ICMS", "30.00")]),
    grupo("g2", "Outros tributos", "30.00", [linha("pis", "PIS e COFINS", "20.00"), linha("iss", "ISS", "10.00")]),
  ]);
  const m = passa(resultado({ modelo: "impostos", tipo: "saida", entradas: null, saidas }));
  assert.equal(m.modelo, "impostos");
  if (m.modelo !== "impostos") return;
  assert.deepEqual(m.lado?.partes.map((p) => [p.nome, p.total, p.percentual]), [["ISS", "50.00", "50.0"], ["ICMS", "30.00", "30.0"], ["PIS e COFINS", "20.00", "20.0"]]);
});

test("miniatura por fornecedor e por cliente: as fatias são os grupos do agrupamento, no lado do modelo", () => {
  const f = passa(resultado({ modelo: "fornecedor", agrupamento: "fornecedor", tipo: "saida", entradas: null, saidas: SAIDAS() }));
  assert.equal(f.modelo === "fornecedor" && f.lado?.partes[0]?.nome, "Materiais");
  const c = passa(resultado({ modelo: "cliente", agrupamento: "cliente", tipo: "entrada", entradas: ENTRADAS(), saidas: null }));
  assert.equal(c.modelo === "cliente" && c.lado?.partes[0]?.nome, "Projetos");
  const semLado = passa(resultado({ modelo: "cliente", agrupamento: "cliente", entradas: null, saidas: null }));
  assert.deepEqual(semLado, { modelo: "cliente", lado: null });
});

test("miniatura do fluxo e do comparativo: um ponto por janela, em ordem, com zero onde um lado não teve movimento", () => {
  const entradas = lado([grupo("2026-12-07", "Semana de 07/12/2026", "50.00", undefined, "2026-12-07"), grupo("2026-11-30", "Semana de 30/11/2026", "30.00", undefined, "2026-11-30")]);
  const saidas = lado([grupo("2026-12-14", "Semana de 14/12/2026", "20.00", undefined, "2026-12-14"), grupo("2026-12-07", "Semana de 07/12/2026", "10.00", undefined, "2026-12-07")]);
  const fluxo = passa(resultado({ modelo: "fluxo", agrupamento: "periodo", janela: "semana", base: "realizado", entradas, saidas }));
  assert.deepEqual(fluxo, {
    modelo: "fluxo", janela: "semana",
    pontos: [
      { inicio: "2026-11-30", entradas: "30.00", saidas: "0.00" }, { inicio: "2026-12-07", entradas: "50.00", saidas: "10.00" }, { inicio: "2026-12-14", entradas: "0.00", saidas: "20.00" },
    ],
  });
  const comparativo = passa(resultado({ modelo: "comparativo", agrupamento: "periodo", janela: "mes", entradas, saidas }));
  assert.deepEqual(comparativo.modelo === "comparativo" && comparativo.pontos.map((p) => p.resultado), ["30.00", "40.00", "-20.00"]);
  // Um lado só: o outro lado nulo e sem resultado.
  const umLado = passa(resultado({ modelo: "comparativo", agrupamento: "periodo", janela: "mes", entradas, saidas: null }));
  assert.deepEqual(umLado.modelo === "comparativo" && umLado.pontos.map((p) => [p.saidas, p.resultado]), [[null, null], [null, null]]);
  // Fora do agrupamento por período, a série vem vazia (não inventa janela).
  assert.deepEqual(passa(resultado({ modelo: "fluxo", agrupamento: "categorias", entradas, saidas })), { modelo: "fluxo", janela: null, pontos: [] });
});

test("a miniatura da série leva só as 40 janelas mais recentes", () => {
  const entradas = lado(Array.from({ length: 45 }, (_, i) => grupo(`d${String(i).padStart(2, "0")}`, `D${i}`, "1.00", undefined, `2026-${String(Math.floor(i / 28) + 11).padStart(2, "0")}-${String((i % 28) + 1).padStart(2, "0")}`)));
  const m = passa(resultado({ modelo: "fluxo", agrupamento: "periodo", janela: "dia", entradas, saidas: null }));
  assert.equal(m.modelo === "fluxo" && m.pontos.length, 40);
  assert.equal(m.modelo === "fluxo" && m.pontos[39]?.inicio, "2026-12-17");
});

test("a miniatura de Contas em aberto traz as quatro faixas em ordem, a receber e a pagar", () => {
  const entradas = lado([grupo("ate_30", "1 a 30 dias de atraso", "60.00"), grupo("a_vencer", "A vencer", "300.00")]);
  const saidas = lado([grupo("mais_de_60", "Mais de 60 dias de atraso", "5.00")]);
  const m = passa(resultado({ modelo: "abertas", agrupamento: "atraso", entradas, saidas }));
  assert.deepEqual(m, {
    modelo: "abertas",
    faixas: [
      { faixa: "a_vencer", aReceber: "300.00", aPagar: "0.00" }, { faixa: "ate_30", aReceber: "60.00", aPagar: "0.00" },
      { faixa: "de_31_a_60", aReceber: "0.00", aPagar: "0.00" }, { faixa: "mais_de_60", aReceber: "0.00", aPagar: "5.00" },
    ],
  });
});

test("a miniatura de Por projeto traz o total de cada lado do relatório (não a soma dos projetos mostrados) e os menores em Outros", () => {
  const entradas = lado([grupo("p1", "Projeto 1", "100.00"), grupo("sem", "Sem projeto", "9000.00")]);
  const saidas = lado([grupo("p2", "Projeto 2", "300.00"), grupo("p1", "Projeto 1", "50.00")]);
  const m = passa(resultado({ modelo: "projeto", agrupamento: "projeto", entradas, saidas }));
  assert.equal(m.modelo, "projeto");
  if (m.modelo !== "projeto") return;
  assert.equal(m.entradas?.total, entradas.total);
  assert.equal(m.saidas?.total, saidas.total);
  assert.equal(m.entradas?.partes.reduce((s, p) => s + Number(p.total), 0), Number(entradas.total));
  assert.equal(m.saidas?.partes.reduce((s, p) => s + Number(p.total), 0), Number(saidas.total));
});

test("com mais de 4 projetos o resto vai em Outros e a soma das partes é o total do lado", () => {
  const grupos = ["a", "b", "c", "d", "e", "f"].map((n, i) => grupo(n, `Projeto ${n}`, `${(6 - i) * 100}.00`));
  const entradas = lado(grupos);
  const m = passa(resultado({ modelo: "projeto", agrupamento: "projeto", entradas, saidas: null as never }));
  if (m.modelo !== "projeto" || !m.entradas) throw new Error("esperava o lado de entradas");
  assert.equal(m.entradas.partes.length, 5);
  assert.equal(m.entradas.partes.at(-1)?.outros, true);
  assert.equal(m.entradas.partes.reduce((s, p) => s + Number(p.total), 0), Number(entradas.total));
});

test("o resultado de exemplo da fixture passa pelo contrato do resultado", () => {
  assert.equal(resultadoDoRelatorioSchema.safeParse(resultado({ entradas: ENTRADAS(), saidas: SAIDAS() })).success, true);
});
