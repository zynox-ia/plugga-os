import { Inject, Injectable, UnauthorizedException } from "@nestjs/common";
import {
  caixaDeNotificacoesSchema, categoriasDeNotificacao, escolhaPadrao, preferenciasDeNotificacaoSchema, recebeCategoria,
  type Acesso, type CaixaDeNotificacoes, type EdicaoDePreferencias, type MarcarLidas, type PreferenciasDeNotificacao,
} from "@plugga/shared";

import { NaoEncontrado, RequisicaoInvalida } from "../common/errors/dominio";
import type { AuthPrincipal } from "../core/auth/auth.types";
import { EmailPort } from "../email/email.port";
import { NotificacoesRepository } from "./notificacoes.repository";

/** Cada pessoa vê e escolhe só o que é dela: o id sai sempre da sessão. */
@Injectable()
export class NotificacoesService {
  constructor(
    @Inject(NotificacoesRepository) private readonly repository: NotificacoesRepository,
    @Inject(EmailPort) private readonly email: EmailPort,
  ) {}

  async caixa(principal: AuthPrincipal): Promise<CaixaDeNotificacoes> {
    const { itens, naoLidas } = await this.repository.caixa(this.pessoa(principal).id);
    return caixaDeNotificacoesSchema.parse({
      naoLidas,
      itens: itens.map(({ criadaEm, lidaEm, ...item }) => ({ ...item, em: criadaEm.toISOString(), lida: lidaEm !== null })),
    });
  }

  async marcarLidas(principal: AuthPrincipal, { ids }: MarcarLidas): Promise<CaixaDeNotificacoes> {
    await this.repository.marcarLidas(this.pessoa(principal).id, ids);
    return this.caixa(principal);
  }

  async preferencias(principal: AuthPrincipal): Promise<PreferenciasDeNotificacao> {
    const { id, acesso } = this.pessoa(principal);
    const [contato, gravadas, ativo] = await Promise.all([this.repository.contato(id), this.repository.escolhas(id), this.email.ativo()]);
    if (!contato) throw new NaoEncontrado("Pessoa não encontrada.");
    return preferenciasDeNotificacaoSchema.parse({
      canais: { email: { endereco: contato.email, ativo }, celular: contato.celular },
      escolhas: categoriasDeNotificacao.filter((categoria) => recebeCategoria(acesso, categoria)).map((categoria) => gravadas.get(categoria) ?? escolhaPadrao(categoria)),
    });
  }

  async gravar(principal: AuthPrincipal, { escolhas }: EdicaoDePreferencias): Promise<PreferenciasDeNotificacao> {
    const { id, acesso } = this.pessoa(principal);
    if (escolhas.some(({ categoria }) => !recebeCategoria(acesso, categoria))) throw new RequisicaoInvalida("Este aviso não chega para o seu acesso.");
    await this.repository.gravarEscolhas(id, escolhas);
    return this.preferencias(principal);
  }

  private pessoa(principal: AuthPrincipal): { id: string; acesso: Acesso } {
    if (principal.kind !== "user" || !principal.acesso) throw new UnauthorizedException("Sessão de pessoa necessária.");
    return { id: principal.id, acesso: principal.acesso };
  }
}
