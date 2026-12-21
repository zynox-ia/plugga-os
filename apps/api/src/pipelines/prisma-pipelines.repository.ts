import { Inject, Injectable } from "@nestjs/common";
import { Prisma, type ActorType } from "@prisma/client";
import {
  companyKeys,
  listPipelinesResponseSchema,
  pipelinePeopleResponseSchema,
  pipelineSchema,
  type CompanyKey,
  type CreatePipelineRequest,
  type ListPipelinesQuery,
  type ListPipelinesResponse,
  type NomeDeEventoAuditavel,
  type Pipeline,
  type PipelineMemberInput,
  type PipelinePeopleQuery,
  type PipelinePeopleResponse,
  type UpdatePipelineRequest,
} from "@plugga/shared";

import { AuditAppender } from "../audit/audit-appender";
import { AcessoNegado, Conflito, EstadoInvalido, NaoEncontrado, RequisicaoInvalida } from "../common/errors/dominio";
import type { AuthPrincipal } from "../core/auth/auth.types";
import { PrismaService } from "../prisma/prisma.service";
import { lerAcessoComercial, pessoaElegivelParaPipelines } from "./acesso-comercial";
import { PipelinesRepository } from "./pipelines.repository";
import { travarPipelines } from "./travar-pipelines";
import { configurarCampos, lerCampos, type ContagensDeCampos } from "./custom-fields.rules";
import { contarValores, removerValores } from "./custom-fields.persistence";
import { contarNegociosDosPipelines } from "./pipeline-counts.persistence";
import { configurarPerfilDeProcesso, lerPerfilDeProcesso, problemaDasEtapasDoProcesso } from "./solar-profile.rules";
import { executarTransicaoNegocio, travarNegociosDaConfiguracao } from "../negocios/transicao-negocio.persistence";
import {
  alteracoes,
  idsDesconhecidos,
  idsRemovidos,
  podeConfigurar,
  podeCriarEm,
  podeVer,
  problemasDosDestinos,
  trocaEmpresaComNegocios,
  type AcessoComercial,
} from "./pipelines.rules";

const COMPLETO = {
  stages: { orderBy: { position: "asc" }, include: { _count: { select: { deals: true } } } },
  tags: { orderBy: { position: "asc" } },
  lossReasons: { orderBy: { position: "asc" } },
  members: { include: { user: { select: { id: true, name: true } } }, orderBy: { user: { name: "asc" } } },
  updatedBy: { select: { id: true, name: true } },
  _count: { select: { deals: true } },
} satisfies Prisma.PipelineInclude;

// Contagens aninhadas repetem a leitura/RLS de deals por relação. A listagem
// carrega só definições e agrega negócios uma vez por lote de pipelines.
const PARA_LISTAGEM = {
  ...COMPLETO,
  stages: { orderBy: { position: "asc" } },
  _count: false,
} satisfies Prisma.PipelineInclude;

type LinhaDePipeline = Prisma.PipelineGetPayload<{ include: typeof COMPLETO }>;

const NAO_ENCONTRADO = "Pipeline não encontrado.";
const NOME_REPETIDO = "Já existe um pipeline com este nome nesta empresa.";
const VERSAO_DESATUALIZADA = "Outra pessoa alterou este pipeline enquanto você editava. Reabra para ver a versão atual.";
const PIPELINES_POR_LOTE = 25;

function paraPipeline(linha: LinhaDePipeline, canConfigure: boolean, counts: ContagensDeCampos = {}, usoDasEtiquetas?: ReadonlyMap<string, number>, valorEmAberto?: string): Pipeline {
  return pipelineSchema.parse({
    processProfile: lerPerfilDeProcesso(linha.processProfile),
    fields: lerCampos(linha.fields).map((field) => ({ ...field, valueCount: counts[field.id]?.count ?? 0 })),
    id: linha.id,
    companyId: linha.companyId,
    name: linha.name,
    description: linha.description,
    valueLabel: linha.valueLabel,
    color: linha.color,
    wonLabel: linha.wonLabel,
    lostLabel: linha.lostLabel,
    archivedAt: linha.archivedAt?.toISOString() ?? null,
    updatedAt: linha.updatedAt.toISOString(),
    updatedBy: linha.updatedBy,
    stages: linha.stages.map(({ id, name, color, position, staleAfterDays, asksClientConversion, _count }) => ({
      id,
      name,
      color,
      position,
      staleAfterDays,
      asksClientConversion,
      dealCount: _count.deals,
    })),
    tags: linha.tags.map(({ id, name, color }) => ({ id, name, color, ...(usoDasEtiquetas ? { dealCount: usoDasEtiquetas.get(id) ?? 0 } : {}) })),
    lossReasons: linha.lossReasons.map(({ id, name, asksRevisitDate }) => ({ id, name, asksRevisitDate })),
    members: linha.members.map((m) => ({ userId: m.userId, name: m.user.name, role: m.role })),
    dealCount: linha._count.deals,
    ...(valorEmAberto !== undefined ? { openValue: valorEmAberto } : {}),
    canConfigure,
  });
}

