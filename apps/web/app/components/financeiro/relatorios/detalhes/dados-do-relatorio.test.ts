import assert from "node:assert/strict";
import { test } from "node:test";

import { fluxoDoResultado, type LadoDoResultado, type PontoDaSerie, type ResultadoDoRelatorio } from "@plugga/shared";

import type { Grupo, Lado, Resultado } from "../../../../lib/relatorios.ts";
import {
  arcosDoMeioCirculo,
  colunasDaSerie,
  distribuirPercentuais,
  apoioDoNo,
  fluxoDoContrato,
  folhaDepoisDaTecla,
  folhaNaVista,
  fraseDaMargem,
  geometriaDoFluxo,
  graficoDoResultado,
  hojeEmManaus,
  indiceDoMaior,
  margemTexto,
  partesDoContrato,
  periodoCurto,
  periodoDoCabecalho,
  percentualTexto,
  reaisInteiros,
  seriePorFaixa,
  serieDoPeriodo,
  textoDaJanelaMaisForte,
  valorCurto,
} from "./dados-do-relatorio.ts";

const grupo = (nome: string, reais: number, inicio: string | null = null): Grupo => ({ chave: inicio ?? nome, codigo: null, nome, inicio, total: reais * 100, quantidade: 1, linhas: [] });
const lado = (grupos: Grupo[]): Lado => {
  const total = grupos.reduce((s, g) => s + g.total, 0);
  return { total, quantidade: grupos.length, realizado: 0, emAberto: total, grupos };
};

test("dinheiro: reais inteiros, sinal e rótulo curto", () => {
  assert.equal(reaisInteiros(11_415_000).replace(/\s/g, " "), "R$ 114.150");
  assert.equal(reaisInteiros(-2_431_400).replace(/\s/g, " "), "− R$ 24.314");
  assert.equal(reaisInteiros(0).replace(/\s/g, " "), "R$ 0");
  assert.equal(valorCurto(5_200_000), "52 mil");
  assert.equal(valorCurto(95_000), "950");
  assert.equal(valorCurto(120_000_000), "1,2 mi");
  assert.equal(valorCurto(0), "0");
});

test("percentuais: somam 100, margem e frase", () => {
  assert.deepEqual(distribuirPercentuais([131318, 80582, 50736, 35814]), [44, 27, 17, 12]);
  assert.equal(distribuirPercentuais([1, 1, 1]).reduce((s, v) => s + v, 0), 100);
  assert.deepEqual(distribuirPercentuais([0, 0]), [0, 0]);
  assert.equal(percentualTexto(114150, 412600, 1), "27,7%");
  assert.equal(percentualTexto(1, 0), "0%");
  assert.equal(margemTexto(412600, 298450), "27,7%");
  assert.equal(margemTexto(0, 10), "—");
  assert.equal(margemTexto(100, 150), "−50,0%");
  assert.equal(fraseDaMargem(412600, 298450), "De cada R$ 100 que entram, sobram R$ 27,67.");
  assert.equal(fraseDaMargem(100, 150), "De cada R$ 100 que entram, faltam R$ 50,00.");
  assert.equal(fraseDaMargem(0, 5), null);
});

const decimal = (reais: number) => reais.toFixed(2);
const grupoContrato = (nome: string, reais: number, linhas: { nome: string; reais: number }[] = []) => ({
  chave: nome, codigo: null, nome, inicio: null, total: decimal(reais), quantidade: 1,
  linhas: linhas.map((l) => ({ chave: l.nome, codigo: null, nome: l.nome, natureza: null, total: decimal(l.reais), quantidade: 1 })),
});
const ladoContrato = (grupos: ReturnType<typeof grupoContrato>[]): LadoDoResultado => ({
  total: decimal(grupos.reduce((s, g) => s + Number(g.total), 0)), quantidade: grupos.length, realizado: "0.00", emAberto: "0.00", grupos,
});
const resultadoContrato = (modelo: ResultadoDoRelatorio["modelo"], entradas: LadoDoResultado | null, saidas: LadoDoResultado | null, agrupamento: ResultadoDoRelatorio["agrupamento"] = "categorias"): ResultadoDoRelatorio =>
  ({ modelo, agrupamento, entradas, saidas }) as unknown as ResultadoDoRelatorio;

