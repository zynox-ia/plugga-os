import { expect, test, type Browser, type Locator, type Page } from "@playwright/test";

import { marcaDaExecucao } from "./support/execucao";
import { bloquearTerceiros } from "./support/sem-terceiros";

/**
 * As janelas da despesa em Lançamentos (Figma 02D a 02H): detalhes, anexos (prévia, adicionar, substituir, baixar), aprovar, recusar com motivo
 * novo, registrar pagamento com o comprovante obrigatório (e a falha do segundo passo) e editar com a correção do valor (aberta, paga,
 * sem motivo e sem permissão). O que o spec cria leva a marca da execução e é sintético.
 */
test.use({ extraHTTPHeaders: { "x-forwarded-for": "203.0.113.238" }, contextOptions: { reducedMotion: "reduce" } });
test.describe.configure({ timeout: 120_000 });
const DEPOIS = { timeout: 20_000 };

type Opcoes = {
  categorias: { id: string; empresa: string; tipo: string; ativa: boolean }[];
  contasCorrentes: { id: string; empresa: string; nome: string; ativa: boolean }[];
  fornecedores: { id: string; nome: string }[];
  motivosDeRecusa?: string[];
};
type Lanc = {
  id: string; codigo: string; etapa: string; cancelado: boolean; valor: string; descricao: string; liquidadoEm: string | null; forma: string | null;
  comprovanteAtual: { id: string } | null; contaCorrente: { id: string; nome: string } | null; empresa: string;
  arquivos: { id: string; tipo: string; nome: string; substituido: unknown }[];
  marcos: { cancelado: { motivo: string } | null };
  linhaDoTempo: { tipo: string; texto: string | null }[];
};

const origem = (baseURL: string) => ({ origin: new URL(baseURL).origin });

/** Um PDF mínimo e válido (uma página com texto), para o envio e a prévia. */
function pdf(texto: string): Buffer {
  const objs = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 300 400] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>",
    "",
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
  ];
  const conteudo = `BT /F1 18 Tf 30 350 Td (${texto}) Tj ET`;
  objs[3] = `<< /Length ${conteudo.length} >>\nstream\n${conteudo}\nendstream`;
  let saida = "%PDF-1.4\n";
  const posicoes: number[] = [];
  objs.forEach((o, i) => { posicoes.push(saida.length); saida += `${i + 1} 0 obj\n${o}\nendobj\n`; });
  const xref = saida.length;
  saida += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n${posicoes.map((p) => `${String(p).padStart(10, "0")} 00000 n \n`).join("")}`;
  saida += `trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(saida, "latin1");
}
const arquivoPdf = (nome: string, texto = "Arquivo E2E") => ({ name: nome, mimeType: "application/pdf", buffer: pdf(texto) });

const hojeEm = (dias: number) => new Date(Date.now() - 4 * 3600e3 + dias * 86400e3).toISOString().slice(0, 10);
const novoTitulo = (nome: string) => `E2E Janelas ${nome} ${marcaDaExecucao()} ${Date.now().toString(36).toUpperCase()} (sintético)`;

async function opcoesDoFinanceiro(page: Page): Promise<Opcoes> {
  const r = await page.request.get("/api/financeiro/opcoes");
  expect(r.status(), await r.text()).toBe(200);
  return (await r.json()) as Opcoes;
}

/** Cria uma despesa para aprovar, na empresa que tiver conta ativa, categoria e fornecedor. */
async function criarDespesa(page: Page, baseURL: string, nome: string, extra: Record<string, unknown> = {}): Promise<Lanc> {
  const o = await opcoesDoFinanceiro(page);
  const empresa = ["waze", "plugga"].find((e) => o.contasCorrentes.some((c) => c.empresa === e && c.ativa) && o.categorias.some((c) => c.empresa === e && c.tipo === "despesa" && c.ativa));
  expect(empresa, "uma empresa com conta e categoria ativas").toBeTruthy();
  const conta = o.contasCorrentes.find((c) => c.empresa === empresa && c.ativa)!;
  const categoria = o.categorias.find((c) => c.empresa === empresa && c.tipo === "despesa" && c.ativa)!;
  const r = await page.request.post("/api/financeiro/lancamentos", {
    headers: origem(baseURL),
    data: { empresa, fornecedorId: o.fornecedores[0]!.id, categoriaId: categoria.id, contaCorrenteId: conta.id, descricao: novoTitulo(nome), valor: "1234.50", vencimento: hojeEm(7), forma: "boleto", observacao: "Pagar até o meio-dia", ...extra },
  });
  expect(r.status(), await r.text()).toBe(201);
  return (await r.json()) as Lanc;
}

