import { randomBytes, randomUUID } from "node:crypto";
import { Prisma, PrismaClient } from "@prisma/client";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { contextoBanco } from "../src/prisma/contexto-banco";
import { PrismaService } from "../src/prisma/prisma.service";
import { AuditAppender } from "../src/audit/audit-appender";
import { PrismaVisitaSolarRepository } from "../src/processo-solar/prisma-visita-solar.repository";
import { PrismaEngenhariaRepository } from "../src/engenharia/prisma-engenharia.repository";
import { executarTransicaoNegocio } from "../src/negocios/transicao-negocio.persistence";
import { garantirTarefaDoProcesso } from "../src/processo-solar/processo-solar.persistence";
import { PrismaAtividadesRepository } from "../src/atividades/prisma-atividades.repository";
import { activitySchema } from "@plugga/shared";
import { PrismaProcessoSolarRepository } from "../src/processo-solar/prisma-processo-solar.repository";
import { assertSafeTestDatabaseUrl } from "./safe-test-environment";

class RuntimePrisma extends PrismaService {
  override comContexto<T>(fn: (tx: Prisma.TransactionClient) => Promise<T>): Promise<T> {
    return super.comContexto(async (tx) => { await tx.$executeRawUnsafe("SET LOCAL ROLE plugga_runtime"); return fn(tx); });
  }
}

