import { ForbiddenException, Inject, Injectable, Logger } from "@nestjs/common";
import {
  authAcknowledgementSchema,
  acoesConcedidas,
  alcancaTela,
  podeNoRecurso,
  recursosDoDepartamento,
  telasPorDepartamento,
  departamentos as todosOsDepartamentos,
  eventNames,
  listaDaEquipeSchema,
  membroDaEquipeSchema,
  papelDoAcesso,
  type Acesso,
  type AcessoADepartamento,
  type AuthAcknowledgement,
  type ConsultaDaEquipe,
  type CriacaoDeAgente,
  type ConviteDaEquipe,
  type Departamento,
  type EdicaoDeMembro,
  type EscopoDaEquipe,
  type ReativacaoDeMembro,
  type ListaDaEquipe,
  type MembroDaEquipe,
  type PapelDaEquipe,
} from "@plugga/shared";

import { AuditPort } from "../audit/audit.port";
import { Conflito, EstadoInvalido, NaoEncontrado, ServicoIndisponivel } from "../common/errors/dominio";
import type { AuthPrincipal } from "../core/auth/auth.types";
import { SessionCache } from "../core/auth/session-cache";
import { AuthTokenIssuer } from "./auth-token-issuer.service";
import { AuthRepository, type TeamMemberRecord } from "./auth.repository";
import { SessionService } from "./session.service";
import { descreverNavegador } from "./navegador";
import { exigeCriacaoDeAgente, exigeGestaoDeAgente } from "./gestao-de-agentes";

/** Quem está agindo, relido do banco a cada chamada. */
interface Ator {
  acesso: Acesso;
  id: string;
  papel: PapelDaEquipe;
  /** Departamentos em que o ator é gerente. Vazio para admin e desenvolvedor. */
  gerencia: Set<Departamento>;
}

const CONCEDIVEIS: Record<PapelDaEquipe, PapelDaEquipe[]> = {
  desenvolvedor: ["desenvolvedor", "admin", "gerente", "membro", "leitura"],
  admin: ["admin", "gerente", "membro", "leitura"],
  gerente: ["membro", "leitura"],
  membro: [],
  leitura: [],
};

/**
 * Equipe e acessos. A escada:
 *
 * - desenvolvedor vê, convida e edita qualquer pessoa, com qualquer papel;
 * - admin vê e edita todo mundo menos desenvolvedores, e dá admin, gerente e
 *   membro em qualquer departamento;
 * - gerente vê quem está nos departamentos que gere, convida e edita só
 *   membros e leitores desses departamentos, nunca acima do que ele mesmo
 *   pode, e não desativa ninguém;
 * - membro e leitura não gerem equipe.
 *
 * Ninguém edita o próprio acesso: subir de degrau sozinho é escalar privilégio,
 * e descer sozinho pode deixar a plataforma sem admin. O escopo é sempre relido
 * do banco, nunca da sessão: um acesso revogado vale na requisição seguinte.
 */
@Injectable()
export class EquipeService {
  private readonly logger = new Logger(EquipeService.name);

  constructor(
    @Inject(AuthRepository) private readonly repository: AuthRepository,
    @Inject(AuthTokenIssuer) private readonly tokens: AuthTokenIssuer,
    @Inject(SessionService) private readonly sessions: SessionService,
    @Inject(AuditPort) private readonly audit: AuditPort,
    @Inject(SessionCache) private readonly cache: SessionCache,
  ) {}

  async listar(principal: AuthPrincipal, consulta: ConsultaDaEquipe): Promise<ListaDaEquipe> {
    const ator = await this.ator(principal);
    this.exigeGestao(ator);
    const membros = await this.repository.listMembers(consulta);
    return listaDaEquipeSchema.parse({
      membros: membros.filter((membro) => this.enxerga(ator, membro)).map((membro) => this.paraMembro(ator, membro)),
      escopo: this.escopo(ator),
    });
  }

  async validarCriacaoDeAgente(principal: AuthPrincipal, input: CriacaoDeAgente): Promise<void> {
    exigeCriacaoDeAgente(principal, await this.repository.findUserById(principal.id), input);
  }

