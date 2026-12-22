import { Prisma } from "@prisma/client";
import type { DefinicaoDoRelatorio } from "@plugga/shared";
import { describe, expect, it, vi } from "vitest";

import { NaoProcessavel } from "../common/errors/dominio";
import type { PrismaRelatoriosRepository } from "./prisma-relatorios.repository";
import { RelatoriosService } from "./relatorios.service";

/** 21/01/2036, 00h30 em Manaus (04h30 UTC): o relógio já passou da meia-noite. */
const DEPOIS_DA_MEIA_NOITE = new Date("2036-01-21T04:30:00Z");
const FIXO = { de: "2036-01-01", ate: "2036-01-31" };
const servico = (agora: Date) => new RelatoriosService({} as unknown as PrismaRelatoriosRepository, () => agora);

describe("o dia de referência da leitura (PLU-360)", () => {
  it("sem o hoje da ficha, vale o hoje de Manaus do relógio do Financeiro", () => {
    expect(servico(DEPOIS_DA_MEIA_NOITE).hojeDaLeitura(FIXO)).toBe("2036-01-21");
    expect(servico(new Date("2036-01-21T03:59:59Z")).hojeDaLeitura(FIXO)).toBe("2036-01-20");
  });

  it("aceita o hoje da ficha se for o hoje ou o dia anterior: a ficha aberta na virada da meia-noite segue no dia em que leu", () => {
    expect(servico(DEPOIS_DA_MEIA_NOITE).hojeDaLeitura(FIXO, "2036-01-21")).toBe("2036-01-21");
    expect(servico(DEPOIS_DA_MEIA_NOITE).hojeDaLeitura(FIXO, "2036-01-20")).toBe("2036-01-20");
    // Na fronteira de mês e de ano.
    expect(servico(new Date("2036-01-01T04:30:00Z")).hojeDaLeitura(FIXO, "2035-12-31")).toBe("2035-12-31");
  });

  it("recusa um dia mais antigo ou no futuro, para a consulta não escolher o hoje do relatório", () => {
    for (const informado of ["2036-01-19", "2035-01-21", "2036-01-22", "2099-01-01"]) {
      const erro = (() => { try { servico(DEPOIS_DA_MEIA_NOITE).hojeDaLeitura(FIXO, informado); return null; } catch (e) { return e; } })();
      expect(erro, informado).toBeInstanceOf(NaoProcessavel);
      expect((erro as Error).message).toMatch(/aberto há mais de um dia/);
    }
  });
  it("com um atalho no período, o hoje da ficha é ignorado: o período se resolve contra o hoje real", () => {
    expect(servico(DEPOIS_DA_MEIA_NOITE).hojeDaLeitura({ atalho: "mes" }, "2036-01-20")).toBe("2036-01-21");
    // Nem um dia que a consulta não poderia escolher derruba a leitura: o atalho não usa o hoje informado.
    expect(servico(DEPOIS_DA_MEIA_NOITE).hojeDaLeitura({ atalho: "ano" }, "2099-01-01")).toBe("2036-01-21");
  });
});

/** 01/12/2035, 00h30 em Manaus (04h30 UTC): o primeiro dia do mês, com a ficha aberta ontem (30/11). */
const PRIMEIRO_DE_DEZEMBRO = new Date("2035-12-01T04:30:00Z");