describe.skipIf(process.env.RUN_ENGENHARIA_INTEGRATION_TESTS !== "true")("visita solar: limites entre CRM e Engenharia", () => {
  const root = new PrismaClient();
  const runtime = new RuntimePrisma();
  const marca = `visita-${randomUUID()}`;
  const projectId = randomUUID();
  const templateId = randomUUID();
  const usuarios: { id: string; hash: string }[] = [];
  const ordens: string[] = [];
  const outrosDeals: string[] = [];
  let pipelineId: string; let dealId: string; let outroDealId: string; let proposalId: string; let visitaStageId: string; let documentosStageId: string;
  let ambienteValidado = false;
  let crm: { id: string; hash: string }; let tecnico: { id: string; hash: string }; let semAcesso: { id: string; hash: string };
  const como = <T>(pessoa: { hash: string }, fn: (tx: Prisma.TransactionClient) => Promise<T>) => contextoBanco.run({ sessionHash: pessoa.hash }, () => runtime.comContexto(fn));

  async function usuario(departamento: "crm" | "engenharia-obras" | "financeiro", telas: string[]) {
    const user = await root.user.create({ data: { name: `${marca} pessoa`, email: `${randomUUID()}@teste.local`, departamentos: { create: { departamento, nivel: "membro", telas } } } });
    const hash = randomBytes(32).toString("hex");
    await root.session.create({ data: { userId: user.id, tokenHash: hash, expiresAt: new Date(Date.now() + 3_600_000), absoluteExpiresAt: new Date(Date.now() + 7_200_000) } });
    const resultado = { id: user.id, hash }; usuarios.push(resultado); return resultado;
  }

  beforeAll(async () => {
    assertSafeTestDatabaseUrl(process.env.DATABASE_URL!, process.env.CI === "true", process.env.PLUGGA_TEST_DB_PORT);
    ambienteValidado = true;
    await root.$connect(); await runtime.$connect();
    await root.company.upsert({ where: { id: "plugga" }, create: { id: "plugga", name: "Plugga" }, update: {} });
    crm = await usuario("crm", ["crm.pipelines"]);
    tecnico = await usuario("engenharia-obras", ["engenharia-obras.visitas"]);
    semAcesso = await usuario("financeiro", ["financeiro.pagar"]);
    const pipeline = await root.pipeline.create({ data: { companyId: "plugga", name: marca, valueLabel: "Valor", color: "#0077FF", wonLabel: "Ganho", lostLabel: "Perdido", stages: { create: ["Atendimento", "Qualificação", "Proposta", "Visita", "Documentos", "Kit"].map((name, position) => ({ name, color: "#0077FF", position })) } }, include: { stages: { orderBy: { position: "asc" } } } });
    pipelineId = pipeline.id;
    visitaStageId = pipeline.stages[3]!.id;
    documentosStageId = pipeline.stages[4]!.id;
    const ref = () => ({ fieldId: randomUUID() });
    await root.pipeline.update({ where: { id: pipelineId }, data: { processProfile: { key: "solar_commercial", version: 1, bindings: {
      installationType: { fieldId: randomUUID(), options: { residential: randomUUID(), commercial: randomUUID(), rural: randomUUID() } }, averageConsumptionKwh: ref(), roofType: ref(), availableAreaM2: ref(), estimatedPowerKwp: ref(),
    }, activation: { activatedAt: new Date().toISOString(), activatedById: crm.id, stages: { atendimento: pipeline.stages[0]!.id, qualificacao: pipeline.stages[1]!.id, proposta: pipeline.stages[2]!.id, visita: visitaStageId, documentos: pipeline.stages[4]!.id, validacaoKit: pipeline.stages[5]!.id } } } } });
    const projeto = { id: projectId, installationType: "commercial", averageConsumptionKwh: "500", consumerUnit: "UC-SINTETICA", beneficiaryUcs: [], energyBillDocumentIds: [], roofType: null, availableAreaM2: null, estimatedPowerKwp: null, estimatedInvestment: null, createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() };
    const criarDeal = () => root.deal.create({ data: { title: marca, pipelineId, stageId: pipeline.stages[2]!.id, ownerId: crm.id, solarProjects: [projeto], profile: { create: { name: marca, personType: "pj", email: `${randomUUID()}@teste.local` } } } });
    dealId = (await criarDeal()).id; outroDealId = (await criarDeal()).id;
    await root.leadProposalTemplate.create({ data: { id: templateId, name: marca, description: "sintético", style: "essencial", position: 999, defaults: {} } });
    proposalId = (await root.leadProposal.create({ data: { dealId, templateId, content: {} } })).id;
  });

  afterAll(async () => {
    if (ambienteValidado) {
      await root.$transaction(async (tx) => {
        await tx.$executeRawUnsafe("SET LOCAL session_replication_role = replica");
        const deals = [dealId, outroDealId, ...outrosDeals].filter(Boolean);
        const atividades = await tx.activity.findMany({ where: { dealId: { in: deals } }, select: { id: true } });
        const atividadeIds = atividades.map((atividade) => atividade.id);
        const rodadas = await tx.activityRound.findMany({ where: { activityId: { in: atividadeIds } }, select: { id: true } });
        await tx.activityRoundEvidence.deleteMany({ where: { roundId: { in: rodadas.map((rodada) => rodada.id) } } });
        await tx.activityChange.deleteMany({ where: { activityId: { in: atividadeIds } } });
        await tx.activityRound.deleteMany({ where: { activityId: { in: atividadeIds } } });
        await tx.activity.deleteMany({ where: { id: { in: atividadeIds } } });
        await tx.dealHistory.deleteMany({ where: { dealId: { in: deals } } });
        await tx.eventLog.deleteMany({ where: { entityId: { in: [...deals, ...ordens] } } });
        await tx.historicoDeOrdemDeServico.deleteMany({ where: { ordemId: { in: ordens } } });
        await tx.arquivoDeOrdemDeServico.deleteMany({ where: { ordemId: { in: ordens } } });
        await tx.ordemDeServico.deleteMany({ where: { id: { in: ordens } } });
        await tx.leadProposal.deleteMany({ where: { dealId: { in: deals } } });
        await tx.leadProfile.deleteMany({ where: { dealId: { in: deals } } });
        await tx.deal.deleteMany({ where: { id: { in: deals } } });
        if (pipelineId) await tx.pipelineStage.deleteMany({ where: { pipelineId } });
        if (pipelineId) await tx.pipeline.deleteMany({ where: { id: pipelineId } });
        await tx.leadProposalTemplate.deleteMany({ where: { id: templateId } });
        await tx.session.deleteMany({ where: { userId: { in: usuarios.map((item) => item.id) } } });
        await tx.userDepartamento.deleteMany({ where: { userId: { in: usuarios.map((item) => item.id) } } });
        await tx.user.deleteMany({ where: { id: { in: usuarios.map((item) => item.id) } } });
      });
    }
    await runtime.$disconnect(); await root.$disconnect();
  });

  it("permite ao CRM solicitar apenas visita do próprio negócio com proposta e técnico válidos, sem acesso de execução", async () => {
    const dados = { companyId: "plugga", tipo: "visita_tecnica" as const, situacao: "agendada" as const, dealId, solarProjectId: projectId, proposalId, requestId: randomUUID(), tecnicoId: tecnico.id, criadoPorId: crm.id, descricao: "Visita sintética", prazo: new Date("2027-01-20T04:00:00Z"), agendadaPara: new Date("2027-01-15T18:00:00Z") };
    const criada = await como(crm, (tx) => tx.ordemDeServico.create({ data: dados })); ordens.push(criada.id);
    expect(criada.dealId).toBe(dealId);
    await expect(como(crm, (tx) => tx.ordemDeServico.create({ data: { ...dados, requestId: randomUUID(), dealId: outroDealId } }))).rejects.toThrow();
    await expect(como(crm, (tx) => tx.ordemDeServico.create({ data: { ...dados, requestId: randomUUID(), solarProjectId: randomUUID() } }))).rejects.toThrow();
    await expect(como(crm, (tx) => tx.ordemDeServico.create({ data: { ...dados, requestId: randomUUID(), tecnicoId: semAcesso.id } }))).rejects.toThrow();
    await expect(como(semAcesso, (tx) => tx.ordemDeServico.findMany({ where: { id: criada.id } }))).resolves.toEqual([]);
    await expect(como(crm, (tx) => tx.ordemDeServico.update({ where: { id: criada.id }, data: { situacao: "em_campo" } }))).rejects.toThrow();
    await expect(como(tecnico, (tx) => tx.$queryRaw<{ id: string; name: string }[]>`SELECT id, name FROM plugga_security.leads_das_ordens(${[dealId]}::uuid[])`)).resolves.toEqual([{ id: dealId, name: marca }]);
    await expect(como(tecnico, (tx) => tx.ordemDeServico.update({ where: { id: criada.id }, data: { dealId: outroDealId } }))).rejects.toThrow();
    await root.ordemDeServico.update({ where: { id: criada.id }, data: { situacao: "laudo", checkinEm: new Date(), laudoEncontrado: "Sintético", laudoFeito: "Sintético", laudoEm: new Date() } });
    const repositorio = new PrismaEngenhariaRepository(runtime, new AuditAppender());
    const principal = { id: tecnico.id, kind: "user" as const, acesso: { plataforma: null, departamentos: [{ departamento: "engenharia-obras" as const, nivel: "membro" as const, telas: ["engenharia-obras.visitas" as const] }] } };
    await expect(contextoBanco.run({ sessionHash: tecnico.hash }, () => repositorio.registrarTermo(criada.id, { modo: "nome_digitado", nome: "Pessoa sintética", documento: "12345678900" }, { assinatura: null, pdf: { chave: "teste", nome: "teste.pdf", tamanho: 1, tipo: "application/pdf" } }, principal, new Date()))).rejects.toThrow("fluxo de vistoria");
    expect((await root.ordemDeServico.findUniqueOrThrow({ where: { id: criada.id } })).situacao).toBe("laudo");
  });

  it("cria a OS e avança o negócio atomicamente, repetindo a mesma solicitação sem duplicar", async () => {
    const service = new PrismaVisitaSolarRepository(runtime, new AuditAppender());
    const principal = { id: crm.id, kind: "user" as const, acesso: { plataforma: null, departamentos: [{ departamento: "crm" as const, nivel: "membro" as const, telas: ["crm.pipelines" as const] }] } };
    const dados = { requestId: randomUUID(), version: 1, proposalId, projectId, tecnicoId: tecnico.id, data: "2099-01-15", horario: "14:30", local: "Endereço sintético" };
    const primeira = await contextoBanco.run({ sessionHash: crm.hash }, () => service.criar(dealId, dados, principal)); ordens.push(primeira.id);
    const repetida = await contextoBanco.run({ sessionHash: crm.hash }, () => service.criar(dealId, dados, principal));
    expect(repetida).toEqual(primeira);
    expect((await root.deal.findUniqueOrThrow({ where: { id: dealId } })).stageId).toBe(visitaStageId);
    expect(await root.ordemDeServico.count({ where: { requestId: dados.requestId } })).toBe(1);
    const atual = await root.deal.findUniqueOrThrow({ where: { id: dealId } });
    await expect(como(crm, (tx) => executarTransicaoNegocio(tx, new AuditAppender(), principal, new Date(), { kind: "stage", dealId, pipelineId, version: atual.version, toStageId: documentosStageId, origin: "quadro" }))).rejects.toThrow("resultado da vistoria");
    await expect(como(crm, (tx) => executarTransicaoNegocio(tx, new AuditAppender(), principal, new Date(), { kind: "outcome", outcome: "won", dealId, pipelineId, version: atual.version, origin: "quadro" }))).rejects.toThrow("resultado da vistoria");
    expect((await root.deal.findUniqueOrThrow({ where: { id: dealId } })).stageId).toBe(visitaStageId);
  });

  it("somente Engenharia registra checklist com foto na visita do lead", async () => {
    const criada = await como(crm, (tx) => tx.ordemDeServico.create({ data: { companyId: "plugga", tipo: "visita_tecnica", situacao: "agendada", dealId, solarProjectId: projectId, proposalId, requestId: randomUUID(), tecnicoId: tecnico.id, criadoPorId: crm.id, descricao: "Visita sintética", prazo: new Date("2099-01-20T04:00:00Z"), agendadaPara: new Date("2099-01-15T18:00:00Z") } }));
    ordens.push(criada.id);
    await root.ordemDeServico.update({ where: { id: criada.id }, data: { situacao: "em_campo", checkinEm: new Date() } });
    const repositorio = new PrismaEngenhariaRepository(runtime, new AuditAppender());
    const principal = { id: tecnico.id, kind: "user" as const, acesso: { plataforma: null, departamentos: [{ departamento: "engenharia-obras" as const, nivel: "membro" as const, telas: ["engenharia-obras.visitas" as const] }] } };
    const checklist = { estrutura: "Telhado metálico", area: "260 m²", padraoEntrada: "Conferido", sombreamento: "Sem restrições" };
    await expect(como(tecnico, (tx) => tx.ordemDeServico.update({ where: { id: criada.id }, data: { checklistVisita: {} } }))).rejects.toThrow();
    await expect(contextoBanco.run({ sessionHash: tecnico.hash }, () => repositorio.registrarChecklistVisita(criada.id, checklist, principal, new Date()))).rejects.toThrow("ao menos uma foto");
    expect((await root.ordemDeServico.findUniqueOrThrow({ where: { id: criada.id } })).checklistVisita).toBeNull();
    await como(tecnico, (tx) => tx.arquivoDeOrdemDeServico.create({ data: { ordemId: criada.id, categoria: "foto", arquivoChave: `teste/${randomUUID()}`, arquivoNome: "foto.png", arquivoTamanho: 1, arquivoTipo: "image/png", enviadoPorId: tecnico.id } }));
    await expect(contextoBanco.run({ sessionHash: crm.hash }, () => repositorio.registrarChecklistVisita(criada.id, checklist, principal, new Date()))).rejects.toThrow();
    await contextoBanco.run({ sessionHash: tecnico.hash }, () => repositorio.registrarChecklistVisita(criada.id, checklist, principal, new Date()));
    const salva = await root.ordemDeServico.findUniqueOrThrow({ where: { id: criada.id } });
    expect(salva.situacao).toBe("laudo");
    expect(salva.checklistVisita).toEqual(checklist);
    await expect(como(tecnico, (tx) => tx.ordemDeServico.update({ where: { id: criada.id }, data: { situacao: "concluida", concluidaEm: new Date(), resultadoVisita: "escopo_confirmado" } }))).rejects.toThrow();
    expect((await root.ordemDeServico.findUniqueOrThrow({ where: { id: criada.id } })).situacao).toBe("laudo");
    await expect(contextoBanco.run({ sessionHash: tecnico.hash }, () => repositorio.registrarChecklistVisita(criada.id, checklist, principal, new Date()))).rejects.toThrow();
    const arquivo = () => ({ chave: `teste/${randomUUID()}`, nome: "assinatura.png", tamanho: 1, tipo: "image/png" });
    await expect(contextoBanco.run({ sessionHash: crm.hash }, () => repositorio.registrarAssinaturaVisita(criada.id, "tecnico", arquivo(), principal, new Date()))).rejects.toThrow();
    await contextoBanco.run({ sessionHash: tecnico.hash }, () => repositorio.registrarAssinaturaVisita(criada.id, "tecnico", arquivo(), principal, new Date()));
    const primeira = (await root.ordemDeServico.findUniqueOrThrow({ where: { id: criada.id } })).assinaturaTecnicoId;
    expect(primeira).toBeTruthy();
    await contextoBanco.run({ sessionHash: tecnico.hash }, () => repositorio.registrarAssinaturaVisita(criada.id, "tecnico", arquivo(), principal, new Date()));
    await contextoBanco.run({ sessionHash: tecnico.hash }, () => repositorio.registrarAssinaturaVisita(criada.id, "representante", arquivo(), principal, new Date()));
    const assinada = await root.ordemDeServico.findUniqueOrThrow({ where: { id: criada.id } });
    expect(assinada.assinaturaTecnicoId).not.toBe(primeira);
    expect(assinada.assinaturaRepresentanteId).toBeTruthy();
    expect((await root.arquivoDeOrdemDeServico.findUniqueOrThrow({ where: { id: primeira! } })).substituidoEm).not.toBeNull();
    await expect(root.ordemDeServico.update({ where: { id: ordens[0]! }, data: { assinaturaTecnicoId: assinada.assinaturaTecnicoId } })).rejects.toThrow();
  });

  async function visitaPronta(tarefaAnterior = false) {
    const stages = await root.pipelineStage.findMany({ where: { pipelineId }, orderBy: { position: "asc" } });
    const projeto = { id: projectId, installationType: "commercial", averageConsumptionKwh: "500", consumerUnit: "UC-SINTETICA", beneficiaryUcs: [], energyBillDocumentIds: [], roofType: null, availableAreaM2: null, estimatedPowerKwp: null, estimatedInvestment: null, createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() };
    const deal = await root.deal.create({ data: { title: marca, pipelineId, stageId: stages[2]!.id, ownerId: crm.id, solarProjects: [projeto], profile: { create: { name: marca, personType: "pj", email: `${randomUUID()}@teste.local` } } } });
    outrosDeals.push(deal.id);
    const proposta = await root.leadProposal.create({ data: { dealId: deal.id, templateId, content: { title: "proposta anterior sintética" } } });
    const repositorio = new PrismaVisitaSolarRepository(runtime, new AuditAppender());
    const principalCrm = { id: crm.id, kind: "user" as const, acesso: { plataforma: null, departamentos: [{ departamento: "crm" as const, nivel: "membro" as const, telas: ["crm.pipelines" as const] }] } };
    if (tarefaAnterior) {
      await como(crm, (tx) => garantirTarefaDoProcesso(tx, principalCrm, new Date(), { id: deal.id, ownerId: crm.id }, "proposta", null));
      const tarefa = await root.activity.findFirstOrThrow({ where: { dealId: deal.id, ruleKey: "solar:proposta" } });
      const atividades = new PrismaAtividadesRepository(runtime, new AuditAppender());
      const atual = await contextoBanco.run({ sessionHash: crm.hash }, () => atividades.get(tarefa.id, principalCrm));
      await contextoBanco.run({ sessionHash: crm.hash }, () => atividades.complete(tarefa.id, { version: atual.version, roundId: atual.currentRound.id, outcome: { summary: "Proposta preparada.", documentIds: [] } }, principalCrm));
    }
    const criada = await contextoBanco.run({ sessionHash: crm.hash }, () => repositorio.criar(deal.id, { requestId: randomUUID(), version: deal.version, proposalId: proposta.id, projectId, tecnicoId: tecnico.id, data: "2099-01-15", horario: "14:30", local: "Local sintético" }, principalCrm));
    ordens.push(criada.id);
    await root.ordemDeServico.update({ where: { id: criada.id }, data: { situacao: "em_campo", checkinEm: new Date() } });
    await como(tecnico, (tx) => tx.arquivoDeOrdemDeServico.create({ data: { ordemId: criada.id, categoria: "foto", arquivoChave: `teste/${randomUUID()}`, arquivoNome: "foto.png", arquivoTamanho: 1, arquivoTipo: "image/png", enviadoPorId: tecnico.id } }));
    const engenharia = new PrismaEngenhariaRepository(runtime, new AuditAppender());
    const principalTecnico = { id: tecnico.id, kind: "user" as const, acesso: { plataforma: null, departamentos: [{ departamento: "engenharia-obras" as const, nivel: "membro" as const, telas: ["engenharia-obras.visitas" as const] }] } };
    await contextoBanco.run({ sessionHash: tecnico.hash }, () => engenharia.registrarChecklistVisita(criada.id, { estrutura: "Telhado", area: "260 m²", padraoEntrada: "Conferido", sombreamento: "Sem restrições" }, principalTecnico, new Date()));
    return { criada, deal, proposta, principalCrm };
  }

  it("conclui sem assinaturas e avança a Documentos de forma idempotente", async () => {
    const { criada, deal } = await visitaPronta();
    const concluir = (pessoa: { hash: string }) => como(pessoa, (tx) => tx.$queryRaw`SELECT * FROM plugga_security.concluir_visita_solar(${criada.id}::uuid, 'escopo_confirmado', NULL, NULL, NULL)`);
    await expect(concluir(crm)).rejects.toThrow();
    await concluir(tecnico); await concluir(tecnico);
    expect((await root.ordemDeServico.findUniqueOrThrow({ where: { id: criada.id } })).resultadoVisita).toBe("escopo_confirmado");
    expect((await root.deal.findUniqueOrThrow({ where: { id: deal.id } })).stageId).toBe(documentosStageId);
    expect(await root.eventLog.count({ where: { entityId: criada.id, eventName: "engenharia.ordem.visita_concluida" } })).toBe(1);
    await expect(como(tecnico, (tx) => tx.$queryRaw`SELECT * FROM plugga_security.concluir_visita_solar(${criada.id}::uuid, 'escopo_alterado', 'Kit', 'Mudança', ${new Date("2099-01-20T00:00:00Z")})`)).rejects.toThrow();
  });

  it("duas propostas criadas ao mesmo tempo no mesmo negócio não repetem o código", async () => {
    const criar = () => root.leadProposal.create({ data: { dealId: outroDealId, templateId, content: {} } });
    const criadas = await Promise.all([criar(), criar(), criar()]);
    expect(new Set(criadas.map((item) => item.code)).size).toBe(3);
    expect(criadas.map((item) => item.code.slice(-2)).sort()).toEqual(["01", "02", "03"]);
    await root.leadProposal.deleteMany({ where: { id: { in: criadas.map((item) => item.id) } } });
  });

  it("escopo alterado preserva proposta e cria revisão em rascunho", async () => {
    const { criada, deal, proposta, principalCrm } = await visitaPronta();
    await como(tecnico, (tx) => tx.$queryRaw`SELECT * FROM plugga_security.concluir_visita_solar(${criada.id}::uuid, 'escopo_alterado', 'Kit e preço', 'Readequação da cobertura', ${new Date("2099-01-20T00:00:00Z")})`);
    const revisao = await root.leadProposal.findUniqueOrThrow({ where: { revisaoVisitaId: criada.id } });
    expect(revisao).toMatchObject({ dealId: deal.id, status: "draft", content: proposta.content });
    // A revisão nasce na função SQL e mesmo assim ganha o próximo código do negócio.
    const numeroDoNegocio = String((await root.deal.findUniqueOrThrow({ where: { id: deal.id } })).number).padStart(4, "0");
    const codigos = (await root.leadProposal.findMany({ where: { dealId: deal.id }, orderBy: { number: "asc" }, select: { code: true } })).map((item) => item.code);
    expect(codigos).toEqual([`PROP-${numeroDoNegocio}-01`, `PROP-${numeroDoNegocio}-02`]);
    expect((await root.deal.findUniqueOrThrow({ where: { id: deal.id } })).stageId).not.toBe(documentosStageId);
    await expect(root.leadProposal.update({ where: { id: proposta.id }, data: { content: { title: "alterada" } } })).rejects.toThrow();
    const atividade = await root.activity.findFirstOrThrow({ where: { dealId: deal.id, ruleKey: "solar:proposta" }, include: { rounds: true, changes: true } });
    expect(atividade.rounds).toHaveLength(1);
    expect(atividade.changes).toHaveLength(1);
    const avancar = () => como(crm, async (tx) => {
      const atual = await tx.deal.findUniqueOrThrow({ where: { id: deal.id } });
      return executarTransicaoNegocio(tx, new AuditAppender(), principalCrm, new Date(), { kind: "stage", dealId: deal.id, pipelineId, version: atual.version, toStageId: documentosStageId, origin: "quadro" });
    });
    await expect(avancar()).rejects.toThrow("Finalize a proposta revisada");
    await root.leadProposal.update({ where: { id: revisao.id }, data: { status: "generated" } });
    await avancar();
    expect((await root.deal.findUniqueOrThrow({ where: { id: deal.id } })).stageId).toBe(documentosStageId);
  });

  it("a revisão reabre a tarefa comercial encerrada preservando seu histórico", async () => {
    const { criada, deal } = await visitaPronta(true);
    await como(tecnico, (tx) => tx.$queryRaw`SELECT * FROM plugga_security.concluir_visita_solar(${criada.id}::uuid, 'escopo_alterado', 'Projeto', 'Ajuste sintético', ${new Date("2099-01-20T00:00:00Z")})`);
    const atividade = await root.activity.findFirstOrThrow({ where: { dealId: deal.id, ruleKey: "solar:proposta" }, include: { rounds: { orderBy: { number: "asc" } }, changes: { orderBy: { version: "asc" } } } });
    expect(atividade.rounds.map((rodada) => rodada.status)).toEqual(["done", "todo"]);
    expect(atividade.changes.map((mudanca) => mudanca.kind)).toEqual(["created", "completed", "reopened"]);
    expect(activitySchema.safeParse(atividade.changes[2]!.snapshot).success).toBe(true);
  });

  it("após cancelamento permite nova OS no mesmo atendimento e conserva a anterior", async () => {
    const { criada, deal, proposta, principalCrm } = await visitaPronta();
    const principalTecnico = { id: tecnico.id, kind: "user" as const, acesso: { plataforma: null, departamentos: [{ departamento: "engenharia-obras" as const, nivel: "membro" as const, telas: ["engenharia-obras.visitas" as const] }] } };
    const engenharia = new PrismaEngenhariaRepository(runtime, new AuditAppender());
    await contextoBanco.run({ sessionHash: tecnico.hash }, () => engenharia.executarAcao(criada.id, { acao: "cancelar", motivo: "Visita remarcada" }, principalTecnico, new Date()));
    const processo = new PrismaProcessoSolarRepository(runtime, new AuditAppender());
    const situacao = await contextoBanco.run({ sessionHash: crm.hash }, () => processo.situacao(deal.id, principalCrm));
    expect(situacao).toMatchObject({ role: "visita", cancelledVisit: { proposalId: proposta.id, projectId } });
    const atual = await root.deal.findUniqueOrThrow({ where: { id: deal.id } });
    const dados = { requestId: randomUUID(), version: atual.version, proposalId: proposta.id, projectId, tecnicoId: tecnico.id, data: "2099-02-15", horario: "14:30", local: "Local sintético" };
    const visitas = new PrismaVisitaSolarRepository(runtime, new AuditAppender());
    const outraProposta = await root.leadProposal.create({ data: { dealId: deal.id, templateId, content: {} } });
    await expect(contextoBanco.run({ sessionHash: crm.hash }, () => visitas.criar(deal.id, { ...dados, proposalId: outraProposta.id }, principalCrm))).rejects.toThrow("proposta e ao projeto");
    const nova = await contextoBanco.run({ sessionHash: crm.hash }, () => visitas.criar(deal.id, dados, principalCrm)); ordens.push(nova.id);
    expect(nova.id).not.toBe(criada.id);
    expect((await root.ordemDeServico.findUniqueOrThrow({ where: { id: criada.id } })).situacao).toBe("cancelada");
    expect((await root.deal.findUniqueOrThrow({ where: { id: deal.id } })).stageId).toBe(visitaStageId);
    expect((await contextoBanco.run({ sessionHash: crm.hash }, () => processo.situacao(deal.id, principalCrm))).cancelledVisit).toBeNull();
    await expect(contextoBanco.run({ sessionHash: crm.hash }, () => visitas.criar(deal.id, { ...dados, requestId: randomUUID() }, principalCrm))).rejects.toThrow("cancelar a visita anterior");
    expect(await contextoBanco.run({ sessionHash: crm.hash }, () => visitas.criar(deal.id, dados, principalCrm))).toEqual(nova);
  });
});
