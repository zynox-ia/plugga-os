import { expect, test, type Page } from "@playwright/test";

// IP sintético próprio: as mutações deste spec têm o seu balde no limite da API (429 na CI 45294325288).
test.use({ extraHTTPHeaders: { "x-forwarded-for": "203.0.113.249" } });

const MUTATION_TIMEOUT_MS = 15_000;

/**
 * O seletor que a pessoa vê, pelo papel acessível. `getByLabel` também acha
 * cópias escondidas: no build de produção, um recarregamento sob carga às vezes
 * deixa órfão o bloco de streaming do React (`<div hidden id="S:0">`) com uma
 * segunda cópia da tela, e o teste falhava por modo estrito sem nada errado no
 * que aparece na tela.
 */
function seletorDePipeline(page: Page) {
  return page.getByRole("combobox", { name: "Selecionar pipeline" });
}

/**
 * Cria um pipeline com toda a equipe comercial disponível. Na CI, as contas de
 * exemplo do seed (SEED_SAMPLE_TEAM) dão alguém com papel comercial na Plugga.
 */
async function criarPipeline(page: Page, nome: string): Promise<void> {
  await page.goto("/comercial/pipelines");
  await expect(page.getByRole("heading", { level: 1, name: "Pipelines" })).toBeVisible();
  const modal = page.getByRole("dialog", { name: "Configurar pipelines" });
  const criarPrimeiro = page.getByRole("button", { name: "Criar pipeline" });
  if (await criarPrimeiro.isVisible()) {
    await criarPrimeiro.click();
  } else {
    await page.getByRole("button", { name: "Configurar pipelines" }).click();
    await modal.getByRole("button", { name: "Novo pipeline" }).click();
  }
  await modal.getByLabel(/^Nome do pipeline( \*| \(obrigatório\))$/).fill(nome);

  // Equipe por funil saiu: quem pode ser responsável vem de Equipe e Acessos
  // (SEED_SAMPLE_TEAM=true traz alguém do CRM), então o pipeline só escolhe a empresa.
  await modal.getByRole("radio", { name: /^Plugga/ }).check();
  await modal.getByRole("button", { name: "Criar pipeline" }).click();
  await expect(modal.getByRole("status").filter({ hasText: "Alterações salvas." })).toBeVisible({ timeout: MUTATION_TIMEOUT_MS });
  await modal.getByRole("button", { name: "Fechar" }).click();
  const seletor = seletorDePipeline(page);
  const id = await seletor.getByRole("option", { name: new RegExp(nome) }).getAttribute("value");
  expect(id).not.toBeNull();
  await seletor.selectOption(id!);
  await expect(page.getByRole("region", { name: `Negócios do pipeline ${nome}` })).toBeVisible();
}

