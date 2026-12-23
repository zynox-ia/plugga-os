import { Inject, Injectable } from "@nestjs/common";
import { Prisma, type ActorType } from "@prisma/client";
import {
  clientDealsResponseSchema,
  clientDetailSchema,
  clientDocumentsResponseSchema,
  clientHistoryResponseSchema,
  leadDocumentPreviewableMimes,
  leadSolarProjectSchema,
  clientNoteSchema,
  clientDuplicateCandidatesResponseSchema,
  clientOwnersResponseSchema,
  clientSelectionResponseSchema,
  createClientResponseSchema,
  listClientNotesResponseSchema,
  listClientsResponseSchema,
  somenteDigitos,
  telefoneNacional,
  type ClientContactInput,
  type ClientDealsResponse,
  type ClientDetail,
  type ClientDocumentsResponse,
  type ClientHistoryResponse,
  type ClientDuplicateCandidate,
  type ClientDuplicateCandidatesResponse,
  type ClientNote,
  type ClientOwnersResponse,
  type ClientPersonType,
  type ClientSelectionQuery,
  type ClientSelectionResponse,
  type CreateClientNoteRequest,
  type CreateClientRequest,
  type CreateClientResponse,
  type DuplicateCandidatesQuery,
  type InactivateClientRequest,
  type ListClientNotesResponse,
  type ListClientsQuery,
  type ListClientsResponse,
  type NomeDeEventoAuditavel,
  type UpdateClientContactRequest,
  type UpdateClientRequest,
} from "@plugga/shared";

import { z } from "zod";

import { AuditAppender } from "../audit/audit-appender";
import { Conflito, NaoEncontrado, RequisicaoInvalida } from "../common/errors/dominio";
import type { AuthPrincipal } from "../core/auth/auth.types";
import { exigeAcessoATela, exigeAtribuicaoPermitida, gerenciaRegistros } from "../core/auth/escopo-registros";
import { INCLUDE_DA_PROPOSTA, paraProposta } from "../lead-propostas/prisma-lead-propostas.repository";
import { lerAcessoComercial } from "../pipelines/acesso-comercial";
import { lerPerfilDeProcesso } from "../pipelines/solar-profile.rules";
import { PrismaService } from "../prisma/prisma.service";
import { ClientesRepository } from "./clientes.repository";
import { montarHistoricoDoCliente } from "./historico-do-cliente.rules";
import { camposInformados, paraAnotacao, paraDetalhe, paraItemDeLista, paraSelecaoDeNegocio, problemasDaEdicao } from "./clientes.rules";

/** Digits-only comparison: formatting (spaces, dashes, DDI) must not hide a match. */
export function onlyDigits(value: string): string {
  return somenteDigitos(value);
}

