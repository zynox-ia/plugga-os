import { ConfigModule } from "@nestjs/config";
import { Test } from "@nestjs/testing";
import { ThrottlerModule } from "@nestjs/throttler";
import { describe, expect, it, vi } from "vitest";

import { BrevoEmailAdapter } from "./brevo-email.adapter";
import { ResendCofreService } from "./resend-cofre.service";
import { BrevoCofreService } from "./brevo-cofre.service";
import { EmailModule } from "./email.module";
import { EmailPort } from "./email.port";
import { EmailRoteadorAdapter } from "./email-roteador.adapter";
import { NoopEmailAdapter } from "./noop-email.adapter";
import { ResendEmailAdapter } from "./resend-email.adapter";

async function resolvePort(config: Record<string, unknown>, cofre: string | null = null): Promise<EmailPort> {
  const module = await Test.createTestingModule({
    imports: [
      ConfigModule.forRoot({ isGlobal: true, ignoreEnvFile: true, load: [() => config] }),
      // O ThrottlerModule é global na aplicação; o módulo isolado precisa dele para os guards de /email/brevo.
      ThrottlerModule.forRoot([{ ttl: 60_000, limit: 10 }]),
      EmailModule,
    ],
  })
    .overrideProvider(ResendCofreService).useValue({ credenciais: async () => cofre && ({
      chave: cofre, remetenteNome: "Cofre", remetenteEmail: "cofre@example.test",
    }) })
    .overrideProvider(BrevoCofreService).useValue({ credenciais: async () => ({ chave: "legado" }) })
    .compile();
  return module.get<EmailPort>(EmailPort);
}

describe("EmailModule provider selection", () => {
  it("defaults to the safe Noop adapter when no provider is set", async () => {
    const port = await resolvePort({});
    expect(port).toBeInstanceOf(EmailRoteadorAdapter);
    expect((port as EmailRoteadorAdapter).padrao).toBeInstanceOf(NoopEmailAdapter);
  });

  it("selects the Brevo adapter for EMAIL_PROVIDER=brevo", async () => {
    const port = await resolvePort({ EMAIL_PROVIDER: "brevo", BREVO_API_KEY: "client-key" });
    expect((port as EmailRoteadorAdapter).padrao).toBeInstanceOf(BrevoEmailAdapter);
  });

  it("selects the Resend adapter for EMAIL_PROVIDER=resend", async () => {
    const port = await resolvePort({ EMAIL_PROVIDER: "resend", RESEND_API_KEY: "re_sintetica" });
    expect(port).toBeInstanceOf(ResendEmailAdapter);
  });

  it.each([
    ["brevo", "guardada", "guardada", "Cofre <cofre@example.test>"],
    ["noop", "guardada", "guardada", "Cofre <cofre@example.test>"],
    ["resend", "guardada", "nova", "Servidor <env@example.test>"],
    ["resend", null, "nova", "Servidor <env@example.test>"],
  ])("com ambiente %s e Resend no cofre %s, usa a chave e o remetente juntos", async (provider, cofre, chave, from) => {
    const port = await resolvePort({
      EMAIL_PROVIDER: provider, BREVO_API_KEY: "brevo", RESEND_API_KEY: "nova",
      EMAIL_FROM_NAME: "Servidor", EMAIL_FROM_ADDRESS: "env@example.test",
    }, cofre);
    const envio = vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response());
    try {
      await port.sendTransactional({ to: "a@example.test", template: "invite", variables: { link: "https://example.test" } });
      expect(envio).toHaveBeenCalledTimes(1);
      const [url, init] = envio.mock.calls[0]!;
      expect(url).toBe("https://api.resend.com/emails");
      expect(init?.headers).toMatchObject({ authorization: `Bearer ${chave}` });
      expect(JSON.parse(String(init?.body)).from).toBe(from);
    } finally {
      envio.mockRestore();
    }
  });

  it("fails fast for an unknown provider rather than sending accidentally", async () => {
    await expect(resolvePort({ EMAIL_PROVIDER: "sendgrid" })).rejects.toThrow(
      /not a valid email provider/,
    );
  });
});
