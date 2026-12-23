import { expect as expectPadrao, test, type APIResponse, type Browser, type Locator, type Page, type Response } from "@playwright/test";
import type { CreateClientResponse, Lancamento, OpcoesDoFinanceiro } from "@plugga/shared";

import { marcaDaExecucao } from "./support/execucao";
import { registrarNotaDoRun } from "./support/notas-do-run";
import { bloquearTerceiros } from "./support/sem-terceiros";

/**
 * As janelas da receita (cobrança) da tela de Lançamentos (Figma 02I a 02N), de ponta a ponta: Detalhes da receita, Registrar nota, Anexar
 * boleto, Registrar envio e Registrar recebimento, em cada etapa; Cancelar receita sem motivo; as validações de cada janela; o que uma pessoa
 * que não é Gerente (só Contas a receber) consegue fazer; e o recorte do celular (390 px).
 *
 * Dados sintéticos. O cliente e as cobranças levam a marca da execução no nome; a nota que o "Registrar nota" cria entra no registro do run
 * (e2e/support/notas-do-run.ts, SÓ o id que a RESPOSTA da ação devolve) para o teardown apagar. O cliente é desativado no afterAll.
 * A conta `financeiro.receber.e2e` vem do seed com SEED_SAMPLE_TEAM=true (membro só com Contas a receber).
 */

test.use({ extraHTTPHeaders: { "x-forwarded-for": "203.0.113.238" }, contextOptions: { reducedMotion: "reduce" } });
test.describe.configure({ mode: "serial", timeout: 180_000 });

const expect = expectPadrao.configure({ timeout: 15_000 });
const DEPOIS = { timeout: 30_000 };

/** PDF mínimo, com cabeçalho e fim: a API confere o tipo pelo conteúdo. */
const arquivo = (nome: string) => ({ name: nome, mimeType: "application/pdf", buffer: Buffer.from(["%PDF-1.4", "% sintetico", "1 0 obj << >> endobj", "trailer << >>", "%%EOF", ""].join("\n")) });
const SENHA = process.env.E2E_SAMPLE_PASSWORD ?? process.env.SEED_ADMIN_PASSWORD ?? "local_only_change_me";

const sufixo = Date.now().toString(36).toUpperCase();
const nomeDoCliente = () => `Cliente ${marcaDaExecucao()} Receita ${sufixo} (sintético)`;
/** O dia de hoje em Manaus (UTC−4), como a tela o calcula. */
const hoje = new Date(Date.now() - 4 * 3_600_000).toISOString().slice(0, 10);
const vencimento = new Date(Date.now() - 4 * 3_600_000 + 20 * 86_400_000).toISOString().slice(0, 10);

/** Números de 8 algarismos, únicos na execução (a API só aceita algarismos, até 9, e não repete nota na empresa). */
let proximo = Number(Date.now().toString().slice(-7)) * 10;
const novoNumero = () => String(++proximo).padStart(8, "1");

const dados: { clienteId: string; categoriaId: string; contaId: string; banco: string; mes: number } = { clienteId: "", categoriaId: "", contaId: "", banco: "", mes: 1 };

/** Uma cobrança por cliente e competência: cada teste usa o mês seguinte. */
async function novaCobranca(page: Page, baseURL: string, rotulo: string): Promise<Lancamento> {
  const competencia = new Date(Date.UTC(Number(hoje.slice(0, 4)), Number(hoje.slice(5, 7)) - 1 - ++dados.mes, 1)).toISOString().slice(0, 7);
  const r = await page.request.post("/api/financeiro/cobrancas", { headers: { origin: new URL(baseURL).origin }, data: {
    empresa: "plugga", clientId: dados.clienteId, competencia, categoriaId: dados.categoriaId, contaCorrenteId: dados.contaId,
    descricao: `Gestão ${marcaDaExecucao()} ${rotulo} (sintético)`, valor: "1500.00", vencimento,
  } });
  expect(r.status(), await r.text()).toBe(201);
  return (await r.json()) as Lancamento;
}
const ler = async (page: Page, id: string) => (await (await page.request.get(`/api/financeiro/lancamentos/${id}`)).json()) as Lancamento;

