import assert from "node:assert/strict";
import test from "node:test";

import {
  contaInicialDoExtrato,
  corpoDaTarifa,
  corpoDasTarifas,
  descricaoSugeridaDaTarifa,
  detalheDaContaNoExtrato,
  diasDesdeALeitura,
  diferencaDaCorrecao,
  EXTRATO_MAX_BYTES,
  faixaDoLote,
  faixaDoMovimento,
  faltaNoLoteDeTarifas,
  linhasDoDesfazer,
  mensagemDaCorrecao,
  mesEAno,
  diferencaDaApi,
  motivosDaCorrecao,
  recebimentoCorrigido,
  motivoDaCorrecao,
  porqueNaoImporta,
  problemaDoArquivoDoExtrato,
  rotuloDaContaNaJanela,
  subtituloDaCorrecao,
  textoDaLeitura,
  valorDaJanela,
} from "../app/lib/janelas-da-conciliacao.ts";

const MOVIMENTO = "11111111-1111-4111-8111-111111111111";
const FORNECEDOR = "22222222-2222-4222-8222-222222222222";
const CATEGORIA = "33333333-3333-4333-8333-333333333333";
const OUTRO_MOVIMENTO = "44444444-4444-4444-8444-444444444444";
const marcada = { id: CATEGORIA, codigo: "2.01.01", nome: "Tarifas bancárias" };
const ultima = { id: FORNECEDOR, nome: "Itaú" };

// ---------------------------------------------------------------- 04B

test("o limite do extrato é o da API, 5 MiB", () => {
  assert.equal(EXTRATO_MAX_BYTES, 5 * 1024 * 1024);
});

test("quando o extrato da conta foi lido: hoje, há N dias ou nunca", () => {
  const hoje = "2026-12-21";
  assert.equal(textoDaLeitura("2026-12-21T15:00:00Z", hoje), "lido hoje");
  assert.equal(textoDaLeitura("2026-12-18T15:00:00Z", hoje), "lido há 3 dias");
  assert.equal(textoDaLeitura("2026-12-20T15:00:00Z", hoje), "lido há 1 dia");
  assert.equal(textoDaLeitura(undefined, hoje), "nunca lido");
  assert.equal(textoDaLeitura(null, hoje), "nunca lido");
  // Um instante que cai depois de hoje (relógio adiantado) não vira "há -1 dias".
  assert.equal(textoDaLeitura("2026-12-23T15:00:00Z", hoje), "lido hoje");
  assert.equal(diasDesdeALeitura("2026-12-16T15:00:00Z", hoje), 5);
  // O dia é o de Manaus (UTC-4): 01:00 UTC de 22/12 ainda é 21/12 lá, e 03:59 UTC de 21/12 ainda é 20/12.
  assert.equal(textoDaLeitura("2026-12-22T01:00:00Z", hoje), "lido hoje");
  assert.equal(textoDaLeitura("2026-12-21T03:59:00Z", hoje), "lido há 1 dia");
});

test("o detalhe do cartão traz a empresa e a leitura", () => {
  assert.equal(detalheDaContaNoExtrato("Plugga", "2026-12-18T15:00:00Z", "2026-12-21"), "Plugga · lido há 3 dias");
  assert.equal(detalheDaContaNoExtrato("Waze", undefined, "2026-12-21"), "Waze · nunca lido");
});

test("o arquivo do extrato: só .ofx, com conteúdo e até 5 MB", () => {
  assert.equal(problemaDoArquivoDoExtrato(null), "Escolha o arquivo OFX.");
  assert.equal(problemaDoArquivoDoExtrato({ name: "extrato.ofx", size: 1200 }), null);
  assert.equal(problemaDoArquivoDoExtrato({ name: "EXTRATO.OFX", size: 1200 }), null);
  assert.equal(problemaDoArquivoDoExtrato({ name: "extrato.ofx", size: EXTRATO_MAX_BYTES }), null);
  assert.equal(problemaDoArquivoDoExtrato({ name: "extrato.ofx", size: EXTRATO_MAX_BYTES + 1 }), "O arquivo passa de 5 MB.");
  assert.equal(problemaDoArquivoDoExtrato({ name: "extrato.ofx", size: 0 }), "O arquivo está vazio.");
  assert.match(problemaDoArquivoDoExtrato({ name: "extrato.pdf", size: 1200 }) ?? "", /\.ofx/);
  assert.match(problemaDoArquivoDoExtrato({ name: "extrato.ofx.pdf", size: 1200 }) ?? "", /\.ofx/);
});

