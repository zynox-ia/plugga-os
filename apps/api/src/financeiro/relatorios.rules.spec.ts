import { Prisma } from "@prisma/client";
import { definicaoDoRelatorioSchema, resultadoDoRelatorioSchema, resumoDoRelatorioSchema, type DefinicaoDoRelatorio } from "@plugga/shared";
import { describe, expect, it } from "vitest";

import { NaoProcessavel } from "../common/errors/dominio";
import {
  compararCodigos,
  conferirOsTetosDeJanelas,
  janelaDaSerie,
  janelasDoPeriodo,
  montarLado,
  montarLancamentosDaLinha,
  montarLancamentosDoGrupo,
  montarListaDeOpcoes,
  montarOpcoes,
  montarPlanoDoLado,
  montarResultado,
  montarSerie,
  nomeDaJanela,
  parametrosDaSerie,
  parametrosDoRelatorio,
  percentualDe,
  resumoDoResultado,
  rotuloDaSemana,
  type CategoriaDoCadastro,
  type LancamentoDoMotor,
  type LinhaDoMotor,
} from "./relatorios.rules";

const d = (v: string) => new Prisma.Decimal(v);
const HOJE = "2026-11-29";
const definicao = (parcial: Partial<DefinicaoDoRelatorio> & { modelo: DefinicaoDoRelatorio["modelo"] }): DefinicaoDoRelatorio =>
  definicaoDoRelatorioSchema.parse({ filtros: {}, periodo: { atalho: "mes" }, ...parcial });

const linha = (sobre: Partial<LinhaDoMotor>): LinhaDoMotor => ({
  lado: "saida", dimId: null, dimNome: null, catCodigo: null, catNome: null, catGrupoNome: null, catNatureza: null,
  total: d("0"), realizado: d("0"), quantidade: 1, ...sobre,
});
const iss = (sobre: Partial<LinhaDoMotor> = {}) => linha({ catCodigo: "2.04.01", catNome: "ISS", catGrupoNome: "Impostos", catNatureza: "imposto", total: d("100.00"), realizado: d("100.00"), ...sobre });

const cadastro = (sobre: Partial<CategoriaDoCadastro>): CategoriaDoCadastro => ({
  empresa: "plugga", codigo: "2.04.01", nome: "ISS", tipo: "despesa", natureza: "imposto", grupoCodigo: "2.04", grupoNome: "Impostos", ativa: true, ...sobre,
});