test.beforeAll(async ({ request, baseURL }) => {
  expect(["localhost", "127.0.0.1"]).toContain(new URL(baseURL!).hostname);
  const H = { origin: new URL(baseURL!).origin };
  const cliente = await request.post("/api/clientes", { headers: H, data: { personType: "pj", name: nomeDoCliente(), email: `receita-${sufixo.toLowerCase()}@teste.local` } });
  expect(cliente.ok(), await cliente.text()).toBe(true);
  dados.clienteId = ((await cliente.json()) as CreateClientResponse).client.id;
  const opcoes = (await (await request.get("/api/financeiro/opcoes")).json()) as OpcoesDoFinanceiro;
  const categoria = opcoes.categorias.find((c) => c.empresa === "plugga" && c.tipo === "receita" && c.ativa);
  expect(categoria, "uma categoria de receita da Plugga no seed").toBeTruthy();
  dados.categoriaId = categoria!.id;
  const conta = opcoes.contasCorrentes.find((c) => c.empresa === "plugga" && c.ativa);
  expect(conta, "uma conta corrente ativa da Plugga no seed").toBeTruthy();
  dados.contaId = conta!.id;
  dados.banco = conta!.banco?.trim() || conta!.nome;
});

test.afterAll(async ({ request, baseURL }) => {
  if (!dados.clienteId) return;
  const resposta = await request.post(`/api/clientes/${dados.clienteId}/inactivate`, { headers: { origin: new URL(baseURL!).origin }, data: {} });
  expect(resposta.ok()).toBe(true);
});

const abrir = async (page: Page, id: string) => {
  await page.goto(`/financeiro/lancamentos?lancamento=${id}`);
  const janela = page.getByRole("dialog", { name: nomeDoCliente(), exact: true });
  await expect(janela).toBeVisible(DEPOIS);
  return janela;
};
const linha = (janela: Locator, rotulo: string) => janela.locator("dl > div").filter({ has: janela.page().getByText(rotulo, { exact: true }) });
const selo = (janela: Locator, rotulo: string) => janela.getByText(rotulo, { exact: true }).filter({ visible: true });
const dialogo = (page: Page, nome: string) => page.getByRole("dialog", { name: nome, exact: true });
const acao = (r: Response) => r.request().method() === "POST" && /\/api\/financeiro\/lancamentos\/[^/]+\/acoes$/.test(new URL(r.url()).pathname);

/** A nota que o "Registrar nota" criou: SÓ o `notaFiscalCriada.id` da resposta da ação entra no registro do run (o teardown apaga só essas). */
async function registrarNotaDaResposta(resposta: Response | APIResponse, lancamentoId: string): Promise<void> {
  expect(resposta.status(), await resposta.text()).toBe(200);
  const corpo = (await resposta.json()) as { id: string; notaFiscalCriada?: { id: string } };
  expect(corpo.id).toBe(lancamentoId);
  expect(corpo.notaFiscalCriada?.id, "a resposta da ação registrar_nf traz a nota criada").toBeTruthy();
  registrarNotaDoRun(corpo.notaFiscalCriada!.id);
}

async function registrarNotaPelaTela(page: Page, janela: Locator, id: string, numero: string, comArquivo: boolean) {
  await janela.getByRole("button", { name: "Registrar nota", exact: true }).click();
  const nota = dialogo(page, "Registrar nota");
  await expect(nota).toBeVisible();
  await nota.getByLabel("Número da nota").fill(numero);
  if (comArquivo) await nota.locator("input[type=file]").setInputFiles(arquivo("nota-e2e.pdf"));
  const resposta = page.waitForResponse(acao, DEPOIS);
  await nota.getByRole("button", { name: "Registrar nota", exact: true }).click();
  await registrarNotaDaResposta(await resposta, id);
  await expect(nota).toHaveCount(0, DEPOIS);
}

