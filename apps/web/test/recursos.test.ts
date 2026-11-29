import assert from "node:assert/strict";
import { test } from "node:test";

import type { Acesso } from "@plugga/shared";

import { podeAbrirPagina } from "../app/lib/acesso-paginas.ts";
import { engenhariaHabilitado } from "../app/lib/recursos.ts";

test("o Financeiro não tem portão: abre em produção para quem tem a tela, sem variável nenhuma (PLU-365)", () => {
  const admin: Acesso = { plataforma: "admin", departamentos: [] };
  const membro: Acesso = { plataforma: null, departamentos: [{ departamento: "financeiro", nivel: "membro", telas: ["financeiro.pagar"] }] };
  for (const ambiente of [{ NODE_ENV: "production" }, { NODE_ENV: "staging" }, {}, { NODE_ENV: "development" }, { NODE_ENV: "test" }]) {
    for (const caminho of ["/financeiro/lancamentos", "/financeiro", "/financeiro/visao-geral", "/financeiro/tarefas"]) {
      assert.equal(podeAbrirPagina(admin, caminho, ambiente), true, `${JSON.stringify(ambiente)} ${caminho}`);
    }
    assert.equal(podeAbrirPagina(membro, "/financeiro/lancamentos", ambiente), true, JSON.stringify(ambiente));
    // O que continua valendo é o acesso pelas telas: quem não tem a tela não abre.
    assert.equal(podeAbrirPagina({ plataforma: null, departamentos: [] }, "/financeiro/lancamentos", ambiente), false, JSON.stringify(ambiente));
    assert.equal(podeAbrirPagina(membro, "/financeiro/relatorios", ambiente), false, JSON.stringify(ambiente));
  }
});

test("a Engenharia tem o mesmo portão, com a variável dela (PLU-345)", () => {
  assert.equal(engenhariaHabilitado({ NODE_ENV: "development" }), true);
  assert.equal(engenhariaHabilitado({ NODE_ENV: "test" }), true);
  assert.equal(engenhariaHabilitado({}), false);
  assert.equal(engenhariaHabilitado({ NODE_ENV: "production" }), false);
  assert.equal(engenhariaHabilitado({ NODE_ENV: "production", NEXT_PUBLIC_ENGENHARIA_HABILITADO: "1" }), false);
  assert.equal(engenhariaHabilitado({ NODE_ENV: "production", NEXT_PUBLIC_ENGENHARIA_HABILITADO: "true" }), true);
});

test("Ordens de serviço: fechada com o portão desligado; aberta com a tela de O.S., instalação, manutenção ou visita", () => {
  const caminho = "/engenharia/ordens-de-servico";
  const desligado = { NODE_ENV: "production" };
  const ligado = { NODE_ENV: "development" };
  const com = (tela: string) => ({ plataforma: null, departamentos: [{ departamento: "engenharia-obras", nivel: "membro", telas: [tela] }] }) as Parameters<typeof podeAbrirPagina>[0];
  assert.equal(podeAbrirPagina({ plataforma: "admin", departamentos: [] }, caminho, desligado), false);
  assert.equal(podeAbrirPagina({ plataforma: "admin", departamentos: [] }, caminho, ligado), true);
  for (const tela of ["engenharia-obras.os", "engenharia-obras.instalacoes", "engenharia-obras.manutencao", "engenharia-obras.visitas"]) {
    assert.equal(podeAbrirPagina(com(tela), caminho, ligado), true, tela);
  }
  assert.equal(podeAbrirPagina(com("engenharia-obras.obras"), caminho, ligado), false);
  assert.equal(podeAbrirPagina({ plataforma: null, departamentos: [{ departamento: "suprimentos", nivel: "gerente" }] }, caminho, ligado), false);
});
