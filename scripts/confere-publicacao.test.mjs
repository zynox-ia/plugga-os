import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import { avaliarPublicacao } from "./confere-publicacao.mjs";

const repositorio = "zynox-ia/plugga-os";
const verde = {
  head_sha: "a1", event: "push", head_branch: "main", head_repository: { full_name: repositorio },
  run_number: 10, status: "completed", conclusion: "success",
};
const pedido = { evento: "workflow_dispatch", ref: "refs/heads/main", sha: "a1", confirmacao: "PUBLICAR", repositorio, execucoes: [verde] };
const recusado = (mudanca, motivo) => {
  const r = avaliarPublicacao({ ...pedido, ...mudanca });
  assert.equal(r.publica, false);
  assert.match(r.motivo, motivo);
};

test("botão na main, confirmado e com a CI verde, publica", () => {
  assert.equal(avaliarPublicacao(pedido).publica, true);
});

test("só o botão publica: nem push, nem PR, nem o fim da CI", () => {
  for (const evento of ["push", "pull_request", "workflow_run", "schedule"]) recusado({ evento }, /só o botão publica/);
});

test("outra branch e confirmação errada são recusadas", () => {
  recusado({ ref: "refs/heads/develop" }, /só a main/);
  for (const confirmacao of ["", undefined, "publicar", "sim"]) recusado({ confirmacao }, /escreva PUBLICAR/);
});

test("sem CI verde da main neste commit, não publica", () => {
  recusado({ execucoes: [] }, /ainda não rodou/);
  recusado({ execucoes: undefined }, /ainda não rodou/);
  recusado({ execucoes: [{ ...verde, status: "in_progress", conclusion: null }] }, /ainda está rodando/);
  for (const conclusion of ["failure", "cancelled", "skipped", "timed_out"]) recusado({ execucoes: [{ ...verde, conclusion }] }, /terminou como/);
});

test("CI verde de outro commit, de PR, de outra branch ou de fork não vale", () => {
  for (const troca of [{ head_sha: "b2" }, { event: "pull_request" }, { head_branch: "develop" }, { head_repository: { full_name: "forasteiro/plugga-os" } }]) {
    recusado({ execucoes: [{ ...verde, ...troca }] }, /ainda não rodou/);
  }
});

test("vale a execução mais nova: uma verde antiga não esconde a vermelha de depois", () => {
  recusado({ execucoes: [{ ...verde, run_number: 11, conclusion: "failure" }, verde] }, /terminou como "failure"/);
});

test("o deploy.yml só tem o botão como gatilho e passa pela conferência", () => {
  const yml = readFileSync(new URL("../.github/workflows/deploy.yml", import.meta.url), "utf8").replace(/\r\n/g, "\n");
  const gatilhos = yml.slice(yml.indexOf("\non:\n"), yml.indexOf("\npermissions:\n"));
  assert.deepEqual([...gatilhos.matchAll(/^ {2}(\w+):/gm)].map((m) => m[1]), ["workflow_dispatch"]);
  for (const trecho of [
    "run: node scripts/confere-publicacao.mjs",
    "needs: conferir",
    "environment: production",
    "cancel-in-progress: false",
    "timeout-minutes: 20",
    "contents: read",
    "actions: read",
    "ref: ${{ github.sha }}",
    "steps.ponta.outputs.publicar == 'true'",
  ]) {
    assert.ok(yml.includes(trecho), `deploy.yml perdeu: ${trecho}`);
  }
  // Nenhum `if:` de job: um `always()` no deploy publicaria mesmo com a conferência recusada.
  assert.doesNotMatch(yml, /^ {4}if:/m);
});