describe("os dois relógios da leitura no dia 1º (PLU-360)", () => {
  const leitor = () => {
    const resultado = vi.fn().mockResolvedValue({ linhas: [], cadastro: [] });
    const lancamentos = vi.fn().mockResolvedValue([]);
    const repositorio = { resultado, lancamentos } as unknown as PrismaRelatoriosRepository;
    return { servico: new RelatoriosService(repositorio, () => PRIMEIRO_DE_DEZEMBRO), resultado, lancamentos };
  };
  const definicao = (periodo: DefinicaoDoRelatorio["periodo"]): DefinicaoDoRelatorio => ({ modelo: "abertas", filtros: {}, periodo });

  it("atalho \"mes\" com o hoje de ontem: o período é dezembro (o mês de hoje), e a situação e o atraso são do hoje real", () => {
    const { servico } = leitor();
    const parametros = servico.parametrosDaLeitura(definicao({ atalho: "mes" }), "2035-11-30");
    expect(parametros.periodo).toEqual({ de: "2035-12-01", ate: "2035-12-31" });
    expect(parametros.hoje).toBe("2035-12-01");
    expect(parametros.inicioDeHoje).toEqual(new Date("2035-12-01T04:00:00Z"));
    // E igual à leitura sem o hoje da ficha.
    expect(servico.parametrosDaLeitura(definicao({ atalho: "mes" }))).toEqual(parametros);
  });

  it("os outros atalhos também seguem o hoje real, com o hoje de ontem informado", () => {
    const { servico } = leitor();
    expect(servico.parametrosDaLeitura(definicao({ atalho: "anterior" }), "2035-11-30").periodo).toEqual({ de: "2035-11-01", ate: "2035-11-30" });
    expect(servico.parametrosDaLeitura(definicao({ atalho: "trimestre" }), "2035-11-30").periodo).toEqual({ de: "2035-10-01", ate: "2035-12-31" });
    expect(servico.parametrosDaLeitura(definicao({ atalho: "ano" }), "2035-11-30").periodo).toEqual({ de: "2035-01-01", ate: "2035-12-31" });
  });

  it("com as datas fixas do resultado, o hoje de ontem vale só para a situação e o atraso: o período segue em novembro", () => {
    const { servico } = leitor();
    const parametros = servico.parametrosDaLeitura(definicao({ de: "2035-11-01", ate: "2035-11-30" }), "2035-11-30");
    expect(parametros.periodo).toEqual({ de: "2035-11-01", ate: "2035-11-30" });
    expect(parametros.hoje).toBe("2035-11-30");
    expect(parametros.inicioDeHoje).toEqual(new Date("2035-11-30T04:00:00Z"));
  });

  it("o resultado e o detalhamento levam os mesmos parâmetros ao banco", async () => {
    const { servico, resultado, lancamentos } = leitor();
    await servico.resultado(definicao({ atalho: "mes" }), "2035-11-30");
    expect(resultado).toHaveBeenCalledWith(expect.objectContaining({ periodo: { de: "2035-12-01", ate: "2035-12-31" }, hoje: "2035-12-01" }));
    await servico.lancamentosDaLinha({ definicao: definicao({ de: "2035-11-01", ate: "2035-11-30" }), lado: "saida", chaveDoGrupo: "g", chaveDaLinha: "l" } as never, "2035-11-30");
    expect(lancamentos).toHaveBeenCalledWith(expect.objectContaining({ periodo: { de: "2035-11-01", ate: "2035-11-30" }, hoje: "2035-11-30" }), "g", "l");
  });
});

