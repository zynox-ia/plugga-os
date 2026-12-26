import { expect, test, type Page } from "@playwright/test";

import { marcaDaExecucao } from "./support/execucao";
import { bloquearTerceiros } from "./support/sem-terceiros";

/**
 * Estoque (PLU-333): o fluxo do material com dados sintéticos. Pela tela: criar
 * o item e dar entrada. Pelo pedido de compra (as ações que a ficha do pedido
 * dispara): atender pelo estoque reserva, e o recebimento converte a reserva
 * em saída. De volta à tela, a ficha e as movimentações mostram cada passo.
 */

// O fluxo, não a animação: com movimento reduzido (que o app respeita) os modais não ficam "instáveis" sob carga.
test.use({ extraHTTPHeaders: { "x-forwarded-for": "203.0.113.229" }, contextOptions: { reducedMotion: "reduce" } });
// Cada ação do pedido espera a API e o refresh da ficha; com a máquina carregada, 5 s não bastam.
const DEPOIS_DA_ACAO = { timeout: 15_000 };

const ficha = (page: Page) => page.locator("dialog[open]").first();
// Compras: a ficha do pedido e as janelas das etapas, que abrem por cima dela.
const pedidoAberto = (page: Page) => page.getByRole("dialog", { name: /^Pedido PC-\d+$/ });
const janela = (page: Page, nome: string) => page.getByRole("dialog", { name: nome, exact: true });
const passo = (page: Page) => pedidoAberto(page).getByRole("region", { name: "Próximo passo" });
const PDF = { name: "cotacao-e2e.pdf", mimeType: "application/pdf", buffer: Buffer.from("%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n") };
/** O nome sintético tem parênteses: escapa para usar em RegExp. */
const literal = (texto: string) => texto.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

function diaFuturo(dias: number): string {
  const d = new Date(Date.now() + dias * 86_400_000);
  return `${String(d.getUTCDate()).padStart(2, "0")}/${String(d.getUTCMonth() + 1).padStart(2, "0")}/${d.getUTCFullYear()}`;
}

/** O pagamento sai de um banco: garante uma conta corrente ativa da Waze, a empresa dos pedidos daqui. */
async function garantirBanco(page: Page, origin: string) {
  const resposta = await page.request.get("/api/financeiro/opcoes");
  expect(resposta.ok(), await resposta.text()).toBe(true);
  const { contasCorrentes } = (await resposta.json()) as { contasCorrentes: { empresa: string; ativa: boolean }[] };
  if (contasCorrentes.some((c) => c.empresa === "waze" && c.ativa)) return;
  const criada = await page.request.post("/api/financeiro/contas-correntes", { headers: { origin }, data: { empresa: "waze", nome: `Banco E2E ${Date.now().toString(36)}`, saldoInicial: "0.00", saldoInicialEm: "2026-01-01" } });
  expect(criada.status(), await criada.text()).toBe(201);
}

/** Novo pedido da Waze, destino interno, com um item vinculado ao item de estoque `nome`; a ficha do pedido fica aberta. */
async function criarPedidoVinculado(page: Page, sufixo: string, nome: string, quantidade: string) {
  await page.goto("/suprimentos/compras");
  await page.getByRole("button", { name: "Novo pedido" }).first().click();
  const novo = janela(page, "Novo pedido");
  await novo.getByRole("radio", { name: "Waze Energia" }).check();
  await novo.getByLabel("Nome do pedido").fill(`Material ${marcaDaExecucao()} ${sufixo} (sintético)`);
  await novo.getByRole("radio", { name: "Uso interno" }).click();
  // Digitar no item busca no estoque; escolher a sugestão vincula.
  await novo.getByRole("combobox", { name: "Descrição do item 1" }).fill(sufixo);
  await novo.getByRole("option", { name: new RegExp(literal(nome)) }).click();
  await expect(novo.getByRole("combobox", { name: "Descrição do item 1" })).toHaveValue(nome);
  await novo.getByLabel("Quantidade do item 1").fill(quantidade);
  await novo.getByRole("textbox", { name: /Entrega desejada/ }).fill(diaFuturo(10));
  await novo.getByRole("button", { name: "Criar pedido" }).click();
  await expect(pedidoAberto(page).getByRole("heading", { name: `Material ${marcaDaExecucao()} ${sufixo} (sintético)` })).toBeVisible(DEPOIS_DA_ACAO);
}