async function acao(page: Page, baseURL: string, id: string, corpo: Record<string, unknown>): Promise<Lanc> {
  const r = await page.request.post(`/api/financeiro/lancamentos/${id}/acoes`, { headers: origem(baseURL), data: corpo });
  expect(r.status(), await r.text()).toBe(200);
  return (await r.json()) as Lanc;
}
const lerLancamento = async (page: Page, id: string): Promise<Lanc> => (await (await page.request.get(`/api/financeiro/lancamentos/${id}`)).json()) as Lanc;

async function anexarPorApi(page: Page, baseURL: string, id: string, tipo: string, nome: string): Promise<void> {
  const r = await page.request.post(`/api/financeiro/lancamentos/${id}/anexos`, { headers: origem(baseURL), multipart: { tipo, arquivo: arquivoPdf(nome, nome) } });
  expect(r.status(), await r.text()).toBe(201);
}

async function abrir(page: Page, l: Lanc): Promise<Locator> {
  await page.goto(`/financeiro/lancamentos?lancamento=${l.id}`);
  const janela = page.getByRole("dialog", { name: l.descricao });
  await expect(janela).toBeVisible(DEPOIS);
  return janela;
}
const selo = (janela: Locator, texto: string) => janela.getByText(texto, { exact: true }).first();

/** Entra como outra pessoa do Financeiro (as contas de exemplo do seed usam a senha local do admin ou E2E_SAMPLE_PASSWORD). */
async function comoPessoa(browser: Browser, baseURL: string, email: string, ip: string): Promise<{ pagina: Page; fechar: () => Promise<void> }> {
  const contexto = await browser.newContext({ baseURL, storageState: { cookies: [], origins: [] }, extraHTTPHeaders: { "x-forwarded-for": ip }, timezoneId: "America/Manaus", reducedMotion: "reduce" });
  const pagina = await contexto.newPage();
  await bloquearTerceiros(pagina);
  const entrou = await pagina.request.post("/api/auth/login", { headers: origem(baseURL), data: { email, password: process.env.E2E_SAMPLE_PASSWORD ?? process.env.SEED_ADMIN_PASSWORD ?? "local_only_change_me" } });
  expect(entrou.ok(), `login de ${email} (precisa de SEED_SAMPLE_TEAM=true no seed)`).toBeTruthy();
  return { pagina, fechar: () => contexto.close() };
}

