import { expect as expectPadrao, test, type Page } from "@playwright/test";

import { bloquearTerceiros } from "./support/sem-terceiros";
import { marcaDaExecucao } from "./support/execucao";

/**
 * Compras (PLU-328): o caminho feliz pela tela, da criação à conclusão, com
 * dados sintéticos. Cada ação é a que a API permite na etapa (acoesPermitidas).
 */

test.use({ extraHTTPHeaders: { "x-forwarded-for": "203.0.113.228" } });

// Cada ação vai à API e recarrega a tela; com a API de desenvolvimento ocupada uma ação passa de 3 s.
// O fluxo tem uma dezena delas, então o teste e as esperas têm folga, sem mudar o que é verificado.
const expect = expectPadrao.configure({ timeout: 15_000 });
test.describe.configure({ timeout: 120_000 });

const PDF = { name: "cotacao-e2e.pdf", mimeType: "application/pdf", buffer: pdfDaCotacao() };

function pdfDaCotacao(): Buffer {
  const texto = "BT /F1 18 Tf 30 150 Td (Cotacao sintetica) Tj ET";
  const objetos = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 300 200] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>",
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
    `<< /Length ${texto.length} >>\nstream\n${texto}\nendstream`,
  ];
  let corpo = "%PDF-1.4\n";
  const offsets = objetos.map((objeto, i) => {
    const posicao = corpo.length;
    corpo += `${i + 1} 0 obj\n${objeto}\nendobj\n`;
    return posicao;
  });
  const xref = corpo.length;
  corpo += `xref\n0 ${objetos.length + 1}\n0000000000 65535 f \n`;
  corpo += offsets.map((offset) => `${String(offset).padStart(10, "0")} 00000 n \n`).join("");
  return Buffer.from(`${corpo}trailer\n<< /Size ${objetos.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`);
}

async function garantirBancos(page: Page, origin: string, empresa: "plugga" | "waze", minimo: number) {
  const resposta = await page.request.get("/api/financeiro/opcoes");
  expect(resposta.ok(), `GET /financeiro/opcoes retornou ${resposta.status()}`).toBeTruthy();
  const { contasCorrentes } = await resposta.json() as { contasCorrentes: { empresa: string; ativa: boolean }[] };
  const quantidade = contasCorrentes.filter((c) => c.empresa === empresa && c.ativa).length;
  for (let i = quantidade; i < minimo; i++) {
    const criada = await page.request.post("/api/financeiro/contas-correntes", {
      headers: { origin }, data: { empresa, nome: `Banco E2E ${i + 1} ${Date.now().toString(36)}`, saldoInicial: "0.00", saldoInicialEm: "2026-01-01" },
    });
    expect(criada.status(), await criada.text()).toBe(201);
  }
}

function diaFuturo(dias: number): string {
  const d = new Date(Date.now() + dias * 86_400_000);
  return `${String(d.getUTCDate()).padStart(2, "0")}/${String(d.getUTCMonth() + 1).padStart(2, "0")}/${d.getUTCFullYear()}`;
}

const ficha = (page: Page) => page.getByRole("dialog", { name: /^Pedido PC-\d+$/ });
const janela = (page: Page, nome: string) => page.getByRole("dialog", { name: nome, exact: true });
const passo = (page: Page) => ficha(page).getByRole("region", { name: "Próximo passo" });

test("troca a situação da lista sem recarregar e acompanha o histórico do navegador", async ({ page }) => {
  await bloquearTerceiros(page);
  await page.goto("/suprimentos/compras?visao=lista&empresa=plugga");
  const abas = page.getByRole("tablist", { name: "Situação dos pedidos" });
  const emAndamento = abas.getByRole("tab", { name: "Em andamento" });
  const atrasados = abas.getByRole("tab", { name: "Atrasados" });
  await expect(emAndamento).toHaveAttribute("aria-selected", "true");
  const consultas: string[] = [];
  page.on("request", (r) => {
    if (new URL(r.url()).pathname === "/suprimentos/compras") consultas.push(r.url());
  });

  await atrasados.click();
  await expect(atrasados).toHaveAttribute("aria-selected", "true");
  expect(new URL(page.url()).searchParams.get("situacao")).toBe("atrasado");
  expect(new URL(page.url()).searchParams.get("empresa")).toBe("plugga");
  await page.goBack();
  await expect(emAndamento).toHaveAttribute("aria-selected", "true");
  await page.goForward();
  await expect(atrasados).toHaveAttribute("aria-selected", "true");
  expect(consultas).toEqual([]);
});

