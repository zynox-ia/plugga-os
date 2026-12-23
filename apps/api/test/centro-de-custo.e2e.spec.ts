import type { INestApplication } from "@nestjs/common";
import { Test } from "@nestjs/testing";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { AppModule } from "../src/app.module";
import { NaoEncontrado } from "../src/common/errors/dominio";
import { CentroDeCustoService } from "../src/financeiro/centro-de-custo.service";
import { RELOGIO_DO_FINANCEIRO } from "../src/financeiro/relogio-do-financeiro";

const P1 = "00000000-0000-4000-8000-000000000a01";
const P2 = "00000000-0000-4000-8000-000000000a02";
const FORA = "00000000-0000-4000-8000-000000000aff";
const CLIENTE = "00000000-0000-4000-8000-000000000c01";
const L1 = "00000000-0000-4000-8000-000000000b01";
const L2 = "00000000-0000-4000-8000-000000000b02";
const AGORA = new Date("2037-04-02T14:00:00Z");

const resumo = { recebido: "1000.00", aReceber: "0.00", pago: "300.00", aPagar: "0.00", material: "0.00", gasto: "300.00", resultado: "700.00", resultadoPrevisto: "700.00", comprometido: "300.00", orcamentoConsumido: null };
const projeto = (id: string, nome: string) => ({
  id, nome, empresa: "plugga", cliente: { id: CLIENTE, nome: "Cliente" }, classe: "fisico", tipo: "Energia solar", situacao: "em_andamento", responsavel: null, inicio: null, orcamento: null, resumo,
  contagens: { entradas: 1, saidas: 1, material: 0, compras: 0 },
});
const entrada = (id: string, codigo: string) => ({ id, codigo, descricao: "Parcela", vencimento: "2037-03-20", recebidaEm: null, situacao: "a_receber", valor: "300.00", cobrado: "300.00", observacao: null });
const saida = (id: string, codigo: string) => ({
  id, codigo, descricao: "Cabos", favorecido: "Fornecedor", grupo: "material", categoria: null, vencimento: "2037-03-20", pagaEm: null, situacao: "a_pagar", valor: "80.00", origem: { tipo: "avulsa" }, observacao: null,
});

/** O serviço da lista e da ficha, dublê: a leitura e o acesso têm a integração própria. A exportação e o PDF são os de verdade. */
const servico = {
  listar: vi.fn().mockResolvedValue({ itens: [], total: 0 }),
  projetosDoFiltro: vi.fn().mockResolvedValue({ projetos: [projeto(P1, "Usina Ação"), projeto(P2, "Outro projeto")], clientes: [] }),
  obter: vi.fn(async (id: string) => {
    if (id !== P1) throw new NaoEncontrado("Projeto não encontrado.");
    return { hoje: "2037-04-02", projeto: { ...projeto(P1, "Usina Ação"), ativo: true, entradas: [entrada(L1, "CR-0001")], saidas: [saida(L2, "CP-0001")], material: [], compras: [] } };
  }),
  vencimentosDoCliente: vi.fn().mockResolvedValue({ itens: [] }),
};

