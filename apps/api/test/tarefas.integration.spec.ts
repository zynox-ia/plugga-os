import { randomBytes, randomUUID } from "node:crypto";

import { criarTarefaDoFinanceiroSchema, criarTarefaSchema, listarTarefasQuerySchema, type Acesso } from "@plugga/shared";
import { Prisma, PrismaClient } from "@prisma/client";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { AuditAppender } from "../src/audit/audit-appender.js";
import { AcessoNegado, EstadoInvalido, RequisicaoInvalida } from "../src/common/errors/dominio.js";
import type { AuthPrincipal } from "../src/core/auth/auth.types.js";
import { contextoBanco } from "../src/prisma/contexto-banco.js";
import { PrismaService } from "../src/prisma/prisma.service.js";
import { validarPapelBanco } from "../src/prisma/validar-papel-banco.js";
import { GerarOcorrenciasDoDiaHandler } from "../src/tarefas/gerar-ocorrencias-do-dia.handler.js";
import { PrismaTarefasRepository } from "../src/tarefas/prisma-tarefas.repository.js";
import { TarefasService } from "../src/tarefas/tarefas.service.js";
import { assertSafeTestDatabaseUrl } from "./safe-test-environment";

/**
 * Tarefas dos departamentos (PLU-349, PLU-340) no Postgres, no login da
 * aplicação (com RLS): geração idempotente por dia, cada dia não feito vira uma
 * ocorrência atrasada, conclusão com o que a tarefa pede, encerramento,
 * automática, filtros e o recorte por departamento.
 *
 *     pnpm --filter @plugga/api test:tarefas
 */
const HABILITADO = process.env.RUN_TAREFAS_INTEGRATION_TESTS === "true";
const PRAZO = 60_000;
// Quarta, 25/11/2026, 10:00 em Manaus.
const AGORA = new Date("2026-11-25T14:00:00Z");

