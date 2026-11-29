import { describe, expect, it } from "vitest";

import { NaoProcessavel } from "../common/errors/dominio";
import type { PrismaRelatoriosRepository } from "./prisma-relatorios.repository";
import { RelatoriosService } from "./relatorios.service";

/** 21/01/2036, 00h30 em Manaus (04h30 UTC): o relógio já passou da meia-noite. */
const DEPOIS_DA_MEIA_NOITE = new Date("2036-01-21T04:30:00Z");
const servico = (agora: Date) => new RelatoriosService({} as unknown as PrismaRelatoriosRepository, () => agora);

describe("o dia de referência da leitura (PLU-360)", () => {
  it("sem o hoje da ficha, vale o hoje de Manaus do relógio do Financeiro", () => {
    expect(servico(DEPOIS_DA_MEIA_NOITE).hojeDaLeitura()).toBe("2036-01-21");
    expect(servico(new Date("2036-01-21T03:59:59Z")).hojeDaLeitura()).toBe("2036-01-20");
  });

  it("aceita o hoje da ficha se for o hoje ou o dia anterior: a ficha aberta na virada da meia-noite segue no dia em que leu", () => {
    expect(servico(DEPOIS_DA_MEIA_NOITE).hojeDaLeitura("2036-01-21")).toBe("2036-01-21");
    expect(servico(DEPOIS_DA_MEIA_NOITE).hojeDaLeitura("2036-01-20")).toBe("2036-01-20");
    // Na fronteira de mês e de ano.
    expect(servico(new Date("2036-01-01T04:30:00Z")).hojeDaLeitura("2035-12-31")).toBe("2035-12-31");
  });

  it("recusa um dia mais antigo ou no futuro, para a consulta não escolher o hoje do relatório", () => {
    for (const informado of ["2036-01-19", "2035-01-21", "2036-01-22", "2099-01-01"]) {
      const erro = (() => { try { servico(DEPOIS_DA_MEIA_NOITE).hojeDaLeitura(informado); return null; } catch (e) { return e; } })();
      expect(erro, informado).toBeInstanceOf(NaoProcessavel);
      expect((erro as Error).message).toMatch(/aberto há mais de um dia/);
    }
  });
});