test("série da API: colunas com o rótulo pronto e o valor em centavos", () => {
  const pontos: PontoDaSerie[] = [
    { chave: "s1", rotulo: "1 a 6", inicio: "2026-12-01", fim: "2026-12-06", entradas: "520.00", saidas: null },
    { chave: "s2", rotulo: "7 a 13", inicio: "2026-12-07", fim: "2026-12-13", entradas: "0.00", saidas: null },
    { chave: "s5", rotulo: "28 a 31", inicio: "2026-12-28", fim: "2026-12-31", entradas: "1370.00", saidas: null },
  ];
  const colunas = colunasDaSerie(pontos, "entradas")!;
  assert.deepEqual(colunas.map((c) => [c.rotulo, c.valor]), [["1 a 6", 52_000], ["7 a 13", 0], ["28 a 31", 137_000]]);
  assert.equal(colunasDaSerie(pontos, "saidas"), null);
  assert.equal(colunasDaSerie([], "entradas"), null);
  assert.equal(indiceDoMaior(colunas.map((c) => c.valor)), 2);
  assert.equal(indiceDoMaior([0, 0]), -1);
  assert.equal(textoDaJanelaMaisForte("semana", colunas), "Semana mais forte: 28 a 31");
  assert.equal(textoDaJanelaMaisForte("mes", colunas), "Mês mais forte: 28 a 31");
  assert.equal(textoDaJanelaMaisForte("semana", colunas.map((c) => ({ ...c, valor: 0 }))), null);
});

test("fatias: as maiores e 'Outros', na unidade do modelo", () => {
  const lado = ladoContrato([grupoContrato("A", 10), grupoContrato("B", 50), grupoContrato("C", 30), grupoContrato("D", 5), grupoContrato("E", 3)]);
  const tres = partesDoContrato(lado, { modelo: "categorias", agrupamento: "categorias" }, 2);
  assert.deepEqual(tres.map((p) => [p.rotulo, p.valor]), [["B", 5000], ["C", 3000], ["Outros", 1800]]);
  assert.equal(partesDoContrato(lado, { modelo: "categorias", agrupamento: "categorias" }, 10).length, 5);
  assert.deepEqual(partesDoContrato(null, { modelo: "categorias", agrupamento: "categorias" }, 3), []);
  // Impostos: a modalidade é a categoria (a linha), não o grupo do plano.
  const impostos = ladoContrato([grupoContrato("Impostos", 100, [{ nome: "ISS", reais: 60 }, { nome: "ICMS", reais: 40 }])]);
  assert.deepEqual(partesDoContrato(impostos, { modelo: "impostos", agrupamento: "categorias" }, 4).map((p) => p.rotulo), ["ISS", "ICMS"]);
});