test("a receita passa por nota, boleto, envio e recebimento, e cada janela diz o que falta", async ({ page, baseURL }) => {
  await bloquearTerceiros(page);
  const cobranca = await novaCobranca(page, baseURL!, "Fluxo");
  const janela = await abrir(page, cobranca.id);

  // Detalhes (02I): o selo, o valor, o vencimento e as três etapas pendentes.
  await expect(selo(janela, "Pendente").first()).toBeVisible();
  await expect(janela).toContainText(/R\$\s*1\.500,00/);
  await expect(janela).toContainText("Vence em 20 dias");
  for (const etapa of ["Nota fiscal", "Boleto", "Envio"]) await expect(linha(janela, etapa)).toContainText("Pendente");
  await expect(janela.getByRole("button", { name: "Anexos: 0" })).toBeVisible();
  await expect(janela.getByRole("button", { name: "Cancelar receita" })).toBeVisible();
  await expect(janela.getByRole("button", { name: "Editar" })).toBeVisible();
  await expect(janela.getByRole("button", { name: "Registrar nota", exact: true })).toBeVisible();

  // Registrar nota (02J): o número é obrigatório; o valor abre no da cobrança; o arquivo é opcional.
  await janela.getByRole("button", { name: "Registrar nota", exact: true }).click();
  const nota = dialogo(page, "Registrar nota");
  await expect(nota.getByLabel("Valor da nota")).toHaveValue(/R\$\s*1\.500,00/);
  await expect(nota.getByLabel("Emitida em")).toHaveValue(hoje.split("-").reverse().join("/"));
  await expect(nota.getByText("Opcional · PDF até 25 MB ou XML até 2 MB")).toBeVisible();
  await nota.getByRole("button", { name: "Registrar nota", exact: true }).click();
  await expect(nota.getByRole("alert")).toContainText("Informe o número da nota");
  await nota.locator("input[type=file]").setInputFiles({ name: "nota.txt", mimeType: "text/plain", buffer: Buffer.from("não é nota") });
  await nota.getByLabel("Número da nota").fill(novoNumero());
  await nota.getByRole("button", { name: "Registrar nota", exact: true }).click();
  await expect(nota.getByRole("alert")).toContainText("Envie o PDF (DANFE) ou o XML da nota");
  await nota.getByRole("button", { name: "Tirar o arquivo" }).click();
  const numero = novoNumero();
  await nota.getByLabel("Número da nota").fill(numero);
  await nota.locator("input[type=file]").setInputFiles(arquivo("nota-e2e.pdf"));
  const registrou = page.waitForResponse(acao, DEPOIS);
  await nota.getByRole("button", { name: "Registrar nota", exact: true }).click();
  await registrarNotaDaResposta(await registrou, cobranca.id);
  await expect(nota).toHaveCount(0, DEPOIS);
  await expect(linha(janela, "Nota fiscal")).toContainText(`Nº ${Number(numero)}`);
  await expect(janela.getByRole("button", { name: "Anexos: 1" })).toBeVisible();
  // A próxima etapa passa a ser o boleto, e Editar segue (a cobrança ainda não foi enviada): abre a janela de edição e Cancelar volta.
  await expect(janela.getByRole("button", { name: "Registrar nota", exact: true })).toHaveCount(0);
  await janela.getByRole("button", { name: "Editar" }).click();
  const edicao = dialogo(page, "Editar lançamento");
  await expect(edicao).toBeVisible();
  await edicao.getByRole("button", { name: "Cancelar", exact: true }).click();
  await expect(edicao).toHaveCount(0);
  await expect(janela).toBeVisible();

  // Anexar boleto (02K): sem arquivo não salva; salvo, a linha mostra o banco da conta.
  await janela.getByRole("button", { name: "Anexar boleto", exact: true }).click();
  const boleto = dialogo(page, "Anexar boleto");
  await expect(boleto.getByText("PDF, JPG ou PNG até 25 MB")).toBeVisible();
  await boleto.getByRole("button", { name: "Salvar boleto" }).click();
  await expect(boleto.getByRole("alert")).toContainText("Anexe o PDF do boleto");
  await boleto.locator("input[type=file]").setInputFiles(arquivo("boleto-e2e.pdf"));
  await expect(boleto.getByText("boleto-e2e.pdf")).toBeVisible();
  await boleto.getByRole("button", { name: "Salvar boleto" }).click();
  await expect(boleto).toHaveCount(0, DEPOIS);
  await expect(linha(janela, "Boleto")).toContainText(dados.banco);
  await expect(janela.getByRole("button", { name: "Anexos: 2" })).toBeVisible();

  // O cliente pode pagar antes do envio: na etapa Boleto há o recebimento antecipado, ao lado do Registrar envio (que segue o botão principal).
  await expect(janela.getByRole("button", { name: "Registrar recebimento", exact: true })).toBeVisible();
  // Registrar envio (02L): a nota e o boleto, o canal e o aviso de que o envio é feito fora do sistema; "Outro" pede o texto.
  await janela.getByRole("button", { name: "Registrar envio", exact: true }).click();
  const envio = dialogo(page, "Registrar envio");
  await expect(envio.getByText("O que vai para o cliente")).toBeVisible();
  await expect(envio.getByText("nota-e2e.pdf")).toBeVisible();
  await expect(envio.getByText("boleto-e2e.pdf")).toBeVisible();
  await expect(envio.getByText("O envio é feito fora do Plugga OS", { exact: false })).toHaveCount(0);
  await expect(envio.getByRole("button", { name: /reenviar|enviar agora/i })).toHaveCount(0);
  await envio.getByRole("combobox", { name: "Enviado por" }).click();
  await expect(page.getByRole("option")).toHaveText(["E-mail", "WhatsApp", "Entregue em mãos", "Outro"]);
  await page.getByRole("option", { name: "Outro", exact: true }).click();
  await envio.getByRole("button", { name: "Registrar envio", exact: true }).click();
  await expect(envio.getByRole("alert")).toContainText("Diga por onde foi enviada");
  await envio.getByLabel("Por onde?").fill("Portal do cliente");
  await envio.getByRole("button", { name: "Registrar envio", exact: true }).click();
  await expect(envio).toHaveCount(0, DEPOIS);
  await expect(linha(janela, "Envio")).toContainText(/Portal do cliente · hoje, \d{2}:\d{2}/);
  await expect(selo(janela, "Pendente").first()).toBeVisible();
  // Enviada, a cobrança não se edita mais (02M); o botão principal é o recebimento.
  await expect(janela.getByRole("button", { name: "Editar" })).toHaveCount(0);

  // Registrar recebimento (02N): o banco abre na conta da cobrança; o comprovante é opcional.
  await janela.getByRole("button", { name: "Registrar recebimento", exact: true }).click();
  const receb = dialogo(page, "Registrar recebimento");
  await expect(receb.getByLabel("Valor recebido")).toHaveValue(/R\$\s*1\.500,00/);
  await expect(receb.getByLabel("Recebido em")).toHaveValue(hoje.split("-").reverse().join("/"));
  await expect(receb.getByRole("radio", { checked: true })).toHaveCount(1);
  await expect(receb.getByText("Opcional · PDF, JPG ou PNG até 25 MB")).toBeVisible();
  await receb.locator("input[type=file]").setInputFiles(arquivo("comprovante-e2e.pdf"));
  await receb.getByRole("button", { name: "Registrar recebimento", exact: true }).click();
  await expect(receb).toHaveCount(0, DEPOIS);
  await expect(selo(janela, "Recebida").first()).toBeVisible();
  await expect(janela.getByRole("button", { name: "Registrar recebimento", exact: true })).toHaveCount(0);
  await expect(janela.getByRole("button", { name: "Cancelar receita" })).toHaveCount(0);

  const final = await ler(page, cobranca.id);
  expect(final.etapa).toBe("recebida");
  expect(final.envio?.canal).toBe("Portal do cliente");
  expect(final.marcos.recebido?.valor).toBe("1500.00");
  expect(final.comprovanteAtual?.nome).toBe("comprovante-e2e.pdf");
  expect(final.arquivos.some((a) => a.tipo === "boleto" && !a.substituido)).toBe(true);
});

