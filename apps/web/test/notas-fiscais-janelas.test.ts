import assert from "node:assert/strict";
import { describe, it } from "node:test";

import type { NotaFiscal } from "../app/lib/notas-fiscais.ts";
import {
  apoioDaNotaNaFaixa,
  apoioDoLancamento,
  avisoDaNotaAdicionada,
  avisoDaNotaCancelada,
  avisoDaNotaCorrigida,
  avisoDaNotaExcluida,
  avisoDaNotaVinculada,
  chaveEmGrupos,
  diaDaEmissaoComAno,
  filtrarLancamentos,
  lancamentosParaVincular,
  linhasDoCancelamento,
  linhasDaExclusao,
  mesmoValorDaNota,
  motivoDaVinculacao,
  motivoDoCancelamento,
  quantosArquivos,
  rotuloDoDownload,
  rotuloDoLancamentoNoCampo,
  seloDaNota,
  subtituloDaEdicao,
  subtituloDaNota,
  tituloDaNota,
  valorDoCampo,
  valorNoCampo,
  type LancamentoDasOpcoes,
} from "../app/lib/notas-fiscais-janelas.ts";

/** Notas INVENTADAS; nada de cliente ou valor real. */
const nota = (parcial: Partial<NotaFiscal> = {}): NotaFiscal => ({
  id: "n-1", tipo: "entrada", empresa: "plugga", modelo: "nfse", numero: "1042", serie: "1", chaveDeAcesso: null, emitidaEm: "2026-12-21", valor: "750.00",
  contraparte: { id: "c-1", nome: "Cliente de Exemplo", papel: "cliente" }, lancamento: null, arquivo: null, registradaEm: "2026-12-21", registradaPor: "Alguém",
  pode: { corrigir: true, cancelar: true, excluir: true }, ...parcial,
});

const lancamento = (parcial: Partial<LancamentoDasOpcoes> = {}): LancamentoDasOpcoes => ({
  id: "l-1", codigo: "CR-0022", empresa: "plugga", contraparteId: "c-1", descricao: "Serviço de exemplo", valor: "750.00", vencimento: "2027-01-05", etapa: "gerada", notaNumero: null, liquidadoEm: null, ...parcial,
});

describe("textos da nota nas janelas (PLU-361, Figma 05E)", () => {
  it("o título leva o modelo e o número; a empresa leva a série quando tem", () => {
    assert.equal(tituloDaNota(nota()), "NFS-e nº 1042");
    assert.equal(tituloDaNota(nota({ modelo: "nfe", numero: "318" })), "NF-e nº 318");
    assert.equal(tituloDaNota(nota({ modelo: "outra" })), "Nota nº 1042");
    assert.equal(subtituloDaNota(nota()), "Plugga · série 1");
    assert.equal(subtituloDaNota(nota({ empresa: "waze", serie: null })), "Waze Energia");
    assert.equal(subtituloDaEdicao(nota()), "NFS-e nº 1042 · Plugga · série 1");
  });

  it("o dia da emissão com o ano e o selo: Emitida, Recebida ou Cancelada", () => {
    assert.equal(diaDaEmissaoComAno("2026-12-21"), "21 dez 2026");
    assert.deepEqual(seloDaNota(nota()), { rotulo: "Emitida", tom: "emitida", dia: "21 dez 2026" });
    assert.deepEqual(seloDaNota(nota({ tipo: "saida" })), { rotulo: "Recebida", tom: "recebida", dia: "21 dez 2026" });
    assert.equal(seloDaNota(nota({ cancelada: { em: "2026-12-22", motivo: "x", por: "y" } })).rotulo, "Cancelada");
  });

  it("a chave sai em grupos de quatro, sem espaço sobrando", () => {
    assert.equal(chaveEmGrupos("13261204881200010042"), "1326 1204 8812 0001 0042");
    assert.equal(chaveEmGrupos("1326 1204 88"), "1326 1204 88");
    assert.equal(chaveEmGrupos("123"), "123");
    assert.equal(chaveEmGrupos(""), "");
  });

  it("o botão de baixar diz o formato do arquivo; sem arquivo, não há botão nem contagem", () => {
    assert.equal(rotuloDoDownload(nota()), null);
    assert.equal(rotuloDoDownload(nota({ arquivo: { nome: "a.pdf", formato: "pdf", tamanho: 10 } })), "Baixar PDF");
    assert.equal(rotuloDoDownload(nota({ arquivo: { nome: "a.xml", formato: "xml", tamanho: 10 } })), "Baixar XML");
    assert.equal(quantosArquivos(nota()), 0);
    assert.equal(quantosArquivos(nota({ arquivo: { nome: "a.pdf", formato: "pdf", tamanho: 10 } })), 1);
  });
});