test("pedido de compra vai de Pedido gerado a Concluído pela ficha", async ({ page, baseURL }) => {
  await bloquearTerceiros(page);
  await garantirBancos(page, new URL(baseURL!).origin, "waze", 4);
  const sufixo = Date.now().toString(36);
  // A marca da execução: o globalTeardown apaga ao final o que este spec criou.
  const marca = marcaDaExecucao();
  const fornecedor = await page.request.post("/api/suprimentos/fornecedores", { data: { nome: `Fornecedor ${marca} ${sufixo} (sintético)`, categoria: "material_eletrico" }, headers: { origin: new URL(baseURL!).origin } });
  expect(fornecedor.status(), await fornecedor.text()).toBe(201);
  const { nome: nomeDoFornecedor } = (await fornecedor.json()) as { nome: string };

  await page.goto("/suprimentos/compras");
  await page.getByRole("button", { name: "Novo pedido" }).first().click();
  const novo = janela(page, "Novo pedido");
  await novo.getByRole("button", { name: "Criar pedido" }).click();
  await expect(novo.getByText("Informe o nome do pedido.")).toBeVisible();
  await novo.getByRole("radio", { name: "Waze Energia" }).check();
  await novo.getByLabel("Nome do pedido").fill(`Cabos ${marca} ${sufixo} (sintético)`);
  await expect(novo.getByText("Informe o nome do pedido.")).toBeHidden();
  await expect(novo.getByText("Escolha a empresa do pedido.")).toBeHidden();
  await novo.getByRole("radio", { name: "Uso interno" }).click();
  await novo.getByRole("combobox", { name: "Descrição do item 1" }).fill("Cabo de teste 6 mm");
  await novo.getByLabel("Quantidade do item 1").fill("1.234,5");
  await novo.getByLabel("Unidade do item 1").selectOption("m");
  await novo.getByRole("button", { name: "Adicionar item" }).click();
  await novo.getByRole("combobox", { name: "Descrição do item 2" }).fill("Barramento");
  await novo.getByLabel("Quantidade do item 2").fill("2");
  await novo.getByRole("textbox", { name: /Entrega desejada/ }).fill(diaFuturo(20));
  await novo.getByLabel("Valor orçado").fill("2.000,00");
  await novo.getByRole("button", { name: "Criar pedido" }).click();

  await expect(ficha(page).getByRole("heading", { name: `Cabos ${marca} ${sufixo} (sintético)` })).toBeVisible();
  await expect(passo(page).getByRole("heading", { name: "Conferir o estoque" })).toBeVisible();

  await ficha(page).getByRole("button", { name: "Editar pedido" }).click();
  const edicao = janela(page, "Editar pedido");
  await edicao.getByRole("button", { name: "Remover item 2" }).click();
  await expect(edicao.getByRole("group", { name: "Item 2" })).toHaveCount(0);
  await edicao.getByRole("button", { name: "Salvar alterações" }).click();
  await expect(edicao).toHaveCount(0);
  await expect(ficha(page).getByText("Barramento", { exact: true })).toHaveCount(0);

  await page.reload();
  await ficha(page).getByRole("button", { name: "Editar pedido" }).click();
  await expect(edicao.getByRole("group", { name: "Item 2" })).toHaveCount(0);
  await edicao.getByRole("button", { name: "Remover item 1" }).click();
  await expect(edicao.getByRole("group", { name: "Item 1" })).toHaveCount(0);
  await edicao.getByRole("button", { name: "Salvar alterações" }).click();
  await expect(edicao.getByText("Inclua pelo menos um item.")).toBeVisible();
  await expect(edicao.getByRole("button", { name: "Adicionar item" })).toBeFocused();
  await edicao.getByRole("button", { name: "Cancelar" }).click();
  await expect(edicao).toHaveCount(0);

  await ficha(page).getByRole("button", { name: "Editar pedido" }).click();
  await expect(edicao.getByRole("combobox", { name: "Descrição do item 1" })).toHaveValue("Cabo de teste 6 mm");
  await edicao.getByRole("button", { name: "Adicionar item" }).click();
  await edicao.getByRole("combobox", { name: "Descrição do item 2" }).fill("Barramento");
  await edicao.getByLabel("Quantidade do item 2").fill("2");
  await edicao.getByRole("button", { name: "Salvar alterações" }).click();
  await expect(edicao).toHaveCount(0);

  // Conferir o estoque inicia a análise e abre a janela da decisão.
  await passo(page).getByRole("button", { name: "Conferir estoque" }).click();
  const analise = janela(page, "Análise de estoque");
  await expect(analise.getByRole("radio", { name: /Usar o estoque/ })).toBeDisabled();
  await expect(analise.getByRole("radio", { name: /Comprar tudo/ })).toBeChecked();
  await analise.getByRole("button", { name: /para cotações/ }).click();
  await expect(ficha(page).getByText("Precisa comprar: o pedido foi para Cotações.")).toBeVisible();

  await ficha(page).getByRole("button", { name: "Editar pedido" }).click();
  await expect(edicao.getByText("Os itens só podem ser alterados até a análise de estoque.")).toBeVisible();
  await expect(edicao.getByRole("button", { name: /Remover item/ })).toHaveCount(0);
  await edicao.getByRole("button", { name: "Cancelar" }).click();
  await expect(edicao).toHaveCount(0);

  await passo(page).getByRole("button", { name: "Adicionar cotação" }).click();
  const cotacao = janela(page, "Nova cotação");
  await cotacao.getByRole("combobox", { name: /Fornecedor/ }).click();
  await page.getByRole("option", { name: nomeDoFornecedor }).click();
  await cotacao.getByLabel("Valor", { exact: true }).fill("1.890,50");
  await cotacao.getByLabel("Prazo de entrega").fill("4");
  await cotacao.locator("input[type=file]").setInputFiles(PDF);

  // Cadastrar um fornecedor de dentro da cotação não pode enviar a cotação junto.
  await cotacao.getByRole("button", { name: "Novo fornecedor" }).click();
  const novoFornecedor = janela(page, "Novo fornecedor");
  const nomeDoNovo = `Fornecedor ${marca} ${sufixo} da cotação (sintético)`;
  await novoFornecedor.getByRole("button", { name: "Continuar" }).click();
  await expect(novoFornecedor.getByText("Escolha a categoria.")).toBeVisible();
  await novoFornecedor.getByLabel("Razão social").fill(nomeDoNovo);
  await novoFornecedor.getByRole("combobox", { name: "Categoria" }).click();
  await page.getByRole("option", { name: "Serviço" }).click();
  await expect(novoFornecedor.getByRole("alert")).toHaveCount(0);
  await novoFornecedor.getByRole("button", { name: "Continuar" }).click();
  await novoFornecedor.getByRole("button", { name: "Cadastrar fornecedor" }).click();
  await expect(novoFornecedor).toHaveCount(0);
  await expect(cotacao.getByRole("combobox", { name: /Fornecedor/ })).toContainText(nomeDoNovo);
  await expect(ficha(page).getByText("Cotação registrada.")).toHaveCount(0);

  await cotacao.getByRole("combobox", { name: /Fornecedor/ }).click();
  await page.getByRole("option", { name: nomeDoFornecedor, exact: true }).click();
  await cotacao.getByRole("button", { name: "Registrar cotação" }).click();
  const avisoDaCotacao = ficha(page).getByRole("status").filter({ hasText: "Cotação registrada." });
  await expect(avisoDaCotacao).toBeVisible();
  await expect(avisoDaCotacao).toHaveCSS("padding-top", "10px");
  await expect(avisoDaCotacao).toHaveCSS("padding-left", "12px");

  await ficha(page).getByRole("tab", { name: "Cotações", exact: true }).click();
  const acoesDasCotacoes = ficha(page).getByRole("group", { name: "Ações das cotações" });
  const enviarParaAprovacao = acoesDasCotacoes.getByRole("button", { name: "Enviar para aprovação" });
  await expect(acoesDasCotacoes.getByRole("button", { name: "Adicionar cotação" })).toBeVisible();
  await expect(enviarParaAprovacao).toBeDisabled();
  const verAnexo = ficha(page).getByRole("button", { name: "Ver anexo cotacao-e2e.pdf" });
  const abasAbertas = page.context().pages().length;
  await verAnexo.click();
  const anexo = janela(page, "Anexo da cotação");
  await expect(anexo.getByText("1 / 1", { exact: true })).toBeVisible();
  const paginaDoPdf = anexo.locator("canvas");
  await expect(paginaDoPdf).toHaveAttribute("aria-label", "cotacao-e2e.pdf, página 1");
  await expect.poll(() => paginaDoPdf.evaluate((canvas: HTMLCanvasElement) => canvas.getContext("2d")?.getImageData(0, 0, 1, 1).data[3])).toBe(255);
  await expect(anexo.getByRole("link", { name: "Baixar anexo" })).toHaveAttribute("download", "cotacao-e2e.pdf");
  expect(page.context().pages()).toHaveLength(abasAbertas);
  await anexo.getByRole("button", { name: "Fechar" }).click();
  await expect(anexo).toHaveCount(0);
  await expect(verAnexo).toBeFocused();
  await ficha(page).getByRole("button", { name: "Escolher", exact: true }).click();
  await expect(ficha(page).getByText("Escolhida", { exact: true })).toBeVisible();
  await ficha(page).getByRole("tab", { name: "Visão geral" }).click();
  await expect(ficha(page).getByRole("region", { name: "Cotação escolhida" })).toContainText("R$ 109,50 abaixo");

  await ficha(page).getByRole("tab", { name: "Cotações", exact: true }).click();
  await expect(enviarParaAprovacao).toBeEnabled();
  await enviarParaAprovacao.click();
  await ficha(page).getByRole("tab", { name: "Visão geral" }).click();
  await expect(ficha(page).getByText("Pedido enviado para aprovação.")).toBeVisible();
  await passo(page).getByRole("button", { name: "Aprovar compra" }).click();
  await janela(page, "Aprovar compra").getByRole("button", { name: "Aprovar compra" }).click();
  await expect(ficha(page).getByText("Compra aprovada.")).toBeVisible();
  // A aprovação gera a conta a pagar no Financeiro (PLU-341): a ficha mostra o vínculo, já aprovada.
  const conta = ficha(page).getByRole("link", { name: /^CP-\d{4,}$/ });
  await expect(conta).toHaveAttribute("href", /^\/financeiro\/lancamentos\?lancamento=[0-9a-f-]{36}$/);
  await expect(conta.locator("xpath=..")).toContainText("Aprovada");

  await passo(page).getByRole("button", { name: "Registrar pagamento" }).click();
  const pagamento = janela(page, "Registrar pagamento");
  await pagamento.getByRole("button", { name: "Registrar pagamento" }).click();
  await expect(pagamento.getByText("Escolha a forma de pagamento.")).toBeVisible();
  await expect(pagamento.getByText("Escolha o banco.")).toBeVisible();
  await expect(pagamento.getByText("Anexe o comprovante do pagamento.")).toBeVisible();
  await pagamento.getByRole("combobox", { name: /Forma de pagamento/ }).click();
  await page.getByRole("option", { name: "PIX" }).click();
  const bancos = pagamento.getByRole("group", { name: "Banco", exact: true });
  const outro = bancos.getByRole("button", { name: "Outro banco" });
  const busca = page.getByRole("textbox", { name: "Buscar conta" });
  await pagamento.locator("input[type=file]").setInputFiles({ ...PDF, name: "comprovante.pdf" });
  await outro.click();
  await busca.fill("inexistente-xyz");
  await expect(page.getByText("Nenhuma conta encontrada.")).toBeVisible();
  await busca.clear();
  await busca.press("Enter");
  await expect(outro).toHaveAttribute("aria-pressed", "true");
  await pagamento.getByRole("button", { name: "Registrar pagamento" }).click();
  await expect(ficha(page).getByText("Pagamento registrado.")).toBeVisible();

  await expect(conta.locator("xpath=..")).toContainText("Paga");
  await passo(page).getByRole("button", { name: "Confirmar retirada" }).click();
  const retirada = janela(page, "Confirmar retirada");
  await expect(retirada.getByLabel("Valor da nota")).toHaveValue(/1\.890,50$/);
  const barramento = retirada.getByLabel("Quantidade recebida de Barramento");
  await expect(barramento).toHaveValue("2");
  await barramento.selectOption("1");
  await expect(retirada.getByRole("status")).toContainText("Falta 1 barramento");
  await barramento.selectOption("0");
  await expect(retirada.getByRole("status")).toContainText("Faltam 2 barramentos");
  const nota = { name: "nota.xml", mimeType: "application/xml", buffer: Buffer.from("<nfe><total>1890.50</total></nfe>") };
  const cabo = retirada.getByLabel("Quantidade recebida de Cabo de teste 6 mm");
  await expect(cabo).toHaveValue("1.234,5");
  await cabo.fill("1.050");
  await cabo.blur();
  await expect(cabo).toHaveValue("1.050");
  await cabo.fill("1.5");
  await cabo.blur();
  await expect(cabo).toHaveValue("1,5");
  await cabo.fill("1234,501");
  await retirada.getByRole("button", { name: "Confirmar retirada" }).click();
  await expect(retirada.getByText("Informe uma quantidade de 0 a 1.234,5.")).toBeVisible();
  await cabo.fill("1234,5");
  await barramento.selectOption("1");
  await retirada.locator("input[type=file]").setInputFiles({ ...nota, buffer: Buffer.from("<nfe>") });
  await retirada.getByRole("button", { name: "Confirmar retirada" }).click();
  await expect(retirada.getByText(/Envie um XML válido/)).toBeVisible();
  await retirada.locator("input[type=file]").setInputFiles(nota);
  await retirada.getByRole("button", { name: "Confirmar retirada" }).click();
  const entregas = ficha(page).getByRole("region", { name: "Entregas do pedido" });
  await expect(entregas).toContainText("Total parcial das notas");
  const url = await entregas.getByRole("link", { name: "nota.xml" }).getAttribute("href");
  const xml = await page.request.get(url!);
  expect(xml.headers()["content-disposition"]).toMatch(/^attachment/);
  expect(await xml.body()).toEqual(nota.buffer);
  await passo(page).getByRole("button", { name: "Confirmar retirada" }).click();
  await expect(retirada.getByLabel("Quantidade recebida de Cabo de teste 6 mm")).toHaveCount(0);
  await expect(barramento).toHaveValue("1");
  await expect(retirada.getByText(/Já recebido 1 de 2/)).toBeVisible();
  await retirada.getByLabel("Valor da nota").fill("100,00");
  await retirada.getByRole("button", { name: "Confirmar retirada" }).click();
  await expect(retirada.getByRole("checkbox", { name: /Confirmo a diferença/ })).toBeVisible();
  await retirada.getByRole("combobox", { name: /Nota fiscal/ }).click();
  await page.getByRole("option", { name: /Usar nota 1 · R.*1.890,50 · nota.xml/ }).click();
  await expect(retirada.getByLabel("Valor da nota")).toHaveCount(0);
  await retirada.getByRole("button", { name: "Confirmar retirada" }).click();
  await expect(ficha(page).getByText("Recebimento confirmado: aquisição concluída.")).toBeVisible();
  await expect(ficha(page).getByRole("region", { name: "Pedido concluído" })).toContainText("Aquisição concluída");
  await expect(ficha(page).getByRole("region", { name: "Valor faturado" })).toContainText("1.890,50");

  await expect(ficha(page).getByText("Sem observação", { exact: true })).toHaveCount(0);
  const janelaOriginal = page.viewportSize();
  await page.setViewportSize({ width: 1100, height: 550 });
  const alturaDaFicha = (await ficha(page).boundingBox())?.height;
  const painel = ficha(page).getByRole("tabpanel");
  await painel.focus();
  await painel.press("End");
  await expect.poll(() => painel.evaluate((e) => e.scrollTop)).toBeGreaterThan(0);
  await expect(ficha(page).getByRole("tab", { name: "Visão geral" })).toBeInViewport();
  await ficha(page).getByRole("tab", { name: "Cotações" }).click();
  expect((await ficha(page).boundingBox())?.height).toBe(alturaDaFicha);
  expect(await painel.evaluate((e) => e.scrollTop)).toBe(0);
  await ficha(page).getByRole("tab", { name: "Visão geral" }).click();
  if (janelaOriginal) await page.setViewportSize(janelaOriginal);

  await ficha(page).getByRole("button", { name: /^Mais ações de PC-/ }).click();
  await page.getByRole("menuitem", { name: "Ver histórico" }).click();
  const historico = janela(page, "Histórico do pedido");
  await expect(historico.getByRole("heading", { name: "Passagens por etapa" })).toBeVisible();
  await expect(historico.getByRole("heading", { name: "Pagamento", exact: true })).toBeVisible();
  await expect(historico.getByText("confirmou o recebimento", { exact: false })).toBeVisible();

  await expect(historico).toHaveCSS("height", "600px");
  await page.setViewportSize({ width: 390, height: 600 });
  await expect(historico).toHaveCSS("height", "536px");
  await expect(historico.getByRole("button", { name: "Fechar", exact: true })).toBeInViewport();
  const passagem = historico.getByRole("listitem").filter({ has: page.getByRole("heading", { name: "Pagamento", exact: true }) });
  expect(await passagem.evaluate((elemento) => elemento.scrollWidth <= elemento.clientWidth)).toBe(true);
  await historico.getByText("confirmou o recebimento", { exact: false }).scrollIntoViewIfNeeded();
  await expect(historico.getByText("confirmou o recebimento", { exact: false })).toBeInViewport();
  await expect(historico.getByRole("button", { name: "Fechar", exact: true })).toBeInViewport();
  await expect(historico).toHaveCSS("height", "536px");
});

