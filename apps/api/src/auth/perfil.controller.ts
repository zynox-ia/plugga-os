import { Body, Controller, Delete, Get, Header, Inject, Put, StreamableFile, UploadedFile, UseGuards, UseInterceptors } from "@nestjs/common";
import { SkipThrottle, ThrottlerGuard } from "@nestjs/throttler";
import { edicaoDoPerfilSchema, FOTO_DO_PERFIL_MAX_BYTES, type EdicaoDoPerfil, type Perfil } from "@plugga/shared";

import { RequisicaoInvalida } from "../common/errors/dominio";
import { UmArquivo } from "../common/upload";
import { ZodValidationPipe } from "../common/zod-validation.pipe";
import { Authenticated } from "../core/auth/access.decorators";
import type { AuthPrincipal } from "../core/auth/auth.types";
import { CurrentPrincipal } from "../core/auth/current-principal.decorator";
import { OriginCheckGuard } from "../core/auth/origin-check.guard";
import { SessionAuthGuard } from "../core/auth/session-auth.guard";
import { PerfilService } from "./perfil.service";

/** O perfil de quem está logado (Configurações → Perfil). Nenhuma rota aceita o id de outra pessoa. */
@Controller("auth/perfil")
@Authenticated()
@UseGuards(SessionAuthGuard)
export class PerfilController {
  constructor(@Inject(PerfilService) private readonly service: PerfilService) {}

  @Get()
  @Header("Cache-Control", "no-store")
  ler(@CurrentPrincipal() principal: AuthPrincipal): Promise<Perfil> {
    return this.service.ler(principal);
  }

  @Put()
  @Header("Cache-Control", "no-store")
  @UseGuards(OriginCheckGuard, ThrottlerGuard)
  gravar(@CurrentPrincipal() principal: AuthPrincipal, @Body(new ZodValidationPipe(edicaoDoPerfilSchema)) dados: EdicaoDoPerfil): Promise<Perfil> {
    return this.service.gravar(principal, dados);
  }

  /** A foto aparece no menu lateral de toda tela; o endereço leva a versão, então o navegador pode guardar. */
  @Get("foto")
  @SkipThrottle()
  @Header("Cache-Control", "private, max-age=86400")
  @Header("X-Content-Type-Options", "nosniff")
  async foto(@CurrentPrincipal() principal: AuthPrincipal): Promise<StreamableFile> {
    const foto = await this.service.lerFoto(principal);
    return new StreamableFile(foto.bytes, { type: foto.tipo, disposition: "inline" });
  }

  @Put("foto")
  @UseGuards(OriginCheckGuard, ThrottlerGuard)
  @UseInterceptors(UmArquivo("arquivo", FOTO_DO_PERFIL_MAX_BYTES))
  gravarFoto(@CurrentPrincipal() principal: AuthPrincipal, @UploadedFile() arquivo: Express.Multer.File | undefined): Promise<Perfil> {
    if (!arquivo) throw new RequisicaoInvalida("Envie uma foto.");
    return this.service.gravarFoto(principal, arquivo.buffer);
  }

  @Delete("foto")
  @UseGuards(OriginCheckGuard, ThrottlerGuard)
  removerFoto(@CurrentPrincipal() principal: AuthPrincipal): Promise<Perfil> {
    return this.service.removerFoto(principal);
  }
}