describe("avisos que a página mostra (PLU-361)", () => {
  it("um aviso por ação, com o número da nota", () => {
    const n = nota();
    assert.equal(avisoDaNotaAdicionada(n), "Nota nº 1042 adicionada.");
    assert.equal(avisoDaNotaCorrigida(n), "Nota nº 1042 atualizada.");
    assert.equal(avisoDaNotaVinculada(n, "CR-0022"), "Nota nº 1042 vinculada a CR-0022.");
    assert.equal(avisoDaNotaCancelada(n), "Nota nº 1042 cancelada.");
    assert.equal(avisoDaNotaExcluida(n), "Nota nº 1042 excluída.");
  });
});

describe("valor no campo da janela (PLU-361, Figma 05D)", () => {
  it("o decimal da API vira o texto do campo e volta", () => {
    assert.equal(valorNoCampo("12390.00"), "12.390,00");
    assert.equal(valorNoCampo("4.5"), "4,50");
    assert.equal(valorNoCampo("750"), "750,00");
    assert.equal(valorNoCampo(""), "");
    assert.equal(valorNoCampo("abc"), "");
    assert.equal(valorDoCampo("12.390,00"), "12390.00");
    assert.equal(valorDoCampo("R$ 750,00"), "750.00");
    assert.equal(valorDoCampo("0,50"), "0.50");
    assert.equal(valorDoCampo(""), "");
    assert.equal(valorDoCampo("12,3"), "");
  });

  it("o lançamento no campo leva o código e o valor", () => {
    assert.equal(rotuloDoLancamentoNoCampo({ codigo: "CR-0002", valor: "12390.00" }), "CR-0002 · R$ 12.390,00");
  });
});

