import assert from "node:assert/strict";
import { describe, it } from "node:test";

import type { CidadeDaProposta, ClienteParaProposta } from "../app/lib/propostas.ts";
import {
  aoEscolherCidade,
  aoEscolherProjeto,
  consumoDoRascunho,
  entradasDoRascunho,
  mediaDaIrradiacao,
  pendenciaDoRascunho,
  rascunhoDasEntradas,
  rascunhoInicial,
  trocarModoDeConsumo,
  trocarTipoDeCondicao,
} from "../app/lib/propostas-rascunho.ts";
import { calcularProposta, validarKit, type CotacaoDeFornecedor } from "../app/lib/propostas-solar.ts";

const cidades: CidadeDaProposta[] = [
  { id: "manaus", nome: "Manaus", uf: "AM", distribuidora: "Amazonas Energia", tarifa: 0.98, irradiacaoMensal: [4, 4, 4, 4, 5, 5, 5, 6, 6, 6, 5, 5] },
  { id: "boa-vista", nome: "Boa Vista", uf: "RR", distribuidora: "Roraima Energia", tarifa: 0.89, irradiacaoMensal: Array.from({ length: 12 }, () => 5.3) },
];
const clientes: ClienteParaProposta[] = [{ id: "c1", nome: "Mercado Boa Vista", projetos: [{ id: "p1", nome: "Cobertura", cidadeId: "manaus", tipoDeTelhado: "Laje", consumoMedioKwh: 800 }] }];
const cotacoes: CotacaoDeFornecedor[] = [
  { id: "a", fornecedor: "A", prazoDias: 10, frete: 95_000, modulo: 63_000, inversorPorKw: 88_000, estrutura: 14_500, protecao: 142_000 },
  { id: "b", fornecedor: "B", prazoDias: 7, frete: 20_000, modulo: 61_500, inversorPorKw: 91_000, estrutura: 15_000, protecao: 136_000 },
];
const catalogo = { cidades, cotacoes };

describe("o rascunho da Nova proposta", () => {
  it("começa vazio, com as premissas padrão, margem de 25% e pagamento parcelado", () => {
    const r = rascunhoInicial("waze");
    assert.equal(r.empresa, "waze");
    assert.equal(r.clienteId, "");
    assert.equal(r.premissas.rendimento, 0.8);
    assert.equal(r.margemBp, 2500);
    assert.equal(r.condicao.tipo, "parcelado");
    assert.equal(r.validadeDias, 15);
  });
  it("escolher o projeto traz cidade, telhado, consumo, tarifa, distribuidora e a irradiação média da cidade", () => {
    const r = aoEscolherProjeto(rascunhoInicial("waze"), clientes[0]!, clientes[0]!.projetos[0]!, cidades);
    assert.deepEqual([r.clienteId, r.projetoId, r.cidadeId, r.tipoDeTelhado, r.consumoMedioKwh, r.tarifa, r.distribuidora], ["c1", "p1", "manaus", "Laje", 800, 0.98, "Amazonas Energia"]);
    assert.equal(r.premissas.irradiacao, mediaDaIrradiacao(cidades[0]!));
    assert.equal(mediaDaIrradiacao(cidades[0]!), 4.92);
  });
  it("trocar a cidade refaz tarifa, distribuidora e irradiação, mas não mexe no consumo", () => {
    const r = aoEscolherCidade(aoEscolherProjeto(rascunhoInicial("waze"), clientes[0]!, clientes[0]!.projetos[0]!, cidades), cidades[1]!);
    assert.deepEqual([r.cidadeId, r.tarifa, r.distribuidora, r.premissas.irradiacao, r.consumoMedioKwh], ["boa-vista", 0.89, "Roraima Energia", 5.3, 800]);
  });
  it("o consumo vale a média nos 12 meses ou os 12 valores informados; trocar de modo leva os números junto", () => {
    const r = { ...rascunhoInicial("waze"), consumoMedioKwh: 600 };
    assert.deepEqual(consumoDoRascunho(r), Array.from({ length: 12 }, () => 600));
    const meses = trocarModoDeConsumo(r, "meses");
    assert.deepEqual(meses.consumoMeses, Array.from({ length: 12 }, () => 600));
    const editado = { ...meses, consumoMeses: [500, 550, 600, 600, 600, 600, 600, 600, 600, 650, 700, 700] };
    assert.equal(consumoDoRascunho(editado)[0], 500);
    assert.equal(trocarModoDeConsumo(editado, "media").consumoMedioKwh, 608);
  });
  it("trocar o tipo de condição põe os valores padrão do novo tipo", () => {
    assert.deepEqual(trocarTipoDeCondicao("avista"), { tipo: "avista", descontoBp: 300 });
    assert.deepEqual(trocarTipoDeCondicao("parcelado"), { tipo: "parcelado", entradaBp: 3000, parcelas: 6 });
    assert.deepEqual(trocarTipoDeCondicao("financiamento"), { tipo: "financiamento", entradaBp: 2000, parcelas: 48, taxaMensalBp: 149 });
  });
});

