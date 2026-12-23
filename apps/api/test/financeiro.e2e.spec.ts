import type { INestApplication } from "@nestjs/common";
import { Test } from "@nestjs/testing";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { AppModule } from "../src/app.module";
import { Conflito } from "../src/common/errors/dominio";
import { FinanceiroService } from "../src/financeiro/financeiro.service";
import { PrismaCadastrosDoFinanceiroRepository } from "../src/financeiro/prisma-cadastros-do-financeiro.repository";

const ID = "00000000-0000-4000-8000-000000000901";

/** Serviço dublê: o teste cobre rotas, acesso e validação de entrada; regras e persistência têm testes próprios. */
const servico = {
  listar: vi.fn().mockResolvedValue({ itens: [], total: 0 }),
  quadro: vi.fn().mockResolvedValue({ colunas: [] }),
  resumo: vi.fn().mockResolvedValue({ resumo: {} }),
  obter: vi.fn().mockResolvedValue({ id: ID }),
  opcoes: vi.fn().mockResolvedValue({ categorias: [] }),
  criarContaAPagar: vi.fn().mockResolvedValue({ id: ID }),
  editar: vi.fn().mockResolvedValue({ id: ID }),
  executarAcao: vi.fn().mockResolvedValue({ id: ID }),
  executarEmLote: vi.fn().mockResolvedValue({ resultados: [], passaram: 0, falharam: 0 }),
  enviarAnexo: vi.fn().mockResolvedValue({ id: ID }),
  criarCobranca: vi.fn().mockResolvedValue({ id: ID }),
  buscarClientes: vi.fn().mockResolvedValue({ itens: [] }),
  sugestaoDeCobranca: vi.fn().mockResolvedValue({ valor: null, competencia: null, codigo: null }),
  prepararZipDeComprovantes: vi.fn().mockResolvedValue({ arquivos: 0, escrever: async (d: NodeJS.WritableStream) => { d.write(Buffer.from([0x50, 0x4b, 0x05, 0x06])); } }),
  prepararZipDosComprovantesDosIds: vi.fn().mockResolvedValue({ arquivos: 0, escrever: async (d: NodeJS.WritableStream) => { d.write(Buffer.from([0x50, 0x4b, 0x05, 0x06])); } }),
  baixarAnexo: vi.fn(),
  cobrancasDoCliente: vi.fn().mockResolvedValue({ emAberto: { valor: "0.00", quantidade: 0 }, vencidas: { valor: "0.00", quantidade: 0 } }),
};


/** Os cadastros (S3b), dublê: o RLS e as regras têm a integração própria. */
const cadastros = {
  criarCategoria: vi.fn().mockResolvedValue({ id: ID }),
  editarCategoria: vi.fn().mockResolvedValue({ id: ID }),
  criarConta: vi.fn().mockResolvedValue({ id: ID }),
  editarConta: vi.fn().mockResolvedValue({ id: ID }),
  salvarGrupos: vi.fn().mockResolvedValue([]),
  conferirImportacao: vi.fn().mockResolvedValue({ linhas: [] }),
  importarCategorias: vi.fn().mockResolvedValue({ criadas: 1 }),
};
const CATEGORIA = { empresa: "waze", codigo: "2.01.07", nome: "Fretes", tipo: "despesa", natureza: "servico", grupoNome: "Despesas operacionais" };

const CONTA = {
  empresa: "plugga", fornecedorId: ID, categoriaId: ID, contaCorrenteId: ID,
  descricao: "Honorários", valor: "3800.00", vencimento: "2026-11-28", forma: "boleto",
};

