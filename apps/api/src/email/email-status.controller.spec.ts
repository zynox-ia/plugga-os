import { ConfigService } from "@nestjs/config";
import { describe, expect, it } from "vitest";

import { EmailStatusController } from "./email-status.controller";

const status = (ambiente: Record<string, unknown>) => new EmailStatusController(new ConfigService(ambiente)).status();

describe("GET /email/status", () => {
  it("diz se o provedor do ambiente tem a própria chave", () => {
    expect(status({})).toEqual({ provider: "noop", configured: false });
    expect(status({ EMAIL_PROVIDER: "brevo", BREVO_API_KEY: "k" })).toEqual({ provider: "brevo", configured: true });
    expect(status({ EMAIL_PROVIDER: "resend", RESEND_API_KEY: "k" })).toEqual({ provider: "resend", configured: true });
    expect(status({ EMAIL_PROVIDER: "resend", BREVO_API_KEY: "k" })).toEqual({ provider: "resend", configured: false });
  });
});