/**
 * O Financeiro decide sobre o pedido que Compras conduziu: o gerente aprova, o
 * membro paga. Nenhum dos dois cria pedido nem mexe nas etapas de Compras.
 * Usa as contas de exemplo do seed (SEED_SAMPLE_TEAM), como o e2e de negócios.
 */
test("o gerente do Financeiro aprova e o membro do Financeiro paga", async ({ page, browser, baseURL }) => {
  await bloquearTerceiros(page);
  const origin = new URL(baseURL!).origin;
  const sufixo = Date.now().toString(36);
  // A marca da execução: o globalTeardown apaga ao final o que este spec criou.
  const marca = marcaDaExecucao();
  const json = async (r: Awaited<ReturnType<typeof page.request.post>>) => { expect(r.ok(), await r.text()).toBeTruthy(); return r.json(); };

  await garantirBancos(page, origin, "plugga", 1);
  // Compras (admin) leva o pedido até Aprovação pela API.
  const fornecedor = await json(await page.request.post("/api/suprimentos/fornecedores", { data: { nome: `Fornecedor Fin ${marca} ${sufixo} (sintético)`, categoria: "material_eletrico" }, headers: { origin } }));
  const pedido = await json(await page.request.post("/api/suprimentos/compras/pedidos", { headers: { origin }, data: { empresa: "plugga", titulo: `Aprovação ${marca} ${sufixo} (sintético)`, destino: "interno", itens: [{ descricao: "Disjuntor de teste", quantidade: "3", unidade: "un" }], prazoEntregaDesejado: "2030-12-10" } }));
  const acao = (corpo: object) => page.request.post(`/api/suprimentos/compras/pedidos/${pedido.id}/acoes`, { headers: { origin }, data: corpo }).then(json);
  await acao({ acao: "iniciar_analise" });
  // Na análise, quem é do Financeiro acompanha, sem os botões de decisão (PLU-328).
  const naAnalise = await comoFinanceiro("gerente.financeiro@plugga.local", "203.0.113.229");
  await expect(passo(naAnalise.pagina).getByText("É a vez de Compras.", { exact: false })).toBeVisible();
  await expect(passo(naAnalise.pagina).getByRole("button")).toHaveCount(0);
  await naAnalise.contexto.close();
  await acao({ acao: "decidir_estoque", origem: "aquisicao" });
  const cotado = await json(await page.request.post(`/api/suprimentos/compras/pedidos/${pedido.id}/cotacoes`, { headers: { origin }, multipart: { fornecedorId: fornecedor.id, valor: "300.00", arquivo: PDF } }));
  await acao({ acao: "selecionar_cotacao", cotacaoId: cotado.cotacoes[0].id });
  await acao({ acao: "enviar_para_aprovacao" });

  // As contas de exemplo do seed usam a senha local do admin (na CI, a mesma de SEED_ADMIN_PASSWORD);
  // contra o dev, com o usuário próprio dos e2e, E2E_SAMPLE_PASSWORD informa a delas.
  async function comoFinanceiro(email: string, ip: string) {
    const contexto = await browser.newContext({ baseURL, storageState: { cookies: [], origins: [] }, extraHTTPHeaders: { "x-forwarded-for": ip } });
    const pagina = await contexto.newPage();
    await bloquearTerceiros(pagina);
    const login = await pagina.request.post("/api/auth/login", { headers: { origin }, data: { email, password: process.env.E2E_SAMPLE_PASSWORD ?? process.env.SEED_ADMIN_PASSWORD ?? "local_only_change_me" } });
    expect(login.ok(), `login de ${email} (precisa de SEED_SAMPLE_TEAM=true no seed)`).toBeTruthy();
    await pagina.goto(`/suprimentos/compras?pedido=${pedido.id}`);
    await expect(ficha(pagina).getByRole("heading", { name: `Aprovação ${marca} ${sufixo} (sintético)` })).toBeVisible();
    // Abre a tela, mas não cria pedido nem edita o pedido de Compras.
    await expect(pagina.getByRole("button", { name: "Novo pedido" })).toHaveCount(0);
    await expect(ficha(pagina).getByRole("button", { name: "Editar pedido" })).toHaveCount(0);
    return { contexto, pagina };
  }

  const gerente = await comoFinanceiro("gerente.financeiro@plugga.local", "203.0.113.229");
  // A barra mostra Suprimentos › Compras para quem é só do Financeiro (a ficha aberta deixa o resto inerte, por isso o DOM).
  await expect(gerente.pagina.locator(".nav-item[aria-current=page]", { hasText: "Compras" })).toBeAttached();
  await passo(gerente.pagina).getByRole("button", { name: "Aprovar compra" }).click();
  const aprovar = janela(gerente.pagina, "Aprovar compra");
  await expect(aprovar.getByRole("button", { name: "Devolver para cotação" })).toBeVisible();
  await aprovar.getByRole("button", { name: "Aprovar compra" }).click();
  await expect(ficha(gerente.pagina).getByText("Compra aprovada.")).toBeVisible();
  await gerente.contexto.close();

  // Quem é só de Compras acompanha o pagamento, sem o seletor da forma (PLU-328).
  const comprador = await browser.newContext({ baseURL, storageState: { cookies: [], origins: [] }, extraHTTPHeaders: { "x-forwarded-for": "203.0.113.223" } });
  const doComprador = await comprador.newPage();
  await bloquearTerceiros(doComprador);
  const entrou = await doComprador.request.post("/api/auth/login", { headers: { origin }, data: { email: "compras.plugga@plugga.local", password: process.env.E2E_SAMPLE_PASSWORD ?? process.env.SEED_ADMIN_PASSWORD ?? "local_only_change_me" } });
  expect(entrou.ok(), "login de compras.plugga@plugga.local (precisa de SEED_SAMPLE_TEAM=true no seed)").toBeTruthy();
  await doComprador.goto(`/suprimentos/compras?pedido=${pedido.id}`);
  await expect(passo(doComprador).getByText("É a vez do Financeiro.", { exact: false })).toBeVisible();
  await expect(ficha(doComprador).getByRole("button", { name: "Registrar pagamento" })).toHaveCount(0);
  const detalhe = await doComprador.request.get(`/api/suprimentos/compras/pedidos/${pedido.id}`);
  expect(detalhe.ok()).toBeTruthy();
  expect(await detalhe.json()).not.toHaveProperty("opcoesPagamento");
  await comprador.close();

  const membro = await comoFinanceiro("financeiro.membro.e2e@plugga.local", "203.0.113.230");
  await expect(ficha(membro.pagina).getByRole("button", { name: "Aprovar compra" })).toHaveCount(0);
  await passo(membro.pagina).getByRole("button", { name: "Registrar pagamento" }).click();
  const pagamento = janela(membro.pagina, "Registrar pagamento");
  await pagamento.getByRole("combobox", { name: /Forma de pagamento/ }).click();
  await membro.pagina.getByRole("option", { name: "PIX" }).click();
  await pagamento.getByRole("group", { name: "Banco", exact: true }).getByRole("button").first().click();
  await pagamento.locator("input[type=file]").setInputFiles({ ...PDF, name: "comprovante.pdf" });
  await pagamento.getByRole("button", { name: "Registrar pagamento" }).click();
  await expect(ficha(membro.pagina).getByText("Pagamento registrado.")).toBeVisible();
  // Confirmar o recebimento é de Compras: o membro do Financeiro não vê o botão.
  await expect(ficha(membro.pagina).getByRole("button", { name: "Confirmar retirada" })).toHaveCount(0);
  await membro.contexto.close();
});

