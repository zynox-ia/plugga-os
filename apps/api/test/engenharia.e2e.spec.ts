import type { INestApplication } from "@nestjs/common";
import { Test } from "@nestjs/testing";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { AppModule } from "../src/app.module";
import { EngenhariaService } from "../src/engenharia/engenharia.service";

const ID = "00000000-0000-4000-8000-000000000901";
const TECNICO = "00000000-0000-4000-8000-000000000902";

/** Serviço dublê: o teste cobre portão, rotas, acesso e validação; as regras têm testes próprios. */
const servico = {
  listar: vi.fn().mockResolvedValue({ itens: [], total: 0 }),
  quadro: vi.fn().mockResolvedValue({ colunas: [] }),
  opcoes: vi.fn().mockResolvedValue({ tecnicos: [] }),
  buscarClientes: vi.fn().mockResolvedValue({ itens: [] }),
  obter: vi.fn().mockResolvedValue({ id: ID }),
  criar: vi.fn().mockResolvedValue({ id: ID }),
  editar: vi.fn().mockResolvedValue({ id: ID }),
  executarAcao: vi.fn().mockResolvedValue({ id: ID }),
  enviarFoto: vi.fn().mockResolvedValue({ id: ID }),
  registrarChecklistVisita: vi.fn().mockResolvedValue({ id: ID }),
  registrarAssinaturaVisita: vi.fn().mockResolvedValue({ id: ID }),
  concluirVisitaSolar: vi.fn().mockResolvedValue({ id: ID }),
  colherTermo: vi.fn().mockResolvedValue({ id: ID }),
  anexarTermoAssinado: vi.fn().mockResolvedValue({ id: ID }),
  pedirMaterial: vi.fn().mockResolvedValue({ id: ID }),
  visaoGeral: vi.fn().mockResolvedValue({ metricas: {} }),
  agenda: vi.fn().mockResolvedValue({ linhas: [] }),
  configuracoes: vi.fn().mockResolvedValue({ tipos: [] }),
  editarTipo: vi.fn().mockResolvedValue({ tipos: [] }),
};

