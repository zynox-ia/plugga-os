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
