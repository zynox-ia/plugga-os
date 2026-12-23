import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { miniaturaDoRelatorioSchema, relatorioSalvoComResumoSchema, type MiniaturaDoRelatorio, type RelatorioSalvoComResumo } from "@plugga/shared";

import {
  agruparPontos, alturasDasSemanas, arcoDoAnel, caminhoSuave, indicesDosRotulos, larguraDosLados, miniaturaDoContrato, percentuaisDoAnel, pontosDaLinha, preenchimentoDasFaixas,
  rotuloDoPonto, segmentosDoAnel, valorCompacto,
} from "../app/lib/relatorios-miniaturas.ts";
import {
  avisoDaExportacao, cardDoItem, comFiltros, comOrdem, comVisao, cobreAEmpresa, empresaDoRelatorio, hrefDaTela, lerFiltrosDaTela, lerRelatorioAberto, nomeDoArquivoDoRelatorio,
  ordenarCards, periodoCurto, recortarItens, tamanhoDaPagina, tamanhoDoValor, temFiltroNaTela,
} from "../app/lib/relatorios-tela.ts";
import { crc32, montarZip } from "../app/lib/zip-simples.ts";

const ID = "00000000-0000-4000-8000-000000000001";
const AUTOR = { id: "00000000-0000-4000-8000-0000000000aa", nome: "Ana Lima" };

const lado = (total: string, partes: [string, string, string][]) => ({ total, partes: partes.map(([nome, valor, percentual], i) => ({ nome, total: valor, percentual, outros: i === partes.length - 1 && nome === "Outros" })) });

/** Uma miniatura real (dados sintéticos) de CADA modelo, no formato do contrato da API. */
const MINIATURAS: Record<string, MiniaturaDoRelatorio> = {
  categorias: { modelo: "categorias",
    entradas: lado("1000.00", [["Receitas de gestão", "600.00", "60.0"], ["Instalação", "250.00", "25.0"], ["Manutenção", "100.00", "10.0"], ["Outros", "50.00", "5.0"]]),
    saidas: lado("400.00", [["Materiais", "300.00", "75.0"], ["Logística", "100.00", "25.0"]]) },
  impostos: { modelo: "impostos", lado: lado("100.00", [["ISS", "40.00", "40.0"], ["ICMS", "30.00", "30.0"], ["PIS e COFINS", "20.00", "20.0"], ["Outros", "10.00", "10.0"]]) },
  fornecedor: { modelo: "fornecedor", lado: lado("1000.00", [["Aurora Componentes", "440.00", "44.0"], ["Solarvolt", "280.00", "28.0"], ["Elétrica Norte", "110.00", "11.0"], ["Montagens", "70.00", "7.0"], ["Outros", "100.00", "10.0"]]) },
  cliente: { modelo: "cliente", lado: lado("500.00", [["Hotel Brisa", "200.00", "40.0"], ["Armazéns Ipê", "100.00", "20.0"], ["Outros", "200.00", "40.0"]]) },
  projeto: { modelo: "projeto", entradas: { total: "400.00", partes: [{ nome: "Usina A", total: "300.00", percentual: "75.0", outros: false }, { nome: "Usina B", total: "100.00", percentual: "25.0", outros: false }] }, saidas: null },
  fluxo: { modelo: "fluxo", janela: "dia", pontos: Array.from({ length: 31 }, (_, i) => ({ inicio: `2026-12-${String(i + 1).padStart(2, "0")}`, entradas: i % 3 === 0 ? "100.00" : "0.00", saidas: i % 2 === 0 ? "40.00" : null })) },
  abertas: { modelo: "abertas", faixas: [{ faixa: "a_vencer", aReceber: "379.00", aPagar: "0.00" }, { faixa: "ate_30", aReceber: "100.00", aPagar: "36.00" }, { faixa: "de_31_a_60", aReceber: "0.00", aPagar: "0.00" }, { faixa: "mais_de_60", aReceber: null, aPagar: null }] },
  comparativo: { modelo: "comparativo", janela: "mes", pontos: Array.from({ length: 12 }, (_, i) => ({ inicio: `2026-${String(i + 1).padStart(2, "0")}-01`, entradas: `${100 + i * 10}.00`, saidas: `${60 + i * 5}.00`, resultado: `${40 + i * 5}.00` })) },
};