test("reposição por Compras e Estoque, com custo por entrega e nova compra sem histórico", async ({ page, baseURL }) => {
  await bloquearTerceiros(page);
  const origin = new URL(baseURL!).origin;
  const headers = { origin };
  await garantirBancos(page, origin, "waze", 1);
  const sufixo = Date.now().toString(36);
  const marca = marcaDaExecucao();
  const nome = `Disjuntor ${marca} ${sufixo} (sintético)`;
  const titulo = `Reposição ${marca} ${sufixo} (sintético)`;
  const json = async (r: Awaited<ReturnType<typeof page.request.post>>) => { expect(r.ok(), await r.text()).toBeTruthy(); return r.json(); };
  const item = await json(await page.request.post("/api/suprimentos/estoque/itens", { headers, data: { empresa: "waze", codigo: `E2E-${sufixo}`, nome, categoria: "material_eletrico", unidade: "un", estoqueMinimo: "10" } }));
  const fornecedor = await json(await page.request.post("/api/suprimentos/fornecedores", { headers, data: { nome: `Fornecedor ${marca} ${sufixo} (sintético)`, categoria: "material_eletrico" } }));
  const pedidoCriado = () => page.waitForResponse((r) => r.request().method() === "POST" && r.url().endsWith("/compras/pedidos"));
  await page.goto("/suprimentos/compras");
  await page.getByRole("button", { name: "Novo pedido" }).first().click();
  const novo = janela(page, "Novo pedido");
  await novo.getByRole("radio", { name: "Waze Energia" }).check();
  await novo.getByLabel("Nome do pedido").fill(titulo);
  await novo.getByRole("radio", { name: "Cliente", exact: true }).click();
  await novo.getByRole("radio", { name: "Cliente", exact: true }).press("ArrowRight");
  await expect(novo.getByRole("radio", { name: "Estoque", exact: true })).toBeChecked();
  await novo.getByRole("combobox", { name: "Descrição do item 1" }).fill(sufixo);
  await novo.getByRole("option", { name: new RegExp(sufixo) }).click();
  await novo.getByLabel("Quantidade do item 1").fill("4");
  await novo.getByRole("textbox", { name: /Entrega desejada/ }).fill(diaFuturo(20));
  const criado = pedidoCriado();
  await novo.getByRole("button", { name: "Criar pedido" }).click();
  const pedido = await (await criado).json();
  expect(pedido.destino.tipo).toBe("estoque");
  await passo(page).getByRole("button", { name: "Conferir estoque" }).click();
  const analise = janela(page, "Análise de estoque");
  await expect(analise.getByRole("radio", { name: /Usar o estoque/ })).toBeDisabled();
  await analise.getByRole("button", { name: /para cotações/ }).click();
  await expect(passo(page).getByRole("button", { name: "Adicionar cotação" })).toBeVisible();
  const url = `/api/suprimentos/compras/pedidos/${pedido.id}`;
  const cotado = await json(await page.request.post(url + "/cotacoes", { headers, multipart: { fornecedorId: fornecedor.id, valor: "60.00", arquivo: PDF } }));
  for (const data of [{ acao: "selecionar_cotacao", cotacaoId: cotado.cotacoes[0].id }, { acao: "enviar_para_aprovacao" }]) {
    await json(await page.request.post(url + "/acoes", { headers, data }));
  }
  await page.goto(`/suprimentos/compras?pedido=${pedido.id}`);
  await passo(page).getByRole("button", { name: "Aprovar compra" }).click();
  const aprovar = janela(page, "Aprovar compra");
  await expect(aprovar.getByText("Estoque", { exact: true })).toBeVisible();
  await aprovar.getByRole("button", { name: "Aprovar compra" }).click();
  await passo(page).getByRole("button", { name: "Registrar pagamento" }).click();
  const pagamento = janela(page, "Registrar pagamento");
  await pagamento.getByRole("combobox", { name: /Forma de pagamento/ }).click();
  await page.getByRole("option", { name: "PIX" }).click();
  await pagamento.getByRole("group", { name: "Banco", exact: true }).getByRole("button").first().click();
  await pagamento.locator("input[type=file]").setInputFiles(PDF);
  await pagamento.getByRole("button", { name: "Registrar pagamento" }).click();
  for (const custo of [10, 20]) {
    await passo(page).getByRole("button", { name: "Confirmar retirada" }).click();
    const retirada = janela(page, "Confirmar retirada");
    await retirada.getByLabel(/Quantidade recebida de/).selectOption("2");
    await expect(retirada.getByLabel(/Entrou no estoque/)).toHaveAttribute("readonly", "");
    await expect(retirada.getByLabel(/Entrou no estoque/)).toHaveValue("2");
    await retirada.getByLabel(/Custo unitário/).fill(String(custo));
    await retirada.getByLabel("Valor da nota").fill(String(2 * custo));
    await retirada.getByRole("button", { name: "Confirmar retirada" }).click();
    await expect(retirada).toBeHidden();
    const detalhe = await json(await page.request.get(`/api/suprimentos/estoque/itens/${item.id}`));
    expect(Number(detalhe.saldo.emEstoque)).toBe(custo === 10 ? 2 : 4);
    expect(Number(detalhe.saldo.custoMedio)).toBe(custo === 10 ? 10 : 15);
  }
  await expect(ficha(page).getByRole("region", { name: "Pedido concluído" })).toBeVisible();
  await page.goto("/suprimentos/compras");
  const cartao = page.locator(`article[data-pedido="${pedido.id}"]`);
  await page.getByRole("button", { name: "Selecionar pedidos" }).click();
  await expect(cartao.getByRole("checkbox")).toHaveCount(0);
  await page.getByRole("button", { name: "Selecionar pedidos" }).click();
  await cartao.getByRole("button", { name: /Mais ações/ }).click();
  await page.getByRole("menuitem", { name: "Comprar de novo" }).click();
  await expect(novo.getByRole("radio", { name: "Estoque" })).toBeChecked();
  await novo.getByLabel("Nome do pedido").fill(titulo + " 2");
  await novo.getByRole("textbox", { name: /Entrega desejada/ }).fill(diaFuturo(15));
  const duplicado = pedidoCriado();
  await novo.getByRole("button", { name: "Criar pedido" }).click();
  expect(await (await duplicado).json()).toMatchObject({ etapa: "pedido_gerado", destino: { tipo: "estoque" }, pagamento: null, notas: [], recebimentos: [], itens: [{ itemDeEstoque: { id: item.id } }] });

  await page.goto(`/suprimentos/estoque?busca=${sufixo}`);
  await page.getByRole("button", { name: "Selecionar itens" }).click();
  await page.getByRole("checkbox", { name: `Selecionar ${nome}` }).check();
  await page.getByRole("region", { name: "Ações dos itens selecionados" }).getByRole("button", { name: "Aplicar" }).click();
  const pedir = janela(page, "Pedir compra");
  await pedir.getByRole("textbox", { name: /Entrega desejada/ }).fill(diaFuturo(10));
  const doEstoque = pedidoCriado();
  await pedir.getByRole("button", { name: "Criar pedido" }).click();
  expect(await (await doEstoque).json()).toMatchObject({ destino: { tipo: "estoque" }, itens: [{ itemDeEstoque: { id: item.id } }] });
});

