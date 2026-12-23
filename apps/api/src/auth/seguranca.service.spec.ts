import { BadRequestException, ConflictException, ForbiddenException } from "@nestjs/common";
import type { Acesso } from "@plugga/shared";
import { describe, expect, it, vi } from "vitest";

import type { AuthPrincipal } from "../core/auth/auth.types";
import { SessionAuthGuard } from "../core/auth/session-auth.guard";
import { SegurancaService } from "./seguranca.service";

const ID = "11111111-1111-4111-8111-111111111111";
const como = (acesso: Acesso, extra: Partial<AuthPrincipal> = {}): AuthPrincipal => ({ id: ID, kind: "user", acesso, ...extra });
const admin = como({ plataforma: "admin", departamentos: [] });
const vendedor = como({ plataforma: null, departamentos: [{ departamento: "crm", nivel: "membro" }] });
const comprador = como({ plataforma: null, departamentos: [{ departamento: "suprimentos", nivel: "gerente" }] });

function montar({ politica = { administradores: false, comercial: false }, hash = "hash" as string | null, confere = true, fator = true } = {}) {
  const repository = { politica: vi.fn().mockResolvedValue(politica), gravarPolitica: vi.fn(), senhaAlteradaEm: vi.fn().mockResolvedValue(new Date("2026-10-05T12:00:00Z")), temSegundoFator: vi.fn().mockResolvedValue(fator) };
  const usuarios = { findPasswordHash: vi.fn().mockResolvedValue(hash), findUserById: vi.fn().mockResolvedValue({ email: "ana@example.com" }) };
  const senhas = { verify: vi.fn().mockResolvedValue(confere) };
  const limitador = { penalizar: vi.fn() };
  return { repository, limitador, senhas, servico: new SegurancaService(repository as never, usuarios as never, senhas as never, limitador as never) };
}

describe("SegurancaService", () => {
  it("diz a quem a política obriga, por grupo", async () => {
    const { servico } = montar({ politica: { administradores: false, comercial: true } });
    expect(await servico.ler(admin)).toMatchObject({ exigida: false, podeEditarPolitica: true, senhaAlteradaEm: "2026-10-05T12:00:00.000Z" });
    expect(await servico.ler(vendedor)).toMatchObject({ exigida: true, podeEditarPolitica: false });
    expect(await servico.ler(comprador)).toMatchObject({ exigida: false, podeEditarPolitica: false });
  });

  it("só admin muda a política; quem deve as duas etapas não a afrouxa; e ninguém se tranca para fora", async () => {
    const nova = { administradores: true, comercial: true };
    const { repository, servico } = montar();
    await expect(servico.gravarPolitica(vendedor, nova)).rejects.toBeInstanceOf(ForbiddenException);
    await expect(servico.gravarPolitica({ ...admin, duasEtapasPendentes: true }, { administradores: false, comercial: false })).rejects.toBeInstanceOf(ForbiddenException);
    await expect(montar({ fator: false }).servico.gravarPolitica(admin, nova)).rejects.toBeInstanceOf(ConflictException);
    expect(repository.gravarPolitica).not.toHaveBeenCalled();
    await servico.gravarPolitica(admin, nova);
    expect(repository.gravarPolitica).toHaveBeenCalledWith(ID, nova);
  });

  it("desativar pede a senha certa; erro conta no limite do login; conta só do Google não tem senha", async () => {
    await expect(montar().servico.conferirDesativacao(comprador, "certa", "ip")).resolves.toBeUndefined();
    await expect(montar().servico.conferirDesativacao(comprador, undefined, "ip")).rejects.toThrow("Informe a senha atual.");
    const errada = montar({ confere: false });
    await expect(errada.servico.conferirDesativacao(comprador, "errada", "ip")).rejects.toBeInstanceOf(BadRequestException);
    expect(errada.limitador.penalizar).toHaveBeenCalledWith("ana@example.com", "ip");
    await expect(montar({ hash: null }).servico.conferirDesativacao(comprador, undefined, "ip")).resolves.toBeUndefined();
  });

  it("quem é obrigado pela política não desativa, nem com a senha certa", async () => {
    const { senhas, servico } = montar({ politica: { administradores: true, comercial: false } });
    await expect(servico.conferirDesativacao(admin, "certa", "ip")).rejects.toBeInstanceOf(ConflictException);
    expect(senhas.verify).not.toHaveBeenCalled();
  });
});

describe("SessionAuthGuard com duas etapas pendentes", () => {
  const abrir = (originalUrl: string, principal: AuthPrincipal) =>
    new SessionAuthGuard({ resolve: async () => principal } as never).canActivate({ switchToHttp: () => ({ getRequest: () => ({ headers: {}, originalUrl }) }) } as never);

  it("libera só as rotas da própria conta", async () => {
    const pendente = { ...admin, duasEtapasPendentes: true as const };
    await expect(abrir("/auth/me", pendente)).resolves.toBe(true);
    await expect(abrir("/auth/mfa/setup", pendente)).resolves.toBe(true);
    for (const rota of ["/clientes", "/equipe?x=/auth/me", "/authentique"]) await expect(abrir(rota, pendente)).rejects.toBeInstanceOf(ForbiddenException);
    await expect(abrir("/clientes", admin)).resolves.toBe(true);
  });
});
