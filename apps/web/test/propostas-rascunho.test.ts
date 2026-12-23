import assert from "node:assert/strict";
import { describe, it } from "node:test";

import type { CidadeDaProposta, LeadParaProposta } from "../app/lib/propostas.ts";
import { contaNova, type ContaDeEnergia } from "../app/lib/propostas-contas.ts";
import {
  aoEscolherCidade,
  aoEscolherLead,
  comMargem,
  contaDaCidade,
  custoDosAvulsos,
  ID_MATERIAIS_AVULSOS,
  ID_OUTROS_CUSTOS,
  itensACotar,
  type MaterialAvulso,
  margemDosItens,
  entradasDoRascunho,
  mediaDaIrradiacao,
  pendenciaDoRascunho,
  rascunhoDasEntradas,
  rascunhoInicial,
  trocarTipoDeInstalacao,
  trocarTipoDeCondicao,
} from "../app/lib/propostas-rascunho.ts";
import { ITENS_DE_PRECO_PADRAO } from "../app/lib/propostas-preco.ts";
import { calcularProposta, validarKit, type CotacaoDeFornecedor } from "../app/lib/propostas-solar.ts";

const cidades: CidadeDaProposta[] = [
  { id: "manaus", nome: "Manaus", uf: "AM", distribuidora: "Amazonas Energia", tarifa: 0.98, fioB: 0.3, irradiacaoMensal: [4, 4, 4, 4, 5, 5, 5, 6, 6, 6, 5, 5] },
  { id: "boa-vista", nome: "Boa Vista", uf: "RR", distribuidora: "Roraima Energia", tarifa: 0.89, fioB: 0.26, irradiacaoMensal: Array.from({ length: 12 }, () => 5.3) },
];
const conta = (parcial: Partial<ContaDeEnergia> = {}): ContaDeEnergia => ({ ...contaNova({ id: "c1", nome: "UC principal", distribuidora: "Amazonas Energia", tarifa: 0.98, fioB: 0.3 }), consumoMedioKwh: 800, ...parcial });
const lead: LeadParaProposta = { id: "l1", nome: "Mercado Boa Vista", etapa: "proposta", empresa: "plugga", projeto: "Cobertura", cidadeId: "manaus", tipoDeInstalacao: "comercial", tipoDeTelhado: "Laje", contas: [conta()] };
const cotacoes: CotacaoDeFornecedor[] = [
  { id: "a", fornecedor: "A", prazoDias: 10, frete: 95_000, modulo: 63_000, inversorPorKw: 88_000, estrutura: 14_500, protecao: 142_000 },
  { id: "b", fornecedor: "B", prazoDias: 7, frete: 20_000, modulo: 61_500, inversorPorKw: 91_000, estrutura: 15_000, protecao: 136_000 },
];
const catalogo = { cidades, cotacoes };
const pronto = () => aoEscolherLead(rascunhoInicial("waze"), lead, cidades);

describe("o rascunho da Nova proposta", () => {
  it("começa vazio, com as premissas padrão, margem de 25% e pagamento parcelado", () => {
    const r = rascunhoInicial("waze");
    assert.deepEqual([r.leadId, r.contas.length, r.premissas.perdas, r.itensDePreco.map((i) => i.valor), r.condicao.tipo, r.validadeDias], ["", 0, 0.22, [2000, 500], "parcelado", 15]);
  });
  it("escolher o lead traz a empresa, a cidade e a irradiação dela, o tipo de instalação, o telhado e as contas de energia", () => {
    const r = pronto();
    assert.deepEqual([r.leadId, r.empresa, r.cidadeId, r.tipoDeInstalacao, r.tipoDeTelhado, r.contas.length], ["l1", "plugga", "manaus", "comercial", "Laje", 1]);
    assert.equal(r.premissas.irradiacao, mediaDaIrradiacao(cidades[0]!));
    assert.equal(mediaDaIrradiacao(cidades[0]!), 4.92);
    assert.notEqual(r.contas[0], lead.contas[0], "as contas são cópias: editar o rascunho não mexe no lead");
  });
  it("trocar a cidade refaz só a irradiação; a conta nova nasce com a distribuidora, a tarifa e o Fio B da cidade", () => {
    const r = aoEscolherCidade(pronto(), cidades[1]!);
    assert.deepEqual([r.cidadeId, r.premissas.irradiacao, r.contas[0]!.tarifa], ["boa-vista", 5.3, 0.98]);
    const nova = contaDaCidade("c2", "Anexo", cidades[1]);
    assert.deepEqual([nova.distribuidora, nova.tarifa, nova.fioB], ["Roraima Energia", 0.89, 0.26]);
    assert.equal(contaDaCidade("c3", "X", undefined).tarifa, 0);
  });
  it("trocar o tipo de condição põe os valores padrão do novo tipo", () => {
    assert.deepEqual(trocarTipoDeCondicao("avista"), { tipo: "avista", descontoBp: 300 });
    assert.deepEqual(trocarTipoDeCondicao("parcelado"), { tipo: "parcelado", entradaBp: 3000, parcelas: 6 });
    assert.deepEqual(trocarTipoDeCondicao("financiamento"), { tipo: "financiamento", entradaBp: 2000, parcelas: 48, taxaMensalBp: 149 });
  });
});