test("fluxo: nós do contrato, todo percentual sobre o que passa pelo meio, sobra e falta", () => {
  const entradas = ladoContrato([grupoContrato("Projetos", 214_552), grupoContrato("Gestão", 107_276), grupoContrato("Eletro", 57_764), grupoContrato("Manutenção", 33_008)]);
  const saidas = ladoContrato([grupoContrato("Materiais", 131_318), grupoContrato("Equipe", 80_582), grupoContrato("Admin", 50_736), grupoContrato("Impostos", 35_814)]);
  const fluxo = fluxoDoContrato(fluxoDoResultado(resultadoContrato("categorias", entradas, saidas)))!;
  assert.equal(fluxo.origens.length, 4);
  assert.deepEqual(fluxo.destinos.map((d) => d.rotulo), ["Materiais", "Equipe", "Admin", "Impostos", "Sobra"]);
  const sobra = fluxo.destinos[4]!;
  assert.equal(sobra.tom, "sobra");
  assert.equal(sobra.valor, 11_415_000);
  assert.deepEqual([...new Set([...fluxo.origens, ...fluxo.destinos].map((n) => n.base))], [fluxo.entradas], "todos dividem pelas entradas");
  // Os números do Figma 07D: Materiais é 31,8% das entradas e a Sobra, 27,7%.
  assert.equal(percentualTexto(fluxo.destinos[0]!.valor, fluxo.destinos[0]!.base, 1), "31,8%");
  assert.equal(percentualTexto(sobra.valor, sobra.base, 1), "27,7%");
  assert.equal(fluxo.total, fluxo.entradas);
  assert.equal(fluxo.destinos.reduce((s, d) => s + d.valor, 0), fluxo.total, "o lado direito fecha com o que passa pelo meio");

  const deficit = fluxoDoContrato(fluxoDoResultado(resultadoContrato("categorias", ladoContrato([grupoContrato("A", 10)]), ladoContrato([grupoContrato("B", 25)]))))!;
  assert.equal(deficit.origens.at(-1)!.tom, "falta");
  assert.equal(deficit.origens.at(-1)!.valor, 1500);
  // Saiu mais do que entrou: a base é o total das saídas, e nada passa de 100%.
  assert.deepEqual([...new Set([...deficit.origens, ...deficit.destinos].map((n) => n.base))], [deficit.saidas]);
  assert.ok([...deficit.origens, ...deficit.destinos].every((n) => n.valor <= n.base));
  assert.equal(deficit.destinos.some((d) => d.tom === "sobra"), false);
  assert.equal(deficit.total, 2500);

  assert.equal(fluxoDoContrato(null), null);
  assert.equal(fluxoDoResultado(resultadoContrato("categorias", entradas, null)), null);
});

test("geometria do fluxo: alturas ocupam o quadro, fitas casam com as barras", () => {
  const entradas = ladoContrato([grupoContrato("Projetos", 214_552), grupoContrato("Gestão", 107_276), grupoContrato("Eletro", 57_764), grupoContrato("Manutenção", 33_008)]);
  const saidas = ladoContrato([grupoContrato("Materiais", 131_318), grupoContrato("Equipe", 80_582), grupoContrato("Admin", 50_736), grupoContrato("Impostos", 35_814)]);
  const g = geometriaDoFluxo(fluxoDoContrato(fluxoDoResultado(resultadoContrato("categorias", entradas, saidas)))!);
  const somaEsquerda = g.origens.reduce((s, b) => s + b.altura, 0);
  assert.ok(Math.abs(somaEsquerda + 3 * 14 - 330) < 0.01, "esquerda: nós + 3 espaços de 14 = 330");
  const somaDireita = g.destinos.reduce((s, b) => s + b.altura, 0);
  assert.ok(Math.abs(somaDireita + 4 * 12 - 330) < 0.01, "direita: nós + 4 espaços de 12 = 330");
  // Os números do Figma: a primeira barra da esquerda tem ~149,76 e a do meio ~242,5, centrada.
  assert.ok(Math.abs(g.origens[0]!.altura - 149.76) < 0.5);
  assert.ok(Math.abs(g.centro.altura - 242.55) < 0.1);
  assert.ok(Math.abs(g.centro.y - 43.73) < 0.1);
  assert.equal(g.fitas.length, 9);
  assert.ok(g.fitas.every((fita) => fita.d.startsWith("M ") && fita.d.endsWith("Z")));
  assert.equal(g.centro.x, (944 + 210 - 230 - 12) / 2);
  // Fluxo sem valor: sem divisão por zero.
  const vazio = geometriaDoFluxo({ origens: [], destinos: [], entradas: 0, saidas: 0, total: 0 });
  assert.equal(vazio.fitas.length, 0);
});