/** Diacritic/case/punctuation-insensitive comparison so "José" matches "jose". */
export function normalizeName(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

const COM_DONO_E_CONTATOS = {
  owner: { select: { id: true, name: true } },
  contacts: true,
} satisfies Prisma.ClientInclude;

const ANOTACAO_COM_AUTOR = {
  id: true, body: true, createdAt: true,
  author: { select: { id: true, name: true } },
} satisfies Prisma.ClientNoteSelect;

/** Responsável ativo com acesso a Clientes, ou acesso de plataforma. */
const PODE_SER_RESPONSAVEL: Prisma.UserWhereInput = {
  status: "active",
  OR: [
    { platformRoles: { some: { role: { key: { in: ["admin", "desenvolvedor"] } } } } },
    { departamentos: { some: { departamento: "crm", telas: { has: "crm.clientes" } } } },
  ],
};

function mensagemDeDocumentoRepetido(personType: ClientPersonType): string {
  return personType === "pf" ? "Já existe um cliente com este CPF." : "Já existe um cliente com este CNPJ.";
}

function buscaDeClientes(q: string | undefined): Prisma.ClientWhereInput {
  if (!q) return {};
  const termo = q.trim();
  const texto = { contains: termo, mode: "insensitive" as const };
  const OR: Prisma.ClientWhereInput[] = [
    { name: texto }, { legalName: texto }, { email: texto },
    { contacts: { some: { OR: [{ name: texto }, { email: texto }] } } },
  ];
  const digitos = somenteDigitos(termo);
  if (digitos.length >= 4) OR.push(
    { document: { contains: digitos } }, { phone: { contains: digitos } },
    { contacts: { some: { phone: { contains: digitos } } } },
  );
  return { OR };
}

@Injectable()
export class PrismaClientesRepository extends ClientesRepository {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(AuditAppender) private readonly auditoria: AuditAppender,
  ) {
    super();
  }

  async list(query: ListClientsQuery, principal: AuthPrincipal): Promise<ListClientsResponse> {
    exigeAcessoATela(principal, "crm.clientes");
    const where: Prisma.ClientWhereInput = { ...buscaDeClientes(query.q) };
    if (query.active !== undefined) where.active = query.active === "true";

    const linhas = await this.prisma.comContexto((tx) => tx.client.findMany({
      where,
      orderBy: { name: "asc" },
      take: 100,
      include: {
        owner: { select: { id: true, name: true } },
        contacts: { select: { name: true, role: true, isPrimary: true, createdAt: true } },
      },
    }));
    return listClientsResponseSchema.parse({ items: linhas.map(paraItemDeLista) });
  }

  async selecaoNegocio(query: ClientSelectionQuery, principal: AuthPrincipal): Promise<ClientSelectionResponse> {
    exigeAcessoATela(principal, "crm.clientes");
    const linhas = await this.prisma.comContexto((tx) => tx.client.findMany({
      where: { ...buscaDeClientes(query.q), active: true },
      orderBy: { name: "asc" },
      take: 8,
      select: {
        id: true, name: true, personType: true, document: true, city: true,
        contacts: { select: { name: true, isPrimary: true, createdAt: true }, orderBy: [{ isPrimary: "desc" }, { createdAt: "asc" }], take: 1 },
      },
    }));
    return clientSelectionResponseSchema.parse({ items: linhas.map(paraSelecaoDeNegocio) });
  }

  async get(id: string, principal: AuthPrincipal): Promise<ClientDetail> {
    exigeAcessoATela(principal, "crm.clientes");
    const linha = await this.prisma.comContexto((tx) => tx.client.findUnique({ where: { id }, include: COM_DONO_E_CONTATOS }));
    if (!linha) throw new NaoEncontrado("Cliente não encontrado.");
    return clientDetailSchema.parse(paraDetalhe(linha));
  }

  async deals(id: string, principal: AuthPrincipal): Promise<ClientDealsResponse> {
    exigeAcessoATela(principal, "crm.clientes");
    const lidos = await this.prisma.comContexto(async (tx) => {
      const cliente = await tx.client.findUnique({ where: { id }, select: { id: true } });
      if (!cliente) return null;
      const negocios = await tx.deal.findMany({
        where: { clientId: id },
        orderBy: { number: "desc" },
        take: 500,
        select: {
          id: true, number: true, title: true, status: true, createdAt: true, archivedAt: true, pipelineId: true, stageId: true,
          stage: { select: { name: true } },
          pipeline: { select: { name: true, processProfile: true } }, solarProjects: true,
        },
      });
      // Projetos e propostas pertencem aos leads: seguem o acesso a Pipelines, como em /leads/:dealId.
      const { podeOperar } = await lerAcessoComercial(tx, principal.id);
      const propostas = podeOperar && negocios.length
        ? await tx.leadProposal.findMany({ where: { dealId: { in: negocios.map((negocio) => negocio.id) } }, orderBy: [{ createdAt: "desc" }, { id: "asc" }], include: INCLUDE_DA_PROPOSTA })
        : [];
      return { negocios, propostas, podeOperar };
    });
    if (!lidos) throw new NaoEncontrado("Cliente não encontrado.");
    const { negocios, propostas, podeOperar } = lidos;
    const ehSolar = (negocio: (typeof negocios)[number]) => lerPerfilDeProcesso(negocio.pipeline.processProfile)?.key === "solar_commercial";
    // Um registro antigo fora do contrato não derruba a ficha: conta como falha daquele negócio.
    const falhas = new Set<string>(podeOperar ? [] : negocios.map((negocio) => negocio.id));
    const projects = !podeOperar ? [] : negocios.flatMap((negocio) => {
      const lido = z.array(leadSolarProjectSchema).safeParse(negocio.solarProjects ?? []);
      if (!lido.success) falhas.add(negocio.id);
      return (lido.data ?? []).map((project) => ({ dealId: negocio.id, project }));
    });
    const proposals = propostas.flatMap((linha) => {
      try { return [paraProposta(linha)]; } catch { falhas.add(linha.dealId); return []; }
    });
    return clientDealsResponseSchema.parse({
      projects: projects.sort((a, b) => b.project.createdAt.localeCompare(a.project.createdAt)),
      proposals,
      failures: falhas.size,
      deals: negocios.map((negocio) => ({
        id: negocio.id, number: negocio.number, title: negocio.title, status: negocio.status,
        pipelineId: negocio.pipelineId, pipelineName: negocio.pipeline.name,
        stageId: negocio.stageId, stageName: negocio.stage.name,
        solar: ehSolar(negocio),
        createdAt: negocio.createdAt.toISOString(),
        archived: negocio.archivedAt !== null,
      })),
    });
  }

  async documents(clientId: string, principal: AuthPrincipal): Promise<ClientDocumentsResponse> {
    exigeAcessoATela(principal, "crm.clientes");
    const lidos = await this.prisma.comContexto(async (tx) => {
      const cliente = await tx.client.findUnique({ where: { id: clientId }, select: { id: true } });
      if (!cliente) return null;
      // Os arquivos moram nos negócios e só abrem por /leads/:dealId/documentos: sem operar o comercial, a lista é vazia.
      if (!(await lerAcessoComercial(tx, principal.id)).podeOperar) return [];
      return tx.leadDocument.findMany({
        where: { uploadState: "ready", archivedAt: null, deal: { clientId } },
        orderBy: [{ createdAt: "desc" }, { id: "asc" }],
        take: 500,
        select: {
          id: true, dealId: true, category: true, originalName: true, sizeBytes: true, detectedMime: true,
          createdAt: true, updatedAt: true, archivedAt: true,
          uploadedBy: { select: { id: true, name: true } }, archivedBy: { select: { id: true, name: true } },
          deal: { select: { id: true, title: true } },
        },
      });
    });
    if (!lidos) throw new NaoEncontrado("Cliente não encontrado.");
    return clientDocumentsResponseSchema.parse({
      documents: lidos.map((d) => ({
        id: d.id, dealId: d.dealId, category: d.category, originalName: d.originalName, sizeBytes: d.sizeBytes, detectedMime: d.detectedMime,
        canPreview: (leadDocumentPreviewableMimes as readonly string[]).includes(d.detectedMime),
        uploadedBy: d.uploadedBy, createdAt: d.createdAt.toISOString(), updatedAt: d.updatedAt.toISOString(),
        archivedAt: null, archivedBy: null,
        negocio: { id: d.deal.id, title: d.deal.title },
      })),
    });
  }

  async history(clientId: string, principal: AuthPrincipal): Promise<ClientHistoryResponse> {
    exigeAcessoATela(principal, "crm.clientes");
    const doCliente: Prisma.ActivityWhereInput = { OR: [{ clientId }, { deal: { clientId } }] };
    const fontes = await this.prisma.comContexto(async (tx) => {
      const cliente = await tx.client.findUnique({ where: { id: clientId }, select: { id: true } });
      if (!cliente) return null;
      // Cada fonte lê sob o acesso de quem pede (RLS): quem não tem a tela de contratos, por exemplo, não vê os eventos deles.
      const [contratos, propostas, atividades] = await Promise.all([
        tx.contract.findMany({
          where: { clientId }, orderBy: { createdAt: "desc" }, take: 100,
          select: { id: true, createdAt: true, signedAt: true, closedAt: true, owner: { select: { id: true, name: true } } },
        }),
        tx.leadProposal.findMany({
          where: { deal: { clientId } }, orderBy: { createdAt: "desc" }, take: 100,
          select: { id: true, code: true, dealId: true, createdAt: true, versions: { select: { version: true, createdAt: true } } },
        }),
        tx.activity.findMany({
          where: doCliente, orderBy: { createdAt: "desc" }, take: 100,
          select: {
            id: true, title: true, dealId: true, createdAt: true, createdByType: true, createdById: true,
            rounds: { where: { completedAt: { not: null } }, select: { id: true, completedAt: true, completedByType: true, completedById: true } },
          },
        }),
      ]);
      const ids = new Set<string>();
      for (const atividade of atividades) {
        if (atividade.createdByType === "user") ids.add(atividade.createdById);
        for (const rodada of atividade.rounds) if (rodada.completedByType === "user" && rodada.completedById) ids.add(rodada.completedById);
      }
      const usuarios = ids.size > 0 ? await tx.user.findMany({ where: { id: { in: [...ids] } }, select: { id: true, name: true } }) : [];
      return { contratos, propostas, atividades, nomes: new Map(usuarios.map((u) => [u.id, u])) };
    });
    if (!fontes) throw new NaoEncontrado("Cliente não encontrado.");
    const autor = (tipo: string | null, id: string | null) => (tipo === "user" && id ? fontes.nomes.get(id) ?? null : null);
    return clientHistoryResponseSchema.parse({
      events: montarHistoricoDoCliente({
        contratos: fontes.contratos.map((c) => ({ id: c.id, createdAt: c.createdAt, signedAt: c.signedAt, closedAt: c.closedAt, owner: c.owner })),
        propostas: fontes.propostas.map((p) => ({ id: p.id, code: p.code, dealId: p.dealId, createdAt: p.createdAt, versions: p.versions })),
        atividades: fontes.atividades.map((a) => ({
          id: a.id, title: a.title, dealId: a.dealId, createdAt: a.createdAt, creator: autor(a.createdByType, a.createdById),
          completions: a.rounds.flatMap((r) => (r.completedAt ? [{ roundId: r.id, completedAt: r.completedAt, completedBy: autor(r.completedByType, r.completedById) }] : [])),
        })),
      }),
    });
  }

  async listNotes(clientId: string, principal: AuthPrincipal): Promise<ListClientNotesResponse> {
    exigeAcessoATela(principal, "crm.clientes");
    const { cliente, anotacoes } = await this.prisma.comContexto(async (tx) => ({
      cliente: await tx.client.findUnique({ where: { id: clientId }, select: { id: true } }),
      anotacoes: await tx.clientNote.findMany({
        where: { clientId },
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        take: 200,
        select: ANOTACAO_COM_AUTOR,
      }),
    }));
    if (!cliente) throw new NaoEncontrado("Cliente não encontrado.");
    return listClientNotesResponseSchema.parse({ items: anotacoes.map(paraAnotacao) });
  }

  async addNote(clientId: string, input: CreateClientNoteRequest, principal: AuthPrincipal): Promise<ClientNote> {
    exigeAcessoATela(principal, "crm.clientes");
    if (principal.kind !== "user") throw new RequisicaoInvalida("Só uma pessoa escreve anotação do cliente.");
    await this.garantirClienteDaEscrita(clientId);
    const criada = await this.prisma.comContexto(async (tx) => {
      const anotacao = await tx.clientNote.create({
        data: { clientId, authorId: principal.id, body: input.body },
        select: ANOTACAO_COM_AUTOR,
      });
      await this.registrar(tx, "clientes.note.added", "client_note", anotacao.id, principal, { clientId });
      return anotacao;
    });
    return clientNoteSchema.parse(paraAnotacao(criada));
  }

  async create(input: CreateClientRequest, principal: AuthPrincipal): Promise<CreateClientResponse> {
    exigeAcessoATela(principal, "crm.clientes");
    const { primaryContact, ownerId, ...campos } = input;

    // Sem responsável escolhido, o responsável é quem cadastra.
    const responsavel = ownerId ?? principal.id;
    if (!responsavel) throw new RequisicaoInvalida("Informe o responsável pelo cliente.");
    exigeAtribuicaoPermitida(principal, responsavel, "crm", ["crm.clientes"]);
    await this.garantirResponsavel(responsavel);
    if (campos.document) await this.garantirDocumentoLivre(campos.document, input.personType);

    const avisos = await this.candidatosADuplicata({
      name: input.name,
      phone: campos.phone ?? undefined,
      email: campos.email ?? undefined,
    });

    const criado = await this.comUnicidadeDeDocumento(input.personType, () =>
      this.prisma.comContexto(async (tx) => {
        const cliente = await tx.client.create({
          data: {
            ...campos,
            ownerId: responsavel,
            ...(primaryContact ? { contacts: { create: { ...primaryContact, isPrimary: true } } } : {}),
          },
          include: COM_DONO_E_CONTATOS,
        });
        await this.registrar(tx, "clientes.client_created", "client", cliente.id, principal, {
          campos: camposInformados(input),
          duplicateCandidateIds: avisos.map((candidato) => candidato.id),
        });
        return cliente;
      }),
    );

    return createClientResponseSchema.parse({ client: paraDetalhe(criado), duplicateCandidates: avisos });
  }

  async update(id: string, input: UpdateClientRequest, principal: AuthPrincipal): Promise<ClientDetail> {
    exigeAcessoATela(principal, "crm.clientes");
    const atual = await this.prisma.comContexto((tx) => tx.client.findUnique({ where: { id }, include: COM_DONO_E_CONTATOS }));
    if (!atual) throw new NaoEncontrado("Cliente não encontrado.");
    if (input.ownerId !== undefined && input.ownerId !== atual.ownerId) exigeAtribuicaoPermitida(principal, input.ownerId, "crm", ["crm.clientes"]);

    const problemas = problemasDaEdicao(atual, input, atual.contacts.length > 0);
    if (problemas[0]) throw new RequisicaoInvalida(problemas[0].problema, problemas);

    const tipoFinal = input.personType ?? atual.personType;
    if (input.ownerId && input.ownerId !== atual.ownerId) await this.garantirResponsavel(input.ownerId);
    if (input.document) await this.garantirDocumentoLivre(input.document, tipoFinal, id);

    const atualizado = await this.comUnicidadeDeDocumento(tipoFinal, () =>
      this.prisma.comContexto(async (tx) => {
        const cliente = await tx.client.update({
          where: { id },
          // Pessoa jurídica não tem "Tipo de cadastro": quem muda de PF para PJ perde o que havia.
          data: tipoFinal === "pj" ? { ...input, registrationType: null } : input,
          include: COM_DONO_E_CONTATOS,
        });
        await this.registrar(tx, "clientes.client_updated", "client", id, principal, { campos: camposInformados(input) });
        return cliente;
      }),
    );

    return clientDetailSchema.parse(paraDetalhe(atualizado));
  }

  async activate(id: string, principal: AuthPrincipal): Promise<ClientDetail> {
    return this.mudarSituacao(id, true, "clientes.client_activated", principal, {});
  }

  async inactivate(id: string, input: InactivateClientRequest, principal: AuthPrincipal): Promise<ClientDetail> {
    return this.mudarSituacao(id, false, "clientes.client_inactivated", principal, { campos: input.reason ? ["reason"] : [] });
  }

  async duplicateCandidates(query: DuplicateCandidatesQuery, principal: AuthPrincipal): Promise<ClientDuplicateCandidatesResponse> {
    exigeAcessoATela(principal, "crm.clientes");
    if (!query.name && !query.document && !query.phone && !query.email) {
      throw new RequisicaoInvalida("Informe nome, documento, telefone ou e-mail.");
    }
    const candidatos = await this.candidatosADuplicata(query);
    return clientDuplicateCandidatesResponseSchema.parse({ candidates: candidatos });
  }

  async owners(principal: AuthPrincipal): Promise<ClientOwnersResponse> {
    exigeAcessoATela(principal, "crm.clientes");
    const usuarios = await this.prisma.comContexto((tx) => tx.user.findMany({
      where: { ...PODE_SER_RESPONSAVEL, ...(!gerenciaRegistros(principal, "crm", ["crm.clientes"]) ? { id: principal.id } : {}) },
      select: { id: true, name: true }, // o papel de execução do banco não lê o e-mail das pessoas (20261106060000)
      orderBy: { name: "asc" },
    }));
    return clientOwnersResponseSchema.parse({ items: usuarios.map((usuario) => ({ ...usuario, isCurrentUser: usuario.id === principal.id })) });
  }

  async addContact(clientId: string, input: ClientContactInput, principal: AuthPrincipal): Promise<ClientDetail> {
    exigeAcessoATela(principal, "crm.clientes");
    const cliente = await this.prisma.comContexto((tx) => tx.client.findUnique({
      where: { id: clientId },
      select: { personType: true, _count: { select: { contacts: true } } },
    }));
    if (!cliente) throw new NaoEncontrado("Cliente não encontrado.");
    if (cliente.personType !== "pj") throw new RequisicaoInvalida("Contatos são só de cliente pessoa jurídica.");

    // O primeiro contato é o principal; marcar outro como principal desmarca o anterior.
    const seraPrincipal = input.isPrimary === true || cliente._count.contacts === 0;
    await this.prisma.comContexto(async (tx) => {
      if (seraPrincipal) await tx.clientContact.updateMany({ where: { clientId, isPrimary: true }, data: { isPrimary: false } });
      const contato = await tx.clientContact.create({ data: { ...input, client: { connect: { id: clientId } }, isPrimary: seraPrincipal } });
      await this.registrar(tx, "clientes.contact.added", "client_contact", contato.id, principal, {
        clientId,
        campos: camposInformados(input),
      });
    });
    return this.get(clientId, principal);
  }

  async updateContact(clientId: string, contactId: string, input: UpdateClientContactRequest, principal: AuthPrincipal): Promise<ClientDetail> {
    exigeAcessoATela(principal, "crm.clientes");
    await this.garantirClienteDaEscrita(clientId);
    const contato = await this.prisma.comContexto((tx) => tx.clientContact.findFirst({ where: { id: contactId, clientId }, select: { id: true } }));
    if (!contato) throw new NaoEncontrado("Contato não encontrado.");

    await this.prisma.comContexto(async (tx) => {
      if (input.isPrimary === true) {
        await tx.clientContact.updateMany({ where: { clientId, isPrimary: true, NOT: { id: contactId } }, data: { isPrimary: false } });
      }
      await tx.clientContact.update({ where: { id: contactId, clientId }, data: input });
      await this.registrar(tx, "clientes.contact.updated", "client_contact", contactId, principal, {
        clientId,
        campos: camposInformados(input),
      });
    });
    return this.get(clientId, principal);
  }

  async removeContact(clientId: string, contactId: string, principal: AuthPrincipal): Promise<ClientDetail> {
    exigeAcessoATela(principal, "crm.clientes");
    await this.garantirClienteDaEscrita(clientId);
    const contato = await this.prisma.comContexto((tx) => tx.clientContact.findFirst({ where: { id: contactId, clientId }, select: { isPrimary: true } }));
    if (!contato) throw new NaoEncontrado("Contato não encontrado.");

    await this.prisma.comContexto(async (tx) => {
      await tx.clientContact.delete({ where: { id: contactId, clientId } });
      // Sem o principal, o contato mais antigo assume, para o cliente não ficar sem referência.
      if (contato.isPrimary) {
        const proximo = await tx.clientContact.findFirst({ where: { clientId }, orderBy: { createdAt: "asc" }, select: { id: true } });
        if (proximo) await tx.clientContact.update({ where: { id: proximo.id }, data: { isPrimary: true } });
      }
      await this.registrar(tx, "clientes.contact.removed", "client_contact", contactId, principal, { clientId });
    });
    return this.get(clientId, principal);
  }

  private async mudarSituacao(
    id: string,
    ativo: boolean,
    evento: string,
    principal: AuthPrincipal,
    payload: Record<string, unknown>,
  ): Promise<ClientDetail> {
    exigeAcessoATela(principal, "crm.clientes");
    const existente = await this.prisma.comContexto((tx) => tx.client.findUnique({ where: { id }, select: { active: true } }));
    if (!existente) throw new NaoEncontrado("Cliente não encontrado.");
    if (existente.active !== ativo) {
      await this.prisma.comContexto(async (tx) => {
        await tx.client.update({ where: { id }, data: { active: ativo } });
        await this.registrar(tx, evento, "client", id, principal, payload);
      });
    }
    return this.get(id, principal);
  }

  private async garantirClienteDaEscrita(id: string): Promise<void> {
    const cliente = await this.prisma.comContexto((tx) => tx.client.findUnique({ where: { id }, select: { id: true } }));
    if (!cliente) throw new NaoEncontrado("Cliente não encontrado.");
  }

  private async garantirResponsavel(userId: string): Promise<void> {
    const usuario = await this.prisma.comContexto((tx) => tx.user.findFirst({ where: { ...PODE_SER_RESPONSAVEL, id: userId }, select: { id: true } }));
    if (!usuario) throw new RequisicaoInvalida("O responsável precisa ter acesso a Clientes (ou à plataforma).");
  }

  private async garantirDocumentoLivre(document: string, personType: ClientPersonType, excetoId?: string): Promise<void> {
    const existente = await this.prisma.comContexto((tx) => tx.client.findUnique({ where: { document }, select: { id: true } }));
    if (existente && existente.id !== excetoId) throw new Conflito(mensagemDeDocumentoRepetido(personType));
  }

  /** Duas gravações simultâneas do mesmo documento: o índice único decide e a segunda vira 409. */
  private async comUnicidadeDeDocumento<T>(personType: ClientPersonType, gravar: () => Promise<T>): Promise<T> {
    try {
      return await gravar();
    } catch (erro) {
      if (erro instanceof Prisma.PrismaClientKnownRequestError && erro.code === "P2002") {
        throw new Conflito(mensagemDeDocumentoRepetido(personType));
      }
      throw erro;
    }
  }

  /**
   * Prefiltro largo no SQL e comparação exata em memória, como antes: documento
   * igual bloqueia (quem chama decide); telefone, e-mail ou nome parecido avisam.
   * Telefone e e-mail também casam com os contatos de outros clientes.
   */
  private async candidatosADuplicata(entrada: DuplicateCandidatesQuery): Promise<ClientDuplicateCandidate[]> {
    const documento = entrada.document ? somenteDigitos(entrada.document) : null;
    const telefone = entrada.phone ? telefoneNacional(entrada.phone) : null;
    const email = entrada.email?.trim().toLowerCase() || null;
    const nome = entrada.name ? normalizeName(entrada.name) : null;
    const primeiraPalavra = nome?.split(" ")[0] ?? null;

    const ou: Prisma.ClientWhereInput[] = [];
    if (documento && documento.length >= 11) ou.push({ document: documento });
    if (email) {
      ou.push({ email: { equals: email, mode: "insensitive" } }, { contacts: { some: { email: { equals: email, mode: "insensitive" } } } });
    }
    // Só os 4 finais: são contíguos em qualquer formatação; a comparação exata vem depois.
    if (telefone && telefone.length >= 8) {
      ou.push({ phone: { contains: telefone.slice(-4) } }, { contacts: { some: { phone: { contains: telefone.slice(-4) } } } });
    }
    if (primeiraPalavra && primeiraPalavra.length >= 3) ou.push({ name: { contains: primeiraPalavra, mode: "insensitive" } });
    if (ou.length === 0) return [];

    const linhas = await this.prisma.comContexto((tx) => tx.client.findMany({
      where: { OR: ou, ...(entrada.excludeId ? { id: { not: entrada.excludeId } } : {}) },
      take: 50,
      select: { id: true, name: true, personType: true, document: true, phone: true, email: true, city: true, state: true, active: true, contacts: { select: { phone: true, email: true } } },
    }));

    const candidatos: ClientDuplicateCandidate[] = [];
    for (const linha of linhas) {
      const telefones = [linha.phone, ...linha.contacts.map((c) => c.phone)].filter((t): t is string => !!t);
      const emails = [linha.email, ...linha.contacts.map((c) => c.email)].filter((e): e is string => !!e).map((e) => e.toLowerCase());
      const motivos: ClientDuplicateCandidate["matchedOn"] = [];
      if (documento && linha.document === documento) motivos.push("document");
      if (telefone && telefones.some((t) => telefoneNacional(t) === telefone)) motivos.push("phone");
      if (email && emails.includes(email)) motivos.push("email");
      if (nome) {
        const nomeDaLinha = normalizeName(linha.name);
        if (nomeDaLinha === nome || nomeDaLinha.includes(nome) || nome.includes(nomeDaLinha)) motivos.push("name");
      }
      if (motivos.length > 0) candidatos.push({ id: linha.id, name: linha.name, personType: linha.personType, matchedOn: motivos, city: linha.city, state: linha.state, active: linha.active });
    }
    return candidatos.sort((a, b) => Number(b.matchedOn.includes("document")) - Number(a.matchedOn.includes("document")));
  }

  private registrar(
    tx: Prisma.TransactionClient,
    evento: string,
    entityType: string,
    entityId: string,
    principal: AuthPrincipal,
    payload: Record<string, unknown>,
  ): Promise<void> {
    return this.auditoria.append(tx, {
      eventName: evento as NomeDeEventoAuditavel,
      entityType,
      entityId,
      actorType: this.actorType(principal),
      actorId: principal.id,
      payload,
      occurredAt: new Date(),
    });
  }

  private actorType(principal: AuthPrincipal): ActorType {
    return principal.kind === "user" ? "user" : "agent";
  }
}
