import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Inject,
  Post,
  Put,
  UseGuards,
} from "@nestjs/common";
import { ThrottlerGuard } from "@nestjs/throttler";
import {
  entradaDeTesteDoBrevoSchema,
  entradaDoBrevoSchema,
  type EntradaDeTesteDoBrevo,
  type EntradaDoBrevo,
  type EstadoDoBrevo,
  type EstadoDoBrevoComCofre,
} from "@plugga/shared";

import { ZodValidationPipe } from "../common/zod-validation.pipe";
import { Plataforma } from "../core/auth/acesso.decorator";
import { AcessoGuard } from "../core/auth/acesso.guard";
import type { AuthPrincipal } from "../core/auth/auth.types";
import { CurrentPrincipal } from "../core/auth/current-principal.decorator";
import { OriginCheckGuard } from "../core/auth/origin-check.guard";
import { SessionAuthGuard } from "../core/auth/session-auth.guard";
import { chaveMestraConfigurada } from "../llm/cripto.js";
import { BrevoCofreService } from "./brevo-cofre.service";
import { BrevoEmailAdapter } from "./brevo-email.adapter";
import { enviarTeste, exigirCofre } from "./provedor-de-email.rotas";

/**
 * O Brevo da plataforma pela tela. Só desenvolvedor: é infraestrutura do sistema, e
 * quem troca a credencial redireciona todo e-mail dele. Um admin comum não entra.
 * A chave é escrita-apenas: nunca volta na resposta.
 */
@Controller("email/brevo")
@UseGuards(SessionAuthGuard, AcessoGuard)
export class BrevoController {
  constructor(
    @Inject(BrevoCofreService) private readonly cofre: BrevoCofreService,
    @Inject(BrevoEmailAdapter) private readonly brevo: BrevoEmailAdapter,
  ) {}

  @Get()
  @Plataforma("desenvolvedor")
  async estado(): Promise<EstadoDoBrevoComCofre> {
    return { ...(await this.cofre.estado()), cofreConfigurado: chaveMestraConfigurada() };
  }

  @Put()
  @Plataforma("desenvolvedor")
  @UseGuards(OriginCheckGuard, ThrottlerGuard)
  async gravar(
    @Body(new ZodValidationPipe(entradaDoBrevoSchema)) entrada: EntradaDoBrevo,
    @CurrentPrincipal() quem?: AuthPrincipal,
  ): Promise<EstadoDoBrevo> {
    exigirCofre();
    return this.cofre.gravar(entrada, quem?.id ?? "desconhecido");
  }

  @Delete()
  @Plataforma("desenvolvedor")
  @UseGuards(OriginCheckGuard, ThrottlerGuard)
  async apagar(@CurrentPrincipal() quem?: AuthPrincipal): Promise<EstadoDoBrevo> {
    return this.cofre.apagar(quem?.id ?? "desconhecido");
  }

  /** Manda um e-mail de teste com a configuração em uso. Só roda a pedido do desenvolvedor. */
  @Post("teste")
  @HttpCode(200)
  @Plataforma("desenvolvedor")
  @UseGuards(OriginCheckGuard, ThrottlerGuard)
  async testar(
    @Body(new ZodValidationPipe(entradaDeTesteDoBrevoSchema)) { destinatario }: EntradaDeTesteDoBrevo,
  ): Promise<{ enviado: true }> {
    return enviarTeste(
      "Brevo",
      () => this.brevo.enviarTeste(destinatario),
      (status) => `o Brevo recusou o envio (HTTP ${status}); confira a chave e se o remetente está validado no Brevo`,
    );
  }
}
