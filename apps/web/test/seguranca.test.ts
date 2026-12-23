import assert from "node:assert/strict";
import { test } from "node:test";

import { gruposDaPolitica } from "@plugga/shared";

import { chaveEmGrupos, forcaDaSenha, ultimaAlteracao } from "../app/lib/seguranca.ts";
import { decidirPagina } from "../app/lib/sessao-do-middleware.ts";

test("força: sem 12 caracteres é curta, mesmo com maiúscula e número", () => {
  assert.deepEqual([forcaDaSenha("Abc123").nivel, forcaDaSenha("Abc123").rotulo], [1, "Senha curta"]);
  assert.equal(forcaDaSenha("abcdefghijkl").rotulo, "Senha simples");
  assert.equal(forcaDaSenha("Abcdefghijkl").rotulo, "Senha média");
  assert.equal(forcaDaSenha("Abcdefghijk1").rotulo, "Senha forte");
  assert.equal(forcaDaSenha("Abcdefghijk1!").nivel, 4);
  assert.deepEqual(forcaDaSenha("Abcdefghijkl").requisitos.map((r) => r.ok), [true, true, false]);
});

test("última alteração mostra o ano só quando não é o atual", () => {
  const agora = new Date("2026-12-21T12:00:00Z");
  assert.equal(ultimaAlteracao("2026-10-05T12:00:00Z", agora), "Última alteração em outubro");
  assert.equal(ultimaAlteracao("2025-03-05T12:00:00Z", agora), "Última alteração em março de 2025");
  // 1º de dezembro em UTC ainda é novembro em Manaus.
  assert.equal(ultimaAlteracao("2026-12-01T02:00:00Z", agora), "Última alteração em novembro");
});

test("chave manual sai em grupos de quatro", () => assert.equal(chaveEmGrupos("JBSWY3DPEHPK3PXP"), "JBSW Y3DP EHPK 3PXP"));

test("a política alcança admin e desenvolvedor num grupo, e quem é do CRM no outro", () => {
  assert.deepEqual(gruposDaPolitica({ plataforma: "desenvolvedor", departamentos: [] }), ["administradores"]);
  assert.deepEqual(gruposDaPolitica({ plataforma: null, departamentos: [{ departamento: "crm", nivel: "gerente" }] }), ["comercial"]);
  assert.deepEqual(gruposDaPolitica({ plataforma: null, departamentos: [{ departamento: "financeiro", nivel: "membro" }] }), []);
});

test("com as duas etapas pendentes, só Configurações abre", () => {
  const usuario = { id: "11111111-1111-4111-8111-111111111111", email: "ana@example.com", name: "Ana", status: "active" as const, acesso: { plataforma: "admin" as const, departamentos: [] } };
  const leitura = (pendente: boolean) => ({ tipo: "autenticado" as const, usuario: { ...usuario, ...(pendente ? { duasEtapasPendentes: true as const } : {}) } });
  assert.deepEqual(decidirPagina("/clientes", leitura(true), () => true), { acao: "duasEtapas" });
  assert.deepEqual(decidirPagina("/configuracoes", leitura(true), () => true), { acao: "seguir" });
  assert.deepEqual(decidirPagina("/clientes", leitura(false), () => true), { acao: "seguir" });
});