test("o recebimento valida o dia e o valor, e o canal de envio é um dos fixos", async ({ page, baseURL }) => {
  await bloquearTerceiros(page);
  const cobranca = await novaCobranca(page, baseURL!, "Validações");
  const H = { origin: new URL(baseURL!).origin };
  // Leva a cobrança até "Enviada" pela API (a tela já foi exercitada no teste anterior).
  const reg = await page.request.post(`/api/financeiro/lancamentos/${cobranca.id}/acoes`, { headers: H, data: { acao: "registrar_nf", numero: novoNumero(), emitidaEm: hoje, valor: "1500.00" } });
  await registrarNotaDaResposta(reg, cobranca.id);
  const anexo = await page.request.post(`/api/financeiro/lancamentos/${cobranca.id}/anexos`, { headers: H, multipart: { tipo: "boleto", arquivo: arquivo("boleto-e2e.pdf") } });
  expect(anexo.status(), await anexo.text()).toBe(201);
  for (const corpo of [{ acao: "registrar_boleto" }, { acao: "registrar_envio", canal: "E-mail" }]) {
    const r = await page.request.post(`/api/financeiro/lancamentos/${cobranca.id}/acoes`, { headers: H, data: corpo });
    expect(r.status(), await r.text()).toBe(200);
  }

  const janela = await abrir(page, cobranca.id);
  await expect(linha(janela, "Envio")).toContainText(/E-mail · hoje, \d{2}:\d{2}/);
  await janela.getByRole("button", { name: "Registrar recebimento", exact: true }).click();
  const receb = dialogo(page, "Registrar recebimento");
  // Valor em branco: a janela aponta o que falta e nada grava (o banco já abre na conta da cobrança).
  await receb.getByLabel("Valor recebido").fill("");
  await receb.getByRole("button", { name: "Registrar recebimento", exact: true }).click();
  await expect(receb.getByRole("alert").first()).toBeVisible();
  await expect(receb.getByText("Informe o valor, como 1.234,56.")).toBeVisible();
  expect((await ler(page, cobranca.id)).etapa).toBe("enviada");
  // O valor menor que o saldo não quita em silêncio: a API recusa e a janela diz quanto falta.
  await receb.getByLabel("Valor recebido").fill("140000");
  await receb.getByRole("button", { name: "Registrar recebimento", exact: true }).click();
  await expect(receb.getByRole("alert").filter({ hasText: "faltam R$ 100,00" }).first()).toBeVisible(DEPOIS);
  expect(await ler(page, cobranca.id)).toMatchObject({ etapa: "enviada", saldoEmAberto: "1500.00" });
  // O comprovante de tipo errado não passa.
  await receb.getByLabel("Valor recebido").fill("1500");
  await receb.locator("input[type=file]").setInputFiles({ name: "x.txt", mimeType: "text/plain", buffer: Buffer.from("x") });
  await receb.getByRole("button", { name: "Registrar recebimento", exact: true }).click();
  await expect(receb.getByText("Envie PDF, JPG ou PNG.")).toBeVisible();
  expect((await ler(page, cobranca.id)).etapa).toBe("enviada");
  // "Cancelar" volta para os detalhes sem gravar.
  await receb.getByRole("button", { name: "Cancelar", exact: true }).click();
  await expect(receb).toHaveCount(0);
  await expect(janela).toBeVisible();
  expect((await ler(page, cobranca.id)).etapa).toBe("enviada");
});