test("item novo recebe entrada, é reservado por um pedido e baixado no recebimento", async ({ page }) => {
  test.slow(); // fluxo longo, de Estoque a Compras e de volta
  await bloquearTerceiros(page);
  const sufixo = Date.now().toString(36).toUpperCase();
  const nome = `Conector ${marcaDaExecucao()} ${sufixo} (sintético)`;

  // 1. Novo item: a Empresa é obrigatória.
  await page.goto("/suprimentos/estoque");
  await page.getByRole("button", { name: "Novo item" }).click();
  const novo = page.getByRole("dialog", { name: "Novo item" });
  await novo.getByRole("button", { name: "Cadastrar item" }).click();
  await expect(novo.getByText("Escolha a empresa do item.")).toBeVisible();
  await novo.getByRole("radio", { name: "Waze Energia" }).click();
  await novo.getByLabel("Nome do item").fill(nome);
  await novo.getByRole("combobox", { name: /Categoria/ }).click();
  await page.getByRole("option", { name: "Material elétrico" }).click();
  await novo.getByLabel("Código").fill(`E2E-${sufixo}`);
  await novo.getByLabel("Estoque mínimo").fill("10");
  await novo.getByRole("button", { name: "Cadastrar item" }).click();

  await expect(ficha(page).getByRole("heading", { name: nome })).toBeVisible(DEPOIS_DA_ACAO);
  const itemId = new URL(page.url()).searchParams.get("item");
  expect(itemId).toBeTruthy();

  // 2. Entrada pela ficha, com quantidade digitada em pt-BR.
  await ficha(page).getByRole("button", { name: "Movimentar", exact: true }).click();
  const mov = page.getByRole("dialog", { name: "Movimentar" });
  await expect(mov.getByText(nome)).toBeVisible();
  await mov.getByLabel("Quantidade").fill("1.050");
  await mov.getByLabel("Custo por un").fill("9,50");
  await mov.getByLabel("Quantidade").fill("50");
  await expect(mov.getByText("A entrada vale R$ 475 e atualiza o custo médio.")).toBeVisible();
  await mov.getByRole("button", { name: "Registrar entrada" }).click();
  await expect(page.getByRole("status").filter({ hasText: `Entrada registrada: ${nome}.` })).toBeVisible();
  await expect(ficha(page).locator("strong", { hasText: /^50 un$/ }).first()).toBeVisible();

  // 3. Pedido de compra com o item vinculado ao estoque (Novo pedido), atendido pelo estoque: reserva 12.
  await criarPedidoVinculado(page, sufixo, nome, "12");
  await passo(page).getByRole("button", { name: "Conferir estoque" }).click();
  const analise = janela(page, "Análise de estoque");
  await expect(analise.getByRole("radio", { name: /Usar o estoque/ })).toBeChecked(DEPOIS_DA_ACAO);
  await analise.getByRole("button", { name: "Usar estoque" }).click();
  await expect(passo(page).getByRole("button", { name: "Confirmar retirada" })).toBeVisible(DEPOIS_DA_ACAO);

  await page.goto(`/suprimentos/estoque?item=${itemId}`);
  await expect(ficha(page).getByRole("heading", { name: nome })).toBeVisible(DEPOIS_DA_ACAO);
  const reservas = ficha(page).getByRole("region", { name: "Reservas" });
  await expect(reservas.getByText("12 un")).toBeVisible();
  await expect(ficha(page).getByRole("region", { name: "Saldo do item" })).toContainText("12 un");
  await expect(ficha(page).locator("strong", { hasText: /^38 un$/ }).first()).toBeVisible();

  // Os detalhes trazem o histórico: a movimentação aparece com o ícone do tipo nomeado.
  await expect(ficha(page).getByRole("region", { name: "Movimentações" }).getByRole("img", { name: "Reserva" })).toBeVisible();

  // 4. Recebimento: a reserva vira saída.
  await reservas.getByRole("link", { name: "Abrir pedido" }).click();
  await passo(page).getByRole("button", { name: "Confirmar retirada" }).click();
  await janela(page, "Confirmar retirada").getByRole("button", { name: "Confirmar retirada" }).click();
  await expect(pedidoAberto(page).getByText("Recebimento confirmado", { exact: false })).toBeVisible(DEPOIS_DA_ACAO);

  await page.goto(`/suprimentos/estoque?visao=movimentacoes&item_mov=${itemId}`);
  const lista = page.locator("#estoque-conteudo");
  await expect(lista.getByRole("button", { name: new RegExp(`^Saída de ${nome.replace(/[()]/g, "\\$&")}, −12 un`) })).toBeVisible();
  await expect(lista.getByRole("button", { name: new RegExp(`^Reserva de ${nome.replace(/[()]/g, "\\$&")}, 12 un`) })).toBeVisible();
  await expect(lista.getByRole("button", { name: new RegExp(`^Entrada de ${nome.replace(/[()]/g, "\\$&")}, \\+50 un`) })).toBeVisible();

  // A linha abre o detalhe também pelo teclado.
  await lista.getByRole("button", { name: new RegExp(`^Saída de`) }).focus();
  await page.keyboard.press("Enter");
  const detalhe = page.getByRole("dialog", { name: new RegExp(`^Saída · ${nome.replace(/[()]/g, "\\$&")}`) });
  await expect(detalhe.getByText("Movimentação registrada não se edita")).toBeVisible();
  await detalhe.getByRole("button", { name: "Ver item" }).click();
  await expect(ficha(page).getByRole("region", { name: "Saldo do item" })).toContainText("38 un");
  await expect(ficha(page).getByText(/Nenhuma reserva/)).toBeVisible();
});