  async validarGestaoDeAgente(principal: AuthPrincipal, userId: string): Promise<void> {
    exigeGestaoDeAgente(principal, await this.repository.findUserById(principal.id), await this.repository.findUserById(userId));
  }

  async apresentarAgente(principal: AuthPrincipal, registro: TeamMemberRecord): Promise<MembroDaEquipe> {
    return this.paraMembro(await this.ator(principal), registro);
  }

  /** A foto segue a lista: quem a pessoa não vê responde como inexistente. */
  async conferirVisivel(principal: AuthPrincipal, userId: string): Promise<void> {
    const alvo = await this.repository.findUserById(userId);
    if (!alvo || !this.enxerga(await this.ator(principal), alvo)) throw new NaoEncontrado("Pessoa não encontrada.");
  }

  async convidar(principal: AuthPrincipal, convite: ConviteDaEquipe): Promise<MembroDaEquipe> {
    const ator = await this.ator(principal);
    this.exigeGestao(ator);
    this.exigeConcedivel(ator, convite.acesso);

    const existente = await this.repository.findUserByEmail(convite.email);
    if (existente?.tipo === "agente_ia") throw new Conflito("Este cadastro pertence a uma identidade de IA.");
    if (existente && existente.status !== "removed") {
      throw new Conflito("Já existe uma pessoa com este e-mail.");
    }
    const criado = await this.repository.createInvitedMember({
      email: convite.email,
      name: convite.name,
      acesso: convite.acesso,
    }, ator.id);
    await this.enviarLink(criado);
    return this.paraMembro(ator, (await this.repository.findUserById(criado.id)) ?? criado);
  }

  async editarAcesso(principal: AuthPrincipal, userId: string, acesso: Acesso): Promise<MembroDaEquipe> {
    const ator = await this.ator(principal);
    this.exigeGestao(ator);
    const alvo = await this.alvoEditavel(ator, userId);
    if (alvo.tipo === "agente_ia" && (acesso.plataforma !== null || acesso.departamentos.length !== 1 ||
      acesso.departamentos[0]?.departamento !== alvo.acesso.departamentos[0]?.departamento || acesso.departamentos[0]?.nivel !== "membro")) {
      throw new ForbiddenException("O agente deve permanecer membro do seu departamento.");
    }
    acesso = { ...acesso, departamentos: acesso.departamentos.map((entrada) => ({
      ...entrada, telas: entrada.telas ?? alvo.acesso.departamentos.find((anterior) => anterior.departamento === entrada.departamento)?.telas ?? [],
    })) };
    this.exigeConcedivel(ator, acesso);

    // O último admin é conferido no repositório, na mesma transação (FR-029).
    const atualizado = await this.repository.replaceAcesso(alvo.id, acesso, ator.id);
    if (!atualizado) {
      throw new NaoEncontrado("Pessoa não encontrada.");
    }
    // Sem isto o acesso antigo continuaria valendo pelo TTL do cache de sessão.
    await this.cache.invalidateAllForUser(alvo.id);
    await this.avisarNovoAcesso(alvo, atualizado);
    return this.paraMembro(ator, atualizado);
  }

  /** Nome e, quando vier, o acesso. O e-mail é a identidade da pessoa e não muda por aqui. */
  async editar(principal: AuthPrincipal, userId: string, edicao: EdicaoDeMembro): Promise<MembroDaEquipe> {
    const ator = await this.ator(principal);
    this.exigeGestao(ator);
    const alvo = await this.alvoEditavel(ator, userId);
    // O acesso vai primeiro: é o que pode ser recusado, e aí o nome também não muda.
    let membro = edicao.acesso ? await this.editarAcesso(principal, userId, edicao.acesso) : this.paraMembro(ator, alvo);
    if (edicao.name !== alvo.name) {
      const renomeado = await this.repository.renameUser(userId, edicao.name, ator.id);
      if (!renomeado) throw new NaoEncontrado("Pessoa não encontrada.");
      await this.cache.invalidateAllForUser(userId);
      membro = this.paraMembro(ator, renomeado);
    }
    return membro;
  }