test("cancelar a receita não pede motivo: confirma, a janela vira Cancelada e a API guarda um texto padrão", async ({ page, baseURL }) => {
  await bloquearTerceiros(page);
  const cobranca = await novaCobranca(page, baseURL!, "Cancelar");
  const janela = await abrir(page, cobranca.id);
  await janela.getByRole("button", { name: "Cancelar receita" }).click();
  const confirmacao = dialogo(page, "Cancelar esta receita?");
  await expect(confirmacao).toBeVisible();
  await expect(confirmacao.getByRole("textbox")).toHaveCount(0);
  // Voltar não cancela.
  await confirmacao.getByRole("button", { name: "Voltar" }).click();
  await expect(confirmacao).toHaveCount(0);
  expect((await ler(page, cobranca.id)).cancelado).toBe(false);

  await janela.getByRole("button", { name: "Cancelar receita" }).click();
  const resposta = page.waitForResponse(acao, DEPOIS);
  await confirmacao.getByRole("button", { name: "Cancelar receita" }).click();
  const r = await resposta;
  expect(r.status(), await r.text()).toBe(200);
  expect(r.request().postDataJSON()).toEqual({ acao: "cancelar" });
  await expect(confirmacao).toHaveCount(0, DEPOIS);
  await expect(selo(janela, "Cancelada").first()).toBeVisible();
  await expect(janela.getByRole("button", { name: "Cancelar receita" })).toHaveCount(0);
  await expect(janela.getByRole("button", { name: "Registrar nota" })).toHaveCount(0);
  await expect(janela.getByRole("button", { name: "Editar" })).toHaveCount(0);
  const depois = await ler(page, cobranca.id);
  expect(depois.cancelado).toBe(true);
  expect(depois.marcos.cancelado?.motivo.trim().length).toBeGreaterThan(0);
});

