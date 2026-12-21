import { BadRequestException, ConflictException, ForbiddenException, Inject, Injectable, UnauthorizedException } from "@nestjs/common";
import { alcancaPlataforma, gruposDaPolitica, type PoliticaDeDuasEtapas, type SegurancaDaConta } from "@plugga/shared";

import type { AuthPrincipal } from "../core/auth/auth.types";
import { AuthRepository } from "./auth.repository";
import { LimitadorLogin } from "./limitador/limitador-login.service";
import { PasswordService } from "./password.service";
import { SegurancaRepository } from "./seguranca.repository";

/** Segurança da própria conta e a política de duas etapas da equipe. */
@Injectable()
export class SegurancaService {
  constructor(
    @Inject(SegurancaRepository) private readonly repository: SegurancaRepository,
    @Inject(AuthRepository) private readonly usuarios: AuthRepository,
    @Inject(PasswordService) private readonly senhas: PasswordService,
    @Inject(LimitadorLogin) private readonly limitador: LimitadorLogin,
  ) {}

  async ler(principal: AuthPrincipal): Promise<SegurancaDaConta> {
    if (principal.kind !== "user") throw new UnauthorizedException("Sessão de pessoa necessária.");
    const [politica, senhaAlteradaEm] = await Promise.all([this.repository.politica(), this.repository.senhaAlteradaEm(principal.id)]);
    return {
      politica,
      senhaAlteradaEm: senhaAlteradaEm?.toISOString() ?? null,
      podeEditarPolitica: alcancaPlataforma(principal.acesso, "admin"),
      exigida: gruposDaPolitica(principal.acesso).some((grupo) => politica[grupo]),
    };
  }

  async gravarPolitica(principal: AuthPrincipal, politica: PoliticaDeDuasEtapas): Promise<SegurancaDaConta> {
    if (principal.kind !== "user" || !alcancaPlataforma(principal.acesso, "admin")) {
      throw new ForbiddenException("Só administradores mudam a política da equipe.");
    }
    // Quem ainda deve as duas etapas não pode se livrar delas afrouxando a regra.
    if (principal.duasEtapasPendentes) throw new ForbiddenException("Ative as duas etapas na sua conta para continuar.");
    if (politica.administradores && !(await this.repository.temSegundoFator(principal.id))) {
      throw new ConflictException("Ative as duas etapas na sua conta antes de exigir dos administradores.");
    }
    await this.repository.gravarPolitica(principal.id, politica);
    return this.ler(principal);
  }

  /** Antes de desativar: a política permite, e a senha confere (para quem tem senha). O código é conferido pelo MfaService. */
  async conferirDesativacao(principal: AuthPrincipal, senha: string | undefined, ip: string | undefined): Promise<void> {
    if ((await this.ler(principal)).exigida) throw new ConflictException("A política da equipe exige as duas etapas na sua conta.");
    const hash = await this.usuarios.findPasswordHash(principal.id);
    if (!hash) return;
    await this.exigirSenha(principal, hash, senha, ip);
  }

  /** Senha conferida agora vale como login recente para ligar as duas etapas. Conta só do Google não tem essa saída. */
  async confirmarSenha(principal: AuthPrincipal, senha: string, ip: string | undefined): Promise<void> {
    const hash = await this.usuarios.findPasswordHash(principal.id);
    if (!hash) throw new BadRequestException("Esta conta entra pelo Google e não tem senha.");
    await this.exigirSenha(principal, hash, senha, ip);
  }

  /** Erro conta no mesmo limite do login, para a tela não virar via de tentativa. */
  private async exigirSenha(principal: AuthPrincipal, hash: string, senha: string | undefined, ip: string | undefined): Promise<void> {
    if (senha && (await this.senhas.verify(hash, senha))) return;
    if (senha) {
      const pessoa = await this.usuarios.findUserById(principal.id);
      if (pessoa) await this.limitador.penalizar(pessoa.email, ip);
    }
    throw new BadRequestException(senha ? "A senha atual não confere." : "Informe a senha atual.");
  }
}
