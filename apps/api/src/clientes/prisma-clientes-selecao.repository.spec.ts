import { describe, expect, it, vi } from "vitest";

import { AuditAppender } from "../audit/audit-appender";
import { AcessoNegado, NaoEncontrado } from "../common/errors/dominio";
import type { AuthPrincipal } from "../core/auth/auth.types";
import type { PrismaService } from "../prisma/prisma.service";
import { ClientesController } from "./clientes.controller";
import { ClientesService } from "./clientes.service";
import { PrismaClientesRepository } from "./prisma-clientes.repository";

const id = "00000000-0000-4000-8000-000000000001";
const gerentePipelines: AuthPrincipal = { id, kind: "user", acesso: { plataforma: null, departamentos: [
  { departamento: "crm", nivel: "gerente", telas: ["crm.pipelines"] },
  { departamento: "energia-opm", nivel: "membro" },
] } };
const registros = [id, "00000000-0000-4000-8000-000000000002", null].map((ownerId, index) => ({
  id: `00000000-0000-4000-8000-00000000010${index}`, ownerId, name: `Hotel ${index}`, personType: "pf", document: "99999900100",
  legalName: null, phone: "92999990000", email: "privado@example.test", city: "Manaus", state: "AM", active: true,
  updatedAt: new Date(), owner: ownerId ? { id: ownerId, name: "Responsável" } : null,
  contacts: [{ name: "Contato principal", isPrimary: true, createdAt: new Date() }],
}));

function setup() {
  const findMany = vi.fn(async ({ where }) => registros.filter((row) => where.ownerId === undefined || row.ownerId === where.ownerId));
  const banco = { client: { findMany } };
  const prisma = { comContexto: <T>(fn: (tx: typeof banco) => Promise<T>) => fn(banco) };
  const service = new ClientesService(new PrismaClientesRepository(prisma as unknown as PrismaService, new AuditAppender()));
  return { controller: new ClientesController(service), service, findMany };
}

describe("Seleção de clientes para negócios", () => {
  it("Membro com Clientes seleciona todos os clientes com projeção mínima, sem filtro por responsável", async () => {
    const { controller, findMany } = setup();
    const membroClientes: AuthPrincipal = { ...gerentePipelines, acesso: { plataforma: null, departamentos: [
      { departamento: "crm", nivel: "membro", telas: ["crm.clientes"] },
    ] } };
    const result = await controller.selecaoNegocio({ q: "Hotel" }, membroClientes);
    expect(result.items.map((item) => item.id)).toEqual(registros.map((row) => row.id));
    expect(Object.keys(result.items[0]!).sort()).toEqual(["city", "documentDisplay", "id", "name", "primaryContactName"]);
    expect(result.items[0]?.documentDisplay).not.toBe(registros[0]?.document);
    expect(findMany.mock.calls[0]?.[0]).toMatchObject({ where: { active: true }, take: 8 });
    expect(findMany.mock.calls[0]?.[0].where).not.toHaveProperty("ownerId");
    expect(findMany.mock.calls[0]?.[0]).not.toHaveProperty("include");
  });

  it("gerência só de Pipelines não lê nem seleciona Clientes, mesmo com acesso a Energia", async () => {
    const { service, findMany } = setup();
    await expect(service.list({ q: "Hotel" }, gerentePipelines)).rejects.toBeInstanceOf(AcessoNegado);
    await expect(service.selecaoNegocio({ q: "Hotel" }, gerentePipelines)).rejects.toBeInstanceOf(AcessoNegado);
    expect(findMany).not.toHaveBeenCalled();
  });

  it("gerência em Energia não concede seleção de Clientes ao membro de Pipelines", async () => {
    const { controller, findMany } = setup();
    const membroPipelines: AuthPrincipal = { ...gerentePipelines, acesso: { plataforma: null, departamentos: [
      { departamento: "crm", nivel: "membro", telas: ["crm.pipelines"] },
      { departamento: "energia-opm", nivel: "gerente" },
    ] } };
    await expect(controller.selecaoNegocio({ q: "Hotel" }, membroPipelines)).rejects.toBeInstanceOf(AcessoNegado);
    expect(findMany).not.toHaveBeenCalled();
  });
});

