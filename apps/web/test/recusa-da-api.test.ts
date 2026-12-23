import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { fraseDaRecusa, recusaDaApi } from "../app/lib/recusa-da-api.ts";
import { errosDaApi as errosDoRelatorio } from "../app/lib/relatorios-novo.ts";
import { errosDaApi as errosDoCentroDeCusto } from "../app/lib/centro-de-custo-janelas.ts";
import { recusaDoRecebimento } from "../app/lib/lancamentos-receita.ts";
import { recusaDoLancamento } from "../app/lib/recusa-do-lancamento.ts";

// O envelope como `lerErro` entrega: a mensagem genérica quando há campo, e a frase da API só no campo.
const MENOR = "O valor é menor que o saldo de R$ 1.000,00: informe se o restante continua a receber ou é desconto.";
const comCampo = (porCampo: Record<string, string>) => ({ mensagem: "Confira os campos destacados.", porCampo });

describe("recusa da API numa janela", () => {
  it("o campo da janela recebe a frase e o alto fica vazio (a frase não se repete)", () => {
    assert.deepEqual(recusaDaApi(comCampo({ valor: MENOR }), ["valor"]), { porCampo: { valor: MENOR }, geral: null });
  });

  it("campo que a janela não tem vira o aviso do alto, com a frase da API", () => {
    assert.deepEqual(recusaDaApi(comCampo({ valor: MENOR }), []), { porCampo: {}, geral: MENOR });
    assert.equal(fraseDaRecusa(comCampo({ baixaId: "O recebimento não está mais ativo nesta cobrança." })), "O recebimento não está mais ativo nesta cobrança.");
  });

  it("campo aninhado entra uma vez só, com ou sem a chave do pai que o envelope repete", () => {
    assert.equal(fraseDaRecusa(comCampo({ "diferenca.tipo": "Escolha a diferença.", diferenca: "Escolha a diferença." })), "Escolha a diferença.");
    assert.deepEqual(recusaDaApi(comCampo({ "itens.0.quantidade": "Passa do usado.", itens: "Passa do usado." }), ["quantidade"]), { porCampo: { quantidade: "Passa do usado." }, geral: null });
  });

  it("um campo mostrado e outro não: os dois aparecem", () => {
    assert.deepEqual(recusaDaApi(comCampo({ valor: MENOR, saldoEsperado: "O saldo mudou." }), ["valor"]), { porCampo: { valor: MENOR }, geral: "O saldo mudou." });
  });

  it("sem campo, vale a mensagem da API", () => {
    assert.deepEqual(recusaDaApi({ mensagem: "O recebimento mudou: atualize a página.", porCampo: {} }, ["valor"]), { porCampo: {}, geral: "O recebimento mudou: atualize a página." });
  });

  it("Centro de custo e Relatórios não dizem 'campos destacados' sem destacar nada", () => {
    assert.equal(errosDoCentroDeCusto(comCampo({ saldoEsperado: "O saldo mudou." }), ["quantidade"]).geral, "O saldo mudou.");
    assert.equal(errosDoRelatorio(comCampo({ desconhecido: "Relatório recusado." })).geral, "Relatório recusado.");
  });
});

describe("Registrar recebimento recusado", () => {
  const AVISO = "O comprovante já ficou anexado à cobrança.";

  it("a recusa do valor menor aparece só junto do campo", () => {
    assert.deepEqual(recusaDoRecebimento(comCampo({ valor: MENOR }), false), { porCampo: { valor: MENOR }, falha: null });
  });

  it("com comprovante anexado, avisa no alto que ele já ficou salvo", () => {
    assert.deepEqual(recusaDoRecebimento(comCampo({ valor: MENOR }), true), { porCampo: { valor: MENOR }, falha: AVISO });
    assert.equal(recusaDoRecebimento({ mensagem: "O recebimento mudou: atualize a página.", porCampo: {} }, true).falha, `O recebimento mudou: atualize a página. ${AVISO}`);
  });
});

describe("Novo e Editar lançamento", () => {
  it("o nome do campo da API vira o da janela, e o que a janela não tem vai para o alto", () => {
    assert.deepEqual(recusaDoLancamento(comCampo({ clienteId: "Escolha um cliente do cadastro." }), { despesa: false, novo: true, pedeMotivo: false }), { porCampo: { clientId: "Escolha um cliente do cadastro." }, geral: null });
    assert.deepEqual(recusaDoLancamento(comCampo({ motivo: "Diga o motivo." }), { despesa: true, novo: false, pedeMotivo: true }), { porCampo: { motivoDaCorrecao: "Diga o motivo." }, geral: null });
    assert.deepEqual(recusaDoLancamento(comCampo({ forma: "Escolha a forma." }), { despesa: false, novo: true, pedeMotivo: false }), { porCampo: {}, geral: "Escolha a forma." });
  });
});
