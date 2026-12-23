import { describe, expect, it } from "vitest";

import type { Acesso } from "@plugga/shared";

import { diasEntre, montarCaixaDiaADia, papelNoFinanceiro, type VencimentoSomado } from "./financeiro.rules";

const HOJE = "2026-12-21";
const ATE = "2026-12-31";
const SOMAS: VencimentoSomado[] = [
  { tipo: "entrada", dia: "2026-12-05", valor: "69684.60" },
  { tipo: "saida", dia: "2026-12-04", valor: "66663.92" },
  { tipo: "entrada", dia: "2026-12-21", valor: "1000.00" },
  { tipo: "saida", dia: "2026-12-28", valor: "22400.00" },
  { tipo: "entrada", dia: "2026-12-28", valor: "96500.50" },
  { tipo: "entrada", dia: "2026-12-31", valor: "192417.40" },
];
const TOTAL_ENTRADAS = 69684.6 + 1000 + 96500.5 + 192417.4;
const TOTAL_SAIDAS = 66663.92 + 22400;

describe("caixa dia a dia", () => {
  it("tem um ponto para os vencidos, um para hoje e um por dia até o fim do mês", () => {
    const { dias } = montarCaixaDiaADia(SOMAS, { hoje: HOJE, ate: ATE, saldoHoje: "564435.23", saidas: true, entradas: true });
    expect(dias.map((d) => d.dia)).toEqual([null, ...diasEntre(HOJE, ATE)]);
    expect(dias).toHaveLength(12);
    expect(dias[0]).toMatchObject({ dia: null, entradas: "69684.60", saidas: "66663.92" });
    expect(dias[1]).toMatchObject({ dia: HOJE, entradas: "1000.00", saidas: "0.00" });
  });

  it("o saldo é o das contas hoje mais o movimento até o ponto, e o último fecha igual ao projetado", () => {
    const { dias } = montarCaixaDiaADia(SOMAS, { hoje: HOJE, ate: ATE, saldoHoje: "564435.23", saidas: true, entradas: true });
    expect(dias[0]!.saldo).toBe("567455.91");
    const projetado = (56443523 + Math.round(TOTAL_ENTRADAS * 100) - Math.round(TOTAL_SAIDAS * 100)) / 100;
    expect(dias.at(-1)!.saldo).toBe(projetado.toFixed(2));
  });

  it("sem saldo inicial nas contas, o saldo parte de zero, como o saldo projetado do resumo", () => {
    const { dias } = montarCaixaDiaADia([{ tipo: "entrada", dia: HOJE, valor: "10.00" }], { hoje: HOJE, ate: HOJE, saldoHoje: null, saidas: true, entradas: true });
    expect(dias.map((d) => d.saldo)).toEqual(["0.00", "10.00"]);
  });

  it("quem alcança só um tipo não recebe o outro nem o saldo", () => {
    const soSaidas = montarCaixaDiaADia(SOMAS, { hoje: HOJE, ate: ATE, saldoHoje: null, saidas: true, entradas: false }).dias;
    expect(soSaidas.every((d) => d.entradas === null && d.saldo === null)).toBe(true);
    expect(soSaidas[0]!.saidas).toBe("66663.92");
    const soEntradas = montarCaixaDiaADia(SOMAS, { hoje: HOJE, ate: ATE, saldoHoje: null, saidas: false, entradas: true }).dias;
    expect(soEntradas.every((d) => d.saidas === null && d.saldo === null)).toBe(true);
    expect(JSON.stringify(soEntradas)).not.toContain("66663.92");
  });

  it("no último dia do mês, só vencidos e hoje", () => {
    expect(montarCaixaDiaADia([], { hoje: ATE, ate: ATE, saldoHoje: "0.00", saidas: true, entradas: true }).dias.map((d) => d.dia)).toEqual([null, ATE]);
  });
});

describe("caixa dia a dia: quem não é administradora", () => {
  const membro = (telas: string[]): Acesso => ({ plataforma: null, departamentos: [{ departamento: "financeiro", nivel: "membro", telas }] }) as Acesso;
  const daPessoa = (acesso: Acesso) => {
    const papel = papelNoFinanceiro(acesso);
    return montarCaixaDiaADia(SOMAS, { hoje: HOJE, ate: ATE, saldoHoje: "564435.23", saidas: papel.saidas, entradas: papel.entradas }).dias;
  };

  it("com só Contas a pagar, a resposta não leva entrada nem saldo", () => {
    const dias = daPessoa(membro(["financeiro.pagar"]));
    expect(dias.every((d) => d.entradas === null && d.saldo === null)).toBe(true);
    expect(JSON.stringify(dias)).not.toContain("564435");
    expect(JSON.stringify(dias)).not.toContain("69684.60");
  });

  it("com só Conciliação (nenhum dos dois tipos), a resposta não leva valor algum", () => {
    expect(daPessoa(membro(["financeiro.conciliacao"])).every((d) => d.entradas === null && d.saidas === null && d.saldo === null)).toBe(true);
  });

  it("com os dois tipos, vem tudo", () => {
    const dias = daPessoa(membro(["financeiro.pagar", "financeiro.receber"]));
    expect(dias[0]).toMatchObject({ entradas: "69684.60", saidas: "66663.92" });
    expect(dias[0]!.saldo).not.toBeNull();
  });
});