test("os Detalhes mostram a despesa como o Figma e a Gerente aprova pelo pop-up (Voltar não grava)", async ({ page, baseURL }) => {
  await bloquearTerceiros(page);
  const l = await criarDespesa(page, baseURL!, "Aprovar");
  const janela = await abrir(page, l);
  await expect(janela.getByText(`${l.codigo} · Despesa da`).first()).toBeVisible();
  await expect(selo(janela, "Para aprovar")).toBeVisible();
  await expect(janela.getByText("R$ 1.234,50")).toBeVisible();
  await expect(janela.getByText("Vence em 7 dias")).toBeVisible();
  await expect(janela.getByText("Pagar até o meio-dia")).toBeVisible();
  for (const botao of ["Recusar", "Editar", "Aprovar"]) await expect(janela.getByRole("button", { name: botao, exact: true })).toBeVisible();

  const popup = page.getByRole("dialog", { name: "Aprovar esta despesa?" });
  await janela.getByRole("button", { name: "Aprovar", exact: true }).click();
  await expect(popup).toContainText("A conta fica liberada para pagamento.");
  await expect(popup).toContainText(l.descricao);
  await popup.getByRole("button", { name: "Voltar" }).click();
  await expect(popup).toHaveCount(0);
  expect((await lerLancamento(page, l.id)).etapa).toBe("aberta");

  await janela.getByRole("button", { name: "Aprovar", exact: true }).click();
  await popup.getByRole("button", { name: "Aprovar", exact: true }).click();
  await expect(popup).toHaveCount(0, DEPOIS);
  await expect(selo(janela, "Pendente")).toBeVisible(DEPOIS);
  await expect(janela.getByRole("button", { name: "Registrar pagamento" })).toBeVisible();
  await expect(janela.getByRole("button", { name: "Aprovar", exact: true })).toHaveCount(0);
  expect((await lerLancamento(page, l.id)).etapa).toBe("aprovada");
});

test("Cancelar despesa já aprovada não pede motivo e grava o texto padrão", async ({ page, baseURL }) => {
  await bloquearTerceiros(page);
  const criada = await criarDespesa(page, baseURL!, "Cancelar aprovada");
  const aprovada = await acao(page, baseURL!, criada.id, { acao: "aprovar" });
  const janela = await abrir(page, aprovada);
  await janela.getByRole("button", { name: "Cancelar despesa" }).click();
  const popup = page.getByRole("dialog", { name: "Cancelar esta despesa?" });
  await expect(popup.getByRole("combobox")).toHaveCount(0);
  await popup.getByRole("button", { name: "Cancelar despesa" }).click();
  await expect(popup).toHaveCount(0, DEPOIS);
  const gravada = await lerLancamento(page, aprovada.id);
  expect(gravada.cancelado).toBe(true);
  expect(gravada.marcos.cancelado?.motivo).toBe("Cancelada sem motivo informado.");
});

test("Recusar pede o motivo (lista com Criar motivo): sem motivo não grava; com motivo novo, cancela e o motivo vai para a lista", async ({ page, baseURL }) => {
  await bloquearTerceiros(page);
  const motivo = `E2E motivo novo ${Date.now().toString(36)} (sintético)`;
  const l = await criarDespesa(page, baseURL!, "Recusar");
  const janela = await abrir(page, l);
  const popup = page.getByRole("dialog", { name: "Recusar esta despesa?" });
  await janela.getByRole("button", { name: "Recusar", exact: true }).click();
  await expect(popup).toContainText("Ela sai das contas a pagar e o");

  // Sem motivo: o pop-up fica aberto, com o aviso, e nada é gravado.
  await popup.getByRole("button", { name: "Recusar", exact: true }).click();
  await expect(popup.getByText(/Escolha o motivo na lista/)).toBeVisible();
  expect((await lerLancamento(page, l.id)).cancelado).toBe(false);

  // Motivo novo: digita e escolhe "Criar motivo".
  const campo = popup.getByRole("combobox", { name: "Motivo" });
  await campo.fill(motivo);
  await page.getByRole("option", { name: /Criar motivo/ }).click();
  await expect(campo).toHaveValue(motivo);
  // A janela envia a ação própria `recusar`, com o motivo (o servidor a trava; `cancelar` fica sem motivo).
  const envio = page.waitForRequest((r) => r.method() === "POST" && /\/lancamentos\/[^/]+\/acoes$/.test(r.url()));
  await popup.getByRole("button", { name: "Recusar", exact: true }).click();
  expect((await envio).postDataJSON()).toEqual({ acao: "recusar", motivo });
  await expect(popup).toHaveCount(0, DEPOIS);
  await expect(selo(janela, "Cancelada")).toBeVisible(DEPOIS);
  await expect(janela.getByText(motivo)).toBeVisible();
  const gravada = await lerLancamento(page, l.id);
  expect(gravada.cancelado).toBe(true);
  expect(gravada.marcos.cancelado?.motivo).toBe(motivo);
  expect((await opcoesDoFinanceiro(page)).motivosDeRecusa).toContain(motivo);

  // O motivo agora está na lista: outra despesa o escolhe sem digitar.
  const outra = await criarDespesa(page, baseURL!, "Recusar com motivo da lista");
  const janela2 = await abrir(page, outra);
  await janela2.getByRole("button", { name: "Recusar", exact: true }).click();
  await popup.getByRole("combobox", { name: "Motivo" }).click();
  await page.getByRole("option", { name: motivo, exact: true }).click();
  await popup.getByRole("button", { name: "Recusar", exact: true }).click();
  await expect(selo(janela2, "Cancelada")).toBeVisible(DEPOIS);
  expect((await lerLancamento(page, outra.id)).marcos.cancelado?.motivo).toBe(motivo);
});