describe("parâmetros do motor (PLU-360, R3a)", () => {
  it("resolve o atalho do período contra o hoje de Manaus e os limites do dia no calendário de Manaus", () => {
    const p = parametrosDoRelatorio(definicao({ modelo: "categorias" }), HOJE);
    expect(p.periodo).toEqual({ de: "2026-11-01", ate: "2026-11-30" });
    expect(p.desde.toISOString()).toBe("2026-11-01T04:00:00.000Z");
    expect(p.antes.toISOString()).toBe("2026-12-01T04:00:00.000Z");
    expect(p.inicioDeHoje.toISOString()).toBe("2026-11-29T04:00:00.000Z");
    expect([p.base, p.tipo, p.agrupamento, p.janela, p.lados]).toEqual(["realizado", null, "categorias", null, ["entrada", "saida"]]);
  });

  it("o modelo fixa o lado, a base e o corte: impostos é saída realizada de natureza imposto; fornecedor só saída; cliente só entrada; projeto só com projeto", () => {
    const impostos = parametrosDoRelatorio(definicao({ modelo: "impostos" }), HOJE);
    expect([impostos.lados, impostos.tipo, impostos.base, impostos.natureza, impostos.agrupamento]).toEqual([["saida"], "saida", "realizado", "imposto", "categorias"]);
    expect(parametrosDoRelatorio(definicao({ modelo: "fornecedor" }), HOJE)).toMatchObject({ lados: ["saida"], agrupamento: "fornecedor", natureza: null, soComProjeto: false });
    expect(parametrosDoRelatorio(definicao({ modelo: "cliente" }), HOJE)).toMatchObject({ lados: ["entrada"], agrupamento: "cliente" });
    expect(parametrosDoRelatorio(definicao({ modelo: "projeto" }), HOJE)).toMatchObject({ lados: ["entrada", "saida"], agrupamento: "projeto", soComProjeto: true });
  });

  it("o filtro de cliente deixa só as entradas e o de fornecedor só as saídas; o tipo escolhe o lado", () => {
    const cliente = "11111111-1111-4111-8111-111111111111";
    expect(parametrosDoRelatorio(definicao({ modelo: "categorias", filtros: { cliente: [cliente] } }), HOJE).lados).toEqual(["entrada"]);
    expect(parametrosDoRelatorio(definicao({ modelo: "categorias", filtros: { fornecedor: [cliente] } }), HOJE).lados).toEqual(["saida"]);
    expect(parametrosDoRelatorio(definicao({ modelo: "categorias", filtros: { cliente: [cliente], fornecedor: [cliente] } }), HOJE).lados).toEqual([]);
    expect(parametrosDoRelatorio(definicao({ modelo: "categorias", filtros: { tipo: "entrada" } }), HOJE).lados).toEqual(["entrada"]);
    expect(parametrosDoRelatorio(definicao({ modelo: "categorias", filtros: { tipo: "saida", cliente: [cliente] } }), HOJE).lados).toEqual([]);
  });

  it("a situação só vale fora do Realizado; o dia de hoje é o limite entre aberta e vencida", () => {
    expect(parametrosDoRelatorio(definicao({ modelo: "categorias", filtros: { base: "vencimento", situacao: "vencida" } }), HOJE).situacao).toBe("vencida");
    expect(parametrosDoRelatorio(definicao({ modelo: "categorias" }), HOJE).situacao).toBeNull();
  });

  it("na base Competência entram os meses cujo primeiro dia cai no período, e a nota das saídas pelo vencimento acompanha o lado", () => {
    const mes = parametrosDoRelatorio(definicao({ modelo: "categorias", filtros: { base: "competencia" } }), HOJE);
    expect([mes.mesDe, mes.mesAte, mes.vazio, mes.saidasPeloVencimento]).toEqual(["2026-11", "2026-11", false, true]);
    expect([mes.desde.toISOString(), mes.antes.toISOString()]).toEqual(["2026-11-01T04:00:00.000Z", "2026-12-01T04:00:00.000Z"]);
    const quebrado = parametrosDoRelatorio(definicao({ modelo: "categorias", filtros: { base: "competencia" }, periodo: { de: "2026-10-10", ate: "2027-01-20" } }), HOJE);
    expect([quebrado.mesDe, quebrado.mesAte]).toEqual(["2026-11", "2027-01"]);
    expect(quebrado.desde.toISOString()).toBe("2026-11-01T04:00:00.000Z");
    expect(quebrado.antes.toISOString()).toBe("2027-02-01T04:00:00.000Z");
    const semMes = parametrosDoRelatorio(definicao({ modelo: "categorias", filtros: { base: "competencia" }, periodo: { de: "2026-11-02", ate: "2026-11-20" } }), HOJE);
    expect(semMes.vazio).toBe(true);
    const soEntrada = parametrosDoRelatorio(definicao({ modelo: "cliente", filtros: { base: "competencia" } }), HOJE);
    expect(soEntrada.saidasPeloVencimento).toBe(false);
    expect(parametrosDoRelatorio(definicao({ modelo: "categorias" }), HOJE).saidasPeloVencimento).toBe(false);
  });

  it("os modelos de tempo e situação (fluxo, abertas e comparativo) resolvem sem 422: janela, base, lados e só pendentes", () => {
    const fluxo = parametrosDoRelatorio(definicao({ modelo: "fluxo", filtros: { janela: "semana", conta: ["8d1f8b6e-3b7a-4f5e-9c01-2f0f4d7a1a11"] } }), HOJE);
    expect([fluxo.base, fluxo.agrupamento, fluxo.janela, fluxo.lados, fluxo.soPendentes, fluxo.situacao]).toEqual(["realizado", "periodo", "semana", ["entrada", "saida"], false, null]);
    // A janela padrão do período é o mês; sem o agrupamento por período não há janela.
    expect(parametrosDoRelatorio(definicao({ modelo: "fluxo" }), HOJE).janela).toBe("mes");
    expect(parametrosDoRelatorio(definicao({ modelo: "categorias" }), HOJE).janela).toBeNull();
    const abertas = parametrosDoRelatorio(definicao({ modelo: "abertas", filtros: { situacao: "vencida" } }), HOJE);
    expect([abertas.base, abertas.agrupamento, abertas.janela, abertas.soPendentes, abertas.situacao]).toEqual(["vencimento", "atraso", null, true, "vencida"]);
    // Sem a situação, Contas em aberto e vencidas ainda só lê o que não foi liquidado.
    expect(parametrosDoRelatorio(definicao({ modelo: "abertas" }), HOJE)).toMatchObject({ soPendentes: true, situacao: null, base: "vencimento" });
    const comparativo = parametrosDoRelatorio(definicao({ modelo: "comparativo", filtros: { base: "competencia" }, periodo: { de: "2026-01-01", ate: "2026-12-31" } }), HOJE);
    expect([comparativo.base, comparativo.agrupamento, comparativo.janela, comparativo.mesDe, comparativo.mesAte, comparativo.saidasPeloVencimento]).toEqual(["competencia", "periodo", "mes", "2026-01", "2026-12", true]);
    // O agrupamento por período vale em qualquer modelo, e só Contas em aberto e vencidas pede só pendentes.
    expect(parametrosDoRelatorio(definicao({ modelo: "categorias", filtros: { agrupamento: "periodo", janela: "dia" } }), HOJE)).toMatchObject({ agrupamento: "periodo", janela: "dia", soPendentes: false });
  });
});

