import { expect, test, type Page } from "@playwright/test";

import { marcaDaExecucao } from "./support/execucao";
import { criarPipelineProprio } from "./support/pipeline-proprio";
import { bloquearTerceiros } from "./support/sem-terceiros";

/**
 * Movimento de entrada em todas as telas (PLU-325, segunda entrega). Só lê
 * (o único dado criado é o pipeline do teste dos Pipelines, arquivado no fim). Cada tela tem uma raiz de movimento que entra uma vez
 * e termina limpa; trocar de aba anima só o painel novo; buscar, filtrar e
 * recarregar dados não re-animam; com movimento reduzido nada é tocado; sem
 * JavaScript a tela aparece sozinha.
 */
const TELAS = [
  "/", "/comercial/pipelines", "/comercial/pipelines?visao=lista", "/comercial/pipelines?visao=previsao",
  "/clientes", "/comercial/contratos", "/comercial/oportunidades", "/comercial/atividades", "/crm",
  "/documentos", "/agentes-ia", "/administracao", "/estrutura", "/jobs",
  "/configuracoes", "/configuracoes?aba=seguranca", "/configuracoes?aba=notificacoes",
  "/configuracoes?aba=equipe", "/configuracoes?aba=integracoes",
];

test.use({ extraHTTPHeaders: { "x-forwarded-for": "203.0.113.160" } });

type Tocado = HTMLElement & { _gsap?: unknown };
/** Elementos que o GSAP animou (ele guarda `_gsap` no alvo). */
const tocados = (page: Page) => page.evaluate(() => [...document.querySelectorAll<Tocado>("*")].filter((el) => el._gsap).length);
/** Desses, os que ainda carregam estilo inline da entrada. */
const comResiduo = (page: Page) => page.evaluate(() =>
  [...document.querySelectorAll<Tocado>("*")].filter((el) => el._gsap && /opacity|transform|transition/.test(el.getAttribute("style") ?? "")).length);