describe("das contas de energia às entradas das contas", () => {
  it("o consumo somado das contas dimensiona o sistema, e as contas vão inteiras nas entradas", () => {
    const r = { ...pronto(), contas: [conta({ consumoMedioKwh: 300, tarifa: 1, creditoPct: 50 }), conta({ id: "c2", nome: "Anexo", consumoMedioKwh: 100, tarifa: 0.6, creditoPct: 50 })] };
    const e = entradasDoRascunho(r, catalogo);
    assert.equal(e.contas.length, 2);
    assert.equal(e.tipoDeInstalacao, "comercial");
    assert.equal(calcularProposta(e).consumoMedioKwh, 400);
  });
  it("trocar o tipo de instalação refaz a simultaneidade padrão: 30%, 40%, 20% e 0,05%", () => {
    assert.equal(pronto().premissas.simultaneidade, 0.4);
    assert.deepEqual((["residencial", "comercial", "industrial", "rural"] as const).map((t) => trocarTipoDeInstalacao(pronto(), t).premissas.simultaneidade), [0.3, 0.4, 0.2, 0.0005]);
  });
  it("sem ajuste, o kit é o sugerido, a cotação vencedora é a mais barata e a mão de obra é R$ 600 por kWp", () => {
    const e = entradasDoRascunho(pronto(), catalogo);
    const r = calcularProposta(e);
    assert.equal(e.kit.modulos, r.sugerido.modulos);
    assert.equal(e.kit.estruturas, e.kit.modulos);
    assert.equal(e.cotacaoVencedoraId, "b");
    assert.equal(e.maoDeObra, Math.round(r.potenciaKwp * 60_000));
    assert.equal(e.irradiacaoMensalDaCidade, cidades[0]!.irradiacaoMensal);
  });
  it("módulos, inversor e quantidades editadas, a cotação escolhida e a mão de obra manual valem no lugar da sugestão", () => {
    const e = entradasDoRascunho({ ...pronto(), modulos: 20, inversorKw: 10, ajustes: { estruturas: 18, inversores: 2 }, cotacaoId: "a", maoDeObra: 500_000 }, catalogo);
    assert.deepEqual(e.kit, { modulos: 20, inversorKw: 10, inversores: 2, estruturas: 18, protecoes: 1 });
    assert.equal(e.cotacaoVencedoraId, "a");
    assert.equal(e.maoDeObra, 500_000);
  });
  it("sem inversor escolhido, o kit acompanha a potência dos módulos: vários inversores quando um só não basta", () => {
    const e = entradasDoRascunho({ ...pronto(), modulos: 200 }, catalogo);
    assert.deepEqual([e.kit.inversorKw, e.kit.inversores], [75, 2]);
    assert.equal(validarKit(e.kit, calcularProposta(e).potenciaKwp), null);
  });
  it("com o porte do inversor escolhido, a quantidade mínima acompanha os módulos; a quantidade editada vale", () => {
    assert.equal(entradasDoRascunho({ ...pronto(), modulos: 40, inversorKw: 10 }, catalogo).kit.inversores, 2);
    assert.equal(entradasDoRascunho({ ...pronto(), modulos: 40, inversorKw: 10, ajustes: { inversores: 1 } }, catalogo).kit.inversores, 1);
  });
  it("uma cotação que não existe mais cai na mais barata", () => {
    assert.equal(entradasDoRascunho({ ...pronto(), cotacaoId: "sumiu" }, catalogo).cotacaoVencedoraId, "b");
  });
  it("o caminho de volta (nova versão) devolve as mesmas entradas, com as contas", () => {
    const original = entradasDoRascunho({ ...pronto(), modulos: 12, ajustes: { protecoes: 2 }, cotacaoId: "a", maoDeObra: 410_000, itensDePreco: [{ id: "lucro", nome: "Lucro", tipo: "percentual-do-preco", valor: 3000, comissao: false, lucro: true }], condicao: { tipo: "avista", descontoBp: 500 } }, catalogo);
    const volta = entradasDoRascunho(rascunhoDasEntradas(original, { empresa: "waze", leadId: "l1", cidadeId: "manaus", tipoDeTelhado: "Laje", validadeDias: 20 }), catalogo);
    assert.deepEqual(volta, original);
  });
});