test("Recusar é uma ação do servidor que exige o motivo (400 sem ele); cancelar a despesa segue valendo sem motivo, com o texto padrão", async ({ page, baseURL }) => {
  await bloquearTerceiros(page);
  const l = await criarDespesa(page, baseURL!, "Recusar travado");
  const enviar = (id: string, corpo: Record<string, unknown>) => page.request.post(`/api/financeiro/lancamentos/${id}/acoes`, { headers: origem(baseURL!), data: corpo });
  for (const corpo of [{ acao: "recusar" }, { acao: "recusar", motivo: "" }, { acao: "recusar", motivo: "   " }]) {
    expect((await enviar(l.id, corpo)).status(), JSON.stringify(corpo)).toBe(400);
  }
  expect((await lerLancamento(page, l.id)).cancelado).toBe(false);
  // O que a pessoa pode fazer agora inclui recusar (o botão da janela depende dele).
  expect(((await lerLancamento(page, l.id)) as unknown as { acoesPermitidas: string[] }).acoesPermitidas).toContain("recusar");
  const recusada = await acao(page, baseURL!, l.id, { acao: "recusar", motivo: "E2E motivo travado (sintético)" });
  expect(recusada.cancelado).toBe(true);
  expect(recusada.marcos.cancelado?.motivo).toBe("E2E motivo travado (sintético)");
  // Cancelar sem motivo continua aceito (é o que o Centro de custo faz) e grava o texto padrão.
  const outra = await criarDespesa(page, baseURL!, "Cancelar sem motivo");
  const cancelada = await acao(page, baseURL!, outra.id, { acao: "cancelar" });
  expect(cancelada.marcos.cancelado?.motivo).toBe("Cancelada sem motivo informado.");
  // Só a despesa se recusa: o texto padrão não vai para a lista de motivos.
  expect((await opcoesDoFinanceiro(page)).motivosDeRecusa).not.toContain("Cancelada sem motivo informado.");
});