describe("tetos de janelas (D8)", () => {
  const periodo = (de: string, ate: string) => ({ de, ate });

  it("conta as janelas que o período toca: dias corridos, semanas ISO que começam na segunda e meses do calendário", () => {
    expect(janelasDoPeriodo(periodo("2026-11-01", "2026-11-30"), "dia")).toBe(30);
    expect(janelasDoPeriodo(periodo("2026-11-29", "2026-11-29"), "dia")).toBe(1);
    // 01/11/2026 é domingo (semana de 26/10) e 30/11 é segunda: 6 semanas.
    expect(janelasDoPeriodo(periodo("2026-11-01", "2026-11-30"), "semana")).toBe(6);
    // Domingo e segunda seguinte são duas semanas; segunda a domingo é uma.
    expect(janelasDoPeriodo(periodo("2026-11-22", "2026-11-23"), "semana")).toBe(2);
    expect(janelasDoPeriodo(periodo("2026-11-23", "2026-11-29"), "semana")).toBe(1);
    expect(janelasDoPeriodo(periodo("2026-11-15", "2026-12-02"), "mes")).toBe(2);
    expect(janelasDoPeriodo(periodo("2026-12-31", "2027-01-01"), "mes")).toBe(2);
    expect(janelasDoPeriodo(periodo("2026-01-01", "2026-12-31"), "mes")).toBe(12);
  });

  it("o fluxo por dia cobre até 366 dias (um ano bissexto inteiro cabe) e o 367º vira 422 com a sugestão", () => {
    expect(() => conferirOsTetosDeJanelas("fluxo", periodo("2028-01-01", "2028-12-31"), "dia")).not.toThrow();
    expect(() => conferirOsTetosDeJanelas("fluxo", periodo("2027-01-01", "2028-01-02"), "dia")).toThrow(NaoProcessavel);
    expect(() => conferirOsTetosDeJanelas("fluxo", periodo("2027-01-01", "2028-01-02"), "dia")).toThrow(/366 janelas.*367 dias.*semana ou por mês/);
    // Sem agrupamento por período não há janela, então não há teto.
    expect(() => conferirOsTetosDeJanelas("fluxo", periodo("2000-01-01", "2100-12-31"), null)).not.toThrow();
  });

  it("o comparativo cobre até 36 meses, e o 37º vira 422; por dia, semana ou mês, o teto de 366 janelas também vale", () => {
    expect(() => conferirOsTetosDeJanelas("comparativo", periodo("2024-01-01", "2026-12-31"), "mes")).not.toThrow();
    expect(() => conferirOsTetosDeJanelas("comparativo", periodo("2024-01-01", "2027-01-31"), "mes")).toThrow(/até 36 meses.*tem 37\. Reduza o período/);
    // 36 meses por dia estoura as 366 janelas.
    expect(() => conferirOsTetosDeJanelas("comparativo", periodo("2024-01-01", "2026-12-31"), "dia")).toThrow(/366 janelas/);
    expect(() => conferirOsTetosDeJanelas("fluxo", periodo("2000-01-01", "2100-12-31"), "mes")).toThrow(/366 janelas.*1212 meses/);
    expect(() => conferirOsTetosDeJanelas("fluxo", periodo("2000-01-01", "2020-12-31"), "semana")).toThrow(/semanas.*agrupe por mês/);
  });

  it("parametrosDoRelatorio confere o teto contra o período já resolvido; o relatório sem janela segue", () => {
    // O atalho "ano" tem 365 ou 366 dias: cabe no fluxo por dia.
    expect(() => parametrosDoRelatorio(definicao({ modelo: "fluxo", filtros: { janela: "dia" }, periodo: { atalho: "ano" } }), "2028-06-15")).not.toThrow();
    expect(() => parametrosDoRelatorio(definicao({ modelo: "fluxo", filtros: { janela: "dia" }, periodo: { de: "2026-01-01", ate: "2027-01-02" } }), HOJE)).toThrow(/367 dias/);
    expect(() => parametrosDoRelatorio(definicao({ modelo: "categorias", periodo: { de: "2000-01-01", ate: "2100-12-31" } }), HOJE)).not.toThrow();
  });
});

