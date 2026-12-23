import { expect as expectPadrao, test, type Page } from "@playwright/test";

import { marcaDaExecucao } from "./support/execucao";
import { bloquearTerceiros } from "./support/sem-terceiros";

/**
 * Conciliação (PLU-339): o operador importa o extrato OFX, o par com valor diferente
 * é corrigido pela mesma ação da ficha (com motivo), vira sugerido, é conciliado e a
 * gerência desfaz com motivo. Dados sintéticos: a conta paga e o fornecedor levam a
 * marca da execução e saem no teardown; a conta corrente e o movimento do extrato ficam
 * (cadastro e extrato não se apagam, e a CI descarta o banco).
 */

test.use({ extraHTTPHeaders: { "x-forwarded-for": "203.0.113.239" } });

const expect = expectPadrao.configure({ timeout: 15_000 });
test.describe.configure({ timeout: 120_000 });

const PDF_SINTETICO = Buffer.from(["%PDF-1.4", "% comprovante sintetico", "1 0 obj << >> endobj", "trailer << >>", "%%EOF", ""].join("\n"));

/** O dia em Manaus, `dias` atrás, como a API conta ("não pode ser futuro"). */
function diaEmManaus(diasAtras: number): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "America/Manaus" }).format(new Date(Date.now() - diasAtras * 86_400_000));
}

function ofx(dia: string, valor: string, fitid: string, memo: string): Buffer {
  return ofxDeLinhas([[dia, valor, memo]], fitid);
}

/** Um extrato com várias linhas de débito ou crédito ([dia, valor com sinal, descrição]), do primeiro ao último dia. */
function ofxDeLinhas(linhas: [string, string, string][], fitid: string): Buffer {
  const d = (dia: string) => dia.replaceAll("-", "");
  const dias = linhas.map(([dia]) => dia).sort();
  return Buffer.from([
    "OFXHEADER:100", "DATA:OFXSGML", "VERSION:102", "SECURITY:NONE", "ENCODING:USASCII", "CHARSET:1252", "COMPRESSION:NONE", "OLDFILEUID:NONE", "NEWFILEUID:NONE", "",
    "<OFX>", "<BANKMSGSRSV1><STMTTRNRS><STMTRS>", "<CURDEF>BRL", "<BANKTRANLIST>",
    `<DTSTART>${d(dias[0]!)}000000[-4:AMT]`, `<DTEND>${d(dias.at(-1)!)}235959[-4:AMT]`,
    ...linhas.flatMap(([dia, valor, memo], i) => [
      "<STMTTRN>", `<TRNTYPE>${valor.startsWith("-") ? "DEBIT" : "CREDIT"}`, `<DTPOSTED>${d(dia)}100000[-4:AMT]`, `<TRNAMT>${valor}`, `<FITID>${fitid}-${i}`, `<MEMO>${memo}`, "</STMTTRN>",
    ]),
    "</BANKTRANLIST>", "</STMTRS></STMTTRNRS></BANKMSGSRSV1></OFX>", "",
  ].join("\r\n"), "latin1");
}

/** Uma conta corrente só desta tentativa, com saldo inicial conhecido (fica: cadastro não se apaga). */
async function contaExclusiva(page: Page, baseURL: string, nome: string, saldoInicial: string, saldoInicialEm: string): Promise<string> {
  const criada = await page.request.post("/api/financeiro/contas-correntes", {
    data: { empresa: "plugga", nome, saldoInicial, saldoInicialEm }, headers: { origin: new URL(baseURL).origin },
  });
  expect(criada.status(), await criada.text()).toBe(201);
  return ((await criada.json()) as { id: string }).id;
}

async function escolher(page: Page, dialogo: ReturnType<Page["getByRole"]>, campo: RegExp, opcao: string) {
  await dialogo.getByRole("combobox", { name: campo }).click();
  await page.getByRole("listbox").last().getByRole("option").filter({ hasText: opcao }).first().click();
}