describe("do rascunho às entradas das contas", () => {
  const pronto = () => aoEscolherProjeto(rascunhoInicial("waze"), clientes[0]!, clientes[0]!.projetos[0]!, cidades);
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
    assert.equal(e.kit.inversorKw, 75);
    assert.equal(e.kit.inversores, 2);
    assert.equal(validarKit(e.kit, calcularProposta(e).potenciaKwp), null);
  });
  it("com o porte do inversor escolhido, a quantidade mínima acompanha os módulos; a quantidade editada vale", () => {
    const grande = entradasDoRascunho({ ...pronto(), modulos: 40, inversorKw: 10 }, catalogo);
    assert.equal(grande.kit.inversores, 2);
    assert.equal(entradasDoRascunho({ ...pronto(), modulos: 40, inversorKw: 10, ajustes: { inversores: 1 } }, catalogo).kit.inversores, 1);
  });
  it("uma cotação que não existe mais cai na mais barata", () => {
    assert.equal(entradasDoRascunho({ ...pronto(), cotacaoId: "sumiu" }, catalogo).cotacaoVencedoraId, "b");
  });
  it("o caminho de volta (nova versão) devolve as mesmas entradas", () => {
    const original = entradasDoRascunho({ ...pronto(), modulos: 12, ajustes: { protecoes: 2 }, cotacaoId: "a", maoDeObra: 410_000, margemBp: 3000, condicao: { tipo: "avista", descontoBp: 500 } }, catalogo);
    const volta = entradasDoRascunho(rascunhoDasEntradas(original, { empresa: "waze", clienteId: "c1", projetoId: "p1", cidadeId: "manaus", distribuidora: "Amazonas Energia", tipoDeTelhado: "Laje", validadeDias: 20 }), catalogo);
    assert.deepEqual(volta, original);
  });
});

describe("o que falta para avançar na Nova proposta", () => {
  const pronto = () => aoEscolherProjeto(rascunhoInicial("waze"), clientes[0]!, clientes[0]!.projetos[0]!, cidades);
  const pendencia = (r: ReturnType<typeof pronto>, ate: number) => {
    const entradas = entradasDoRascunho(r, catalogo);
    return pendenciaDoRascunho(r, entradas, calcularProposta(entradas), ate);
  };
  it("sem cliente e projeto, para na etapa 1, no campo que falta; sem consumo, tarifa ou cidade, na etapa 2", () => {
    assert.deepEqual(pendencia(rascunhoInicial("waze"), 1), { etapa: 0, campo: "clienteId" });
    assert.deepEqual(pendencia({ ...rascunhoInicial("waze"), clienteId: "c1" }, 1), { etapa: 0, campo: "projetoId" });
    assert.equal(pendencia(pronto(), 6), null);
    assert.deepEqual(pendencia({ ...pronto(), consumoMedioKwh: 0 }, 2), { etapa: 1, campo: "consumo" });
    assert.deepEqual(pendencia({ ...pronto(), tarifa: 0 }, 2), { etapa: 1, campo: "tarifa" });
    assert.deepEqual(pendencia({ ...pronto(), cidadeId: "" }, 2), { etapa: 1, campo: "cidadeId" });
  });
  it("sem módulo ou sem inversor, não passa do Dimensionamento; o erro vai no campo", () => {
    assert.deepEqual(pendencia({ ...pronto(), modulos: 0 }, 3), { etapa: 2, campo: "modulos" });
    assert.equal(pendencia({ ...pronto(), modulos: 0 }, 2), null);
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
