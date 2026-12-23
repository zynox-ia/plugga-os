import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  criarProposta,
  descricaoDaCondicao,
  etapaPorEstado,
  mudarEstado,
  atualizadaEm,
  diaCurto,
  filtrarPropostas,
  primeiroNome,
  formatarReais,
  marcarComoEnviada,
  novaVersao,
  proximoCodigo,
  quantasPropostas,
  resumoDaProposta,
  temFiltroNasPropostas,
  versaoVigente,
  type Proposta,
} from "../app/lib/propostas.ts";
import { ITENS_DE_PRECO_PADRAO } from "../app/lib/propostas-preco.ts";
import { kitSugerido, planoDePagamento, PREMISSAS_PADRAO, type EntradasDaProposta } from "../app/lib/propostas-solar.ts";

const entradas = (modulos = 8): EntradasDaProposta => ({
  contas: [],
  tipoDeInstalacao: "comercial",
  premissas: { ...PREMISSAS_PADRAO, irradiacao: 5, perdas: 0.2, potenciaDoModuloWp: 550, simultaneidade: 0, degradacaoPrimeiroAno: 0, degradacaoAnual: 0, inflacaoDaEnergia: 0, opexAnual: 0, trocaDoInversorPct: 0, inicioDaOperacao: "2026-01" },
  irradiacaoMensalDaCidade: Array.from({ length: 12 }, () => 5),
  kit: kitSugerido({ modulos, inversorKw: 4 }),
  cotacoes: [{ id: "a", fornecedor: "Solar Norte", prazoDias: 10, frete: 80_000, modulo: 62_000, inversorPorKw: 90_000, estrutura: 18_000, protecao: 150_000 }],
  cotacaoVencedoraId: "a",
  maoDeObra: 270_000,
  itensDePreco: ITENS_DE_PRECO_PADRAO,
  condicao: { tipo: "avista", descontoBp: 0 },
});

const base = (parcial: Partial<Proposta> = {}): Proposta => ({
  id: "p1", codigo: "PR-007", empresa: "waze", projeto: "Cobertura do mercado", lead: { id: "n1", nome: "Mercado Boa Vista", etapa: "proposta" }, tipoDeInstalacao: "comercial", cidade: "Manaus/AM", cidadeId: "manaus", distribuidora: "Amazonas Energia", tipoDeTelhado: "Telha metálica", responsavel: "Rafaela Moura",
  estado: "rascunho", proximaAcao: { descricao: "Revisar o kit", em: "2026-11-30" },
  versoes: [{ numero: 1, criadaEm: "2026-11-20", por: "Rafaela Moura", nota: "Primeira versão", validadeDias: 15, entradas: entradas(8) }],
  vigente: 1, historico: [{ em: "2026-11-20", estado: "rascunho", por: "Rafaela Moura" }],
  ...parcial,
});

describe("a versão vigente e o resumo", () => {
  it("a vigente é a de número marcado, não necessariamente a última", () => {
    const p = base({ versoes: [...base().versoes, { numero: 2, criadaEm: "2026-11-22", por: "Diego Tavares", nota: "Mais módulos", validadeDias: 15, entradas: entradas(10) }], vigente: 1 });
    assert.equal(versaoVigente(p).numero, 1);
    assert.equal(versaoVigente({ ...p, vigente: 2 }).numero, 2);
  });
  it("o resumo traz a potência e o valor da versão vigente", () => {
    assert.deepEqual(resumoDaProposta(base()), { potenciaKwp: 4.4, valor: 2_000_000 });
  });
});

describe("estado comercial", () => {
  it("marcar como enviada: muda o estado, registra no histórico e propõe a próxima ação", () => {
    const p = marcarComoEnviada(base(), { em: "2026-11-27", por: "Você" });
    assert.equal(p.estado, "enviada");
    assert.deepEqual(p.historico[p.historico.length - 1], { em: "2026-11-27", estado: "enviada", por: "Você" });
    assert.equal(p.proximaAcao?.em, "2026-11-30");
    assert.match(p.proximaAcao!.descricao, /resposta/i);
  });
  it("só o rascunho vira enviada; nos outros estados, nada muda", () => {
    for (const estado of ["enviada", "negociacao", "aceita", "recusada"] as const) {
      const p = base({ estado });
      assert.equal(marcarComoEnviada(p, { em: "2026-11-27", por: "Você" }), p);
    }
  });
});

