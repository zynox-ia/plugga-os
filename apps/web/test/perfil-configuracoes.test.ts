import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const perfil = readFileSync(new URL("../app/configuracoes/perfil-view.tsx", import.meta.url), "utf8");
const seguranca = readFileSync(new URL("../app/configuracoes/seguranca-da-conta-view.tsx", import.meta.url), "utf8");

test("perfil não guarda dados da pessoa no navegador e não oferece trocar o e-mail", () => {
  assert.doesNotMatch(perfil, /\b(localStorage|sessionStorage)\b/);
  assert.match(perfil, /type="email" value=\{perfil\.email\} disabled/);
  assert.doesNotMatch(perfil, /mudar\(\{ email/);
});

test("troca de senha: três campos com autocomplete certo, sem guardar a senha no navegador", () => {
  const campos = [...seguranca.matchAll(/<CampoDeSenha[\s\S]*?\/>/g)];
  assert.equal(campos.length, 3);
  assert.match(campos[0]![0], /autoComplete="current-password"/);
  assert.match(campos[1]![0], /autoComplete="new-password"/);
  assert.match(campos[2]![0], /autoComplete="new-password"/);
  for (const [campo] of campos) assert.doesNotMatch(campo, /\bdisabled\b|placeholder=/);
  assert.doesNotMatch(seguranca, /\b(localStorage|sessionStorage|console\.)/);
  assert.match(seguranca, /fetch\("\/api\/auth\/password"/);
});

test("identificação vem da sessão atual e não afirma método ou saúde não consultados", () => {
  assert.match(perfil, /if \(!usuario\) return null/);
  assert.doesNotMatch(perfil + seguranca, /Cookie seguro|Conectado agora|Ativo agora|Google Workspace SSO|Habilitado/);
});

test("perfil mantém dados pessoais e segurança reúne senha e segundo fator sem o cartão de sessão", () => {
  assert.doesNotMatch(perfil, /SegurancaView|type="password"|Dados da sessão atual/);
  assert.match(seguranca, /<SegurancaView\b/);
  assert.doesNotMatch(seguranca, /Dados da sessão atual|Métodos de Autenticação|usuario\.email/);
});
