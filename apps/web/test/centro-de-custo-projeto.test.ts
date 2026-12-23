import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const ler = (nome: string) => readFile(new URL(`../app/components/financeiro/centro-de-custo/${nome}`, import.meta.url), "utf8");

test("no celular, o previsto no fim desce em vez de passar por cima do resultado de hoje", async () => {
  const css = await ler("aba-visao-geral.module.css");
  const celular = css.slice(css.indexOf("@media (max-width: 768px)"));
  assert.doesNotMatch(celular, /flex-wrap:\s*nowrap/);
});

test("o fechar da janela do projeto é o mesmo botão antes e depois da leitura: o foco do teclado não cai na página", async () => {
  const fonte = await ler("cabecalho-do-projeto.tsx");
  assert.equal(fonte.match(/\{fechar\}/g)?.length, 1);
  assert.equal(fonte.match(/<header/g)?.length, 1);
});
