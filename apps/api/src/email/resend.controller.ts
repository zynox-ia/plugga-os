import { Body, Controller, Delete, Get, HttpCode, Inject, Post, Put, UseGuards } from "@nestjs/common";
import { ThrottlerGuard } from "@nestjs/throttler";
import {
  entradaDeTesteDeEmailSchema,
  entradaDoResendSchema,
  type EntradaDeTesteDeEmail,
  type EntradaDoResend,
  type EstadoDoProvedorDeEmail,
  type EstadoDoProvedorDeEmailComCofre,
} from "@plugga/shared";

import { ZodValidationPipe } from "../common/zod-validation.pipe";
import { Plataforma } from "../core/auth/acesso.decorator";
import { AcessoGuard } from "../core/auth/acesso.guard";
import type { AuthPrincipal } from "../core/auth/auth.types";
import { CurrentPrincipal } from "../core/auth/current-principal.decorator";
import { OriginCheckGuard } from "../core/auth/origin-check.guard";
import { SessionAuthGuard } from "../core/auth/session-auth.guard";
import { chaveMestraConfigurada } from "../llm/cripto.js";
import { enviarTeste, exigirCofre } from "./provedor-de-email.rotas";
import { ResendCofreService } from "./resend-cofre.service";
import { ResendEmailAdapter } from "./resend-email.adapter";

/** As recusas comuns do Resend, pelo status. Ele usa 403 para chave inválida e para domínio não verificado. */
function explicarRecusa(status: number): string {
  const motivos: Record<number, string> = {
    401: "a chave da API é inválida ou foi apagada no Resend",
    403: "confira se o domínio do remetente está verificado no Resend e se a chave está ativa",
    422: "confira o nome e o e-mail do remetente e o endereço de destino",
    429: "o limite de envio da conta foi atingido (por segundo, por dia ou por mês); tente mais tarde",
  };
  return `o Resend recusou o envio (HTTP ${status}): ${motivos[status] ?? "tente de novo em instantes"}`;
}

/**
 * O Resend da plataforma pela tela, com as mesmas travas do Brevo: só
 * desenvolvedor, e a chave é escrita-apenas.
 */
@Controller("email/resend")
@UseGuards(SessionAuthGuard, AcessoGuard)
export class ResendController {
  constructor(
    @Inject(ResendCofreService) private readonly cofre: ResendCofreService,
    @Inject(ResendEmailAdapter) private readonly resend: ResendEmailAdapter,
  ) {}

  @Get()
  @Plataforma("desenvolvedor")
  async estado(): Promise<EstadoDoProvedorDeEmailComCofre> {
    return { ...(await this.cofre.estado()), cofreConfigurado: chaveMestraConfigurada() };
  }

  @Put()
  @Plataforma("desenvolvedor")
  @UseGuards(OriginCheckGuard, ThrottlerGuard)
  async gravar(
    @Body(new ZodValidationPipe(entradaDoResendSchema)) entrada: EntradaDoResend,
    @CurrentPrincipal() quem?: AuthPrincipal,
  ): Promise<EstadoDoProvedorDeEmail> {
    exigirCofre();
    return this.cofre.gravar(entrada, quem?.id ?? "desconhecido");
  }

  @Delete()
  @Plataforma("desenvolvedor")
  @UseGuards(OriginCheckGuard, ThrottlerGuard)
  async apagar(@CurrentPrincipal() quem?: AuthPrincipal): Promise<EstadoDoProvedorDeEmail> {
    return this.cofre.apagar(quem?.id ?? "desconhecido");
  }

  /** Manda um e-mail de teste com a configuração em uso. Só roda a pedido do desenvolvedor. */
  @Post("teste")
  @HttpCode(200)
  @Plataforma("desenvolvedor")
  @UseGuards(OriginCheckGuard, ThrottlerGuard)
  async testar(
    @Body(new ZodValidationPipe(entradaDeTesteDeEmailSchema)) { destinatario }: EntradaDeTesteDeEmail,
  ): Promise<{ enviado: true }> {
    return enviarTeste("Resend", () => this.resend.enviarTeste(destinatario), explicarRecusa);
  }
}
