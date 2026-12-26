import { Logger } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { TransactionalEmail } from "./email.port";
import type { ResendCofreService } from "./resend-cofre.service";
import { ResendEmailAdapter } from "./resend-email.adapter";

const TOKEN = "super-secret-opaque-token";
const FULL_EMAIL = "person@example.com";
const baseConfig = { RESEND_API_KEY: "chave-do-ambiente", EMAIL_FROM_ADDRESS: "no-reply@client.test", EMAIL_FROM_NAME: "Cliente" };

function email(): TransactionalEmail {
  return { to: FULL_EMAIL, template: "reset", variables: { name: "Ana", link: `http://app.example.com/auth/reset?token=${TOKEN}`, expiresInMinutes: 60 } };
}

const cofreCom = (remetenteNome: string) =>
  ({ credenciais: async () => ({ chave: "chave-do-cofre", remetenteNome, remetenteEmail: "oi@waze.test" }) }) as unknown as ResendCofreService;

function rede(status = 200, corpo = '{"id":"sintetico"}') {
  const fetchMock = vi.fn<(url: string, init: RequestInit) => Promise<Response>>(async () => new Response(corpo, { status }));
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

const chamada = (fetchMock: ReturnType<typeof rede>) => {
  const [url, init] = fetchMock.mock.calls[0]!;
  return { url, init, headers: init.headers as Record<string, string>, corpo: JSON.parse(init.body as string) };
};

describe("ResendEmailAdapter", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("envia o conteúdo renderizado no contrato do Resend, com a chave no Authorization e prazo de resposta", async () => {
    const fetchMock = rede();

    await new ResendEmailAdapter(new ConfigService(baseConfig)).sendTransactional(email());

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const { url, init, headers, corpo } = chamada(fetchMock);
    expect(url).toBe("https://api.resend.com/emails");
    expect(init.method).toBe("POST");
    expect(headers.authorization).toBe("Bearer chave-do-ambiente");
    // Sem User-Agent o Resend recusa com 403.
    expect(headers["user-agent"]).toBe("plugga-os");
    expect(headers["content-type"]).toBe("application/json");
    expect(init.signal).toBeInstanceOf(AbortSignal);
    expect(corpo.from).toBe("Cliente <no-reply@client.test>");
    expect(corpo.to).toEqual([FULL_EMAIL]);
    expect(corpo.subject).toContain("Redefinição");
    expect(corpo.html).toContain(TOKEN);
    expect(corpo.text).toContain(TOKEN);
  });

  it("usa chave e remetente do cofre no lugar dos do ambiente", async () => {
    const fetchMock = rede();

    await new ResendEmailAdapter(new ConfigService(baseConfig), cofreCom("Waze Energia")).sendTransactional(email());

    const { headers, corpo } = chamada(fetchMock);
    expect(headers.authorization).toBe("Bearer chave-do-cofre");
    expect(corpo.from).toBe("Waze Energia <oi@waze.test>");
  });

  it.each([
    ["Plugga, Energia", '"Plugga, Energia" <oi@waze.test>'],
    ['Equipe "Solar" <nova>', '"Equipe \\"Solar\\" <nova>" <oi@waze.test>'],
    ["Plugga\r\nBcc: x@y.test", '"Plugga Bcc: x@y.test" <oi@waze.test>'],
    ["Manutenção Elétrica", "Manutenção Elétrica <oi@waze.test>"],
  ])("monta o remetente %j sem abrir outro endereço nem outro cabeçalho", async (nome, esperado) => {
    const fetchMock = rede();

    await new ResendEmailAdapter(new ConfigService(baseConfig), cofreCom(nome)).sendTransactional(email());

    expect(chamada(fetchMock).corpo.from).toBe(esperado);
  });

  it("na recusa, devolve e registra só o status, com o e-mail mascarado", async () => {
    const logSpy = vi.spyOn(Logger.prototype, "log").mockImplementation(() => undefined);
    const errorSpy = vi.spyOn(Logger.prototype, "error").mockImplementation(() => undefined);
    const fetchMock = rede(403, `{"message":"corpo-da-resposta ${TOKEN}"}`);

    const falha = new ResendEmailAdapter(new ConfigService(baseConfig)).sendTransactional(email());

    await expect(falha).rejects.toThrow("resend returned HTTP 403 for template=reset");
    await expect(falha).rejects.not.toThrow(new RegExp(`${TOKEN}|corpo-da-resposta`));
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(logSpy).not.toHaveBeenCalled();
    const registrado = errorSpy.mock.calls.map((c) => String(c[0])).join("\n");
    expect(registrado).toContain("p***@example.com");
    expect(registrado).toContain("status=403");
    for (const proibido of [TOKEN, FULL_EMAIL, "chave-do-ambiente", "corpo-da-resposta", "auth/reset"]) expect(registrado).not.toContain(proibido);
  });

  it("no sucesso, registra o envio sem token, chave ou endereço completo", async () => {
    const logSpy = vi.spyOn(Logger.prototype, "log").mockImplementation(() => undefined);
    rede();

    await new ResendEmailAdapter(new ConfigService(baseConfig)).sendTransactional(email());

    const registrado = logSpy.mock.calls.map((c) => String(c[0])).join("\n");
    expect(registrado).toContain("p***@example.com");
    for (const proibido of [TOKEN, FULL_EMAIL, "chave-do-ambiente"]) expect(registrado).not.toContain(proibido);
  });

  it("falha de rede ou estouro do prazo vira erro sem o token", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => { throw new Error("timeout"); }));

    await expect(new ResendEmailAdapter(new ConfigService(baseConfig)).sendTransactional(email())).rejects.toThrow("resend request failed for template=reset");
  });

  it("sem chave nenhuma, recusa sem sair para a rede", async () => {
    const fetchMock = rede();
    const adapter = new ResendEmailAdapter(new ConfigService({ ...baseConfig, RESEND_API_KEY: undefined }));

    await expect(adapter.sendTransactional(email())).rejects.toThrow(/RESEND_API_KEY is required/);
    await expect(adapter.enviarTeste("a@b.test")).rejects.toThrow(/não está conectado/);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("o e-mail de teste vai ao destinatário informado e a recusa devolve só o status", async () => {
    const fetchMock = rede();
    const adapter = new ResendEmailAdapter(new ConfigService(baseConfig), cofreCom("Waze Energia"));

    await adapter.enviarTeste("andre@plugga.test");

    const { corpo } = chamada(fetchMock);
    expect(corpo.to).toEqual(["andre@plugga.test"]);
    expect(corpo.subject).toBe("Teste de conexão do Plugga OS");
    expect(corpo.text).toContain("Resend");

    rede(401, "segredo-na-resposta");
    const falha = adapter.enviarTeste("andre@plugga.test");
    await expect(falha).rejects.toThrow("resend returned HTTP 401 for the connection test");
    await expect(falha).rejects.not.toThrow(/segredo-na-resposta/);
  });
});
