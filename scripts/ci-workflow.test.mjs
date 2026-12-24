// A CI é dividida em jobs paralelos. Estes testes cobram o que não pode se
// perder na divisão: o job final depende de todos, e nenhuma suíte sai da CI.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const ler = (caminho) => readFileSync(new URL(`../${caminho}`, import.meta.url), "utf8").replace(/\r\n/g, "\n");
const ci = ler(".github/workflows/ci.yml");
const jobs = ci.slice(ci.indexOf("\njobs:\n"));
const ids = [...jobs.matchAll(/^ {2}([\w-]+):$/gm)].map((m) => m[1]);

const final = jobs.slice(jobs.indexOf("\n  quality:\n"));

test("o workflow se chama CI, como o deploy.yml espera", () => {
  assert.match(ci, /^name: CI$/m);
  assert.match(ler(".github/workflows/deploy.yml"), /workflows: \["?CI"?\]/);
});

test("o job final depende de todos os outros e exige sucesso de cada um", () => {
  assert.ok(ids.includes("quality") && ids.length > 1, `jobs encontrados: ${ids.join(", ")}`);
  const needs = [...final.slice(final.indexOf("needs:")).split("runs-on:")[0].matchAll(/^ {6}- ([\w-]+)$/gm)].map((m) => m[1]);
  assert.deepEqual([...needs].sort(), ids.filter((id) => id !== "quality").sort());
  assert.match(final, /name: Lint, typecheck, test and build\n {4}if: always\(\)/);
  assert.match(final, /\.result == "success"\] \| all/);
});

test("nada é tolerado nem pulado em silêncio", () => {
  assert.doesNotMatch(ci, /continue-on-error/);
  // O único `if:` de job é o `always()` do job final: job pulado conta como check aprovado.
  assert.deepEqual([...jobs.matchAll(/^ {4}if: (.+)$/gm)].map((m) => m[1]), ["always()"]);
});

test("toda suíte de integração da API roda em algum job", () => {
  const { scripts } = JSON.parse(ler("apps/api/package.json"));
  // test:db é chamado pela raiz; a escala é manual; test:solar é um recorte de test:negocios.
  const fora = new Set(["test:db", "test:financeiro-escala", "test:solar"]);
  for (const nome of Object.keys(scripts).filter((n) => n.startsWith("test:") && !fora.has(n))) {
    assert.match(jobs, new RegExp(`--filter @plugga/api ${nome}(?![\\w-])`), `${nome} saiu da CI`);
  }
  assert.match(jobs, /pnpm test:db\n/);
});

test("os e2e cobrem todos os shards", () => {
  const lista = jobs.match(/^ {8}shard: \[([\d, ]+)\]$/m)?.[1].split(",").map(Number);
  assert.ok(lista);
  assert.deepEqual(lista, lista.map((_, i) => i + 1));
  assert.ok(jobs.includes(`--shard=\${{ matrix.shard }}/${lista.length}`), "o total do --shard difere da matriz");
});
