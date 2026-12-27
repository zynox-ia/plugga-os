import { describe, expect, it, vi } from "vitest";

import { EmailPort, type TransactionalEmail } from "./email.port";
import { EmailRoteadorAdapter } from "./email-roteador.adapter";

/** A ordem a cada envio: Resend do cofre, depois Brevo do cofre, depois o ambiente. Nunca dois. */

const EMAIL: TransactionalEmail = { to: "a@b.test", template: "invite", variables: { link: "http://app.test/x" } };

class Provedor extends EmailPort {
  enviar = vi.fn<(email: TransactionalEmail) => Promise<void>>(async () => undefined);
  constructor(private readonly envia = true) {
    super();
  }
  sendTransactional(email: TransactionalEmail) {
    return this.enviar(email);
  }
  override async ativo() {
    return this.envia;
  }
}

function montar(conectados: { resend?: boolean; brevo?: boolean }, padraoEnvia = true) {
  const cofre = (conectado = false) => ({ credenciais: async () => (conectado ? { chave: "k" } : null) });
  const resend = new Provedor();
  const brevo = new Provedor();
  const padrao = new Provedor(padraoEnvia);
  const roteador = new EmailRoteadorAdapter([{ cofre: cofre(conectados.resend), porta: resend }, { cofre: cofre(conectados.brevo), porta: brevo }], padrao);
  const usados = () => ({ resend: resend.enviar.mock.calls.length, brevo: brevo.enviar.mock.calls.length, padrao: padrao.enviar.mock.calls.length });
  return { roteador, resend, usados };
}

describe("EmailRoteadorAdapter", () => {
  it.each([
    ["os dois conectados", { resend: true, brevo: true }, { resend: 1, brevo: 0, padrao: 0 }],
    ["só o Resend", { resend: true }, { resend: 1, brevo: 0, padrao: 0 }],
    ["só o Brevo", { brevo: true }, { resend: 0, brevo: 1, padrao: 0 }],
    ["nenhum", {}, { resend: 0, brevo: 0, padrao: 1 }],
  ])("com %s, envia por um provedor só", async (_caso, conectados, esperado) => {
    const { roteador, usados } = montar(conectados);

    await roteador.sendTransactional(EMAIL);

    expect(usados()).toEqual(esperado);
  });

  it("se o Resend recusar, é erro: não tenta o Brevo nem o ambiente", async () => {
    const { roteador, resend, usados } = montar({ resend: true, brevo: true });
    resend.enviar.mockRejectedValueOnce(new Error("resend returned HTTP 403"));

    await expect(roteador.sendTransactional(EMAIL)).rejects.toThrow("HTTP 403");

    expect(usados()).toEqual({ resend: 1, brevo: 0, padrao: 0 });
  });

  it("está ativo com qualquer conexão do cofre ou com um ambiente que envia", async () => {
    expect(await montar({ resend: true }, false).roteador.ativo()).toBe(true);
    expect(await montar({ brevo: true }, false).roteador.ativo()).toBe(true);
    expect(await montar({}, true).roteador.ativo()).toBe(true);
    expect(await montar({}, false).roteador.ativo()).toBe(false);
  });
});
