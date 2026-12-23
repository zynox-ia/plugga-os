import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { it } from "node:test";

const fonte = (arquivo: string) => readFileSync(new URL(`../app/components/pipelines/${arquivo}`, import.meta.url), "utf8");

it("Concluir tarefa só oferece a próxima a quem pode criar", () => {
  assert.match(fonte("concluir-atividade-modal.tsx"), /\{podeCriar \? <label className=\{estilos\.checagem\}>/);
  assert.match(fonte("tarefas-do-lead.tsx"), /<ConcluirAtividadeModal [^>]*podeCriar=\{pode\.criar\}/);
});