describe("grupos por período e por faixa de atraso", () => {
  const comChave = (chave: string | null, sobre: Partial<LinhaDoMotor> = {}) => iss({ dimChave: chave, ...sobre });

  it("nomeia a janela: o dia, a semana pela segunda e o mês por extenso", () => {
    expect(nomeDaJanela("2026-11-29", "dia")).toBe("29/11/2026");
    expect(nomeDaJanela("2026-11-23", "semana")).toBe("Semana de 23/11/2026");
    expect(nomeDaJanela("2026-03-01", "mes")).toBe("Março de 2026");
    expect(nomeDaJanela("2026-12-01", "mes")).toBe("Dezembro de 2026");
  });

  it("por período: o grupo é a janela, com o início, em ordem cronológica (não do maior total), e a categoria é a linha", () => {
    const lado = montarLado([
      comChave("2026-12-01", { total: d("900.00"), quantidade: 3 }),
      comChave("2026-10-01", { total: d("10.00") }),
      comChave("2026-11-01", { total: d("40.00") }),
      comChave("2026-11-01", { catCodigo: "2.01.03", catNome: "Serviços", catGrupoNome: "Custos", catNatureza: "servico", total: d("5.00") }),
    ], "periodo", "mes");
    expect(lado.grupos.map((g) => [g.chave, g.inicio, g.nome, g.codigo, g.total, g.quantidade])).toEqual([
      ["2026-10-01", "2026-10-01", "Outubro de 2026", null, "10.00", 1],
      ["2026-11-01", "2026-11-01", "Novembro de 2026", null, "45.00", 2],
      ["2026-12-01", "2026-12-01", "Dezembro de 2026", null, "900.00", 3],
    ]);
    expect(lado.grupos[1]!.linhas.map((l) => [l.nome, l.total])).toEqual([["ISS", "40.00"], ["Serviços", "5.00"]]);
    // A soma das janelas é o total do lado.
    expect(lado.total).toBe("955.00");
    expect(lado.grupos.reduce((t, g) => t.add(g.total), d("0")).toFixed(2)).toBe(lado.total);
  });

  it("por período sem janela informada, o grupo vira mês; sem data, vai por último como Sem data", () => {
    const lado = montarLado([comChave(null, { total: d("1.00") }), comChave("2026-11-02", { total: d("2.00") })], "periodo");
    expect(lado.grupos.map((g) => [g.chave, g.nome, g.inicio])).toEqual([["2026-11-02", "Novembro de 2026", "2026-11-02"], ["sem", "Sem data", null]]);
  });

  it("por faixa de atraso: da a vencer à mais atrasada, mesmo com o maior total na última, e sem início", () => {
    const lado = montarLado([
      comChave("mais_de_60", { total: d("900.00") }),
      comChave("a_vencer", { total: d("1.00") }),
      comChave("de_31_a_60", { total: d("50.00") }),
      comChave("ate_30", { total: d("20.00") }),
    ], "atraso");
    expect(lado.grupos.map((g) => [g.chave, g.nome, g.inicio, g.total])).toEqual([
      ["a_vencer", "A vencer", null, "1.00"],
      ["ate_30", "1 a 30 dias de atraso", null, "20.00"],
      ["de_31_a_60", "31 a 60 dias de atraso", null, "50.00"],
      ["mais_de_60", "Mais de 60 dias de atraso", null, "900.00"],
    ]);
  });

  it("o resultado de tempo passa pelo contrato: janela e início no grupo, e o resumo soma os mesmos totais", () => {
    const parametros = parametrosDoRelatorio(definicao({ modelo: "fluxo", filtros: { janela: "semana" }, periodo: { de: "2026-11-01", ate: "2026-11-30" } }), HOJE);
    const servicos = { catCodigo: "2.01.03", catNome: "Serviços", catGrupoNome: "Custos", catNatureza: "servico" as const };
    const linhas = [
      linha({ lado: "saida", dimChave: "2026-11-02", ...servicos, total: d("30.00"), realizado: d("30.00") }),
      linha({ lado: "saida", dimChave: "2026-11-09", ...servicos, total: d("20.00"), realizado: d("20.00") }),
      linha({ lado: "entrada", dimChave: "2026-11-09", catCodigo: "1.01.01", catNome: "Receita", catGrupoNome: "Receitas", catNatureza: "receita", total: d("100.00"), realizado: d("100.00") }),
    ];
    const resultado = resultadoDoRelatorioSchema.parse(montarResultado(parametros, linhas, []));
    expect([resultado.agrupamento, resultado.janela, resultado.saldo]).toEqual(["periodo", "semana", "50.00"]);
    expect(resultado.saidas!.grupos.map((g) => [g.inicio, g.nome, g.total])).toEqual([["2026-11-02", "Semana de 02/11/2026", "30.00"], ["2026-11-09", "Semana de 09/11/2026", "20.00"]]);
    expect(resumoDoRelatorioSchema.parse(resumoDoResultado(resultado))).toMatchObject({ saldo: "50.00", saidas: { total: "50.00", quantidade: 2 }, entradas: { total: "100.00", quantidade: 1 } });
  });
});

describe("lado do resultado: grupos, linhas e ordenação", () => {
  it("por grupo do plano: a mesma categoria das duas empresas soma numa linha, os grupos vão do maior para o menor e Sem categoria por último", () => {
    const lado = montarLado([
      iss({ total: d("100.00"), realizado: d("100.00"), quantidade: 2 }),
      iss({ total: d("40.00"), realizado: d("10.00"), quantidade: 1 }),
      linha({ catCodigo: "2.04.02", catNome: "INSS", catGrupoNome: "Impostos", catNatureza: "imposto", total: d("200.00"), realizado: d("200.00") }),
      linha({ catCodigo: "2.01.03", catNome: "Serviços", catGrupoNome: "Custos", catNatureza: "servico", total: d("500.00"), realizado: d("0.00") }),
      linha({ total: d("9999.00"), realizado: d("9999.00") }),
    ], "categorias");
    expect(lado.grupos.map((g) => [g.chave, g.codigo, g.nome, g.total, g.quantidade])).toEqual([
      ["2.01|Custos", "2.01", "Custos", "500.00", 1],
      ["2.04|Impostos", "2.04", "Impostos", "340.00", 4],
      ["sem", null, "Sem categoria", "9999.00", 1],
    ]);
    expect(lado.grupos[1]!.linhas.map((l) => [l.chave, l.total, l.quantidade])).toEqual([["2.04.02|INSS", "200.00", 1], ["2.04.01|ISS", "140.00", 3]]);
    expect(lado.grupos[2]!.linhas).toEqual([{ chave: "sem", codigo: null, nome: "Sem categoria", natureza: null, total: "9999.00", quantidade: 1 }]);
    expect([lado.total, lado.quantidade, lado.realizado, lado.emAberto]).toEqual(["10839.00", 6, "10309.00", "530.00"]);
  });

  it("por fornecedor: o fornecedor é o grupo, a categoria é a linha, e Sem fornecedor fecha a lista mesmo com o maior total", () => {
    const lado = montarLado([
      iss({ dimId: "f1", dimNome: "Beta", total: d("10.00") }),
      iss({ dimId: "f2", dimNome: "Alfa", total: d("30.00") }),
      iss({ dimId: null, total: d("900.00") }),
      linha({ dimId: "f2", total: d("5.00") }),
    ], "fornecedor");
    expect(lado.grupos.map((g) => [g.chave, g.nome, g.total])).toEqual([["f2", "Alfa", "35.00"], ["f1", "Beta", "10.00"], ["sem", "Sem fornecedor", "900.00"]]);
    expect(lado.grupos[0]!.linhas.map((l) => l.chave)).toEqual(["2.04.01|ISS", "sem"]);
    expect(montarLado([iss({ dimId: null })], "cliente").grupos[0]!.nome).toBe("Sem cliente");
    expect(montarLado([iss({ dimId: null })], "projeto").grupos[0]!.nome).toBe("Sem projeto");
  });

  it("desempata o mesmo total pelo nome, em português", () => {
    const lado = montarLado([iss({ dimId: "f1", dimNome: "Zé" }), iss({ dimId: "f2", dimNome: "Ágata" }), iss({ dimId: "f3", dimNome: "Bruna" })], "cliente");
    expect(lado.grupos.map((g) => g.nome)).toEqual(["Ágata", "Bruna", "Zé"]);
  });

  it("um lado sem movimento é um lado zerado, não nulo", () => {
    expect(montarLado([], "categorias")).toEqual({ total: "0.00", quantidade: 0, realizado: "0.00", emAberto: "0.00", grupos: [] });
  });
});

