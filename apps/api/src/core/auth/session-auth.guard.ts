import { CanActivate, ExecutionContext, ForbiddenException, Inject, Injectable, UnauthorizedException } from "@nestjs/common";

import { AuthContext, type AuthenticatedRequest } from "./auth.types";

export const SESSAO_EXPIRADA = "Sua sessão expirou. Entre novamente para continuar.";

@Injectable()
export class SessionAuthGuard implements CanActivate {
  constructor(@Inject(AuthContext) private readonly authContext: AuthContext) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<AuthenticatedRequest>();
    const principal = await this.authContext.resolve(request);

    if (!principal) {
      throw new UnauthorizedException(SESSAO_EXPIRADA);
    }

    // A trava da política vale na API, não só na tela: sem o segundo fator, a pessoa só chega à própria conta.
    if (principal.duasEtapasPendentes && !/^\/auth\//.test(request.originalUrl ?? "")) {
      throw new ForbiddenException("A política da equipe exige duas etapas. Ative em Configurações, Segurança.");
    }

    request.authPrincipal = principal;
    return true;
  }
}
