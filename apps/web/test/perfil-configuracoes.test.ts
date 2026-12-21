import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const perfil = readFileSync(new URL("../app/configuracoes/perfil-view.tsx", import.meta.url), "utf8");
const seguranca = readFileSync(new URL("../app/configuracoes/seguranca-senha.tsx", import.meta.url), "utf8");

test("perfil não guarda dados da pessoa no navegador e não oferece trocar o e-mail", () => {
  assert.doesNotMatch(perfil, /\b(localStorage|sessionStorage)\b/);
  assert.match(perfil, /type="email" value=\{perfil\.email\} disabled/);
  assert.doesNotMatch(perfil, /mudar\(\{ email/);
});

test("troca de senha: três campos com autocomplete certo, sem guardar a senha no navegador", () => {
  const campos = [...seguranca.matchAll(/<CampoDeSenha[\s\S]*?\/>/g)].map(([campo]) => campo);
  assert.equal(campos.length, 3);
  assert.match(campos[0]!, /autoComplete="current-password"/);
  assert.match(campos[1]!, /autoComplete="new-password"/);
  assert.match(campos[2]!, /autoComplete="new-password"/);
  assert.doesNotMatch(seguranca, /\b(localStorage|sessionStorage|console\.)/);
});

test("perfil não mistura senha nem segundo fator", () => {
  assert.doesNotMatch(perfil, /type="password"|mfaRequest|CampoDeSenha/);
});
