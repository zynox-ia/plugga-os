import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  avisoDeCopia,
  cepFormatado,
  documentoFormatado,
  linksDoTelefone,
  ruaDoFornecedor,
  hrefDeFornecedores,
  lerFiltrosDeFornecedores,
  mascaraDocumento,
  nomeDoFornecedor,
} from "../app/lib/fornecedores.ts";

describe("lerFiltrosDeFornecedores", () => {
  it("aceita só situação e categoria conhecidas e corta a busca", () => {
    assert.deepEqual(lerFiltrosDeFornecedores({}), { busca: undefined, situacao: "todos" });
    assert.deepEqual(lerFiltrosDeFornecedores({ busca: "  solar ", situacao: "inativos", categoria: "kit_solar" }), { busca: "solar", situacao: "inativos", categoria: "kit_solar" });
    assert.deepEqual(lerFiltrosDeFornecedores({ situacao: "qualquer", categoria: "carro" }), { busca: undefined, situacao: "todos" });
    assert.equal(lerFiltrosDeFornecedores({ busca: "x".repeat(200) }).busca?.length, 150);
  });
});

describe("hrefDeFornecedores", () => {
  it("leva os filtros e a ficha no endereço, sem o padrão 'todos'", () => {
    assert.equal(hrefDeFornecedores({ situacao: "todos" }), "/suprimentos/fornecedores");
    assert.equal(hrefDeFornecedores({ busca: "Solar Tec", situacao: "ativos", categoria: "servico" }, "abc"),
      "/suprimentos/fornecedores?busca=Solar+Tec&situacao=ativos&categoria=servico&fornecedor=abc");
  });
});

describe("documento", () => {
  it("formata pelo tamanho: 11 é CPF, 14 é CNPJ", () => {
    assert.equal(documentoFormatado("99999001000159"), "99.999.001/0001-59");
    assert.equal(documentoFormatado("99999900100"), "999.999.001-00");
    assert.equal(documentoFormatado(null), null);
  });

  it("mascara enquanto se digita e passa de CPF para CNPJ no 12º dígito", () => {
    assert.equal(mascaraDocumento("4829"), "482.9");
    assert.equal(mascaraDocumento("99999900100"), "999.999.001-00");
    assert.equal(mascaraDocumento("999990010001"), "99.999.001/0001-");
    assert.equal(mascaraDocumento("99.999.001/0001-59999"), "99.999.001/0001-59");
  });
});

describe("textos da lista", () => {
  it("usa o fantasia quando existe", () => {
    assert.equal(nomeDoFornecedor({ nome: "Solartec Distribuidora Ltda.", nomeFantasia: "Solartec" }), "Solartec");
    assert.equal(nomeDoFornecedor({ nome: "João Batista", nomeFantasia: null }), "João Batista");
  });
});

describe("ficha rica do fornecedor (PLU-334)", () => {
  it("endereço: CEP formatado, rua com número e complemento", () => {
    assert.equal(cepFormatado("69000000"), "69000-000");
    assert.equal(cepFormatado(null), null);
    assert.equal(ruaDoFornecedor({ logradouro: "Av. Teste", numero: "120", complemento: "sala 3" }), "Av. Teste, 120 · sala 3");
    assert.equal(ruaDoFornecedor({ logradouro: null, numero: null, complemento: null }), null);
  });

  it("telefone vira Ligar e WhatsApp com o 55 uma vez só", () => {
    assert.deepEqual(linksDoTelefone("92999990001"), { ligar: "tel:+5592999990001", whatsapp: "https://wa.me/5592999990001" });
    assert.deepEqual(linksDoTelefone("5592999990001"), { ligar: "tel:+5592999990001", whatsapp: "https://wa.me/5592999990001" });
    assert.equal(linksDoTelefone("123"), null);
    assert.equal(linksDoTelefone(null), null);
  });

  it("o aviso de cópia concorda com o campo", () => {
    assert.equal(avisoDeCopia("Chave PIX"), "Chave PIX copiada.");
    assert.equal(avisoDeCopia("Dados bancários"), "Dados bancários copiados.");
    assert.equal(avisoDeCopia("E-mail"), "E-mail copiado.");
  });
});
