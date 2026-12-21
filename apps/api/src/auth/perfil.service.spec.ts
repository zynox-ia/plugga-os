import { UnauthorizedException } from "@nestjs/common";
import { describe, expect, it, vi } from "vitest";

import { TipoNaoPermitido } from "../common/errors/dominio";
import type { AuthPrincipal } from "../core/auth/auth.types";
import type { PerfilRecord } from "./perfil.repository";
import { PerfilService, tipoDaFoto } from "./perfil.service";

const pessoa: AuthPrincipal = { id: "11111111-1111-4111-8111-111111111111", kind: "user", acesso: { plataforma: "admin", departamentos: [] } };
const registro: PerfilRecord = { name: "Ana Lima", email: "ana@example.com", celular: null, cargo: "Comercial", fusoHorario: "America/Sao_Paulo", fotoEm: new Date("2026-12-21T12:00:00Z") };
const JPG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0]);

function montar() {
  const repository = { ler: vi.fn().mockResolvedValue(registro), gravar: vi.fn().mockResolvedValue(registro), lerFoto: vi.fn().mockResolvedValue(null), gravarFoto: vi.fn().mockResolvedValue(registro) };
  const cache = { invalidateAllForUser: vi.fn().mockResolvedValue(undefined) };
  return { repository, cache, servico: new PerfilService(repository as never, cache as never) };
}

describe("PerfilService", () => {
  it("lê e grava só o perfil de quem está na sessão, e renova o cache da sessão", async () => {
    const { repository, cache, servico } = montar();
    const dados = { name: "Ana", celular: null, cargo: null, fusoHorario: null };
    await servico.gravar(pessoa, dados);
    expect(repository.gravar).toHaveBeenCalledWith(pessoa.id, dados);
    expect(cache.invalidateAllForUser).toHaveBeenCalledWith(pessoa.id);
    await expect(servico.ler(pessoa)).resolves.toEqual({ ...registro, fotoEm: "2026-12-21T12:00:00.000Z" });
  });

  it("identidade de IA não tem perfil", async () => {
    const { repository, servico } = montar();
    await expect(servico.ler({ ...pessoa, kind: "service" })).rejects.toBeInstanceOf(UnauthorizedException);
    expect(repository.ler).not.toHaveBeenCalled();
  });

  it("fuso fora da lista no banco é lido como automático", async () => {
    const { repository, servico } = montar();
    repository.ler.mockResolvedValue({ ...registro, fusoHorario: "Marte/Base" });
    expect((await servico.ler(pessoa)).fusoHorario).toBeNull();
  });

  it("aceita a foto pelo conteúdo e recusa o que não é imagem, sem gravar", async () => {
    const { repository, servico } = montar();
    await servico.gravarFoto(pessoa, JPG);
    expect(repository.gravarFoto).toHaveBeenCalledWith(pessoa.id, { tipo: "image/jpeg", bytes: JPG });
    repository.gravarFoto.mockClear();
    await expect(servico.gravarFoto(pessoa, Buffer.from("<svg onload=alert(1)>"))).rejects.toBeInstanceOf(TipoNaoPermitido);
    expect(repository.gravarFoto).not.toHaveBeenCalled();
  });

  it("reconhece JPG, PNG e WebP pelos primeiros bytes", () => {
    expect(tipoDaFoto(JPG)).toBe("image/jpeg");
    expect(tipoDaFoto(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0]))).toBe("image/png");
    expect(tipoDaFoto(Buffer.from("RIFF0000WEBPVP8 "))).toBe("image/webp");
    expect(tipoDaFoto(Buffer.from("GIF89a0000000000"))).toBeNull();
    expect(tipoDaFoto(Buffer.alloc(0))).toBeNull();
  });
});
