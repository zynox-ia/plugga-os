import { Prisma } from "@prisma/client";
import {
  LIMITE_DE_LANCAMENTOS_DO_COMPLETO, LINHAS_DOS_LANCAMENTOS_POR_PAGINA, relatorioCompletoSchema,
  type PaginaDasPendencias, type PaginaDoLado, type PaginaDosLancamentos, type RelatorioCompleto,
} from "@plugga/shared";
import { describe, expect, it } from "vitest";

import { completoDeExemplo, lancamentosDeExemplo } from "./arquivos-de-teste";
import { emAbertoDoLado, vencidoDasLinhas } from "./relatorios-completo.rules";
import type { LinhaDoMotor } from "./relatorios.rules";

const paginaDe = <T extends RelatorioCompleto["paginas"][number]["tipo"]>(completo: RelatorioCompleto, tipo: T) =>
  completo.paginas.find((p) => p.tipo === tipo) as Extract<RelatorioCompleto["paginas"][number], { tipo: T }>;
const lancamentos = (completo: RelatorioCompleto) => completo.paginas.filter((p): p is PaginaDosLancamentos => p.tipo === "lancamentos");

describe("o relatório completo em páginas (Entrega 7)", () => {
  it("as páginas, na ordem: capa, resumo, entradas, saídas, o que falta e os lançamentos; o conjunto passa pelo contrato", () => {
    const completo = completoDeExemplo({ lancamentos: 5 });
    expect(relatorioCompletoSchema.safeParse(completo).success).toBe(true);
    expect(completo.paginas.map((p) => p.tipo)).toEqual(["capa", "resumo", "entradas", "saidas", "pendencias", "lancamentos"]);
    expect(completo).toMatchObject({ pagina: "apresentacao", nome: "Resultado de dezembro", hoje: "2026-12-21", geradoEm: "2026-12-21T15:00:00.000Z" });
  });

  it("a capa: o nome do modelo, o período, as empresas pelo nome curto, o autor, a base e os quatro números", () => {
    expect(paginaDe(completoDeExemplo(), "capa")).toEqual({
      tipo: "capa", titulo: "Resultado de dezembro", subtitulo: "Entradas e saídas por categoria", periodo: { de: "2026-12-01", ate: "2026-12-31" },
      empresas: "Plugga e Waze", base: "vencimento", autor: "Pessoa de teste", geradoEm: "2026-12-21T15:00:00.000Z",
      resultado: "114150.00", entradas: "412600.00", saidas: "298450.00", margem: "27.7",
    });
    expect(paginaDe(completoDeExemplo({ autor: null }), "capa").autor).toBeNull();
  });

  it("o resumo traz o fluxo com a Sobra; com um lado só, traz as fatias no lugar do fluxo", () => {
    const resumo = paginaDe(completoDeExemplo(), "resumo");
    expect(resumo.fluxo?.destinos.at(-1)).toMatchObject({ nome: "Sobra", total: "114150.00", percentual: "27.7", especie: "sobra" });
    expect(resumo.partes).toEqual([]);
    const soEntradas = paginaDe(completoDeExemplo({ lados: "entradas" }), "resumo");
    expect(soEntradas.fluxo).toBeNull();
    expect(soEntradas.resultado).toBeNull();
    expect(soEntradas.partes.map((p) => p.nome)).toEqual(["Serviços de instalação", "Gestão de contratos", "Venda de equipamentos", "Manutenção"]);
  });

  it("Entradas: recebido, a vencer e vencido somam o total; a série por semana só nas entradas; fatias, anel e os maiores", () => {
    const completo = completoDeExemplo({ lancamentos: 30 });
    const entradas = paginaDe(completo, "entradas") as PaginaDoLado;
    expect([entradas.total, entradas.realizado, entradas.aVencer, entradas.vencido]).toEqual(["412600.00", "118400.00", "231900.00", "62300.00"]);
    expect(entradas.quantidade).toBe(26);
    expect(entradas.quantidadeDePartes).toBe(4);
    expect(entradas.unidade).toBe("grupo");
    expect(entradas.serie?.janela).toBe("semana");
    expect(entradas.serie?.pontos).toHaveLength(5);
    expect(entradas.partes.map((p) => [p.nome, p.percentual])).toEqual([["Serviços de instalação", "52.0"], ["Gestão de contratos", "26.0"], ["Venda de equipamentos", "14.0"], ["Manutenção", "8.0"]]);
    const saidas = completo.paginas.find((p) => p.tipo === "saidas") as PaginaDoLado;
    expect(saidas.serie).toBeNull();
    expect([saidas.realizado, saidas.aVencer, saidas.vencido]).toEqual(["142714.00", "89562.00", "66174.00"]);
    expect(saidas.anel.map((p) => p.nome)).toEqual(["Materiais", "Equipe", "Administrativo", "Tributos"]);
  });

  it("os maiores valores: cinco, do maior para o menor, só do lado da página", () => {
    const completo = completoDeExemplo({ lancamentos: 30 });
    const entradas = paginaDe(completo, "entradas") as PaginaDoLado;
    expect(entradas.maiores).toHaveLength(5);
    expect(entradas.maiores.every((l) => l.tipo === "entrada")).toBe(true);
    const valores = entradas.maiores.map((l) => Number(l.valor));
    expect(valores).toEqual([...valores].sort((a, b) => b - a));
    const todos = lancamentosDeExemplo(30).filter((l) => l.tipo === "entrada").map((l) => l.valor.toNumber()).sort((a, b) => b - a);
    expect(valores).toEqual(todos.slice(0, 5));
    // O código do lançamento e a categoria vêm do cadastro lido, e o vencimento só quando a base é o Vencimento.
    expect(entradas.maiores[0]).toMatchObject({ codigo: expect.stringMatching(/^CR-/), categoria: "Categoria de serviços", vencimento: expect.stringMatching(/^2026-12-/) });
    const competencia = paginaDe(completoDeExemplo({ base: "competencia", lancamentos: 5 }), "entradas") as PaginaDoLado;
    expect(competencia.maiores.every((l) => l.vencimento === null)).toBe(true);
  });

  it("o vencido nunca passa do que está em aberto, e o resto do aberto é a vencer", () => {
    const lado = { total: "100.00", quantidade: 1, realizado: "40.00", emAberto: "60.00", grupos: [] };
    expect(emAbertoDoLado(lado, "25.50")).toEqual({ emAberto: "60.00", aVencer: "34.50", vencido: "25.50" });
    expect(emAbertoDoLado(lado, "80.00")).toEqual({ emAberto: "60.00", aVencer: "0.00", vencido: "60.00" });
    expect(emAbertoDoLado(lado, "0.00")).toEqual({ emAberto: "60.00", aVencer: "60.00", vencido: "0.00" });
    const linha = (lado: "entrada" | "saida", total: string) => ({ lado, total: new Prisma.Decimal(total) }) as LinhaDoMotor;
    expect(vencidoDasLinhas([linha("entrada", "1.10"), linha("entrada", "2.20"), linha("saida", "5.00")])).toEqual({ entrada: "3.30", saida: "5.00" });
    expect(vencidoDasLinhas([])).toEqual({ entrada: "0.00", saida: "0.00" });
  });

  it("o que falta receber e pagar: os maiores em aberto, sem o que já foi pago, e o fechamento fecha com o resultado", () => {
    const completo = completoDeExemplo({ lancamentos: 30 });
    const pendencias = paginaDe(completo, "pendencias") as PaginaDasPendencias;
    expect(pendencias.hoje).toBe("2026-12-21");
    expect(pendencias.aReceber).toMatchObject({ total: "294200.00", aVencer: "231900.00", vencido: "62300.00" });
    expect(pendencias.aPagar).toMatchObject({ total: "155736.00", aVencer: "89562.00", vencido: "66174.00" });
    expect(pendencias.aReceber?.itens.length).toBeLessThanOrEqual(4);
    expect(pendencias.aPagar?.itens).toHaveLength(4);
    const valores = pendencias.aPagar?.itens.map((i) => Number(i.valor)) ?? [];
    expect(valores).toEqual([...valores].sort((a, b) => b - a));
    expect(pendencias.aPagar?.itens.every((i) => i.vencimento !== null)).toBe(true);
    expect(pendencias.fechamento).toEqual({ jaRealizado: "-24314.00", aReceber: "294200.00", aPagar: "155736.00", previsto: "114150.00" });
    // O que sai: já realizado + a receber - a pagar = o resultado previsto.
    expect(Number(pendencias.fechamento?.jaRealizado) + Number(pendencias.fechamento?.aReceber) - Number(pendencias.fechamento?.aPagar)).toBeCloseTo(Number(pendencias.fechamento?.previsto), 2);
  });

  it("na base Competência o vencimento não é conhecido: os itens em aberto vão sem ele", () => {
    const pendencias = paginaDe(completoDeExemplo({ base: "competencia", lancamentos: 30 }), "pendencias") as PaginaDasPendencias;
    expect(pendencias.aPagar?.itens.length).toBeGreaterThan(0);
    expect(pendencias.aPagar?.itens.every((i) => i.vencimento === null)).toBe(true);
  });

  it("sem nada em aberto não há página do que falta; com um lado só não há fechamento", () => {
    const linha = (lado: "entrada" | "saida"): LinhaDoMotor => ({
      lado, dimId: null, dimNome: null, catCodigo: "1.01.01", catNome: "Categoria", catGrupoNome: "Grupo", catNatureza: null, total: new Prisma.Decimal("10.00"), realizado: new Prisma.Decimal("10.00"), quantidade: 1,
    });
    const pago = completoDeExemplo({ linhas: [linha("entrada"), linha("saida")], lancamentos: 2, vencido: { entrada: "0.00", saida: "0.00" } });
    expect(pago.paginas.some((p) => p.tipo === "pendencias")).toBe(false);
    const soEntradas = paginaDe(completoDeExemplo({ lados: "entradas", lancamentos: 12 }), "pendencias") as PaginaDasPendencias;
    expect(soEntradas.aPagar).toBeNull();
    expect(soEntradas.fechamento).toBeNull();
    expect(soEntradas.aReceber?.total).toBe("294200.00");
    expect(completoDeExemplo({ lados: "entradas" }).paginas.some((p) => p.tipo === "saidas")).toBe(false);
  });

  it("os lançamentos: do mais recente ao mais antigo, repartidos pelas linhas de cada formato, com a posição de cada página", () => {
    for (const pagina of ["apresentacao", "a4"] as const) {
      const porPagina = LINHAS_DOS_LANCAMENTOS_POR_PAGINA[pagina];
      const paginas = lancamentos(completoDeExemplo({ pagina, lancamentos: 40 }));
      expect(paginas).toHaveLength(Math.ceil(40 / porPagina));
      expect(paginas.every((p) => p.linhas.length <= porPagina)).toBe(true);
      expect(paginas.flatMap((p) => p.linhas)).toHaveLength(40);
      expect(paginas[0]).toMatchObject({ total: 40, de: 1, ate: porPagina, omitidos: 0, aviso: null });
      expect(paginas.at(-1)?.ate).toBe(40);
      const dias = paginas.flatMap((p) => p.linhas.map((l) => l.dia));
      expect(dias).toEqual([...dias].sort().reverse());
    }
    expect(LINHAS_DOS_LANCAMENTOS_POR_PAGINA.a4).toBeGreaterThan(LINHAS_DOS_LANCAMENTOS_POR_PAGINA.apresentacao);
  });

  it("sem lançamentos, uma página vazia; acima de 500, os mais recentes e o aviso na última página", () => {
    const vazio = lancamentos(completoDeExemplo({ lancamentos: 0 }));
    expect(vazio).toEqual([{ tipo: "lancamentos", total: 0, de: 0, ate: 0, omitidos: 0, aviso: null, linhas: [] }]);
    const muitos = lancamentos(completoDeExemplo({ pagina: "a4", lancamentos: LIMITE_DE_LANCAMENTOS_DO_COMPLETO + 100 }));
    expect(muitos.flatMap((p) => p.linhas)).toHaveLength(LIMITE_DE_LANCAMENTOS_DO_COMPLETO);
    expect(muitos[0]).toMatchObject({ total: LIMITE_DE_LANCAMENTOS_DO_COMPLETO + 100, omitidos: 100, aviso: null });
    expect(muitos.at(-1)?.aviso).toBe("Mostrando os 500 lançamentos mais recentes de 600. O CSV traz todos.");
  });

  it("acima do teto da exportação não há linhas, só o aviso e a contagem; as páginas de totais seguem", () => {
    const completo = completoDeExemplo({ semLancamentos: true });
    const [pagina] = lancamentos(completo);
    expect(lancamentos(completo)).toHaveLength(1);
    expect(pagina).toMatchObject({ total: 25000, de: 0, ate: 0, omitidos: 25000, linhas: [] });
    expect(pagina?.aviso).toMatch(/mais de 20\.000 lançamentos.*Reduza o período ou use filtros/);
    expect((paginaDe(completo, "entradas") as PaginaDoLado).maiores).toEqual([]);
    expect((paginaDe(completo, "pendencias") as PaginaDasPendencias).aPagar?.itens).toEqual([]);
    expect((paginaDe(completo, "pendencias") as PaginaDasPendencias).aPagar?.total).toBe("155736.00");
  });
});
