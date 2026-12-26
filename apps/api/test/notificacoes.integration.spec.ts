import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { createRequire } from "node:module";

import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { NotificacoesRepository } from "../src/notificacoes/notificacoes.repository.js";
import { PrismaService } from "../src/prisma/prisma.service.js";

/**
 * O motor de avisos contra o Postgres de verdade (a função do banco, a chave única, a trava e a fila de e-mail),
 * num banco próprio e descartável, como em `ultimo-admin`.
 */
const HABILITADO = process.env.RUN_ATOMICIDADE_INTEGRATION_TESTS === "true";
const PRAZO_MS = 120_000;
const MINUTO = 60_000;

describe.skipIf(!HABILITADO)("motor de avisos no banco", () => {
  const urlBase = process.env.DATABASE_URL ?? "";
  const nomeDoBanco = `avisos_${randomUUID().replaceAll("-", "").slice(0, 12)}`;
  const urlDoBanco = urlBase.replace(/\/[^/?]+(\?|$)/, `/${nomeDoBanco}$1`);
  const manutencao = new PrismaService({ datasourceUrl: urlBase });
  let prisma: PrismaService;
  let avisos: NotificacoesRepository;
  let gerente: string;
  let comprador: string;
  const agora = new Date();
  const em = (minutos: number) => new Date(agora.getTime() + minutos * MINUTO);

  beforeAll(async () => {
    await manutencao.$connect();
    await manutencao.$executeRawUnsafe(`CREATE DATABASE "${nomeDoBanco}"`);
    execFileSync(process.execPath, [createRequire(import.meta.url).resolve("prisma/build/index.js"), "migrate", "deploy"], { env: { ...process.env, DATABASE_URL: urlDoBanco }, stdio: "pipe" });
    prisma = new PrismaService({ datasourceUrl: urlDoBanco });
    await prisma.$connect();
    avisos = new NotificacoesRepository(prisma as never);
    const criar = async (nome: string, departamento: string, nivel: "gerente" | "membro", telas: string[]) =>
      (await prisma.user.create({ data: { email: `${nome}@teste.local`, name: nome, status: "active", departamentos: { create: { departamento, nivel, telas } } } })).id;
    gerente = await criar("gerente", "financeiro", "gerente", ["financeiro.pagar"]);
    comprador = await criar("comprador", "suprimentos", "membro", ["suprimentos.compras"]);
    await prisma.company.createMany({ data: [{ id: "plugga", name: "Plugga" }, { id: "waze", name: "Waze" }], skipDuplicates: true });
  }, PRAZO_MS);

  afterAll(async () => {
    await prisma?.$disconnect();
    await manutencao.$executeRawUnsafe(`DROP DATABASE IF EXISTS "${nomeDoBanco}" WITH (FORCE)`);
    await manutencao.$disconnect();
  }, PRAZO_MS);

  beforeEach(async () => {
    await prisma.notificacao.deleteMany();
    await prisma.preferenciaDeNotificacao.deleteMany();
    await prisma.pedidoDeCompra.deleteMany();
  });

  const pedidoEmAprovacao = (entrouEm = em(-5)) => prisma.pedidoDeCompra.create({
    data: {
      companyId: "plugga", titulo: "Cabo solar", destino: "interno", solicitanteId: comprador, etapa: "aprovacao_compra", prazoEntregaDesejado: em(60 * 24 * 10),
      etapas: { create: [
        { etapa: "cotacoes", entrouEm: em(-60 * 30), prazoDiasUteis: 1, prazoEm: em(0), saiuEm: entrouEm, saiuPorId: comprador },
        { etapa: "aprovacao_compra", entrouEm, prazoDiasUteis: 1, prazoEm: em(60 * 24) },
      ] },
    },
  });
  const doUsuario = (userId: string) => prisma.notificacao.findMany({ where: { userId }, orderBy: { ocorridaEm: "asc" } });

  it("avisa quem aprova uma vez só, manda um e-mail, e o aviso some quando a compra é decidida", async () => {
    const pedido = await pedidoEmAprovacao();
    const primeira = await avisos.varrer(agora, true);
    expect(primeira).toMatchObject({ criados: 1, emails: [{ userId: gerente, avisos: [{ titulo: "Compra aguardando sua aprovação", link: `/suprimentos/compras?pedido=${pedido.id}` }] }] });
    await avisos.concluirEmail(primeira!.emails[0]!.avisos.map((a) => a.id), true);
    expect(await avisos.varrer(em(1), true)).toEqual({ criados: 0, emails: [] });
    expect((await avisos.caixa(gerente)).naoLidas).toBe(1);
    expect((await avisos.caixa(comprador)).naoLidas).toBe(0);

    // Aprovada pela gerente: o pedido de decisão se resolve e quem pediu fica sabendo.
    const saiu = em(2);
    await prisma.pedidoDeCompraEtapa.updateMany({ where: { pedidoId: pedido.id, etapa: "aprovacao_compra" }, data: { saiuEm: saiu, saiuPorId: gerente } });
    await prisma.pedidoDeCompraEtapa.create({ data: { pedidoId: pedido.id, etapa: "pagamento", entrouEm: saiu, prazoDiasUteis: 1, prazoEm: em(60 * 24) } });
    await prisma.pedidoDeCompra.update({ where: { id: pedido.id }, data: { etapa: "pagamento" } });
    expect(await avisos.varrer(em(3), true)).toMatchObject({ criados: 1, emails: [{ userId: comprador, avisos: [{ titulo: "Compra aprovada" }] }] });
    expect((await avisos.caixa(gerente)).naoLidas).toBe(0);
  });

  it("o que aconteceu há mais de um dia não vira aviso: ligar o motor não despeja o passado", async () => {
    await pedidoEmAprovacao(em(-60 * 25));
    expect(await avisos.varrer(agora, true)).toEqual({ criados: 0, emails: [] });
  });

  it("respeita as escolhas: só e-mail não vai ao sino, só sino não vai ao e-mail, nenhum não cria", async () => {
    await pedidoEmAprovacao();
    await avisos.gravarEscolhas(gerente, [{ categoria: "aprovacoes", sistema: false, email: true }]);
    expect((await avisos.varrer(agora, true))!.emails).toHaveLength(1);
    expect(await avisos.caixa(gerente)).toEqual({ itens: [], naoLidas: 0 });
    await prisma.notificacao.deleteMany();
    await avisos.gravarEscolhas(gerente, [{ categoria: "aprovacoes", sistema: true, email: false }]);
    expect(await avisos.varrer(agora, true)).toEqual({ criados: 1, emails: [] });
    await prisma.notificacao.deleteMany();
    await avisos.gravarEscolhas(gerente, [{ categoria: "aprovacoes", sistema: false, email: false }]);
    expect(await avisos.varrer(agora, true)).toEqual({ criados: 0, emails: [] });
  });

  it("no máximo um e-mail por hora: os seguintes se juntam; quem leu antes não recebe", async () => {
    await pedidoEmAprovacao();
    const [primeiro] = (await avisos.varrer(agora, true))!.emails;
    await avisos.concluirEmail(primeiro!.avisos.map((a) => a.id), true);
    await pedidoEmAprovacao(em(1));
    await pedidoEmAprovacao(em(2));
    await pedidoEmAprovacao(em(3));
    expect(await avisos.varrer(em(5), true)).toEqual({ criados: 3, emails: [] });
    const [, lido] = await doUsuario(gerente);
    await avisos.marcarLidas(gerente, [lido!.id]);
    const depois = await avisos.varrer(em(65), true);
    expect(depois!.emails).toHaveLength(1);
    expect(depois!.emails[0]!.avisos).toHaveLength(2);
    expect((await doUsuario(gerente)).find((a) => a.id === lido!.id)!.emailEstado).toBe("dispensado");
  });

  it("falha do provedor tenta de novo e desiste depois de cinco vezes", async () => {
    await pedidoEmAprovacao();
    for (let vez = 1; vez <= 5; vez += 1) {
      const { emails } = (await avisos.varrer(em(vez), true))!;
      expect(emails).toHaveLength(1);
      await avisos.concluirEmail(emails[0]!.avisos.map((a) => a.id), false);
    }
    expect((await avisos.varrer(em(6), true))!.emails).toEqual([]);
    expect((await doUsuario(gerente))[0]!.emailEstado).toBe("falhou");
  });

  it("sem provedor de e-mail, o aviso fica no sino e não se acumula para o dia em que houver", async () => {
    await pedidoEmAprovacao();
    expect(await avisos.varrer(agora, false)).toEqual({ criados: 1, emails: [] });
    expect(await avisos.varrer(em(1), true)).toEqual({ criados: 0, emails: [] });
    expect((await avisos.caixa(gerente)).naoLidas).toBe(1);
  });

  it("duas instâncias ao mesmo tempo criam o aviso uma vez e mandam um e-mail", async () => {
    await pedidoEmAprovacao();
    const voltas = await Promise.all([1, 2, 3, 4].map(() => avisos.varrer(agora, true)));
    expect(voltas.reduce((soma, volta) => soma + (volta?.criados ?? 0), 0)).toBe(1);
    expect(voltas.flatMap((volta) => volta?.emails ?? [])).toHaveLength(1);
  });

  it("ninguém marca como lido o aviso de outra pessoa", async () => {
    await pedidoEmAprovacao();
    await avisos.varrer(agora, false);
    const [aviso] = await doUsuario(gerente);
    await avisos.marcarLidas(comprador, [aviso!.id]);
    await avisos.marcarLidas(comprador, undefined);
    expect((await avisos.caixa(gerente)).naoLidas).toBe(1);
  });

  it("atividade atrasada de lead arquivado não vira aviso, e volta quando o lead é restaurado", async () => {
    const pipeline = await prisma.pipeline.create({ data: { name: "Avisos", companyId: "plugga", valueLabel: "Valor", color: "#0077FF", wonLabel: "Ganho", lostLabel: "Perdido",
      stages: { create: [{ name: "Contato", color: "#0077FF", position: 0 }] } }, include: { stages: true } });
    const lead = await prisma.deal.create({ data: { title: "Lead sintético", pipelineId: pipeline.id, stageId: pipeline.stages[0]!.id, ownerId: gerente, archivedAt: agora } });
    const atividade = await prisma.activity.create({ data: {
      dealId: lead.id, type: "call", title: "Ligar", createdByType: "user", createdById: gerente, creationRequestId: randomUUID(), creationHash: "0".repeat(64),
      rounds: { create: { number: 1, ownerId: gerente, startsAt: em(-120), dueAt: em(-60), openedByType: "user", openedById: gerente } },
    } });
    const atrasadas = async () => prisma.$queryRaw<{ titulo: string }[]>`SELECT titulo FROM plugga_security.fatos_para_avisar(${agora}, ${agora}) WHERE tipo = 'atividade_atrasada'`;
    expect(await atrasadas()).toEqual([]);
    await prisma.deal.update({ where: { id: lead.id }, data: { archivedAt: null } });
    expect(await atrasadas()).toEqual([{ titulo: atividade.title }]);
  });

  it("conectar e desconectar o e-mail entra nos avisos com o nome do provedor certo", async () => {
    await prisma.eventLog.createMany({ data: ["email.brevo.connected", "email.resend.connected", "email.resend.disconnected"].map((eventName) => ({
      eventName, entityType: "segredo", entityId: eventName.slice(0, eventName.lastIndexOf(".")), actorType: "user", actorId: gerente, payload: {}, occurredAt: em(-1),
    })) });

    const fatos = await prisma.$queryRaw<{ tipo: string; titulo: string }[]>`
      SELECT tipo, titulo FROM plugga_security.fatos_para_avisar(${em(-10)}, ${agora}) WHERE tipo LIKE 'integracao_%' ORDER BY titulo, tipo`;

    expect(fatos).toEqual([
      { tipo: "integracao_conectada", titulo: "E-mail (Brevo)" },
      { tipo: "integracao_conectada", titulo: "E-mail (Resend)" },
      { tipo: "integracao_desconectada", titulo: "E-mail (Resend)" },
    ]);
  });

  it("só o pool de autenticação alcança as tabelas e a função", async () => {
    const como = (papel: string, sql: string) => prisma.$transaction(async (tx) => { await tx.$executeRawUnsafe(`SET LOCAL ROLE ${papel}`); return tx.$queryRawUnsafe(sql); });
    const funcao = "SELECT count(*) FROM plugga_security.fatos_para_avisar(now(), now())";
    await expect(como("plugga_auth_runtime", funcao)).resolves.toBeDefined();
    await expect(como("plugga_auth_runtime", "SELECT count(*) FROM public.notificacoes")).resolves.toBeDefined();
    for (const papel of ["plugga_runtime", "plugga_jobs_runtime"]) {
      await expect(como(papel, funcao)).rejects.toThrow(/permission denied/);
      await expect(como(papel, "SELECT count(*) FROM public.notificacoes")).rejects.toThrow(/permission denied/);
      await expect(como(papel, "SELECT count(*) FROM public.preferencias_de_notificacao")).rejects.toThrow(/permission denied/);
    }
  });
});