describe("financeiro API (e2e)", () => {
  let app: INestApplication;
  const como = (departamentos: string) => (r: request.Test) => r.set("x-dev-principal", "00000000-0000-4000-8000-000000000001").set("x-dev-departamentos", departamentos);
  const financeiro = como("financeiro:membro");
  const http = () => request(app.getHttpServer());

  beforeAll(async () => {
    const modulo = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(FinanceiroService).useValue(servico)
      .overrideProvider(PrismaCadastrosDoFinanceiroRepository).useValue(cadastros)
      .compile();
    app = modulo.createNestApplication();
    await app.init();
  });

  afterAll(async () => {
    await app.close();
  });

  it("exige autenticação", async () => {
    await http().get("/financeiro/lancamentos").expect(401);
  });

  it("Financeiro e plataforma entram; Suprimentos e CRM não", async () => {
    await financeiro(http().get("/financeiro/lancamentos")).expect(200);
    await financeiro(http().get("/financeiro/lancamentos/quadro")).expect(200);
    await financeiro(http().get("/financeiro/lancamentos/resumo?empresa=waze")).expect(200);
    await financeiro(http().get("/financeiro/lancamentos/resumo?situacao=pagar")).expect(400);
    await financeiro(http().get("/financeiro/opcoes")).expect(200);
    await http().get("/financeiro/lancamentos").set("x-dev-principal", "00000000-0000-4000-8000-000000000002").set("x-dev-plataforma", "admin").expect(200);
    for (const d of ["suprimentos:gerente", "crm:membro"]) {
      await como(d)(http().get("/financeiro/lancamentos")).expect(403);
    }
  });

  it("filtros com os ids do protótipo; situação desconhecida e campo fora do contrato são 400", async () => {
    servico.listar.mockClear();
    await financeiro(http().get("/financeiro/lancamentos?situacao=pagar-vencido&empresa=waze&vencimento=7&busca=CP-0412")).expect(200);
    expect(servico.listar.mock.calls[0]?.[0]).toMatchObject({ tipo: "todos", situacao: "pagar-vencido", empresa: "waze", vencimento: "7" });
    await financeiro(http().get("/financeiro/lancamentos?situacao=pagas")).expect(400);
    // O quadro não aceita situação: as colunas já são a situação.
    await financeiro(http().get("/financeiro/lancamentos/quadro?situacao=pagar")).expect(400);
  });

  it("lista: status, filtros avançados, ordenação e paginação chegam ao serviço já validados e com os padrões", async () => {
    servico.listar.mockClear();
    await financeiro(http().get(`/financeiro/lancamentos?status=aberto&categoriaId=${ID}&projetoId=${ID}&contaCorrenteId=${ID}&responsavelId=${ID}&venceDe=2026-11-01&venceAte=2026-11-30&ordem=valor&direcao=desc&pagina=2&tamanho=10`)).expect(200);
    expect(servico.listar.mock.calls[0]?.[0]).toMatchObject({
      status: "aberto", categoriaId: ID, projetoId: ID, contaCorrenteId: ID, responsavelId: ID, venceDe: "2026-11-01", venceAte: "2026-11-30", ordem: "valor", direcao: "desc", pagina: 2, tamanho: 10,
    });
    // Sem nada disso, vale o de sempre: sem ordem, sem tamanho (a lista inteira até o teto), direção crescente, primeira página.
    await financeiro(http().get("/financeiro/lancamentos")).expect(200);
    const padrao = servico.listar.mock.calls[1]?.[0];
    expect(padrao).toMatchObject({ direcao: "asc", pagina: 1 });
    expect(padrao).not.toHaveProperty("ordem");
    expect(padrao).not.toHaveProperty("tamanho");
    for (const status of ["aberto", "para_aprovar", "atraso", "pagos", "cancelados", "todos"]) await financeiro(http().get(`/financeiro/lancamentos?status=${status}`)).expect(200);
  });

  it("lista: status e situação juntos, status ou ordem desconhecidos, página e tamanho fora do limite, id e período inválidos são 400", async () => {
    servico.listar.mockClear();
    for (const consulta of [
      "status=aberto&situacao=pagar",
      "status=abertos",
      "ordem=cliente",
      "direcao=cima",
      "pagina=0",
      "tamanho=0",
      "tamanho=51",
      "pagina=abc",
      "categoriaId=nao-e-uuid",
      "responsavelId=1",
      "venceDe=2026-02-31",
      "venceDe=2026-12-01&venceAte=2026-11-01",
      "status=cancelados&venceDe=2026-11-01",
    ]) await financeiro(http().get(`/financeiro/lancamentos?${consulta}`)).expect(400);
    expect(servico.listar).not.toHaveBeenCalled();
  });

  it("quadro: aceita os filtros avançados, mas não o status nem a situação", async () => {
    servico.quadro.mockClear();
    await financeiro(http().get(`/financeiro/lancamentos/quadro?categoriaId=${ID}&projetoId=${ID}&contaCorrenteId=${ID}&responsavelId=${ID}&venceDe=2026-11-01&venceAte=2026-11-30&empresa=plugga`)).expect(200);
    expect(servico.quadro.mock.calls[0]?.[0]).toMatchObject({ categoriaId: ID, venceDe: "2026-11-01", empresa: "plugga" });
    await financeiro(http().get("/financeiro/lancamentos/quadro?status=aberto")).expect(400);
    await financeiro(http().get("/financeiro/lancamentos/quadro?ordem=valor")).expect(400);
    await financeiro(http().get("/financeiro/lancamentos/quadro?tamanho=10")).expect(400);
  });

  it("nova conta a pagar: valida antes do serviço", async () => {
    servico.criarContaAPagar.mockClear();
    await financeiro(http().post("/financeiro/lancamentos")).send({ ...CONTA, valor: "0" }).expect(400);
    await financeiro(http().post("/financeiro/lancamentos")).send({ ...CONTA, vencimento: "2026-02-31" }).expect(400);
    await financeiro(http().post("/financeiro/lancamentos")).send({ ...CONTA, etapa: "aprovada" }).expect(400);
    expect(servico.criarContaAPagar).not.toHaveBeenCalled();
    await financeiro(http().post("/financeiro/lancamentos")).send(CONTA).expect(201);
    // Sem categoria (CC14) também entra: a conta é classificada depois.
    const semCategoria: Partial<typeof CONTA> = { ...CONTA };
    delete semCategoria.categoriaId;
    await financeiro(http().post("/financeiro/lancamentos")).send(semCategoria).expect(201);
    expect(servico.criarContaAPagar.mock.calls[1]?.[0]).not.toHaveProperty("categoriaId");
  });

  it("ações: o motivo do cancelamento é opcional (receita e despesa; a regra grava o texto padrão); motivo vazio e ação desconhecida são 400", async () => {
    servico.executarAcao.mockClear();
    await financeiro(http().post(`/financeiro/lancamentos/${ID}/acoes`)).send({ acao: "cancelar", motivo: "" }).expect(400);
    await financeiro(http().post(`/financeiro/lancamentos/${ID}/acoes`)).send({ acao: "excluir" }).expect(400);
    expect(servico.executarAcao).not.toHaveBeenCalled();
    await financeiro(http().post(`/financeiro/lancamentos/${ID}/acoes`)).send({ acao: "cancelar" }).expect(200);
    await financeiro(http().post(`/financeiro/lancamentos/${ID}/acoes`)).send({ acao: "cancelar", motivo: "Fatura duplicada" }).expect(200);
    expect(servico.executarAcao.mock.calls.map((c) => c[1])).toEqual([{ acao: "cancelar" }, { acao: "cancelar", motivo: "Fatura duplicada" }]);
    await financeiro(http().post(`/financeiro/lancamentos/${ID}/acoes`)).send({ acao: "aprovar" }).expect(200);
  });

  it("ações: recusar exige o motivo (400 sem ele, vazio ou em branco) e chega ao serviço com o motivo digitado", async () => {
    servico.executarAcao.mockClear();
    for (const corpo of [{ acao: "recusar" }, { acao: "recusar", motivo: "" }, { acao: "recusar", motivo: "   " }]) {
      await financeiro(http().post(`/financeiro/lancamentos/${ID}/acoes`)).send(corpo).expect(400);
    }
    expect(servico.executarAcao).not.toHaveBeenCalled();
    await financeiro(http().post(`/financeiro/lancamentos/${ID}/acoes`)).send({ acao: "recusar", motivo: " Fatura duplicada " }).expect(200);
    expect(servico.executarAcao.mock.calls.map((c) => c[1])).toEqual([{ acao: "recusar", motivo: "Fatura duplicada" }]);
  });

  it("lote: valida o corpo antes do serviço e entrega a ação com os ids", async () => {
    servico.executarEmLote.mockClear();
    const outro = "00000000-0000-4000-8000-000000000902";
    for (const corpo of [
      {},
      { acao: "aprovar" },
      { acao: "aprovar", ids: [] },
      { acao: "aprovar", ids: ["nao-e-uuid"] },
      { acao: "aprovar", ids: Array.from({ length: 101 }, (_, i) => `00000000-0000-4000-8000-${String(i).padStart(12, "0")}`) },
      { acao: "excluir", ids: [ID] },
      { acao: "registrar_pagamento", ids: [ID] },
      { acao: "registrar_pagamento", ids: [ID], pagoEm: "2026-02-31" },
      { acao: "mudar_responsavel", ids: [ID] },
      { acao: "mudar_responsavel", ids: [ID], responsavelId: null },
      { acao: "aprovar", ids: [ID], pagoEm: "2026-11-23" },
    ]) await financeiro(http().post("/financeiro/lancamentos/lote")).send(corpo).expect(400);
    expect(servico.executarEmLote).not.toHaveBeenCalled();
    await financeiro(http().post("/financeiro/lancamentos/lote")).send({ acao: "aprovar", ids: [ID, outro] }).expect(200);
    await financeiro(http().post("/financeiro/lancamentos/lote")).send({ acao: "registrar_pagamento", ids: [ID], pagoEm: "2026-11-23" }).expect(200);
    await financeiro(http().post("/financeiro/lancamentos/lote")).send({ acao: "mudar_responsavel", ids: [ID], responsavelId: outro }).expect(200);
    expect(servico.executarEmLote.mock.calls.map((c) => c[0])).toEqual([
      { acao: "aprovar", ids: [ID, outro] },
      { acao: "registrar_pagamento", ids: [ID], pagoEm: "2026-11-23" },
      { acao: "mudar_responsavel", ids: [ID], responsavelId: outro },
    ]);
  });

  it("lote: sem sessão é 401, e fora do Financeiro é 403; a rota não confunde `lote` com um id", async () => {
    await http().post("/financeiro/lancamentos/lote").send({ acao: "aprovar", ids: [ID] }).expect(401);
    for (const d of ["suprimentos:gerente", "crm:membro"]) await como(d)(http().post("/financeiro/lancamentos/lote")).send({ acao: "aprovar", ids: [ID] }).expect(403);
    await financeiro(http().get("/financeiro/lancamentos/lote")).expect(400);
  });

  it("a integração com o OMIE foi extinta (24/11/2026): as rotas dela não existem mais", async () => {
    const gerente = como("financeiro:gerente");
    await gerente(http().post(`/integracoes/omie/lancamentos/${ID}/tentar-de-novo`)).expect(404);
    await gerente(http().post(`/financeiro/lancamentos/${ID}/omie/tentar-de-novo`)).expect(404);
    await gerente(http().get("/integracoes/omie/empresas")).expect(404);
    await gerente(http().get("/integracoes/omie")).expect(404);
  });

  it("cadastros: só a gerência do Financeiro e a plataforma gravam; o membro e outros departamentos não", async () => {
    for (const f of Object.values(cadastros)) f.mockClear();
    const gerente = como("financeiro:gerente");
    for (const quem of [financeiro, como("suprimentos:gerente")]) {
      await quem(http().post("/financeiro/categorias")).send(CATEGORIA).expect(403);
      await quem(http().patch(`/financeiro/contas-correntes/${ID}`)).send({ ativa: false }).expect(403);
    }
    expect(cadastros.criarCategoria).not.toHaveBeenCalled();
    await gerente(http().post("/financeiro/categorias")).send(CATEGORIA).expect(201);
    await http().post("/financeiro/contas-correntes").set("x-dev-principal", "00000000-0000-4000-8000-000000000002").set("x-dev-plataforma", "admin").send({ empresa: "plugga", nome: "Caixa" }).expect(201);
    await gerente(http().patch(`/financeiro/categorias/${ID}`)).send({ ativa: false }).expect(200);
    await gerente(http().patch(`/financeiro/contas-correntes/${ID}`)).send({ banco: "Banco A" }).expect(200);
    await gerente(http().post("/financeiro/contas-correntes")).send({ empresa: "waze", nome: "Banco", saldoInicial: "-200.00", saldoInicialEm: "2026-11-01" }).expect(201);
    await gerente(http().patch(`/financeiro/contas-correntes/${ID}`)).send({ saldoInicial: null, saldoInicialEm: null }).expect(200);
    expect(cadastros.criarCategoria.mock.calls[0]?.[0]).toEqual(CATEGORIA);
  });

  it("grupos e importação: só a gerência; envio sem arquivo, com empresa inválida ou acima de 5 MB é recusado", async () => {
    for (const f of Object.values(cadastros)) f.mockClear();
    const gerente = como("financeiro:gerente");
    const grupos = { empresa: "plugga", tipo: "despesa", grupos: [{ nome: "Veículos" }], excluir: [] };
    const enviar = (pessoa: typeof gerente, rota: string, bytes = 10) => pessoa(http().post(rota)).field("empresa", "plugga").attach("arquivo", Buffer.alloc(bytes, "a"), "p.csv");
    for (const quem of [financeiro, como("suprimentos:gerente")]) {
      await quem(http().put("/financeiro/grupos")).send(grupos).expect(403);
      await quem(http().get("/financeiro/categorias/importacao/modelo")).expect(403);
      await quem(http().post("/financeiro/categorias/importacao/conferencia")).send({ empresa: "plugga" }).expect(403);
      await quem(http().post("/financeiro/categorias/importacao")).send({ empresa: "plugga" }).expect(403);
    }
    expect(Object.values(cadastros).every((f) => f.mock.calls.length === 0)).toBe(true);
    await gerente(http().put("/financeiro/grupos")).send(grupos).expect(200);
    await gerente(http().put("/financeiro/grupos")).send({ ...grupos, grupos: [{ nome: "V" }] }).expect(400);
    await gerente(http().get("/financeiro/categorias/importacao/modelo")).expect(200).expect("content-disposition", /modelo-de-categorias\.xlsx/);
    await enviar(gerente, "/financeiro/categorias/importacao/conferencia").expect(201);
    await enviar(gerente, "/financeiro/categorias/importacao").expect(201);
    await gerente(http().post("/financeiro/categorias/importacao")).field("empresa", "plugga").expect(400);
    await gerente(http().post("/financeiro/categorias/importacao")).field("empresa", "outra").attach("arquivo", Buffer.from("a"), "p.csv").expect(400);
    await enviar(gerente, "/financeiro/categorias/importacao", 5 * 1024 * 1024 + 1).expect(413);
    expect(cadastros.importarCategorias).toHaveBeenCalledTimes(1);
  });

  it("cadastros: código no formato 2.01.01; código, tipo e empresa não mudam; edição vazia e id inválido são 400", async () => {
    for (const f of Object.values(cadastros)) f.mockClear();
    const gerente = como("financeiro:gerente");
    for (const codigo of ["2.1.1", "2.01", "2.01.01.01", "A.01.01"]) {
      await gerente(http().post("/financeiro/categorias")).send({ ...CATEGORIA, codigo }).expect(400);
    }
    await gerente(http().post("/financeiro/categorias")).send({ ...CATEGORIA, empresa: undefined }).expect(400);
    for (const campo of [{ codigo: "2.01.08" }, { tipo: "receita" }, { empresa: "plugga" }]) {
      await gerente(http().patch(`/financeiro/categorias/${ID}`)).send(campo).expect(400);
    }
    await gerente(http().patch(`/financeiro/categorias/${ID}`)).send({}).expect(400);
    await gerente(http().patch(`/financeiro/contas-correntes/${ID}`)).send({ empresa: "waze" }).expect(400);
    await gerente(http().patch(`/financeiro/contas-correntes/${ID}`)).send({ saldo: "10.00" }).expect(400);
    await gerente(http().patch("/financeiro/categorias/x")).send({ ativa: false }).expect(400);
    // Saldo inicial: com o dia, ou nada; formato de valor.
    await gerente(http().post("/financeiro/contas-correntes")).send({ empresa: "plugga", nome: "Caixa", saldoInicial: "100.00" }).expect(400);
    await gerente(http().post("/financeiro/contas-correntes")).send({ empresa: "plugga", nome: "Caixa", saldoInicialEm: "2026-11-01" }).expect(400);
    await gerente(http().post("/financeiro/contas-correntes")).send({ empresa: "plugga", nome: "Caixa", saldoInicial: "1.234,00", saldoInicialEm: "2026-11-01" }).expect(400);
    await gerente(http().patch(`/financeiro/contas-correntes/${ID}`)).send({ saldoInicial: null }).expect(400);
    await gerente(http().patch(`/financeiro/contas-correntes/${ID}`)).send({ saldoInicial: "10.00", saldoInicialEm: null }).expect(400);
    expect(Object.values(cadastros).every((f) => f.mock.calls.length === 0)).toBe(true);
  });

  it("editar não muda empresa nem valor; o responsável é um id, ou nulo para tirar", async () => {
    await financeiro(http().patch(`/financeiro/lancamentos/${ID}`)).send({ empresa: "waze" }).expect(400);
    await financeiro(http().patch(`/financeiro/lancamentos/${ID}`)).send({ valor: "1.00" }).expect(400);
    await financeiro(http().patch(`/financeiro/lancamentos/${ID}`)).send({ descricao: "Nova" }).expect(200);
    servico.editar.mockClear();
    await financeiro(http().patch(`/financeiro/lancamentos/${ID}`)).send({ responsavelId: "nao-e-uuid" }).expect(400);
    await financeiro(http().patch(`/financeiro/lancamentos/${ID}`)).send({ responsavelId: ID }).expect(200);
    await financeiro(http().patch(`/financeiro/lancamentos/${ID}`)).send({ responsavelId: null }).expect(200);
    expect(servico.editar.mock.calls.map((c) => c[1])).toEqual([{ responsavelId: ID }, { responsavelId: null }]);
  });

  it("não há rota de exclusão", async () => {
    await financeiro(http().delete(`/financeiro/lancamentos/${ID}`)).expect(404);
  });

  it("anexo: o tipo é validado antes do serviço; o arquivo vai como multipart", async () => {
    servico.enviarAnexo.mockClear();
    await financeiro(http().post(`/financeiro/lancamentos/${ID}/anexos`)).field("tipo", "foto").attach("arquivo", Buffer.from("%PDF-1.4"), "c.pdf").expect(400);
    expect(servico.enviarAnexo).not.toHaveBeenCalled();
    await financeiro(http().post(`/financeiro/lancamentos/${ID}/anexos`)).field("tipo", "comprovante").attach("arquivo", Buffer.from("%PDF-1.4"), "c.pdf").expect(201);
    expect(servico.enviarAnexo.mock.calls[0]?.[1]).toBe("comprovante");
    expect(servico.enviarAnexo.mock.calls[0]?.[2]).toMatchObject({ nomeOriginal: "c.pdf" });
  });

  it("pagar sem forma, conta ou dia é 400", async () => {
    await financeiro(http().post(`/financeiro/lancamentos/${ID}/acoes`)).send({ acao: "registrar_pagamento", forma: "pix" }).expect(400);
  });

  it("cobrança manual, busca de clientes e sugestão validam antes do serviço", async () => {
    const cobranca = { empresa: "plugga", clientId: ID, competencia: "2026-11", categoriaId: ID, descricao: "Gestão", valor: "4850.00", vencimento: "2026-12-10" };
    servico.criarCobranca.mockClear();
    await financeiro(http().post("/financeiro/cobrancas")).send({ ...cobranca, competencia: "2026-13" }).expect(400);
    expect(servico.criarCobranca).not.toHaveBeenCalled();
    await financeiro(http().post("/financeiro/cobrancas")).send(cobranca).expect(201);
    await financeiro(http().get("/financeiro/clientes?busca=H")).expect(400);
    await financeiro(http().get("/financeiro/clientes?busca=Hotel")).expect(200);
    await financeiro(http().get(`/financeiro/cobrancas/sugestao?empresa=plugga&clientId=${ID}&competencia=2026-11`)).expect(200);
  });

  it("cobranças do cliente: id precisa ser UUID e a rota é do Contas a receber", async () => {
    await financeiro(http().get("/financeiro/clientes/nao-e-uuid/cobrancas")).expect(400);
    await financeiro(http().get(`/financeiro/clientes/${ID}/cobrancas`)).expect(200);
    await como("financeiro:membro")(http().get(`/financeiro/clientes/${ID}/cobrancas`)).expect(200);
    await como("crm:membro")(http().get(`/financeiro/clientes/${ID}/cobrancas`)).expect(403);
  });

  it("cobrança repetida: o 409 leva a existente em `existente`, sem colidir com o `codigo` do envelope", async () => {
    const cobranca = { empresa: "plugga", clientId: ID, competencia: "2026-11", categoriaId: ID, descricao: "Gestão", valor: "4850.00", vencimento: "2026-12-10" };
    servico.criarCobranca.mockRejectedValueOnce(new Conflito("Já existe a CR-0012 deste cliente nesta competência.", undefined, { existente: { codigo: "CR-0012", id: ID } }));
    const resposta = await financeiro(http().post("/financeiro/cobrancas")).send(cobranca).expect(409);
    expect(resposta.body).toMatchObject({ codigo: "CONFLITO_UNICIDADE", existente: { codigo: "CR-0012", id: ID } });
    expect(resposta.body).not.toHaveProperty("id");
  });

  it("o .zip dos comprovantes valida o período e sai como anexo", async () => {
    await financeiro(http().get("/financeiro/comprovantes.zip?de=2026-11-30&ate=2026-11-01")).expect(400);
    const resposta = await financeiro(http().get("/financeiro/comprovantes.zip?de=2026-11-01&ate=2026-11-30&empresa=plugga")).expect(200);
    expect(resposta.headers["content-type"]).toBe("application/zip");
    expect(resposta.headers["content-disposition"]).toContain("attachment");
  });

  it("o .zip por ids: lista de ids válidos, sem misturar com o período, e sai como anexo", async () => {
    servico.prepararZipDosComprovantesDosIds.mockClear();
    servico.prepararZipDeComprovantes.mockClear();
    const outro = "00000000-0000-4000-8000-000000000902";
    for (const consulta of ["ids=", "ids=nao-e-uuid", `ids=${ID},nao-e-uuid`, `ids=${ID}&de=2026-11-01&ate=2026-11-30`, `ids=${Array.from({ length: 101 }, (_, i) => `00000000-0000-4000-8000-${String(i).padStart(12, "0")}`).join(",")}`]) {
      await financeiro(http().get(`/financeiro/comprovantes.zip?${consulta}`)).expect(400);
    }
    expect(servico.prepararZipDosComprovantesDosIds).not.toHaveBeenCalled();
    const resposta = await financeiro(http().get(`/financeiro/comprovantes.zip?ids=${ID},${outro}`)).expect(200);
    expect(resposta.headers["content-type"]).toBe("application/zip");
    expect(resposta.headers["content-disposition"]).toContain("attachment");
    expect(servico.prepararZipDosComprovantesDosIds.mock.calls[0]?.[0]).toEqual({ ids: [ID, outro] });
    expect(servico.prepararZipDeComprovantes).not.toHaveBeenCalled();
    await como("crm:membro")(http().get(`/financeiro/comprovantes.zip?ids=${ID}`)).expect(403);
  });
});
