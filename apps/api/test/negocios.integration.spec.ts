import { randomBytes, randomUUID } from "node:crypto";

import { afterAll, beforeAll, describe, expect, it } from "vitest";

import {
  bulkDealsRequestSchema,
  createDealRequestSchema,
  createPipelineRequestSchema,
  loseDealRequestSchema,
  pipelineParaEdicao,
  transferDealRequestSchema,
  updateLeadRequestSchema,
  updatePipelineRequestSchema,
  winDealRequestSchema,
  type CompanyKey,
  type ConvertLeadResponse,
  type Tela,
  type Pipeline,
} from "@plugga/shared";

import { ForbiddenException } from "@nestjs/common";

import { AuditAppender } from "../src/audit/audit-appender.js";
import { ClientesService } from "../src/clientes/clientes.service.js";
import { PrismaClientesRepository } from "../src/clientes/prisma-clientes.repository.js";
import { AcessoNegado, Conflito, EstadoInvalido, NaoEncontrado, RequisicaoInvalida } from "../src/common/errors/dominio.js";
import type { AuthPrincipal } from "../src/core/auth/auth.types.js";
import { DetalhesNegocioController } from "../src/negocios/detalhes-negocio.controller.js";
import { NegociosService } from "../src/negocios/negocios.service.js";
import { hojeNoFuso } from "../src/negocios/negocios.rules.js";
import { PrismaNegociosRepository } from "../src/negocios/prisma-negocios.repository.js";
import { PrismaSegmentosRepository } from "../src/negocios/prisma-segmentos.repository.js";
import { PrismaPipelinesRepository } from "../src/pipelines/prisma-pipelines.repository.js";
import { contextoBanco } from "../src/prisma/contexto-banco.js";
import { PrismaService } from "../src/prisma/prisma.service.js";

/** Estes cenarios de cadastro/deduplicacao concedem Clientes no banco e no DTO. */
function clienteDaConversao(resultado: ConvertLeadResponse) {
  expect(resultado.client, "Conversao com Clientes deve devolver a referencia autorizada").not.toBeNull();
  if (!resultado.client) throw new Error("Referencia de cliente ausente no cenario com Clientes");
  return resultado.client;
}

const ganhar = (convertToClient = false) => winDealRequestSchema.parse({ convertToClient });

/** Documento sintético (faixa 999999…) com dígito verificador válido. */
function digitoVerificador(base: number[], pesos: number[]): number {
  const resto = base.reduce((soma, d, i) => soma + d * pesos[i]!, 0) % 11;
  return resto < 2 ? 0 : 11 - resto;
}
const cpfsGerados = new Set<string>();
function gerarCpf(): string {
  if (cpfsGerados.size === 999) throw new Error("Faixa sintetica de CPF esgotada.");
  for (;;) {
    // Exclui sufixo 999 (todos os digitos iguais) e colisoes nesta execucao.
    const sufixo = String(Math.floor(Math.random() * 999)).padStart(3, "0");
    const base = [9, 9, 9, 9, 9, 9, ...sufixo.split("").map(Number)];
    const d1 = digitoVerificador(base, [10, 9, 8, 7, 6, 5, 4, 3, 2]);
    const d2 = digitoVerificador([...base, d1], [11, 10, 9, 8, 7, 6, 5, 4, 3, 2]);
    const cpf = [...base, d1, d2].join("");
    if (cpfsGerados.has(cpf)) continue;
    cpfsGerados.add(cpf);
    return cpf;
  }
}

/**
 * Negócios no quadro do pipeline (PLU-271) contra o Postgres de verdade:
 * criar, mudar de etapa com histórico, ganhar, perder com motivo, mover para
 * pipeline de outra empresa, ações em lote e as regras de configuração que
 * dependem dos negócios.
 *
 *     pnpm --filter @plugga/api test:negocios
 */
const HABILITADO = process.env.RUN_NEGOCIOS_INTEGRATION_TESTS === "true";
const PRAZO_MS = 60_000;