async function comoUsuario(browser: Browser, baseURL: string, email: string, ip: string) {
  const contexto = await browser.newContext({ baseURL, storageState: { cookies: [], origins: [] }, extraHTTPHeaders: { "x-forwarded-for": ip }, timezoneId: "America/Manaus", reducedMotion: "reduce" });
  const pagina = await contexto.newPage();
  await bloquearTerceiros(pagina);
  const entrou = await pagina.request.post("/api/auth/login", { headers: { origin: new URL(baseURL).origin }, data: { email, password: SENHA } });
  expect(entrou.ok(), `login de ${email} (precisa de SEED_SAMPLE_TEAM=true no seed)`).toBeTruthy();
  return { contexto, pagina };
}

test("quem só tem Contas a receber (não é Gerente) registra a nota e cancela a receita", async ({ browser, baseURL, page }) => {
  const cobranca = await novaCobranca(page, baseURL!, "Sem gerência");
  const outra = await novaCobranca(page, baseURL!, "Sem gerência cancelar");
  const { contexto, pagina } = await comoUsuario(browser, baseURL!, "financeiro.receber.e2e@plugga.local", "203.0.113.239");
  try {
    const janela = await abrir(pagina, cobranca.id);
    await expect(janela.getByRole("button", { name: "Registrar nota", exact: true })).toBeVisible();
    await registrarNotaPelaTela(pagina, janela, cobranca.id, novoNumero(), false);
    await expect(janela.getByRole("button", { name: "Anexar boleto", exact: true })).toBeVisible(DEPOIS);
    expect((await ler(page, cobranca.id)).etapa).toBe("nf_emitida");

    const segunda = await abrir(pagina, outra.id);
    await segunda.getByRole("button", { name: "Cancelar receita" }).click();
    await dialogo(pagina, "Cancelar esta receita?").getByRole("button", { name: "Cancelar receita" }).click();
    await expect(selo(segunda, "Cancelada").first()).toBeVisible(DEPOIS);
    expect((await ler(page, outra.id)).cancelado).toBe(true);
  } finally {
    await contexto.close();
  }
});

