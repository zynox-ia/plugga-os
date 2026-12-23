import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  acessoSchema,
  alcancaDepartamento,
  alcancaPlataforma,
  nivelNoDepartamento,
  podeNoRecurso,
  type Acesso,
} from "../src/acesso.ts";

const ADMIN: Acesso = { plataforma: "admin", departamentos: [] };
const DESENVOLVEDOR: Acesso = { plataforma: "desenvolvedor", departamentos: [] };
const EQUIPE: Acesso = {
  plataforma: null,
  departamentos: [
    { departamento: "crm", nivel: "membro" },
    { departamento: "suprimentos", nivel: "gerente" },
  ],
};

describe("acessoSchema", () => {
  it("aceita membro e gerente em departamentos diferentes", () => {
    assert.equal(acessoSchema.safeParse(EQUIPE).success, true);
  });

  it("recusa departamentos para papel de plataforma", () => {
    const resultado = acessoSchema.safeParse({
      plataforma: "admin",
      departamentos: [{ departamento: "crm", nivel: "membro" }],
    });
    assert.equal(resultado.success, false);
  });

  it("recusa o mesmo departamento duas vezes", () => {
    const resultado = acessoSchema.safeParse({
      plataforma: null,
      departamentos: [
        { departamento: "crm", nivel: "membro" },
        { departamento: "crm", nivel: "gerente" },
      ],
    });
    assert.equal(resultado.success, false);
  });

  it("recusa departamento fora do catálogo novo", () => {
    const resultado = acessoSchema.safeParse({
      plataforma: null,
      departamentos: [{ departamento: "comercial-clientes", nivel: "membro" }],
    });
    assert.equal(resultado.success, false);
  });
});

describe("alcancaPlataforma", () => {
  it("desenvolvedor alcança o que é do admin, e o admin não alcança o desenvolvedor", () => {
    assert.equal(alcancaPlataforma(DESENVOLVEDOR, "admin"), true);
    assert.equal(alcancaPlataforma(DESENVOLVEDOR, "desenvolvedor"), true);
    assert.equal(alcancaPlataforma(ADMIN, "admin"), true);
    assert.equal(alcancaPlataforma(ADMIN, "desenvolvedor"), false);
  });

  it("equipe de departamento não alcança a plataforma", () => {
    assert.equal(alcancaPlataforma(EQUIPE, "admin"), false);
  });
});

describe("alcancaDepartamento", () => {
  it("membro opera o próprio departamento, mas não aprova", () => {
    assert.equal(alcancaDepartamento(EQUIPE, "crm"), true);
    assert.equal(alcancaDepartamento(EQUIPE, "crm", "gerente"), false);
  });

  it("gerente opera e aprova o próprio departamento", () => {
    assert.equal(alcancaDepartamento(EQUIPE, "suprimentos"), true);
    assert.equal(alcancaDepartamento(EQUIPE, "suprimentos", "gerente"), true);
  });

  it("fora dos próprios departamentos não alcança nada", () => {
    assert.equal(alcancaDepartamento(EQUIPE, "financeiro"), false);
    assert.equal(nivelNoDepartamento(EQUIPE, "financeiro"), null);
  });

  it("admin e desenvolvedor aprovam em qualquer departamento", () => {
    assert.equal(alcancaDepartamento(ADMIN, "financeiro", "gerente"), true);
    assert.equal(alcancaDepartamento(DESENVOLVEDOR, "engenharia-obras", "gerente"), true);
  });
});

describe("permissões por recurso", () => {
  const no = (entrada: object) => acessoSchema.safeParse({ plataforma: null, departamentos: [entrada] });

  it("cada nível traz o seu padrão, e a tela que não se vê não dá ação nenhuma", () => {
    const acesso = (nivel: "leitura" | "membro" | "gerente"): Acesso => ({ plataforma: null, departamentos: [{ departamento: "crm", nivel, telas: ["crm.contratos"] }] });
    assert.equal(podeNoRecurso(acesso("leitura"), "crm.contratos", "criar"), false);
    assert.equal(podeNoRecurso(acesso("membro"), "crm.contratos", "editar"), true);
    assert.equal(podeNoRecurso(acesso("membro"), "crm.contratos", "excluir"), false);
    assert.equal(podeNoRecurso(acesso("gerente"), "crm.contratos", "excluir"), true);
    assert.equal(podeNoRecurso(acesso("gerente"), "crm.clientes", "editar"), false);
    assert.equal(podeNoRecurso(acesso("gerente"), "financeiro.pagar", "editar"), false);
    assert.equal(podeNoRecurso(ADMIN, "financeiro.pagar", "editar"), true);
  });

  it("o contrato recusa recurso de outra área, ação que o recurso não tem e o que é só do gerente", () => {
    assert.equal(no({ departamento: "crm", nivel: "membro", permissoes: { "crm.contratos": ["criar"] } }).success, true);
    assert.equal(no({ departamento: "crm", nivel: "membro", permissoes: { "financeiro.pagar": ["criar"] } }).success, false);
    assert.equal(no({ departamento: "crm", nivel: "membro", permissoes: { "crm.propostas": ["excluir"] } }).success, false);
    assert.equal(no({ departamento: "crm", nivel: "membro", permissoes: { "crm.configuracao": ["criar"] } }).success, false);
    assert.equal(no({ departamento: "crm", nivel: "gerente", permissoes: { "crm.configuracao": ["criar"] } }).success, true);
  });
});