test("por que o Importar extrato ainda não vale", () => {
  const arquivo = { name: "extrato.ofx", size: 10 };
  assert.equal(porqueNaoImporta("", null), "Escolha a conta e o arquivo OFX para importar.");
  assert.equal(porqueNaoImporta("c1", null), "Escolha o arquivo OFX para importar.");
  assert.equal(porqueNaoImporta("", arquivo), "Escolha a conta do extrato.");
  assert.equal(porqueNaoImporta("c1", arquivo), null);
});

test("a conta que abre marcada: a pedida, a única ou nenhuma", () => {
  const duas = [{ id: "a" }, { id: "b" }];
  assert.equal(contaInicialDoExtrato(duas, "b"), "b");
  assert.equal(contaInicialDoExtrato(duas, "fora"), "");
  assert.equal(contaInicialDoExtrato(duas, undefined), "");
  assert.equal(contaInicialDoExtrato([{ id: "a" }], undefined), "a");
  assert.equal(contaInicialDoExtrato([], "a"), "");
});

test("o rótulo da conta não repete a empresa quando o nome já a traz", () => {
  assert.equal(rotuloDaContaNaJanela({ nome: "Itaú PJ", empresa: "plugga" }), "Itaú PJ · Plugga");
  assert.equal(rotuloDaContaNaJanela({ nome: "BB Obras", empresa: "waze" }), "BB Obras · Waze");
  assert.equal(rotuloDaContaNaJanela({ nome: "Sicoob Waze", empresa: "waze" }), "Sicoob Waze");
});

// ---------------------------------------------------------------- 04C

test("a descrição sugerida da tarifa: sem o 'Tarifa' do começo, com o mês da linha", () => {
  assert.equal(descricaoSugeridaDaTarifa("Tarifa · pacote mensal", "2026-12-15"), "Pacote mensal · dez/2026");
  assert.equal(descricaoSugeridaDaTarifa("TARIFA PACOTE SERVICOS", "2026-01-05"), "PACOTE SERVICOS · jan/2026");
  // O texto do banco não é rebaixado: siglas (PIX, TED) continuam como vieram.
  assert.equal(descricaoSugeridaDaTarifa("TARIFA PIX", "2026-12-15"), "PIX · dez/2026");
  assert.equal(descricaoSugeridaDaTarifa("QA-FIN- TARIFA PIX", "2026-12-15"), "QA-FIN- TARIFA PIX · dez/2026");
  assert.equal(descricaoSugeridaDaTarifa("Tarifa", "2026-03-02"), "Tarifa bancária · mar/2026");
  assert.equal(descricaoSugeridaDaTarifa("", "2026-03-02"), "Tarifa bancária · mar/2026");
  assert.equal(descricaoSugeridaDaTarifa("Cesta B Expresso", "2026-11-30"), "Cesta B Expresso · nov/2026");
  assert.ok(descricaoSugeridaDaTarifa("x".repeat(400), "2026-11-30").length <= 200);
  assert.equal(mesEAno("2026-12-15"), "dez/2026");
});

test("a faixa do movimento e a do lote", () => {
  assert.deepEqual(faixaDoMovimento({ descricao: "Tarifa · pacote mensal", dia: "2026-12-15", valor: "-89.90" }), { titulo: "Tarifa · pacote mensal", apoio: "No extrato em 15 dez", valor: "− R$ 89,90" });
  assert.equal(faixaDoMovimento({ descricao: "  ", dia: "2026-12-15", valor: "-89.9" }).titulo, "Tarifa bancária");
  assert.deepEqual(faixaDoLote([{ dia: "2026-12-15", valor: "-89.90" }, { dia: "2026-12-18", valor: "-10.10" }]), { titulo: "2 tarifas no extrato", apoio: "No extrato de 15 dez a 18 dez", valor: "− R$ 100,00" });
  assert.deepEqual(faixaDoLote([{ dia: "2026-12-15", valor: "-89.90" }]), { titulo: "1 tarifa no extrato", apoio: "No extrato em 15 dez", valor: "− R$ 89,90" });
  // Centavos não se perdem na soma (0,1 + 0,2).
  assert.equal(faixaDoLote([{ dia: "2026-12-15", valor: "-0.10" }, { dia: "2026-12-15", valor: "-0.20" }]).valor, "− R$ 0,30");
});