describe("plano de contas", () => {
  it("categoria ativa sem movimento vem zerada; a inativa só com movimento; a mesma categoria das duas empresas soma junta", () => {
    const plano = montarPlanoDoLado(
      [iss({ total: d("150.00"), quantidade: 3 }), iss({ total: d("50.00") })],
      [
        cadastro({}),
        cadastro({ empresa: "waze" }),
        cadastro({ codigo: "2.04.02", nome: "INSS" }),
        cadastro({ codigo: "2.04.09", nome: "Antiga", ativa: false }),
        cadastro({ codigo: "2.05.01", nome: "Inativa sem movimento", grupoCodigo: "2.05", ativa: false }),
        cadastro({ codigo: "1.01.01", nome: "Receita", tipo: "receita", natureza: "receita", grupoCodigo: "1.01", grupoNome: "Receitas" }),
      ],
      "despesa",
    );
    expect(plano.grupos.map((g) => [g.codigo, g.total, g.quantidade, g.categorias.map((c) => [c.codigo, c.total, c.quantidade])])).toEqual([
      ["2.04", "200.00", 4, [["2.04.01", "200.00", 4], ["2.04.02", "0.00", 0]]],
    ]);
    const comMovimento = montarPlanoDoLado([linha({ catCodigo: "2.05.01", catNome: "Inativa com movimento", catGrupoNome: "Impostos", total: d("1.00") })], [cadastro({ codigo: "2.05.01", nome: "Inativa com movimento", grupoCodigo: "2.05", ativa: false })], "despesa");
    expect(comMovimento.grupos[0]!.categorias.map((c) => [c.codigo, c.total])).toEqual([["2.05.01", "1.00"]]);
  });

  it("ordena os grupos e as categorias pelo código, número a número, e deixa o movimento sem categoria no fim", () => {
    const plano = montarPlanoDoLado(
      [linha({ total: d("7.00") })],
      [cadastro({ codigo: "2.10.01", nome: "Dez", grupoCodigo: "2.10", grupoNome: "G10" }), cadastro({ codigo: "2.04.01", nome: "Quatro", grupoCodigo: "2.04", grupoNome: "G4" }), cadastro({ codigo: "2.04.10", nome: "Quatro dez", grupoCodigo: "2.04", grupoNome: "G4" }), cadastro({ codigo: "2.04.02", nome: "Quatro dois", grupoCodigo: "2.04", grupoNome: "G4" })],
      "despesa",
    );
    expect(plano.grupos.map((g) => g.codigo)).toEqual(["2.04", "2.10", null]);
    expect(plano.grupos[0]!.categorias.map((c) => c.codigo)).toEqual(["2.04.01", "2.04.02", "2.04.10"]);
    expect(plano.grupos[2]).toMatchObject({ nome: "Sem categoria", total: "7.00", categorias: [{ codigo: null, nome: "Sem categoria", total: "7.00", quantidade: 1 }] });
    expect(plano.total).toBe("7.00");
  });

  it("compara códigos nível a nível", () => {
    expect(["2.10.01", "2.04.01", "2.04.10", "2.04.02"].sort(compararCodigos)).toEqual(["2.04.01", "2.04.02", "2.04.10", "2.10.01"]);
  });
});

