import assert from "node:assert/strict";
import { test } from "node:test";

import { INTEGRACOES, integracoesParaAcesso } from "../app/lib/integracoes.ts";
import { provedorEmUso, textoAoDesconectar } from "../app/lib/provedor-de-email.ts";

const cofre = { conectado: true, origem: "cofre" } as const;
const ambiente = { conectado: true, origem: "ambiente" } as const;
const nada = { conectado: false, origem: "nenhuma" } as const;
const ilegivelSemReserva = { conectado: false, origem: "cofre_ilegivel" } as const;
const ilegivelComAmbiente = { conectado: true, origem: "cofre_ilegivel" } as const;

test("a tela segue a ordem do envio: Resend da tela, Brevo da tela e só então o ambiente", () => {
  assert.equal(provedorEmUso({ resend: cofre, brevo: cofre }), "resend");
  assert.equal(provedorEmUso({ resend: cofre, brevo: ambiente }), "resend");
  assert.equal(provedorEmUso({ resend: ambiente, brevo: cofre }), "brevo");
  assert.equal(provedorEmUso({ resend: nada, brevo: ambiente }), "brevo");
  assert.equal(provedorEmUso({ resend: ambiente, brevo: nada }), "resend");
  assert.equal(provedorEmUso({ resend: nada, brevo: nada }), null);
});

test("segredo ilegível não conta como o do cofre, mas o ambiente por baixo dele continua valendo", () => {
  assert.equal(provedorEmUso({ resend: ilegivelSemReserva, brevo: cofre }), "brevo");
  assert.equal(provedorEmUso({ resend: ilegivelComAmbiente, brevo: nada }), "resend");
  assert.equal(provedorEmUso({ resend: ilegivelComAmbiente, brevo: cofre }), "brevo");
});

test("sem saber o estado dos dois, a tela não aponta qual está em uso", () => {
  assert.equal(provedorEmUso({ resend: null, brevo: cofre }), null);
  assert.equal(provedorEmUso({ resend: cofre, brevo: null }), null);
});

test("desconectar diz por onde os e-mails passam a sair", () => {
  assert.equal(textoAoDesconectar("resend", { resend: cofre, brevo: cofre }), "Os e-mails do sistema voltam a sair pelo Brevo.");
  assert.equal(textoAoDesconectar("brevo", { resend: cofre, brevo: cofre }), "Os e-mails do sistema continuam saindo pelo Resend.");
  assert.match(textoAoDesconectar("resend", { resend: cofre, brevo: nada }), /ambiente do servidor/);
  assert.match(textoAoDesconectar("brevo", { resend: nada, brevo: cofre }), /ambiente do servidor/);
});

test("o Resend é integração de plataforma, ao lado do Brevo", () => {
  assert.equal(INTEGRACOES.find((i) => i.id === "resend")?.escopo, "plataforma");
  const ids = integracoesParaAcesso({ plataforma: "admin", departamentos: [] }).map((i) => i.id);
  assert.ok(!ids.includes("resend"));
});