test("fluxo com muitas fatias pequenas: cada rótulo fica no centro da barra dele, sem tocar o de cima", () => {
  const no = (chave: string, valor: number) => ({ chave, rotulo: chave, valor, base: 100_000, tom: "saida" as const, percentual: "1.0" });
  const destinos = [no("a", 97_900), no("b", 800), no("c", 600), no("d", 400), no("e", 200), no("f", 100)];
  const rotulo = 37;
  const g = geometriaDoFluxo({ origens: [no("x", 100_000)], destinos, entradas: 100_000, saidas: 100_000, total: 100_000 }, { minimosEsquerdos: [rotulo], minimosDireitos: destinos.map(() => rotulo) });
  const centros = g.destinos.map((b) => b.y + b.altura / 2);
  centros.forEach((c, i) => {
    assert.ok(c - rotulo / 2 >= -0.01 && c + rotulo / 2 <= 330.01, `o rótulo ${i} fica dentro do quadro`);
    if (i > 0) assert.ok(c - rotulo / 2 >= centros[i - 1]! + rotulo / 2 + 11.99, `o rótulo ${i} não toca o anterior`);
  });
  assert.ok(g.destinos.every((b) => b.altura >= 3), "a menor fatia ainda se vê");
  assert.ok(g.destinos[0]!.altura > 80, "a fatia grande continua a maior");
  // Sem fatia pequena, nada muda: as barras ocupam o quadro.
  const folgado = geometriaDoFluxo({ origens: [no("x", 100_000)], destinos: [no("a", 50_000), no("b", 50_000)], entradas: 100_000, saidas: 100_000, total: 100_000 }, { minimosDireitos: [rotulo, rotulo] });
  assert.deepEqual(folgado.destinos.map((b) => [b.y, b.altura]), [[0, 159], [171, 159]]);
});

test("meio círculo: um arco por valor positivo", () => {
  const arcos = arcosDoMeioCirculo([44, 27, 0, 12], 150, 106);
  assert.deepEqual(arcos.map((a) => a.indice), [0, 1, 3]);
  assert.ok(arcos.every((a) => a.d.startsWith("M ") && a.d.endsWith("Z")));
  assert.deepEqual(arcosDoMeioCirculo([0, 0], 150, 106), []);
  assert.equal(arcosDoMeioCirculo([5], 150, 106).length, 1);
});

test("séries: faixas fixas, período casado pelo início e grupos por movimento", () => {
  const faixas = seriePorFaixa({ entradas: lado([{ ...grupo("a", 379), chave: "a_vencer" }, { ...grupo("b", 136), chave: "ate_30" }]), saidas: lado([{ ...grupo("c", 50), chave: "ate_30" }]) });
  assert.deepEqual(faixas.map((p) => [p.rotulo, p.entradas, p.saidas]), [["A vencer", 37_900, 0], ["Até 30 dias", 13_600, 5000], ["31 a 60", 0, 0], ["Mais de 60", 0, 0]]);

  const periodo = serieDoPeriodo({
    janela: "mes",
    entradas: lado([grupo("jan", 100, "2026-01-01"), grupo("fev", 200, "2026-02-01")]),
    saidas: lado([grupo("fev", 50, "2026-02-01"), grupo("mar", 70, "2026-03-01")]),
  });
  assert.deepEqual(periodo.map((p) => [p.rotulo, p.entradas, p.saidas]), [["jan", 10_000, 0], ["fev", 20_000, 5000], ["mar", 0, 7000]]);
});

test("gráfico do modelo: o agrupamento e o modelo escolhem", () => {
  const dois = { entradas: lado([grupo("a", 1)]), saidas: lado([grupo("b", 1)]) };
  const um = { entradas: null, saidas: lado([grupo("b", 1)]) };
  const base = (modelo: Resultado["modelo"], agrupamento: Resultado["agrupamento"]) => ({ modelo, agrupamento });
  assert.equal(graficoDoResultado({ ...base("categorias", "categorias"), ...dois }), "fluxo");
  assert.equal(graficoDoResultado({ ...base("categorias", "categorias"), ...um }), "barras");
  assert.equal(graficoDoResultado({ ...base("impostos", "categorias"), ...um }), "anel");
  assert.equal(graficoDoResultado({ ...base("fornecedor", "fornecedor"), ...um }), "barras");
  assert.equal(graficoDoResultado({ ...base("projeto", "projeto"), ...dois }), "projetos");
  assert.equal(graficoDoResultado({ ...base("fluxo", "periodo"), ...dois }), "colunas");
  assert.equal(graficoDoResultado({ ...base("comparativo", "periodo"), ...dois }), "linhas");
  assert.equal(graficoDoResultado({ ...base("abertas", "atraso"), ...dois }), "faixas");
});