/** Toda raiz de movimento terminou a entrada. */
async function entradaTerminada(page: Page) {
  await expect(page.locator("[data-plg-raiz]").first()).toBeAttached();
  await expect.poll(() => page.evaluate(() => [...document.querySelectorAll("[data-plg-raiz]")].every((el) => el.hasAttribute("data-plg-pronto")))).toBe(true);
  await expect(page.locator("[data-plg-aguarda]")).toHaveCount(0);
  await expect.poll(() => comResiduo(page)).toBe(0);
}
/** A partir de agora, registra toda mudança de estilo do GSAP que pareça uma entrada, separando o painel de aba do resto. */
const vigiar = (page: Page) => page.evaluate(() => {
  const registro: { noPainel: boolean }[] = [];
  (window as unknown as { entradas: typeof registro }).entradas = registro;
  new MutationObserver((mudancas) => {
    for (const m of mudancas) {
      const el = m.target as Tocado;
      if (!el._gsap || el.closest("dialog") || !/opacity: 0|translate\(|translate3d|scale\(/.test(el.getAttribute("style") ?? "")) continue;
      registro.push({ noPainel: !!el.closest(".plg-painel, .lista-negocios, .quadro-area-colunas, [data-quadro-area]") });
    }
  }).observe(document.body, { attributes: true, attributeFilter: ["style"], subtree: true });
});
const entradas = (page: Page) => page.evaluate(() => (window as unknown as { entradas: { noPainel: boolean }[] }).entradas);

test.beforeEach(async ({ page }) => {
  await bloquearTerceiros(page);
});

test.describe("com movimento", () => {
  test.beforeEach(async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "no-preference" });
  });

  test("toda tela tem raiz de movimento, entra uma vez e termina sem estilo residual", async ({ page }) => {
    test.setTimeout(TELAS.length * 15_000);
    for (const tela of TELAS) {
      await page.goto(tela);
      await entradaTerminada(page);
    }
  });

  test("Configurações: trocar de aba anima só o painel; título e abas ficam parados", async ({ page }) => {
    await page.goto("/configuracoes?aba=perfil");
    await entradaTerminada(page);
    await vigiar(page);
    for (const aba of ["Segurança", "Notificações", "Equipe"]) {
      await page.getByRole("tab", { name: aba, exact: true }).click();
      await expect(page.getByRole("tab", { name: aba, exact: true })).toHaveAttribute("aria-selected", "true");
      await entradaTerminada(page);
    }
    const registro = await entradas(page);
    expect(registro.length).toBeGreaterThan(0);
    expect(registro.filter((e) => !e.noPainel)).toEqual([]);
    // Filtrar a equipe não re-anima nada.
    await vigiar(page);
    await page.getByRole("radio", { name: "Inativos", exact: true }).check();
    await page.getByRole("radio", { name: "Todos", exact: true }).check();
    expect(await entradas(page)).toEqual([]);
  });

  test("Clientes: buscar, filtrar e recarregar não re-animam; a aba Lista entra como painel", async ({ page }) => {
    await page.goto("/clientes");
    await entradaTerminada(page);
    await vigiar(page);
    const busca = page.getByRole("searchbox", { name: "Buscar cliente" });
    await busca.fill("nada-com-este-nome");
    await busca.press("Enter");
    await expect(page).toHaveURL(/q=nada-com-este-nome/);
    // A busca do Figma não tem botão Limpar: apagar e buscar de novo tira o filtro.
    await busca.fill("");
    await busca.press("Enter");
    await expect(page).not.toHaveURL(/q=/);
    await page.evaluate(() => (window as unknown as { next: { router: { refresh(): void } } }).next.router.refresh());
    await page.waitForTimeout(800);
    expect(await entradas(page)).toEqual([]);
    await page.getByRole("tab", { name: "Lista" }).click();
    await entradaTerminada(page);
    const registro = await entradas(page);
    expect(registro.filter((e) => !e.noPainel)).toEqual([]);
  });

  test("Pipelines: ir para Todos os negócios anima a lista sem re-animar o cabeçalho", async ({ page, request, baseURL }) => {
    // O link só existe com um pipeline ativo, e o seed não cria nenhum.
    const { arquivar } = await criarPipelineProprio(request, baseURL!, `Movimento ${marcaDaExecucao()} ${Date.now().toString(36)}`);
    try {
      await page.goto("/comercial/pipelines");
      await entradaTerminada(page);
      const todos = page.getByRole("link", { name: "Todos os negócios" });
      await expect(todos).toBeVisible();
      await vigiar(page);
      await todos.click();
      await expect(page.locator(".lista-negocios")).toBeVisible();
      await entradaTerminada(page);
      expect((await entradas(page)).filter((e) => !e.noPainel)).toEqual([]);
    } finally {
      await arquivar();
    }
  });
});

test.describe("sem sessão", () => {
  test.use({ storageState: { cookies: [], origins: [] } });

  test("login e páginas públicas entram uma vez; digitar não re-anima", async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "no-preference" });
    for (const tela of ["/privacidade", "/termos", "/auth/reset", "/login"]) {
      await page.goto(tela);
      await entradaTerminada(page);
    }
    await vigiar(page);
    await page.getByLabel("E-mail", { exact: true }).fill("alguem@exemplo.local");
    await page.getByLabel("Senha", { exact: true }).fill("x");
    expect(await entradas(page)).toEqual([]);
  });
});

test("com movimento reduzido nenhuma tela é tocada e nada espera o JS", async ({ page }) => {
  test.setTimeout(TELAS.length * 15_000);
  await page.emulateMedia({ reducedMotion: "reduce" });
  for (const tela of TELAS) {
    await page.goto(tela);
    await expect(page.locator("[data-plg-raiz]").first()).toBeAttached();
    await expect(page.locator("[data-plg-aguarda]")).toHaveCount(0);
    expect(await tocados(page), tela).toBe(0);
  }
});

test.describe("sem JavaScript", () => {
  test.use({ javaScriptEnabled: false });

  test("a tela do servidor aparece sozinha depois do fallback", async ({ page }) => {
    // /estrutura e /jobs são do desenvolvedor: o admin da suíte volta ao Início, que depende do JS.
    for (const tela of ["/comercial/contratos", "/clientes", "/comercial/atividades"]) {
      await page.goto(tela);
      const raiz = page.locator("[data-plg-aguarda]");
      await expect(raiz).toHaveCount(1);
      await expect.poll(() => raiz.evaluate((el) => getComputedStyle(el).opacity), { timeout: 4000 }).toBe("1");
      await expect(page.locator("main :is(h1, h2)").first()).toBeVisible();
    }
  });
});