describe.skipIf(!HABILITADO)("negócios: quadro do pipeline no Postgres", () => {
  const prisma = new PrismaService();
  const auditoria = new AuditAppender();
  const pipelines = new PrismaPipelinesRepository(prisma, auditoria);
  const clientes = new ClientesService(new PrismaClientesRepository(prisma, auditoria));
  const sessoes = new Map<string, string>();
  const negocios = comSessaoDoAtor(new PrismaNegociosRepository(prisma, auditoria, clientes));
  const marca = `neg-${randomUUID().slice(0, 8)}`;
  const pessoas = {} as Record<"gestor" | "ana" | "bruno" | "forasteiro" | "pluggaVendedor", AuthPrincipal>;
  let solar: Pipeline;
  let mercadoLivre: Pipeline;
  let clienteId: string;

  async function autenticar(principal: AuthPrincipal): Promise<AuthPrincipal> {
    const sessionHash = randomBytes(32).toString("hex");
    await prisma.session.create({ data: {
      userId: principal.id, tokenHash: sessionHash,
      expiresAt: new Date(Date.now() + 3_600_000), absoluteExpiresAt: new Date(Date.now() + 7_200_000),
    } });
    sessoes.set(principal.id, sessionHash);
    return principal;
  }

  /** O repositorio e a RPC reais recebem a capacidade da sessao persistida do ator. */
  function comSessaoDoAtor(repositorio: PrismaNegociosRepository): PrismaNegociosRepository {
    return new Proxy(repositorio, {
      get(alvo, chave) {
        const metodo = Reflect.get(alvo, chave) as unknown;
        if (typeof metodo !== "function") return metodo;
        return (...args: unknown[]) => {
          const ator = args.at(-1) as AuthPrincipal;
          const sessionHash = sessoes.get(ator.id);
          if (!sessionHash) throw new Error("Ator de fixture sem sessao persistida.");
          return contextoBanco.run({ sessionHash }, () => Reflect.apply(metodo, alvo, args));
        };
      },
    });
  }

  const etapa = (nome: string) => solar.stages.find((e) => e.name === nome)!.id;
  const novo = (dados: Record<string, unknown> = {}, principal = pessoas.ana) =>
    negocios.create(
      createDealRequestSchema.parse({
        pipelineId: solar.id,
        stageId: etapa("Qualificação"),
        ownerId: pessoas.ana.id,
        title: `${marca} Galpão logístico — 150 kWp`,
        value: "620000.00",
        expectedCloseDate: "2026-12-15",
        lead: { personType: "pj", name: `${marca} Lead`, phone: "92999990000" },
        ...dados,
      }),
      principal,
    );

  /** A empresa é só etiqueta do pipeline: quem é do CRM entra em qualquer um, e o gerente do CRM gere os dois. */
  async function pessoa(chave: keyof typeof pessoas, gestor = false): Promise<void> {
    const nivel = gestor ? "gerente" : "membro";
    const telas: Tela[] = chave === "forasteiro" ? [] : ["crm.pipelines", "crm.clientes"];
    const usuario = await prisma.user.create({
      data: {
        email: `${marca}-${chave.toLowerCase()}@teste.local`,
        name: `${marca} ${chave}`,
        departamentos: { create: { departamento: "crm", nivel, telas } },
      },
    });
    pessoas[chave] = await autenticar({ id: usuario.id, kind: "user", acesso: { plataforma: null, departamentos: [{ departamento: "crm", nivel, telas }] } });
  }

  const configuracao = (empresa: CompanyKey, nome: string, etapas: string[]) =>
    createPipelineRequestSchema.parse({
      companyId: empresa,
      name: `${marca} ${nome}`,
      description: null,
      valueLabel: "Investimento estimado",
      color: "#0B7A57",
      wonLabel: "Contrato assinado",
      lostLabel: "Perdido",
      stages: etapas.map((name) => ({ name, color: "#00A3FF", staleAfterDays: 7, asksClientConversion: false })),
      tags: [{ name: "Grupo A", color: "#0077FF" }, { name: "Indicação", color: "#7C5CFF" }],
      lossReasons: [
        { name: "Fechou com concorrente", asksRevisitDate: false },
        { name: "Prazo inadequado", asksRevisitDate: true },
      ],
      members: [],
    });

  beforeAll(async () => {
    await prisma.$connect();
    for (const [id, name] of [["plugga", "Plugga"], ["waze", "Waze Energia"]] as const) {
      await prisma.company.upsert({ where: { id }, create: { id, name }, update: {} });
    }
    await pessoa("gestor", true);
    await pessoa("ana");
    await pessoa("bruno");
    await pessoa("forasteiro");
    await pessoa("pluggaVendedor");

    solar = await pipelines.create(
      configuracao("waze", "Solar", ["Iniciar atendimento", "Qualificação", "Cotações/Proposta", "Visita técnica"]),
      pessoas.gestor,
    );
    mercadoLivre = await pipelines.create(
      configuracao("plugga", "Mercado Livre", ["Diagnóstico", "Proposta"]),
      pessoas.gestor,
    );

    const cliente = await prisma.client.create({
      data: {
        ownerId: pessoas.ana.id, name: `${marca} Logística Igarapé`,
        phone: "(92) 99999-9999", email: "cliente@teste.local", city: "Manaus", state: "AM", legalName: "Logística Exemplo Ltda",
      },
    });
    clienteId = cliente.id;
  }, PRAZO_MS);

  afterAll(async () => {
    // O event_log é só de inserção: o rastro fica, apontando para ids únicos.
    await prisma.deal.deleteMany({ where: { title: { startsWith: marca } } });
    await prisma.pipeline.deleteMany({ where: { name: { startsWith: marca } } });
    await prisma.client.deleteMany({ where: { name: { startsWith: marca } } });
    await prisma.session.deleteMany({ where: { userId: { in: [...sessoes.keys()] } } });
    await prisma.user.deleteMany({ where: { email: { startsWith: marca } } });
    sessoes.clear();
    await prisma.$disconnect();
  }, PRAZO_MS);

  it("detalhe real respeita acesso atual do CRM e oculta leitura, histórico e edição sem acesso", async () => {
    const criado = await novo();
    const detalhe = await negocios.get(criado.id, pessoas.gestor);
    await expect(negocios.get(criado.id, pessoas.pluggaVendedor)).resolves.toMatchObject({ id: criado.id });
    expect(detalhe).toMatchObject({ id: criado.id, title: criado.title, lead: criado.lead, version: expect.any(Number) });
    const antes = await prisma.eventLog.count({ where: { entityId: criado.id } });
    await expect(negocios.get(criado.id, pessoas.forasteiro)).rejects.toBeInstanceOf(NaoEncontrado);
    await expect(negocios.history(criado.id, { limit: 30 }, pessoas.forasteiro)).rejects.toBeInstanceOf(NaoEncontrado);
    await expect(negocios.update(criado.id, { title: "Não autorizado" }, pessoas.forasteiro)).rejects.toBeInstanceOf(NaoEncontrado);
    expect((await negocios.get(criado.id, pessoas.ana)).title).toBe(criado.title);
    expect(await prisma.eventLog.count({ where: { entityId: criado.id } })).toBe(antes);
  });

  it("PATCH do lead exige o nível das outras edições: leitura recebe 403 sem gravar nada", async () => {
    const rota = new DetalhesNegocioController(new NegociosService(negocios));
    const telas: Tela[] = ["crm.pipelines", "crm.clientes"];
    const usuario = await prisma.user.create({ data: {
      email: `${marca}-leitura@teste.local`, name: `${marca} leitura`,
      departamentos: { create: { departamento: "crm", nivel: "leitura", telas } },
    } });
    const leitora = await autenticar({ id: usuario.id, kind: "user", acesso: { plataforma: null, departamentos: [{ departamento: "crm", nivel: "leitura", telas }] } });
    const criado = await novo();
    const antes = await prisma.deal.findUniqueOrThrow({ where: { id: criado.id }, include: { profile: true } });
    const historico = await prisma.dealHistory.count({ where: { dealId: criado.id } });
    for (const corpo of [
      { version: criado.version, title: `${marca} alterado por leitura`, ownerId: leitora.id },
      { lead: { notes: "gravado por leitura" } },
    ]) {
      await expect((async () => rota.update(criado.id, updateLeadRequestSchema.parse(corpo), leitora))()).rejects.toBeInstanceOf(ForbiddenException);
    }
    expect(await prisma.deal.findUniqueOrThrow({ where: { id: criado.id }, include: { profile: true } })).toEqual(antes);
    expect(await prisma.dealHistory.count({ where: { dealId: criado.id } })).toBe(historico);
    // Ler continua liberado.
    await expect(rota.get(criado.id, leitora)).resolves.toMatchObject({ id: criado.id });
    await expect(rota.history(criado.id, { limit: 30 }, leitora)).resolves.toMatchObject({ entries: expect.any(Array) });

    await expect(rota.update(criado.id, updateLeadRequestSchema.parse({ lead: { notes: "gravado por quem edita" } }), pessoas.ana))
      .resolves.toMatchObject({ lead: { notes: "gravado por quem edita" } });
    await expect((async () => rota.update(criado.id, updateLeadRequestSchema.parse({ lead: { notes: "sem a tela" } }), pessoas.forasteiro))())
      .rejects.toBeInstanceOf(NaoEncontrado);
    await expect((async () => rota.get(criado.id, pessoas.forasteiro))()).rejects.toBeInstanceOf(NaoEncontrado);
  }, PRAZO_MS);

  it("Membro com Pipelines ve e trabalha nos leads de todos os responsaveis", async () => {
    const proprio = await novo();
    const alheio = await novo({ ownerId: pessoas.bruno.id }, pessoas.gestor);
    expect((await negocios.get(alheio.id, pessoas.ana)).owner.id).toBe(pessoas.bruno.id);
    expect((await negocios.history(alheio.id, { limit: 30 }, pessoas.ana)).entries)
      .toContainEqual(expect.objectContaining({ kind: "created", actor: { id: pessoas.gestor.id, name: expect.any(String) } }));
    const editado = await negocios.update(alheio.id, { title: `${marca} compartilhado` }, pessoas.ana);
    expect(editado).toMatchObject({ title: `${marca} compartilhado`, owner: { id: pessoas.bruno.id } });
    await negocios.moveStage(alheio.id, { stageId: etapa("Visita técnica") }, pessoas.ana);
    await negocios.setPriority(alheio.id, { priority: "urgente" }, pessoas.ana);
    for (const action of [
      { type: "priority", priority: "urgente" },
      { type: "tag", tagId: solar.tags[0]!.id }, { type: "stage", stageId: etapa("Visita técnica") },
    ]) {
      const lote = await negocios.bulk(bulkDealsRequestSchema.parse({ dealIds: [proprio.id, alheio.id], action }), pessoas.ana);
      expect(lote.deals.map((item) => item.id).sort()).toEqual([proprio.id, alheio.id].sort());
    }
    await expect(negocios.moveStage(proprio.id, { stageId: etapa("Visita técnica"), beforeDealId: alheio.id }, pessoas.ana)).resolves.toMatchObject({ id: proprio.id });
    for (const pessoa of [pessoas.ana, pessoas.bruno]) {
      const lista = await pipelines.list(pessoa);
      expect(lista.responsaveis.map((r) => r.id)).toEqual(expect.arrayContaining([pessoas.ana.id, pessoas.bruno.id]));
      const funil = lista.pipelines.find((p) => p.id === solar.id)!;
      expect(funil.dealCount).toBe(await prisma.deal.count({ where: { pipelineId: solar.id } }));
      for (const stage of funil.stages) expect(stage.dealCount).toBe(await prisma.deal.count({ where: { stageId: stage.id } }));
      expect((await negocios.list({ pipelineId: solar.id, status: "all" }, pessoa)).deals.map((item) => item.id))
        .toEqual(expect.arrayContaining([proprio.id, alheio.id]));
    }
    const transferivel = await novo({ ownerId: pessoas.bruno.id }, pessoas.gestor);
    await expect(negocios.transfer(transferivel.id, transferDealRequestSchema.parse({ pipelineId: mercadoLivre.id, stageId: mercadoLivre.stages[0]!.id }), pessoas.ana))
      .resolves.toMatchObject({ owner: { id: pessoas.bruno.id }, pipelineId: mercadoLivre.id });
  }, PRAZO_MS);

  it("só gestão atribui a outra pessoa, mesmo com vínculo antigo de gestor do funil", async () => {
    const proprio = await novo();
    await prisma.pipelineMember.create({ data: { pipelineId: solar.id, userId: pessoas.ana.id, role: "gestor" } });
    try {
      await expect(novo({ ownerId: pessoas.bruno.id })).rejects.toBeInstanceOf(AcessoNegado);
      await expect(negocios.update(proprio.id, { ownerId: pessoas.bruno.id }, pessoas.ana)).rejects.toBeInstanceOf(AcessoNegado);
      await expect(negocios.transfer(proprio.id, transferDealRequestSchema.parse({ pipelineId: mercadoLivre.id, stageId: mercadoLivre.stages[0]!.id, ownerId: pessoas.bruno.id }), pessoas.ana)).rejects.toBeInstanceOf(AcessoNegado);
      await expect(negocios.bulk({ dealIds: [proprio.id], action: { type: "owner", ownerId: pessoas.bruno.id } }, pessoas.ana)).rejects.toBeInstanceOf(AcessoNegado);
      expect((await negocios.get(proprio.id, pessoas.ana)).owner.id).toBe(pessoas.ana.id);
    } finally {
      await prisma.pipelineMember.deleteMany({ where: { pipelineId: solar.id, userId: pessoas.ana.id } });
    }
    await prisma.userDepartamento.updateMany({ where: { userId: pessoas.gestor.id }, data: { nivel: "membro" } });
    try {
      await expect(negocios.get(proprio.id, pessoas.gestor)).resolves.toMatchObject({ id: proprio.id });
      await expect(novo({ ownerId: pessoas.bruno.id }, pessoas.gestor)).rejects.toBeInstanceOf(AcessoNegado);
    } finally {
      await prisma.userDepartamento.updateMany({ where: { userId: pessoas.gestor.id }, data: { nivel: "gerente" } });
    }
  });

  it("a tela, nao o dono, controla o cliente relacionado; o lead e seu historico continuam visiveis", async () => {
    const cliente = await prisma.client.create({ data: { ownerId: pessoas.ana.id, name: `${marca} Cliente transferido` } });
    const proprio = await novo({ clientId: cliente.id });
    await negocios.update(proprio.id, { title: `${marca} Edicao da gestao` }, pessoas.gestor);
    await prisma.client.update({ where: { id: cliente.id }, data: { ownerId: pessoas.bruno.id } });
    expect((await negocios.get(proprio.id, pessoas.ana)).client).toMatchObject({ id: cliente.id, name: cliente.name });
    const pipelineOnly: AuthPrincipal = { ...pessoas.ana, acesso: { plataforma: null, departamentos: [{ departamento: "crm", nivel: "membro", telas: ["crm.pipelines"] }] } };
    await prisma.userDepartamento.updateMany({ where: { userId: pessoas.ana.id }, data: { telas: ["crm.pipelines"] } });
    try {
      const detalhe = await negocios.get(proprio.id, pipelineOnly);
      expect(detalhe).toMatchObject({ id: proprio.id, client: null, lead: { name: proprio.lead.name } });
      expect((await negocios.list({ pipelineId: solar.id, status: "all" }, pipelineOnly)).deals.find((d) => d.id === proprio.id)?.client).toBeNull();
      await expect(negocios.clientOptions(cliente.id, pipelineOnly)).rejects.toBeInstanceOf(AcessoNegado);
      const historico = await negocios.history(proprio.id, { limit: 30 }, pipelineOnly);
      expect(historico.entries.find((e) => e.kind === "field_changed")?.actor?.id).toBe(pessoas.gestor.id);
      expect((await prisma.deal.findUniqueOrThrow({ where: { id: proprio.id } })).clientId).toBe(cliente.id);
      expect(await prisma.dealHistory.count({ where: { dealId: proprio.id, actorId: pessoas.gestor.id } })).toBe(1);
    } finally {
      await prisma.userDepartamento.updateMany({ where: { userId: pessoas.ana.id }, data: { telas: ["crm.pipelines", "crm.clientes"] } });
    }
  }, PRAZO_MS);

  it("Clientes concedido permite contatos, vinculos e deduplicacao independentemente do responsavel", async () => {
    const privado = await prisma.client.create({ data: { ownerId: pessoas.bruno.id, name: `${marca} Privado`, document: gerarCpf(), contacts: { create: { name: "Contato privado" } } } });
    const compartilhado = await prisma.client.create({ data: { name: `${marca} Compartilhado`, contacts: { create: { name: "Contato compartilhado" } } } });
    for (const cliente of [privado, compartilhado]) {
      expect((await negocios.clientOptions(cliente.id, pessoas.ana)).contacts).toHaveLength(1);
      expect((await novo({ clientId: cliente.id })).client).toMatchObject({ id: cliente.id });
    }
    const porEscolha = await novo({ lead: { personType: "pf", name: `${marca} Escolha`, phone: "92999990000" } });
    const porDocumento = await novo({ lead: { personType: "pf", name: `${marca} Documento`, document: privado.document, phone: "92999990000" } });
    const escolhido = await negocios.convert(porEscolha.id, { resolution: { type: "link", clientId: privado.id } }, pessoas.ana);
    const encontrado = await negocios.convert(porDocumento.id, {}, pessoas.ana);
    expect(clienteDaConversao(escolhido).id).toBe(privado.id);
    expect(clienteDaConversao(encontrado).id).toBe(privado.id);
    expect(await prisma.deal.count({ where: { id: { in: [porEscolha.id, porDocumento.id] }, clientId: privado.id, status: "won" } })).toBe(2);
  }, PRAZO_MS);

  it("edita dados comerciais, origem/endereço/complemento e contato próprio com antes/depois", async () => {
    const criado = await novo({ contact: { name: "Contato inicial", phone: "92999991111" } });
    const detalhe = await negocios.get(criado.id, pessoas.gestor);
    const atualizado = await negocios.update(criado.id, updateLeadRequestSchema.parse({
      version: detalhe.version, title: `${marca} Título alterado`, value: "850.5", expectedCloseDate: "2028-02-29",
      ownerId: pessoas.bruno.id, tagIds: [solar.tags[0]!.id],
      lead: { origin: "indicacao", street: "Rua de teste", addressComplement: "Sala sintética", postalCode: "69000000" },
      contact: { name: "Contato alterado", phone: "92999992222", phoneIsWhatsapp: true },
    }), pessoas.gestor);
    expect(atualizado).toMatchObject({ value: "850.50", expectedCloseDate: "2028-02-29", owner: { id: pessoas.bruno.id },
      lead: { origin: "indicacao", addressComplement: "Sala sintética" }, contact: { name: "Contato alterado", phoneIsWhatsapp: true } });
    expect(atualizado.version).toBeGreaterThan(detalhe.version);
    const historico = await negocios.history(criado.id, { limit: 100 }, pessoas.gestor);
    expect(historico.entries).toContainEqual(expect.objectContaining({ kind: "field_changed", field: "value", before: "620000.00", after: "850.50", actor: { id: pessoas.gestor.id, name: expect.any(String) } }));
    expect(historico.entries).toContainEqual(expect.objectContaining({ field: "lead.addressComplement", before: null, after: "Sala sintética" }));
    expect(historico.entries).toContainEqual(expect.objectContaining({ field: "contact.phone", before: "92999991111", after: "92999992222" }));
    const eventos = await prisma.eventLog.findMany({ where: { entityId: criado.id, eventName: "commercial.deal.updated" } });
    expect(JSON.stringify(eventos.map((e) => e.payload))).not.toContain("Sala sintética");
  });

  it("persiste qualificação própria sem contato, audita, preserva omissão e permite limpar", async () => {
    const campos = { companyName: "Empresa sintética", landlinePhone: "9233334444", website: "https://example.com", mainInterest: "Solar", jobTitle: "Diretora" };
    const criado = await novo({ lead: { personType: "pf", name: `${marca} Qualificação`, phone: "92999990000", ...campos } });
    const outro = await novo();
    const detalhe = await negocios.get(criado.id, pessoas.ana);
    expect(detalhe).toMatchObject({ lead: campos, contact: null });
    const mudancas = { companyName: "Outra empresa", landlinePhone: "(92) 3333-5555", website: "http://example.org", mainInterest: "Mercado livre", jobTitle: "Gerente" };
    const normalizado = { ...mudancas, landlinePhone: "9233335555" };
    const atualizado = await negocios.update(criado.id, updateLeadRequestSchema.parse({ version: detalhe.version, lead: mudancas }), pessoas.ana);
    expect((await negocios.get(criado.id, pessoas.ana)).lead).toMatchObject(normalizado);
    expect(atualizado.version).toBeGreaterThan(detalhe.version);
    const historico = await negocios.history(criado.id, { limit: 100 }, pessoas.ana);
    for (const campo of Object.keys(campos) as Array<keyof typeof campos>) {
      expect(historico.entries).toContainEqual(expect.objectContaining({ field: `lead.${campo}`, before: campos[campo], after: normalizado[campo] }));
    }
    const eventos = await prisma.eventLog.findMany({ where: { entityId: criado.id, eventName: "commercial.deal.updated" } });
    expect(eventos).toHaveLength(1);
    expect(JSON.stringify(eventos[0]!.payload)).not.toContain("Outra empresa");
    const noop = await negocios.update(criado.id, updateLeadRequestSchema.parse({ version: atualizado.version, lead: mudancas }), pessoas.ana);
    expect(noop.version).toBe(atualizado.version);
    const omitido = await negocios.update(criado.id, { version: atualizado.version, lead: { notes: "Preserva qualificação" } }, pessoas.ana);
    expect(omitido.lead).toMatchObject(normalizado);
    await expect(negocios.update(criado.id, { version: detalhe.version, lead: { jobTitle: "Versão antiga" } }, pessoas.ana)).rejects.toBeInstanceOf(EstadoInvalido);
    await expect(negocios.update(criado.id, { version: omitido.version, lead: { companyName: "Proibido" } }, pessoas.forasteiro)).rejects.toBeInstanceOf(NaoEncontrado);
    const limpo = await negocios.update(criado.id, updateLeadRequestSchema.parse({ version: omitido.version,
      lead: { companyName: null, landlinePhone: "", website: " ", mainInterest: null, jobTitle: "" },
    }), pessoas.ana);
    expect(limpo.lead).toMatchObject({ companyName: null, landlinePhone: null, website: null, mainInterest: null, jobTitle: null });
    expect((await negocios.get(outro.id, pessoas.ana)).lead).toMatchObject({ companyName: null, landlinePhone: null, website: null, mainInterest: null, jobTitle: null });
    expect((await negocios.history(criado.id, { limit: 100 }, pessoas.ana)).entries).toContainEqual(expect.objectContaining({ field: "lead.jobTitle", before: "Gerente", after: null }));
  });

  it("no-op normalizado não escreve versão, histórico nem auditoria, inclusive contato e etiquetas", async () => {
    const criado = await novo({ tagIds: [solar.tags[0]!.id, solar.tags[1]!.id], contact: { name: "Contato", phone: "92999991111" } });
    const detalhe = await negocios.get(criado.id, pessoas.ana);
    const antes = await prisma.eventLog.count({ where: { entityId: criado.id } });
    const atualizado = await negocios.update(criado.id, updateLeadRequestSchema.parse({ version: detalhe.version,
      title: detalhe.title, value: "620000", lead: { phone: "(92) 99999-0000" }, contact: { name: "Contato", phone: "(92) 99999-1111" },
      tagIds: [solar.tags[1]!.id, solar.tags[0]!.id],
    }), pessoas.ana);
    expect(atualizado.version).toBe(detalhe.version);
    expect(await prisma.dealHistory.count({ where: { dealId: criado.id } })).toBe(1);
    expect(await prisma.eventLog.count({ where: { entityId: criado.id } })).toBe(antes);
  });

  it("duas edições concorrentes da mesma versão têm um sucesso e um conflito", async () => {
    const criado = await novo();
    const detalhe = await negocios.get(criado.id, pessoas.ana);
    const resultados = await Promise.allSettled([
      negocios.update(criado.id, { version: detalhe.version, lead: { notes: "Primeira" } }, pessoas.ana),
      negocios.update(criado.id, { version: detalhe.version, lead: { notes: "Segunda" } }, pessoas.gestor),
    ]);
    expect(resultados.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    const falhas = resultados.filter((r) => r.status === "rejected");
    expect(falhas).toHaveLength(1);
    expect(falhas[0]).toMatchObject({ reason: expect.any(EstadoInvalido) });
    expect(await prisma.dealHistory.count({ where: { dealId: criado.id, kind: "field_changed" } })).toBe(1);
  });

  it("falha transacional da auditoria reverte dados, versão e histórico", async () => {
    const criado = await novo();
    const detalhe = await negocios.get(criado.id, pessoas.ana);
    const falha = new AuditAppender();
    falha.append = async () => { throw new Error("falha sintética de auditoria"); };
    const repositorio = comSessaoDoAtor(new PrismaNegociosRepository(prisma, falha, clientes));
    await expect(repositorio.update(criado.id, { version: detalhe.version, title: `${marca} Reverter`, lead: { notes: "Reverter" } }, pessoas.ana)).rejects.toThrow("falha sintética");
    expect(await negocios.get(criado.id, pessoas.ana)).toEqual(detalhe);
    expect(await prisma.dealHistory.count({ where: { dealId: criado.id } })).toBe(1);
  });

  it("histórico pagina sem repetição, inclusive horários iguais, e recusa cursor de outro negócio", async () => {
    const criado = await novo();
    await negocios.update(criado.id, { title: `${marca} Paginação`, value: "100" }, pessoas.ana);
    await negocios.moveStage(criado.id, { stageId: etapa("Visita técnica") }, pessoas.ana);
    await negocios.win(criado.id, ganhar(), pessoas.ana);
    await prisma.dealHistory.updateMany({ where: { dealId: criado.id }, data: { occurredAt: new Date("2026-11-02T00:00:00Z") } });
    const ids: string[] = [];
    let cursor: string | undefined;
    do {
      const pagina = await negocios.history(criado.id, { cursor, limit: 2 }, pessoas.ana);
      ids.push(...pagina.entries.map((e) => e.id));
      cursor = pagina.nextCursor ?? undefined;
    } while (cursor);
    expect(ids).toHaveLength(5);
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids).toEqual([...ids].sort().reverse());
    const outro = await novo();
    await expect(negocios.history(outro.id, { cursor: ids[0], limit: 2 }, pessoas.ana)).rejects.toBeInstanceOf(RequisicaoInvalida);
  });

  it("limpa campos e contato, preserva omissões e audita null sem depender de cliente", async () => {
    const criado = await novo({ contact: { name: "Contato", phone: "92999991111", email: "contato@teste.local" } });
    const detalhe = await negocios.get(criado.id, pessoas.ana);
    const limpo = await negocios.update(criado.id, updateLeadRequestSchema.parse({ version: detalhe.version,
      value: null, expectedCloseDate: null, lead: { addressComplement: "Complemento" }, contact: { name: "Contato", phone: null },
    }), pessoas.ana);
    expect(limpo).toMatchObject({ value: null, expectedCloseDate: null, contact: { phone: null, email: "contato@teste.local" } });
    expect((await negocios.history(criado.id, { limit: 100 }, pessoas.ana)).entries).toContainEqual(expect.objectContaining({ field: "contact.phone", before: "92999991111", after: null }));
    const removido = await negocios.update(criado.id, { version: limpo.version, contact: null }, pessoas.ana);
    expect(removido.contact).toBeNull();
    expect(removido.lead.addressComplement).toBe("Complemento");
  });

  it("nega etiquetas de outro pipeline e pessoa sem acesso, sem alteração parcial", async () => {
    const criado = await novo();
    const detalhe = await negocios.get(criado.id, pessoas.ana);
    await expect(negocios.update(criado.id, { version: detalhe.version, title: `${marca} Inválido`, tagIds: [mercadoLivre.tags[0]!.id] }, pessoas.ana)).rejects.toBeInstanceOf(RequisicaoInvalida);
    await expect(negocios.update(criado.id, { version: detalhe.version, ownerId: pessoas.forasteiro.id }, pessoas.gestor)).rejects.toBeInstanceOf(RequisicaoInvalida);
    await expect(negocios.update(criado.id, { version: detalhe.version, lead: { personType: "pf" }, contact: { name: "Contato proibido PF" } }, pessoas.ana)).rejects.toBeInstanceOf(RequisicaoInvalida);
    expect(await negocios.get(criado.id, pessoas.ana)).toEqual(detalhe);
    expect(await prisma.dealHistory.count({ where: { dealId: criado.id } })).toBe(1);
  });

  it("prioridade, etapa, ganho, perda e lote invalidam versões antigas; lote no-op não invalida", async () => {
    const criado = await novo();
    let atual = await negocios.get(criado.id, pessoas.gestor);
    const mudar = async (acao: () => Promise<unknown>) => {
      const anterior = atual;
      await acao();
      atual = await negocios.get(criado.id, pessoas.gestor);
      expect(atual.version).toBeGreaterThan(anterior.version);
      await expect(negocios.update(criado.id, { version: anterior.version, lead: { notes: "Versão vencida" } }, pessoas.gestor)).rejects.toBeInstanceOf(EstadoInvalido);
    };
    await mudar(() => negocios.setPriority(criado.id, { priority: "urgente" }, pessoas.gestor));
    await mudar(() => negocios.moveStage(criado.id, { stageId: etapa("Visita técnica") }, pessoas.gestor));
    await mudar(() => negocios.bulk({ dealIds: [criado.id], action: { type: "owner", ownerId: pessoas.bruno.id } }, pessoas.gestor));
    await mudar(() => negocios.bulk({ dealIds: [criado.id], action: { type: "tag", tagId: solar.tags[0]!.id } }, pessoas.gestor));
    const antesNoop = atual;
    const tamanhoHistorico = await prisma.dealHistory.count({ where: { dealId: criado.id } });
    await negocios.bulk({ dealIds: [criado.id], action: { type: "owner", ownerId: pessoas.bruno.id } }, pessoas.gestor);
    await negocios.bulk({ dealIds: [criado.id], action: { type: "tag", tagId: solar.tags[0]!.id } }, pessoas.gestor);
    expect((await negocios.get(criado.id, pessoas.gestor)).version).toBe(antesNoop.version);
    expect(await prisma.dealHistory.count({ where: { dealId: criado.id } })).toBe(tamanhoHistorico);
    await mudar(() => negocios.win(criado.id, ganhar(), pessoas.gestor));
    const perdido = await novo();
    const antesPerda = await negocios.get(perdido.id, pessoas.gestor);
    await negocios.lose(perdido.id, { lossReasonId: solar.lossReasons[0]!.id, note: "Nota sintética" }, pessoas.gestor);
    expect(await negocios.get(perdido.id, pessoas.gestor)).toMatchObject({ status: "lost", lossNote: "Nota sintética", version: expect.any(Number) });
    expect((await negocios.get(perdido.id, pessoas.gestor)).version).toBeGreaterThan(antesPerda.version);
  });

  it("remover etiqueta em lote tira só de quem a tem, registra no histórico e não mexe nos que não a têm", async () => {
    const [grupoA, indicacao] = solar.tags;
    const comAmbas = await novo({ tagIds: [grupoA!.id, indicacao!.id] });
    const soGrupo = await novo({ tagIds: [grupoA!.id] });
    const semNenhuma = await novo();
    const antesSem = await negocios.get(semNenhuma.id, pessoas.ana);
    const historicoAntes = await prisma.dealHistory.count({ where: { dealId: semNenhuma.id } });

    const resposta = await negocios.bulk({ dealIds: [comAmbas.id, soGrupo.id, semNenhuma.id], action: { type: "untag", tagId: grupoA!.id } }, pessoas.ana);
    const etiquetas = (id: string) => resposta.deals.find((d) => d.id === id)!.tags.map((t) => t.id);
    expect(etiquetas(comAmbas.id)).toEqual([indicacao!.id]);
    expect(etiquetas(soGrupo.id)).toEqual([]);
    expect(etiquetas(semNenhuma.id)).toEqual([]);
    expect((await negocios.get(semNenhuma.id, pessoas.ana)).version).toBe(antesSem.version);
    expect(await prisma.dealHistory.count({ where: { dealId: semNenhuma.id } })).toBe(historicoAntes);
    const evento = await prisma.dealHistory.findFirstOrThrow({ where: { dealId: soGrupo.id, field: "tagIds" }, orderBy: { occurredAt: "desc" } });
    expect(evento).toMatchObject({ kind: "field_changed", actorId: pessoas.ana.id, afterValue: [] });

    // Repetir não muda nada: o lote não grava histórico à toa.
    const total = await prisma.dealHistory.count({ where: { dealId: soGrupo.id } });
    await negocios.bulk({ dealIds: [soGrupo.id], action: { type: "untag", tagId: grupoA!.id } }, pessoas.ana);
    expect(await prisma.dealHistory.count({ where: { dealId: soGrupo.id } })).toBe(total);

    await negocios.archive(comAmbas.id, {}, pessoas.ana);
    await expect(negocios.bulk({ dealIds: [comAmbas.id], action: { type: "untag", tagId: indicacao!.id } }, pessoas.ana)).rejects.toBeInstanceOf(EstadoInvalido);
    await expect(negocios.bulk({ dealIds: [soGrupo.id], action: { type: "untag", tagId: "00000000-0000-4000-8000-000000000001" } }, pessoas.ana)).rejects.toBeInstanceOf(RequisicaoInvalida);
  });

  it("valor em aberto do pipeline soma só negócios abertos e fora do arquivo, na listagem e na leitura", async () => {
    const aberto = async () => {
      const lista = (await pipelines.list(pessoas.ana)).pipelines.find((p) => p.id === solar.id)!;
      const soma = await prisma.deal.aggregate({ where: { pipelineId: solar.id, status: "open", archivedAt: null }, _sum: { value: true } });
      expect(lista.openValue).toBe((soma._sum.value ?? 0).toString() === "0" ? "0.00" : soma._sum.value!.toFixed(2));
      expect((await pipelines.list(pessoas.ana, { pipelineId: solar.id })).pipelines[0]!.openValue).toBe(lista.openValue);
      return Number(lista.openValue);
    };
    const base = await aberto();
    const negocio = await novo({ value: "1234.50" });
    const semValor = await novo({ value: null });
    expect(await aberto()).toBeCloseTo(base + 1234.5, 2);
    await negocios.archive(semValor.id, {}, pessoas.ana);
    expect(await aberto()).toBeCloseTo(base + 1234.5, 2);
    await negocios.win(negocio.id, ganhar(), pessoas.ana);
    expect(await aberto()).toBeCloseTo(base, 2);
    expect((await pipelines.list(pessoas.ana)).pipelines.find((p) => p.id === mercadoLivre.id)!.openValue).toMatch(/^\d+\.\d{2}$/);
  }, PRAZO_MS);

  it("catálogo de segmentos: começa sem lista padrão, a gestão cadastra, quem usa o CRM lê e o lead grava o nome como texto", async () => {
    const segmentos = new PrismaSegmentosRepository(prisma, auditoria);
    const nome = `${marca} Agronegócio`;
    const outro = `${marca} Áudio`;
    try {
      const antes = await segmentos.list(pessoas.ana);
      expect(antes.canConfigure).toBe(false);
      expect(antes.segments.map((s) => s.name)).not.toContain(nome);
      expect((await segmentos.list(pessoas.gestor)).canConfigure).toBe(true);

      await expect(segmentos.create({ name: nome }, pessoas.ana)).rejects.toBeInstanceOf(AcessoNegado);
      const criado = await segmentos.create({ name: nome }, pessoas.gestor);
      await segmentos.create({ name: outro }, pessoas.gestor);
      await expect(segmentos.create({ name: nome.toUpperCase() }, pessoas.gestor)).rejects.toBeInstanceOf(Conflito);
      await expect(segmentos.list(pessoas.forasteiro)).rejects.toBeInstanceOf(AcessoNegado);

      const nomes = (await segmentos.list(pessoas.ana)).segments.map((s) => s.name).filter((n) => n.startsWith(marca));
      expect(nomes).toEqual([nome, outro]);
      expect(await prisma.eventLog.count({ where: { entityId: criado.id, eventName: "commercial.lead_segment.created" } })).toBe(1);
      expect(await prisma.leadSegment.findUniqueOrThrow({ where: { id: criado.id } })).toMatchObject({ createdById: pessoas.gestor.id });

      const negocio = await novo({ lead: { personType: "pf", name: `${marca} Segmentado`, phone: "92999990000", mainInterest: criado.name } });
      expect((await negocios.get(negocio.id, pessoas.ana)).lead.mainInterest).toBe(nome);
    } finally {
      await prisma.leadSegment.deleteMany({ where: { name: { startsWith: marca } } });
    }
  }, PRAZO_MS);

  it("possível duplicidade acha negócio pelo mesmo e-mail, telefone ou documento, no lead e nos contatos, sem arquivados", async () => {
    const e = `${marca.toLowerCase()}.dup@exemplo.com`.replace(/[^a-z0-9.@]/g, "");
    const documento = "99999900291";
    const original = await novo({ lead: { personType: "pf", name: `${marca} Dup`, phone: "92988887777", email: e, document: documento } });
    const pelaContato = await novo({ lead: { personType: "pj", name: `${marca} Contato`, phone: "92911112222" }, contact: { name: "Contato Dup", phone: "92955554444", email: `${marca.toLowerCase()}.contato@exemplo.com`.replace(/[^a-z0-9.@]/g, "") } });
    const achados = async (consulta: Record<string, string>) => (await negocios.duplicates(consulta, pessoas.ana)).matches;

    const porEmail = await achados({ email: e.toUpperCase() });
    expect(porEmail.map((m) => m.id)).toEqual([original.id]);
    expect(porEmail[0]).toMatchObject({ number: original.number, title: original.title, leadName: `${marca} Dup`, status: "open", matchedOn: ["email"], owner: { id: pessoas.ana.id }, pipeline: { id: solar.id }, stage: { name: "Qualificação" } });
    expect(porEmail[0]!.updatedAt).toEqual(expect.any(String));

    const combinado = await achados({ phone: "(92) 98888-7777", document: "999.999.002-91", email: "outro@exemplo.com" });
    expect(combinado).toHaveLength(1);
    expect(combinado[0]!.matchedOn).toEqual(["phone", "document"]);
    expect((await achados({ phone: "+55 92 98888-7777" })).map((m) => m.id)).toEqual([original.id]);
    expect((await achados({ phone: "92955554444" })).map((m) => m.id)).toEqual([pelaContato.id]);
    expect((await achados({ email: `${marca.toLowerCase()}.contato@exemplo.com`.replace(/[^a-z0-9.@]/g, "") })).map((m) => m.id)).toEqual([pelaContato.id]);

    expect(await achados({ email: e, excludeDealId: original.id })).toEqual([]);
    expect(await achados({ email: "incompleto@", phone: "929" })).toEqual([]);
    expect(await achados({})).toEqual([]);

    await negocios.lose(original.id, { lossReasonId: solar.lossReasons[0]!.id }, pessoas.ana);
    expect((await achados({ email: e }))[0]).toMatchObject({ id: original.id, status: "lost" });
    await negocios.archive(original.id, {}, pessoas.ana);
    expect(await achados({ email: e })).toEqual([]);
  }, PRAZO_MS);

  it("retornar etapa exige o motivo, que fica no histórico; avançar e reordenar não pedem", async () => {
    const negocio = await novo();
    await negocios.moveStage(negocio.id, { stageId: etapa("Cotações/Proposta") }, pessoas.ana);
    const antes = await negocios.get(negocio.id, pessoas.ana);
    const eventos = await prisma.dealHistory.count({ where: { dealId: negocio.id } });

    for (const note of [undefined, "   "]) {
      const erro = await negocios.moveStage(negocio.id, { stageId: etapa("Qualificação"), note }, pessoas.ana).catch((e: unknown) => e);
      expect(erro).toBeInstanceOf(RequisicaoInvalida);
      expect(JSON.stringify((erro as RequisicaoInvalida).detalhes ?? erro)).toContain("note");
    }
    expect(await negocios.bulk({ dealIds: [negocio.id], action: { type: "stage", stageId: etapa("Qualificação") } }, pessoas.ana).catch((e: unknown) => e)).toBeInstanceOf(RequisicaoInvalida);
    expect(await prisma.dealHistory.count({ where: { dealId: negocio.id } })).toBe(eventos);
    expect((await negocios.get(negocio.id, pessoas.ana)).version).toBe(antes.version);

    const voltou = await negocios.moveStage(negocio.id, { stageId: etapa("Qualificação"), note: "  Faltou o documento do cliente  " }, pessoas.ana);
    expect(voltou.stageId).toBe(etapa("Qualificação"));
    const retorno = await prisma.dealHistory.findFirstOrThrow({ where: { dealId: negocio.id, kind: "stage_changed", field: "note" } });
    expect(retorno).toMatchObject({ afterValue: "Faltou o documento do cliente", fromStageName: "Cotações/Proposta", toStageName: "Qualificação", actorId: pessoas.ana.id });

    // Avançar não pede motivo (e, se vier, também fica no histórico); o lote leva o motivo a todos.
    await negocios.moveStage(negocio.id, { stageId: etapa("Cotações/Proposta") }, pessoas.ana);
    await negocios.bulk({ dealIds: [negocio.id], action: { type: "stage", stageId: etapa("Qualificação"), note: "Lote voltou" } }, pessoas.ana);
    expect(await prisma.dealHistory.count({ where: { dealId: negocio.id, field: "note", afterValue: { equals: "Lote voltou" } } })).toBe(1);
  }, PRAZO_MS);

  it("reabrir devolve ganho e perdido ao quadro: etapa e responsável mantidos ou escolhidos, perda desfeita, histórico com o motivo", async () => {
    const perdido = await novo();
    await negocios.moveStage(perdido.id, { stageId: etapa("Cotações/Proposta") }, pessoas.ana);
    const prazo = solar.lossReasons.find((m) => m.asksRevisitDate)!;
    await negocios.lose(perdido.id, { lossReasonId: prazo.id, note: "Sem verba", revisitOn: "2099-01-10" }, pessoas.ana);
    await expect(negocios.reopen(perdido.id, { version: 1 }, pessoas.ana)).rejects.toBeInstanceOf(EstadoInvalido);

    const reaberto = await negocios.reopen(perdido.id, { note: "Cliente voltou a falar" }, pessoas.ana);
    expect(reaberto).toMatchObject({ status: "open", closedAt: null, lossReason: null, revisitOn: null, owner: { id: pessoas.ana.id } });
    expect(reaberto.stageId).toBe(etapa("Cotações/Proposta"));
    expect(await prisma.deal.findUniqueOrThrow({ where: { id: perdido.id }, select: { lossNote: true, lossReasonId: true } })).toEqual({ lossNote: null, lossReasonId: null });
    expect((await negocios.list({ pipelineId: solar.id, status: "open" }, pessoas.ana)).deals.map((d) => d.id)).toContain(perdido.id);
    const evento = await prisma.dealHistory.findFirstOrThrow({ where: { dealId: perdido.id, kind: "reopened" } });
    expect(evento).toMatchObject({ beforeValue: "lost", afterValue: "Cliente voltou a falar", actorId: pessoas.ana.id, toStageName: "Cotações/Proposta" });
    await expect(negocios.reopen(perdido.id, {}, pessoas.ana)).rejects.toBeInstanceOf(EstadoInvalido);

    const ganho = await novo();
    await negocios.win(ganho.id, ganhar(), pessoas.ana);
    const versaoGanho = (await negocios.get(ganho.id, pessoas.ana)).version;
    await expect(negocios.reopen(ganho.id, { version: versaoGanho + 5 }, pessoas.ana)).rejects.toBeInstanceOf(EstadoInvalido);
    const outro = await negocios.reopen(ganho.id, { stageId: etapa("Visita técnica"), ownerId: pessoas.bruno.id, version: versaoGanho }, pessoas.gestor);
    expect(outro).toMatchObject({ status: "open", stageId: etapa("Visita técnica"), owner: { id: pessoas.bruno.id } });
    expect(await prisma.dealHistory.count({ where: { dealId: ganho.id, kind: "field_changed", field: "ownerId" } })).toBe(1);
    expect(await prisma.dealHistory.findFirstOrThrow({ where: { dealId: ganho.id, kind: "reopened" } })).toMatchObject({ beforeValue: "won", afterValue: null });

    const perdidoSemAcesso = async () => {
      const outroNegocio = await novo();
      await negocios.lose(outroNegocio.id, { lossReasonId: solar.lossReasons[0]!.id }, pessoas.ana);
      return outroNegocio.id;
    };
    const arquivado = await novo();
    await negocios.lose(arquivado.id, { lossReasonId: solar.lossReasons[0]!.id }, pessoas.ana);
    await negocios.archive(arquivado.id, {}, pessoas.ana);
    await expect(negocios.reopen(arquivado.id, {}, pessoas.ana)).rejects.toBeInstanceOf(EstadoInvalido);
    await expect(negocios.reopen(await perdidoSemAcesso(), { ownerId: pessoas.bruno.id }, pessoas.ana)).rejects.toBeInstanceOf(AcessoNegado);
    await expect(negocios.reopen(ganho.id, { stageId: "00000000-0000-4000-8000-000000000001" }, pessoas.ana)).rejects.toBeInstanceOf(EstadoInvalido);
  }, PRAZO_MS);

  it("arquivar tira do quadro sem apagar o histórico, restaurar devolve à mesma etapa e posição", async () => {
    const criado = await novo({ priority: "urgente", tagIds: [solar.tags[0]!.id] });
    await negocios.moveStage(criado.id, { stageId: etapa("Cotações/Proposta") }, pessoas.ana);
    const antes = await negocios.get(criado.id, pessoas.ana);
    const posicao = (await prisma.deal.findUniqueOrThrow({ where: { id: criado.id }, select: { position: true } })).position;

    const arquivado = await negocios.archive(criado.id, { version: antes.version }, pessoas.bruno);
    expect(arquivado.archivedAt).not.toBeNull();
    expect((await negocios.list({ pipelineId: solar.id, status: "open" }, pessoas.ana)).deals.map((d) => d.id)).not.toContain(criado.id);
    expect((await negocios.list({ pipelineId: solar.id, status: "open", archived: "only" }, pessoas.ana)).deals.map((d) => d.id)).toContain(criado.id);
    expect((await negocios.list({ pipelineId: solar.id, status: "open", archived: "include" }, pessoas.ana)).deals.map((d) => d.id)).toContain(criado.id);
    // Arquivado é só leitura até restaurar, e não se arquiva duas vezes.
    await expect(negocios.moveStage(criado.id, { stageId: etapa("Visita técnica") }, pessoas.ana)).rejects.toBeInstanceOf(EstadoInvalido);
    await expect(negocios.update(criado.id, { title: "Arquivado" }, pessoas.ana)).rejects.toBeInstanceOf(EstadoInvalido);
    await expect(negocios.setPriority(criado.id, { priority: null }, pessoas.ana)).rejects.toBeInstanceOf(EstadoInvalido);
    await expect(negocios.bulk({ dealIds: [criado.id], action: { type: "priority", priority: null } }, pessoas.ana)).rejects.toBeInstanceOf(EstadoInvalido);
    await expect(negocios.archive(criado.id, {}, pessoas.ana)).rejects.toBeInstanceOf(EstadoInvalido);
    await expect(negocios.archive(criado.id, {}, pessoas.forasteiro)).rejects.toBeInstanceOf(NaoEncontrado);
    await expect(negocios.restore(criado.id, { version: antes.version }, pessoas.ana)).rejects.toBeInstanceOf(EstadoInvalido);

    const restaurado = await negocios.restore(criado.id, {}, pessoas.ana);
    expect(restaurado).toMatchObject({ archivedAt: null, stageId: etapa("Cotações/Proposta"), status: "open", priority: "urgente" });
    expect((await prisma.deal.findUniqueOrThrow({ where: { id: criado.id }, select: { position: true } })).position.equals(posicao)).toBe(true);
    await expect(negocios.restore(criado.id, {}, pessoas.ana)).rejects.toBeInstanceOf(EstadoInvalido);
    expect((await negocios.list({ pipelineId: solar.id, status: "open" }, pessoas.ana)).deals.map((d) => d.id)).toContain(criado.id);

    const historico = await prisma.dealHistory.findMany({ where: { dealId: criado.id, kind: { in: ["archived", "restored"] } }, orderBy: { occurredAt: "asc" } });
    expect(historico.map((h) => [h.kind, h.actorId])).toEqual([["archived", pessoas.bruno.id], ["restored", pessoas.ana.id]]);
    expect(await prisma.eventLog.count({ where: { eventName: { in: ["commercial.deal.archived", "commercial.deal.restored"] }, entityId: criado.id } })).toBe(2);
    // Ganho e perdido também arquivam, sem mudar o desfecho.
    const ganho = await novo();
    await negocios.win(ganho.id, ganhar(), pessoas.ana);
    expect(await negocios.archive(ganho.id, {}, pessoas.ana)).toMatchObject({ status: "won" });
    expect(await negocios.restore(ganho.id, {}, pessoas.ana)).toMatchObject({ status: "won", archivedAt: null });
  });

  it("duplicar copia os dados do negócio, sem atividades, documentos nem histórico, e o dono é quem duplica", async () => {
    const original = await novo({
      priority: "medio", clientId: clienteId, tagIds: [solar.tags[0]!.id], contact: { name: "Juliana Prado", phone: "92988887777" },
    });
    await prisma.activity.create({ data: { dealId: original.id, type: "task", title: `${marca} tarefa`, createdByType: "user", createdById: pessoas.ana.id, creationRequestId: randomUUID(), creationHash: randomBytes(16).toString("hex"),
      rounds: { create: { number: 1, ownerId: pessoas.ana.id, startsAt: new Date(), dueAt: new Date(Date.now() + 86_400_000), openedAt: new Date(), openedByType: "user", openedById: pessoas.ana.id } } } });
    const copia = await negocios.duplicate(original.id, pessoas.bruno);

    expect(copia.id).not.toBe(original.id);
    expect(copia).toMatchObject({
      status: "open", stageId: original.stageId, pipelineId: original.pipelineId, priority: "medio", value: "620000.00", expectedCloseDate: "2026-12-15",
      title: `${original.title} (cópia)`, owner: { id: pessoas.bruno.id }, client: original.client, archivedAt: null,
    });
    expect(copia.lead).toEqual(original.lead);
    expect(copia.contact).toMatchObject({ name: "Juliana Prado", phone: "92988887777" });
    expect(copia.contact?.id).not.toBe(original.contact?.id);
    expect(copia.tags.map((t) => t.id)).toEqual(original.tags.map((t) => t.id));
    expect(await prisma.activity.count({ where: { dealId: copia.id } })).toBe(0);
    const atividades = (await prisma.activity.findMany({ where: { dealId: original.id }, select: { id: true } })).map((a) => a.id);
    await prisma.activityRound.deleteMany({ where: { activityId: { in: atividades } } });
    await prisma.activity.deleteMany({ where: { id: { in: atividades } } });
    expect(await prisma.leadDocument.count({ where: { dealId: copia.id } })).toBe(0);
    expect((await prisma.dealHistory.findMany({ where: { dealId: copia.id } })).map((h) => h.kind)).toEqual(["created"]);
    expect(await prisma.eventLog.count({ where: { eventName: "commercial.deal.duplicated", entityId: copia.id } })).toBe(1);
    await expect(negocios.duplicate(original.id, pessoas.forasteiro)).rejects.toBeInstanceOf(NaoEncontrado);
    // Arquivado pode ser duplicado; a cópia nasce no quadro.
    await negocios.archive(original.id, {}, pessoas.ana);
    expect(await negocios.duplicate(original.id, pessoas.ana)).toMatchObject({ archivedAt: null, status: "open" });
  });

  it(
    "a vendedora cria o lead com cliente e contato; todos com as telas concedidas o veem",
    async () => {
      const negocio = await novo({
        clientId: clienteId,
        contact: { name: "Juliana Prado" },
        tagIds: [solar.tags[0]!.id],
      });

      expect(negocio).toMatchObject({ status: "open", companyId: "waze", value: "620000.00", expectedCloseDate: "2026-12-15" });
      expect(negocio.contact?.name).toBe("Juliana Prado");
      expect(negocio.lead).toMatchObject({ personType: "pj", name: `${marca} Lead`, phone: "92999990000" });
      expect(negocio.client).toEqual({ id: clienteId, name: `${marca} Logística Igarapé` });
      expect(negocio.tags.map((t) => t.name)).toEqual(["Grupo A"]);

      const doBruno = await negocios.list({ pipelineId: solar.id, status: "open" }, pessoas.bruno);
      expect(doBruno.deals.map((d) => d.id)).toContain(negocio.id);
      const doGestor = await negocios.list({ pipelineId: solar.id, status: "open" }, pessoas.gestor);
      expect(doGestor.deals.find((d) => d.id === negocio.id)?.client).toEqual(negocio.client);
      await expect(negocios.list({ pipelineId: solar.id, status: "open" }, pessoas.forasteiro)).rejects.toBeInstanceOf(NaoEncontrado);

      const historico = await prisma.dealHistory.findMany({ where: { dealId: negocio.id } });
      expect(historico).toMatchObject([{ kind: "created", toStageName: "Qualificação", actorId: pessoas.ana.id }]);
      expect(await prisma.eventLog.count({ where: { eventName: "commercial.deal.created", entityId: negocio.id } })).toBe(1);
    },
    PRAZO_MS,
  );

  it(
    "sem clientId o lead nasce sem cliente; recusa responsável sem acesso ao CRM e cliente inexistente",
    async () => {
      const semCliente = await novo();
      expect(semCliente.client).toBeNull();
      await expect(novo({ ownerId: pessoas.forasteiro.id }, pessoas.gestor)).rejects.toBeInstanceOf(RequisicaoInvalida);
      await expect(novo({ clientId: randomUUID() })).rejects.toBeInstanceOf(RequisicaoInvalida);
      await expect(novo({ stageId: mercadoLivre.stages[0]!.id })).rejects.toBeInstanceOf(RequisicaoInvalida);
    },
    PRAZO_MS,
  );

  it("grava, limpa e altera prioridades em lote apenas em negócios abertos", async () => {
    const primeiro = await novo({ priority: "urgente" });
    const segundo = await novo();
    expect(primeiro.priority).toBe("urgente");
    expect(segundo.priority).toBeNull();
    expect((await negocios.setPriority(primeiro.id, { priority: null }, pessoas.ana)).priority).toBeNull();
    await negocios.bulk({ dealIds: [primeiro.id, segundo.id], action: { type: "priority", priority: "medio" } }, pessoas.ana);
    const historico = await prisma.dealHistory.findMany({ where: { dealId: primeiro.id, kind: "priority_changed" }, orderBy: { occurredAt: "asc" } });
    expect(historico.map(({ fromPriority, toPriority }) => [fromPriority, toPriority])).toEqual([["urgente", null], [null, "medio"]]);
    await negocios.win(segundo.id, ganhar(), pessoas.ana);
    await expect(negocios.setPriority(segundo.id, { priority: "normal" }, pessoas.ana)).rejects.toBeInstanceOf(EstadoInvalido);
    await expect(negocios.bulk({ dealIds: [primeiro.id, segundo.id], action: { type: "priority", priority: "normal" } }, pessoas.ana)).rejects.toBeInstanceOf(EstadoInvalido);
    expect((await negocios.list({ pipelineId: solar.id, status: "open" }, pessoas.ana)).deals.find((d) => d.id === primeiro.id)?.priority).toBe("medio");
    await expect(negocios.setPriority(primeiro.id, { priority: "normal" }, pessoas.forasteiro)).rejects.toBeInstanceOf(NaoEncontrado);
  });

  it("gera números únicos globalmente em criações concorrentes entre pipelines", async () => {
    const negociosCriados = await Promise.all(Array.from({ length: 12 }, (_, indice) => novo(indice % 2 === 0 ? {} : {
      pipelineId: mercadoLivre.id,
      stageId: mercadoLivre.stages[0]!.id,
    })));
    const numeros = negociosCriados.map((negocio) => negocio.number);
    expect(numeros.every((numero) => Number.isInteger(numero) && numero > 0)).toBe(true);
    expect(new Set(numeros).size).toBe(negociosCriados.length);
    const salvos = await prisma.deal.findMany({ where: { id: { in: negociosCriados.map((negocio) => negocio.id) } }, select: { number: true } });
    expect(salvos.map((negocio) => negocio.number).sort((a, b) => a - b)).toEqual([...numeros].sort((a, b) => a - b));
  });

  it("persiste ordem, respeita referência e rebalanceia quando o espaço acaba", async () => {
    const a = await novo();
    const b = await novo();
    const c = await novo();
    const ids = [a.id, b.id, c.id];
    const ordem = async () => (await negocios.list({ pipelineId: solar.id, status: "open" }, pessoas.ana)).deals.filter((n) => ids.includes(n.id)).map((n) => n.id);
    expect(await ordem()).toEqual([c.id, b.id, a.id]);
    const antes = await prisma.deal.findUniqueOrThrow({ where: { id: a.id } });
    await negocios.moveStage(a.id, { stageId: a.stageId, beforeDealId: c.id }, pessoas.ana);
    expect(await ordem()).toEqual([a.id, c.id, b.id]);
    await negocios.moveStage(a.id, { stageId: a.stageId, beforeDealId: null }, pessoas.ana);
    expect(await ordem()).toEqual([c.id, b.id, a.id]);
    await negocios.moveStage(a.id, { stageId: a.stageId }, pessoas.ana);
    expect(await ordem()).toEqual([c.id, b.id, a.id]);
    const depois = await prisma.deal.findUniqueOrThrow({ where: { id: a.id } });
    expect(depois.stageEnteredAt).toEqual(antes.stageEnteredAt);
    expect(await prisma.dealHistory.count({ where: { dealId: a.id, kind: "stage_changed" } })).toBe(0);
    await expect(negocios.moveStage(a.id, { stageId: a.stageId, beforeDealId: a.id }, pessoas.ana)).rejects.toBeInstanceOf(RequisicaoInvalida);
    await prisma.deal.update({ where: { id: c.id }, data: { position: "10" } });
    await prisma.deal.update({ where: { id: b.id }, data: { position: "10.0000000001" } });
    await negocios.moveStage(a.id, { stageId: a.stageId, beforeDealId: b.id }, pessoas.ana);
    expect(await ordem()).toEqual([c.id, a.id, b.id]);
    const posicoes = await prisma.deal.findMany({ where: { id: { in: ids } }, select: { position: true } });
    expect(new Set(posicoes.map((p) => p.position.toString())).size).toBe(3);
  });

  it("serializa movimentos simultâneos para a mesma etapa", async () => {
    const referencia = await novo();
    const a = await novo({ stageId: etapa("Visita técnica") });
    const b = await novo({ stageId: etapa("Visita técnica") });
    await Promise.all([a, b].map((n, index) => negocios.moveStage(n.id, { stageId: referencia.stageId, beforeDealId: referencia.id, note: "Voltou para qualificar" }, index === 0 ? pessoas.ana : pessoas.gestor)));
    const encontrados = (await negocios.list({ pipelineId: solar.id, status: "open" }, pessoas.ana)).deals.filter((n) => [a.id, b.id, referencia.id].includes(n.id));
    expect(new Set(encontrados.slice(0, 2).map((n) => n.id))).toEqual(new Set([a.id, b.id]));
    expect(encontrados[2]?.id).toBe(referencia.id);
    const posicoes = await prisma.deal.findMany({ where: { id: { in: [a.id, b.id, referencia.id] } }, select: { position: true } });
    expect(new Set(posicoes.map((p) => p.position.toString())).size).toBe(3);
  });

  it("transfere simultaneamente negócios em sentidos opostos sem deadlock", async () => {
    const naSolar = await novo();
    const noMercado = await novo({ pipelineId: mercadoLivre.id, stageId: mercadoLivre.stages[0]!.id });
    const [paraMercado, paraSolar] = await Promise.all([
      negocios.transfer(naSolar.id, transferDealRequestSchema.parse({ pipelineId: mercadoLivre.id, stageId: mercadoLivre.stages[0]!.id }), pessoas.ana),
      negocios.transfer(noMercado.id, transferDealRequestSchema.parse({ pipelineId: solar.id, stageId: etapa("Qualificação") }), pessoas.gestor),
    ]);
    expect(paraMercado.pipelineId).toBe(mercadoLivre.id);
    expect(paraSolar.pipelineId).toBe(solar.id);
  }, PRAZO_MS);

  it("preserva a ordem em mil inserções sucessivas no mesmo intervalo, com rebalanceamento", async () => {
    const antes = await novo();
    const ancora = await novo();
    await prisma.deal.update({ where: { id: antes.id }, data: { position: "10" } });
    await prisma.deal.update({ where: { id: ancora.id }, data: { position: "10.0000000001" } });
    const ids = Array.from({ length: 1000 }, () => randomUUID());
    await prisma.deal.createMany({ data: ids.map((id, index) => ({
      id, pipelineId: solar.id, stageId: etapa("Visita técnica"), clientId: clienteId,
      ownerId: pessoas.ana.id, title: `${marca} inserção ${index}`, position: index * 1024,
    })) });
    await prisma.leadProfile.createMany({ data: ids.map((dealId) => ({ dealId, personType: "pf" as const, name: `${marca} lead em massa` })) });
    for (const id of ids) {
      await negocios.moveStage(id, { stageId: ancora.stageId, beforeDealId: ancora.id, note: "Voltou para qualificar" }, pessoas.ana);
    }
    const ordenados = await prisma.deal.findMany({
      where: { id: { in: [antes.id, ...ids, ancora.id] } },
      orderBy: [{ position: "asc" }, { id: "asc" }], select: { id: true, position: true },
    });
    expect(ordenados.map((n) => n.id)).toEqual([antes.id, ...ids, ancora.id]);
    expect(new Set(ordenados.map((n) => n.position.toString())).size).toBe(1002);
    expect(ordenados[0]!.position.toString()).not.toBe("10");
    const listados = await negocios.list({ pipelineId: solar.id, status: "open" }, pessoas.ana);
    const selecionados = new Set([antes.id, ...ids, ancora.id]);
    expect(listados.deals.filter((n) => selecionados.has(n.id)).map((n) => n.id)).toEqual([antes.id, ...ids, ancora.id]);
  }, 180_000);

  it("lista negócios fechados com desempate determinístico por id em status all", async () => {
    const a = await novo();
    const b = await novo();
    await negocios.win(a.id, ganhar(), pessoas.ana);
    await negocios.win(b.id, ganhar(), pessoas.ana);
    await prisma.deal.updateMany({ where: { id: { in: [a.id, b.id] } }, data: { position: "12345" } });
    const lista = await negocios.list({ pipelineId: solar.id, status: "all" }, pessoas.ana);
    expect(lista.deals.filter((n) => n.id === a.id || n.id === b.id).map((n) => n.id)).toEqual([a.id, b.id].sort());
  });

  it("criação, transferência e lote entram no topo preservando a ordem do lote", async () => {
    const etapaOrigem = etapa("Qualificação");
    const etapaDestino = etapa("Visita técnica");
    const antigo = await novo({ stageId: etapaDestino });
    const a = await novo({ stageId: etapaOrigem });
    const b = await novo({ stageId: etapaOrigem });
    await negocios.bulk({ dealIds: [a.id, b.id], action: { type: "stage", stageId: etapaDestino } }, pessoas.ana);
    const ids = [antigo.id, a.id, b.id];
    const ordem = async () => (await negocios.list({ pipelineId: solar.id, status: "open" }, pessoas.ana)).deals.filter((n) => ids.includes(n.id)).map((n) => n.id);
    expect(await ordem()).toEqual([b.id, a.id, antigo.id]);
    const transferido = await novo({ pipelineId: mercadoLivre.id, stageId: mercadoLivre.stages[0]!.id });
    await negocios.transfer(transferido.id, transferDealRequestSchema.parse({ pipelineId: solar.id, stageId: etapaDestino }), pessoas.ana);
    ids.push(transferido.id);
    expect((await ordem())[0]).toBe(transferido.id);
    const novoNoTopo = await novo({ stageId: etapaDestino });
    ids.push(novoNoTopo.id);
    expect((await ordem())[0]).toBe(novoNoTopo.id);
    await negocios.win(antigo.id, ganhar(), pessoas.ana);
    await expect(negocios.moveStage(a.id, { stageId: etapaDestino, beforeDealId: antigo.id }, pessoas.ana)).rejects.toBeInstanceOf(RequisicaoInvalida);
    await expect(negocios.moveStage(a.id, { stageId: etapaDestino, beforeDealId: etapaOrigem }, pessoas.ana)).rejects.toBeInstanceOf(RequisicaoInvalida);
  });

  it("responsáveis vêm do acesso ativo: admin, desenvolvedor e CRM sem vínculo no funil", async () => {
    let administrador: AuthPrincipal = pessoas.gestor;
    for (const papel of ["admin", "desenvolvedor"] as const) {
      const role = await prisma.role.upsert({ where: { key: papel }, create: { key: papel, name: papel }, update: {} });
      const papeis = papel === "desenvolvedor"
        ? [role, await prisma.role.upsert({ where: { key: "admin" }, create: { key: "admin", name: "Admin" }, update: {} })]
        : [role];
      const usuario = await prisma.user.create({ data: {
        email: `${marca}-${papel}@teste.local`, name: `${marca} ${papel}`, status: "active",
        platformRoles: { create: papeis.map(({ id: roleId }) => ({ roleId })) },
      } });
      const principal = await autenticar({ id: usuario.id, kind: "user", acesso: { plataforma: papel, departamentos: [] } });
      if (papel === "admin") administrador = principal;
      const lista = await pipelines.list(principal);
      expect(lista.pipelines.some((p) => p.id === solar.id)).toBe(true);
      expect(lista.responsaveis).toContainEqual({ id: usuario.id, name: usuario.name });
      expect((await novo({ ownerId: usuario.id }, administrador)).owner.id).toBe(usuario.id);
      expect(await prisma.pipelineMember.count({ where: { userId: usuario.id } })).toBe(0);
    }
    // Gestor do CRM também pode ser responsável sem equipe atribuída no pipeline.
    const criado = await novo({ ownerId: pessoas.gestor.id }, administrador);
    expect(criado.owner.id).toBe(pessoas.gestor.id);
    const lista = await pipelines.list(pessoas.ana);
    expect(lista.canCreateIn).toEqual([]);
    expect(lista.pipelines.find((p) => p.id === mercadoLivre.id)?.canConfigure).toBe(false);
    for (const status of ["invited", "disabled", "removed"]) {
      const usuario = await prisma.user.create({ data: {
        email: `${marca}-${status}@teste.local`, name: `${marca} ${status}`, status,
        departamentos: { create: { departamento: "crm", nivel: "membro", telas: ["crm.pipelines"] } },
      } });
      expect((await pipelines.people({ companyId: "waze" }, pessoas.ana)).people.some((p) => p.id === usuario.id)).toBe(false);
      await expect(novo({ ownerId: usuario.id }, administrador)).rejects.toBeInstanceOf(RequisicaoInvalida);
      await expect(negocios.bulk(bulkDealsRequestSchema.parse({ dealIds: [criado.id], action: { type: "owner", ownerId: usuario.id } }), administrador)).rejects.toBeInstanceOf(RequisicaoInvalida);
      await expect(negocios.transfer(criado.id, transferDealRequestSchema.parse({ pipelineId: mercadoLivre.id, stageId: mercadoLivre.stages[0]!.id, ownerId: usuario.id }), administrador)).rejects.toBeInstanceOf(RequisicaoInvalida);
    }
    expect((await pipelines.people({ companyId: "waze" }, pessoas.ana)).people.some((p) => p.id === pessoas.forasteiro.id)).toBe(false);
    // Revogar a tela derruba imediatamente a elegibilidade, mesmo mantendo o departamento.
    await prisma.userDepartamento.updateMany({ where: { userId: pessoas.gestor.id }, data: { telas: [] } });
    try {
      await expect(novo({ ownerId: pessoas.gestor.id }, administrador)).rejects.toBeInstanceOf(RequisicaoInvalida);
    } finally {
      await prisma.userDepartamento.updateMany({ where: { userId: pessoas.gestor.id }, data: { telas: ["crm.pipelines", "crm.clientes"] } });
    }
  }, PRAZO_MS);

  it(
    "arrastar de Qualificação para Cotações/Proposta grava a etapa e o histórico",
    async () => {
      const negocio = await novo();
      const movido = await negocios.moveStage(negocio.id, { stageId: etapa("Cotações/Proposta") }, pessoas.gestor);

      const relido = (await negocios.list({ pipelineId: solar.id, status: "open" }, pessoas.ana)).deals.find((d) => d.id === negocio.id)!;
      expect(relido.stageId).toBe(etapa("Cotações/Proposta"));
      expect(new Date(movido.stageEnteredAt).getTime()).toBeGreaterThanOrEqual(new Date(negocio.stageEnteredAt).getTime());
      const mudanca = await prisma.dealHistory.findFirst({ where: { dealId: negocio.id, kind: "stage_changed" } });
      expect(mudanca).toMatchObject({ fromStageName: "Qualificação", toStageName: "Cotações/Proposta", actorId: pessoas.gestor.id });
    },
    PRAZO_MS,
  );

  it(
    "perder exige motivo; a data de revisita é opcional em qualquer motivo; encerrado não muda de etapa",
    async () => {
      const negocio = await novo();
      const prazo = solar.lossReasons.find((m) => m.name === "Prazo inadequado")!;
      expect(loseDealRequestSchema.safeParse({}).success).toBe(false);
      await expect(negocios.lose(negocio.id, loseDealRequestSchema.parse({ lossReasonId: prazo.id, revisitOn: "2000-01-10" }), pessoas.ana)).rejects.toBeInstanceOf(RequisicaoInvalida);

      const perdido = await negocios.lose(negocio.id, loseDealRequestSchema.parse({ lossReasonId: prazo.id, revisitOn: "2099-01-10" }), pessoas.ana);
      expect(perdido).toMatchObject({ status: "lost", lossReason: "Prazo inadequado", revisitOn: "2099-01-10" });
      await expect(negocios.moveStage(negocio.id, { stageId: etapa("Visita técnica") }, pessoas.ana)).rejects.toBeInstanceOf(EstadoInvalido);

      const abertos = await negocios.list({ pipelineId: solar.id, status: "open" }, pessoas.ana);
      const perdidos = await negocios.list({ pipelineId: solar.id, status: "lost" }, pessoas.ana);
      expect(abertos.deals.some((d) => d.id === negocio.id)).toBe(false);
      expect(perdidos.deals.some((d) => d.id === negocio.id)).toBe(true);
      expect(hojeNoFuso()).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    },
    PRAZO_MS,
  );

  it(
    "perder sem a data de revisita vale em todo motivo, inclusive no que a sugere",
    async () => {
      const prazo = solar.lossReasons.find((m) => m.asksRevisitDate)!;
      const comum = solar.lossReasons.find((m) => !m.asksRevisitDate)!;
      for (const motivo of [prazo, comum]) {
        const perdido = await negocios.lose((await novo()).id, loseDealRequestSchema.parse({ lossReasonId: motivo.id }), pessoas.ana);
        expect(perdido).toMatchObject({ status: "lost", lossReason: motivo.name, revisitOn: null });
      }
    },
    PRAZO_MS,
  );

  it(
    "ganhar encerra o negócio na etapa em que estava",
    async () => {
      const negocio = await novo();
      const ganho = await negocios.win(negocio.id, ganhar(), pessoas.ana);
      expect(ganho).toMatchObject({ status: "won", stageId: etapa("Qualificação") });
      expect(ganho.closedAt).not.toBeNull();
    },
    PRAZO_MS,
  );

  it(
    "mover para o pipeline da Plugga muda a empresa e mantém responsável elegível e histórico",
    async () => {
      const negocio = await novo({ tagIds: [solar.tags[0]!.id] });
      const destino = transferDealRequestSchema.parse({ pipelineId: mercadoLivre.id, stageId: mercadoLivre.stages[1]!.id });
      await expect(negocios.transfer(negocio.id, destino, pessoas.forasteiro)).rejects.toBeInstanceOf(NaoEncontrado);

      const movido = await negocios.transfer(negocio.id, destino, pessoas.ana);
      expect(movido).toMatchObject({ companyId: "plugga", pipelineId: mercadoLivre.id, stageId: mercadoLivre.stages[1]!.id, tags: [], status: "open", closedAt: null, client: null });
      expect(movido.owner.id).toBe(pessoas.ana.id);
      const historico = await prisma.dealHistory.findMany({ where: { dealId: negocio.id }, orderBy: { occurredAt: "asc" } });
      expect(historico.map((h) => h.kind)).toEqual(["created", "transferred"]);
      expect(historico[1]).toMatchObject({ fromStageName: "Qualificação", toStageName: "Proposta" });
    },
    PRAZO_MS,
  );

  it(
    "ações em lote trocam o responsável, põem etiqueta e movem só os abertos",
    async () => {
      const a = await novo();
      const b = await novo();
      const ganho = await negocios.win((await novo()).id, ganhar(), pessoas.gestor);
      const ids = [a.id, b.id, ganho.id];

      const lote = (acao: unknown) => negocios.bulk(bulkDealsRequestSchema.parse({ dealIds: ids, action: acao }), pessoas.gestor);
      expect((await lote({ type: "owner", ownerId: pessoas.bruno.id })).deals.every((d) => d.owner.id === pessoas.bruno.id)).toBe(true);
      expect((await lote({ type: "tag", tagId: solar.tags[1]!.id })).deals.every((d) => d.tags.some((t) => t.name === "Indicação"))).toBe(true);
      const movidos = (await lote({ type: "stage", stageId: etapa("Visita técnica") })).deals;
      expect(movidos.find((d) => d.id === a.id)?.stageId).toBe(etapa("Visita técnica"));
      expect(movidos.find((d) => d.id === ganho.id)?.stageId).toBe(etapa("Qualificação"));

      await expect(
        negocios.bulk(bulkDealsRequestSchema.parse({ dealIds: [a.id], action: { type: "owner", ownerId: pessoas.forasteiro.id } }), pessoas.gestor),
      ).rejects.toBeInstanceOf(RequisicaoInvalida);
    },
    PRAZO_MS,
  );

  it(
    "na configuração, pipeline com negócios não troca de empresa e etapa com negócios só sai com destino",
    async () => {
      const atual = (await pipelines.list(pessoas.gestor)).pipelines.find((p) => p.id === solar.id)!;
      expect(atual.dealCount).toBeGreaterThan(0);
      const salvar = (mudanca: Record<string, unknown>) =>
        pipelines.update(solar.id, updatePipelineRequestSchema.parse({ ...pipelineParaEdicao(atual), ...mudanca }), pessoas.gestor);

      await expect(salvar({ companyId: "plugga", members: [] })).rejects.toBeInstanceOf(RequisicaoInvalida);

      const qualificacao = etapa("Qualificação");
      const semQualificacao = pipelineParaEdicao(atual).stages.filter((e) => e.id !== qualificacao);
      await expect(salvar({ stages: semQualificacao })).rejects.toBeInstanceOf(RequisicaoInvalida);

      const depois = await salvar({ stages: semQualificacao, stageDestinations: { [qualificacao]: etapa("Iniciar atendimento") } });
      expect(depois.stages.some((e) => e.id === qualificacao)).toBe(false);
      expect(await prisma.deal.count({ where: { stageId: qualificacao } })).toBe(0);
      const movidos = await prisma.deal.findMany({ where: { pipelineId: solar.id, stageId: etapa("Iniciar atendimento") } });
      expect(movidos.length).toBeGreaterThan(0);
    },
    PRAZO_MS,
  );

  describe("conversão do lead em cliente", () => {
    it("documento igual a um cliente existente vincula, sem sobrescrever dados nem mesclar contatos", async () => {
      const documento = gerarCpf();
      const existente = await prisma.client.create({ data: { ownerId: pessoas.ana.id, name: `${marca} Já cadastrado`, document: documento, phone: "92988887777" } });
      const negocio = await novo({ stageId: etapa("Visita técnica"), lead: { personType: "pf", name: `${marca} Com documento`, document: documento, phone: "92999991111" } });

      const resultado = await negocios.convert(negocio.id, {}, pessoas.ana);
      expect(resultado.created).toBe(false);
      expect(resultado.client).toEqual({ id: existente.id, name: existente.name });
      expect(resultado.lead.client).toEqual({ id: existente.id, name: existente.name });
      expect(resultado.lead).toMatchObject({ status: "won", closedAt: expect.any(String), stageId: negocio.stageId });
      expect((await negocios.list({ pipelineId: solar.id, status: "open" }, pessoas.ana)).deals.some((d) => d.id === negocio.id)).toBe(false);

      const clienteRelido = await prisma.client.findUniqueOrThrow({ where: { id: existente.id } });
      expect(clienteRelido.name).toBe(existente.name);
      expect(await prisma.clientContact.count({ where: { clientId: existente.id } })).toBe(0);

      const historico = await prisma.dealHistory.findMany({ where: { dealId: negocio.id, kind: "client_converted" } });
      expect(historico).toHaveLength(1);
      expect(await prisma.eventLog.count({ where: { eventName: "commercial.deal.client_converted", entityId: negocio.id } })).toBe(1);

      // Idempotente: converter de novo não repete o histórico nem muda o vínculo.
      const segunda = await negocios.convert(negocio.id, {}, pessoas.ana);
      expect(segunda).toEqual(resultado);
      expect(await prisma.dealHistory.count({ where: { dealId: negocio.id, kind: "client_converted" } })).toBe(1);
      expect(await prisma.dealHistory.count({ where: { dealId: negocio.id, kind: "won" } })).toBe(1);
      expect(await prisma.eventLog.count({ where: { eventName: "commercial.deal.won", entityId: negocio.id } })).toBe(1);
    }, PRAZO_MS);

    it("pedido explícito de criar com documento já cadastrado é recusado, com o cliente como candidato, sem vincular", async () => {
      const documento = gerarCpf();
      const existente = await prisma.client.create({ data: { ownerId: pessoas.bruno.id, name: `${marca} Dono do documento`, document: documento } });
      const negocio = await novo({ stageId: etapa("Visita técnica"), lead: { personType: "pf", name: `${marca} Pediu criar`, document: documento, phone: "92999991111" } });

      const falha = await negocios.convert(negocio.id, { resolution: { type: "create" } }, pessoas.ana).catch((erro) => erro);
      expect(falha).toBeInstanceOf(RequisicaoInvalida);
      expect((falha as RequisicaoInvalida).message).toContain(existente.name);
      expect((falha as RequisicaoInvalida).message).toContain("Vincular");
      expect((falha as RequisicaoInvalida & { extras?: { candidatos?: unknown[] } }).extras?.candidatos).toMatchObject([{ id: existente.id, name: existente.name, matchedOn: ["document"] }]);
      expect(await prisma.deal.findUniqueOrThrow({ where: { id: negocio.id } })).toMatchObject({ clientId: null, status: "open", closedAt: null });
      expect(await prisma.dealHistory.count({ where: { dealId: negocio.id, kind: { in: ["client_converted", "won"] } } })).toBe(0);

      const vinculado = await negocios.convert(negocio.id, { resolution: { type: "link", clientId: existente.id } }, pessoas.ana);
      expect(vinculado).toMatchObject({ created: false, client: { id: existente.id } });
    }, PRAZO_MS);

    it("pedido de vincular a um cliente quando o documento é de outro é recusado, com o dono como candidato", async () => {
      const documento = gerarCpf();
      const dono = await prisma.client.create({ data: { ownerId: pessoas.bruno.id, name: `${marca} Dono do CPF`, document: documento } });
      const outro = await prisma.client.create({ data: { ownerId: pessoas.ana.id, name: `${marca} Escolhido errado` } });
      const negocio = await novo({ stageId: etapa("Visita técnica"), lead: { personType: "pf", name: `${marca} Pediu vincular`, document: documento, phone: "92999991111" } });

      const falha = await negocios.convert(negocio.id, { resolution: { type: "link", clientId: outro.id } }, pessoas.ana).catch((erro) => erro);
      expect(falha).toBeInstanceOf(RequisicaoInvalida);
      expect((falha as RequisicaoInvalida).message).toContain(dono.name);
      expect((falha as RequisicaoInvalida & { extras?: { candidatos?: unknown[] } }).extras?.candidatos).toMatchObject([{ id: dono.id, matchedOn: ["document"] }]);
      expect(await prisma.deal.findUniqueOrThrow({ where: { id: negocio.id } })).toMatchObject({ clientId: null, status: "open", closedAt: null });
      expect(await prisma.dealHistory.count({ where: { dealId: negocio.id, kind: { in: ["client_converted", "won"] } } })).toBe(0);
    }, PRAZO_MS);

    it("lead que já tem cliente recusa o pedido de criar ou de vincular outro, em vez de responder sucesso", async () => {
      const ligado = await prisma.client.create({ data: { ownerId: pessoas.ana.id, name: `${marca} Já ligado` } });
      const outro = await prisma.client.create({ data: { ownerId: pessoas.ana.id, name: `${marca} Outro cliente` } });
      const negocio = await novo({ stageId: etapa("Visita técnica"), lead: { personType: "pf", name: `${marca} Ligado antes`, phone: "92999991111" } });
      await prisma.deal.update({ where: { id: negocio.id }, data: { clientId: ligado.id } });

      for (const resolution of [{ type: "create" }, { type: "link", clientId: outro.id }] as const) {
        const falha = await negocios.convert(negocio.id, { resolution }, pessoas.ana).catch((erro) => erro);
        expect(falha, resolution.type).toBeInstanceOf(EstadoInvalido);
        expect((falha as EstadoInvalido).message).toContain(ligado.name);
      }
      expect(await prisma.deal.findUniqueOrThrow({ where: { id: negocio.id } })).toMatchObject({ clientId: ligado.id, status: "open" });

      const resultado = await negocios.convert(negocio.id, { resolution: { type: "link", clientId: ligado.id } }, pessoas.ana);
      expect(resultado).toMatchObject({ created: false, client: { id: ligado.id } });
    }, PRAZO_MS);

    it("documento sem dono respeita o cliente escolhido, sem alterar os dados dele", async () => {
      const documento = gerarCpf();
      const escolhido = await prisma.client.create({ data: { ownerId: pessoas.ana.id, name: `${marca} Escolhido sem documento`, phone: "92955554444" } });
      const negocio = await novo({ stageId: etapa("Visita técnica"), lead: { personType: "pf", name: `${marca} Documento sem dono`, document: documento, phone: "92999991111" } });

      const resultado = await negocios.convert(negocio.id, { resolution: { type: "link", clientId: escolhido.id } }, pessoas.ana);
      expect(resultado).toMatchObject({ created: false, client: { id: escolhido.id } });
      expect(await prisma.client.findUniqueOrThrow({ where: { id: escolhido.id } })).toEqual(escolhido);
      expect(await prisma.client.count({ where: { document: documento } })).toBe(0);
    }, PRAZO_MS);

    it("sem documento e sem candidato, cria um cliente novo copiando perfil e contato", async () => {
      const marcador = randomUUID().slice(0, 8);
      const negocio = await novo({
        stageId: etapa("Visita técnica"),
        lead: { personType: "pj", name: `${marca} Novo ${marcador}`, email: `${marcador}@teste.local`, city: "Manaus" },
        contact: { name: "Contato do lead", email: `${marcador}-contato@teste.local` },
      });

      const resultado = await negocios.convert(negocio.id, {}, pessoas.ana);
      expect(resultado.created).toBe(true);
      expect(resultado.lead).toMatchObject({ status: "won", closedAt: expect.any(String) });

      const criado = await prisma.client.findUniqueOrThrow({ where: { id: clienteDaConversao(resultado).id }, include: { contacts: true } });
      expect(criado).toMatchObject({ name: `${marca} Novo ${marcador}`, email: `${marcador}@teste.local`, city: "Manaus" });
      expect(criado.contacts).toHaveLength(1);
      expect(criado.contacts[0]).toMatchObject({ name: "Contato do lead", email: `${marcador}-contato@teste.local` });
    }, PRAZO_MS);

    it("sem documento e com candidato, não mescla sozinho: devolve os candidatos até a escolha explícita", async () => {
      const marcador = randomUUID().slice(0, 8);
      const parecido = await prisma.client.create({ data: { ownerId: pessoas.ana.id, name: `${marca} Parecido ${marcador}`, phone: "92977776666" } });
      const negocio = await novo({ stageId: etapa("Visita técnica"), lead: { personType: "pf", name: `${marca} Parecido ${marcador}`, phone: "92977776666" } });

      const falha = await negocios.convert(negocio.id, {}, pessoas.ana).catch((erro) => erro);
      expect(falha).toBeInstanceOf(RequisicaoInvalida);
      expect((falha as RequisicaoInvalida & { extras?: { candidatos?: { id: string }[] } }).extras?.candidatos?.some((c) => c.id === parecido.id)).toBe(true);
      expect(await prisma.deal.findUniqueOrThrow({ where: { id: negocio.id } })).toMatchObject({ clientId: null, status: "open", closedAt: null });
      expect(await prisma.dealHistory.count({ where: { dealId: negocio.id, kind: "won" } })).toBe(0);

      const vinculado = await negocios.convert(negocio.id, { resolution: { type: "link", clientId: parecido.id } }, pessoas.ana);
      expect(vinculado).toEqual({ created: false, client: { id: parecido.id, name: parecido.name }, lead: vinculado.lead });
      expect(vinculado.lead.client).toEqual({ id: parecido.id, name: parecido.name });
      expect(vinculado.lead.status).toBe("won");
    }, PRAZO_MS);

    it("resolution create ignora os candidatos e cria mesmo assim", async () => {
      const marcador = randomUUID().slice(0, 8);
      await prisma.client.create({ data: { ownerId: pessoas.ana.id, name: `${marca} Outro parecido ${marcador}`, phone: "92966665555" } });
      const negocio = await novo({ stageId: etapa("Visita técnica"), lead: { personType: "pf", name: `${marca} Outro parecido ${marcador}`, phone: "92966665555" } });

      const resultado = await negocios.convert(negocio.id, { resolution: { type: "create" } }, pessoas.ana);
      expect(resultado.created).toBe(true);
    }, PRAZO_MS);

    it("converte só com nome e CPF salvo, sem exigir telefone ou e-mail", async () => {
      const documento = gerarCpf();
      const negocio = await novo({ stageId: etapa("Visita técnica"), lead: { personType: "pf", name: `${marca} Só documento`, document: documento, phone: "92999991111" } });
      await prisma.leadProfile.update({ where: { dealId: negocio.id }, data: { phone: null } });

      const resultado = await negocios.convert(negocio.id, {}, pessoas.ana);
      expect(resultado.created).toBe(true);
      const cliente = await prisma.client.findUniqueOrThrow({ where: { id: clienteDaConversao(resultado).id } });
      expect(cliente).toMatchObject({ name: negocio.lead.name, document: documento, phone: null, email: null });
      expect(clienteDaConversao(await negocios.convert(negocio.id, {}, pessoas.ana)).id).toBe(cliente.id);
      expect(await prisma.dealHistory.count({ where: { dealId: negocio.id, kind: "client_converted" } })).toBe(1);
    }, PRAZO_MS);

    it("recusa conversão com nome vazio mesmo tendo telefone e e-mail salvos", async () => {
      const negocio = await novo({ stageId: etapa("Visita técnica"), lead: { personType: "pf", name: `${marca} Nome obrigatório`, phone: "92999991111", email: "lead@teste.local" } });
      await prisma.leadProfile.update({ where: { dealId: negocio.id }, data: { name: "   " } });

      await expect(negocios.convert(negocio.id, {}, pessoas.ana)).rejects.toBeInstanceOf(RequisicaoInvalida);
      expect(await prisma.deal.findUniqueOrThrow({ where: { id: negocio.id } }).then((d) => d.clientId)).toBeNull();
      expect(await prisma.dealHistory.count({ where: { dealId: negocio.id, kind: "client_converted" } })).toBe(0);
      expect(await prisma.deal.findUniqueOrThrow({ where: { id: negocio.id } })).toMatchObject({ status: "open", closedAt: null });
    }, PRAZO_MS);

    it("converter um lead aberto já vinculado encerra como ganho sem repetir a conversão", async () => {
      const negocio = await novo({ stageId: etapa("Visita técnica"), clientId: clienteId });
      const resultado = await negocios.convert(negocio.id, {}, pessoas.ana);
      expect(resultado).toMatchObject({ created: false, client: { id: clienteId }, lead: { status: "won", closedAt: expect.any(String) } });
      const relido = await negocios.convert(negocio.id, {}, pessoas.ana);
      expect(relido).toEqual(resultado);
      expect(await prisma.dealHistory.count({ where: { dealId: negocio.id, kind: "won" } })).toBe(1);
      expect(await prisma.dealHistory.count({ where: { dealId: negocio.id, kind: "client_converted" } })).toBe(0);
    }, PRAZO_MS);

    it("duas conversões simultâneas sem documento criam um cliente e um único ganho", async () => {
      const marcador = randomUUID();
      const nome = `${marca} Concorrente ${marcador}`;
      const negocio = await novo({ stageId: etapa("Visita técnica"), lead: { personType: "pf", name: nome, email: `${marcador}@teste.local` } });
      const resultados = await Promise.all([pessoas.ana, pessoas.gestor].map((pessoa) => negocios.convert(negocio.id, {}, pessoa)));
      expect(resultados.map((r) => r.created).sort()).toEqual([false, true]);
      expect(new Set(resultados.map((r) => clienteDaConversao(r).id)).size).toBe(1);
      expect(resultados.every((r) => r.lead.status === "won")).toBe(true);
      expect(await prisma.client.count({ where: { name: nome } })).toBe(1);
      expect(await prisma.dealHistory.count({ where: { dealId: negocio.id, kind: "client_converted" } })).toBe(1);
      expect(await prisma.dealHistory.count({ where: { dealId: negocio.id, kind: "won" } })).toBe(1);
      expect(await prisma.eventLog.count({ where: { entityId: negocio.id, eventName: { in: ["commercial.deal.client_converted", "commercial.deal.won"] } } })).toBe(2);
    }, PRAZO_MS);

    it("falha na auditoria do ganho reverte cliente, vínculo, encerramento e os dois históricos", async () => {
      const marcador = randomUUID();
      const nome = `${marca} Reverter conversão ${marcador}`;
      const negocio = await novo({ stageId: etapa("Visita técnica"), lead: { personType: "pf", name: nome, email: `${marcador}@teste.local` } });
      const falha = new AuditAppender();
      falha.append = async (tx, evento) => {
        if (evento.eventName === "commercial.deal.won") throw new Error("falha sintética na auditoria do ganho");
        await auditoria.append(tx, evento);
      };
      const repositorio = comSessaoDoAtor(new PrismaNegociosRepository(prisma, falha, clientes));
      await expect(repositorio.convert(negocio.id, {}, pessoas.ana)).rejects.toThrow("falha sintética");
      expect(await prisma.client.count({ where: { name: nome } })).toBe(0);
      expect(await prisma.deal.findUniqueOrThrow({ where: { id: negocio.id } })).toMatchObject({ clientId: null, status: "open", closedAt: null });
      expect(await prisma.dealHistory.count({ where: { dealId: negocio.id, kind: { in: ["client_converted", "won"] } } })).toBe(0);
      expect(await prisma.eventLog.count({ where: { entityId: negocio.id, eventName: { in: ["commercial.deal.client_converted", "commercial.deal.won"] } } })).toBe(0);
    }, PRAZO_MS);

    it("lead perdido não é convertido nem reaberto como ganho", async () => {
      const marcador = randomUUID();
      const nome = `${marca} Perdido ${marcador}`;
      const negocio = await novo({ stageId: etapa("Visita técnica"), lead: { personType: "pf", name: nome, email: `${marcador}@teste.local` } });
      const motivo = solar.lossReasons.find((m) => !m.asksRevisitDate)!;
      const perdido = await negocios.lose(negocio.id, loseDealRequestSchema.parse({ lossReasonId: motivo.id }), pessoas.ana);
      await expect(negocios.convert(negocio.id, {}, pessoas.ana)).rejects.toBeInstanceOf(EstadoInvalido);
      expect(await negocios.get(negocio.id, pessoas.ana)).toMatchObject({ status: "lost", closedAt: perdido.closedAt, client: null });
      expect(await prisma.client.count({ where: { name: nome } })).toBe(0);
      expect(await prisma.dealHistory.count({ where: { dealId: negocio.id, kind: "won" } })).toBe(0);
    }, PRAZO_MS);

    it("lead ganho sem cliente pode ser convertido mantendo o encerramento original", async () => {
      const marcador = randomUUID();
      const negocio = await novo({ stageId: etapa("Visita técnica"), lead: { personType: "pf", name: `${marca} Já ganho ${marcador}`, email: `${marcador}@teste.local` } });
      const ganho = await negocios.win(negocio.id, ganhar(false), pessoas.ana);
      const resultado = await negocios.convert(negocio.id, {}, pessoas.ana);
      expect(resultado.lead).toMatchObject({ status: "won", closedAt: ganho.closedAt, client: { id: clienteDaConversao(resultado).id } });
      expect(await prisma.dealHistory.count({ where: { dealId: negocio.id, kind: "won" } })).toBe(1);
      expect(await prisma.eventLog.count({ where: { entityId: negocio.id, eventName: "commercial.deal.won" } })).toBe(1);
    }, PRAZO_MS);

    it("sem telefone, e-mail ou documento, a conversão falha e nada muda", async () => {
      // create() já exige telefone ou e-mail; o defeito é simulado direto no banco
      // para provar que converter() também guarda essa regra, não só a criação.
      const negocio = await novo({ stageId: etapa("Visita técnica"), lead: { personType: "pf", name: `${marca} Com contato`, phone: "92900001111" } });
      await prisma.leadProfile.update({ where: { dealId: negocio.id }, data: { phone: null } });
      await expect(negocios.convert(negocio.id, {}, pessoas.ana)).rejects.toBeInstanceOf(RequisicaoInvalida);
      expect(await prisma.deal.findUniqueOrThrow({ where: { id: negocio.id } }).then((d) => d.clientId)).toBeNull();
    }, PRAZO_MS);

    it("ganhar com convertToClient converte na mesma transação; sem o flag, não converte", async () => {
      const marcador = randomUUID().slice(0, 8);
      const semConverter = await novo({ stageId: etapa("Visita técnica"), lead: { personType: "pf", name: `${marca} Sem flag ${marcador}`, phone: "92955554444" } });
      const ganhoSemConverter = await negocios.win(semConverter.id, ganhar(false), pessoas.ana);
      expect(ganhoSemConverter.client).toBeNull();

      const comConverter = await novo({ stageId: etapa("Visita técnica"), lead: { personType: "pf", name: `${marca} Com flag ${marcador}`, phone: "92944443333" } });
      const ganhoComConverter = await negocios.win(comConverter.id, ganhar(true), pessoas.ana);
      expect(ganhoComConverter.status).toBe("won");
      expect(ganhoComConverter.client).not.toBeNull();
    }, PRAZO_MS);

    it("transferir com conversão encerra como ganho na etapa e empresa de destino", async () => {
      const marcador = randomUUID();
      const negocio = await novo({ stageId: etapa("Visita técnica"), tagIds: [solar.tags[0]!.id], lead: { personType: "pf", name: `${marca} Transferir e converter ${marcador}`, email: `${marcador}@teste.local` } });
      const etapaDestino = mercadoLivre.stages[1]!.id;
      const movido = await negocios.transfer(negocio.id, transferDealRequestSchema.parse({ pipelineId: mercadoLivre.id, stageId: etapaDestino, convertToClient: true }), pessoas.ana);

      expect(movido).toMatchObject({ pipelineId: mercadoLivre.id, companyId: "plugga", stageId: etapaDestino, status: "won", closedAt: expect.any(String), tags: [], client: { id: expect.any(String) } });
      expect((await negocios.list({ pipelineId: mercadoLivre.id, status: "open" }, pessoas.ana)).deals.some((d) => d.id === negocio.id)).toBe(false);
      expect(await prisma.dealHistory.count({ where: { dealId: negocio.id, kind: "transferred" } })).toBe(1);
      expect(await prisma.dealHistory.count({ where: { dealId: negocio.id, kind: "client_converted" } })).toBe(1);
      expect(await prisma.dealHistory.findFirst({ where: { dealId: negocio.id, kind: "won" } })).toMatchObject({ fromStageId: etapaDestino, actorId: pessoas.ana.id });
      expect(await prisma.eventLog.findFirst({ where: { entityId: negocio.id, eventName: "commercial.deal.won" } })).toMatchObject({ payload: { companyId: "plugga", pipelineId: mercadoLivre.id } });
    }, PRAZO_MS);

    it("falha ao ganhar após transferir com conversão reverte transferência, cliente e encerramento", async () => {
      const marcador = randomUUID();
      const nome = `${marca} Reverter transferência ${marcador}`;
      const negocio = await novo({ stageId: etapa("Visita técnica"), tagIds: [solar.tags[0]!.id], lead: { personType: "pf", name: nome, email: `${marcador}@teste.local` } });
      const antes = await negocios.get(negocio.id, pessoas.ana);
      const falha = new AuditAppender();
      falha.append = async (tx, evento) => {
        if (evento.eventName === "commercial.deal.won") throw new Error("falha sintética na auditoria do ganho após transferência");
        await auditoria.append(tx, evento);
      };
      const repositorio = comSessaoDoAtor(new PrismaNegociosRepository(prisma, falha, clientes));

      await expect(repositorio.transfer(negocio.id, transferDealRequestSchema.parse({ pipelineId: mercadoLivre.id, stageId: mercadoLivre.stages[1]!.id, convertToClient: true }), pessoas.ana)).rejects.toThrow("falha sintética");
      expect(await negocios.get(negocio.id, pessoas.ana)).toEqual(antes);
      expect(await prisma.client.count({ where: { name: nome } })).toBe(0);
      expect(await prisma.dealHistory.count({ where: { dealId: negocio.id } })).toBe(1);
      expect(await prisma.eventLog.count({ where: { entityId: negocio.id, eventName: { in: ["commercial.deal.transferred", "commercial.deal.client_converted", "commercial.deal.won"] } } })).toBe(0);
    }, PRAZO_MS);
  });
});