describe("resultado e resumo", () => {
  const linhas = [
    iss({ total: d("100.00"), realizado: d("100.00") }),
    linha({ catCodigo: "2.01.03", catNome: "Serviços", catGrupoNome: "Custos", catNatureza: "servico", total: d("300.00"), realizado: d("100.00") }),
    linha({ lado: "entrada", catCodigo: "1.01.01", catNome: "Gestão", catGrupoNome: "Receitas", catNatureza: "receita", total: d("1000.00"), realizado: d("1000.00") }),
  ];

  it("os dois lados fecham o saldo, e o plano tem os mesmos lados; cada resultado passa pelo contrato", () => {
    const parametros = parametrosDoRelatorio(definicao({ modelo: "categorias" }), HOJE);
    const resultado = resultadoDoRelatorioSchema.parse(montarResultado(parametros, linhas, [cadastro({ codigo: "2.04.07", nome: "Zerada" })]));
    expect([resultado.entradas?.total, resultado.saidas?.total, resultado.saldo]).toEqual(["1000.00", "400.00", "600.00"]);
    expect([resultado.saidas?.realizado, resultado.saidas?.emAberto]).toEqual(["200.00", "200.00"]);
    expect(resultado.plano.saidas?.grupos.flatMap((g) => g.categorias.map((c) => c.codigo))).toEqual(["2.01.03", "2.04.01", "2.04.07"]);
    expect(resultado.plano.entradas?.total).toBe("1000.00");
    expect([resultado.modelo, resultado.base, resultado.agrupamento, resultado.janela, resultado.saidasPeloVencimento]).toEqual(["categorias", "realizado", "categorias", null, false]);
  });

  it("o lado que o modelo não usa vem nulo, e sem os dois lados não há saldo", () => {
    const fornecedor = montarResultado(parametrosDoRelatorio(definicao({ modelo: "fornecedor" }), HOJE), linhas, []);
    expect([fornecedor.entradas, fornecedor.saldo, fornecedor.plano.entradas]).toEqual([null, null, null]);
    expect(fornecedor.saidas?.total).toBe("400.00");
    expect(resultadoDoRelatorioSchema.safeParse(fornecedor).success).toBe(true);
  });

  it("o resumo: totais por lado, saldo e a maior categoria somando a mesma categoria em todos os grupos", () => {
    const resultado = montarResultado(parametrosDoRelatorio(definicao({ modelo: "fornecedor", filtros: { agrupamento: "fornecedor" } }), HOJE), [
      iss({ dimId: "f1", dimNome: "A", total: d("60.00") }),
      iss({ dimId: "f2", dimNome: "B", total: d("60.00") }),
      linha({ dimId: "f1", catCodigo: "2.01.03", catNome: "Serviços", catGrupoNome: "Custos", total: d("100.00") }),
    ], []);
    const resumo = resumoDoRelatorioSchema.parse(resumoDoResultado(resultado));
    expect(resumo.saidas).toEqual({ total: "220.00", quantidade: 3, maiorCategoria: { nome: "ISS", total: "120.00", percentual: "54.5" } });
    expect([resumo.entradas, resumo.saldo, resumo.tipo, resumo.base]).toEqual([null, null, "saida", "realizado"]);
    const vazio = resumoDoResultado(montarResultado(parametrosDoRelatorio(definicao({ modelo: "categorias" }), HOJE), [], []));
    expect(vazio.entradas).toEqual({ total: "0.00", quantidade: 0, maiorCategoria: null });
    expect(vazio.saldo).toBe("0.00");
  });

  it("percentual com uma casa, arredondado para cima na metade, e zero sobre total zero", () => {
    expect([percentualDe(d("1"), d("8")), percentualDe(d("1"), d("3")), percentualDe(d("5"), d("0"))]).toEqual(["12.5", "33.3", "0.0"]);
  });
});

describe("lançamentos da linha e opções", () => {
  it("monta o código do lançamento, o valor ao centavo e traz o total e a soma de todos (a lista pode parar no teto)", () => {
    const base = { empresa: "plugga" as const, descricao: "x", favorecido: "Fulano", situacao: "realizada" as const, dia: "2026-11-02", vencimento: "2026-11-01", liquidadoEm: "2026-11-02" };
    const lista = montarLancamentosDaLinha([
      { ...base, id: "a", tipo: "saida", numero: 412, valor: d("10.5"), total: 700, soma: d("12345.67") },
      { ...base, id: "b", tipo: "entrada", numero: 2081, valor: d("1"), total: 700, soma: d("12345.67") },
    ]);
    expect(lista.itens.map((i) => [i.codigo, i.valor])).toEqual([["CP-0412", "10.50"], ["CR-2081", "1.00"]]);
    expect([lista.total, lista.soma]).toEqual([700, "12345.67"]);
    expect(montarLancamentosDaLinha([])).toEqual({ itens: [], total: 0, soma: "0.00" });
  });

  it("as opções: plano por código (as duas empresas lado a lado), listas sem empresa para fornecedor e cliente e com empresa para projeto e conta", () => {
    const opcoes = montarOpcoes({
      plano: [cadastro({ codigo: "2.10.01", nome: "B" }), cadastro({ codigo: "2.04.01", empresa: "waze" }), cadastro({ codigo: "2.04.01" })],
      fornecedores: [{ id: "f", nome: "F", empresa: null, total: 3 }],
      clientes: [],
      projetos: [{ id: "p", nome: "P", empresa: "waze", total: 1 }],
      contas: [{ id: "c", nome: "C", empresa: "plugga", total: 1 }],
    });
    expect(opcoes.plano.map((o) => [o.codigo, o.empresa])).toEqual([["2.04.01", "plugga"], ["2.04.01", "waze"], ["2.10.01", "plugga"]]);
    expect(opcoes.plano[0]).toMatchObject({ grupo: { codigo: "2.04", nome: "Impostos" }, ativa: true });
    expect([opcoes.fornecedores, opcoes.clientes]).toEqual([{ itens: [{ id: "f", nome: "F" }], total: 3 }, { itens: [], total: 0 }]);
    expect([opcoes.projetos.itens, opcoes.contas.itens]).toEqual([[{ id: "p", nome: "P", empresa: "waze" }], [{ id: "c", nome: "C", empresa: "plugga" }]]);
    expect(montarListaDeOpcoes([])).toEqual({ itens: [], total: 0 });
  });
});

