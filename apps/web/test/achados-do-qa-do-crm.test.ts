import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const fonte = (caminho: string) => readFileSync(new URL(`../app/components/pipelines/${caminho}`, import.meta.url), "utf8");


test("Visita agendada mostra a data da O.S., não o prazo da tarefa", () => {
  const resumo = fonte("resumo-do-lead.tsx");
  assert.match(resumo, /<dt>Visita agendada<\/dt><dd>\{diaEHora\(visitaMarcadaPara\)\}<\/dd>/);
  assert.doesNotMatch(resumo, /currentRound\.dueAt/);
});