test("Movimentar: trocar o item limpa a prévia; data impossível ou futura é bloqueada", async ({ page }) => {
  await bloquearTerceiros(page);
  await page.goto("/suprimentos/estoque");
  await page.getByRole("button", { name: "Movimentar", exact: true }).first().click();
  const mov = page.getByRole("dialog", { name: "Movimentar" });
  const opcoes = mov.getByRole("list", { name: "Itens" }).getByRole("button");
  test.skip(await opcoes.count() === 0, "sem itens no banco local");
  await opcoes.first().click();
  await expect(mov.getByText("Depois", { exact: true })).toBeVisible();
  await mov.getByRole("button", { name: "Trocar" }).click();
  await expect(mov.getByRole("searchbox", { name: "Item" })).toBeVisible();
  await expect(mov.getByText("Depois", { exact: true })).toBeHidden();
  await opcoes.first().click();

  await mov.getByRole("radio", { name: "Saída" }).check();
  const data = mov.getByRole("textbox", { name: "Saiu em" });
  await data.fill("31/02/2026");
  await mov.getByRole("button", { name: "Registrar saída" }).click();
  await expect(mov.getByText("Informe a data (dd/mm/aaaa).")).toBeVisible();
  const amanha = new Date(Date.now() + 2 * 86_400_000);
  await data.fill(`${String(amanha.getUTCDate()).padStart(2, "0")}/${String(amanha.getUTCMonth() + 1).padStart(2, "0")}/${amanha.getUTCFullYear()}`);
  await mov.getByRole("button", { name: "Registrar saída" }).click();
  await expect(mov.getByText("A data não pode ser futura.")).toBeVisible();
  await expect(data).toHaveAttribute("aria-invalid", "true");
});