describe("a série e os lançamentos do grupo inteiro (Entrega 7)", () => {
  const somasDe = (linhas: unknown[] = []) => vi.fn().mockResolvedValue(linhas);
  const montar = (sobre: Record<string, unknown>) => {
    const repositorio = { somas: somasDe(), lancamentosDasLinhas: vi.fn().mockResolvedValue([]), lancamentos: vi.fn(), ...sobre };
    return { servico: new RelatoriosService(repositorio as unknown as PrismaRelatoriosRepository, () => PRIMEIRO_DE_DEZEMBRO), repositorio };
  };
  const definicao = (periodo: DefinicaoDoRelatorio["periodo"], filtros: DefinicaoDoRelatorio["filtros"] = {}): DefinicaoDoRelatorio => ({ modelo: "categorias", filtros, periodo });
  const soma = (sobre: Record<string, unknown>) => ({ lado: "entrada", dimId: null, dimNome: null, dimChave: null, catCodigo: null, catNome: null, catGrupoNome: null, catNatureza: null, total: new Prisma.Decimal("0"), realizado: new Prisma.Decimal("0"), quantidade: 1, ...sobre });

  it("a série lê as somas agrupadas por semana, com a mesma base e os mesmos lados do resultado, e devolve todas as janelas do período", async () => {
    const { servico, repositorio } = montar({ somas: somasDe([soma({ dimChave: "2035-11-26", total: new Prisma.Decimal("10.50") }), soma({ lado: "saida", dimChave: "2035-12-03", total: new Prisma.Decimal("4.00") })]) });
    const serie = await servico.serie(definicao({ de: "2035-12-01", ate: "2035-12-31" }, { base: "vencimento" }));
    expect(repositorio.somas).toHaveBeenCalledWith(expect.objectContaining({ agrupamento: "periodo", janela: "semana", base: "vencimento", lados: ["entrada", "saida"] }));
    expect(serie.janela).toBe("semana");
    expect(serie.hoje).toBe("2035-12-01");
    expect(serie.pontos.map((p) => [p.rotulo, p.entradas, p.saidas])).toEqual([
      ["1 a 2", "10.50", "0.00"], ["3 a 9", "0.00", "4.00"], ["10 a 16", "0.00", "0.00"], ["17 a 23", "0.00", "0.00"], ["24 a 30", "0.00", "0.00"], ["31", "0.00", "0.00"],
    ]);
  });

  it("a série com atalho de período usa o hoje real, e o hoje da ficha só vale com datas fixas (como o resultado)", async () => {
    const { servico } = montar({});
    expect((await servico.serie(definicao({ atalho: "mes" }), "2035-11-30")).periodo).toEqual({ de: "2035-12-01", ate: "2035-12-31" });
    await expect(servico.serie(definicao({ de: "2035-11-01", ate: "2035-11-30" }), "2035-11-29")).rejects.toThrow(/aberto há mais de um dia/);
  });

  it("a série não vai ao banco quando o período não tem mês inteiro na Competência nem quando o filtro exclui os dois lados", async () => {
    const { servico, repositorio } = montar({});
    const cliente = "11111111-1111-4111-8111-111111111111";
    expect((await servico.serie(definicao({ de: "2035-12-02", ate: "2035-12-20" }, { base: "competencia" }))).pontos).toEqual([]);
    const nenhum = await servico.serie(definicao({ de: "2035-12-01", ate: "2035-12-06" }, { cliente: [cliente], fornecedor: [cliente] }));
    expect(nenhum.pontos.every((p) => p.entradas === null && p.saidas === null)).toBe(true);
    expect(repositorio.somas).not.toHaveBeenCalled();
  });

  const consulta = (extra: Record<string, unknown> = {}) => ({ definicao: definicao({ de: "2035-12-01", ate: "2035-12-31" }), lado: "saida", chaveDoGrupo: "2.01|Materiais", ...extra }) as never;
  const doMotor = (id: string, dia: string, numero: number, total: number) => ({
    id: `00000000-0000-4000-8000-00000000000${id === "a" ? 1 : id === "b" ? 2 : 3}`, tipo: "saida", numero, empresa: "plugga", descricao: id, favorecido: null, situacao: "aberta", dia, vencimento: dia, liquidadoEm: null, valor: new Prisma.Decimal("1.00"), total, soma: new Prisma.Decimal("9.00"),
  });

  it("sem a chave da linha, os lançamentos do grupo inteiro vêm das linhas dele, do mais recente ao mais antigo, com o limite", async () => {
    const linhas = [
      soma({ lado: "saida", catCodigo: "2.01.01", catNome: "Cabos", catGrupoNome: "Materiais", total: new Prisma.Decimal("5.00") }),
      soma({ lado: "saida", catCodigo: "2.01.02", catNome: "Inversores", catGrupoNome: "Materiais", total: new Prisma.Decimal("4.00") }),
    ];
    const { servico, repositorio } = montar({
      somas: somasDe(linhas),
      lancamentosDasLinhas: vi.fn().mockResolvedValue([[doMotor("a", "2035-12-03", 1, 1)], [doMotor("b", "2035-12-20", 2, 1), doMotor("c", "2035-12-10", 3, 1)]]),
    });
    const resposta = await servico.lancamentosDaLinha(consulta({ limite: 2 }));
    expect(repositorio.somas).toHaveBeenCalledWith(expect.objectContaining({ lados: ["saida"] }));
    expect(repositorio.lancamentosDasLinhas).toHaveBeenCalledWith(expect.objectContaining({ lados: ["saida"] }), "2.01|Materiais", ["2.01.01|Cabos", "2.01.02|Inversores"]);
    expect(repositorio.lancamentos).not.toHaveBeenCalled();
    expect(resposta.itens.map((i) => i.descricao)).toEqual(["b", "c"]);
    expect(resposta.total).toBe(2);
    expect(resposta.soma).toBe("18.00");
  });

  it("grupo que o resultado não tem, ou lado que o relatório não lê, vem vazio sem ir ao banco pelas linhas", async () => {
    const { servico, repositorio } = montar({ somas: somasDe([soma({ lado: "saida", catCodigo: "2.01.01", catNome: "Cabos", catGrupoNome: "Materiais" })]) });
    expect(await servico.lancamentosDaLinha(consulta({ chaveDoGrupo: "9.99|Outro" }))).toEqual({ itens: [], total: 0, soma: "0.00" });
    const soEntradas = { definicao: definicao({ de: "2035-12-01", ate: "2035-12-31" }, { tipo: "entrada" }), lado: "saida", chaveDoGrupo: "x" } as never;
    expect(await servico.lancamentosDaLinha(soEntradas)).toEqual({ itens: [], total: 0, soma: "0.00" });
    expect(repositorio.lancamentosDasLinhas).not.toHaveBeenCalled();
  });
});
