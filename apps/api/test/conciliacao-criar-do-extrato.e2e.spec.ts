import type { INestApplication } from "@nestjs/common";
import { Test } from "@nestjs/testing";
import request from "supertest";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import { AppModule } from "../src/app.module";
import { PrismaConciliacaoRepository } from "../src/financeiro/prisma-conciliacao.repository";

const MOVIMENTO = "00000000-0000-4000-8000-000000000c01";
const FORNECEDOR = "00000000-0000-4000-8000-000000000d01";
const CLIENTE = "00000000-0000-4000-8000-000000000d02";
const CATEGORIA = "00000000-0000-4000-8000-000000000d03";
const RESPONSAVEL = "00000000-0000-4000-8000-000000000d04";
const PROJETO = "00000000-0000-4000-8000-000000000d05";

const repositorio = {
  criarLancamento: vi.fn().mockResolvedValue({ lancamento: { id: "00000000-0000-4000-8000-000000000e01", codigo: "CP-0001" }, conciliado: true }),
};

/**
 * A janela Novo lançamento pela linha do extrato (Figma 04D) manda responsável, centro de custo e observação
 * ao `POST financeiro/conciliacao/lancamento`. O repositório é dublê: aqui vale o contrato (o corpo que a API
 * aceita e recusa) e quem pode criar; a regra de cada campo contra o banco está em `conciliacao.integration.spec.ts`.
 */
describe("conciliação: criar o lançamento pela linha, com responsável, centro de custo e observação (e2e)", () => {
  let app: INestApplication;
  const http = () => request(app.getHttpServer());
  const como = (departamentos: string) => (r: request.Test) => r.set("x-dev-principal", "00000000-0000-4000-8000-000000000001").set("x-dev-departamentos", departamentos);
  const despesa = { tipo: "saida", movimentoId: MOVIMENTO, fornecedorId: FORNECEDOR, descricao: "Combustível da equipe" };
  const receita = { tipo: "entrada", movimentoId: MOVIMENTO, clienteId: CLIENTE, categoriaId: CATEGORIA, descricao: "Recebimento" };
  const criar = (corpo: object, quem = "financeiro:gerente") => como(quem)(http().post("/financeiro/conciliacao/lancamento")).send(corpo);

  beforeAll(async () => {
    const modulo = await Test.createTestingModule({ imports: [AppModule] }).overrideProvider(PrismaConciliacaoRepository).useValue(repositorio).compile();
    app = modulo.createNestApplication();
    await app.init();
  });
  afterAll(async () => { await app.close(); });
  beforeEach(() => { repositorio.criarLancamento.mockClear(); });

  it("a despesa leva responsável, centro de custo e observação ao repositório; a observação vai aparada", async () => {
    await criar({ ...despesa, responsavelId: RESPONSAVEL, projetoId: PROJETO, observacao: "  Abastecimento da semana  " }).expect(201);
    expect(repositorio.criarLancamento.mock.calls[0]![0]).toEqual({ ...despesa, conciliar: true, responsavelId: RESPONSAVEL, projetoId: PROJETO, observacao: "Abastecimento da semana" });
  });

  it("a receita aceita os mesmos campos", async () => {
    await criar({ ...receita, responsavelId: RESPONSAVEL, projetoId: PROJETO, observacao: "Sinal do projeto" }, "financeiro:membro").expect(201);
    expect(repositorio.criarLancamento.mock.calls[0]![0]).toMatchObject({ tipo: "entrada", responsavelId: RESPONSAVEL, projetoId: PROJETO, observacao: "Sinal do projeto" });
  });

  it("os três são opcionais: sem eles o corpo antigo continua valendo; responsável e centro nulos (campo vazio) e observação vazia viram nulos", async () => {
    await criar(despesa).expect(201);
    expect(repositorio.criarLancamento.mock.calls[0]![0]).toEqual({ ...despesa, conciliar: true });
    await criar({ ...despesa, responsavelId: null, projetoId: null, observacao: "   " }).expect(201);
    expect(repositorio.criarLancamento.mock.calls[1]![0]).toMatchObject({ responsavelId: null, projetoId: null, observacao: null });
  });

  it("recusa com 400 o que não cabe: id que não é UUID e observação de mais de 2000 letras; nada chega ao repositório", async () => {
    await criar({ ...despesa, responsavelId: "ana" }).expect(400);
    await criar({ ...despesa, projetoId: "123" }).expect(400);
    await criar({ ...despesa, observacao: "x".repeat(2001) }).expect(400);
    await criar({ ...receita, observacao: "x".repeat(2001) }, "financeiro:membro").expect(400);
    await criar({ ...despesa, observacao: "x".repeat(2000) }).expect(201);
    expect(repositorio.criarLancamento).toHaveBeenCalledTimes(1);
  });

  it("a despesa é só da gerência, com ou sem os campos novos; quem não tem o Financeiro não entra", async () => {
    await criar({ ...despesa, responsavelId: RESPONSAVEL }, "financeiro:membro").expect(403);
    await criar(despesa, "crm:membro").expect(403);
    expect(repositorio.criarLancamento).not.toHaveBeenCalled();
  });
});
