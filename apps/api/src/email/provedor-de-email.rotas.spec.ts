import { BadGatewayException } from "@nestjs/common";
import { describe, expect, it } from "vitest";

import { BrevoController } from "./brevo.controller";
import { ResendController } from "./resend.controller";

/** O que a tela lê quando o e-mail de teste é recusado. */

const recusa = (status: number | null) => ({
  enviarTeste: async () => {
    throw new Error(status ? `provedor returned HTTP ${status} for the connection test` : "request failed");
  },
});

async function mensagem(Controlador: typeof ResendController | typeof BrevoController, status: number | null): Promise<string> {
  const controlador = new Controlador(null as never, recusa(status) as never);
  const erro = await controlador.testar({ destinatario: "a@b.test" }).catch((e: unknown) => e);
  expect(erro).toBeInstanceOf(BadGatewayException);
  return (erro as BadGatewayException).message;
}

describe("teste de envio recusado", () => {
  it.each([
    [401, /chave/i],
    [403, /domínio do remetente.*verificado/i],
    [422, /remetente/i],
    [429, /limite de envio/i],
    [500, /HTTP 500/],
  ])("no Resend, explica o HTTP %i em português", async (status, explicacao) => {
    const texto = await mensagem(ResendController, status);
    expect(texto).toMatch(explicacao);
    expect(texto).toContain(`HTTP ${status}`);
  });

  it("no Resend, a chave recusada também aparece no 403, que ele usa para chave inválida", async () => {
    expect(await mensagem(ResendController, 403)).toMatch(/chave/i);
  });

  it("sem resposta do provedor, diz que não conseguiu falar com ele", async () => {
    expect(await mensagem(ResendController, null)).toBe("não foi possível falar com o Resend; tente de novo em instantes");
    expect(await mensagem(BrevoController, null)).toBe("não foi possível falar com o Brevo; tente de novo em instantes");
  });

  it("a mensagem do Brevo não muda", async () => {
    expect(await mensagem(BrevoController, 401)).toBe("o Brevo recusou o envio (HTTP 401); confira a chave e se o remetente está validado no Brevo");
  });
});