test("aquisição de item vinculado dá entrada no estoque no recebimento", async ({ page, baseURL }) => {
  test.slow(); // as 7 etapas da aquisição
  await bloquearTerceiros(page);
  const origem = { origin: new URL(baseURL!).origin };
  await garantirBanco(page, origem.origin);
  const sufixo = Date.now().toString(36).toUpperCase();
  const nome = `Disjuntor ${marcaDaExecucao()} ${sufixo} (sintético)`;
  const item = await page.request.post("/api/suprimentos/estoque/itens", { headers: origem, data: { empresa: "waze", codigo: `E2E-${sufixo}`, nome, categoria: "material_eletrico", unidade: "un", estoqueMinimo: "0" } });
  expect(item.status(), await item.text()).toBe(201);
  const { id: itemId } = (await item.json()) as { id: string };
  const fornecedor = await page.request.post("/api/suprimentos/fornecedores", { headers: origem, data: { nome: `Fornecedor ${marcaDaExecucao()} ${sufixo} (sintético)`, categoria: "material_eletrico" } });
  expect(fornecedor.status(), await fornecedor.text()).toBe(201);
  const { nome: nomeDoFornecedor } = (await fornecedor.json()) as { nome: string };

  await criarPedidoVinculado(page, sufixo, nome, "5");
  await passo(page).getByRole("button", { name: "Conferir estoque" }).click();
  const analise = janela(page, "Análise de estoque");
  await analise.getByRole("radio", { name: /Comprar tudo/ }).check();
  await analise.getByRole("button", { name: /para cotações/ }).click();
  await expect(pedidoAberto(page).getByText("Precisa comprar: o pedido foi para Cotações.")).toBeVisible(DEPOIS_DA_ACAO);
  await passo(page).getByRole("button", { name: "Adicionar cotação" }).click();
  const cotacao = janela(page, "Nova cotação");
  await cotacao.getByRole("combobox", { name: /Fornecedor/ }).click();
  await page.getByRole("option", { name: nomeDoFornecedor }).click();
  await cotacao.getByLabel("Valor", { exact: true }).fill("190,00");
  await cotacao.getByLabel("Prazo de entrega").fill("2");
  await cotacao.locator("input[type=file]").setInputFiles(PDF);
  await cotacao.getByRole("button", { name: "Registrar cotação" }).click();
  await expect(pedidoAberto(page).getByText("Cotação registrada.")).toBeVisible(DEPOIS_DA_ACAO);
  await pedidoAberto(page).getByRole("tab", { name: "Cotações", exact: true }).click();
  await pedidoAberto(page).getByRole("button", { name: "Escolher", exact: true }).click();
  await pedidoAberto(page).getByRole("tab", { name: "Visão geral" }).click();
  await passo(page).getByRole("button", { name: "Enviar para aprovação" }).click();
  await passo(page).getByRole("button", { name: "Aprovar compra" }).click();
  await janela(page, "Aprovar compra").getByRole("button", { name: "Aprovar compra" }).click();
  await passo(page).getByRole("button", { name: "Registrar pagamento" }).click();
  const pagamento = janela(page, "Registrar pagamento");
  await pagamento.getByRole("combobox", { name: /Forma de pagamento/ }).click();
  await page.getByRole("option", { name: "PIX" }).click();
  await pagamento.getByRole("group", { name: "Banco", exact: true }).getByRole("button").first().click();
  await pagamento.locator("input[type=file]").setInputFiles({ ...PDF, name: "comprovante.pdf" });
  await pagamento.getByRole("button", { name: "Registrar pagamento" }).click();
  await expect(pedidoAberto(page).getByText("Pagamento registrado.")).toBeVisible(DEPOIS_DA_ACAO);

  await passo(page).getByRole("button", { name: "Confirmar retirada" }).click();
  const retirada = janela(page, "Confirmar retirada");
  await expect(retirada.getByRole("checkbox", { name: `Dar entrada no estoque de ${nome}` })).toBeChecked();
  await expect(retirada.getByLabel(/Entrou no estoque/)).toHaveValue("5");
  await retirada.getByRole("button", { name: "Confirmar retirada" }).click();
  await expect(retirada.getByText("Informe o custo, como 9,50.")).toBeVisible();
  await retirada.getByLabel(/Custo unitário/).fill("38,00");
  await retirada.getByRole("button", { name: "Confirmar retirada" }).click();
  await expect(pedidoAberto(page).getByText("Recebimento confirmado: aquisição concluída.")).toBeVisible(DEPOIS_DA_ACAO);

  await page.goto(`/suprimentos/estoque?item=${itemId}`);
  await expect(ficha(page).getByRole("region", { name: "Saldo do item" })).toContainText("5 un");
  await expect(ficha(page).getByRole("region", { name: "Saldo do item" })).toContainText("R$ 190");
});