const FORMA_DO_MODELO = { categorias: "barras", impostos: "anel", fornecedor: "ranking", cliente: "ranking", projeto: "barras", fluxo: "semanas", abertas: "faixas", comparativo: "meses" } as const;

function item(modelo: keyof typeof MINIATURAS, parcial: Partial<RelatorioSalvoComResumo["relatorio"]> = {}): RelatorioSalvoComResumo {
  const e = modelo === "fornecedor" || modelo === "impostos" ? null : { total: "1000.00", quantidade: 5, maiorCategoria: null };
  const s = modelo === "cliente" ? null : { total: "400.00", quantidade: 3, maiorCategoria: null };
  return {
    relatorio: { id: ID, especie: "relatorio", nome: `Relatório ${modelo}`, modelo, filtros: {}, periodo: { atalho: "mes" }, autor: AUTOR, createdAt: "2026-12-01T10:00:00.000Z", updatedAt: "2026-12-01T10:00:00.000Z", ...parcial } as RelatorioSalvoComResumo["relatorio"],
    resumo: { periodo: { de: "2026-12-01", ate: "2026-12-31" }, base: "realizado", tipo: null, entradas: e, saidas: s, saldo: e && s ? "600.00" : null, miniatura: MINIATURAS[modelo]! },
  };
}