describe("a miniatura no resumo do card (Entrega 7)", () => {
  const resultadoDe = (modelo: DefinicaoDoRelatorio["modelo"], linhas: LinhaDoMotor[], filtros: DefinicaoDoRelatorio["filtros"] = {}) =>
    montarResultado(parametrosDoRelatorio(definicao({ modelo, filtros, periodo: { de: "2026-11-01", ate: "2026-11-30" } }), HOJE), linhas, []);

  it("o resumo leva a miniatura do modelo, calculada do mesmo resultado, e passa pelo contrato do resumo", () => {
    const resumo = resumoDoResultado(resultadoDe("categorias", [
      linha({ lado: "entrada", catCodigo: "1.01.01", catNome: "Venda", catGrupoNome: "Receitas", total: d("300.00"), realizado: d("300.00") }),
      iss({ total: d("100.00") }),
    ]));
    expect(resumoDoRelatorioSchema.safeParse(resumo).success).toBe(true);
    expect(resumo.miniatura).toEqual({
      modelo: "categorias",
      entradas: { total: "300.00", partes: [{ nome: "Receitas", total: "300.00", percentual: "100.0", outros: false }] },
      saidas: { total: "100.00", partes: [{ nome: "Impostos", total: "100.00", percentual: "100.0", outros: false }] },
    });
    // O resumo continua trazendo o mesmo de antes, ao lado da miniatura.
    expect(resumo.saldo).toBe("200.00");
    expect(resumo.entradas?.maiorCategoria).toEqual({ nome: "Venda", total: "300.00", percentual: "100.0" });
  });

  it("o anel de Impostos é por categoria, e o modelo sem movimento tem miniatura vazia, não erro", () => {
    const impostos = resumoDoResultado(resultadoDe("impostos", [iss({ total: d("60.00") }), linha({ catCodigo: "2.04.02", catNome: "ICMS", catGrupoNome: "Impostos", catNatureza: "imposto", total: d("40.00"), realizado: d("40.00") })]));
    expect(impostos.miniatura).toMatchObject({ modelo: "impostos", lado: { total: "100.00", partes: [{ nome: "ISS", percentual: "60.0" }, { nome: "ICMS", percentual: "40.0" }] } });
    expect(resumoDoResultado(resultadoDe("fornecedor", [])).miniatura).toEqual({ modelo: "fornecedor", lado: { total: "0.00", partes: [] } });
    expect(resumoDoResultado(resultadoDe("abertas", [])).miniatura).toEqual({ modelo: "abertas", faixas: [] });
  });
});

