import { Body, Controller, Get, Header, HttpCode, Inject, Param, ParseUUIDPipe, Post, Req, Res, UnauthorizedException, UseGuards } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { ThrottlerGuard } from "@nestjs/throttler";
import { REMEMBERED_SESSION_TTL_SECONDS, mfaCodeRequestSchema, desativarDuasEtapasSchema, iniciarDuasEtapasSchema, mfaRemoveRequestSchema, type DesativarDuasEtapas, type IniciarDuasEtapas, type MfaCodeRequest, type MfaRemoveRequest } from "@plugga/shared";
import type { CookieOptions, Request, Response } from "express";
import { ZodValidationPipe } from "../common/zod-validation.pipe";
import { Authenticated, Public } from "../core/auth/access.decorators";
import type { AuthPrincipal } from "../core/auth/auth.types";
import { CurrentPrincipal } from "../core/auth/current-principal.decorator";
import { OriginCheckGuard } from "../core/auth/origin-check.guard";
import { SessionAuthGuard } from "../core/auth/session-auth.guard";
import { hashToken, SESSION_COOKIE_NAME } from "../core/auth/token.util";
import { MFA_PENDING_COOKIE, MfaService } from "./mfa.service";
import { SegurancaService } from "./seguranca.service";

@Controller("auth/mfa")
@UseGuards(OriginCheckGuard, ThrottlerGuard)
export class MfaController {
  constructor(@Inject(MfaService) private readonly service: MfaService, @Inject(ConfigService) private readonly config: ConfigService, @Inject(SegurancaService) private readonly seguranca: SegurancaService) {}

  @Public() @Get("challenge") @Header("Cache-Control", "no-store")
  challenge(@Req() req: Request) { return this.service.challenge(req.signedCookies?.[MFA_PENDING_COOKIE]); }

  @Public() @Post("verify") @HttpCode(200) @Header("Cache-Control", "no-store")
  async verify(@Body(new ZodValidationPipe(mfaCodeRequestSchema)) body: MfaCodeRequest, @Req() req: Request, @Res({ passthrough: true }) res: Response) {
    const result = await this.service.verify(req.signedCookies?.[MFA_PENDING_COOKIE], body.code, { ip: req.ip, userAgent: req.headers["user-agent"] });
    res.clearCookie(MFA_PENDING_COOKIE, this.cookie());
    res.cookie(SESSION_COOKIE_NAME, result.token, { ...this.cookie(), ...(result.rememberMe ? { maxAge: REMEMBERED_SESSION_TTL_SECONDS * 1000 } : {}) });
    return { user: result.user };
  }

  @Public() @Post("cancel") @HttpCode(200) @Header("Cache-Control", "no-store")
  async cancel(@Req() req: Request, @Res({ passthrough: true }) res: Response) {
    const result = await this.service.cancel(req.signedCookies?.[MFA_PENDING_COOKIE]);
    res.clearCookie(MFA_PENDING_COOKIE, this.cookie()); return result;
  }

  @Authenticated() @Get("status") @UseGuards(SessionAuthGuard) @Header("Cache-Control", "no-store")
  status(@CurrentPrincipal() principal: AuthPrincipal, @Req() req: Request) { return this.service.status(principal.id, this.session(principal, req)); }

  @Authenticated() @Post("setup") @HttpCode(200) @UseGuards(SessionAuthGuard) @Header("Cache-Control", "no-store")
  async setup(@CurrentPrincipal() principal: AuthPrincipal, @Req() req: Request, @Body(new ZodValidationPipe(iniciarDuasEtapasSchema)) body: IniciarDuasEtapas) {
    const sessao = this.session(principal, req);
    if (body.currentPassword) await this.seguranca.confirmarSenha(principal, body.currentPassword, req.ip);
    return this.service.setup(principal.id, sessao, Boolean(body.currentPassword));
  }

  @Authenticated() @Post("enable") @HttpCode(200) @UseGuards(SessionAuthGuard) @Header("Cache-Control", "no-store")
  enable(@CurrentPrincipal() principal: AuthPrincipal, @Req() req: Request, @Body(new ZodValidationPipe(mfaCodeRequestSchema)) body: MfaCodeRequest) { return this.service.enable(principal.id, this.session(principal, req), body.code); }

  @Authenticated() @Post("confirm") @HttpCode(200) @UseGuards(SessionAuthGuard) @Header("Cache-Control", "no-store")
  confirm(@CurrentPrincipal() principal: AuthPrincipal, @Req() req: Request, @Body(new ZodValidationPipe(mfaCodeRequestSchema)) body: MfaCodeRequest) { return this.service.confirm(principal.id, this.session(principal, req), body.code); }

  @Authenticated() @Post("recovery-codes") @HttpCode(200) @UseGuards(SessionAuthGuard) @Header("Cache-Control", "no-store")
  recoveryCodes(@CurrentPrincipal() principal: AuthPrincipal, @Req() req: Request) { return this.service.recoveryCodes(principal.id, this.session(principal, req)); }

  @Authenticated() @Post("disable") @HttpCode(200) @UseGuards(SessionAuthGuard) @Header("Cache-Control", "no-store")
  async disable(@CurrentPrincipal() principal: AuthPrincipal, @Req() req: Request, @Body(new ZodValidationPipe(desativarDuasEtapasSchema)) body: DesativarDuasEtapas) {
    const sessao = this.session(principal, req);
    await this.seguranca.conferirDesativacao(principal, body.currentPassword, req.ip);
    return this.service.disable(principal.id, sessao);
  }

  @Authenticated() @Post("users/:id/remove") @HttpCode(200) @UseGuards(SessionAuthGuard) @Header("Cache-Control", "no-store")
  remove(@CurrentPrincipal() principal: AuthPrincipal, @Req() req: Request, @Param("id", new ParseUUIDPipe()) id: string, @Body(new ZodValidationPipe(mfaRemoveRequestSchema)) body: MfaRemoveRequest) { return this.service.remove(principal.id, this.session(principal, req), id, body.reason); }

  private session(principal: AuthPrincipal, req: Request): string {
    const raw = req.signedCookies?.[SESSION_COOKIE_NAME];
    if (principal.kind !== "user" || typeof raw !== "string" || !raw) throw new UnauthorizedException("Sessão de pessoa necessária.");
    return hashToken(raw);
  }
  private cookie(): CookieOptions {
    return { signed: true, httpOnly: true, sameSite: "lax", path: "/", secure: this.config.get<boolean>("AUTH_COOKIE_SECURE") ?? this.config.get<string>("NODE_ENV", "development") === "production" };
  }
}
