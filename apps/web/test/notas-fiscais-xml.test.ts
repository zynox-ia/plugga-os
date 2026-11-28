import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { dadosDaNfe } from "@plugga/shared";

import { empresaPeloNome, preencherComANfe } from "../app/lib/notas-fiscais-xml.ts";
import type { CamposDaNota, ContraparteDaNota } from "../app/lib/notas-fiscais.ts";

/** Contrapartes INVENTADAS, no formato que a API devolve. */
const CONTRAPARTES_DE_EXEMPLO: readonly ContraparteDaNota[] = [
  { id: "c-ponte", nome: "Mercado Ponte Nova", papel: "cliente", cidade: "Manaus", uf: "AM" },
  { id: "f-cabos", nome: "Distribuidora Amazônia Cabos", papel: "fornecedor", cidade: "Manaus", uf: "AM" },
  { id: "f-solar", nome: "Solar Peças Distribuidora", papel: "fornecedor", cidade: "São Paulo", uf: "SP" },
];

/** Uma NF-e INVENTADA, só com a estrutura que a regra lê (nada de nota real). */
function nfe({ numero = "000045901", emissao = "<dhEmi>2026-11-20T10:15:00-04:00</dhEmi>", valor = "8432.17", emitente = "Distribuidora Amazônia Cabos", destinatario = "Waze Energia", prefixo = "" } = {}) {
  const t = (nome: string, conteudo: string) => `<${prefixo}${nome}>${conteudo}</${prefixo}${nome}>`;
  return `<?xml version="1.0" encoding="UTF-8"?>
<${prefixo}nfeProc xmlns${prefixo ? `:${prefixo.slice(0, -1)}` : ""}="http://www.portalfiscal.inf.br/nfe" versao="4.00">
  <${prefixo}NFe><${prefixo}infNFe Id="NFe00000000000000000000000000000000000000000000" versao="4.00">
    ${t("ide", `${t("cUF", "13")}${t("nNF", numero)}${emissao.replace(/<(\/?)(\w)/g, `<$1${prefixo}$2`)}`)}
    ${t("emit", `${t("CNPJ", "00000000000000")}${t("xNome", emitente)}`)}
    ${t("dest", `${t("CNPJ", "11111111111111")}${t("xNome", destinatario)}`)}
    ${t("total", t("ICMSTot", `${t("vProd", "1.00")}${t("vNF", valor)}`))}
  </${prefixo}infNFe></${prefixo}NFe>
</${prefixo}nfeProc>`;
}

const CHAVE = "13261100000000000191550010000459011000459019";
const vazios = (parcial: Partial<CamposDaNota> = {}): CamposDaNota => ({
  tipo: "entrada", empresa: "", numero: "", emitidaEm: "2026-11-27", valor: "", contraparteId: "", lancamento: "", arquivo: null, ...parcial,
});
const contexto = (tocados: string[] = []) => ({ contrapartes: CONTRAPARTES_DE_EXEMPLO, tocados: new Set(tocados) as Set<never> });

describe("empresa do grupo pelo nome (PLU-361)", () => {
  it("a empresa do grupo pelo nome", () => {
    assert.equal(empresaPeloNome("Waze Energia Ltda"), "waze");
    assert.equal(empresaPeloNome("PLUGGA SERVIÇOS"), "plugga");
    assert.equal(empresaPeloNome("Distribuidora Amazônia Cabos"), null);
    assert.equal(empresaPeloNome(null), null);
  });
});

describe("o XML preenche o formulário (PLU-361)", () => {
  it("nota recebida pela Waze: vira saída, com empresa, número, emissão, valor e o fornecedor de nome igual", () => {
    const { campos, preenchidos } = preencherComANfe(vazios(), dadosDaNfe(nfe()), contexto());
    assert.deepEqual({ ...campos, arquivo: undefined }, { tipo: "saida", empresa: "waze", numero: "45901", emitidaEm: "2026-11-20", valor: "8432.17", contraparteId: "f-cabos", lancamento: "", arquivo: undefined });
    assert.deepEqual(preenchidos, ["tipo", "empresa", "numero", "emitidaEm", "valor", "contraparteId"]);
  });

  it("o XML de NF-e também leva o modelo, a série e a chave de acesso à nota (a API confere com o arquivo)", () => {
    const xml = nfe().replace(/Id="NFe\d+"/, `Id="NFe${CHAVE}"`).replace("<nNF>", "<serie>1</serie><nNF>");
    const { campos } = preencherComANfe(vazios(), dadosDaNfe(xml), contexto());
    assert.equal(campos.modelo, "nfe");
    assert.equal(campos.serie, "1");
    assert.equal(campos.chaveDeAcesso, CHAVE);
    // Sem série ou sem chave (não é uma NF-e inteira), o formulário não afirma nada disso.
    const semSerie = preencherComANfe(vazios(), dadosDaNfe(nfe()), contexto()).campos;
    assert.equal(semSerie.modelo, undefined);
    assert.equal(semSerie.serie, undefined);
    assert.equal(semSerie.chaveDeAcesso, undefined);
  });

  it("nota emitida pela Plugga: vira entrada, e o cliente só entra se o nome bater exatamente", () => {
    const igual = preencherComANfe(vazios({ tipo: "saida" }), dadosDaNfe(nfe({ emitente: "Plugga", destinatario: "Mercado Ponte Nova" })), contexto());
    assert.equal(igual.campos.tipo, "entrada");
    assert.equal(igual.campos.empresa, "plugga");
    assert.equal(igual.campos.contraparteId, "c-ponte");
    const parecido = preencherComANfe(vazios(), dadosDaNfe(nfe({ emitente: "Plugga", destinatario: "MERCADO PONTE NOVA LTDA" })), contexto());
    assert.equal(parecido.campos.contraparteId, "");
    assert.ok(!parecido.preenchidos.includes("contraparteId"));
  });

  it("não sobrescreve o que já foi digitado nem o que a pessoa mexeu", () => {
    const digitados = vazios({ tipo: "saida", numero: "777", valor: "10.00", contraparteId: "f-solar" });
    const { campos, preenchidos } = preencherComANfe(digitados, dadosDaNfe(nfe()), contexto(["emitidaEm"]));
    assert.equal(campos.numero, "777");
    assert.equal(campos.valor, "10.00");
    assert.equal(campos.contraparteId, "f-solar");
    assert.equal(campos.emitidaEm, "2026-11-27", "a emissão mexida pela pessoa fica");
    assert.deepEqual(preenchidos, ["empresa"]);
    // Empresa escolhida pela pessoa também fica.
    assert.equal(preencherComANfe(vazios({ tipo: "saida", empresa: "plugga" }), dadosDaNfe(nfe()), contexto(["empresa"])).campos.empresa, "plugga");
  });

  it("com cliente, fornecedor ou lançamento escolhidos, o tipo não muda", () => {
    const comCliente = preencherComANfe(vazios({ tipo: "entrada", contraparteId: "c-ponte" }), dadosDaNfe(nfe()), contexto());
    assert.equal(comCliente.campos.tipo, "entrada");
    assert.equal(comCliente.campos.contraparteId, "c-ponte");
  });

  it("sem dados (malformado, não NF-e) nada muda e nada é marcado como lido", () => {
    const antes = vazios();
    const { campos, preenchidos } = preencherComANfe(antes, dadosDaNfe("<quebrado"), contexto());
    assert.deepEqual(campos, antes);
    assert.deepEqual(preenchidos, []);
  });
});