test("no celular (390 px) a janela vira folha: a próxima etapa em cima e o status no corpo", async ({ browser, baseURL, page }) => {
  const cobranca = await novaCobranca(page, baseURL!, "Celular");
  const contexto = await browser.newContext({ baseURL, storageState: await page.context().storageState(), viewport: { width: 390, height: 844 }, timezoneId: "America/Manaus", reducedMotion: "reduce", extraHTTPHeaders: { "x-forwarded-for": "203.0.113.238" } });
  const m = await contexto.newPage();
  try {
    await bloquearTerceiros(m);
    const janela = await abrir(m, cobranca.id);
    const principal = janela.getByRole("button", { name: "Registrar nota", exact: true });
    const editar = janela.getByRole("button", { name: "Editar" });
    const clipe = janela.getByRole("button", { name: "Anexos: 0" });
    const caixaPrincipal = (await principal.boundingBox())!;
    const caixaEditar = (await editar.boundingBox())!;
    const caixaClipe = (await clipe.boundingBox())!;
    // A próxima etapa ocupa a largura toda (326 px do Figma) e as outras ações ficam abaixo, numa linha.
    expect(caixaPrincipal.width).toBeGreaterThan(320);
    expect(caixaEditar.y).toBeGreaterThan(caixaPrincipal.y + caixaPrincipal.height - 1);
    expect(Math.abs(caixaEditar.y - caixaClipe.y)).toBeLessThan(4);
    // "Cancelar receita" é o quadrado de 40 px com o X (Editar está presente).
    const cancelar = (await janela.getByRole("button", { name: "Cancelar receita" }).boundingBox())!;
    expect(Math.round(cancelar.width)).toBe(40);
    expect(Math.round(cancelar.height)).toBe(40);
    // Nada passa da largura da tela.
    expect(await m.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
    // O selo aparece (no corpo) e o subtítulo curto também.
    await expect(selo(janela, "Pendente").first()).toBeVisible();
    await expect(janela).toContainText("Plugga");
    // As janelas de formulário também cabem: o botão fica ao lado do Cancelar, sem rolar para o lado.
    await principal.click();
    const nota = dialogo(m, "Registrar nota");
    await expect(nota.getByRole("button", { name: "Registrar nota", exact: true })).toBeVisible();
    expect(await m.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  } finally {
    await contexto.close();
  }
});

test("com boleto gerado, nenhum botão do rodapé fica cortado em 1440, 1280 e 390", async ({ page, baseURL }) => {
  await bloquearTerceiros(page);
  const cobranca = await novaCobranca(page, baseURL!, "Rodapé");
  const H = { origin: new URL(baseURL!).origin };
  const acoes = `/api/financeiro/lancamentos/${cobranca.id}`;
  await registrarNotaDaResposta(await page.request.post(`${acoes}/acoes`, { headers: H, data: { acao: "registrar_nf", numero: novoNumero(), emitidaEm: hoje, valor: "1500.00" } }), cobranca.id);
  expect((await page.request.post(`${acoes}/anexos`, { headers: H, multipart: { tipo: "boleto", arquivo: arquivo("boleto-e2e.pdf") } })).status()).toBe(201);
  expect((await page.request.post(`${acoes}/acoes`, { headers: H, data: { acao: "registrar_boleto" } })).status()).toBe(200);

  for (const [width, height] of [[1440, 900], [1280, 800], [390, 844]] as const) {
    await page.setViewportSize({ width, height });
    const janela = await abrir(page, cobranca.id);
    const caixa = (await janela.boundingBox())!;
    for (const nome of ["Anexos: 1", "Cancelar receita", "Editar", "Registrar recebimento", "Registrar envio"]) {
      const botao = janela.getByRole("button", { name: nome, exact: true });
      const b = (await botao.boundingBox())!;
      expect(b.x, `${nome} em ${width}: esquerda`).toBeGreaterThanOrEqual(caixa.x);
      expect(b.x + b.width, `${nome} em ${width}: direita`).toBeLessThanOrEqual(caixa.x + caixa.width);
      expect(await botao.evaluate((el) => el.scrollWidth - el.clientWidth), `${nome} em ${width}: conteúdo`).toBeLessThanOrEqual(0);
    }
    // No computador o clipe fica na ponta esquerda do rodapé, alinhado ao conteúdo (Figma 02I: x = 24).
    if (width > 640) expect(Math.round((await janela.getByRole("button", { name: "Anexos: 1" }).boundingBox())!.x - caixa.x)).toBe(16);
    if (process.env.CAPTURAS_DIR) await page.screenshot({ path: `${process.env.CAPTURAS_DIR}/receita-rodape-${width}.png` });
  }
});