describe("miniatura de cada modelo (contrato da API → desenho do card)", () => {
  for (const [modelo, miniatura] of Object.entries(MINIATURAS)) {
    it(`${modelo}: o dado de exemplo cumpre o contrato e vira o gráfico "${FORMA_DO_MODELO[modelo as keyof typeof FORMA_DO_MODELO]}", nunca o vazio`, () => {
      assert.equal(miniaturaDoRelatorioSchema.safeParse(miniatura).success, true);
      assert.equal(relatorioSalvoComResumoSchema.safeParse(item(modelo as keyof typeof MINIATURAS)).success, true);
      const m = miniaturaDoContrato(miniatura);
      assert.equal(m.tipo, FORMA_DO_MODELO[modelo as keyof typeof FORMA_DO_MODELO]);
      assert.equal(cardDoItem(item(modelo as keyof typeof MINIATURAS)).miniatura.tipo, m.tipo);
    });
  }

  it("barras: o total de cada lado é a soma das partes e o maior lado ocupa a largura inteira", () => {
    const m = miniaturaDoContrato(MINIATURAS.categorias!);
    assert.equal(m.tipo, "barras");
    if (m.tipo !== "barras") return;
    assert.equal(m.entradas?.length, 4);
    assert.equal(m.entradas?.reduce((s, p) => s + p.valor, 0), 100_000);
    assert.deepEqual(larguraDosLados(m.entradas, m.saidas), { entradas: 1, saidas: 0.4 });
  });

  it("projeto: as barras vêm das partes do lado (com Outros); o lado nulo ou sem movimento é nulo", () => {
    const m = miniaturaDoContrato({ modelo: "projeto", entradas: null, saidas: { total: "10.00", partes: [{ nome: "A", total: "10.00", percentual: "100.0", outros: false }] } });
    assert.deepEqual(m, { tipo: "barras", entradas: null, saidas: [{ nome: "A", valor: 1000 }], totalDasEntradas: 0, totalDasSaidas: 1000 });
  });

  it("barras: o total escrito é o do contrato, mesmo que as partes desenhadas somem menos (categorias e projeto)", () => {
    const lado = { total: "263766.00", partes: [{ nome: "A", total: "122074.00", percentual: "46.3", outros: false }] };
    for (const modelo of ["categorias", "projeto"] as const) {
      const m = miniaturaDoContrato({ modelo, entradas: lado, saidas: null });
      assert.equal(m.tipo, "barras");
      if (m.tipo === "barras") assert.equal(m.totalDasEntradas, 26_376_600, modelo);
    }
  });

  it("ranking: três maiores com o percentual do contrato; \"Outros\" fica de fora", () => {
    const m = miniaturaDoContrato(MINIATURAS.fornecedor!);
    assert.equal(m.tipo, "ranking");
    if (m.tipo !== "ranking") return;
    assert.deepEqual(m.itens.map((i) => [i.nome, i.parte]), [["Aurora Componentes", 0.44], ["Solarvolt", 0.28], ["Elétrica Norte", 0.11]]);
  });

  it("fluxo: 31 dias viram 8 colunas sem mudar os totais", () => {
    const m = miniaturaDoContrato(MINIATURAS.fluxo!);
    assert.equal(m.tipo, "semanas");
    if (m.tipo !== "semanas") return;
    assert.equal(m.semanas.length, 8);
    assert.equal(m.semanas.reduce((s, c) => s + c.entradas, 0), 11 * 10_000);
    assert.equal(m.semanas.reduce((s, c) => s + c.saidas, 0), 16 * 4_000);
  });

  it("agruparPontos soma pontos consecutivos e mantém o primeiro dia de cada grupo", () => {
    const pontos = Array.from({ length: 10 }, (_, i) => ({ inicio: `2026-01-${String(i + 1).padStart(2, "0")}`, entradas: 1, saidas: 2 }));
    const g = agruparPontos(pontos, 4);
    assert.deepEqual(g.map((x) => x.inicio), ["2026-01-01", "2026-01-04", "2026-01-07", "2026-01-10"]);
    assert.deepEqual(g.map((x) => x.entradas), [3, 3, 3, 1]);
    assert.equal(agruparPontos(pontos, 40).length, 10);
  });

  it("abertas: sempre as quatro faixas na ordem; a coluna maior ocupa 96% como no Figma", () => {
    const m = miniaturaDoContrato(MINIATURAS.abertas!);
    assert.equal(m.tipo, "faixas");
    if (m.tipo !== "faixas") return;
    assert.deepEqual(m.faixas.map((f) => f.faixa), ["a_vencer", "ate_30", "de_31_a_60", "mais_de_60"]);
    const p = preenchimentoDasFaixas(m.faixas);
    assert.equal(p[0], 0.96);
    assert.ok(Math.abs(p[1]! - (13_600 / 37_900) * 0.96) < 1e-9);
    assert.equal(p[3], 0);
  });

  it("comparativo: 12 meses viram a linha; rótulos jan, mar, mai… e dia/mês nas janelas curtas", () => {
    const m = miniaturaDoContrato(MINIATURAS.comparativo!);
    assert.equal(m.tipo, "meses");
    if (m.tipo !== "meses") return;
    assert.deepEqual(indicesDosRotulos(m.pontos.length), [0, 2, 4, 6, 8, 10]);
    assert.deepEqual(indicesDosRotulos(4), [0, 1, 2, 3]);
    assert.equal(rotuloDoPonto("2026-03-01", "mes"), "mar");
    assert.equal(rotuloDoPonto("2026-12-07", "semana"), "7/12");
    const pontos = pontosDaLinha(m.pontos);
    assert.equal(pontos[0]!.x, 4);
    assert.equal(pontos.at(-1)!.x, 310);
    assert.equal(pontos.at(-1)!.entradas, 12);
  });

  it("modelo sem dado no período vira a miniatura vazia (o card mostra o estado vazio)", () => {
    const vazios: MiniaturaDoRelatorio[] = [
      { modelo: "categorias", entradas: { total: "0.00", partes: [] }, saidas: { total: "0.00", partes: [] } },
      { modelo: "impostos", lado: null }, { modelo: "fornecedor", lado: { total: "0.00", partes: [] } }, { modelo: "cliente", lado: null },
      { modelo: "projeto", entradas: null, saidas: null }, { modelo: "fluxo", janela: null, pontos: [] },
      { modelo: "abertas", faixas: [] }, { modelo: "comparativo", janela: null, pontos: [] },
    ];
    for (const v of vazios) assert.equal(miniaturaDoContrato(v).tipo, "vazia", v.modelo);
  });

  it("dado fora do contrato falha à vista: a leitura recusa o resumo sem miniatura e a conversão não inventa gráfico", () => {
    const sem = item("categorias");
    const resumoSemMiniatura: Record<string, unknown> = { ...sem.resumo };
    delete resumoSemMiniatura.miniatura;
    assert.equal(relatorioSalvoComResumoSchema.safeParse({ ...sem, resumo: resumoSemMiniatura }).success, false);
    assert.equal(miniaturaDoRelatorioSchema.safeParse({ modelo: "impostos" }).success, false);
    assert.equal(miniaturaDoRelatorioSchema.safeParse({ modelo: "anel", partes: [] }).success, false);
    assert.throws(() => miniaturaDoContrato(undefined as unknown as MiniaturaDoRelatorio), TypeError);
    assert.throws(() => miniaturaDoContrato({ modelo: "fluxo", janela: null, pontos: [{ inicio: "2026-01-01", entradas: "abc", saidas: null }] } as unknown as MiniaturaDoRelatorio), /valor decimal inválido/);
  });
});