describe("a série por semana da aba Entradas (Entrega 7)", () => {
  const parametros = (periodo: { de: string; ate: string }, filtros: DefinicaoDoRelatorio["filtros"] = {}) =>
    parametrosDoRelatorio(definicao({ modelo: "categorias", filtros: { base: "vencimento", ...filtros }, periodo }), HOJE);
  const soma = (lado: "entrada" | "saida", dimChave: string, total: string) => linha({ lado, dimChave, total: d(total) });

  it("dezembro de 2026 dá as cinco semanas ISO cortadas pelo período (1 a 6, 7 a 13, 14 a 20, 21 a 27, 28 a 31), as vazias com zero", () => {
    const { parametros: p, janela } = parametrosDaSerie(parametros({ de: "2026-12-01", ate: "2026-12-31" }));
    expect(janela).toBe("semana");
    expect([p.agrupamento, p.janela]).toEqual(["periodo", "semana"]);
    const serie = montarSerie(p, janela, [soma("entrada", "2026-11-30", "52000.00"), soma("entrada", "2026-12-07", "68000.00"), soma("entrada", "2026-12-28", "137000.50"), soma("saida", "2026-12-07", "10.25")]);
    expect(serie.pontos.map((x) => [x.rotulo, x.inicio, x.fim])).toEqual([
      ["1 a 6", "2026-12-01", "2026-12-06"], ["7 a 13", "2026-12-07", "2026-12-13"], ["14 a 20", "2026-12-14", "2026-12-20"], ["21 a 27", "2026-12-21", "2026-12-27"], ["28 a 31", "2026-12-28", "2026-12-31"],
    ]);
    expect(serie.pontos.map((x) => x.entradas)).toEqual(["52000.00", "68000.00", "0.00", "0.00", "137000.50"]);
    expect(serie.pontos.map((x) => x.saidas)).toEqual(["0.00", "10.25", "0.00", "0.00", "0.00"]);
    expect(serie.janela).toBe("semana");
    expect(serie.hoje).toBe(HOJE);
  });

  it("a semana que atravessa o mês leva o mês no rótulo, e o primeiro e o último dia são cortados", () => {
    const { parametros: p, janela } = parametrosDaSerie(parametros({ de: "2026-11-15", ate: "2026-12-10" }));
    expect(montarSerie(p, janela, []).pontos.map((x) => x.rotulo)).toEqual(["15", "16 a 22", "23 a 29", "30/11 a 6/12", "7 a 10"]);
    expect(rotuloDaSemana("2026-12-28", "2027-01-03")).toBe("28/12 a 3/1");
    expect(rotuloDaSemana("2026-12-05", "2026-12-05")).toBe("5");
  });

  it("período longo (mais de 14 semanas) e a base Competência trocam as semanas pelos meses; o ano que muda aparece no rótulo", () => {
    expect(janelaDaSerie("vencimento", { de: "2026-01-01", ate: "2026-03-31" })).toBe("semana");
    expect(janelaDaSerie("vencimento", { de: "2026-01-01", ate: "2026-12-31" })).toBe("mes");
    expect(janelaDaSerie("competencia", { de: "2026-12-01", ate: "2026-12-31" })).toBe("mes");
    const ano = parametrosDaSerie(parametros({ de: "2026-01-01", ate: "2026-12-31" }));
    const pontosDoAno = montarSerie(ano.parametros, ano.janela, [soma("saida", "2026-03-01", "9.00")]).pontos;
    expect(pontosDoAno.map((x) => x.rotulo)).toEqual(["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"]);
    expect(pontosDoAno[2]).toMatchObject({ chave: "2026-03-01", inicio: "2026-03-01", fim: "2026-03-31", saidas: "9.00" });
    const virada = parametrosDaSerie(parametros({ de: "2026-09-10", ate: "2027-02-10" }));
    const pontosDaVirada = montarSerie(virada.parametros, virada.janela, []).pontos;
    expect(pontosDaVirada.map((x) => x.rotulo)).toEqual(["set/26", "out/26", "nov/26", "dez/26", "jan/27", "fev/27"]);
    expect([pontosDaVirada[0]?.inicio, pontosDaVirada[0]?.fim, pontosDaVirada[5]?.inicio, pontosDaVirada[5]?.fim]).toEqual(["2026-09-10", "2026-09-30", "2027-02-01", "2027-02-10"]);
  });

  it("na Competência só entram os meses cujo primeiro dia cai no período, e o período sem mês inteiro não tem janelas", () => {
    const { parametros: p, janela } = parametrosDaSerie(parametros({ de: "2026-11-15", ate: "2027-01-20" }, { base: "competencia" }));
    expect(montarSerie(p, janela, []).pontos.map((x) => x.rotulo)).toEqual(["dez/26", "jan/27"]);
    const vazio = parametrosDaSerie(parametros({ de: "2026-12-02", ate: "2026-12-20" }, { base: "competencia" }));
    expect(montarSerie(vazio.parametros, vazio.janela, []).pontos).toEqual([]);
  });

  it("o lado que o relatório não lê vem nulo na série, e os dois lados somam as linhas da mesma janela", () => {
    const so = parametrosDaSerie(parametros({ de: "2026-12-01", ate: "2026-12-06" }, { tipo: "saida" }));
    expect(montarSerie(so.parametros, so.janela, [soma("saida", "2026-11-30", "5.00"), soma("saida", "2026-11-30", "7.50")]).pontos).toEqual([
      { chave: "2026-11-30", rotulo: "1 a 6", inicio: "2026-12-01", fim: "2026-12-06", entradas: null, saidas: "12.50" },
    ]);
  });

  it("o teto de janelas vale para a série: cem anos por mês dá 422", () => {
    expect(() => parametrosDaSerie(parametros({ de: "2000-01-01", ate: "2100-12-31" }))).toThrow(NaoProcessavel);
  });
});

describe("os lançamentos do grupo inteiro (Entrega 7)", () => {
  const lancamento = (id: string, dia: string, numero: number, total: number, soma: string): LancamentoDoMotor => ({
    id, tipo: "saida", numero, empresa: "plugga", descricao: id, favorecido: null, situacao: "aberta", dia, vencimento: dia, liquidadoEm: null, valor: d("10.00"), total, soma: d(soma),
  });

  it("reúne as linhas do grupo do mais recente ao mais antigo, corta no limite e soma o total e a soma de todas", () => {
    const grupo = montarLancamentosDoGrupo([
      [lancamento("a1", "2026-12-01", 1, 2, "30.00"), lancamento("a2", "2026-12-20", 2, 2, "30.00")],
      [lancamento("b1", "2026-12-20", 7, 1, "5.50")],
      [],
    ], 2);
    expect(grupo.itens.map((i) => i.descricao)).toEqual(["b1", "a2"]);
    expect(grupo.total).toBe(3);
    expect(grupo.soma).toBe("35.50");
    expect(montarLancamentosDoGrupo([], 5)).toEqual({ itens: [], total: 0, soma: "0.00" });
  });
});