/** A conta paga no dia, pela API (pelos proxies da web): o lado do Plugga OS do par. */
async function contaPaga(page: Page, baseURL: string, descricao: string, contaCorrenteId: string, dia: string, valor = "450.00") {
  const headers = { origin: new URL(baseURL).origin };
  const fornecedor = await page.request.post("/api/suprimentos/fornecedores", { data: { nome: `Fornecedor ${descricao}`, categoria: "servico" }, headers });
  expect(fornecedor.status(), await fornecedor.text()).toBe(201);
  const { id: fornecedorId } = (await fornecedor.json()) as { id: string };

  const criada = await page.request.post("/api/financeiro/lancamentos", {
    data: { empresa: "plugga", fornecedorId, contaCorrenteId, descricao, valor, vencimento: dia, forma: "pix" }, headers,
  });
  expect(criada.status(), await criada.text()).toBe(201);
  const { id, codigo } = (await criada.json()) as { id: string; codigo: string };

  const aprovada = await page.request.post(`/api/financeiro/lancamentos/${id}/acoes`, { data: { acao: "aprovar" }, headers });
  expect(aprovada.status(), await aprovada.text()).toBe(200);
  const anexo = await page.request.post(`/api/financeiro/lancamentos/${id}/anexos`, {
    multipart: { tipo: "comprovante", arquivo: { name: "comprovante-sintetico.pdf", mimeType: "application/pdf", buffer: PDF_SINTETICO } }, headers,
  });
  expect(anexo.status(), await anexo.text()).toBe(201);
  const paga = await page.request.post(`/api/financeiro/lancamentos/${id}/acoes`, { data: { acao: "registrar_pagamento", forma: "pix", contaCorrenteId, pagoEm: dia }, headers });
  expect(paga.status(), await paga.text()).toBe(200);
  return codigo;
}

const faixaDe = (page: Page) => page.getByRole("region", { name: "Progresso da conciliação" });
const secao = (page: Page, nome: string) => page.getByRole("region", { name: nome });