test("Registrar pagamento exige o comprovante; se o segundo passo falha, o arquivo já está anexado e a janela diz isso", async ({ page, baseURL }) => {
  await bloquearTerceiros(page);
  const l = await acao(page, baseURL!, (await criarDespesa(page, baseURL!, "Pagar")).id, { acao: "aprovar" });
  const janela = await abrir(page, l);
  await expect(selo(janela, "Pendente")).toBeVisible();
  await janela.getByRole("button", { name: "Registrar pagamento" }).click();
  const pagamento = page.getByRole("dialog", { name: "Registrar pagamento" });
  const registrar = pagamento.getByRole("button", { name: "Registrar pagamento", exact: true });

  // Sem comprovante: botão desligado, sem frase fixa de ajuda (Figma 02G); banco e forma já vêm do lançamento.
  await expect(registrar).toBeDisabled();
  await expect(pagamento.getByText("Obrigatório · PDF, JPG ou PNG até 25 MB")).toBeVisible();
  await expect(pagamento.getByText("Anexe o comprovante para registrar o pagamento.", { exact: true })).toHaveCount(0);
  await expect(pagamento.getByRole("radio", { checked: true })).toHaveCount(1);
  await expect(pagamento.getByLabel("Pago em")).toHaveValue(/^\d{2}\/\d{2}\/\d{4}$/);

  // Arquivo que não é PDF, JPG ou PNG: o erro aparece e nada é gravado.
  await pagamento.locator("input[type='file']").setInputFiles({ name: "nota.txt", mimeType: "text/plain", buffer: Buffer.from("x") });
  await expect(registrar).toBeEnabled();
  await registrar.click();
  await expect(pagamento.getByRole("alert").filter({ hasText: /Envie PDF, JPG ou PNG/ })).toBeVisible();
  expect((await lerLancamento(page, l.id)).comprovanteAtual).toBeNull();
  await pagamento.getByRole("button", { name: "Tirar o arquivo" }).click();
  await expect(registrar).toBeDisabled();

  // A ação falha (simulada): o comprovante foi anexado e a mensagem diz que o pagamento não foi registrado.
  await pagamento.locator("input[type='file']").setInputFiles(arquivoPdf("comprovante-e2e.pdf", "Comprovante E2E"));
  await expect(registrar).toBeEnabled();
  await page.route("**/api/financeiro/lancamentos/*/acoes", (rota) => rota.fulfill({ status: 409, contentType: "application/json", body: JSON.stringify({ codigo: "CONFLITO_ESTADO", mensagem: "A conta não está pronta para o pagamento." }) }), { times: 1 });
  await registrar.click();
  await expect(pagamento.getByRole("alert").filter({ hasText: "O comprovante foi anexado, mas o pagamento não foi registrado" })).toBeVisible(DEPOIS);
  const meio = await lerLancamento(page, l.id);
  expect(meio.etapa).toBe("aprovada");
  expect(meio.comprovanteAtual).not.toBeNull();
  // O comprovante já está lá: o botão segue ligado e a segunda tentativa paga, sem enviar o arquivo de novo.
  await expect(pagamento.getByText(/Comprovante já anexado/)).toBeVisible();
  await expect(registrar).toBeEnabled();
  await registrar.click();
  await expect(pagamento).toHaveCount(0, DEPOIS);
  await expect(selo(janela, "Paga")).toBeVisible(DEPOIS);
  const paga = await lerLancamento(page, l.id);
  expect(paga.etapa).toBe("paga");
  expect(paga.liquidadoEm).toBe(hojeEm(0));
  expect(paga.arquivos.filter((a) => a.tipo === "comprovante")).toHaveLength(1);
});