  /** De volta com o acesso que tinha, ou com o que vier. Quem nunca definiu senha recebe outro convite. */
  async reativar(principal: AuthPrincipal, userId: string, { acesso }: ReativacaoDeMembro): Promise<MembroDaEquipe> {
    const ator = await this.ator(principal);
    this.exigeGestao(ator);
    const alvo = await this.repository.findUserById(userId);
    if (!alvo || !this.enxerga(ator, alvo)) throw new NaoEncontrado("Pessoa não encontrada.");
    if (!this.podeReativar(ator, alvo)) throw new ForbiddenException("only an admin or developer can reactivate someone else");
    // Com a conta ainda fechada, para o acesso antigo não valer nem por um instante.
    if (acesso) await this.editarAcesso(principal, userId, acesso);
    const reativado = await this.repository.reactivateUser(userId, ator.id);
    if (!reativado) throw new EstadoInvalido("Esta conta já está ativa.");
    if (reativado.status === "invited") await this.enviarLink(reativado);
    return this.paraMembro(ator, (await this.repository.findUserById(userId)) ?? reativado);
  }

  async cancelarConvite(principal: AuthPrincipal, userId: string): Promise<AuthAcknowledgement> {
    const ator = await this.ator(principal);
    this.exigeGestao(ator);
    const alvo = await this.alvoEditavel(ator, userId);
    if (alvo.status !== "invited" || !(await this.repository.cancelInvite(userId, ator.id))) {
      throw new EstadoInvalido("Este convite não está mais pendente.");
    }
    return authAcknowledgementSchema.parse({ ok: true });
  }

  /** O acesso já mudou: um e-mail que não sai fica no log e não desfaz nada. */
  private async avisarNovoAcesso(antes: TeamMemberRecord, depois: TeamMemberRecord): Promise<void> {
    if (depois.status !== "active" || JSON.stringify(antes.acesso) === JSON.stringify(depois.acesso)) return;
    try {
      await this.tokens.sendAccessChanged(depois);
    } catch {
      this.logger.warn("o aviso de novo acesso não pôde ser enviado");
    }
  }

  async desativar(principal: AuthPrincipal, userId: string): Promise<AuthAcknowledgement> {
    const ator = await this.ator(principal);
    const alvo = await this.repository.findUserById(userId);
    if (!alvo || !this.enxerga(ator, alvo)) {
      throw new NaoEncontrado("Pessoa não encontrada.");
    }
    if (!this.podeDesativar(ator, alvo)) {
      throw new ForbiddenException("only an admin or developer can deactivate someone else");
    }
    // Último admin: regra no repositório, na mesma transação (FR-029).
    const desativado = await this.repository.deactivateUser(userId, ator.id);
    if (!desativado) {
      throw new NaoEncontrado("Pessoa não encontrada.");
    }
    await this.sessions.revokeAllForUser(userId);
    return authAcknowledgementSchema.parse({ ok: true });
  }

  async reenviarConvite(principal: AuthPrincipal, userId: string): Promise<AuthAcknowledgement> {
    const ator = await this.ator(principal);
    this.exigeGestao(ator);
    const alvo = await this.alvoEditavel(ator, userId);
    if (alvo.tipo === "agente_ia") throw new ForbiddenException("Agentes usam credenciais próprias, sem convite ou redefinição de senha.");
    if (alvo.status !== "invited" && alvo.status !== "active") {
      throw new EstadoInvalido("A conta precisa estar ativa ou com convite pendente.");
    }
    await this.enviarLink(alvo);
    await this.audit.appendEvent({
      eventName: alvo.status === "invited" ? eventNames.authInviteResent : eventNames.authResetRequested,
      entityType: "user",
      entityId: userId,
      actorType: "user",
      actorId: ator.id,
      payload: {},
      occurredAt: new Date(),
    });
    return authAcknowledgementSchema.parse({ ok: true });
  }

  private async enviarLink(alvo: TeamMemberRecord): Promise<void> {
    try {
      if (alvo.status === "invited") await this.tokens.sendInvite(alvo);
      else await this.tokens.sendReset(alvo);
    } catch {
      throw new ServicoIndisponivel("Cadastro preservado. Não foi possível enviar o e-mail; tente Enviar link de acesso na lista.");
    }
  }