describe("Centro de custo: vencimentos do cliente e exportação (e2e)", () => {
  let app: INestApplication;
  const como = (departamentos: string) => (r: request.Test) => r.set("x-dev-principal", "00000000-0000-4000-8000-000000000001").set("x-dev-departamentos", departamentos);
  /** O administrador da plataforma alcança todas as telas; o acesso por tela é do teste do guard e da integração. */
  const financeiro = (r: request.Test) => r.set("x-dev-principal", "00000000-0000-4000-8000-000000000002").set("x-dev-plataforma", "admin");
  const http = () => request(app.getHttpServer());
  /** Entrega o corpo do arquivo como Buffer (o supertest só faz isso com `parse`). */
  const baixar = (r: request.Test) => r.buffer(true).parse((res, fim) => {
    const partes: Buffer[] = [];
    res.on("data", (parte: Buffer) => partes.push(parte));
    res.on("end", () => fim(null, Buffer.concat(partes)));
  });

  beforeAll(async () => {
    const modulo = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(CentroDeCustoService).useValue(servico)
      .overrideProvider(RELOGIO_DO_FINANCEIRO).useValue(() => AGORA)
      .compile();
    app = modulo.createNestApplication();
    await app.init();
  });

  afterAll(async () => {
    await app.close();
  });

  it("sem sessão é 401; quem é de outro departamento leva 403 nas três rotas novas", async () => {
    await http().get(`/financeiro/centro-de-custo/clientes/${CLIENTE}/vencimentos`).expect(401);
    await http().post("/financeiro/centro-de-custo/exportar").send({ ids: [P1] }).expect(401);
    servico.projetosDoFiltro.mockClear();
    for (const d of ["crm:membro", "suprimentos:gerente", "engenharia-obras:gerente"]) {
      await como(d)(http().get(`/financeiro/centro-de-custo/clientes/${CLIENTE}/vencimentos`)).expect(403);
      await como(d)(http().post("/financeiro/centro-de-custo/exportar")).send({ ids: [P1], formato: "pdf" }).expect(403);
      await como(d)(http().post(`/financeiro/centro-de-custo/${P1}/exportar-contas`)).send({ aba: "saidas", ids: [L2], formato: "csv" }).expect(403);
    }
    expect(servico.projetosDoFiltro).not.toHaveBeenCalled();
  });

  it("vencimentos do cliente: o id tem de ser um uuid", async () => {
    await financeiro(http().get("/financeiro/centro-de-custo/clientes/nao-e-uuid/vencimentos")).expect(400);
    const r = await financeiro(http().get(`/financeiro/centro-de-custo/clientes/${CLIENTE}/vencimentos`)).expect(200);
    expect(r.body).toEqual({ itens: [] });
    expect(servico.vencimentosDoCliente).toHaveBeenCalledWith(CLIENTE);
  });

  it("exportar o resumo em CSV: anexo, UTF-8 com BOM, só os projetos que a pessoa enxerga, na ordem pedida, e id repetido conta uma vez", async () => {
    const r = await baixar(financeiro(http().post("/financeiro/centro-de-custo/exportar")).send({ ids: [P2, FORA, P1, P2], formato: "csv" })).expect(200);
    expect(r.headers["content-type"]).toBe("text/csv; charset=utf-8");
    expect(r.headers["content-disposition"]).toContain("attachment; filename=\"centro-de-custo_resumo-dos-projetos_2037-04-02.csv\"");
    expect(r.headers["cache-control"]).toBe("no-store");
    const texto = (r.body as Buffer).toString("utf8");
    expect(texto.startsWith("\uFEFFProjeto;Cliente;")).toBe(true);
    const linhas = texto.slice(1).split("\r\n").filter(Boolean);
    expect(linhas).toHaveLength(3);
    expect(linhas[1]?.startsWith("Outro projeto;")).toBe(true);
    expect(linhas[2]?.startsWith("Usina Ação;")).toBe(true);
    expect(linhas[2]).toContain(";1000,00;0,00;300,00;0,00;700,00;700,00;");
  });

  it("exportar o resumo em PDF é o padrão; nenhum id visível é 404; corpo fora do contrato é 400", async () => {
    const r = await baixar(financeiro(http().post("/financeiro/centro-de-custo/exportar")).send({ ids: [P1] })).expect(200);
    expect(r.headers["content-type"]).toBe("application/pdf");
    expect(r.headers["content-disposition"]).toContain(".pdf\"");
    expect((r.body as Buffer).subarray(0, 5).toString()).toBe("%PDF-");
    await financeiro(http().post("/financeiro/centro-de-custo/exportar")).send({ ids: [FORA] }).expect(404);
    await financeiro(http().post("/financeiro/centro-de-custo/exportar")).send({ ids: [] }).expect(400);
    await financeiro(http().post("/financeiro/centro-de-custo/exportar")).send({ ids: ["x"] }).expect(400);
    await financeiro(http().post("/financeiro/centro-de-custo/exportar")).send({ ids: [P1], formato: "xlsx" }).expect(400);
    await financeiro(http().post("/financeiro/centro-de-custo/exportar")).send({ ids: [P1], extra: 1 }).expect(400);
  });

  it("exportar contas: a aba escolhe o lado, o nome do arquivo leva o projeto e a aba, e o id de outro lado ou de outro projeto não entra", async () => {
    const saidas = await baixar(financeiro(http().post(`/financeiro/centro-de-custo/${P1}/exportar-contas`)).send({ aba: "saidas", ids: [L2, L1], formato: "csv" })).expect(200);
    expect(saidas.headers["content-disposition"]).toContain("filename=\"centro-de-custo_usina-acao_saidas_2037-04-02.csv\"");
    const linhas = (saidas.body as Buffer).toString("utf8").slice(1).split("\r\n").filter(Boolean);
    expect(linhas).toHaveLength(2);
    expect(linhas[1]).toContain("CP-0001");
    expect(linhas.join("\n")).not.toContain("CR-0001");
    const entradas = await baixar(financeiro(http().post(`/financeiro/centro-de-custo/${P1}/exportar-contas`)).send({ aba: "entradas", ids: [L1], formato: "pdf" })).expect(200);
    expect((entradas.body as Buffer).subarray(0, 5).toString()).toBe("%PDF-");
    await financeiro(http().post(`/financeiro/centro-de-custo/${P1}/exportar-contas`)).send({ aba: "entradas", ids: [L2], formato: "csv" }).expect(404);
    await financeiro(http().post(`/financeiro/centro-de-custo/${P2}/exportar-contas`)).send({ aba: "saidas", ids: [L2], formato: "csv" }).expect(404);
    await financeiro(http().post(`/financeiro/centro-de-custo/${P1}/exportar-contas`)).send({ aba: "material", ids: [L2], formato: "csv" }).expect(400);
    await financeiro(http().post("/financeiro/centro-de-custo/nao-e-uuid/exportar-contas")).send({ aba: "saidas", ids: [L2] }).expect(400);
  });
});