describe("o que falta para avançar na Nova proposta", () => {
  const pendencia = (r: ReturnType<typeof pronto>, ate: number) => {
    const entradas = entradasDoRascunho(r, catalogo);
    return pendenciaDoRascunho(r, entradas, calcularProposta(entradas), ate);
  };
  it("sem lead, para na etapa 1; sem conta, consumo, tarifa, crédito fechando em 100% ou cidade, na etapa 2", () => {
    assert.deepEqual(pendencia(rascunhoInicial("waze"), 1), { etapa: 0, campo: "leadId" });
    assert.equal(pendencia(pronto(), 6), null);
    assert.deepEqual(pendencia({ ...pronto(), contas: [] }, 2), { etapa: 1, campo: "contas" });
    assert.deepEqual(pendencia({ ...pronto(), contas: [conta({ consumoMedioKwh: 0 })] }, 2), { etapa: 1, campo: "consumo" });
    assert.deepEqual(pendencia({ ...pronto(), contas: [conta({ tarifa: 0 })] }, 2), { etapa: 1, campo: "tarifa" });
    assert.deepEqual(pendencia({ ...pronto(), contas: [conta({ creditoPct: 60 })] }, 2), { etapa: 1, campo: "creditos" });
    assert.deepEqual(pendencia({ ...pronto(), cidadeId: "" }, 2), { etapa: 1, campo: "cidadeId" });
  });
  it("sem módulo ou sem inversor, não passa do Dimensionamento; o erro vai no campo", () => {
    assert.deepEqual(pendencia({ ...pronto(), modulos: 0 }, 3), { etapa: 2, campo: "modulos" });
    assert.equal(pendencia({ ...pronto(), modulos: 0 }, 2), null);
  });
  it("módulo de 0 Wp trava o Dimensionamento, com o erro no campo da potência do módulo", () => {
    const r = { ...pronto(), premissas: { ...pronto().premissas, potenciaDoModuloWp: 0 }, modulos: 8 };
    assert.deepEqual(pendencia(r, 3), { etapa: 2, campo: "potenciaDoModulo" });
    assert.equal(pendencia(r, 2), null);
    // sem módulos editados, o 0 Wp zera a sugestão: ainda assim o erro é o da potência do módulo, não o dos módulos
    assert.deepEqual(pendencia({ ...pronto(), premissas: { ...pronto().premissas, potenciaDoModuloWp: 0 } }, 3), { etapa: 2, campo: "potenciaDoModulo" });
  });
  it("preço acima do teto trava o Preço, no campo dos itens", () => {
    const r = { ...pronto(), maoDeObra: 9_999_999_999, itensDePreco: [{ id: "f", nome: "Fixo", tipo: "fixo" as const, valor: 9_999_999_999, comissao: false, lucro: false }] };
    assert.deepEqual(pendencia(r, 5), { etapa: 4, campo: "itens" });
  });
  it("zero inversores: o Kit abre, mas não deixa passar nem salvar, e o foco é o campo de inversores", () => {
    const r = { ...pronto(), ajustes: { inversores: 0 } };
    assert.equal(pendencia(r, 3), null);
    assert.deepEqual(pendencia(r, 4), { etapa: 3, campo: "inversores" });
    assert.deepEqual(pendencia(r, 6), { etapa: 3, campo: "inversores" });
  });
  it("capacidade total abaixo da potência dos módulos também trava", () => {
    const r = { ...pronto(), modulos: 40, inversorKw: 10, ajustes: { inversores: 1 } };
    assert.deepEqual(pendencia(r, 4), { etapa: 3, campo: "inversores" });
    assert.equal(pendencia({ ...r, ajustes: { inversores: 2 } }, 6), null);
  });
  it("sem cotação vencedora (catálogo vazio), não salva", () => {
    const r = pronto();
    const entradas = entradasDoRascunho(r, { cidades, cotacoes: [] });
    assert.deepEqual(pendenciaDoRascunho(r, entradas, calcularProposta(entradas), 6), { etapa: 3, campo: "cotacao" });
  });
});

