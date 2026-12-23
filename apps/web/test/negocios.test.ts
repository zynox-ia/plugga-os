import assert from "node:assert/strict";
import { describe, it } from "node:test";

import type { Deal, Pipeline } from "@plugga/shared";

import {
  aplicarFiltros,
  diasNaEtapa,
  estaParado,
  FILTROS_INICIAIS,
  hojeNoFuso,
  hrefDaVisao,
  negocioConvertido,
  ordenar,
  podeArquivarDocumento,
  podeAtribuirLead,
  responsaveisDaAtividade,
  somaDosValores,
  valorCurto,
  valorDigitadoParaDecimal,
} from "../app/lib/negocios.ts";

it("flag de conversão independe da leitura do cliente e mantém fallback dos registros antigos", () => {
  const cliente = { id: "00000000-0000-4000-8000-000000000001", name: "Cliente sintético" };
  assert.equal(negocioConvertido({ converted: true, client: null }), true);
  assert.equal(negocioConvertido({ converted: false, client: cliente }), false);
  assert.equal(negocioConvertido({ client: null }), false);
  assert.equal(negocioConvertido({ client: cliente }), true);
});

it("somente gestão do CRM com Pipelines atribui leads, sem combinar departamentos", () => {
  assert.equal(podeAtribuirLead(undefined), false);
  assert.equal(podeAtribuirLead({ plataforma: null, departamentos: [{ departamento: "crm", nivel: "membro", telas: ["crm.pipelines"] }] }), false);
  assert.equal(podeAtribuirLead({ plataforma: null, departamentos: [{ departamento: "financeiro", nivel: "gerente", telas: ["financeiro.receber"] }, { departamento: "crm", nivel: "membro", telas: ["crm.pipelines"] }] }), false);
  assert.equal(podeAtribuirLead({ plataforma: null, departamentos: [{ departamento: "crm", nivel: "gerente", telas: ["crm.clientes"] }] }), false);
  assert.equal(podeAtribuirLead({ plataforma: null, departamentos: [{ departamento: "crm", nivel: "gerente", telas: ["crm.pipelines"] }] }), true);
  assert.equal(podeAtribuirLead({ plataforma: "admin", departamentos: [] }), true);
  assert.equal(podeAtribuirLead({ plataforma: "desenvolvedor", departamentos: [] }), true);
});

const ETAPA_A = "00000000-0000-4000-8000-0000000000a1";
const ETAPA_B = "00000000-0000-4000-8000-0000000000b2";
const ANA = "00000000-0000-4000-8000-00000000000a";
const AGORA = new Date("2026-10-19T15:00:00Z");

const pipeline = {
  id: "00000000-0000-4000-8000-0000000000ff",
  stages: [
    { id: ETAPA_A, name: "Qualificação", color: "#00A3FF", position: 0, staleAfterDays: 7, asksClientConversion: false, dealCount: 0 },
    { id: ETAPA_B, name: "Proposta", color: "#7C5CFF", position: 1, staleAfterDays: null, asksClientConversion: false, dealCount: 0 },
  ],
} as unknown as Pipeline;

function negocio(parcial: Partial<Deal> & { id: string }): Deal {
  return {
    pipelineId: pipeline.id,
    companyId: "waze",
    stageId: ETAPA_A,
    status: "open",
    priority: null,
    title: "Negócio",
    number: 1,
    value: null,
    expectedCloseDate: null,
    lead: {
      personType: "pj", name: "Logística Igarapé", companyName: null, landlinePhone: null, website: null, mainInterest: null, jobTitle: null, legalName: null, document: null, phone: null, email: null,
      postalCode: null, street: null, addressComplement: null, district: null, city: null, state: null,
      origin: null, notes: null,
    },
    client: { id: "00000000-0000-4000-8000-0000000000c1", name: "Logística Igarapé" },
    contact: null,
    owner: { id: ANA, name: "Ana" },
    tags: [],
    stageEnteredAt: "2026-10-18T15:00:00Z",
    closedAt: null,
    lossReason: null,
    revisitOn: null,
    createdAt: "2026-10-01T15:00:00Z",
    ...parcial,
  };
}

describe("dias na etapa e alerta de parado", () => {
  it("conta dias inteiros desde a entrada na etapa", () => {
    assert.equal(diasNaEtapa(negocio({ id: "1", stageEnteredAt: "2026-10-10T15:00:00Z" }), AGORA), 9);
  });

  it("parado é aberto e além do prazo da etapa; etapa sem prazo nunca alerta", () => {
    assert.equal(estaParado(negocio({ id: "1", stageEnteredAt: "2026-10-10T15:00:00Z" }), pipeline, AGORA), true);
    assert.equal(estaParado(negocio({ id: "2", stageEnteredAt: "2026-10-15T15:00:00Z" }), pipeline, AGORA), false);
    assert.equal(estaParado(negocio({ id: "3", stageId: ETAPA_B, stageEnteredAt: "2026-01-01T15:00:00Z" }), pipeline, AGORA), false);
    assert.equal(estaParado(negocio({ id: "4", status: "won", stageEnteredAt: "2026-10-01T15:00:00Z" }), pipeline, AGORA), false);
  });
});