describe("ordens de serviço da Engenharia (e2e)", () => {
  let app: INestApplication;
  const http = () => request(app.getHttpServer());
  const como = (departamentos: string) => (r: request.Test) => r.set("x-dev-principal", "00000000-0000-4000-8000-000000000001").set("x-dev-departamentos", departamentos);
  const engenharia = como("engenharia-obras:membro");

  beforeAll(async () => {
    const modulo = await Test.createTestingModule({ imports: [AppModule] }).overrideProvider(EngenhariaService).useValue(servico).compile();
    app = modulo.createNestApplication();
    await app.init();
  });

  afterAll(async () => {
    await app.close();
  });

  it("exige autenticação e entra só quem é da Engenharia (ou da plataforma)", async () => {
    await http().get("/engenharia/ordens-de-servico").expect(401);
    await engenharia(http().get("/engenharia/ordens-de-servico")).expect(200);
    await http().get("/engenharia/ordens-de-servico/quadro").set("x-dev-principal", "00000000-0000-4000-8000-000000000002").set("x-dev-plataforma", "admin").expect(200);
    for (const departamento of ["crm:gerente", "suprimentos:gerente", "financeiro:gerente"]) {
      await como(departamento)(http().get("/engenharia/ordens-de-servico")).expect(403);
    }
  });

  it("protege a vistoria e valida checklist, resultado e papel da assinatura", async () => {
    const base = `/engenharia/ordens-de-servico/${ID}`;
    const checklist = { estrutura: "Telhado", area: "260 m²", padraoEntrada: "Conferido", sombreamento: "Sem restrições" };
    await como("crm:membro")(http().post(`${base}/checklist-visita`)).send(checklist).expect(403);
    await engenharia(http().post(`${base}/checklist-visita`)).send({ ...checklist, area: "" }).expect(400);
    await engenharia(http().post(`${base}/checklist-visita`)).send(checklist).expect(200);
    expect(servico.registrarChecklistVisita).toHaveBeenCalledWith(ID, checklist, expect.anything());
    await engenharia(http().post(`${base}/conclusao-visita`)).send({ resultado: "escopo_alterado", alteracao: "Kit" }).expect(400);
    await engenharia(http().post(`${base}/conclusao-visita`)).send({ resultado: "escopo_confirmado" }).expect(200);
    expect(servico.concluirVisitaSolar).toHaveBeenCalledWith(ID, { resultado: "escopo_confirmado" }, expect.anything());
    await engenharia(http().post(`${base}/assinaturas-visita/invalido`)).expect(400);
    await como("crm:membro")(http().post(`${base}/conclusao-visita`)).send({ resultado: "escopo_confirmado" }).expect(403);
  });

  it("a Visão geral é de quem é da Engenharia, com qualquer tela, e filtra por empresa", async () => {
    await http().get("/engenharia/visao-geral").expect(401);
    await como("engenharia-obras:membro")(http().get("/engenharia/visao-geral?empresa=waze")).expect(200);
    expect(servico.visaoGeral).toHaveBeenLastCalledWith({ empresa: "waze" }, expect.anything());
    await como("engenharia-obras:membro")(http().get("/engenharia/visao-geral?empresa=outra")).expect(400);
    await como("crm:gerente")(http().get("/engenharia/visao-geral")).expect(403);
  });

  it("a agenda valida a semana, a empresa e o técnico antes do serviço (PLU-346)", async () => {
    await engenharia(http().get("/engenharia/agenda?semana=2026-11-25&empresa=waze")).expect(200);
    expect(servico.agenda).toHaveBeenLastCalledWith({ semana: "2026-11-25", empresa: "waze" }, expect.anything());
    await engenharia(http().get("/engenharia/agenda?semana=25/11/2026")).expect(400);
    await engenharia(http().get("/engenharia/agenda?tecnicoId=x")).expect(400);
    await como("crm:gerente")(http().get("/engenharia/agenda")).expect(403);
  });

  it("as Configurações validam o tipo e o prazo antes do serviço", async () => {
    await engenharia(http().get("/engenharia/configuracoes")).expect(200);
    await engenharia(http().put("/engenharia/configuracoes/tipos/inventado")).send({ prazoPadraoDiasUteis: 2, agendadorId: null }).expect(400);
    await engenharia(http().put("/engenharia/configuracoes/tipos/limpeza")).send({ prazoPadraoDiasUteis: 31, agendadorId: null }).expect(400);
    await engenharia(http().put("/engenharia/configuracoes/tipos/limpeza")).send({ prazoPadraoDiasUteis: 2 }).expect(400);
    expect(servico.editarTipo).not.toHaveBeenCalled();
    await engenharia(http().put("/engenharia/configuracoes/tipos/limpeza")).send({ prazoPadraoDiasUteis: 2, agendadorId: null }).expect(200);
    expect(servico.editarTipo).toHaveBeenCalledWith("limpeza", { prazoPadraoDiasUteis: 2, agendadorId: null }, expect.anything());
  });

  it("valida filtros, criação e ações antes do serviço", async () => {
    servico.criar.mockClear();
    servico.executarAcao.mockClear();
    await engenharia(http().get("/engenharia/ordens-de-servico?situacao=fechada")).expect(400);
    await engenharia(http().get("/engenharia/ordens-de-servico/quadro?situacao=aberta")).expect(400);
    await engenharia(http().get("/engenharia/ordens-de-servico/clientes?busca=a")).expect(400);
    await engenharia(http().post("/engenharia/ordens-de-servico")).send({ empresa: "waze", tipo: "manutencao", descricao: "x", prazo: "2026-12-01" }).expect(400);
    expect(servico.criar).not.toHaveBeenCalled();
    await engenharia(http().post("/engenharia/ordens-de-servico")).send({ empresa: "waze", tipo: "manutencao", clienteId: ID, descricao: "Inversor", prazo: "2026-12-01" }).expect(201);
    expect(servico.criar).toHaveBeenCalledWith(expect.objectContaining({ prioridade: "normal", origem: "manual" }), expect.anything());

    await engenharia(http().post(`/engenharia/ordens-de-servico/${ID}/acoes`)).send({ acao: "agendar", tecnicoId: TECNICO, data: "2026-12-01" }).expect(400);
    await engenharia(http().post(`/engenharia/ordens-de-servico/${ID}/acoes`)).send({ acao: "agendar", tecnicoId: TECNICO, data: "2026-12-01", horario: "25:00" }).expect(400);
    await engenharia(http().post(`/engenharia/ordens-de-servico/${ID}/acoes`)).send({ acao: "adiar", novaData: "2026-12-01" }).expect(400);
    await engenharia(http().post(`/engenharia/ordens-de-servico/${ID}/acoes`)).send({ acao: "cancelar" }).expect(400);
    expect(servico.executarAcao).not.toHaveBeenCalled();
    await engenharia(http().post(`/engenharia/ordens-de-servico/${ID}/acoes`)).send({ acao: "agendar", tecnicoId: TECNICO, data: "2026-12-01", horario: "09:00" }).expect(200);
    await engenharia(http().post("/engenharia/ordens-de-servico/nao-e-uuid/acoes")).send({ acao: "cancelar", motivo: "x" }).expect(400);
  });

  it("termo e pedido de material são validados antes do serviço", async () => {
    servico.colherTermo.mockClear();
    servico.pedirMaterial.mockClear();
    await engenharia(http().post(`/engenharia/ordens-de-servico/${ID}/termo`)).field("modo", "pdf_externo").field("nome", "Maria Cliente").field("documento", "12345678901").expect(400);
    await engenharia(http().post(`/engenharia/ordens-de-servico/${ID}/termo`)).field("modo", "nome_digitado").field("nome", "Maria Cliente").expect(400);
    expect(servico.colherTermo).not.toHaveBeenCalled();
    await engenharia(http().post(`/engenharia/ordens-de-servico/${ID}/termo`)).field("modo", "nome_digitado").field("nome", "Maria Cliente").field("documento", "12345678901").expect(201);

    await engenharia(http().post(`/engenharia/ordens-de-servico/${ID}/pedidos-de-material`)).send({ prazoEntregaDesejado: "2026-12-01", itens: [] }).expect(400);
    expect(servico.pedirMaterial).not.toHaveBeenCalled();
    await engenharia(http().post(`/engenharia/ordens-de-servico/${ID}/pedidos-de-material`)).send({ prazoEntregaDesejado: "2026-12-01", itens: [{ descricao: "Cabo", quantidade: "10" }] }).expect(201);
  });
});