describe("o lead e a etapa dele no pipeline", () => {
  it("cada estado da proposta leva o lead a uma etapa do processo Solar", () => {
    assert.deepEqual(["rascunho", "enviada", "negociacao", "aceita", "recusada"].map((e) => etapaPorEstado(e as never)), ["proposta", "proposta", "proposta", "visita", "perdido"]);
  });
  it("a etapa vem do estado: a proposta aceita avança o lead para a visita técnica", () => {
    assert.equal(marcarComoEnviada(base(), { em: "2026-11-27", por: "Você" }).lead.etapa, "proposta");
    assert.equal(mudarEstado(base({ estado: "enviada" }), "aceita", { em: "2026-11-28", por: "Você" }).lead.etapa, "visita");
    assert.equal(mudarEstado(base({ estado: "enviada" }), "recusada", { em: "2026-11-28", por: "Você", nota: "Preço" }).lead.etapa, "perdido");
  });
  it("a busca também acha pelo nome do lead", () => {
    assert.equal(filtrarPropostas([base()], { busca: "mercado boa vista" }).length, 1);
  });
});

describe("versões", () => {
  it("nova versão: próximo número, vira a vigente e as anteriores ficam", () => {
    const p = novaVersao(base(), { entradas: entradas(10), validadeDias: 30, em: "2026-11-25", por: "Você", nota: "Cliente pediu mais geração" });
    assert.deepEqual(p.versoes.map((v) => v.numero), [1, 2]);
    assert.equal(p.vigente, 2);
    assert.equal(p.versoes[1]!.nota, "Cliente pediu mais geração");
    assert.equal(p.versoes[0]!.entradas.kit.modulos, 8);
  });
  it("cada versão guarda a própria validade: a nova não mexe na da anterior", () => {
    const p = novaVersao(base(), { entradas: entradas(10), validadeDias: 30, em: "2026-11-25", por: "Você", nota: "Mais prazo" });
    assert.deepEqual(p.versoes.map((v) => v.validadeDias), [15, 30]);
    assert.equal(versaoVigente(p).validadeDias, 30);
  });
  it("a nova versão de uma proposta enviada a volta para negociação", () => {
    assert.equal(novaVersao(base({ estado: "enviada" }), { entradas: entradas(10), validadeDias: 15, em: "2026-11-25", por: "Você", nota: "" }).estado, "negociacao");
    assert.equal(novaVersao(base({ estado: "rascunho" }), { entradas: entradas(10), validadeDias: 15, em: "2026-11-25", por: "Você", nota: "" }).estado, "rascunho");
  });
});

describe("criar proposta", () => {
  it("nasce rascunho, versão 1 vigente, com o próximo código", () => {
    const p = criarProposta({ id: "nova", codigo: "PR-008", empresa: "waze", projeto: "Clínica", lead: { id: "n2", nome: "Clínica Santa Aurora", etapa: "qualificacao" }, tipoDeInstalacao: "comercial", cidade: "Belém/PA", cidadeId: "belem", distribuidora: "Equatorial Pará", tipoDeTelhado: "Laje", entradas: entradas(), validadeDias: 15, em: "2026-11-27", por: "Você" });
    assert.equal(p.estado, "rascunho");
    assert.equal(p.vigente, 1);
    assert.equal(p.versoes.length, 1);
    assert.equal(p.historico[0]!.estado, "rascunho");
    assert.ok(p.proximaAcao);
  });
  it("o código segue o maior existente", () => {
    assert.equal(proximoCodigo([]), "PR-001");
    assert.equal(proximoCodigo([base({ codigo: "PR-007" }), base({ codigo: "PR-012" })]), "PR-013");
  });
});

