import { randomBytes } from "node:crypto";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { cifrar } from "../llm/cripto.js";
import { BrevoCofreService } from "./brevo-cofre.service";
import { ResendCofreService } from "./resend-cofre.service";

const entrada = { chave: "sintetica", remetenteNome: "Plugga", remetenteEmail: "oi@example.test" };

function material() {
  const { conteudo, iv, tag } = cifrar(JSON.stringify(entrada));
  return { valorCifrado: conteudo, iv, tag };
}

describe.each([BrevoCofreService, ResendCofreService])("%s", (Cofre) => {
  beforeEach(() => {
    vi.stubEnv("SECRETS_ENCRYPTION_KEY", randomBytes(32).toString("base64"));
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("lê a chave e o remetente cifrados e reaproveita a leitura", async () => {
    const lerCifrado = vi.fn(async () => material());
    const servico = new Cofre({ lerCifrado });
    expect(await servico.credenciais()).toEqual(entrada);
    expect(await servico.credenciais()).toEqual(entrada);
    expect(lerCifrado).toHaveBeenCalledTimes(1);
  });

  it("permite a próxima opção quando a chave mestra mudou", async () => {
    const linha = material();
    vi.stubEnv("SECRETS_ENCRYPTION_KEY", randomBytes(32).toString("base64"));
    const servico = new Cofre({ lerCifrado: async () => linha });
    expect(await servico.credenciais()).toBeNull();
  });
});