describe("Negócios do cliente", () => {
  const clienteId = "00000000-0000-4000-8000-0000000000aa";
  const linha = (numero: number, perfil: unknown) => ({
    id: `00000000-0000-4000-8000-00000000020${numero}`, number: numero, title: `Negócio ${numero}`, status: "open", createdAt: new Date("2026-01-02T03:04:05Z"), archivedAt: numero === 1 ? new Date("2026-02-01T00:00:00Z") : null,
    pipelineId: "00000000-0000-4000-8000-000000000301", stageId: "00000000-0000-4000-8000-000000000401",
    stage: { name: "Entrada" }, pipeline: { name: "Vendas", processProfile: perfil }, solarProjects: [] as unknown,
  });

  function preparar(clienteExiste = true, negocios: ReturnType<typeof linha>[] = [], telas = ["crm.clientes", "crm.pipelines"]) {
    const dealFindMany = vi.fn(async () => negocios);
    const clientFindUnique = vi.fn(async () => (clienteExiste ? { id: clienteId } : null));
    const propostaFindMany = vi.fn(async () => []);
    const pessoa = { status: "active", platformRoles: [], departamentos: [{ departamento: "crm", nivel: "membro", telas }] };
    const banco = { client: { findUnique: clientFindUnique }, deal: { findMany: dealFindMany }, leadProposal: { findMany: propostaFindMany }, user: { findUnique: vi.fn(async () => pessoa) } };
    const prisma = { comContexto: <T>(fn: (tx: typeof banco) => Promise<T>) => fn(banco) };
    const service = new ClientesService(new PrismaClientesRepository(prisma as unknown as PrismaService, new AuditAppender()));
    return { controller: new ClientesController(service), dealFindMany, clientFindUnique, propostaFindMany };
  }

  const membroClientes: AuthPrincipal = { ...gerentePipelines, acesso: { plataforma: null, departamentos: [{ departamento: "crm", nivel: "membro", telas: ["crm.clientes"] }] } };

  it("lê no banco só os negócios do cliente, com projeção mínima, e marca o funil Solar", async () => {
    const campo = (n: number) => `00000000-0000-4000-8000-0000000005${String(n).padStart(2, "0")}`;
    const solar = { key: "solar_commercial", version: 1, bindings: {
      installationType: { fieldId: campo(1), options: { residential: campo(6), commercial: campo(7), rural: campo(8) } },
      averageConsumptionKwh: { fieldId: campo(2) }, roofType: { fieldId: campo(3) }, availableAreaM2: { fieldId: campo(4) }, estimatedPowerKwp: { fieldId: campo(5) },
    } };
    const { controller, dealFindMany } = preparar(true, [linha(2, solar), linha(1, null)]);
    const resposta = await controller.deals(clienteId, membroClientes);
    expect(dealFindMany).toHaveBeenCalledWith(expect.objectContaining({ where: { clientId: clienteId }, orderBy: { number: "desc" } }));
    expect(resposta.deals.map((negocio: { number: number; solar: boolean }) => [negocio.number, negocio.solar])).toEqual([[2, true], [1, false]]);
    expect(resposta.deals.map((negocio) => negocio.archived)).toEqual([false, true]);
    expect(Object.keys(resposta.deals[0]!).sort()).toEqual(["archived", "createdAt", "id", "number", "pipelineId", "pipelineName", "solar", "stageId", "stageName", "status", "title"]);
  });

  it("traz projetos e propostas de todos os negócios com uma leitura de cada; registro inválido conta como falha", async () => {
    const campo = (n: number) => `00000000-0000-4000-8000-0000000005${String(n).padStart(2, "0")}`;
    const solar = { key: "solar_commercial", version: 1, bindings: {
      installationType: { fieldId: campo(1), options: { residential: campo(6), commercial: campo(7), rural: campo(8) } },
      averageConsumptionKwh: { fieldId: campo(2) }, roofType: { fieldId: campo(3) }, availableAreaM2: { fieldId: campo(4) }, estimatedPowerKwp: { fieldId: campo(5) },
    } };
    const projeto = (n: number, criado: string) => ({ id: campo(n), installationType: "commercial", averageConsumptionKwh: "800", consumerUnit: String(n), beneficiaryUcs: [], energyBillDocumentIds: [],
      roofType: null, availableAreaM2: null, estimatedPowerKwp: null, estimatedInvestment: null, createdAt: criado, updatedAt: criado });
    const linhas = [
      { ...linha(3, solar), solarProjects: [projeto(31, "2026-01-01T00:00:00.000Z"), projeto(32, "2026-03-01T00:00:00.000Z")] },
      { ...linha(2, solar), solarProjects: [{ id: "quebrado" }] },
      { ...linha(1, null), solarProjects: [projeto(33, "2026-02-01T00:00:00.000Z")] },
    ];
    const { controller, propostaFindMany } = preparar(true, linhas);
    const resposta = await controller.deals(clienteId, membroClientes);
    expect(resposta.projects.map((item) => [item.dealId, item.project.consumerUnit])).toEqual([[linhas[0]!.id, "32"], [linhas[2]!.id, "33"], [linhas[0]!.id, "31"]]);
    expect(resposta.failures).toBe(1);
    expect(propostaFindMany).toHaveBeenCalledOnce();
    expect(propostaFindMany).toHaveBeenCalledWith(expect.objectContaining({ where: { dealId: { in: linhas.map((item) => item.id) } } }));

    const semPipelines = preparar(true, linhas, ["crm.clientes"]);
    expect(await semPipelines.controller.deals(clienteId, membroClientes)).toMatchObject({ projects: [], proposals: [], failures: 3 });
    expect(semPipelines.propostaFindMany).not.toHaveBeenCalled();
  });

  it("cliente inexistente não existe e quem não tem a tela Clientes é recusado antes de consultar", async () => {
    const inexistente = preparar(false);
    await expect(inexistente.controller.deals(clienteId, membroClientes)).rejects.toBeInstanceOf(NaoEncontrado);
    const recusado = preparar(true);
    await expect(recusado.controller.deals(clienteId, gerentePipelines)).rejects.toBeInstanceOf(AcessoNegado);
    expect(recusado.dealFindMany).not.toHaveBeenCalled();
  });
});
