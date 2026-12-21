import { Inject, Injectable, UnauthorizedException } from "@nestjs/common";
import { fusoDoPerfilSchema, perfilSchema, type EdicaoDoPerfil, type Perfil, type TipoDaFotoDoPerfil } from "@plugga/shared";

import { NaoEncontrado, TipoNaoPermitido } from "../common/errors/dominio";
import type { AuthPrincipal } from "../core/auth/auth.types";
import { SessionCache } from "../core/auth/session-cache";
import { PerfilRepository, type FotoDoPerfil, type PerfilRecord } from "./perfil.repository";

/** O tipo vem do conteúdo, nunca do nome nem do `Content-Type` que o navegador mandou. */
export function tipoDaFoto(bytes: Buffer): TipoDaFotoDoPerfil | null {
  if (bytes.length > 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return "image/jpeg";
  if (bytes.length > 8 && bytes.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return "image/png";
  if (bytes.length > 12 && bytes.toString("latin1", 0, 4) === "RIFF" && bytes.toString("latin1", 8, 12) === "WEBP") return "image/webp";
  return null;
}

/** Cada pessoa lê e edita só o próprio perfil: o id sai sempre da sessão. */
@Injectable()
export class PerfilService {
  constructor(
    @Inject(PerfilRepository) private readonly repository: PerfilRepository,
    @Inject(SessionCache) private readonly cache: SessionCache,
  ) {}

  async ler(principal: AuthPrincipal): Promise<Perfil> {
    return this.apresentar(await this.repository.ler(this.pessoa(principal)));
  }

  async gravar(principal: AuthPrincipal, dados: EdicaoDoPerfil): Promise<Perfil> {
    const id = this.pessoa(principal);
    const perfil = this.apresentar(await this.repository.gravar(id, dados));
    await this.cache.invalidateAllForUser(id);
    return perfil;
  }

  async lerFoto(principal: AuthPrincipal): Promise<FotoDoPerfil> {
    const foto = await this.repository.lerFoto(this.pessoa(principal));
    if (!foto) throw new NaoEncontrado("Sem foto no perfil.");
    return foto;
  }

  async gravarFoto(principal: AuthPrincipal, bytes: Buffer): Promise<Perfil> {
    const id = this.pessoa(principal);
    const tipo = tipoDaFoto(bytes);
    if (!tipo) throw new TipoNaoPermitido("Envie uma foto em JPG, PNG ou WebP.");
    const perfil = this.apresentar(await this.repository.gravarFoto(id, { tipo, bytes }));
    await this.cache.invalidateAllForUser(id);
    return perfil;
  }

  async removerFoto(principal: AuthPrincipal): Promise<Perfil> {
    const id = this.pessoa(principal);
    const perfil = this.apresentar(await this.repository.gravarFoto(id, null));
    await this.cache.invalidateAllForUser(id);
    return perfil;
  }

  private pessoa(principal: AuthPrincipal): string {
    if (principal.kind !== "user") throw new UnauthorizedException("Sessão de pessoa necessária.");
    return principal.id;
  }

  private apresentar(registro: PerfilRecord | null): Perfil {
    if (!registro) throw new NaoEncontrado("Pessoa não encontrada.");
    const fuso = fusoDoPerfilSchema.safeParse(registro.fusoHorario);
    return perfilSchema.parse({ ...registro, fusoHorario: fuso.success ? fuso.data : null, fotoEm: registro.fotoEm?.toISOString() ?? null });
  }
}