describe("geometria dos gráficos", () => {
  it("anel: percentuais inteiros somam 100 e os segmentos cobrem os 180° menos as folgas", () => {
    assert.deepEqual(percentuaisDoAnel([{ valor: 1 }, { valor: 1 }, { valor: 1 }]), [34, 33, 33]);
    assert.deepEqual(percentuaisDoAnel([{ valor: 40 }, { valor: 30 }, { valor: 20 }, { valor: 10 }]), [40, 30, 20, 10]);
    const s = segmentosDoAnel([40, 30, 20, 10], 3);
    assert.equal(s[0]!.de, 180);
    assert.ok(Math.abs(s.at(-1)!.ate) < 1e-9);
    assert.match(arcoDoAnel(82, 82, 70.5, 180, 100), /^M11\.5 82A70\.5 70\.5 0 0 1 /);
    assert.deepEqual(segmentosDoAnel([], 3), []);
  });

  it("colunas semanais: mesma escala nas duas pontas; valor positivo nunca some", () => {
    const a = alturasDasSemanas([{ entradas: 100, saidas: 50 }, { entradas: 1, saidas: 0 }], 50);
    assert.deepEqual(a, [{ entradas: 50, saidas: 25 }, { entradas: 3, saidas: 0 }]);
  });

  it("valor compacto das faixas e caminho suave", () => {
    assert.deepEqual([0, 50_000, 37_900_000, 123_400_000].map(valorCompacto), ["0", "500", "379 mil", "1,2 mi"]);
    assert.equal(caminhoSuave([{ x: 0, y: 10 }, { x: 10, y: 20 }]), "M0 10C5 10 5 20 10 20");
    assert.equal(caminhoSuave([]), "");
  });
});

describe("endereço da tela", () => {
  it("lê o endereço com padrões e descarta o que não vale", () => {
    assert.deepEqual(lerFiltrosDaTela({}), { visao: "cards", direcao: "asc", pagina: 1 });
    assert.deepEqual(lerFiltrosDaTela({ visao: "lista", empresa: "waze", busca: "  fluxo ", ordenar: "total", direcao: "desc", pagina: "3" }),
      { visao: "lista", empresa: "waze", busca: "fluxo", ordenar: "total", direcao: "desc", pagina: 3 });
    assert.deepEqual(lerFiltrosDaTela({ visao: "kanban", empresa: "x", pagina: "-4", ordenar: "nome" }), { visao: "cards", direcao: "asc", pagina: 1 });
  });

  it("monta o endereço sem o que é padrão e leva o relatório aberto", () => {
    assert.equal(hrefDaTela({ visao: "cards", direcao: "asc", pagina: 1 }), "/financeiro/relatorios");
    assert.equal(hrefDaTela({ visao: "lista", empresa: "plugga", busca: "a b", ordenar: "total", direcao: "desc", pagina: 2 }, ID), `/financeiro/relatorios?visao=lista&empresa=plugga&busca=a+b&ordenar=total&direcao=desc&pagina=2&relatorio=${ID}`);
    assert.equal(hrefDaTela({ visao: "cards", ordenar: "total", direcao: "desc", pagina: 1 }), "/financeiro/relatorios");
  });

  it("lê o relatório aberto só com id válido", () => {
    assert.equal(lerRelatorioAberto(new URLSearchParams({ relatorio: ID })), ID);
    assert.equal(lerRelatorioAberto(new URLSearchParams({ relatorio: "abc" })), null);
    assert.equal(lerRelatorioAberto(new URLSearchParams()), null);
  });

  it("mudar o recorte volta à página 1; a ordem gira asc, desc, padrão; a visão leva o resto", () => {
    const f = { visao: "lista" as const, direcao: "asc" as const, pagina: 4 };
    assert.equal(comFiltros(f, { busca: "x" }).pagina, 1);
    assert.equal(comFiltros(f, { pagina: 2 }).pagina, 2);
    const a = comOrdem(f, "total");
    assert.deepEqual([a.ordenar, a.direcao], ["total", "asc"]);
    const b = comOrdem(a, "total");
    assert.deepEqual([b.ordenar, b.direcao], ["total", "desc"]);
    assert.equal(comOrdem(b, "total").ordenar, undefined);
    assert.equal(comVisao({ ...f, busca: "x" }, "cards").busca, "x");
    assert.equal(temFiltroNaTela(f), false);
    assert.equal(temFiltroNaTela({ ...f, empresa: "waze" }), true);
  });

  it("6 cards por página (4 no celular) e 8 linhas (6 no celular)", () => {
    assert.deepEqual([tamanhoDaPagina("cards", "desktop"), tamanhoDaPagina("cards", "celular"), tamanhoDaPagina("lista", "desktop"), tamanhoDaPagina("lista", "celular")], [6, 4, 8, 6]);
  });
});