describe("valores", () => {
  it("soma e resume no topo da coluna", () => {
    assert.equal(somaDosValores([negocio({ id: "1", value: "620000.00" }), negocio({ id: "2", value: null }), negocio({ id: "3", value: "38000.50" })]), 658000.5);
    assert.equal(valorCurto(3_280_000), "R$ 3,28 mi");
    assert.equal(valorCurto(658_000), "R$ 658 mil");
    assert.equal(valorCurto(950), "R$ 950");
  });

  it("lê o valor como a pessoa digita", () => {
    assert.equal(valorDigitadoParaDecimal("480.000,00"), "480000.00");
    assert.equal(valorDigitadoParaDecimal("R$ 1.250,5"), "1250.50");
    assert.equal(valorDigitadoParaDecimal("480000"), "480000.00");
    assert.equal(valorDigitadoParaDecimal("480.000"), "480000.00");
    assert.equal(valorDigitadoParaDecimal(""), null);
    assert.equal(valorDigitadoParaDecimal("quatrocentos"), undefined);
  });
});

describe("filtros e ordenação da lista", () => {
  const lista = [
    negocio({ id: "1", title: "Galpão logístico", value: "620000.00", expectedCloseDate: "2026-10-05" }),
    negocio({ id: "2", title: "Clínica", value: "190000.00", status: "lost", stageId: ETAPA_B }),
    negocio({ id: "3", title: "Hotel Mirante", owner: { id: "00000000-0000-4000-8000-00000000000b", name: "Bruno" }, expectedCloseDate: "2026-11-20" }),
  ];

  it("por padrão mostra os abertos; busca ignora acentos e maiúsculas", () => {
    assert.deepEqual(aplicarFiltros(lista, FILTROS_INICIAIS, "2026-10-19").map((n) => n.id), ["1", "3"]);
    assert.deepEqual(aplicarFiltros(lista, { ...FILTROS_INICIAIS, busca: "galpao" }, "2026-10-19").map((n) => n.id), ["1"]);
    assert.deepEqual(aplicarFiltros(lista, { ...FILTROS_INICIAIS, status: "lost" }, "2026-10-19").map((n) => n.id), ["2"]);
  });

  it("busca também por telefone, e-mail, CPF/CNPJ e código do lead", () => {
    const base = negocio({ id: "x" });
    const comContato = [
      negocio({ id: "1", number: 2872, lead: { ...base.lead, phone: "+55 (71) 98888-7777", email: "Compras@Igarape.com.br", document: "99.999.000/0001-04" } }),
      negocio({ id: "2", number: 15, contact: { name: "Rita", role: null, phone: "7133334444", email: "rita@hotel.com", cpf: "99999900020" } as Deal["contact"] }),
    ];
    const achados = (busca: string) => aplicarFiltros(comContato, { ...FILTROS_INICIAIS, busca }, "2026-10-19").map((n) => n.id);
    for (const busca of ["2872", "PLU-2872", "plu-2872", "compras@igarape", "71988887777", "(71) 98888-7777", "+55 71 98888-7777", "99999000000104", "99.999.000/0001-04"]) {
      assert.deepEqual(achados(busca), ["1"], busca);
    }
    for (const busca of ["PLU-0015", "rita@hotel.com", "3333-4444", "999.999.000-20", "99999900020"]) {
      assert.deepEqual(achados(busca), ["2"], busca);
    }
    assert.deepEqual(achados("99999999"), []);
    assert.deepEqual(achados("Rua 71"), [], "número dentro de texto não vira busca por telefone");
  });

  it("o prefixo do código não traz todos os leads, e o telefone com +55 pela metade é achado", () => {
    const base = negocio({ id: "x" });
    const dois = [
      negocio({ id: "1", number: 2872, client: null, lead: { ...base.lead, name: "Ana", phone: "+55 (92) 98888-1234" } }),
      negocio({ id: "2", number: 15, client: null, lead: { ...base.lead, name: "Bia", phone: "71988887777" } }),
    ];
    const achados = (busca: string) => aplicarFiltros(dois, { ...FILTROS_INICIAIS, busca }, "2026-10-19").map((n) => n.id);
    for (const busca of ["lu", "plu", "plu-", "p", "-", "00", "-0", "28"]) assert.deepEqual(achados(busca), [], busca);
    for (const busca of ["15", "0015", "plu-15", "PLU-0015", "plu 15", "PLU 0015"]) assert.deepEqual(achados(busca), ["2"], busca);
    for (const busca of ["+55 92 98888", "+55 (92) 9888", "+5592988881234", "92 98888"]) assert.deepEqual(achados(busca), ["1"], busca);
    assert.deepEqual(achados("+55 92"), [], "dois dígitos depois do país ainda não são telefone");
  });

  it("filtra por responsável e por previsão", () => {
    assert.deepEqual(aplicarFiltros(lista, { ...FILTROS_INICIAIS, responsavel: ANA }, "2026-10-19").map((n) => n.id), ["1"]);
    assert.deepEqual(aplicarFiltros(lista, { ...FILTROS_INICIAIS, previsao: "atrasada" }, "2026-10-19").map((n) => n.id), ["1"]);
    assert.deepEqual(aplicarFiltros(lista, { ...FILTROS_INICIAIS, previsao: "proximo-mes" }, "2026-10-19").map((n) => n.id), ["3"]);
    assert.deepEqual(aplicarFiltros(lista, { ...FILTROS_INICIAIS, previsao: "sem-previsao", status: "todos" }, "2026-10-19").map((n) => n.id), ["2"]);
  });

  it("ordena por valor e por etapa", () => {
    assert.deepEqual(ordenar(lista, { campo: "valor", direcao: "desc" }, pipeline, AGORA).map((n) => n.id), ["1", "2", "3"]);
    assert.deepEqual(ordenar(lista, { campo: "etapa", direcao: "desc" }, pipeline, AGORA)[0]?.id, "2");
  });
});