test("misto separa 180 m, compra 120 m e recebe pelas duas origens", async ({ page, baseURL }) => {
  await bloquearTerceiros(page);
  const origin = new URL(baseURL!).origin;
  const headers = { origin };
  await garantirBancos(page, origin, "waze", 1);
  const sufixo = Date.now().toString(36);
  const marca = marcaDaExecucao();
  const nome = `Cabo solar ${marca} ${sufixo} (sintético)`;
  const titulo = `Cabo solar 6 mm² ${marca} ${sufixo} (sintético)`;
  const json = async (r: Awaited<ReturnType<typeof page.request.post>>) => { expect(r.ok(), await r.text()).toBeTruthy(); return r.json(); };
  const item = await json(await page.request.post("/api/suprimentos/estoque/itens", { headers, data: { empresa: "waze", codigo: `E2E-${sufixo}`, nome, categoria: "material_eletrico", unidade: "m", saldoInicial: "180", custoUnitario: "2.00", estoqueMinimo: "10" } }));
  const fornecedor = await json(await page.request.post("/api/suprimentos/fornecedores", { headers, data: { nome: `Fornecedor ${marca} ${sufixo} (sintético)`, categoria: "material_eletrico" } }));

  const pedido = await json(await page.request.post("/api/suprimentos/compras/pedidos", { headers, data: {
    empresa: "waze", titulo, destino: "interno", prazoEntregaDesejado: diaFuturo(20).split("/").reverse().join("-"),
    itens: [{ descricao: "Cabo solar 6 mm²", quantidade: "300", itemDeEstoqueId: item.id }],
  } }));
  await page.goto(`/suprimentos/compras?pedido=${pedido.id}`);
  await passo(page).getByRole("button", { name: "Conferir estoque" }).click();
  const analise = janela(page, "Análise de estoque");
  await expect(analise.getByRole("radio", { name: /Usar o estoque e comprar o resto/ })).toBeChecked();
  await expect(analise.getByText("Separa 180 m e cota 120 m")).toBeVisible();
  await analise.getByRole("button", { name: /para cotações/ }).click();
  await passo(page).getByRole("button", { name: "Adicionar cotação" }).click();
  const cotacao = janela(page, "Nova cotação");
  await cotacao.getByRole("combobox", { name: /Fornecedor/ }).click();
  await page.getByRole("option", { name: fornecedor.nome }).click();
  await cotacao.getByLabel("Valor", { exact: true }).fill("360,00");
  await cotacao.getByLabel("Prazo de entrega").fill("4");
  await cotacao.locator("input[type=file]").setInputFiles(PDF);

  await expect(cotacao.getByText("120 m", { exact: true })).toBeVisible();
  const confirmar = cotacao.getByRole("checkbox", { name: /Confirmo que a cotação/ });
  await cotacao.getByRole("button", { name: "Registrar cotação" }).click();
  await expect(confirmar).toHaveAttribute("aria-invalid", "true");
  await expect(cotacao.getByRole("alert")).toHaveText("Confirme que a cotação inclui só o restante a comprar.");
  await confirmar.check();
  await expect(confirmar).toHaveCSS("outline-style", "none");
  await page.keyboard.press("Tab");
  await page.keyboard.press("Shift+Tab");
  await expect(confirmar).toBeFocused();
  await expect(confirmar).toHaveCSS("outline-style", "solid");
  await expect(confirmar).not.toHaveAttribute("aria-invalid", "true");
  await cotacao.getByRole("button", { name: "Registrar cotação" }).click();
  await expect(ficha(page).getByText("Cotação registrada.")).toBeVisible();

  await ficha(page).getByRole("tab", { name: "Cotações", exact: true }).click();
  await ficha(page).getByRole("button", { name: "Escolher", exact: true }).click();
  await expect(ficha(page).getByText("Escolhida", { exact: true })).toBeVisible();
  await ficha(page).getByRole("tab", { name: "Visão geral" }).click();

  await passo(page).getByRole("button", { name: "Enviar para aprovação" }).click();
  await expect(ficha(page).getByText("Pedido enviado para aprovação.")).toBeVisible();
  await passo(page).getByRole("button", { name: "Aprovar compra" }).click();
  await expect(janela(page, "Aprovar compra").getByText("120 m", { exact: true })).toBeVisible();
  await janela(page, "Aprovar compra").getByRole("button", { name: "Aprovar compra" }).click();
  await expect(ficha(page).getByText("Compra aprovada.")).toBeVisible();
  await passo(page).getByRole("button", { name: "Registrar pagamento" }).click();
  const pagamento = janela(page, "Registrar pagamento");
  await pagamento.getByRole("combobox", { name: /Forma de pagamento/ }).click();
  await page.getByRole("option", { name: "PIX" }).click();
  await pagamento.getByRole("group", { name: "Banco", exact: true }).getByRole("button").first().click();
  await pagamento.locator("input[type=file]").setInputFiles(PDF);
  await pagamento.getByRole("button", { name: "Registrar pagamento" }).click();

  await passo(page).getByRole("button", { name: "Confirmar retirada" }).click();
  const retirada = janela(page, "Confirmar retirada");
  await expect(retirada.getByLabel(/Quantidade recebida de .*Estoque/)).toHaveValue("180");
  await expect(retirada.getByLabel(/Quantidade recebida de .*Fornecedor/)).toHaveValue("120");
  const darEntrada = retirada.getByRole("checkbox", { name: /Dar entrada no estoque/ });
  await expect(darEntrada).toBeChecked();
  await expect(darEntrada).toHaveCSS("width", "16px");
  await expect(darEntrada).toHaveCSS("height", "16px");
  await retirada.getByLabel("Custo unitário").fill("3");
  await retirada.getByRole("button", { name: "Confirmar retirada" }).click();
  await expect(ficha(page).getByRole("region", { name: "Pedido concluído" })).toBeVisible();
  const detalhe = await json(await page.request.get(`/api/suprimentos/estoque/itens/${item.id}`));
  expect(Number(detalhe.saldo.emEstoque)).toBe(120);
  expect(Number(detalhe.saldo.reservado)).toBe(0);
  expect(Number(detalhe.saldo.custoMedio)).toBe(3);
});