describe("o card e a linha", () => {
  it("o resultado, o período curto e a empresa", () => {
    const c = cardDoItem(item("categorias"));
    assert.deepEqual([c.rotuloDoTotal, c.total, c.tom, c.icone, c.periodo, c.empresa, c.autor], ["Resultado", 60_000, "positivo", "resultado", "1 a 31 dez", "Plugga e Waze", "Ana Lima"]);
    assert.deepEqual(c.linha, { tipo: "lados", saidas: 40_000, entradas: 100_000 });
  });

  it("contas em aberto somam o que entra e o que sai e dizem até quando; fornecedor e cliente mostram o lado e o maior", () => {
    const a = cardDoItem(item("abertas"));
    assert.deepEqual([a.rotuloDoTotal, a.total, a.periodo, a.icone], ["A receber e a pagar", 140_000, "Até 31 dez", "abertas"]);
    assert.deepEqual(a.linha, { tipo: "parte", rotulo: "A vencer", parte: 37_900 / 51_500 });
    const f = cardDoItem(item("fornecedor", { filtros: { empresa: ["waze"] } }));
    assert.deepEqual([f.rotuloDoTotal, f.total, f.icone, f.empresa], ["Saídas", 40_000, "saidas", "Waze"]);
    assert.deepEqual(f.linha, { tipo: "parte", rotulo: "Aurora Componentes", parte: 0.44 });
    const c = cardDoItem(item("cliente"));
    assert.deepEqual([c.rotuloDoTotal, c.total, c.icone], ["Entradas", 100_000, "entradas"]);
  });

  it("resultado negativo fica negativo; sem resumo o card carrega o erro e nenhum gráfico", () => {
    const base = item("categorias");
    const neg = cardDoItem({ ...base, resumo: { ...base.resumo!, saldo: "-5.00" } });
    assert.deepEqual([neg.total, neg.tom], [-500, "negativo"]);
    const e = cardDoItem({ relatorio: base.relatorio, resumo: null, erro: "Passou do teto de janelas." });
    assert.deepEqual([e.total, e.erro, e.miniatura.tipo, e.linha.tipo], [null, "Passou do teto de janelas.", "vazia", "nenhuma"]);
  });

  it("períodos curtos", () => {
    assert.equal(periodoCurto("2026-12-01", "2026-12-31"), "1 a 31 dez");
    assert.equal(periodoCurto("2026-10-01", "2026-12-31"), "1 out a 31 dez");
    assert.equal(periodoCurto("2026-12-05", "2026-12-05"), "5 dez");
    assert.equal(periodoCurto("2025-12-01", "2026-01-31"), "1 dez 2025 a 31 jan 2026");
  });

  it("empresa do relatório e o filtro de empresa da tela", () => {
    assert.equal(empresaDoRelatorio({}), "Plugga e Waze");
    assert.equal(empresaDoRelatorio({ empresa: ["plugga", "waze"] }), "Plugga e Waze");
    assert.equal(empresaDoRelatorio({ empresa: ["waze"] }), "Waze");
    assert.equal(cobreAEmpresa({}, "waze"), true);
    assert.equal(cobreAEmpresa({ empresa: ["plugga"] }, "waze"), false);
  });

  it("valor longo encolhe para caber no selo", () => {
    assert.equal(tamanhoDoValor("R$ 114.150", [11, 13]), "normal");
    assert.equal(tamanhoDoValor("R$ 105.396,65", [11, 13]), "medio");
    assert.equal(tamanhoDoValor("− R$ 105.396,65", [11, 13]), "pequeno");
  });
});

