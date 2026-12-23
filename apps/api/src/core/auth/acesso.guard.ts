import { CanActivate, ExecutionContext, ForbiddenException, Inject, Injectable } from "@nestjs/common";
import { Reflector } from "@nestjs/core";

import { acessoDeclarado } from "./access.decorators";
import { acaoDoMetodo, atendeExigencia, exigenciaDeAcesso } from "./acesso.decorator";
import { type AuthenticatedRequest } from "./auth.types";

/** O que a pessoa lê quando o nível dela não alcança a ação (403). */
export const SEM_PERMISSAO = "Você não tem permissão para esta ação.";

/**
 * Aplica `@Departamento`/`@Plataforma` (modelo de 4 papéis). Fail-closed: rota
 * sem nenhuma declaração (`@Public`, `@Authenticated`, `@Departamento`,
 * `@Plataforma`) é negada, mesmo que o guard global de rota fechada esteja em
 * modo `warn`.
 */
@Injectable()
export class AcessoGuard implements CanActivate {
  constructor(@Inject(Reflector) private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const handler = context.getHandler() as never;
    const classe = context.getClass() as never;
    const exigencia = exigenciaDeAcesso(this.reflector, handler, classe);

    if (exigencia.departamento || exigencia.plataforma || exigencia.telas) {
      const request = context.switchToHttp().getRequest<AuthenticatedRequest>();
      const caminho = (request as { route?: { path?: string } }).route?.path ?? "";
      const acao = exigencia.acao ?? acaoDoMetodo(request.method ?? "GET", caminho);
      if (!atendeExigencia(request.authPrincipal?.acesso, { ...exigencia, acao })) {
        throw new ForbiddenException(SEM_PERMISSAO);
      }
      return true;
    }

    if (acessoDeclarado(this.reflector, handler, classe).acesso === "undeclared") {
      throw new ForbiddenException("rota sem declaração de acesso");
    }
    return true;
  }
}