describe("vincular lançamento (PLU-361, Figma 05F)", () => {
  const n = nota();

  it("a faixa da nota diz o modelo, o número e quando foi emitida (ou recebida)", () => {
    assert.equal(apoioDaNotaNaFaixa(n), "NFS-e nº 1042 · emitida em 21 dez");
    assert.equal(apoioDaNotaNaFaixa(nota({ tipo: "saida", modelo: "nfe" })), "NF-e nº 1042 · recebida em 21 dez");
  });

  it("só entram os lançamentos da mesma empresa e sem nota; o de mesmo valor vai na frente, depois os que vencem primeiro", () => {
    const lista = [
      lancamento({ id: "a", codigo: "CR-0024", valor: "1200.00", vencimento: "2027-01-12" }),
      lancamento({ id: "b", codigo: "CR-0023", valor: "420.00", vencimento: "2027-01-05" }),
      lancamento({ id: "c", codigo: "CR-0022", valor: "750.00", vencimento: "2026-12-16" }),
      lancamento({ id: "d", codigo: "CR-0030", valor: "750.00", empresa: "waze" }),
      lancamento({ id: "e", codigo: "CR-0031", valor: "750.00", notaNumero: "900" }),
    ];
    assert.deepEqual(lancamentosParaVincular(lista, n).map((l) => l.id), ["c", "b", "a"]);
    assert.deepEqual(lancamentosParaVincular([], n), []);
  });

  it("o mesmo valor compara em centavos, sem erro de ponto flutuante", () => {
    assert.equal(mesmoValorDaNota(n, lancamento({ valor: "750.0" })), true);
    assert.equal(mesmoValorDaNota(n, lancamento({ valor: "750.01" })), false);
    assert.equal(mesmoValorDaNota(nota({ valor: "0.30" }), lancamento({ valor: "0.3" })), true);
  });

  it("a busca acha pelo código ou pela descrição, sem acento nem caixa", () => {
    const lista = [lancamento({ codigo: "CR-0022", descricao: "Consultoria avulsa" }), lancamento({ id: "x", codigo: "CR-0023", descricao: "Visita técnica" })];
    assert.equal(filtrarLancamentos(lista, "").length, 2);
    assert.deepEqual(filtrarLancamentos(lista, "0023").map((l) => l.codigo), ["CR-0023"]);
    assert.deepEqual(filtrarLancamentos(lista, "TECNICA").map((l) => l.codigo), ["CR-0023"]);
    assert.deepEqual(filtrarLancamentos(lista, "consultoria").map((l) => l.codigo), ["CR-0022"]);
    assert.deepEqual(filtrarLancamentos(lista, "nada"), []);
  });

  it("o apoio diz quando vence, quando venceu, ou que já foi recebido", () => {
    assert.equal(apoioDoLancamento(lancamento({ vencimento: "2027-01-05" }), "2026-12-21"), "CR-0022 · vence em 5 jan");
    assert.equal(apoioDoLancamento(lancamento({ vencimento: "2026-12-21" }), "2026-12-21"), "CR-0022 · vence em 21 dez");
    assert.equal(apoioDoLancamento(lancamento({ vencimento: "2026-12-16" }), "2026-12-21"), "CR-0022 · venceu em 16 dez");
    assert.equal(apoioDoLancamento(lancamento({ vencimento: "2026-12-16", etapa: "recebida" }), "2026-12-21"), "CR-0022 · recebido · venceu em 16 dez");
    assert.equal(apoioDoLancamento(lancamento({ vencimento: "2027-01-05", etapa: "recebida", liquidadoEm: "2026-12-16" }), "2026-12-21"), "CR-0022 · recebido em 16 dez");
  });

  it("o motivo automático da correção diz o código do lançamento", () => {
    assert.equal(motivoDaVinculacao("CR-0022"), "Vinculada ao lançamento CR-0022.");
  });
});

describe("cancelar e excluir (PLU-361, Figma 05G e 05H)", () => {
  it("o cancelamento exige motivo; espaços sobrando viram um só; o limite é o da API", () => {
    assert.deepEqual(motivoDoCancelamento("  Emitida   em  duplicidade "), { motivo: "Emitida em duplicidade" });
    assert.match(motivoDoCancelamento("").erro ?? "", /Escolha o motivo/);
    assert.match(motivoDoCancelamento("   ").erro ?? "", /Escolha o motivo/);
    assert.equal(motivoDoCancelamento("a".repeat(500)).motivo?.length, 500);
    assert.match(motivoDoCancelamento("a".repeat(501)).erro ?? "", /500/);
  });

  it("o texto do pop-up muda se a nota não tem lançamento para soltar", () => {
    assert.deepEqual(linhasDoCancelamento(nota({ lancamento: { id: "l", codigo: "CR-1", descricao: "d", valor: "1.00", vencimento: "2027-01-01", situacao: "Aberta" } })),
      { primeira: "A nº 1042 sai dos totais e se solta", segunda: "do lançamento. Não dá para desfazer." });
    assert.deepEqual(linhasDoCancelamento(nota()), { primeira: "A nº 1042 sai dos totais.", segunda: "Não dá para desfazer." });
  });

  it("a exclusão não pede motivo: o texto só diz que é para nota registrada por engano", () => {
    assert.deepEqual(linhasDaExclusao(nota()), { primeira: "A nº 1042 some da lista. Use só", segunda: "se ela foi registrada por engano." });
  });
});