test("itens selecionados viram um pedido por empresa", async ({ page, baseURL }) => {
  await bloquearTerceiros(page);
  const origem = { origin: new URL(baseURL!).origin };
  const sufixo = Date.now().toString(36).toUpperCase();
  const nomes = (["waze", "plugga"] as const).map((empresa) => ({ empresa, nome: `Luva ${empresa} ${marcaDaExecucao()} ${sufixo} (sintético)` }));
  for (const { empresa, nome } of nomes) {
    const criado = await page.request.post("/api/suprimentos/estoque/itens", { headers: origem, data: { empresa, codigo: `E2E-${empresa}-${sufixo}`, nome, categoria: "material_eletrico", unidade: "un", estoqueMinimo: "10" } });
    expect(criado.status(), await criado.text()).toBe(201);
  }

  await page.goto(`/suprimentos/estoque?busca=${sufixo}`);
  await page.getByRole("button", { name: "Selecionar itens" }).click();
  for (const { nome } of nomes) await page.getByRole("checkbox", { name: `Selecionar ${nome}` }).check();
  const barra = page.getByRole("region", { name: "Ações dos itens selecionados" });
  await expect(barra).toContainText("2 selecionados");
  await barra.getByRole("button", { name: "Aplicar" }).click();

  // A quantidade sugerida é o que falta para o mínimo; a entrega é obrigatória.
  const pedir = janela(page, "Pedir compra");
  await expect(pedir.getByLabel(`Quantidade de ${nomes[0]!.nome}`)).toHaveValue("10");
  await pedir.getByRole("button", { name: "Criar 2 pedidos" }).click();
  await expect(pedir.getByRole("alert")).toBeVisible();
  await pedir.getByRole("textbox", { name: /Entrega desejada/ }).fill(diaFuturo(10));
  await pedir.getByRole("button", { name: "Criar 2 pedidos" }).click();
  await expect(page.getByRole("status").filter({ hasText: /^Pedidos criados: PC-\d+, PC-\d+\.$/ })).toBeVisible(DEPOIS_DA_ACAO);
  await expect(barra).toBeHidden();
});

test("detalhes do item: \"Ver todas\" alcança o histórico com mais de 30 dias", async ({ page, baseURL }) => {
  await bloquearTerceiros(page);
  const origem = { origin: new URL(baseURL!).origin };
  const sufixo = Date.now().toString(36).toUpperCase();
  const nome = `Abraçadeira ${marcaDaExecucao()} ${sufixo} (sintético)`;
  const item = await page.request.post("/api/suprimentos/estoque/itens", { headers: origem, data: { empresa: "waze", codigo: `E2E-${sufixo}`, nome, categoria: "material_eletrico", unidade: "un", estoqueMinimo: "0" } });
  expect(item.status(), await item.text()).toBe(201);
  const { id: itemId } = (await item.json()) as { id: string };
  // Uma entrada de 60 dias atrás e mais cinco de hoje: a antiga fica fora das cinco da janela.
  const dia = (atras: number) => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Manaus" }).format(new Date(Date.now() - atras * 86_400_000));
  for (const [data, quantidade] of [[dia(60), "7"], ...Array.from({ length: 5 }, () => [dia(0), "1"])]) {
    const r = await page.request.post("/api/suprimentos/estoque/movimentacoes", { headers: origem, data: { tipo: "entrada", itemId, quantidade, custoUnitario: "2.00", data, origem: { tipo: "outra" } } });
    expect(r.status(), await r.text()).toBe(201);
  }

  await page.goto(`/suprimentos/estoque?item=${itemId}`);
  const movimentacoes = ficha(page).getByRole("region", { name: "Movimentações" });
  await expect(movimentacoes.getByRole("listitem")).toHaveCount(5);
  await movimentacoes.getByRole("button", { name: "Ver todas" }).click();
  await expect(movimentacoes.getByRole("listitem")).toHaveCount(6);
  await expect(movimentacoes.getByRole("listitem").last()).toContainText("+7 un");
});