describe.skipIf(!HABILITADO)("tarefas: ocorrências no Postgres", { timeout: PRAZO }, () => {
  const root = new PrismaClient();
  const marca = `tar_${randomBytes(6).toString("hex")}`;
  const login = `${marca}_app`;
  const loginJobs = `${marca}_jobs`;
  const pessoas = new Map<string, { id: string; hash: string; acesso: Acesso }>();
  let app: PrismaService;
  let jobs: PrismaClient;
  let repo: PrismaTarefasRepository;
  let servico: TarefasService;
  let ambienteValidado = false;

  const principal = (nome: string): AuthPrincipal => ({ id: pessoas.get(nome)!.id, kind: "user", acesso: pessoas.get(nome)!.acesso });
  const como = <T>(nome: string, fazer: () => Promise<T>) => contextoBanco.run({ sessionHash: pessoas.get(nome)!.hash, agentHash: undefined }, fazer);
  const tx = <T>(nome: string, fazer: (t: Prisma.TransactionClient) => Promise<T>) => como(nome, () => app.comContexto(fazer));
  const lista = (nome: string, query: Record<string, unknown> = {}) => como(nome, () => servico.listar("engenharia-obras", listarTarefasQuerySchema.parse(query), principal(nome)));
  const criar = (dados: Record<string, unknown>, nome = "eng") => como(nome, () => servico.criar("engenharia-obras", criarTarefaSchema.parse({
    titulo: `${marca} tarefa`, empresa: "waze", responsavelId: pessoas.get("eng")!.id, horarioLimite: "12:00", exigeEvidencia: false, exigeResultado: true, ...dados,
  }), principal(nome)));
  const doTeste = <T extends { titulo: string }>(itens: T[]) => itens.filter((i) => i.titulo.startsWith(marca));
  /** Fixture que muda o que a aplicação não muda (o início, a automação): como dono, sem os gatilhos. */
  const semGatilho = (fazer: (t: Prisma.TransactionClient) => Promise<unknown>) =>
    root.$transaction(async (t) => {
      await t.$executeRawUnsafe("SET LOCAL session_replication_role = replica");
      await fazer(t);
    });

  beforeAll(async () => {
    assertSafeTestDatabaseUrl(process.env.DATABASE_URL!, process.env.CI === "true", process.env.PLUGGA_TEST_DB_PORT);
    ambienteValidado = true;
    await root.$connect();
    // Dois logins de fixture: o da aplicação e o das rotinas (o agendador).
    const criarLogin = async (nome: string, grupo: "plugga_runtime" | "plugga_jobs_runtime") => {
      if (!/^tar_[a-f0-9]+_(app|jobs)$/.test(nome)) throw new Error("Login de fixture inválido");
      const senha = randomBytes(32).toString("hex");
      await root.$transaction(async (t) => {
        await t.$executeRaw`SELECT set_config('plugga.test_role', ${nome}, true)`;
        await t.$executeRaw`SELECT set_config('plugga.test_password', ${senha}, true)`;
        await t.$executeRawUnsafe(`DO $fixture$ BEGIN EXECUTE format('CREATE ROLE %I LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS PASSWORD %L', current_setting('plugga.test_role'), current_setting('plugga.test_password')); END $fixture$`);
      });
      await root.$executeRawUnsafe(`GRANT ${grupo} TO "${nome}"`);
      const url = new URL(process.env.DATABASE_URL!);
      url.username = nome;
      url.password = senha;
      url.searchParams.set("connection_limit", "3");
      return url.toString();
    };
    app = new PrismaService({ datasources: { db: { url: await criarLogin(login, "plugga_runtime") } } });
    jobs = new PrismaClient({ datasources: { db: { url: await criarLogin(loginJobs, "plugga_jobs_runtime") } } });
    repo = new PrismaTarefasRepository(app, new AuditAppender());
    servico = new TarefasService(repo, {} as never, () => AGORA);

    for (const id of ["plugga", "waze"]) await root.company.upsert({ where: { id }, create: { id, name: id }, update: {} });
    const perfis: Record<string, { departamento: string; nivel: "membro" | "gerente"; telas: string[] }> = {
      eng: { departamento: "engenharia-obras", nivel: "membro", telas: ["engenharia-obras.os"] },
      colega: { departamento: "engenharia-obras", nivel: "membro", telas: ["engenharia-obras.usinas"] },
      gerente: { departamento: "engenharia-obras", nivel: "gerente", telas: ["engenharia-obras.os"] },
      financeiro: { departamento: "financeiro", nivel: "gerente", telas: ["financeiro.pagar"] },
      fin2: { departamento: "financeiro", nivel: "membro", telas: ["financeiro.pagar"] },
      fin3: { departamento: "financeiro", nivel: "membro", telas: ["financeiro.pagar"] },
    };
    for (const [nome, perfil] of Object.entries(perfis)) {
      const pessoa = await root.user.create({ data: { name: `${marca} ${nome}`, email: `${marca}-${nome}@teste.local` } });
      const hash = randomBytes(32).toString("hex");
      await root.session.create({ data: { userId: pessoa.id, tokenHash: hash, expiresAt: new Date(Date.now() + 3_600_000), absoluteExpiresAt: new Date(Date.now() + 7_200_000) } });
      await root.userDepartamento.create({ data: { userId: pessoa.id, departamento: perfil.departamento, nivel: perfil.nivel, telas: perfil.telas } });
      pessoas.set(nome, { id: pessoa.id, hash, acesso: { plataforma: null, departamentos: [{ departamento: perfil.departamento, nivel: perfil.nivel, telas: perfil.telas }] } as Acesso });
    }
  }, PRAZO);

  afterAll(async () => {
    await app?.$disconnect();
    await jobs?.$disconnect();
    if (ambienteValidado) {
      const tarefas = (await root.tarefa.findMany({ where: { OR: [{ titulo: { startsWith: marca } }, { titulo: { startsWith: `fin ${marca}` } }] }, select: { id: true } })).map((t) => t.id);
      await root.$transaction(async (t) => {
        await t.$executeRawUnsafe("SET LOCAL session_replication_role = replica");
        await t.evidenciaDeTarefa.deleteMany({ where: { ocorrencia: { tarefaId: { in: tarefas } } } });
        await t.ocorrenciaDeTarefa.deleteMany({ where: { tarefaId: { in: tarefas } } });
        await t.tarefa.deleteMany({ where: { id: { in: tarefas } } });
      });
      await root.user.deleteMany({ where: { email: { startsWith: marca } } });
      await root.$executeRawUnsafe(`DROP ROLE IF EXISTS "${login}"`);
      await root.$executeRawUnsafe(`DROP ROLE IF EXISTS "${loginJobs}"`);
    }
    await root.$disconnect();
  }, PRAZO);

  it("a recorrente gera um dia por vez, sem repetir, e cada dia não feito vira uma atrasada", async () => {
    const tarefa = await criar({ titulo: `${marca} diária`, tipo: "recorrente", regra: { recorrencia: "dia_util" }, inicio: "2026-11-25" });
    expect(tarefa.recorrenciaTexto).toBe("Todo dia útil, até 12:00");
    expect(tarefa.proximas.slice(0, 3)).toEqual(["2026-11-25", "2026-11-26", "2026-11-27"]);
    // Como se tivesse começado na segunda passada, sem ninguém abrir a tela.
    await semGatilho(async (t) => {
      await t.ocorrenciaDeTarefa.deleteMany({ where: { tarefaId: tarefa.id } });
      await t.tarefa.update({ where: { id: tarefa.id }, data: { dia: new Date("2026-11-16T04:00:00Z"), geradaAte: null } });
    });

    const [a, b] = await Promise.all([lista("eng", { periodo: "todas" }), lista("colega", { periodo: "todas" })]);
    const dias = doTeste(a.itens).filter((o) => o.tarefaId === tarefa.id).map((o) => o.dia);
    // 16 a 20 e 23 a 27: dez dias úteis até o fim da semana, cada um uma vez.
    expect(dias).toHaveLength(10);
    expect(new Set(dias).size).toBe(10);
    expect(doTeste(b.itens).filter((o) => o.tarefaId === tarefa.id)).toHaveLength(10);
    expect(await root.ocorrenciaDeTarefa.count({ where: { tarefaId: tarefa.id } })).toBe(10);

    const atrasadas = doTeste((await lista("eng", { periodo: "atrasadas" })).itens).filter((o) => o.tarefaId === tarefa.id);
    // 16 a 20, 23 e 24, e a de hoje ainda não (vence às 12:00).
    expect(atrasadas.map((o) => o.dia)).toEqual(["2026-11-16", "2026-11-17", "2026-11-18", "2026-11-19", "2026-11-20", "2026-11-23", "2026-11-24"]);
    const hoje = doTeste((await lista("eng")).itens).filter((o) => o.tarefaId === tarefa.id);
    expect(hoje).toHaveLength(8);
    expect(hoje.find((o) => o.dia === "2026-11-25")).toMatchObject({ situacao: "vence_hoje", coluna: "pendentes", acoesPermitidas: ["concluir", "encerrar"] });
  });

  it("o agendador das 08h gera as ocorrências no papel de jobs, uma vez só, e não faz mais nada", async () => {
    const tarefa = await criar({ titulo: `${marca} pelo agendador`, tipo: "recorrente", regra: { recorrencia: "dias_da_semana", dias: [4, 5] }, inicio: "2026-11-25" });
    // Como se ninguém tivesse aberto a tela: sem nenhuma ocorrência gerada.
    await semGatilho(async (t) => {
      await t.ocorrenciaDeTarefa.deleteMany({ where: { tarefaId: tarefa.id } });
      await t.tarefa.update({ where: { id: tarefa.id }, data: { geradaAte: null } });
    });
    const handler = new GerarOcorrenciasDoDiaHandler(jobs as never, () => AGORA);
    const primeira = await handler.process();
    expect(primeira.logRef).toMatch(/ate=2026-11-29/);
    const dias = (await root.ocorrenciaDeTarefa.findMany({ where: { tarefaId: tarefa.id }, orderBy: { dia: "asc" }, select: { dia: true, concluidaEm: true } }));
    // Quinta 26 e sexta 27.
    expect(dias.map((d) => d.dia.toISOString())).toEqual(["2026-11-26T04:00:00.000Z", "2026-11-27T04:00:00.000Z"]);
    await handler.process();
    expect(await root.ocorrenciaDeTarefa.count({ where: { tarefaId: tarefa.id } })).toBe(2);
    // O papel de jobs só gera: não muda a tarefa, não conclui, não lê evidência.
    await expect(jobs.tarefa.update({ where: { id: tarefa.id }, data: { titulo: "outro" } })).rejects.toThrow(/permission denied/);
    await expect(jobs.ocorrenciaDeTarefa.updateMany({ where: { tarefaId: tarefa.id }, data: { concluidaEm: AGORA } })).rejects.toThrow(/permission denied/);
    await expect(jobs.evidenciaDeTarefa.count()).rejects.toThrow(/permission denied/);
    await expect(jobs.ocorrenciaDeTarefa.create({ data: { tarefaId: tarefa.id, dia: new Date("2026-12-03T04:00:00Z"), prazoEm: AGORA, concluidaEm: AGORA } })).rejects.toThrow(/row-level security/);
  });

  it("o pool de jobs passa na validação de isolamento com o acesso do agendador, e nada além dele", async () => {
    const anterior = process.env.RUN_RLS_INTEGRATION_TESTS;
    process.env.RUN_RLS_INTEGRATION_TESTS = "true";
    const recusa = "O papel do pool plugga_jobs_runtime não atende ao isolamento obrigatório do banco.";
    // Concede, confere a recusa e devolve: um privilégio a mais que o agendador precisa derruba a subida.
    const comConcessao = async (concede: string, ...devolve: string[]) => {
      await root.$executeRawUnsafe(concede);
      try {
        await expect(validarPapelBanco(jobs, "plugga_jobs_runtime")).rejects.toThrow(recusa);
      } finally {
        for (const comando of devolve) await root.$executeRawUnsafe(comando);
      }
    };
    try {
      await expect(validarPapelBanco(jobs, "plugga_jobs_runtime")).resolves.toBeUndefined();
      await comConcessao("GRANT UPDATE (titulo) ON public.tarefas TO plugga_jobs_runtime", "REVOKE UPDATE (titulo) ON public.tarefas FROM plugga_jobs_runtime");
      await comConcessao("GRANT INSERT ON public.tarefas TO plugga_jobs_runtime", "REVOKE INSERT ON public.tarefas FROM plugga_jobs_runtime");
      await comConcessao("GRANT UPDATE ON public.tarefas TO plugga_jobs_runtime", "REVOKE UPDATE ON public.tarefas FROM plugga_jobs_runtime", "GRANT UPDATE (gerada_ate, updated_at) ON public.tarefas TO plugga_jobs_runtime");
      await comConcessao("GRANT UPDATE (concluida_em) ON public.ocorrencias_de_tarefa TO plugga_jobs_runtime", "REVOKE UPDATE (concluida_em) ON public.ocorrencias_de_tarefa FROM plugga_jobs_runtime");
      await comConcessao("GRANT DELETE ON public.ocorrencias_de_tarefa TO plugga_jobs_runtime", "REVOKE DELETE ON public.ocorrencias_de_tarefa FROM plugga_jobs_runtime");
      await comConcessao("GRANT SELECT ON public.evidencias_de_tarefa TO plugga_jobs_runtime", "REVOKE SELECT ON public.evidencias_de_tarefa FROM plugga_jobs_runtime");
      // Depois de devolver tudo, volta a passar.
      await expect(validarPapelBanco(jobs, "plugga_jobs_runtime")).resolves.toBeUndefined();
    } finally {
      if (anterior === undefined) delete process.env.RUN_RLS_INTEGRATION_TESTS;
      else process.env.RUN_RLS_INTEGRATION_TESTS = anterior;
    }
  });

  it("conclui com o que a tarefa pede, guarda o checklist, e a concluída não muda", async () => {
    const tarefa = await criar({ titulo: `${marca} única`, tipo: "unica", data: "2026-11-25", exigeEvidencia: false, exigeResultado: true, instrucoes: ["Exportar", "Enviar"] });
    const [ocorrencia] = doTeste((await lista("eng")).itens).filter((o) => o.tarefaId === tarefa.id);
    await expect(como("eng", () => servico.concluir("engenharia-obras", ocorrencia!.id, {}, undefined, principal("eng")))).rejects.toThrow(RequisicaoInvalida);
    const concluida = await como("colega", () => servico.concluir("engenharia-obras", ocorrencia!.id, { resultado: "Enviado ao cliente", checklist: [0, 1] }, undefined, principal("colega")));
    expect(concluida).toMatchObject({
      situacao: "concluida", coluna: "concluidas",
      conclusao: { resultado: "Enviado ao cliente", por: { nome: `${marca} colega` }, checklist: [{ texto: "Exportar", feito: true }, { texto: "Enviar", feito: true }], automatica: false },
    });
    await expect(tx("eng", (t) => t.ocorrenciaDeTarefa.update({ where: { id: ocorrencia!.id }, data: { resultado: "outro" } }))).rejects.toThrow(/não muda/);
    const eventos = await root.eventLog.findMany({ where: { entityType: "ocorrencia_de_tarefa", entityId: ocorrencia!.id } });
    expect(JSON.stringify(eventos)).not.toMatch(/Enviado ao cliente/);
  });

  it("conclui com evidência: guarda o arquivo na ocorrência, e depois de concluída não aceita mais evidência", async () => {
    const tarefa = await criar({ titulo: `${marca} com evidência`, tipo: "unica", data: "2026-11-25", exigeEvidencia: true, exigeResultado: true, instrucoes: ["Anexar o print"] });
    const [ocorrencia] = doTeste((await lista("eng")).itens).filter((o) => o.tarefaId === tarefa.id);
    const evidencia = { chave: `${marca}/print.png`, nome: "print.png", tamanho: 10, tipo: "image/png" };
    const conferir = () => undefined;
    await como("eng", () => repo.concluir("engenharia-obras", ocorrencia!.id, { resultado: "Conferido", checklist: [0], evidencia }, principal("eng"), AGORA, conferir));
    const { linha } = await como("eng", () => repo.ocorrencia("engenharia-obras", ocorrencia!.id));
    expect(linha.concluidaEm).toEqual(AGORA);
    expect(linha.evidencias).toEqual([expect.objectContaining({ arquivoNome: "print.png", arquivoTipo: "image/png", enviadoPorId: pessoas.get("eng")!.id })]);
    await expect(tx("eng", (t) => t.evidenciaDeTarefa.create({ data: { ocorrenciaId: ocorrencia!.id, arquivoChave: "x", arquivoNome: "x.png", arquivoTamanho: 1, arquivoTipo: "image/png", enviadoPorId: pessoas.get("eng")!.id } }))).rejects.toThrow(/row-level security/);
  });

  describe("conclusão em um clique no Financeiro, com Desfazer", () => {
    const criarFin = (dados: Record<string, unknown>) => como("financeiro", () => servico.criar("financeiro", criarTarefaDoFinanceiroSchema.parse({
      titulo: `fin ${marca}`, empresa: "waze", responsavelId: pessoas.get("fin2")!.id, horarioLimite: "12:00", tipo: "unica", data: "2026-11-25", ...dados,
    }), principal("financeiro")));
    const ocorrenciaDe = async (tarefaId: string) => {
      const { itens } = await como("financeiro", () => servico.listar("financeiro", listarTarefasQuerySchema.parse({ periodo: "todas" }), principal("financeiro")));
      return itens.find((o) => o.tarefaId === tarefaId)!;
    };
    const em = (ms: number) => new TarefasService(repo, {} as never, () => new Date(AGORA.getTime() + ms));
    const reabrir = (id: string, depois: Prisma.OcorrenciaDeTarefaUncheckedUpdateInput = {}) =>
      tx("fin2", (t) => t.ocorrenciaDeTarefa.update({ where: { id }, data: { concluidaEm: null, concluidaPorId: null, ...depois } }));

    it("a tarefa do Financeiro nasce sem pedir nada, e concluir não leva resultado, evidência nem checklist completo", async () => {
      const tarefa = await criarFin({ titulo: `fin ${marca} um clique`, instrucoes: ["Exportar", "Enviar"] });
      expect(tarefa).toMatchObject({ exigeEvidencia: false, exigeResultado: false });
      const o = await ocorrenciaDe(tarefa.id);
      await como("fin2", () => servico.salvarChecklist("financeiro", o.id, [0], principal("fin2")));
      const concluida = await como("fin2", () => servico.concluir("financeiro", o.id, {}, undefined, principal("fin2")));
      expect(concluida).toMatchObject({ situacao: "concluida", conclusao: { resultado: null, evidencias: [], por: { nome: `${marca} fin2` }, checklist: [{ texto: "Exportar", feito: true }, { texto: "Enviar", feito: false }] } });
    });

    it("a tarefa antiga do Financeiro que pedia resultado e evidência também conclui sem nada", async () => {
      const tarefa = await criarFin({ titulo: `fin ${marca} antiga` });
      await semGatilho((t) => t.tarefa.update({ where: { id: tarefa.id }, data: { exigeEvidencia: true, exigeResultado: true } }));
      const o = await ocorrenciaDe(tarefa.id);
      const concluida = await como("fin2", () => servico.concluir("financeiro", o.id, { resultado: "ignorado" }, undefined, principal("fin2")));
      expect(concluida).toMatchObject({ situacao: "concluida", conclusao: { resultado: null, evidencias: [] } });
    });

    it("a Engenharia segue pedindo o que pedia, e o banco só aceita tarefa sem exigência no Financeiro", async () => {
      const tarefa = await criar({ titulo: `${marca} eng exige`, tipo: "unica", data: "2026-11-25", exigeEvidencia: false, exigeResultado: true });
      const [o] = doTeste((await lista("eng")).itens).filter((i) => i.tarefaId === tarefa.id);
      await expect(como("eng", () => servico.concluir("engenharia-obras", o!.id, {}, undefined, principal("eng")))).rejects.toThrow(RequisicaoInvalida);
      await expect(semGatilho((t) => t.tarefa.update({ where: { id: tarefa.id }, data: { exigeResultado: false } }))).rejects.toThrow(/tarefas_exige_algo/);
    });

    it("desfaz logo depois de concluir: volta a aberta, com o mesmo checklist, e registra na auditoria", async () => {
      const tarefa = await criarFin({ titulo: `fin ${marca} desfazer`, instrucoes: ["Exportar", "Enviar"] });
      const o = await ocorrenciaDe(tarefa.id);
      await como("fin2", () => servico.salvarChecklist("financeiro", o.id, [1], principal("fin2")));
      await como("fin2", () => servico.concluir("financeiro", o.id, {}, undefined, principal("fin2")));
      const aberta = await como("fin2", () => em(30_000).desfazerConclusao("financeiro", o.id, principal("fin2")));
      expect(aberta).toMatchObject({ situacao: expect.not.stringMatching(/concluida/), conclusao: null, checklistFeito: [1] });
      const eventos = await root.eventLog.findMany({ where: { entityType: "ocorrencia_de_tarefa", entityId: o.id, eventName: "tarefas.ocorrencia.conclusao_desfeita" } });
      expect(eventos).toHaveLength(1);
      // Reabrir de novo, sem nova conclusão, não é possível; concluir outra vez volta a valer.
      await expect(como("fin2", () => em(40_000).desfazerConclusao("financeiro", o.id, principal("fin2")))).rejects.toThrow(EstadoInvalido);
      await como("fin2", () => servico.concluir("financeiro", o.id, {}, undefined, principal("fin2")));
    });

    it("só quem concluiu ou o gerente desfaz, e só até 2 minutos", async () => {
      const tarefa = await criarFin({ titulo: `fin ${marca} desfazer quem` });
      const o = await ocorrenciaDe(tarefa.id);
      await como("fin2", () => servico.concluir("financeiro", o.id, {}, undefined, principal("fin2")));
      await expect(como("fin3", () => em(10_000).desfazerConclusao("financeiro", o.id, principal("fin3")))).rejects.toThrow(AcessoNegado);
      await expect(como("fin2", () => em(121_000).desfazerConclusao("financeiro", o.id, principal("fin2")))).rejects.toThrow(/tempo/);
      await expect(como("eng", () => em(10_000).desfazerConclusao("engenharia-obras", o.id, principal("eng")))).rejects.toThrow();
      await como("financeiro", () => em(60_000).desfazerConclusao("financeiro", o.id, principal("financeiro")));
    });

    it("o trigger do banco só deixa a transição concluída → aberta; o resto da concluída ou cancelada segue barrado", async () => {
      const tarefa = await criarFin({ titulo: `fin ${marca} trigger`, instrucoes: ["Um"] });
      const o = await ocorrenciaDe(tarefa.id);
      await como("fin2", () => servico.salvarChecklist("financeiro", o.id, [0], principal("fin2")));
      await como("fin2", () => servico.concluir("financeiro", o.id, {}, undefined, principal("fin2")));
      // Mudar a data da conclusão, o checklist ou o resultado: barrado.
      await expect(tx("fin2", (t) => t.ocorrenciaDeTarefa.update({ where: { id: o.id }, data: { concluidaEm: new Date(AGORA.getTime() + 1000) } }))).rejects.toThrow(/não muda/);
      await expect(tx("fin2", (t) => t.ocorrenciaDeTarefa.update({ where: { id: o.id }, data: { checklist: [false] } }))).rejects.toThrow(/não muda/);
      await expect(reabrir(o.id, { resultado: "x" })).rejects.toThrow(/não muda/);
      await expect(reabrir(o.id, { checklist: [false] })).rejects.toThrow(/não muda/);
      // Reabrir sem mexer em mais nada passa, e a aberta volta a concluir.
      await reabrir(o.id);
      const { linha } = await como("fin2", () => repo.ocorrencia("financeiro", o.id));
      expect([linha.concluidaEm, linha.concluidaPorId, linha.checklist]).toEqual([null, null, [true]]);
      await como("fin2", () => servico.concluir("financeiro", o.id, {}, undefined, principal("fin2")));
      // A cancelada não se reabre.
      const cancelada = await criarFin({ titulo: `fin ${marca} cancelada` });
      const oc = await ocorrenciaDe(cancelada.id);
      await semGatilho((t) => t.ocorrenciaDeTarefa.update({ where: { id: oc.id }, data: { canceladaEm: AGORA } }));
      await expect(tx("fin2", (t) => t.ocorrenciaDeTarefa.update({ where: { id: oc.id }, data: { canceladaEm: null } }))).rejects.toThrow(/não muda/);
      // A concluída automaticamente não se reabre.
      const auto = await criarFin({ titulo: `fin ${marca} automatica` });
      const oa = await ocorrenciaDe(auto.id);
      await semGatilho((t) => t.ocorrenciaDeTarefa.update({ where: { id: oa.id }, data: { concluidaEm: AGORA, automatica: true } }));
      await expect(reabrir(oa.id)).rejects.toThrow(/não muda/);
    });
  });

  it("encerra quem criou ou o gerente; as pendentes de hoje em diante saem da lista", async () => {
    const tarefa = await criar({ titulo: `${marca} encerrar`, tipo: "recorrente", regra: { recorrencia: "dia_util" }, inicio: "2026-11-25" }, "colega");
    await expect(como("eng", () => servico.encerrar("engenharia-obras", tarefa.id, "não precisa mais", principal("eng")))).rejects.toThrow(/quem criou/);
    const encerrada = await como("gerente", () => servico.encerrar("engenharia-obras", tarefa.id, "não precisa mais", principal("gerente")));
    expect(encerrada).toMatchObject({ encerrada: { motivo: "não precisa mais", por: { nome: `${marca} gerente` } }, proximas: [] });
    expect(doTeste((await lista("eng", { periodo: "todas" })).itens).filter((o) => o.tarefaId === tarefa.id)).toEqual([]);
    await expect(tx("gerente", (t) => t.tarefa.update({ where: { id: tarefa.id }, data: { titulo: "outro" } }))).rejects.toThrow(/só é encerrada/);
  });

  it("a automática não se conclui pela tela; o sistema conclui a do dia", async () => {
    const tarefa = await criar({ titulo: `${marca} monitoramento`, tipo: "recorrente", regra: { recorrencia: "dia_util" }, inicio: "2026-11-25", exigeEvidencia: true, exigeResultado: false, atalho: "usinas" });
    await semGatilho((t) => t.tarefa.update({ where: { id: tarefa.id }, data: { automacao: "engenharia.monitoramento_do_dia", origem: "do_departamento" } }));
    const [ocorrencia] = doTeste((await lista("eng")).itens).filter((o) => o.tarefaId === tarefa.id);
    expect(ocorrencia).toMatchObject({ automacao: "engenharia.monitoramento_do_dia", atalho: "usinas", acoesPermitidas: [] });
    await expect(como("eng", () => servico.concluir("engenharia-obras", ocorrencia!.id, { resultado: "x" }, undefined, principal("eng")))).rejects.toThrow(/sozinha/);
    expect(await como("eng", () => servico.concluirAutomatica("engenharia-obras", "engenharia.monitoramento_do_dia", "2026-11-25", principal("eng")))).toBe(1);
    const depois = doTeste((await lista("eng")).itens).find((o) => o.id === ocorrencia!.id);
    expect(depois).toMatchObject({ situacao: "concluida", conclusao: { automatica: true } });
  });

  it("filtra por empresa (com as das duas), responsável ou substituto, e categoria", async () => {
    await criar({ titulo: `${marca} plugga`, tipo: "unica", data: "2026-11-26", empresa: "plugga", categoria: "CCEE" });
    await criar({ titulo: `${marca} ambas`, tipo: "unica", data: "2026-11-26", empresa: "ambas", substitutoId: pessoas.get("colega")!.id });
    const plugga = doTeste((await lista("eng", { periodo: "semana", empresa: "plugga" })).itens).map((o) => o.titulo);
    expect(plugga).toEqual(expect.arrayContaining([`${marca} plugga`, `${marca} ambas`]));
    expect(plugga).not.toContain(`${marca} diária`);
    expect(doTeste((await lista("eng", { periodo: "semana", responsavelId: pessoas.get("colega")!.id })).itens).map((o) => o.titulo)).toContain(`${marca} ambas`);
    expect(doTeste((await lista("eng", { periodo: "semana", categoria: "ccee" })).itens).map((o) => o.titulo)).toEqual([`${marca} plugga`]);
    const opcoes = await como("eng", () => servico.opcoes("engenharia-obras", principal("eng")));
    expect(opcoes.categorias).toContain("CCEE");
    expect(opcoes.pessoas.map((p) => p.nome)).toEqual(expect.arrayContaining([`${marca} eng`, `${marca} colega`, `${marca} gerente`]));
    expect(opcoes.pessoas.map((p) => p.nome)).not.toContain(`${marca} financeiro`);
  });

  it("RLS: outro departamento não vê nem cria; ninguém apaga; responsável precisa ser do departamento", async () => {
    expect(await tx("financeiro", (t) => t.tarefa.count({ where: { titulo: { startsWith: marca } } }))).toBe(0);
    expect(await tx("financeiro", (t) => t.ocorrenciaDeTarefa.count({ where: { tarefa: { titulo: { startsWith: marca } } } }))).toBe(0);
    const fin = pessoas.get("financeiro")!.id;
    await expect(tx("financeiro", (t) => t.tarefa.create({ data: {
      departamento: "engenharia-obras", titulo: `${marca} intrusa`, empresa: "waze", responsavelId: fin, tipo: "unica", dia: AGORA, horarioLimite: "12:00", exigeEvidencia: true, exigeResultado: false, criadoPorId: fin,
    } }))).rejects.toThrow(/row-level security/);
    await expect(tx("eng", (t) => t.tarefa.deleteMany({ where: { titulo: { startsWith: marca } } }))).rejects.toThrow(/permission denied/);
    await expect(tx("eng", (t) => t.ocorrenciaDeTarefa.deleteMany({ where: { tarefa: { titulo: { startsWith: marca } } } }))).rejects.toThrow(/permission denied/);
    await expect(criar({ titulo: `${marca} de fora`, tipo: "unica", data: "2026-11-26", responsavelId: fin })).rejects.toThrow(RequisicaoInvalida);
    await expect(criar({ titulo: `${marca} passado`, tipo: "unica", data: "2026-11-24" })).rejects.toThrow(RequisicaoInvalida);
  });

  // O Dashboard soma o mesmo "do dia" que a tela mostra em "Equipe hoje: N de M": só as ocorrências de hoje.
  it("o progresso de hoje não conta as atrasadas, abertas ou concluídas hoje", async () => {
    const nova = (nome: string) => criar({ titulo: `${marca} dia ${nome}`, tipo: "unica", data: "2026-11-25" });
    const concluirDe = async (tarefaId: string) => {
      const [o] = (await lista("eng", { periodo: "todas" })).itens.filter((i) => i.tarefaId === tarefaId);
      await como("eng", () => servico.concluir("engenharia-obras", o!.id, { resultado: "feito" }, undefined, principal("eng")));
    };
    const contar = () => como("eng", () => servico.contarDoDia("engenharia-obras", principal("eng")));
    const velhaAberta = await nova("velha aberta");
    const velhaFeita = await nova("velha feita");
    const hojeAberta = await nova("hoje aberta");
    const hojeFeita = await nova("hoje feita");
    const antes = await contar();
    const ontem = new Date("2026-11-24T04:00:00Z");
    await semGatilho(async (t) => {
      for (const { id } of [velhaAberta, velhaFeita]) {
        await t.tarefa.update({ where: { id }, data: { dia: ontem } });
        await t.ocorrenciaDeTarefa.updateMany({ where: { tarefaId: id }, data: { dia: ontem, prazoEm: new Date("2026-11-24T16:00:00Z") } });
      }
    });
    await concluirDe(velhaFeita.id);
    await concluirDe(hojeFeita.id);

    const depois = await contar();
    const equipeHoje = (await lista("eng")).itens.filter((o) => o.dia === "2026-11-25");
    expect(equipeHoje.map((o) => o.tarefaId)).toContain(hojeAberta.id);
    expect(depois).toMatchObject({
      totalDeHoje: equipeHoje.length,
      concluidasHoje: equipeHoje.filter((o) => o.situacao === "concluida").length,
    });
    // As duas que viraram de ontem saem do total; só a ainda aberta entra nas atrasadas.
    expect(depois.totalDeHoje).toBe(antes.totalDeHoje - 2);
    expect(depois.atrasadas).toBe(antes.atrasadas + 1);
    expect(depois.concluidasHoje).toBe(antes.concluidasHoje + 1);
  });

  // Por volume, sem medir tempo: a permissão por departamento avaliada por linha seria uma execução por registro.
  it("ler muitas tarefas não executa a permissão do departamento uma vez por linha", async () => {
    const VOLUME = 200;
    const ids = Array.from({ length: VOLUME }, () => randomUUID());
    const eng = pessoas.get("eng")!.id;
    await root.tarefa.createMany({ data: ids.map((id) => ({
      id, departamento: "engenharia-obras", titulo: `${marca} volume`, empresa: "waze" as const, responsavelId: eng, tipo: "unica" as const,
      dia: AGORA, horarioLimite: "12:00", exigeEvidencia: false, exigeResultado: true, criadoPorId: eng,
    })) });
    await root.ocorrenciaDeTarefa.createMany({ data: ids.map((tarefaId) => ({ tarefaId, dia: AGORA, prazoEm: AGORA })) });
    const funcoes = ["no_departamento(text)", "departamentos_da_pessoa()", "plataforma()"];
    // track_functions só o superusuário liga; vale para esta transação.
    await root.$transaction(async (t) => {
      await t.$executeRawUnsafe("SET LOCAL track_functions = 'all'");
      await t.$executeRawUnsafe(`SET LOCAL ROLE "${login}"`);
      await t.$executeRaw`SELECT set_config('plugga.session_hash', ${pessoas.get("eng")!.hash}, true)`;
      const executadas = async () => (await t.$queryRaw<{ total: number }[]>`SELECT coalesce(sum(pg_stat_get_xact_function_calls(to_regprocedure('plugga_security.' || f))), 0)::int AS total FROM unnest(${funcoes}::text[]) f`)[0]!.total;
      const antes = await executadas();
      expect(await t.tarefa.findMany({ where: { id: { in: ids } } })).toHaveLength(VOLUME);
      expect(await t.ocorrenciaDeTarefa.count({ where: { tarefaId: { in: ids } } })).toBe(VOLUME);
      const total = (await executadas()) - antes;
      expect(total).toBeGreaterThan(0);
      expect(total).toBeLessThan(20);
    }, { timeout: PRAZO });
  });
});