test("a ficha acompanha estorno, nova baixa e cancelamento do restante", async ({ page, baseURL }) => {
  await bloquearTerceiros(page);
  const headers = { origin: new URL(baseURL!).origin };
  const marca = marcaDaExecucao();
  const json = async (r: Awaited<ReturnType<typeof page.request.post>>) => { expect(r.ok(), await r.text()).toBeTruthy(); return r.json(); };
  await garantirBancos(page, headers.origin, "plugga", 1);
  const fornecedor = await json(await page.request.post("/api/suprimentos/fornecedores", { headers, data: {
    nome: `Materiais ${marca} ${Date.now().toString(36)} (sintético)`, categoria: "material_eletrico",
  } }));
  const pedido = await json(await page.request.post("/api/suprimentos/compras/pedidos", { headers, data: {
    empresa: "plugga", titulo: `Disjuntores para instalação · ${marca}`, destino: "interno",
    itens: [{ descricao: "Disjuntor bipolar", quantidade: "3", unidade: "un" }], prazoEntregaDesejado: "2030-12-10",
  } }));
  const url = `/api/suprimentos/compras/pedidos/${pedido.id}`;
  const acao = (data: object) => page.request.post(url + "/acoes", { headers, data }).then(json);
  await acao({ acao: "iniciar_analise" });
  await acao({ acao: "decidir_estoque", origem: "aquisicao" });
  const cotado = await json(await page.request.post(url + "/cotacoes", { headers, multipart: { fornecedorId: fornecedor.id, valor: "300.00", arquivo: PDF } }));
  await acao({ acao: "selecionar_cotacao", cotacaoId: cotado.cotacoes[0].id });
  await acao({ acao: "enviar_para_aprovacao" });
  const aprovado = await acao({ acao: "aprovar" });
  const conta = `/api/financeiro/lancamentos/${aprovado.contaAPagar.id}`;
  const financeiro = (data: object) => page.request.post(conta + "/acoes", { headers, data }).then(json);
  const estornar = async () => {
    const { pagamentoVisto } = await json(await page.request.get(conta));
    await financeiro({ acao: "estornar_pagamento", motivo: "Dados bancários incorretos", pagamentoVisto });
  };
  const abrir = () => page.goto(`/suprimentos/compras?pedido=${pedido.id}`);
  const dados = ficha(page).getByRole("region", { name: "Dados do pedido" });
  const proxima = (name: string) => passo(page).getByRole("button", { name, exact: true });
  await abrir();
  await proxima("Registrar pagamento").click();
  const pagamento = janela(page, "Registrar pagamento");
  await pagamento.getByRole("combobox", { name: /Forma de pagamento/ }).click();
  await page.getByRole("option", { name: "PIX" }).click();
  await pagamento.getByRole("group", { name: "Banco", exact: true }).getByRole("button").first().click();
  await pagamento.locator("input[type=file]").setInputFiles({ ...PDF, name: "pix.pdf" });
  await pagamento.getByRole("button", { name: "Registrar pagamento" }).click();
  await expect(dados.getByRole("link", { name: "pix.pdf" })).toBeVisible();
  await proxima("Confirmar retirada").click();
  const retirada = janela(page, "Confirmar retirada");
  await retirada.getByLabel(/Quantidade recebida de/).selectOption("1");
  await retirada.getByRole("button", { name: "Confirmar retirada" }).click();
  await expect(ficha(page).getByRole("region", { name: "Entregas do pedido" })).toBeVisible();
  const original = await json(await page.request.get(conta));
  await estornar();
  await abrir();
  await expect(passo(page)).toContainText("Pagamento estornado");
  await expect(passo(page).getByRole("button")).toHaveCount(0);
  await expect(dados).not.toContainText("pix.pdf");
  expect((await page.request.get(url + "/comprovante")).status()).toBe(404);

  const novo = { ...PDF, name: "NOVO.pdf", buffer: Buffer.from(PDF.buffer.toString().replace("1 0 obj", "2 0 obj")) };
  await json(await page.request.post(conta + "/anexos", { headers, multipart: { tipo: "comprovante", arquivo: novo } }));
  await financeiro({ acao: "registrar_pagamento", forma: "boleto", contaCorrenteId: original.contaCorrente.id, pagoEm: original.marcos.pago.pagoEm });
  await abrir();
  await expect(proxima("Confirmar retirada")).toBeVisible();
  await expect(dados).toContainText("Boleto");
  await expect(dados).not.toContainText("PIX");
  await expect(dados.getByRole("link", { name: "NOVO.pdf" })).toBeVisible();
  const download = await page.request.get(url + "/comprovante");
  expect(download.status()).toBe(200);
  expect(await download.body()).toEqual(novo.buffer);

  await estornar();
  await financeiro({ acao: "cancelar", motivo: "Fornecedor dispensou o saldo" });
  await abrir();
  await expect(passo(page)).toContainText("Conta cancelada");
  await expect(dados).not.toContainText("NOVO.pdf");
  expect((await page.request.get(url + "/comprovante")).status()).toBe(404);
  await expect(proxima("Confirmar retirada")).toHaveCount(0);
  await proxima("Cancelar restante").click();
  await janela(page, "Cancelar o restante?").getByRole("button", { name: "Cancelar restante" }).click();
  await expect(ficha(page).getByRole("region", { name: "Pedido cancelado" })).toBeVisible();
  await expect(ficha(page).getByText("Recebido antes do cancelamento")).toBeVisible();
});
