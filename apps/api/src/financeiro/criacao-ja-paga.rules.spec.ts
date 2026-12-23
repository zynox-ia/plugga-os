import type { Acesso } from "@plugga/shared";
import { describe, expect, it } from "vitest";

import { papelNoFinanceiro, planejarCriacao } from "./financeiro.rules";

const acesso = (telas: string[], nivel: "membro" | "gerente" = "membro"): Acesso => ({ plataforma: null, departamentos: [{ departamento: "financeiro", nivel, telas }] }) as Acesso;
const GERENTE = papelNoFinanceiro(acesso(["financeiro.pagar", "financeiro.receber"], "gerente"));
const MEMBRO = papelNoFinanceiro(acesso(["financeiro.pagar", "financeiro.receber"]));
const SO_LE_RECEBER = papelNoFinanceiro({ plataforma: null, departamentos: [{ departamento: "financeiro", nivel: "leitura", telas: ["financeiro.receber"] }] } as Acesso);
const ADMIN = papelNoFinanceiro({ plataforma: "admin", departamentos: [] } as Acesso);
const CONTA = "6f1c2a3b-0000-4000-8000-000000000002";

describe("despesa que nasce paga", () => {
  it("a Gerente com o comprovante grava", () => {
    expect(planejarCriacao("saida", GERENTE, { status: "pago", temComprovante: true })).toEqual({ jaLiquidado: true });
    expect(planejarCriacao("saida", ADMIN, { status: "pago", temComprovante: true })).toEqual({ jaLiquidado: true });
  });

  it("sem o comprovante, recusa, apontando o arquivo", () => {
    expect(planejarCriacao("saida", GERENTE, { status: "pago", temComprovante: false })).toMatchObject({ codigo: "REQUISICAO_INVALIDA", campo: "arquivo" });
  });

  it("quem só opera (não aprova) recusa, com ou sem comprovante", () => {
    expect(planejarCriacao("saida", MEMBRO, { status: "pago", temComprovante: true })).toMatchObject({ codigo: "ACESSO_NEGADO" });
    expect(planejarCriacao("saida", MEMBRO, { status: "pago", temComprovante: false })).toMatchObject({ codigo: "ACESSO_NEGADO" });
  });

  it("quem não alcança as saídas recusa, mesmo gerente de outra tela", () => {
    const soReceber = papelNoFinanceiro(acesso(["financeiro.receber"], "gerente"));
    expect(planejarCriacao("saida", soReceber, { status: "pago", temComprovante: true })).toMatchObject({ codigo: "ACESSO_NEGADO" });
  });

  it("Pendente (ou sem status) não pede nada", () => {
    expect(planejarCriacao("saida", MEMBRO, { status: "pendente", temComprovante: false })).toEqual({ jaLiquidado: false });
    expect(planejarCriacao("saida", MEMBRO, { temComprovante: false })).toEqual({ jaLiquidado: false });
  });
});

describe("receita que nasce paga (recebimento total de hoje)", () => {
  it("vale para quem registra recebimento, com a conta onde entrou; o comprovante é opcional", () => {
    expect(planejarCriacao("entrada", MEMBRO, { status: "pago", temComprovante: false, contaCorrenteId: CONTA })).toEqual({ jaLiquidado: true });
    expect(planejarCriacao("entrada", GERENTE, { status: "pago", temComprovante: true, contaCorrenteId: CONTA })).toEqual({ jaLiquidado: true });
  });

  it("sem a conta, recusa apontando o banco", () => {
    expect(planejarCriacao("entrada", MEMBRO, { status: "pago", temComprovante: false })).toMatchObject({ codigo: "REQUISICAO_INVALIDA", campo: "contaCorrenteId" });
  });

  it("sem permissão para registrar recebimento (só leitura ou outra tela), recusa", () => {
    expect(planejarCriacao("entrada", SO_LE_RECEBER, { status: "pago", temComprovante: false, contaCorrenteId: CONTA })).toMatchObject({ codigo: "ACESSO_NEGADO" });
    const soPagar = papelNoFinanceiro(acesso(["financeiro.pagar"], "gerente"));
    expect(planejarCriacao("entrada", soPagar, { status: "pago", temComprovante: false, contaCorrenteId: CONTA })).toMatchObject({ codigo: "ACESSO_NEGADO" });
  });
});
