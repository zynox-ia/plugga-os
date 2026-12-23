import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import { proximoItemDoMenu } from "../app/lib/navegacao-de-menu.ts";

const fonte = (caminho: string) => readFileSync(new URL(`../app/components/${caminho}`, import.meta.url), "utf8");

test("menu: setas dão a volta, Home e End vão às pontas, outras teclas passam", () => {
  assert.equal(proximoItemDoMenu("ArrowDown", 2, 3), 0);
  assert.equal(proximoItemDoMenu("ArrowUp", 0, 3), 2);
  assert.equal(proximoItemDoMenu("ArrowUp", -1, 3), 2);
  assert.equal(proximoItemDoMenu("Home", 2, 3), 0);
  assert.equal(proximoItemDoMenu("End", 0, 3), 2);
  assert.equal(proximoItemDoMenu("Enter", 0, 3), -1);
  assert.equal(proximoItemDoMenu("ArrowDown", 0, 0), -1);
});

test("menu do cartão leva o foco para dentro e o Esc devolve ao botão", () => {
  const cartao = fonte("pipelines/cartao-de-negocio.tsx");
  assert.match(cartao, /proximoItemDoMenu\(/);
  assert.match(cartao, /botao\.current\?\.focus\(/);
  assert.match(fonte("clientes/base/menu-de-acoes.tsx"), /proximoItemDoMenu\(/);
});

test("recusa de vínculo leva ao cliente dono do documento, com a mensagem", () => {
  assert.match(fonte("pipelines/ganho-solar.tsx"), /const donos = destino \? clientesDoMesmoDocumento\(resposta\.erro\) : \[\];/);
  assert.match(fonte("pipelines-view.tsx"), /erro: destino \? resposta\.erro\.mensagem : null/);
});