  async remover(principal: AuthPrincipal, userId: string): Promise<AuthAcknowledgement> {
    const ator = await this.ator(principal);
    const alvo = await this.repository.findUserById(userId);
    if (!alvo || !this.enxerga(ator, alvo)) throw new NaoEncontrado("Pessoa não encontrada.");
    if (!this.podeRemover(ator, alvo)) throw new ForbiddenException("member is outside the actor's scope");
    await this.repository.removeUser(userId, ator.id);
    await this.sessions.revokeAllForUser(userId);
    return authAcknowledgementSchema.parse({ ok: true });
  }

  private async ator(principal: AuthPrincipal): Promise<Ator> {
    if (principal.kind !== "user") throw new ForbiddenException("Agentes não gerem a equipe.");
    const registro = await this.repository.findUserById(principal.id);
    if (!registro) {
      throw new ForbiddenException("principal is not a known user");
    }
    const papel = papelDoAcesso(registro.acesso);
    return {
      acesso: registro.acesso,
      id: registro.id,
      papel,
      gerencia: new Set(
        papel === "gerente"
          ? registro.acesso.departamentos.filter((entrada) => entrada.nivel === "gerente").map((entrada) => entrada.departamento)
          : [],
      ),
    };
  }

  private exigeGestao(ator: Ator): void {
    if (ator.papel === "membro" || ator.papel === "leitura") {
      throw new ForbiddenException("principal does not manage a team");
    }
  }

  /** Quem aparece na lista do ator. O gerente vê quem divide departamento com ele. */
  private enxerga(ator: Ator, alvo: TeamMemberRecord): boolean {
    if (alvo.status === "removed") return false;
    if (alvo.id === ator.id) return true;
    switch (ator.papel) {
      case "desenvolvedor":
        return true;
      case "admin":
        return alvo.acesso.plataforma !== "desenvolvedor";
      case "gerente":
        return (
          alvo.acesso.plataforma === null &&
          alvo.acesso.departamentos.some((entrada) => ator.gerencia.has(entrada.departamento))
        );
      default:
        return false;
    }
  }

  /**
   * Editar substitui o acesso inteiro, então o gerente só edita quem cabe todo
   * no que ele gere e é membro em tudo: mexer em alguém que também está em
   * outro departamento apagaria uma concessão que ele não pode refazer, e
   * mexer em outro gerente seria rebaixá-lo.
   */
  private podeEditar(ator: Ator, alvo: TeamMemberRecord): boolean {
    if (alvo.id === ator.id) return false;
    switch (ator.papel) {
      case "desenvolvedor":
        return true;
      case "admin":
        return alvo.acesso.plataforma !== "desenvolvedor";
      case "gerente":
        return (
          alvo.acesso.plataforma === null &&
          alvo.acesso.departamentos.length > 0 &&
          alvo.acesso.departamentos.every(
            (entrada) => entrada.nivel !== "gerente" && ator.gerencia.has(entrada.departamento) && this.cabeNoAlcance(ator, entrada),
          )
        );
      default:
        return false;
    }
  }

  /** Nem tela nem ação além das que o próprio ator tem. */
  private cabeNoAlcance(ator: Ator, entrada: AcessoADepartamento): boolean {
    return (entrada.telas ?? telasPorDepartamento[entrada.departamento]).every((tela) => alcancaTela(ator.acesso, tela)) &&
      recursosDoDepartamento(entrada.departamento).every((recurso) =>
        acoesConcedidas(entrada, recurso).every((acao) => podeNoRecurso(ator.acesso, recurso, acao)));
  }

  private podeReativar(ator: Ator, alvo: TeamMemberRecord): boolean {
    return alvo.status === "disabled" && alvo.id !== ator.id &&
      (ator.papel === "desenvolvedor" || (ator.papel === "admin" && alvo.acesso.plataforma !== "desenvolvedor"));
  }