test("corpo da tarifa: a categoria marcada e o fornecedor sugerido valem por si", () => {
  const r = corpoDaTarifa(MOVIMENTO, { fornecedorId: "", categoriaId: "", descricao: " Pacote mensal · dez/2026 " }, { categoria: marcada, fornecedor: ultima });
  assert.deepEqual(r.corpo, { movimentoId: MOVIMENTO, fornecedorId: FORNECEDOR, descricao: "Pacote mensal · dez/2026" });
  assert.deepEqual(r.porCampo, {});
});

test("corpo da tarifa: sem a categoria marcada ela é obrigatória, e sem fornecedor sugerido também", () => {
  const semNada = corpoDaTarifa(MOVIMENTO, { fornecedorId: "", categoriaId: "", descricao: "" }, { categoria: null, fornecedor: null });
  assert.equal(semNada.corpo, undefined);
  assert.deepEqual(Object.keys(semNada.porCampo).sort(), ["categoriaId", "fornecedorId"]);
  const completo = corpoDaTarifa(MOVIMENTO, { fornecedorId: FORNECEDOR, categoriaId: CATEGORIA, descricao: "" }, { categoria: null, fornecedor: null });
  assert.deepEqual(completo.corpo, { movimentoId: MOVIMENTO, fornecedorId: FORNECEDOR, categoriaId: CATEGORIA });
});

test("corpo da tarifa: a categoria escolhida não vai quando a da empresa já está marcada", () => {
  const r = corpoDaTarifa(MOVIMENTO, { fornecedorId: FORNECEDOR, categoriaId: CATEGORIA, descricao: "" }, { categoria: marcada, fornecedor: null });
  assert.deepEqual(r.corpo, { movimentoId: MOVIMENTO, fornecedorId: FORNECEDOR });
});

test("corpo da tarifa: descrição de mais de 200 letras", () => {
  const r = corpoDaTarifa(MOVIMENTO, { fornecedorId: "", categoriaId: "", descricao: "x".repeat(201) }, { categoria: marcada, fornecedor: ultima });
  assert.equal(r.corpo, undefined);
  assert.equal(r.porCampo.descricao, "Use até 200 caracteres.");
});

test("o lote de tarifas pede só o que faltou nas sugestões", () => {
  assert.deepEqual(faltaNoLoteDeTarifas([{ categoria: marcada, fornecedor: ultima }]), { fornecedor: false, categoria: false });
  assert.deepEqual(faltaNoLoteDeTarifas([{ categoria: marcada, fornecedor: ultima }, { categoria: marcada, fornecedor: null }]), { fornecedor: true, categoria: false });
  assert.deepEqual(faltaNoLoteDeTarifas([{ categoria: null, fornecedor: ultima }]), { fornecedor: false, categoria: true });
  assert.deepEqual(faltaNoLoteDeTarifas([]), { fornecedor: false, categoria: false });
});

test("corpo do lote de tarifas", () => {
  const ids = [MOVIMENTO, OUTRO_MOVIMENTO];
  assert.deepEqual(corpoDasTarifas(ids, { fornecedorId: "", categoriaId: "" }, { fornecedor: false, categoria: false }).corpo, { movimentoIds: ids });
  const falta = corpoDasTarifas(ids, { fornecedorId: "", categoriaId: "" }, { fornecedor: true, categoria: true });
  assert.equal(falta.corpo, undefined);
  assert.deepEqual(Object.keys(falta.porCampo).sort(), ["categoriaId", "fornecedorId"]);
  assert.deepEqual(corpoDasTarifas(ids, { fornecedorId: FORNECEDOR, categoriaId: CATEGORIA }, { fornecedor: true, categoria: false }).corpo, { movimentoIds: ids, fornecedorId: FORNECEDOR });
  // Linhas repetidas: a API recusa, e a janela não deixa passar.
  assert.equal(corpoDasTarifas([MOVIMENTO, MOVIMENTO], { fornecedorId: "", categoriaId: "" }, { fornecedor: false, categoria: false }).corpo, undefined);
});

// ---------------------------------------------------------------- 04E