test("importar o OFX pela janela, corrigir o valor com motivo pronto, conciliar com o pop-up e desfazer sem motivo", async ({ page, baseURL }) => {
  await bloquearTerceiros(page);
  const marca = `${marcaDaExecucao()} ${Date.now().toString(36)}`;
  // Uma conta só desta tentativa: o par é único dos dois lados mesmo num retry (a conta fica: cadastro não se apaga).
  const dia = diaEmManaus(40);
  const nomeDaConta = `Conta ${marca} (sintética)`;
  const contaId = await contaExclusiva(page, baseURL!, nomeDaConta, "1000.00", diaEmManaus(41));
  const codigo = await contaPaga(page, baseURL!, `Manutenção ${marca} (sintético)`, contaId, dia);

  // O extrato tem o débito com R$ 17,35 a mais (juros): o par cai em "Valor diferente".
  const memo = `PIX MANUTENCAO ${marca.replace(/[^A-Za-z0-9 ]/g, "")} SINTETICO`;
  await page.goto(`/financeiro/conciliacao?conta=${contaId}&de=${dia.slice(0, 8)}01&ate=${dia}`);
  await page.getByRole("button", { name: "Importar extrato" }).first().click();
  const importar = page.getByRole("dialog", { name: "Importar extrato" });
  await importar.getByRole("radio", { name: new RegExp(nomeDaConta.replace(/[()]/g, "\\$&")) }).click();
  await importar.locator('input[type="file"]').setInputFiles({ name: "extrato-sintetico.ofx", mimeType: "application/x-ofx", buffer: ofx(dia, "-467.35", `E2E-${Date.now().toString(36)}`, memo) });
  await importar.getByRole("button", { name: "Importar" }).last().click();
  await expect(page.getByRole("status").filter({ hasText: "1 movimento novo" })).toBeVisible();

  const faixa = faixaDe(page);
  const diferentes = secao(page, "Valor diferente");
  await expect(faixa.getByText("0 de 1")).toBeVisible();
  const diferente = diferentes.getByRole("listitem").filter({ hasText: memo });
  await expect(diferente.getByText("R$ 17,35 a menos")).toBeVisible();
  await expect(diferente.getByRole("button", { name: "Conciliar" })).toHaveCount(0);

  // Corrigir: valor do extrato já na janela, motivo em opções prontas, e já concilia.
  await diferente.getByRole("button", { name: "Corrigir valor" }).click();
  const correcao = page.getByRole("dialog", { name: "Corrigir valor" });
  // Nenhum motivo abre marcado: sem escolher, a janela pede e nada muda.
  await expect(correcao.getByRole("radio", { checked: true })).toHaveCount(0);
  await correcao.getByRole("button", { name: "Corrigir e conciliar" }).click();
  await expect(correcao.getByText("Diga por que o valor mudou.")).toBeVisible();
  await correcao.getByRole("radio", { name: "Juros ou multa" }).check({ force: true });
  await expect(correcao.getByText("Diga por que o valor mudou.")).toHaveCount(0);
  await correcao.getByRole("button", { name: "Corrigir e conciliar" }).click();
  await expect(page.getByRole("status").filter({ hasText: `${codigo}: valor corrigido e conciliado` })).toBeVisible();
  await expect(diferentes).toHaveCount(0);
  await expect(faixa.getByText("1 de 1")).toBeVisible();

  // Desfazer: pop-up sem motivo, o par volta a sugerido.
  const conciliados = secao(page, "Conciliados");
  await conciliados.getByRole("button", { name: /^Ver os/ }).click();
  await conciliados.getByRole("listitem").filter({ hasText: memo }).getByRole("button", { name: "Desfazer" }).click();
  const popup = page.getByRole("dialog", { name: "Desfazer conciliação?" });
  await expect(popup.getByLabel("Motivo")).toHaveCount(0);
  // O par nasceu de "Corrigir valor": desfazer não devolve o valor antigo, e o aviso diz.
  await expect(popup).toContainText("O valor corrigido permanece.");
  await popup.getByRole("button", { name: "Desfazer" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Conciliação desfeita." })).toBeVisible();
  await expect(faixa.getByText("0 de 1")).toBeVisible();
  const sugeridos = secao(page, "Sugeridos");
  const sugerido = sugeridos.getByRole("listitem").filter({ hasText: memo });
  await expect(sugerido).toBeVisible();

  // Conciliar um par: animação, pop-up de sucesso e "Fechar".
  await sugerido.getByRole("button", { name: "Conciliar", exact: true }).click();
  const sucesso = page.getByRole("dialog", { name: "Conciliado!" });
  await expect(sucesso.getByText("R$ 467,35")).toBeVisible();
  await sucesso.getByRole("button", { name: "Fechar", exact: true }).last().click();
  await expect(faixa.getByText("1 de 1")).toBeVisible();

  // Desfaz de novo: a limpeza dos e2e não apaga lançamento conciliado (FK do extrato).
  await conciliados.getByRole("listitem").filter({ hasText: memo }).getByRole("button", { name: "Desfazer" }).click();
  await page.getByRole("dialog", { name: "Desfazer conciliação?" }).getByRole("button", { name: "Desfazer" }).click();
  await expect(faixa.getByText("0 de 1")).toBeVisible();
});

test("da linha sem par: criar tarifa e criar despesa pelo Novo lançamento, os dois já conciliados", async ({ page, baseURL }) => {
  await bloquearTerceiros(page);
  const marca = `${marcaDaExecucao()} ${Date.now().toString(36)}`;
  const sinal = marca.replace(/[^A-Za-z0-9 ]/g, "");
  const contaId = await contaExclusiva(page, baseURL!, `Conta ${marca} (sintética)`, "1000.00", diaEmManaus(41));
  const fornecedor = await page.request.post("/api/suprimentos/fornecedores", { data: { nome: `Fornecedor ${marca}`, categoria: "servico" }, headers: { origin: new URL(baseURL!).origin } });
  expect(fornecedor.status(), await fornecedor.text()).toBe(201);
  const { nome: nomeDoFornecedor } = (await fornecedor.json()) as { nome: string };

  // Duas saídas a mais de 3 dias uma da outra: cada linha tem, no máximo, o próprio par.
  const diaDaTarifa = diaEmManaus(40);
  const diaDaDespesa = diaEmManaus(30);
  await page.goto(`/financeiro/conciliacao?conta=${contaId}&de=${diaDaTarifa}&ate=${diaDaDespesa}`);
  await page.getByRole("button", { name: "Importar extrato" }).first().click();
  const importar = page.getByRole("dialog", { name: "Importar extrato" });
  await importar.locator('input[type="file"]').setInputFiles({ name: "extrato-sintetico.ofx", mimeType: "application/x-ofx",
    buffer: ofxDeLinhas([[diaDaTarifa, "-12.40", `TARIFA TED ${sinal}`], [diaDaDespesa, "-300.00", `ALUGUEL ${sinal}`]], `E2E-${Date.now().toString(36)}`) });
  await importar.getByRole("button", { name: "Importar" }).last().click();
  await expect(page.getByRole("status").filter({ hasText: "2 movimentos novos" })).toBeVisible();

  const faixa = faixaDe(page);
  const semLancamento = secao(page, "Sem lançamento");
  await expect(faixa.getByText("0 de 2")).toBeVisible();

  // Tarifa: categoria e fornecedor escolhidos na janela; nasce paga e conciliada.
  await semLancamento.getByRole("listitem").filter({ hasText: `TARIFA TED ${sinal}` }).getByRole("button", { name: "Criar tarifa" }).click();
  const tarifa = page.getByRole("dialog", { name: "Criar tarifa" });
  await escolher(page, tarifa, /Categoria/, "");
  const fornecedorDaTarifa = tarifa.getByRole("combobox", { name: /Fornecedor/ });
  if (await fornecedorDaTarifa.count()) await escolher(page, tarifa, /Fornecedor/, nomeDoFornecedor);
  await tarifa.getByRole("button", { name: /^Criar/ }).last().click();
  await expect(page.getByRole("status").filter({ hasText: "Tarifa criada e conciliada." })).toBeVisible();
  await expect(faixa.getByText("1 de 2")).toBeVisible();

  // Despesa pela linha: a janela do Novo lançamento com o valor e o dia do banco travados.
  await semLancamento.getByRole("listitem").filter({ hasText: `ALUGUEL ${sinal}` }).getByRole("button", { name: "Criar despesa" }).click();
  const novo = page.getByRole("dialog", { name: "Novo lançamento" });
  await expect(novo.getByLabel("Valor")).toHaveValue("300,00");
  await expect(novo.getByLabel("Valor")).toHaveAttribute("readonly", "");
  await escolher(page, novo, /Fornecedor/, nomeDoFornecedor);
  await novo.getByLabel("Descrição").fill(`Aluguel ${marca} (sintético)`);
  await escolher(page, novo, /Categoria/, "");
  await escolher(page, novo, /Forma de pagamento/, "");
  await novo.getByRole("button", { name: "Criar e conciliar" }).click();
  await expect(page.getByRole("status").filter({ hasText: /conciliad/ })).toBeVisible();
  await expect(faixa.getByText("2 de 2")).toBeVisible();

  // Desfaz os dois pares: a limpeza dos e2e não apaga lançamento conciliado (FK do extrato).
  const conciliados = secao(page, "Conciliados");
  await conciliados.getByRole("button", { name: /^Ver os/ }).click();
  for (const palavra of ["TARIFA TED", "ALUGUEL"]) {
    await conciliados.getByRole("listitem").filter({ hasText: `${palavra} ${sinal}` }).getByRole("button", { name: "Desfazer" }).click();
    await page.getByRole("dialog", { name: "Desfazer conciliação?" }).getByRole("button", { name: "Desfazer" }).click();
    await expect(conciliados.getByRole("listitem").filter({ hasText: `${palavra} ${sinal}` })).toHaveCount(0);
  }
});

test("duas linhas e dois lançamentos iguais: a pessoa escolhe, o mesmo lançamento não fica em dois pares, o lote não toca neles e grava o escolhido", async ({ page, baseURL }) => {
  await bloquearTerceiros(page);
  const marca = `${marcaDaExecucao()} ${Date.now().toString(36)}`;
  const sinal = marca.replace(/[^A-Za-z0-9 ]/g, "");
  const dia = diaEmManaus(35);
  const contaId = await contaExclusiva(page, baseURL!, `Conta ${marca} (sintética)`, "5000.00", diaEmManaus(36));
  const codigoA = await contaPaga(page, baseURL!, `Gêmea A ${marca} (sintético)`, contaId, dia);
  const codigoB = await contaPaga(page, baseURL!, `Gêmea B ${marca} (sintético)`, contaId, dia);
  const codigoSozinho = await contaPaga(page, baseURL!, `Sozinha ${marca} (sintético)`, contaId, dia, "100.00");

  await page.goto(`/financeiro/conciliacao?conta=${contaId}&de=${dia}&ate=${dia}`);
  await page.getByRole("button", { name: "Importar extrato" }).first().click();
  const importar = page.getByRole("dialog", { name: "Importar extrato" });
  await importar.locator('input[type="file"]').setInputFiles({ name: "extrato-sintetico.ofx", mimeType: "application/x-ofx",
    buffer: ofxDeLinhas([[dia, "-450.00", `PIX UM ${sinal}`], [dia, "-450.00", `PIX DOIS ${sinal}`], [dia, "-100.00", `PIX SOZINHO ${sinal}`]], `E2E-${Date.now().toString(36)}`) });
  await importar.getByRole("button", { name: "Importar" }).last().click();
  await expect(page.getByRole("status").filter({ hasText: "3 movimentos novos" })).toBeVisible();

  const semPar = secao(page, "Sem lançamento");
  const um = semPar.getByRole("listitem").filter({ hasText: `PIX UM ${sinal}` });
  const dois = semPar.getByRole("listitem").filter({ hasText: `PIX DOIS ${sinal}` });
  for (const linha of [um, dois]) {
    await expect(linha.getByText("2 lançamentos possíveis")).toBeVisible();
    await expect(linha.getByRole("button", { name: "Conciliar", exact: true })).toBeDisabled();
  }

  // O menu diz código, data e valor; escolhe-se o B na primeira linha, e ele fica desligado na segunda.
  await um.getByRole("button", { name: "Escolher" }).click();
  await expect(page.getByRole("menuitem", { name: new RegExp(codigoA) })).toBeVisible();
  await page.getByRole("menuitem", { name: new RegExp(`${codigoB}.*450,00`) }).click();
  await expect(um.getByText(codigoB)).toBeVisible();
  await dois.getByRole("button", { name: "Escolher" }).click();
  await expect(page.getByRole("menuitem", { name: new RegExp(`Em outra linha.*${codigoB}`) })).toBeDisabled();
  await page.keyboard.press("Escape");

  // Trocar na primeira: A no lugar de B (e o B volta a ficar livre).
  await um.getByRole("button", { name: "Trocar" }).click();
  await page.getByRole("menuitem", { name: new RegExp(codigoA) }).click();
  await expect(um.getByText(codigoA)).toBeVisible();

  // O lote leva só o sugerido sem ambiguidade; as gêmeas seguem sem par.
  await secao(page, "Sugeridos").getByRole("button", { name: /^Conciliar/ }).first().click();
  await expect(secao(page, "Sugeridos")).toHaveCount(0);
  await expect(semPar.getByRole("listitem")).toHaveCount(2);

  // Conciliar grava o escolhido.
  await um.getByRole("button", { name: "Conciliar", exact: true }).click();
  await page.getByRole("dialog", { name: "Conciliado!" }).getByRole("button", { name: "Fechar", exact: true }).last().click();
  const conciliados = secao(page, "Conciliados");
  await conciliados.getByRole("button", { name: /^Ver os/ }).click();
  const gravada = conciliados.getByRole("listitem").filter({ hasText: `PIX UM ${sinal}` });
  await expect(gravada.getByText(codigoA)).toBeVisible();
  await expect(conciliados.getByRole("listitem").filter({ hasText: `PIX SOZINHO ${sinal}` }).getByText(codigoSozinho)).toBeVisible();

  // Desfaz os dois: a limpeza dos e2e não apaga lançamento conciliado.
  for (const linha of [`PIX UM ${sinal}`, `PIX SOZINHO ${sinal}`]) {
    await conciliados.getByRole("listitem").filter({ hasText: linha }).getByRole("button", { name: "Desfazer" }).click();
    await page.getByRole("dialog", { name: "Desfazer conciliação?" }).getByRole("button", { name: "Desfazer" }).click();
    await expect(conciliados.getByRole("listitem").filter({ hasText: linha })).toHaveCount(0);
  }
});

test("outra pessoa concilia o candidato antes: conciliar o mesmo lançamento diz o que aconteceu e a lista é lida de novo", async ({ page, baseURL }) => {
  await bloquearTerceiros(page);
  const marca = `${marcaDaExecucao()} ${Date.now().toString(36)}`;
  const sinal = marca.replace(/[^A-Za-z0-9 ]/g, "");
  const dia = diaEmManaus(37);
  const contaId = await contaExclusiva(page, baseURL!, `Conta ${marca} (sintética)`, "5000.00", diaEmManaus(38));
  await contaPaga(page, baseURL!, `Disputa A ${marca} (sintético)`, contaId, dia);
  const codigoB = await contaPaga(page, baseURL!, `Disputa B ${marca} (sintético)`, contaId, dia);
  const endereco = `/financeiro/conciliacao?conta=${contaId}&de=${dia}&ate=${dia}`;

  await page.goto(endereco);
  await page.getByRole("button", { name: "Importar extrato" }).first().click();
  const importar = page.getByRole("dialog", { name: "Importar extrato" });
  await importar.locator('input[type="file"]').setInputFiles({ name: "extrato-sintetico.ofx", mimeType: "application/x-ofx",
    buffer: ofxDeLinhas([[dia, "-450.00", `PIX UM ${sinal}`], [dia, "-450.00", `PIX DOIS ${sinal}`]], `E2E-${Date.now().toString(36)}`) });
  await importar.getByRole("button", { name: "Importar" }).last().click();
  await expect(page.getByRole("status").filter({ hasText: "2 movimentos novos" })).toBeVisible();

  const linhaDe = (p: Page, nome: string) => secao(p, "Sem lançamento").getByRole("listitem").filter({ hasText: `PIX ${nome} ${sinal}` });
  const escolherB = async (p: Page, nome: string) => {
    await linhaDe(p, nome).getByRole("button", { name: "Escolher" }).click();
    await p.getByRole("menuitem", { name: new RegExp(codigoB) }).click();
  };
  await escolherB(page, "DOIS");

  // A outra pessoa (outra aba) concilia o B primeiro, na outra linha.
  const outra = await page.context().newPage();
  await bloquearTerceiros(outra);
  await outra.goto(endereco);
  await escolherB(outra, "UM");
  await linhaDe(outra, "UM").getByRole("button", { name: "Conciliar", exact: true }).click();
  await expect(outra.getByRole("dialog", { name: "Conciliado!" })).toBeVisible();

  await linhaDe(page, "DOIS").getByRole("button", { name: "Conciliar", exact: true }).click();
  await expect(page.getByRole("alert").filter({ hasText: "Este lançamento já foi conciliado" })).toBeVisible();
  // Lida de novo: o par da outra pessoa aparece na amostra de "Conciliados", e a linha DOIS não oferece mais esse lançamento.
  await expect(secao(page, "Conciliados").getByText(codigoB)).toBeVisible();
  const linhaDois = page.getByRole("listitem").filter({ hasText: `PIX DOIS ${sinal}` });
  await expect(linhaDois).toBeVisible();
  await expect(linhaDois.getByText(codigoB)).toHaveCount(0);

  // Desfaz: a limpeza dos e2e não apaga lançamento conciliado.
  await outra.reload();
  const conciliados = secao(outra, "Conciliados");
  await conciliados.getByRole("button", { name: /^Ver os/ }).click();
  await conciliados.getByRole("button", { name: "Desfazer" }).first().click();
  await outra.getByRole("dialog", { name: "Desfazer conciliação?" }).getByRole("button", { name: "Desfazer" }).click();
  await expect(conciliados.getByRole("button", { name: "Desfazer" })).toHaveCount(0);
  await outra.close();
});

test("a 390 px, a Conciliação não rola na horizontal", async ({ page }) => {
  await bloquearTerceiros(page);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/financeiro/conciliacao");
  await expect(faixaDe(page)).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
});
