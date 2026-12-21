import { Body, Controller, Get, Header, HttpCode, Inject, Param, ParseUUIDPipe, Patch, Post, Put, Query, StreamableFile, UseGuards } from "@nestjs/common";
import { SkipThrottle, ThrottlerGuard } from "@nestjs/throttler";
import {
  consultaDaEquipeSchema,
  conviteDaEquipeSchema,
  edicaoDeAcessoSchema,
  edicaoDeMembroSchema,
  reativacaoDeMembroSchema,
  type AuthAcknowledgement,
  type ConsultaDaEquipe,
  type ConviteDaEquipe,
  type EdicaoDeAcesso,
  type EdicaoDeMembro,
  type ListaDaEquipe,
  type MembroDaEquipe,
  type ReativacaoDeMembro,
} from "@plugga/shared";

import { NaoEncontrado } from "../common/errors/dominio";
import { ZodValidationPipe } from "../common/zod-validation.pipe";
import { Authenticated } from "../core/auth/access.decorators";
import type { AuthPrincipal } from "../core/auth/auth.types";
import { CurrentPrincipal } from "../core/auth/current-principal.decorator";
import { OriginCheckGuard } from "../core/auth/origin-check.guard";
import { SessionAuthGuard } from "../core/auth/session-auth.guard";
import { EquipeService } from "./equipe.service";
import { PerfilRepository } from "./perfil.repository";

/**
 * Equipe e acessos no modelo de 4 papéis.
 *
 * Sem `@Departamento`/`@Plataforma`: quem pode o quê depende do alvo e do
 * acesso pedido, coisas que um guard por papel não enxerga. A sessão é exigida
 * aqui e o `EquipeService` responde 403/404 pela escada.
 */
@Authenticated()
@Controller("equipe")
export class EquipeController {
  constructor(
    @Inject(EquipeService) private readonly service: EquipeService,
    @Inject(PerfilRepository) private readonly perfis: PerfilRepository,
  ) {}

  // Leitura refeita a cada filtro da tela: fica fora do throttle, que é das mutações.
  @Get()
  @SkipThrottle()
  @UseGuards(SessionAuthGuard)
  listar(
    @Query(new ZodValidationPipe(consultaDaEquipeSchema)) consulta: ConsultaDaEquipe,
    @CurrentPrincipal() principal: AuthPrincipal,
  ): Promise<ListaDaEquipe> {
    return this.service.listar(principal, consulta);
  }

  @Get(":id/foto")
  @SkipThrottle()
  @UseGuards(SessionAuthGuard)
  @Header("Cache-Control", "private, max-age=86400")
  @Header("X-Content-Type-Options", "nosniff")
  async foto(@Param("id", ParseUUIDPipe) id: string, @CurrentPrincipal() principal: AuthPrincipal): Promise<StreamableFile> {
    await this.service.conferirVisivel(principal, id);
    const foto = await this.perfis.lerFoto(id);
    if (!foto) throw new NaoEncontrado("Sem foto no perfil.");
    return new StreamableFile(foto.bytes, { type: foto.tipo, disposition: "inline" });
  }

  @Post("convites")
  @UseGuards(OriginCheckGuard, SessionAuthGuard, ThrottlerGuard)
  convidar(
    @Body(new ZodValidationPipe(conviteDaEquipeSchema)) convite: ConviteDaEquipe,
    @CurrentPrincipal() principal: AuthPrincipal,
  ): Promise<MembroDaEquipe> {
    return this.service.convidar(principal, convite);
  }

  @Put(":id/acesso")
  @HttpCode(200)
  @UseGuards(OriginCheckGuard, SessionAuthGuard, ThrottlerGuard)
  editarAcesso(
    @Param("id", ParseUUIDPipe) id: string,
    @Body(new ZodValidationPipe(edicaoDeAcessoSchema)) edicao: EdicaoDeAcesso,
    @CurrentPrincipal() principal: AuthPrincipal,
  ): Promise<MembroDaEquipe> {
    return this.service.editarAcesso(principal, id, edicao.acesso);
  }

  @Patch(":id")
  @UseGuards(OriginCheckGuard, SessionAuthGuard, ThrottlerGuard)
  editar(
    @Param("id", ParseUUIDPipe) id: string,
    @Body(new ZodValidationPipe(edicaoDeMembroSchema)) edicao: EdicaoDeMembro,
    @CurrentPrincipal() principal: AuthPrincipal,
  ): Promise<MembroDaEquipe> {
    return this.service.editar(principal, id, edicao);
  }

  @Post(":id/reativar")
  @HttpCode(200)
  @UseGuards(OriginCheckGuard, SessionAuthGuard, ThrottlerGuard)
  reativar(
    @Param("id", ParseUUIDPipe) id: string,
    @Body(new ZodValidationPipe(reativacaoDeMembroSchema)) reativacao: ReativacaoDeMembro,
    @CurrentPrincipal() principal: AuthPrincipal,
  ): Promise<MembroDaEquipe> {
    return this.service.reativar(principal, id, reativacao);
  }

  @Post(":id/cancelar-convite")
  @HttpCode(200)
  @UseGuards(OriginCheckGuard, SessionAuthGuard, ThrottlerGuard)
  cancelarConvite(@Param("id", ParseUUIDPipe) id: string, @CurrentPrincipal() principal: AuthPrincipal): Promise<AuthAcknowledgement> {
    return this.service.cancelarConvite(principal, id);
  }

  @Post(":id/desativar")
  @HttpCode(200)
  @UseGuards(OriginCheckGuard, SessionAuthGuard, ThrottlerGuard)
  desativar(
    @Param("id", ParseUUIDPipe) id: string,
    @CurrentPrincipal() principal: AuthPrincipal,
  ): Promise<AuthAcknowledgement> {
    return this.service.desativar(principal, id);
  }

  @Post(":id/reenviar-convite")
  @HttpCode(200)
  @UseGuards(OriginCheckGuard, SessionAuthGuard, ThrottlerGuard)
  reenviarConvite(
    @Param("id", ParseUUIDPipe) id: string,
    @CurrentPrincipal() principal: AuthPrincipal,
  ): Promise<AuthAcknowledgement> {
    return this.service.reenviarConvite(principal, id);
  }

  @Post(":id/remover")
  @HttpCode(200)
  @UseGuards(OriginCheckGuard, SessionAuthGuard, ThrottlerGuard)
  remover(@Param("id", ParseUUIDPipe) id: string, @CurrentPrincipal() principal: AuthPrincipal): Promise<AuthAcknowledgement> {
    return this.service.remover(principal, id);
  }
}
