import { randomBytes } from "node:crypto";

import { ConfigService } from "@nestjs/config";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { AuditPort } from "../audit/audit.port";
import { SegredoRepository, type GravarSegredo, type SegredoGuardado } from "../llm/segredo.repository.js";
import type { MaterialCifrado } from "./email-cofre.service";
import { ResendCofreService, ResendLeitura } from "./resend-cofre.service";

/** O Resend conectado pela tela, com as mesmas garantias do Brevo e uma chave lógica própria. */

class RepositorioEmMemoria extends SegredoRepository {
  linhas = new Map<string, SegredoGuardado>();

  async buscar(chave: string): Promise<SegredoGuardado | null> {
    return this.linhas.get(chave) ?? null;
  }
  async gravar(dados: GravarSegredo): Promise<void> {
    this.linhas.set(dados.chave, { ...dados, atualizadoEm: new Date("2026-12-26T10:00:00Z") });
  }
  async apagar(chave: string): Promise<void> {
    this.linhas.delete(chave);
  }
}

class LeituraEmMemoria extends ResendLeitura {
  constructor(private readonly repositorio: RepositorioEmMemoria) {
    super();
  }
  async lerCifrado(): Promise<MaterialCifrado | null> {
    const linha = this.repositorio.linhas.get("email.resend");
    return linha ? { valorCifrado: linha.valorCifrado, iv: linha.iv, tag: linha.tag } : null;
  }
}

function montar(ambiente: Record<string, unknown> = {}, repositorio = new RepositorioEmMemoria()) {
  const eventos: { eventName: string; actorId: string | null; entityId: string; payload: unknown }[] = [];
  const auditoria = {
    appendEvent: vi.fn(async (e: (typeof eventos)[number]) => {
      eventos.push(e);
    }),
    appendTrail: vi.fn(),
  } as unknown as AuditPort;
  const servico = new ResendCofreService(repositorio, new LeituraEmMemoria(repositorio), auditoria, new ConfigService(ambiente));
  return { servico, repositorio, eventos };
}

const ENTRADA = { chave: "re_credencial_sintetica_9876", remetenteNome: "Plugga", remetenteEmail: "no-reply@plugga.test" };
const mestraAnterior = process.env.SECRETS_ENCRYPTION_KEY;

beforeEach(() => {
  process.env.SECRETS_ENCRYPTION_KEY = randomBytes(32).toString("base64");
});

afterEach(() => {
  if (mestraAnterior === undefined) delete process.env.SECRETS_ENCRYPTION_KEY;
  else process.env.SECRETS_ENCRYPTION_KEY = mestraAnterior;
});

describe("Resend no cofre", () => {
  it("guarda cifrado na chave lógica do Resend, sem tocar na do Brevo", async () => {
    const { servico, repositorio } = montar();

    await servico.gravar(ENTRADA, "andre");

    expect([...repositorio.linhas.keys()]).toEqual(["email.resend"]);
    const linha = repositorio.linhas.get("email.resend")!;
    expect(linha.valorCifrado).not.toContain("credencial");
    expect(linha.valorCifrado).not.toContain("no-reply@plugga.test");
    expect(await servico.credenciais()).toEqual(ENTRADA);
  });

  it("não devolve a chave para a tela, só os quatro últimos e o remetente", async () => {
    const { servico } = montar();

    const resposta = await servico.gravar(ENTRADA, "andre");

    expect(resposta).toMatchObject({
      conectado: true,
      origem: "cofre",
      mascara: "••••9876",
      remetente: { nome: "Plugga", email: "no-reply@plugga.test" },
      atualizadoPor: "andre",
    });
    expect(JSON.stringify([resposta, await servico.estado()])).not.toContain("credencial");
  });

  it("reporta o ambiente só quando o provedor é resend e há chave", async () => {
    const ambiente = { EMAIL_PROVIDER: "resend", RESEND_API_KEY: "chave-do-env", EMAIL_FROM_ADDRESS: "env@plugga.test" };
    expect(await montar(ambiente).servico.estado()).toMatchObject({ conectado: true, origem: "ambiente", mascara: null, remetente: { email: "env@plugga.test" } });
    expect(await montar({ ...ambiente, EMAIL_PROVIDER: "brevo" }).servico.estado()).toMatchObject({ conectado: false, origem: "nenhuma" });
    expect(await montar({ EMAIL_PROVIDER: "resend" }).servico.estado()).toMatchObject({ conectado: false, origem: "nenhuma" });
  });

  it("desconectar apaga o cofre e para de entregar credenciais na hora", async () => {
    const { servico } = montar();
    await servico.gravar(ENTRADA, "andre");
    expect(await servico.credenciais()).not.toBeNull();

    const estado = await servico.apagar("andre");

    expect(estado.conectado).toBe(false);
    expect(await servico.credenciais()).toBeNull();
  });

  it("audita conectar e desconectar sem carregar a chave", async () => {
    const { servico, eventos } = montar();

    await servico.gravar(ENTRADA, "andre");
    await servico.apagar("andre");

    expect(eventos.map((e) => [e.eventName, e.entityId, e.actorId])).toEqual([
      ["email.resend.connected", "email.resend", "andre"],
      ["email.resend.disconnected", "email.resend", "andre"],
    ]);
    expect(JSON.stringify(eventos)).not.toContain("credencial");
  });

  it("segredo que não decifra mais não derruba o envio nem se diz em uso", async () => {
    const { servico, repositorio } = montar();
    await servico.gravar(ENTRADA, "andre");
    process.env.SECRETS_ENCRYPTION_KEY = randomBytes(32).toString("base64");

    const outro = montar({}, repositorio).servico;

    expect(await outro.credenciais()).toBeNull();
    expect((await outro.estado()).origem).toBe("cofre_ilegivel");
  });
});