describe("filtros e textos", () => {
  const lista = [base(), base({ id: "p2", codigo: "PR-008", empresa: "plugga", estado: "enviada", lead: { id: "c2", nome: "Clínica Santa Aurora", etapa: "proposta" }, projeto: "Sede" })];
  it("filtra por empresa, estado e busca (código, cliente ou projeto, sem acento nem caixa)", () => {
    assert.equal(filtrarPropostas(lista, { empresa: "plugga" }).length, 1);
    assert.equal(filtrarPropostas(lista, { estado: "enviada" })[0]!.id, "p2");
    assert.equal(filtrarPropostas(lista, { busca: "clinica" })[0]!.id, "p2");
    assert.equal(filtrarPropostas(lista, { busca: "pr-007" })[0]!.id, "p1");
    assert.equal(filtrarPropostas(lista, { busca: "cobertura", empresa: "plugga" }).length, 0);
    assert.equal(filtrarPropostas(lista, {}).length, 2);
  });
  it("sabe se há filtro e conta no singular e no plural", () => {
    assert.equal(temFiltroNasPropostas({}), false);
    assert.equal(temFiltroNasPropostas({ estado: "aceita" }), true);
    assert.equal(quantasPropostas(0), "Nenhuma proposta");
    assert.equal(quantasPropostas(1), "1 proposta");
    assert.equal(quantasPropostas(3), "3 propostas");
  });
  it("descreve a condição de pagamento em uma frase", () => {
    const frase = (c: Parameters<typeof planoDePagamento>[1]) => descricaoDaCondicao(c, planoDePagamento(2_000_000, c)).replace(/\s/g, " ");
    assert.equal(frase({ tipo: "avista", descontoBp: 300 }), "À vista, com 3,0% de desconto: R$ 19.400,00");
    assert.equal(frase({ tipo: "avista", descontoBp: 0 }), "À vista: R$ 20.000,00");
    assert.equal(frase({ tipo: "parcelado", entradaBp: 3000, parcelas: 6 }), "Entrada de R$ 6.000,02 e 6 parcelas de R$ 2.333,33, sem juros");
    assert.match(frase({ tipo: "financiamento", entradaBp: 2000, parcelas: 36, taxaMensalBp: 150 }), /^Entrada de R\$ 4\.000,00 e 36 parcelas de R\$ [\d.]+,\d\d, financiadas a 1,50% ao mês$/);
  });
  it("formata centavos em reais", () => {
    assert.equal(formatarReais(123_456).replace(/\s/g, " "), "R$ 1.234,56");
    assert.equal(formatarReais(0).replace(/\s/g, " "), "R$ 0,00");
    assert.equal(formatarReais(2_000_000, true).replace(/\s/g, " "), "R$ 20.000");
  });
});

describe("cards das propostas (Figma 06B)", () => {
  it("a atualização é o dia mais recente entre as versões e os eventos de estado, e sai como '16 dez 2026'", () => {
    const p = base({ versoes: [{ ...base().versoes[0]!, criadaEm: "2026-11-02" }], historico: [{ em: "2026-11-01", estado: "rascunho", por: "x" }, { em: "2026-12-16", estado: "enviada", por: "x" }] });
    assert.equal(atualizadaEm(p), "2026-12-16");
    assert.equal(diaCurto("2026-12-16"), "16 dez 2026");
    assert.equal(diaCurto("2026-01-05"), "5 jan 2026");
  });
  it("mostra só o primeiro nome do responsável", () => {
    assert.equal(primeiroNome("Rafaela Moura"), "Rafaela");
    assert.equal(primeiroNome("Ana"), "Ana");
  });
  it("filtra por responsável e por período (dias desde a última atualização)", () => {
    const velha = base({ id: "v", responsavel: "Diego Tavares", historico: [{ em: "2026-09-01", estado: "rascunho", por: "x" }], versoes: [{ ...base().versoes[0]!, criadaEm: "2026-09-01" }] });
    const nova = base({ id: "n", historico: [{ em: "2026-12-15", estado: "rascunho", por: "x" }], versoes: [{ ...base().versoes[0]!, criadaEm: "2026-12-15" }] });
    assert.deepEqual(filtrarPropostas([velha, nova], { responsavel: "Diego Tavares" }, "2026-12-20").map((p) => p.id), ["v"]);
    assert.deepEqual(filtrarPropostas([velha, nova], { periodo: "30" }, "2026-12-20").map((p) => p.id), ["n"]);
    assert.equal(filtrarPropostas([velha, nova], { periodo: "30" }).length, 2, "sem a data de hoje o período não filtra");
    assert.equal(temFiltroNasPropostas({ responsavel: "Ana" }), true);
    assert.equal(temFiltroNasPropostas({ periodo: "7" }), true);
  });
});
