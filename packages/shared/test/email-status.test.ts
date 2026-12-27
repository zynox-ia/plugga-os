import assert from "node:assert/strict";
import { test } from "node:test";

import { emailStatusSchema } from "../dist/email-status.js";

test("o estado do e-mail aceita os três provedores do ambiente e nada além", () => {
  for (const provider of ["noop", "brevo", "resend"]) {
    assert.equal(emailStatusSchema.parse({ provider, configured: false }).provider, provider);
  }
  assert.equal(emailStatusSchema.safeParse({ provider: "sendgrid", configured: false }).success, false);
  assert.equal(emailStatusSchema.safeParse({ provider: "resend", configured: true, chave: "x" }).success, false);
});