test("devolução de projeto volta sem custo digitado; \"Item ativo\" inativa ao salvar", async ({ page, baseURL }) => {
  await bloquearTerceiros(page);
  const origem = { origin: new URL(baseURL!).origin };
  const sufixo = Date.now().toString(36).toUpperCase();
  const nome = `Parafuso ${marcaDaExecucao()} ${sufixo} (sintético)`;
  const item = await page.request.post("/api/suprimentos/estoque/itens", { headers: origem, data: { empresa: "waze", codigo: `E2E-${sufixo}`, nome, categoria: "material_eletrico", unidade: "un", estoqueMinimo: "0", saldoInicial: "10", custoUnitario: "2.00" } });
  expect(item.status(), await item.text()).toBe(201);
  const { id: itemId } = (await item.json()) as { id: string };
  const { obras } = (await (await page.request.get("/api/suprimentos/estoque/opcoes")).json()) as { obras: { id: string; nome: string; empresa: string }[] };
  const obra = obras.find((o) => o.empresa === "waze");
  // Só devolve o projeto que recebeu o item: antes, uma saída de 4 para ele.
  if (obra) {
    const hoje = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Manaus" }).format(new Date());
    const saida = await page.request.post("/api/suprimentos/estoque/movimentacoes", { headers: origem, data: { tipo: "saida", itemId, quantidade: "4", data: hoje, destino: { tipo: "obra", obraId: obra.id } } });
    expect(saida.status(), await saida.text()).toBe(201);
  }

  await page.goto(`/suprimentos/estoque?item=${itemId}`);
  if (obra) {
    await ficha(page).getByRole("button", { name: "Movimentar", exact: true }).click();
    const mov = page.getByRole("dialog", { name: "Movimentar" });
    await mov.getByRole("radio", { name: "Devolução" }).check();
    await mov.getByRole("combobox", { name: "Projeto que devolveu" }).click();
    await page.getByRole("option", { name: obra.nome, exact: true }).first().click();
    await mov.getByLabel("Quantidade").fill("3");
    await expect(mov.getByText("Volta pelo custo médio, R$ 2 por un.")).toBeVisible();
    await mov.getByRole("button", { name: "Registrar devolução" }).click();
    await expect(page.getByRole("status").filter({ hasText: `Devolução registrada: ${nome}.` })).toBeVisible(DEPOIS_DA_ACAO);
    await expect(ficha(page).getByRole("region", { name: "Saldo do item" })).toContainText("9 un");
  }

  await ficha(page).getByRole("button", { name: "Editar item" }).click();
  const editar = page.getByRole("dialog", { name: "Editar item" });
  await editar.getByRole("switch", { name: "Item ativo" }).uncheck();
  await editar.getByRole("button", { name: "Salvar alterações" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Item atualizado." })).toBeVisible(DEPOIS_DA_ACAO);
  await expect(ficha(page).getByRole("region", { name: "Saldo do item" })).toContainText("Inativo");
});

test("Movimentações: valor em estoque, filtro por tipo, linha do tempo com detalhe e \"Ver mais\"", async ({ page, baseURL }) => {
  await bloquearTerceiros(page);
  const origem = { origin: new URL(baseURL!).origin };
  const sufixo = Date.now().toString(36).toUpperCase();
  const nome = `Terminal ${marcaDaExecucao()} ${sufixo} (sintético)`;
  const item = await page.request.post("/api/suprimentos/estoque/itens", { headers: origem, data: { empresa: "waze", codigo: `E2E-${sufixo}`, nome, categoria: "material_eletrico", unidade: "un", estoqueMinimo: "0" } });
  expect(item.status(), await item.text()).toBe(201);
  const { id: itemId } = (await item.json()) as { id: string };
  const hoje = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Manaus" }).format(new Date());
  // Onze entradas e uma contagem a menos: passa das dez que a linha do tempo mostra de início.
  for (let i = 0; i < 11; i++) {
    const r = await page.request.post("/api/suprimentos/estoque/movimentacoes", { headers: origem, data: { tipo: "entrada", itemId, quantidade: "2", custoUnitario: "3.00", data: hoje, origem: { tipo: "outra" } } });
    expect(r.status(), await r.text()).toBe(201);
  }
  const ajuste = await page.request.post("/api/suprimentos/estoque/movimentacoes", { headers: origem, data: { tipo: "ajuste", itemId, saldoContado: "20", data: hoje, observacao: "Contagem E2E" } });
  expect(ajuste.status(), await ajuste.text()).toBe(201);

  await page.goto(`/suprimentos/estoque?visao=movimentacoes&item_mov=${itemId}`);
  await expect(page.getByRole("region", { name: "Valor em estoque" })).toContainText("em 8 semanas");
  const linha = page.getByRole("region", { name: "Movimentações", exact: true });
  const cartoes = linha.getByRole("button", { name: /Ver detalhes$/ });
  await expect(linha.getByRole("heading", { name: "12 movimentações" })).toBeVisible();
  await expect(cartoes).toHaveCount(10);
  await linha.getByRole("button", { name: "Ver mais 2" }).click();
  await expect(cartoes).toHaveCount(12);

  await linha.getByRole("button", { name: "Ajustes", exact: true }).click();
  await expect(page).toHaveURL(/tipo=ajuste/);
  await expect(cartoes).toHaveCount(1);
  await expect(cartoes.first()).toContainText("Contagem E2E");
  await cartoes.first().click();
  await expect(page.getByRole("dialog", { name: `Ajuste · ${nome}` })).toContainText("Contagem E2E");
});
