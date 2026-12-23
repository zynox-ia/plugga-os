import type { ExecutionContext } from "@nestjs/common";
import { describe, expect, it } from "vitest";

import { SessionAuthGuard } from "./session-auth.guard";

describe("sem sessão", () => {
  it("recusa com uma frase que a pessoa entende, não com texto técnico em inglês", async () => {
    const guard = new SessionAuthGuard({ resolve: async () => null } as never);
    const contexto = { switchToHttp: () => ({ getRequest: () => ({}) }) } as unknown as ExecutionContext;
    await expect(guard.canActivate(contexto)).rejects.toMatchObject({ status: 401, message: "Sua sessão expirou. Entre novamente para continuar." });
  });
});