test("o motivo da correção é o texto da opção; 'Outro' pede de 3 a 500 letras", () => {
  assert.deepEqual(motivoDaCorrecao("juros", ""), { motivo: "Juros ou multa" });
  assert.deepEqual(motivoDaCorrecao("desconto", "ignorado"), { motivo: "Desconto" });
  assert.deepEqual(motivoDaCorrecao("errado", ""), { motivo: "Valor errado" });
  assert.equal(motivoDaCorrecao("outro", "  ").problema, "Escreva o motivo, com pelo menos 3 letras.");
  assert.equal(motivoDaCorrecao("outro", "ab").problema, "Escreva o motivo, com pelo menos 3 letras.");
  assert.deepEqual(motivoDaCorrecao("outro", "  Taxa de reemissão  "), { motivo: "Taxa de reemissão" });
  assert.deepEqual(motivoDaCorrecao("outro", "x".repeat(500)), { motivo: "x".repeat(500) });
  assert.equal(motivoDaCorrecao("outro", "x".repeat(501)).problema, "Use até 500 caracteres.");
  assert.equal(motivoDaCorrecao(null, "").problema, "Diga por que o valor mudou.");
});

test("o selo da diferença: quanto muda no Plugga OS ao corrigir", () => {
  assert.equal(diferencaDaCorrecao("-1480.00", "1450.00"), "+ R$ 30,00");
  assert.equal(diferencaDaCorrecao("1420.5", "1450.00"), "− R$ 29,50");
  assert.equal(diferencaDaCorrecao("1450.00", "1450.00"), "+ R$ 0,00");
  assert.equal(valorDaJanela("-1480.00"), "R$ 1.480,00");
  assert.equal(valorDaJanela("1450"), "R$ 1.450,00");
});

test("subtítulo e aviso da correção", () => {
  assert.equal(subtituloDaCorrecao("Uniformes", "CP-0020"), "Uniformes · CP-0020");
  assert.equal(subtituloDaCorrecao("  ", "CP-0020"), "CP-0020");
  assert.equal(mensagemDaCorrecao("CP-0020", true), "CP-0020: valor corrigido e conciliado com o extrato.");
  assert.equal(mensagemDaCorrecao("CP-0020", false), "CP-0020: valor corrigido, mas não deu para conciliar. O par está em Sugeridos.");
  assert.equal(mensagemDaCorrecao("CP-0020", false, "A linha já foi usada. "), "CP-0020: valor corrigido, mas não deu para conciliar (A linha já foi usada). O par está em Sugeridos.");
});

// ---------------------------------------------------------------- 04F

test("o texto do Desfazer: a descrição, o valor e o que acontece, em duas linhas e sem motivo", () => {
  assert.deepEqual(linhasDoDesfazer("Hotel Mar Verde", "9750.00"), { primeira: "Hotel Mar Verde, R$ 9.750,00.", segunda: "Os dois lados voltam a ficar sem par." });
  assert.equal(linhasDoDesfazer("Hotel Mar Verde", "-9750.00").primeira, "Hotel Mar Verde, R$ 9.750,00.");
  assert.equal(linhasDoDesfazer("  ", "9750.00").primeira, "R$ 9.750,00.");
  assert.equal(linhasDoDesfazer("Hotel", "1.00", true).segunda, "Os dois lados voltam a ficar sem par. O valor corrigido permanece.");
});

test("correção para menos do que a cobrança espera leva a diferença: desconto ou valor errado; o resto a API recusa", () => {
  assert.deepEqual(diferencaDaApi("desconto", "Desconto", "480.00", "500.00"), { tipo: "desconto", motivo: "Desconto" });
  assert.deepEqual(diferencaDaApi("errado", "Valor errado", "480.00", "500.00"), { tipo: "erro_de_digitacao" });
  assert.equal(diferencaDaApi("juros", "Juros ou multa", "480.00", "500.00"), undefined);
  // Igual ou acima do esperado (juros), e na saída, não há diferença a dizer.
  assert.equal(diferencaDaApi("desconto", "Desconto", "500.00", "500.00"), undefined);
  assert.equal(diferencaDaApi("desconto", "Desconto", "-480.00", null), undefined);
});

