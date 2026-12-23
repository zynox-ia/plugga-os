import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import type { Dashboard } from "@plugga/shared";

import { caminhoSuave, csvDe, curvaDoFaturamento, linhasDaExportacao, marcasDaEscala, reais, saudacao, subtitulo } from "../app/lib/dashboard.ts";

const semAcesso = { estado: "sem_acesso" } as const;
const base: Dashboard = {
  hoje: "2026-12-23",
  faturamento: { estado: "ok", dados: { realizado: "0.00", projecao: "1500.00", meta: null, serie: [{ mes: "2026-11", valor: "200.00" }, { mes: "2026-12", valor: "0.00" }], ebitda: null, margemLiquida: null } },
  comercial: semAcesso, operacao: semAcesso, contas: semAcesso, tarefas: semAcesso, ordens: semAcesso, compras: semAcesso, decisoes: semAcesso,
};

test("a tela do Dashboard não tem número nem valor escrito no código", () => {
  const fonte = readFileSync(new URL("../app/components/dashboard-view.tsx", import.meta.url), "utf8");
  // Texto entre marcas começando por dígito, dinheiro, percentual em texto e larguras fixas em percentual.
  assert.doesNotMatch(fonte, />\s*-?\d[\d.,]*%?\s*</);
  assert.doesNotMatch(fonte, /R\$\s*\d/);
  assert.doesNotMatch(fonte, /["'`>]\d+(,\d+)?% /);
  assert.doesNotMatch(fonte, /width: "\d+%"/);
  assert.doesNotMatch(fonte, /\b(Abril|Janeiro|Fevereiro|Março|Maio|Junho|Julho|Agosto|Setembro|Outubro|Novembro|Dezembro)\b/);
});

test("saudação segue a hora de quem lê", () => {
  assert.deepEqual([3, 8, 12, 19].map(saudacao), ["Boa noite", "Bom dia", "Boa tarde", "Boa noite"]);
});

test("zero aparece como zero, sem meta é dito e o mês vem do dia de negócio", () => {
  assert.equal(subtitulo(base), "Dezembro de 2026 · R$ 0 faturados · sem meta definida");
  assert.equal(subtitulo({ ...base, faturamento: semAcesso }), "Dezembro de 2026");
  assert.equal(reais("-3000.00"), "-R$ 3 mil");
});

test("a escala cobre o maior valor com marcas redondas", () => {
  assert.deepEqual(marcasDaEscala(0), [1, 2, 3]);
  assert.deepEqual(marcasDaEscala(58), [20, 40, 60]);
  assert.deepEqual(marcasDaEscala(64), [50, 100, 150]);
});

test("a curva põe o maior valor no alto e o zero na base", () => {
  const curva = curvaDoFaturamento([{ valor: "0" }, { valor: "50" }], "100");
  assert.deepEqual(curva, { pontos: [{ x: 28, y: 238 }, { x: 428, y: 138 }], projecao: { x: 522, y: 38 } });
  assert.match(caminhoSuave(curva.pontos), /^M 28 238 C /);
});

test("o Exportar leva os mesmos dados da aba, com 'Sem dado' onde não há número", () => {
  const csv = csvDe(linhasDaExportacao(base, "financeiro"));
  assert.match(csv, /"Faturamento líquido";"R\$ 0,00"/);
  assert.match(csv, /"EBITDA";"Sem dado"/);
  assert.match(csv, /"Faturado em novembro de 2026";"R\$ 200,00"/);
  assert.match(csvDe(linhasDaExportacao(base, "comercial")), /"Sem acesso ao CRM"/);
});