describe("endereço e data", () => {
  it("o link guarda pipeline e visão", () => {
    assert.equal(hrefDaVisao("abc", "lista"), "/comercial/pipelines?pipeline=abc&visao=lista");
    assert.equal(hrefDaVisao("abc", "kanban"), "/comercial/pipelines?pipeline=abc");
  });

  it("hoje é contado em Manaus", () => {
    assert.equal(hojeNoFuso(new Date("2026-10-20T02:00:00Z")), "2026-10-19");
  });
});

it("tarefa: membro só oferece a si (e mantém o responsável atual); gestão do CRM com a tela do alvo oferece todos", () => {
  const pessoas = [{ id: "eu" }, { id: "outra" }, { id: "atual" }];
  const acesso = (nivel: "membro" | "gerente", telas: ("crm.pipelines" | "crm.clientes")[]) => ({ plataforma: null, departamentos: [{ departamento: "crm" as const, nivel, telas }] });
  const ids = (lista: { id: string }[]) => lista.map((pessoa) => pessoa.id);
  const membro = acesso("membro", ["crm.pipelines", "crm.clientes"]);
  assert.deepEqual(ids(responsaveisDaAtividade(membro, "deal", pessoas, "eu")), ["eu"]);
  assert.deepEqual(ids(responsaveisDaAtividade(membro, "deal", pessoas, "eu", "atual")), ["eu", "atual"]);
  assert.deepEqual(ids(responsaveisDaAtividade(acesso("gerente", ["crm.pipelines"]), "deal", pessoas, "eu")), ["eu", "outra", "atual"]);
  assert.deepEqual(ids(responsaveisDaAtividade(acesso("gerente", ["crm.pipelines"]), "client", pessoas, "eu")), ["eu"]);
  assert.deepEqual(ids(responsaveisDaAtividade({ plataforma: "admin", departamentos: [] }, "client", pessoas, "eu")), ["eu", "outra", "atual"]);
});

it("documento: exclui quem enviou, ou a gestão do CRM; sempre com edição no Pipelines", () => {
  const documento = { uploadedBy: { id: "autor", name: "Autor sintético" } };
  const acesso = (nivel: "leitura" | "membro" | "gerente") => ({ plataforma: null, departamentos: [{ departamento: "crm" as const, nivel, telas: ["crm.pipelines" as const] }] });
  assert.equal(podeArquivarDocumento(acesso("membro"), "autor", documento), true);
  assert.equal(podeArquivarDocumento(acesso("membro"), "outra", documento), false);
  assert.equal(podeArquivarDocumento(acesso("gerente"), "outra", documento), true);
  assert.equal(podeArquivarDocumento(acesso("leitura"), "autor", documento), false);
  assert.equal(podeArquivarDocumento({ plataforma: "admin", departamentos: [] }, "outra", documento), true);
  assert.equal(podeArquivarDocumento(undefined, undefined, documento), false);
});
