import assert from "node:assert/strict";
import { test } from "node:test";
import { categoriasDeNotificacao, escolhaPadrao } from "@plugga/shared";

import { resumoDasMudancas, tempoCurto } from "../app/lib/notificacoes.ts";

const padrao = categoriasDeNotificacao.map(escolhaPadrao);
const com = (categoria: string, parte: object) => (lista: typeof padrao) => lista.map((item) => (item.categoria === categoria ? { ...item, ...parte } : item));

test("a barra conta as caixas e diz o que muda, em cada canal", () => {
  assert.deepEqual(resumoDasMudancas(padrao, padrao), { total: 0, frase: "" });
  const duas = com("integracoes", { email: true })(com("ordens_de_servico", { email: true })(padrao));
  assert.deepEqual(resumoDasMudancas(padrao, duas), { total: 2, frase: "Ordens de serviço e Integrações passam a chegar por e-mail." });
  const misto = com("compras", { sistema: false, email: false })(duas);
  assert.deepEqual(resumoDasMudancas(padrao, misto), { total: 4, frase: "Compras deixam de chegar no sistema. Ordens de serviço e Integrações passam a chegar por e-mail. Compras deixam de chegar por e-mail." });
});

test("o tempo do sino cabe na coluna", () => {
  const agora = new Date("2026-12-21T12:00:00Z");
  const ha = (minutos: number) => tempoCurto(new Date(agora.getTime() - minutos * 60_000).toISOString(), agora);
  assert.deepEqual([0, 5, 59, 60, 1439, 1440, 4320].map(ha), ["agora", "5 min", "59 min", "1 h", "23 h", "1 dia", "3 dias"]);
});