describe("preço e condições do assistente (Figma 07J)", () => {
  it("a margem é a soma dos percentuais do preço e pôr outra margem preserva os demais itens", () => {
    assert.equal(margemDosItens(ITENS_DE_PRECO_PADRAO), 2500);
    const itens = comMargem([...ITENS_DE_PRECO_PADRAO, { id: "fixo", nome: "Taxa", tipo: "fixo", valor: 100_000, comissao: false, lucro: false }], 3000);
    assert.equal(margemDosItens(itens), 3000);
    assert.equal(itens.filter((i) => i.tipo === "percentual-do-preco").length, 2);
    assert.ok(itens.some((i) => i.id === "fixo"));
    assert.equal(margemDosItens(comMargem([], 300)), 300, "a comissão não passa da margem pedida");
  });
  it("outros custos entram no preço como item fixo e voltam como campo na nova versão", () => {
    const r = { ...pronto(), outrosCustos: 740_000 };
    const entradas = entradasDoRascunho(r, catalogo);
    assert.ok(entradas.itensDePreco.some((i) => i.id === ID_OUTROS_CUSTOS && i.tipo === "fixo" && i.valor === 740_000));
    const sem = calcularProposta(entradasDoRascunho(pronto(), catalogo)).preco;
    assert.ok(calcularProposta(entradas).preco.valor > sem.valor, "o preço sobe");
    const volta = rascunhoDasEntradas(entradas, { empresa: "waze", leadId: "l1", cidadeId: "manaus", tipoDeTelhado: "Laje", validadeDias: 15 });
    assert.equal(volta.outrosCustos, 740_000);
    assert.ok(!volta.itensDePreco.some((i) => i.id === ID_OUTROS_CUSTOS));
  });
});

describe("materiais avulsos e cotações dos itens a cotar (Figma 07D e 07E)", () => {
  const avulso = (parcial: Partial<MaterialAvulso> = {}): MaterialAvulso => ({ id: "m1", descricao: "Cabo solar 6 mm²", detalhe: "CAB-6V", origem: "estoque", selo: "Estoque · 950 m", unidade: "m", quantidade: 300, unitario: 980, ...parcial });
  it("o custo dos avulsos soma os com preço e a cotação escolhida dos a cotar, e entra no preço como item fixo", () => {
    const aCotar = avulso({ id: "m2", descricao: "Medidor", origem: "acotar", selo: "A cotar", unitario: null, quantidade: 1 });
    const r = { ...pronto(), materiais: [avulso(), aCotar], cotacoesAvulsas: [{ id: "q1", fornecedor: "Norte", estado: "registrada" as const, total: 780_000, prazoDias: 10, em: "2026-12-20" }], cotacaoAvulsaId: "q1" };
    assert.equal(custoDosAvulsos(r), 300 * 980 + 780_000);
    assert.equal(itensACotar(r.materiais).length, 1);
    assert.equal(custoDosAvulsos({ ...r, cotacaoAvulsaId: null }), 300 * 980);
    assert.equal(custoDosAvulsos({ ...r, materiais: [avulso()] }), 300 * 980, "sem itens a cotar, a cotação avulsa não pesa");
    assert.equal(entradasDoRascunho(r, catalogo).itensDePreco.find((i) => i.id === ID_MATERIAIS_AVULSOS)?.valor, 300 * 980 + 780_000);
    assert.ok(!entradasDoRascunho(pronto(), catalogo).itensDePreco.some((i) => i.id === ID_MATERIAIS_AVULSOS));
  });
  it("cotação pedida e sem resposta não vale nada", () => {
    const r = { ...pronto(), materiais: [avulso({ origem: "acotar", unitario: null })], cotacoesAvulsas: [{ id: "q", fornecedor: "X", estado: "aguardando" as const, total: null, prazoDias: null, em: "2026-12-20" }], cotacaoAvulsaId: "q" };
    assert.equal(custoDosAvulsos(r), 0);
  });
});