  private podeDesativar(ator: Ator, alvo: TeamMemberRecord): boolean {
    if (alvo.id === ator.id || alvo.status === "disabled") return false;
    if (ator.papel === "desenvolvedor") return true;
    return ator.papel === "admin" && alvo.acesso.plataforma !== "desenvolvedor";
  }

  private podeRemover(ator: Ator, alvo: TeamMemberRecord): boolean {
    return alvo.id !== ator.id && alvo.status !== "removed" &&
      (ator.papel === "desenvolvedor" || (ator.papel === "admin" && alvo.acesso.plataforma !== "desenvolvedor"));
  }

  private async alvoEditavel(ator: Ator, userId: string): Promise<TeamMemberRecord> {
    const alvo = await this.repository.findUserById(userId);
    // Quem o ator não enxerga responde como inexistente: o admin não descobre
    // desenvolvedores, nem o gerente pessoas de outros departamentos.
    if (!alvo || !this.enxerga(ator, alvo)) {
      throw new NaoEncontrado("Pessoa não encontrada.");
    }
    if (!this.podeEditar(ator, alvo)) {
      throw new ForbiddenException(
        alvo.id === ator.id ? "no one edits their own access" : "member is outside the actor's scope",
      );
    }
    return alvo;
  }

  private exigeConcedivel(ator: Ator, acesso: Acesso): void {
    if (!CONCEDIVEIS[ator.papel].includes(papelDoAcesso(acesso))) {
      throw new ForbiddenException(`role ${papelDoAcesso(acesso)} is above what the actor can grant`);
    }
    if (ator.papel === "gerente") {
      const fora = acesso.departamentos.find(
        (entrada) => entrada.nivel === "gerente" || !ator.gerencia.has(entrada.departamento),
      );
      if (fora) {
        throw new ForbiddenException(`department ${fora.departamento} is outside the manager's scope`);
      }
      if (acesso.departamentos.some((entrada) => !this.cabeNoAlcance(ator, entrada))) {
        throw new ForbiddenException("screen or action is outside the manager's scope");
      }
    }
  }

  private escopo(ator: Ator): EscopoDaEquipe {
    return {
      telasConcediveis: Object.values(telasPorDepartamento).flat().filter((tela) => alcancaTela(ator.acesso, tela)),
      papel: ator.papel,
      podeConvidar: CONCEDIVEIS[ator.papel].length > 0,
      papeisConcediveis: CONCEDIVEIS[ator.papel],
      departamentos:
        ator.papel === "gerente"
          ? todosOsDepartamentos.filter((departamento) => ator.gerencia.has(departamento))
          : CONCEDIVEIS[ator.papel].length === 0
            ? []
            : [...todosOsDepartamentos],
    };
  }

  private paraMembro(ator: Ator, registro: TeamMemberRecord): MembroDaEquipe {
    const podeEditar = this.podeEditar(ator, registro);
    return membroDaEquipeSchema.parse({
      id: registro.id,
      email: registro.email,
      name: registro.name,
      status: registro.status,
      tipo: registro.tipo ?? "pessoa",
      acesso: registro.acesso,
      createdAt: registro.createdAt.toISOString(),
      fotoEm: registro.fotoEm?.toISOString() ?? null,
      ultimoAcessoEm: registro.ultimoAcessoEm?.toISOString() ?? null,
      dispositivo: descreverNavegador(registro.navegador),
      duasEtapas: registro.duasEtapas ?? false,
      convite: registro.convite ? { enviadoEm: registro.convite.enviadoEm.toISOString(), expiraEm: registro.convite.expiraEm.toISOString() } : null,
      inativo: registro.inativo ? { desde: registro.inativo.desde.toISOString(), por: registro.inativo.por } : null,
      podeEditar,
      podeDesativar: this.podeDesativar(ator, registro),
      podeRemover: this.podeRemover(ator, registro),
      podeReativar: this.podeReativar(ator, registro),
      podeCancelarConvite: podeEditar && registro.status === "invited",
      podeReenviarConvite: registro.tipo !== "agente_ia" && podeEditar && (registro.status === "invited" || registro.status === "active"),
    });
  }
}