const comPosicao = <T>(itens: readonly T[]) => itens.map((item, position) => ({ ...item, position }));

@Injectable()
export class PrismaPipelinesRepository extends PipelinesRepository {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(AuditAppender) private readonly auditoria: AuditAppender,
  ) {
    super();
  }

  async list(principal: AuthPrincipal, query: ListPipelinesQuery = {}): Promise<ListPipelinesResponse> {
    const acesso = await this.acessoDe(principal.id);
    if (!acesso.podeOperar) throw new AcessoNegado("Sem acesso aos pipelines do CRM.");
    // Lotes internos limitam cada transação RLS. A tela de vendas exclui
    // arquivados antes de carregar definições e calcular contagens.
    const filtroDeStatus = query.status === "active" ? { archivedAt: null } : undefined;
    const ids = query.pipelineId ? [query.pipelineId.toLowerCase()] : await this.prisma.comContexto(async (tx) =>
      (await tx.pipeline.findMany({
        ...(filtroDeStatus && { where: filtroDeStatus }), select: { id: true }, orderBy: { createdAt: "asc" },
      })).map(({ id }) => id));
    const porId = new Map<string, Pipeline>();
    for (let offset = 0; offset < ids.length; offset += PIPELINES_POR_LOTE) {
      const lote = ids.slice(offset, offset + PIPELINES_POR_LOTE);
      const pipelines = await this.prisma.comContexto(async (tx) => {
        const definitions = await tx.pipeline.findMany({
          where: { id: query.pipelineId ?? { in: lote }, ...filtroDeStatus },
          orderBy: { createdAt: "asc" },
          include: PARA_LISTAGEM,
        });
        const totals = await contarNegociosDosPipelines(tx, definitions.map((pipeline) => pipeline.id));
        const counts = await contarValores(tx, definitions.flatMap((linha) => lerCampos(linha.fields)));
        return definitions.map((pipeline) => paraPipeline({
          ...pipeline,
          _count: { deals: totals.pipelines.get(pipeline.id) ?? 0 },
          stages: pipeline.stages.map((stage) => ({ ...stage, _count: { deals: totals.stages.get(stage.id) ?? 0 } })),
        }, podeConfigurar(acesso, principal.id, pipeline), counts, totals.tags, totals.valorEmAberto.get(pipeline.id) ?? "0.00"));
      });
      for (const pipeline of pipelines) porId.set(pipeline.id, pipeline);
    }
    return listPipelinesResponseSchema.parse({
      pipelines: ids.flatMap((id) => porId.has(id) ? [porId.get(id)!] : []),
      responsaveis: (await this.people({ companyId: "plugga" }, principal)).people,
      canCreateIn: companyKeys.filter((empresa) => podeCriarEm(acesso, empresa)),
    });
  }

  async people(_query: PipelinePeopleQuery, principal: AuthPrincipal): Promise<PipelinePeopleResponse> {
    const acesso = await this.acessoDe(principal.id);
    if (!acesso.podeOperar) throw new AcessoNegado("Sem acesso aos pipelines do CRM.");
    const pessoas = await this.prisma.comContexto((tx) => tx.user.findMany({
      where: pessoaElegivelParaPipelines,
      orderBy: { name: "asc" },
      select: { id: true, name: true },
    }));
    return pipelinePeopleResponseSchema.parse({ people: pessoas });
  }

  async create(input: CreatePipelineRequest, principal: AuthPrincipal): Promise<Pipeline> {
    const acesso = await this.acessoDe(principal.id);
    if (!podeCriarEm(acesso, input.companyId)) throw new AcessoNegado("Só o gerente do CRM cria pipelines.");
    await this.garantirNomeLivre(input.companyId, input.name);

    const { stages, tags, lossReasons, members, fields, processProfile, ...gerais } = input;
    this.garantirSemEquipe(members);
    const id = await this.comNomeUnico(() =>
      this.prisma.comContexto(async (tx) => {
        const definitions = configurarCampos([], fields ?? [], [], {});
        const profile = configurarPerfilDeProcesso(null, processProfile, definitions);
        const criado = await tx.pipeline.create({
          data: {
            ...gerais,
            fields: definitions,
            processProfile: profile ?? Prisma.DbNull,
            updatedById: principal.id,
            stages: { create: comPosicao(stages.map(({ name, color, staleAfterDays, asksClientConversion }) => ({ name, color, staleAfterDays, asksClientConversion }))) },
            tags: { create: comPosicao(tags.map(({ name, color }) => ({ name, color }))) },
            lossReasons: { create: comPosicao(lossReasons.map(({ name, asksRevisitDate }) => ({ name, asksRevisitDate }))) },
          },
          select: { id: true },
        });
        await this.registrar(tx, "commercial.pipeline.created", criado.id, input.companyId, principal, {
          etapas: stages.length,
          etiquetas: tags.length,
          motivosDePerda: lossReasons.length,
        });
        return criado.id;
      }),
    );
    return this.lerParaQuemPediu(id, principal.id, acesso);
  }

  async update(id: string, input: UpdatePipelineRequest, principal: AuthPrincipal): Promise<Pipeline> {
    const acesso = await this.acessoDe(principal.id);
    const atual = await this.lerVisivel(id, principal.id, acesso);
    if (!atual.canConfigure) throw new AcessoNegado("É necessário acesso de gestão do CRM para configurar pipelines.");
    // Tela desatualizada recebe o motivo certo antes de qualquer outra checagem (ids de etapas já excluídas, por exemplo).
    if (new Date(input.updatedAt).getTime() !== new Date(atual.updatedAt).getTime()) throw new EstadoInvalido(VERSAO_DESATUALIZADA);
    // Com negócios, a troca leva os negócios junto e precisa da confirmação explícita; em qualquer caso, só quem gere as duas.
    if (trocaEmpresaComNegocios(atual, input.companyId, input.confirmedCompanyChange === true)) {
      throw new RequisicaoInvalida("Este pipeline tem negócios. Confirme que eles passam para a outra empresa junto com o pipeline.", [
        { campo: "companyId", problema: "confirme a migração dos negócios para a nova empresa" },
      ]);
    }
    if (input.companyId !== atual.companyId && !(podeCriarEm(acesso, atual.companyId) && podeCriarEm(acesso, input.companyId))) {
      throw new AcessoNegado("Só o gerente do CRM troca a empresa do pipeline.");
    }

    const desconhecidos = [
      ...idsDesconhecidos(atual.stages.map((e) => e.id), input.stages),
      ...idsDesconhecidos(atual.tags.map((e) => e.id), input.tags),
      ...idsDesconhecidos(atual.lossReasons.map((e) => e.id), input.lossReasons),
    ];
    if (desconhecidos.length > 0) throw new RequisicaoInvalida("A configuração enviada não corresponde a este pipeline. Reabra e tente de novo.");
    const semDestino = problemasDosDestinos(atual.stages, input.stages, input.stageDestinations);
    if (semDestino.length > 0) {
      throw new RequisicaoInvalida(semDestino[0]!, semDestino.map((problema) => ({ campo: "stageDestinations", problema })));
    }
    if (input.name.toLocaleLowerCase("pt-BR") !== atual.name.toLocaleLowerCase("pt-BR") || input.companyId !== atual.companyId) {
      await this.garantirNomeLivre(input.companyId, input.name, id);
    }

    const { campos, secoes } = alteracoes(atual, input);
    const { stages, tags, lossReasons, members, updatedAt, stageDestinations, fields, confirmedFieldRemovals, confirmedCompanyChange, processProfile, ...gerais } = input;
    this.garantirSemEquipe(members);
    const removidas = idsRemovidos(atual.stages.map((e) => e.id), stages);
    await this.comNomeUnico(() =>
      this.prisma.comContexto(async (tx) => {
        await travarPipelines(tx, [id]);
        const current = await tx.pipeline.findUnique({ where: { id }, select: { fields: true, processProfile: true, updatedAt: true } });
        if (!current) throw new NaoEncontrado(NAO_ENCONTRADO);
        if (current.updatedAt.getTime() !== new Date(updatedAt).getTime()) throw new EstadoInvalido(VERSAO_DESATUALIZADA);
        const definitions = lerCampos(current.fields);
        const counts = fields === undefined ? {} : await contarValores(tx, definitions);
        const next = fields === undefined ? undefined : configurarCampos(definitions, fields, confirmedFieldRemovals ?? [], counts);
        const profile = configurarPerfilDeProcesso(lerPerfilDeProcesso(current.processProfile), processProfile, next ?? definitions);
        const problemaDoProcesso = profile?.activation ? problemaDasEtapasDoProcesso(profile.activation, stages, removidas) : null;
        if (problemaDoProcesso) throw new RequisicaoInvalida(problemaDoProcesso, [{ campo: "stages", problema: problemaDoProcesso }]);
        // Trava otimista: só grava sobre a versão que a tela leu. O banco guarda
        // microssegundos e o ISO da tela só milissegundos, daí o intervalo.
        const lido = new Date(updatedAt);
        const gravado = await tx.pipeline.updateMany({
          where: { id, updatedAt: { gte: lido, lt: new Date(lido.getTime() + 1) } },
          data: { ...gerais, ...(next === undefined ? {} : { fields: next }), processProfile: profile ?? Prisma.DbNull, updatedById: principal.id },
        });
        if (gravado.count === 0) throw new EstadoInvalido(VERSAO_DESATUALIZADA);
        const removedFields = next ? definitions.filter((field) => !next.some((item) => item.id === field.id)) : [];
        await travarNegociosDaConfiguracao(tx, id, removidas, removedFields);
        const realocados = removidas.length ? await tx.deal.findMany({ where: { pipelineId: id, stageId: { in: removidas } }, select: { id: true, stageId: true, version: true }, orderBy: { id: "asc" } }) : [];
        await removerValores(tx, removedFields, principal.id, realocados.map((deal) => deal.id));
        const agora = new Date();
        const moves = realocados.map((negocio) => {
          const destino = stages.find((stage) => stage.id === stageDestinations[negocio.stageId]);
          if (!destino?.id) throw new RequisicaoInvalida("Escolha uma etapa mantida para receber os negócios da etapa removida.");
          return { dealId: negocio.id, version: negocio.version, toStageId: destino.id, toStageName: destino.name };
        });
        await executarTransicaoNegocio(tx, this.auditoria, principal, agora, { kind: "reallocate_batch", pipelineId: id, removedFields, moves });
        await tx.pipelineStage.deleteMany({ where: { pipelineId: id, id: { in: removidas } } });
        for (const [position, { id: etapaId, name, color, staleAfterDays, asksClientConversion }] of stages.entries()) {
          const dados = { name, color, staleAfterDays, asksClientConversion, position };
          if (etapaId) await tx.pipelineStage.update({ where: { id: etapaId }, data: dados });
          else await tx.pipelineStage.create({ data: { ...dados, pipelineId: id } });
        }

        await tx.pipelineTag.deleteMany({ where: { pipelineId: id, id: { in: idsRemovidos(atual.tags.map((e) => e.id), tags) } } });
        for (const [position, { id: etiquetaId, name, color }] of tags.entries()) {
          if (etiquetaId) await tx.pipelineTag.update({ where: { id: etiquetaId }, data: { name, color, position } });
          else await tx.pipelineTag.create({ data: { name, color, position, pipelineId: id } });
        }

        await tx.pipelineLossReason.deleteMany({
          where: { pipelineId: id, id: { in: idsRemovidos(atual.lossReasons.map((e) => e.id), lossReasons) } },
        });
        for (const [position, { id: motivoId, name, asksRevisitDate }] of lossReasons.entries()) {
          if (motivoId) await tx.pipelineLossReason.update({ where: { id: motivoId }, data: { name, asksRevisitDate, position } });
          else await tx.pipelineLossReason.create({ data: { name, asksRevisitDate, position, pipelineId: id } });
        }

        await this.registrar(tx, "commercial.pipeline.updated", id, input.companyId, principal, {
          campos,
          secoes,
          ...(input.companyId !== atual.companyId ? { empresaAnterior: atual.companyId, negociosMigrados: atual.dealCount, migracaoConfirmada: confirmedCompanyChange === true } : {}),
        });
      }),
    );
    return this.lerParaQuemPediu(id, principal.id, acesso);
  }

  archive(id: string, principal: AuthPrincipal): Promise<Pipeline> {
    return this.mudarSituacao(id, principal, true);
  }

  restore(id: string, principal: AuthPrincipal): Promise<Pipeline> {
    return this.mudarSituacao(id, principal, false);
  }

  private async mudarSituacao(id: string, principal: AuthPrincipal, arquivar: boolean): Promise<Pipeline> {
    const acesso = await this.acessoDe(principal.id);
    const atual = await this.lerVisivel(id, principal.id, acesso);
    if (!atual.canConfigure) throw new AcessoNegado("É necessário acesso de gestão do CRM para arquivar ou reativar pipelines.");
    if ((atual.archivedAt !== null) === arquivar) {
      throw new EstadoInvalido(arquivar ? "O pipeline já está arquivado." : "O pipeline já está ativo.");
    }
    await this.prisma.comContexto(async (tx) => {
      await travarPipelines(tx, [id]);
      await tx.pipeline.update({ where: { id }, data: { archivedAt: arquivar ? new Date() : null, updatedById: principal.id } });
      await this.registrar(tx, arquivar ? "commercial.pipeline.archived" : "commercial.pipeline.restored", id, atual.companyId, principal, {});
    });
    return this.lerParaQuemPediu(id, principal.id, acesso);
  }

  private acessoDe(pessoaId: string): Promise<AcessoComercial> {
    return this.prisma.comContexto((tx) => lerAcessoComercial(tx, pessoaId));
  }

  /** Quem não alcança o pipeline recebe "não encontrado": a existência não vaza. */
  private async lerVisivel(id: string, pessoaId: string, acesso: AcessoComercial): Promise<Pipeline> {
    const { linha, counts, usoDasEtiquetas, valorEmAberto } = await this.prisma.comContexto(async (tx) => {
      const definition = await tx.pipeline.findUnique({ where: { id }, include: PARA_LISTAGEM });
      if (!definition) return { linha: null, counts: {}, usoDasEtiquetas: undefined, valorEmAberto: undefined };
      const totals = await contarNegociosDosPipelines(tx, [id]);
      const linha = {
        ...definition, _count: { deals: totals.pipelines.get(id) ?? 0 },
        stages: definition.stages.map((stage) => ({ ...stage, _count: { deals: totals.stages.get(stage.id) ?? 0 } })),
      };
      const counts = await contarValores(tx, lerCampos(linha.fields));
      return { linha, counts, usoDasEtiquetas: totals.tags, valorEmAberto: totals.valorEmAberto.get(id) ?? "0.00" };
    });
    if (!linha || !podeVer(acesso)) throw new NaoEncontrado(NAO_ENCONTRADO);
    return paraPipeline(linha, podeConfigurar(acesso, pessoaId, linha), counts, usoDasEtiquetas, valorEmAberto);
  }

  private async lerParaQuemPediu(id: string, pessoaId: string, acesso: AcessoComercial): Promise<Pipeline> {
    return this.prisma.comContexto(async (tx) => {
      const linha = await tx.pipeline.findUniqueOrThrow({ where: { id }, include: COMPLETO });
      const counts = await contarValores(tx, lerCampos(linha.fields));
      return paraPipeline(linha, podeConfigurar(acesso, pessoaId, linha), counts);
    });
  }

  private garantirSemEquipe(membros: readonly PipelineMemberInput[]): void {
    if (membros.length > 0) throw new RequisicaoInvalida("Gerencie os acessos em Equipe e Acessos.");
  }

  /** O índice único do banco diferencia maiúsculas; a tela não deve. */
  private async garantirNomeLivre(empresa: CompanyKey, nome: string, exceto?: string): Promise<void> {
    const outro = await this.prisma.comContexto((tx) => tx.pipeline.findFirst({
      where: { companyId: empresa, name: { equals: nome, mode: "insensitive" }, ...(exceto ? { id: { not: exceto } } : {}) },
      select: { id: true },
    }));
    if (outro) throw new Conflito(NOME_REPETIDO, [{ campo: "name", problema: "nome já usado nesta empresa" }]);
  }

  /** Corrida entre duas gravações com o mesmo nome: o índice único decide, e a resposta é a mesma da checagem. */
  private async comNomeUnico<T>(gravar: () => Promise<T>): Promise<T> {
    try {
      return await gravar();
    } catch (erro) {
      if (erro instanceof Prisma.PrismaClientKnownRequestError && erro.code === "P2002") throw new Conflito(NOME_REPETIDO);
      throw erro;
    }
  }

  private registrar(
    tx: Prisma.TransactionClient,
    evento: NomeDeEventoAuditavel,
    pipelineId: string,
    empresa: string,
    principal: AuthPrincipal,
    payload: Record<string, unknown>,
  ): Promise<void> {
    return this.auditoria.append(tx, {
      eventName: evento,
      entityType: "pipeline",
      entityId: pipelineId,
      actorType: this.actorType(principal),
      actorId: principal.id,
      companyId: empresa,
      payload: { companyId: empresa, ...payload },
      occurredAt: new Date(),
    });
  }

  private actorType(principal: AuthPrincipal): ActorType {
    return principal.kind === "user" ? "user" : "agent";
  }
}