test("cobrança com saldo em aberto: sem desconto nem juros, sem diferença, e o resto continua a receber", () => {
  assert.deepEqual(motivosDaCorrecao("700.00").map((m) => m.id), ["errado", "outro"]);
  for (const semSaldo of ["0.00", undefined]) assert.deepEqual(motivosDaCorrecao(semSaldo).map((m) => m.id), ["juros", "desconto", "errado", "outro"]);
  for (const motivo of ["errado", "desconto", "outro"] as const) assert.equal(diferencaDaApi(motivo, "x", "299.00", "1000.00", "700.00"), undefined, motivo);
  assert.deepEqual(diferencaDaApi("errado", "Valor errado", "480.00", "500.00", "0.00"), { tipo: "erro_de_digitacao" });
});

test("depois de corrigir, concilia o recebimento que entrou no lugar do mostrado, nunca outro da cobrança", () => {
  const baixas = [
    { id: "outra", corrigeId: null, estornada: null },
    { id: "velha", corrigeId: null, estornada: { motivo: "x" } },
    { id: "nova", corrigeId: "velha", estornada: null },
  ];
  assert.equal(recebimentoCorrigido({ baixas }, "velha"), "nova");
  assert.equal(recebimentoCorrigido({ baixas }, "sumida"), null);
  assert.equal(recebimentoCorrigido({}, "velha"), null);
});

test("cobrança quitada: cada direção só oferece o que a API aceita", () => {
  const ids = (atual: string | null, noBanco: string, esperado: string) => motivosDaCorrecao("0.00", { noBanco, esperado, abatimentoSobre: atual }).map((m) => m.id);
  // Sem retenção: a menos, só desconto ou valor errado; a mais, sem desconto.
  assert.deepEqual(ids(null, "480.00", "500.00"), ["desconto", "errado"]);
  assert.deepEqual(ids(null, "520.00", "500.00"), ["juros", "errado", "outro"]);
  // Com imposto retido ou desconto: a mais, o motivo tem de dizer o que é.
  assert.deepEqual(ids("900.00", "901.00", "900.00"), ["juros", "errado"]);
  assert.deepEqual(ids("900.00", "899.00", "900.00"), ["desconto", "errado"]);
  // A saída não tem o que a cobrança espera: os quatro.
  assert.deepEqual(motivosDaCorrecao("0.00", { noBanco: "1.00", esperado: null }).map((m) => m.id), ["juros", "desconto", "errado", "outro"]);
});

test("com imposto retido ou desconto, o que passa do recebido vai à API como juros ou como cobrado errado", () => {
  assert.deepEqual(diferencaDaApi("juros", "Juros ou multa", "901.00", "900.00", "0.00", "900.00"), { tipo: "juros" });
  assert.deepEqual(diferencaDaApi("errado", "Valor errado", "901.00", "900.00", "0.00", "900.00"), { tipo: "erro_de_digitacao" });
  assert.deepEqual(diferencaDaApi("errado", "Valor errado", "899.00", "900.00", "0.00", "900.00"), { tipo: "erro_de_digitacao" });
  assert.deepEqual(diferencaDaApi("desconto", "Desconto", "899.00", "900.00", "0.00", "900.00"), { tipo: "desconto", motivo: "Desconto" });
  // Sem abatimento, o que passa continua indo sem diferença.
  assert.equal(diferencaDaApi("juros", "Juros ou multa", "901.00", "900.00", "0.00"), undefined);
  assert.equal(diferencaDaApi("errado", "Valor errado", "901.00", "900.00", "0.00", null), undefined);
});

test("até onde a alta só abate o desconto de uma correção anterior, juros não é oferecido", () => {
  const ids = (noBanco: string) => motivosDaCorrecao("0.00", { noBanco, esperado: "900.00", abatimentoSobre: "900.00", jurosAcimaDe: "1000.00" }).map((m) => m.id);
  assert.deepEqual(ids("950.00"), ["errado", "outro"]);
  assert.deepEqual(ids("1000.00"), ["errado", "outro"]);
  assert.deepEqual(ids("1000.01"), ["juros", "errado"]);
  assert.deepEqual(ids("899.00"), ["desconto", "errado"]);
  // O que vai à API nessa faixa: valor errado só abate; "Outro" não manda diferença.
  assert.deepEqual(diferencaDaApi("errado", "Valor errado", "950.00", "900.00", "0.00", "900.00"), { tipo: "erro_de_digitacao" });
  assert.equal(diferencaDaApi("outro", "x", "950.00", "900.00", "0.00", "900.00"), undefined);
});