test.describe("Negócios no quadro do pipeline (PLU-271)", () => {
  test("cria lead sem cliente, muda de etapa, perde com revisita e só exclui a etapa com destino", async ({ page }) => {
    const marca = Date.now();
    const pipeline = `Negócios E2E ${marca}`;
    const titulo = `Hotel E2E ${marca} — usina 120 kWp`;
    await criarPipeline(page, pipeline);

    // Novo lead já na coluna Qualificação: o modal capta nome e contato, e o
    // responsável vem de Equipe e Acessos (o primeiro elegível já vem escolhido).
    await page.getByRole("button", { name: "Novo lead em Qualificação" }).click();
    const novo = page.getByRole("dialog", { name: "Novo lead", exact: true });
    await expect(novo.getByRole("combobox", { name: /^Etapa inicial/ })).toContainText("Qualificação");
    await novo.getByLabel(/^Nome do lead \/ Razão Social( \*| \(obrigatório\))$/).fill(titulo);
    await novo.getByLabel("Telefone / WhatsApp", { exact: true }).fill("(92) 99999-0003");
    const cadastro = page.waitForResponse((response) => new URL(response.url()).pathname === "/api/leads" && response.request().method() === "POST");
    await novo.getByRole("button", { name: "Cadastrar lead" }).click();
    const respostaCadastro = await cadastro;
    expect(respostaCadastro.status()).toBe(201);
    expect(await respostaCadastro.json()).toMatchObject({ client: null, lead: { name: titulo } });

    const card = page.getByRole("article", { name: `Lead ${titulo}`, exact: true });
    await expect(card).toBeVisible({ timeout: MUTATION_TIMEOUT_MS });
    await expect(page.getByRole("region", { name: "Negócios em Qualificação", exact: true }).getByRole("article", { name: `Lead ${titulo}`, exact: true })).toBeVisible();

    // Muda de etapa pelo menu do card (a alternativa ao arrastar) e continua lá depois de recarregar.
    const viewportOriginal = page.viewportSize();
    expect(viewportOriginal).not.toBeNull();
    // Mantém a barra lateral visível para o recorte do quadro ocorrer dentro da janela.
    await page.setViewportSize({ width: 840, height: viewportOriginal!.height });
    const quadroColunas = page.getByRole("region", { name: `Negócios do pipeline ${pipeline}` }).locator("[data-quadro-colunas]");
    // As colunas do quadro têm 260 px fixos (Figma 01A): com o quadro largo o scroll máximo não chega a recortar o botão.
    // Estreitar o quadro força o recorte sem mudar a regra testada (o menu fecha quando o botão sai do quadro).
    await quadroColunas.evaluate((quadro) => {
      quadro.style.maxWidth = "240px";
      // Sem o encaixe por coluna, o scroll para exatamente onde o botão fica recortado, ainda dentro da janela.
      quadro.style.scrollSnapType = "none";
    });
    const botaoAcoes = card.getByRole("button", { name: `Ações de ${titulo}` });
    await botaoAcoes.click();
    const menuAcoes = page.getByRole("menu", { name: `Ações de ${titulo}` });
    await expect(menuAcoes).toBeVisible();
    const distanciaParaRecortar = await botaoAcoes.evaluate((botao) => {
      const quadro = botao.closest("[data-quadro-colunas]");
      if (!quadro) throw new Error("O botão de ações precisa estar dentro do quadro Kanban.");
      return botao.getBoundingClientRect().right - quadro.getBoundingClientRect().left + 1;
    });
    await quadroColunas.evaluate((quadro, distancia) => {
      quadro.scrollLeft += distancia;
    }, distanciaParaRecortar);
    await expect.poll(() => botaoAcoes.evaluate((botao) => {
      const botaoRect = botao.getBoundingClientRect();
      const quadroRect = botao.closest("[data-quadro-colunas]")!.getBoundingClientRect();
      const aindaNaJanela = botaoRect.right > 0 && botaoRect.left < window.innerWidth;
      const recortadoPeloQuadro = botaoRect.right <= quadroRect.left || botaoRect.left >= quadroRect.right;
      return aindaNaJanela && recortadoPeloQuadro;
    })).toBe(true);
    await expect(botaoAcoes).toHaveAttribute("aria-expanded", "false");
    await expect(menuAcoes).toHaveCount(0);
    await quadroColunas.evaluate((quadro) => {
      quadro.scrollLeft = 0;
      quadro.style.maxWidth = "";
      quadro.style.scrollSnapType = "";
    });
    await page.setViewportSize(viewportOriginal!);
    await expect(botaoAcoes).toBeVisible();

    await botaoAcoes.click();
    const moverParaProposta = page.waitForResponse((response) =>
      new URL(response.url()).pathname.match(/^\/api\/leads\/[^/]+\/etapa$/) !== null
      && response.request().method() === "POST"
      && response.status() === 200,
    );
    await page.getByRole("menuitem", { name: "Mover negócio" }).click();
    // O pop-up sugere a etapa seguinte (Proposta); o destino é conferido antes de confirmar.
    const mover = page.getByRole("dialog", { name: "Mover negócio" });
    await expect(mover.getByRole("combobox", { name: "Destino" })).toContainText("Proposta");
    await mover.getByRole("button", { name: "Confirmar mudança" }).click();
    await moverParaProposta;
    await expect(page.getByRole("region", { name: "Negócios em Proposta", exact: true }).getByRole("article", { name: `Lead ${titulo}`, exact: true })).toBeVisible({ timeout: MUTATION_TIMEOUT_MS });
    await page.reload();
    await expect(page.getByRole("region", { name: "Negócios em Proposta", exact: true }).getByRole("article", { name: `Lead ${titulo}`, exact: true })).toBeVisible();

    // Perder exige motivo; "Sem retorno / desistiu" exige a data de revisita.
    await card.getByRole("button", { name: `Ações de ${titulo}` }).click();
    await page.getByRole("menuitem", { name: "Perdido" }).click();
    const perda = page.getByRole("dialog", { name: "Marcar como perdido" });
    await perda.getByRole("button", { name: "Registrar perda" }).click();
    await expect(perda.getByRole("alert").filter({ hasText: "Escolha o motivo da perda." })).toHaveCount(2);
    await perda.getByRole("combobox", { name: "Motivo" }).click();
    await page.getByRole("option", { name: /^Sem retorno \/ desistiu/ }).click();
    await perda.getByRole("button", { name: "Registrar perda" }).click();
    await expect(perda.getByRole("alert").filter({ hasText: "Este motivo pede a data para revisitar." })).toBeVisible();
    await perda.getByLabel("Revisitar em", { exact: true }).fill("10/01/2099");
    await perda.getByRole("button", { name: "Registrar perda" }).click();
    await expect(card).toHaveCount(0, { timeout: MUTATION_TIMEOUT_MS });

    // Na Lista, com os perdidos, o negócio aparece com a situação.
    await page.getByRole("link", { name: "Todos os negócios", exact: true }).click();
    await expect(page).toHaveURL(/visao=lista/);
    // Desde o 66225cc a lista abre em "Em aberto": o perdido aparece no filtro Perdidos, e não em aberto.
    const linha = page.getByRole("row").filter({ hasText: titulo });
    await expect(linha).toHaveCount(0);
    await page.getByRole("group", { name: "Situação" }).getByRole("button", { name: "Perdidos", exact: true }).click();
    await expect(linha).toHaveCount(1);

    // A etapa Proposta tem o negócio: excluir pede o destino.
    await page.getByRole("button", { name: "Configurar pipelines" }).click();
    const config = page.getByRole("dialog", { name: "Configurar pipelines" });
    await config.getByRole("tab", { name: /Etapas/ }).click();
    // Figma 02B: excluir fica no menu da etapa e o destino é escolhido no pop-up de confirmação.
    await config.getByRole("button", { name: "Ações de Proposta" }).click();
    await page.getByRole("button", { name: "Excluir Proposta" }).click();
    const exclusao = page.getByRole("dialog", { name: "Excluir Proposta" });
    await exclusao.getByLabel("Etapa de destino").selectOption({ label: "Negociação" });
    await exclusao.getByRole("button", { name: "Excluir e mover" }).click();
    await config.getByRole("button", { name: "Salvar alterações" }).click();
    await expect(config.getByRole("status").filter({ hasText: "Alterações salvas." })).toBeVisible({ timeout: MUTATION_TIMEOUT_MS });
    await config.getByRole("button", { name: "Arquivar" }).click();
    await expect(config.getByText("Arquivado", { exact: true })).toBeVisible({ timeout: MUTATION_TIMEOUT_MS });
  });
});
