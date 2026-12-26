import assert from "node:assert/strict";
import { test } from "node:test";

import {
  emailStatusSchema,
  entradaDeTesteDeEmailSchema,
  entradaDoBrevoSchema,
  entradaDoResendSchema,
} from "../dist/email-status.js";

const ENTRADA = { chave: "re_chave_sintetica_1234", remetenteNome: "Plugga", remetenteEmail: "no-reply@plugga.test" };

test("o estado do e-mail aceita os três provedores do ambiente e nada além", () => {
  for (const provider of ["noop", "brevo", "resend"]) {
    assert.equal(emailStatusSchema.parse({ provider, configured: false }).provider, provider);
  }
  assert.equal(emailStatusSchema.safeParse({ provider: "sendgrid", configured: false }).success, false);
  assert.equal(emailStatusSchema.safeParse({ provider: "resend", configured: true, chave: "x" }).success, false);
});

test("a conexão do Resend pede chave, nome e e-mail do remetente, com o motivo em português", () => {
  assert.deepEqual(entradaDoResendSchema.parse({ ...ENTRADA, chave: `  ${ENTRADA.chave} ` }), ENTRADA);
  const semChave = entradaDoResendSchema.safeParse({ ...ENTRADA, chave: "" });
  assert.equal(semChave.error?.issues[0]?.message, "informe a chave da API do Resend");
  assert.equal(entradaDoResendSchema.safeParse({ ...ENTRADA, remetenteEmail: "sem-arroba" }).success, false);
  assert.equal(entradaDoResendSchema.safeParse({ ...ENTRADA, extra: 1 }).success, false);
});

test("a mensagem da chave do Brevo não muda", () => {
  const semChave = entradaDoBrevoSchema.safeParse({ ...ENTRADA, chave: "" });
  assert.equal(semChave.error?.issues[0]?.message, "informe a chave da API do Brevo");
});

test("o e-mail de teste exige um destino válido", () => {
  assert.equal(entradaDeTesteDeEmailSchema.safeParse({ destinatario: "a@b.test" }).success, true);
  assert.equal(entradaDeTesteDeEmailSchema.safeParse({ destinatario: "nada" }).success, false);
});