describe("recorte e ordem", () => {
  const itens = [item("categorias", { id: "1", nome: "Resultado de dezembro" }), item("fluxo", { id: "2", nome: "Fluxo semanal", filtros: { empresa: ["waze"] } }), item("cliente", { id: "3", nome: "Receita", autor: { id: "x", nome: "Bruno" } })];

  it("a busca olha nome, tipo e autor, sem acento; a empresa deixa os que a cobrem", () => {
    assert.deepEqual(recortarItens(itens, { busca: "RESULTADO" }).map((i) => i.relatorio.id), ["1"]);
    assert.deepEqual(recortarItens(itens, { busca: "caixa" }).map((i) => i.relatorio.id), ["2"]);
    assert.deepEqual(recortarItens(itens, { busca: "bruno" }).map((i) => i.relatorio.id), ["3"]);
    assert.deepEqual(recortarItens(itens, { empresa: "plugga" }).map((i) => i.relatorio.id), ["1", "3"]);
    assert.deepEqual(recortarItens(itens, {}).length, 3);
  });

  it("ordena por nome ou por total; sem total vai por último", () => {
    const cards = itens.map(cardDoItem);
    assert.deepEqual(ordenarCards(cards, "relatorio", "asc").map((c) => c.id), ["2", "3", "1"]);
    assert.deepEqual(ordenarCards(cards, undefined, "asc").map((c) => c.id), ["1", "2", "3"]);
    assert.deepEqual(ordenarCards(cards, "total", "desc").map((c) => c.id), ["3", "2", "1"]);
    const semTotal = [...cards, { ...cards[0]!, id: "9", total: null }];
    assert.equal(ordenarCards(semTotal, "total", "asc").at(-1)!.id, "9");
  });
});

describe("exportar em lote", () => {
  it("nomes de arquivo seguros e sem repetir", () => {
    const usados = new Set<string>();
    assert.equal(nomeDoArquivoDoRelatorio("Resultado: 2026/dez?", "pdf", usados), "Resultado 2026 dez.pdf");
    assert.equal(nomeDoArquivoDoRelatorio("resultado 2026 dez", "pdf", usados), "resultado 2026 dez (2).pdf");
    assert.equal(nomeDoArquivoDoRelatorio("  ", "csv", usados), "relatorio.csv");
  });

  it("avisos", () => {
    assert.equal(avisoDaExportacao(1, 0, "pdf"), "1 relatório exportado em PDF.");
    assert.equal(avisoDaExportacao(3, 0, "csv"), "3 relatórios exportados em CSV.");
    assert.equal(avisoDaExportacao(2, 1, "pdf"), "2 relatórios exportados em PDF; 1 não pôde ser exportado.");
    assert.match(avisoDaExportacao(0, 2, "pdf"), /Nenhum relatório pôde/);
  });

  it("o zip tem as assinaturas, o CRC e o conteúdo dos arquivos", () => {
    assert.equal(crc32(new TextEncoder().encode("123456789")), 0xcbf43926);
    const a = new TextEncoder().encode("conteúdo A");
    const zip = montarZip([{ nome: "a.pdf", bytes: a }, { nome: "ç.csv", bytes: new Uint8Array() }]);
    const v = new DataView(zip.buffer);
    assert.equal(v.getUint32(0, true), 0x04034b50);
    assert.equal(v.getUint32(zip.length - 22, true), 0x06054b50);
    assert.equal(v.getUint16(zip.length - 22 + 10, true), 2);
    assert.ok(Buffer.from(zip).includes(Buffer.from(a)));
    assert.equal(v.getUint32(14, true), crc32(a));
  });
});