test("Anexos: prévia, adicionar documento, substituir o boleto sem apagar o anterior, baixar e recusar arquivo inválido", async ({ page, baseURL }) => {
  await bloquearTerceiros(page);
  const l = await criarDespesa(page, baseURL!, "Anexos");
  await anexarPorApi(page, baseURL!, l.id, "boleto", "boleto-e2e.pdf");
  await anexarPorApi(page, baseURL!, l.id, "documento", "orcamento-e2e.pdf");
  const janela = await abrir(page, l);
  await janela.getByRole("button", { name: "Anexos: 2" }).click();
  const anexos = page.getByRole("dialog", { name: "Anexos", exact: true });
  await expect(anexos).toContainText("2 arquivos");
  const lista = anexos.getByRole("list", { name: "Arquivos do lançamento" });
  await expect(lista.getByRole("button")).toHaveCount(2);
  // O boleto abre primeiro, com a prévia real (a primeira página do PDF num canvas).
  await expect(lista.getByRole("button", { name: /boleto-e2e\.pdf/ })).toHaveAttribute("aria-pressed", "true");
  await expect(anexos.getByLabel("Prévia de boleto-e2e.pdf")).toBeAttached(DEPOIS);
  await expect(anexos.getByRole("link", { name: "Baixar" })).toHaveAttribute("href", /\/api\/financeiro\/lancamentos\/.+\/anexos\/.+/);

  // Documento não se substitui; adicionar outro arquivo o põe na lista e na prévia.
  await lista.getByRole("button", { name: /orcamento-e2e\.pdf/ }).click();
  await expect(anexos.getByRole("button", { name: "Substituir" })).toBeDisabled();
  await anexos.locator('input[aria-label="Adicionar arquivo"]').setInputFiles(arquivoPdf("fatura-e2e.pdf", "Fatura E2E"));
  await expect(lista.getByRole("button", { name: /fatura-e2e\.pdf/ })).toHaveAttribute("aria-pressed", "true", DEPOIS);
  await expect(anexos).toContainText("3 arquivos");

  // Arquivo inválido: erro em texto, nada é enviado.
  await anexos.locator('input[aria-label="Adicionar arquivo"]').setInputFiles({ name: "planilha.csv", mimeType: "text/csv", buffer: Buffer.from("a;b") });
  await expect(anexos.getByRole("alert")).toContainText("Envie PDF, JPG ou PNG.");
  expect((await lerLancamento(page, l.id)).arquivos).toHaveLength(3);

  // Substituir o boleto: o novo vira o atual e o anterior continua na lista como versão anterior.
  await lista.getByRole("button", { name: /boleto-e2e\.pdf/ }).click();
  await expect(anexos.getByRole("button", { name: "Substituir" })).toBeEnabled();
  await anexos.locator('input[aria-label="Arquivo que substitui o escolhido"]').setInputFiles(arquivoPdf("boleto-novo-e2e.pdf", "Boleto novo"));
  await expect(lista.getByRole("button", { name: /boleto-novo-e2e\.pdf/ })).toHaveAttribute("aria-pressed", "true", DEPOIS);
  await expect(lista.getByRole("button", { name: /boleto-e2e\.pdf.*versão anterior/ })).toBeVisible();
  const depois = await lerLancamento(page, l.id);
  const boletos = depois.arquivos.filter((a) => a.tipo === "boleto");
  expect(boletos).toHaveLength(2);
  expect(boletos.filter((a) => a.substituido === null)).toHaveLength(1);
  // A versão anterior se baixa, mas não se substitui.
  await lista.getByRole("button", { name: /boleto-e2e\.pdf.*versão anterior/ }).click();
  await expect(anexos.getByRole("button", { name: "Substituir" })).toBeDisabled();

  await anexos.getByRole("button", { name: "Fechar" }).click();
  await expect(janela.getByRole("button", { name: "Anexos: 3" })).toBeVisible();
});

test("Corrigir valor na aberta: o Motivo da correção aparece quando o valor muda e é obrigatório; a correção fica na linha do tempo", async ({ page, baseURL }) => {
  await bloquearTerceiros(page);
  const l = await criarDespesa(page, baseURL!, "Corrigir aberta");
  const janela = await abrir(page, l);
  await janela.getByRole("button", { name: "Editar", exact: true }).click();
  const editar = page.getByRole("dialog", { name: "Editar lançamento" });
  await expect(editar.getByRole("button", { name: "Salvar" })).toBeVisible();
  await expect(editar.getByLabel("Motivo da correção")).toHaveCount(0);

  const valor = editar.getByLabel("Valor", { exact: true });
  await valor.fill("");
  await valor.pressSequentially("200000");
  await expect(valor).toHaveValue("2.000,00");
  const motivo = editar.getByLabel("Motivo da correção");
  await expect(motivo).toBeVisible();
  await editar.getByRole("button", { name: "Salvar" }).click();
  await expect(editar.getByText("Diga por que o valor mudou.")).toBeVisible();
  expect((await lerLancamento(page, l.id)).valor).toBe("1234.50");

  await motivo.fill("Juros do atraso (sintético)");
  await editar.getByLabel("Observação").fill("Observação nova");
  await editar.getByRole("button", { name: "Salvar" }).click();
  await expect(editar).toHaveCount(0, DEPOIS);
  await expect(janela.getByText("R$ 2.000,00")).toBeVisible(DEPOIS);
  await expect(janela.getByText("Observação nova")).toBeVisible();
  const gravada = await lerLancamento(page, l.id);
  expect(gravada.valor).toBe("2000.00");
  expect(gravada.linhaDoTempo.some((e) => e.tipo === "valor_corrigido" && e.texto === "Juros do atraso (sintético)")).toBe(true);
});