test("folhas: teclado e dia de Manaus", () => {
  assert.equal(folhaDepoisDaTecla("ArrowRight", 2, 11), 3);
  assert.equal(folhaDepoisDaTecla("ArrowRight", 10, 11), 10);
  assert.equal(folhaDepoisDaTecla("ArrowLeft", 0, 11), 0);
  assert.equal(folhaDepoisDaTecla("PageDown", 4, 11), 5);
  assert.equal(folhaDepoisDaTecla("Home", 7, 11), 0);
  assert.equal(folhaDepoisDaTecla("End", 7, 11), 10);
  assert.equal(folhaDepoisDaTecla("Enter", 7, 11), null);
  // 02h UTC de 22/12 ainda é 21/12 em Manaus (UTC−4).
  assert.equal(hojeEmManaus(new Date("2026-12-22T02:00:00Z")), "2026-12-21");
  assert.equal(hojeEmManaus(new Date("2026-12-22T05:00:00Z")), "2026-12-22");
});

test("celular: a folha do contador é a primeira com mais da metade à vista", () => {
  // Folhas deitadas de 260 px com 16 px de vão; a área das folhas começa em 100.
  const folhas = (rolado: number) => [0, 1, 2].map((i) => ({ topo: 100 + i * 276 - rolado, base: 360 + i * 276 - rolado }));
  assert.equal(folhaNaVista(folhas(0), 100, false), 0);
  assert.equal(folhaNaVista(folhas(120), 100, false), 0);
  assert.equal(folhaNaVista(folhas(140), 100, false), 1);
  assert.equal(folhaNaVista(folhas(300), 100, false), 1);
  // No fim da rolagem a última não chega ao alto: vale ela.
  assert.equal(folhaNaVista(folhas(200), 100, true), 2);
  assert.equal(folhaNaVista([], 100, false), 0);
});

test("período do cabeçalho: mês inteiro, meses diferentes, virada de ano e um dia", () => {
  assert.equal(periodoCurto("2026-12-01", "2026-12-31"), "1 a 31 dez 2026");
  assert.deepEqual(periodoDoCabecalho("2026-12-01", "2026-12-31"), { corpo: "1 a 31 dez", ano: "2026" });
  assert.equal(periodoCurto("2026-10-01", "2026-12-31"), "1 out a 31 dez 2026");
  assert.equal(periodoCurto("2025-12-15", "2026-01-14"), "15 dez 2025 a 14 jan 2026");
  assert.equal(periodoDoCabecalho("2025-12-15", "2026-01-14").ano, "");
  assert.equal(periodoCurto("2026-12-05", "2026-12-05"), "5 dez 2026");
});

test("fluxo: o percentual dos dois lados sai como no PDF, com uma casa só quando há fração", () => {
  const lado = () => ladoContrato([grupoContrato("A", 4900), grupoContrato("B", 30), grupoContrato("C", 70)]);
  const fluxo = fluxoDoContrato(fluxoDoResultado(resultadoContrato("categorias", lado(), lado())))!;
  const percentuais = (nos: typeof fluxo.origens) => nos.map((n) => apoioDoNo(n).split(" · ")[1]);
  assert.deepEqual(percentuais(fluxo.origens), ["98%", "1,4%", "0,6%"]);
  assert.deepEqual(percentuais(fluxo.destinos), percentuais(fluxo.origens));
});
