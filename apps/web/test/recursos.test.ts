import assert from "node:assert/strict";
import { test } from "node:test";

import type { Acesso } from "@plugga/shared";

import { podeAbrirPagina } from "../app/lib/acesso-paginas.ts";

test("o Financeiro não tem portão: abre em produção para quem tem a tela, sem variável nenhuma (PLU-365)", () => {
  const admin: Acesso = { plataforma: "admin", departamentos: [] };
  const membro: Acesso = { plataforma: null, departamentos: [{ departamento: "financeiro", nivel: "membro", telas: ["financeiro.pagar"] }] };
  for (const ambiente of [{ NODE_ENV: "production" }, { NODE_ENV: "staging" }, {}, { NODE_ENV: "development" }, { NODE_ENV: "test" }]) {
    for (const caminho of ["/financeiro/lancamentos", "/financeiro/visao-geral", "/financeiro/tarefas"]) {
      assert.equal(podeAbrirPagina(admin, caminho, ambiente), true, `${JSON.stringify(ambiente)} ${caminho}`);
    }
    assert.equal(podeAbrirPagina(membro, "/financeiro/lancamentos", ambiente), true, JSON.stringify(ambiente));
    // O que continua valendo é o acesso pelas telas: quem não tem a tela não abre.
    assert.equal(podeAbrirPagina({ plataforma: null, departamentos: [] }, "/financeiro/lancamentos", ambiente), false, JSON.stringify(ambiente));
    assert.equal(podeAbrirPagina(membro, "/financeiro/relatorios", ambiente), false, JSON.stringify(ambiente));
  }
});

test("a Engenharia não tem portão: abre em produção sem variável, para quem tem a tela (PLU-365)", () => {
  const caminhos = ["/engenharia/visao-geral", "/engenharia/ordens-de-servico", "/engenharia/agenda", "/engenharia/usinas", "/engenharia/protocolos", "/engenharia/tarefas", "/engenharia/obras"];
  const admin: Acesso = { plataforma: "admin", departamentos: [] };
  const gerente: Acesso = { plataforma: null, departamentos: [{ departamento: "engenharia-obras", nivel: "gerente" }] };
  const semAcesso: Acesso = { plataforma: null, departamentos: [{ departamento: "suprimentos", nivel: "gerente" }] };
  for (const ambiente of [{ NODE_ENV: "production" }, { NODE_ENV: "staging" }, {}, { NODE_ENV: "development" }, { NODE_ENV: "test" }]) {
    for (const caminho of caminhos) {
      assert.equal(podeAbrirPagina(admin, caminho, ambiente), true, `${JSON.stringify(ambiente)} ${caminho}`);
      assert.equal(podeAbrirPagina(gerente, caminho, ambiente), true, `${JSON.stringify(ambiente)} ${caminho}`);
      assert.equal(podeAbrirPagina(semAcesso, caminho, ambiente), false, `${JSON.stringify(ambiente)} ${caminho}`);
    }
  }
});

test("Ordens de serviço abre com a tela de O.S., instalação, manutenção ou visita, inclusive em produção", () => {
  const caminho = "/engenharia/ordens-de-servico";
  const producao = { NODE_ENV: "production" };
  const com = (tela: string) => ({ plataforma: null, departamentos: [{ departamento: "engenharia-obras", nivel: "membro", telas: [tela] }] }) as Parameters<typeof podeAbrirPagina>[0];
  assert.equal(podeAbrirPagina({ plataforma: "admin", departamentos: [] }, caminho, producao), true);
  for (const tela of ["engenharia-obras.os", "engenharia-obras.instalacoes", "engenharia-obras.manutencao", "engenharia-obras.visitas"]) {
    assert.equal(podeAbrirPagina(com(tela), caminho, producao), true, tela);
  }
  assert.equal(podeAbrirPagina(com("engenharia-obras.obras"), caminho, producao), false);
  assert.equal(podeAbrirPagina({ plataforma: null, departamentos: [{ departamento: "suprimentos", nivel: "gerente" }] }, caminho, producao), false);
});