test("Editar na paga: a janela libera Valor (com o motivo) e Centro de custo; os outros campos ficam só para leitura", async ({ page, baseURL }) => {
  await bloquearTerceiros(page);
  const criada = await criarDespesa(page, baseURL!, "Corrigir paga");
  await acao(page, baseURL!, criada.id, { acao: "aprovar" });
  await anexarPorApi(page, baseURL!, criada.id, "comprovante", "comprovante-e2e.pdf");
  const aprovada = await lerLancamento(page, criada.id);
  await acao(page, baseURL!, criada.id, { acao: "registrar_pagamento", forma: "pix", contaCorrenteId: aprovada.contaCorrente!.id, pagoEm: hojeEm(0) });
  const janela = await abrir(page, criada);
  await expect(selo(janela, "Paga")).toBeVisible();
  await janela.getByRole("button", { name: "Editar", exact: true }).click();
  const corrigir = page.getByRole("dialog", { name: "Editar lançamento" });
  await expect(corrigir.getByLabel("Descrição")).toBeDisabled();
  await expect(corrigir.getByLabel("Observação")).toBeDisabled();
  // O centro de custo segue livre na paga (regra B3): só os outros campos travam.
  await expect(corrigir.getByRole("combobox", { name: /Centro de custo/ })).toBeEnabled();
  const valor = corrigir.getByLabel("Valor", { exact: true });
  await expect(valor).toBeEnabled();
  await valor.fill("");
  await valor.pressSequentially("100000");
  await corrigir.getByRole("button", { name: "Salvar" }).click();
  await expect(corrigir.getByText("Diga por que o valor mudou.")).toBeVisible();
  await corrigir.getByLabel("Motivo da correção").fill("Desconto do fornecedor (sintético)");
  await corrigir.getByRole("button", { name: "Salvar" }).click();
  await expect(corrigir).toHaveCount(0, DEPOIS);
  await expect(janela.getByText("R$ 1.000,00")).toBeVisible(DEPOIS);
  const gravada = await lerLancamento(page, criada.id);
  expect(gravada.valor).toBe("1000.00");
  expect(gravada.etapa).toBe("paga");
});

test("quem não é Gerente: não aprova, não corrige o valor da aprovada e só paga", async ({ page, browser, baseURL }) => {
  await bloquearTerceiros(page);
  const aberta = await criarDespesa(page, baseURL!, "Membro aberta");
  const aprovada = await acao(page, baseURL!, (await criarDespesa(page, baseURL!, "Membro aprovada")).id, { acao: "aprovar" });
  const membro = await comoPessoa(browser, baseURL!, "financeiro.plugga@plugga.local", "203.0.113.239");
  try {
    // Para aprovar: o membro vê a despesa, mas não tem Aprovar.
    const naAberta = await abrir(membro.pagina, aberta);
    await expect(naAberta.getByRole("button", { name: "Aprovar", exact: true })).toHaveCount(0);

    // Aprovada: Registrar pagamento sim; Cancelar despesa (da Gerente) não; no Editar, o valor fica travado.
    const naAprovada = await abrir(membro.pagina, aprovada);
    await expect(naAprovada.getByRole("button", { name: "Registrar pagamento" })).toBeVisible();
    await expect(naAprovada.getByRole("button", { name: "Cancelar despesa" })).toHaveCount(0);
    await naAprovada.getByRole("button", { name: "Editar", exact: true }).click();
    const editar = membro.pagina.getByRole("dialog", { name: "Editar lançamento" });
    await expect(editar.getByLabel("Valor", { exact: true })).toBeDisabled();
    await expect(editar.getByLabel("Vencimento")).toBeDisabled();
    await expect(editar.getByLabel("Forma de pagamento")).toBeDisabled();
  } finally {
    await membro.fechar();
  }
});
