import { expect, test } from "@playwright/test";
import type { Acesso } from "@plugga/shared";

import { navGroupsForAccess } from "../app/lib/navigation";
import { DEPARTAMENTOS, GLOBAIS, VISAO_GERAL } from "../app/lib/organizacao";

const ITEMS = navGroupsForAccess().flatMap((group) => group.items);
/** Só o que tem tela navega; o resto permanece inativo. */
const NAVEGAVEIS = ITEMS.filter((item) => !item.disabled);

function nomeAcessivel(item: { label: string }): string {
  return item.label;
}

const GRUPOS = navGroupsForAccess();

test.describe("Barra lateral recolhida", () => {
  for (const grupo of GRUPOS.filter((grupo) => grupo.collapsible)) {
    test(`${grupo.label}: clique segue a primeira opção do departamento`, async ({ page }) => {
      await page.goto("/");
      await page.getByTitle("Recolher barra lateral", { exact: true }).click();
      const primeiraOpcao = grupo.items[0];
      const departamento = page.locator(".nav-parent").filter({ hasText: grupo.label });

      await departamento.click();

      await expect(page).toHaveURL((url) => url.pathname === (
        primeiraOpcao && !primeiraOpcao.disabled ? primeiraOpcao.id : "/"
      ));
      await expect(page.locator(".sidebar")).toHaveClass(/sidebar--collapsed/);
      await expect(page.locator(".nav-children")).toHaveCount(0);
    });
  }
});

function grupoDe(item: { id: string }) {
  const grupo = GRUPOS.find((candidato) => candidato.items.some((entrada) => entrada.id === item.id));
  expect(grupo, `grupo do item ${item.id}`).toBeDefined();
  return grupo!;
}

/**
 * Departamento nasce fechado e a barra é um acordeão: abrir um fecha o que
 * estava aberto. Por isso não existe "abrir todos": cada teste abre o
 * departamento do processo que vai usar, localizado pelo rótulo. Grupos que não
 * recolhem (Visão geral, Ferramentas) já estão à vista.
 */
async function abrirGrupo(
  page: import("@playwright/test").Page,
  grupo: { label: string; collapsible?: boolean },
) {
  if (!grupo.collapsible) return;
  const cabecalho = page.locator(".sidebar-nav .nav-parent", { hasText: grupo.label });
  if ((await cabecalho.getAttribute("aria-expanded")) === "false") await cabecalho.click();
  await expect(cabecalho).toHaveAttribute("aria-expanded", "true");
}

test.describe("Plugga shell — smoke", () => {
  test("mantém o perfil visível na barra aberta e recolhida", async ({ page }) => {
    await page.goto("/");

    const perfil = page.locator(".sidebar-user");
    await expect(perfil).toBeVisible();

    await page.getByTitle("Recolher barra lateral", { exact: true }).click();
    await expect(perfil).toBeVisible();
  });

  test("renders skip-link, brand lockup and the unified department tree", async ({ page }) => {
    await page.goto("/");

    await expect(page.locator(".skip-link")).toHaveText("Pular para o conteúdo");
    await expect(page.locator(".brand-lockup img")).toBeVisible();

    for (const departamento of DEPARTAMENTOS) {
      await expect(
        page.locator(".sidebar-nav .nav-parent", { hasText: departamento.label }),
      ).toBeVisible();
    }

    for (const grupo of GRUPOS) {
      await abrirGrupo(page, grupo);
      for (const item of grupo.items) {
        await expect(
          page.locator(".sidebar-nav").getByRole("button", { name: nomeAcessivel(item), exact: true }),
        ).toBeVisible();
      }
    }
  });

  test("a barra segue o sitemap aprovado, com Ferramentas e Configurações ao fim", async ({ page }) => {
    await page.goto("/");

    await expect(page.locator(".sidebar-nav .nav-parent .nav-item-label")).toHaveText([
      "CRM",
      "Energia",
      "Eletromobilidade",
      "Financeiro",
      "Suprimentos",
      "Engenharia e Obras",
    ]);
    // Ferramentas fecha a barra, com Configurações por último; Atividades só aparece dentro do CRM.
    await expect(page.locator(".sidebar-nav .nav-group--ferramentas .nav-item")).toHaveText([
      "Agentes IA",
      "Configurações",
    ]);
    await expect(
      page.locator(".sidebar-nav").getByRole("button", { name: "Atividades", exact: true }),
    ).toHaveCount(0);
  });

  test("departamento nasce fechado e abre no clique", async ({ page }) => {
    await page.goto("/");

    // O departamento é localizado pelo RÓTULO, não pelo estado. Um locator
    // por `[aria-expanded='false']` deixa de casar assim que o clique abre o
    // grupo, e `.first()` passaria a apontar para o próximo ainda fechado —
    // o teste checaria o elemento errado e falharia dizendo a verdade sobre
    // outra coisa.
    const fechado = page.locator(".sidebar-nav .nav-parent[aria-expanded='false']").first();
    await expect(fechado).toBeVisible();
    const rotulo = ((await fechado.locator(".nav-item-label").textContent()) ?? "").trim();

    const departamento = page.locator(".sidebar-nav .nav-parent", { hasText: rotulo });
    await departamento.click();
    await expect(departamento).toHaveAttribute("aria-expanded", "true");
  });

  // O processo planejado continua visível e inerte, sem etiqueta de status.
  test("processes without a screen are visible and not clickable", async ({ page }) => {
    await page.goto("/");

    const pendente = ITEMS.find((item) => item.disabled);
    expect(pendente).toBeDefined();
    await abrirGrupo(page, grupoDe(pendente!));

    const botao = page
      .locator(".sidebar-nav")
      .getByRole("button", { name: nomeAcessivel(pendente!), exact: true });
    await expect(botao).toBeVisible();
    await expect(botao).toBeDisabled();
    await expect(page.locator(".sidebar-nav .nav-tag")).toHaveCount(0);
  });

  test("mobile: sidebar is off-canvas and toggled via aria-expanded menu button", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/");

    const toggle = page.locator(".menu-toggle");
    const sidebar = page.locator(".sidebar");

    await expect(toggle).toHaveAttribute("aria-expanded", "false");
    await expect(sidebar).not.toHaveClass(/sidebar--open/);

    await toggle.click();
    await expect(toggle).toHaveAttribute("aria-expanded", "true");
    await expect(sidebar).toHaveClass(/sidebar--open/);
  });

  for (const item of NAVEGAVEIS) {
    test(`nav: "${item.label}" routes to ${item.id}`, async ({ page }) => {
      await page.goto("/");
      await abrirGrupo(page, grupoDe(item));
      await page
        .locator(".sidebar-nav")
        .getByRole("button", { name: nomeAcessivel(item), exact: true })
        .click();
      // O contrato deste smoke é o roteamento. toHaveURL observa a URL sem
      // acoplar o teste ao evento `load` das chamadas de dados da tela destino.
      await expect(page).toHaveURL((url) => url.pathname === item.id, { timeout: 15_000 });
      expect(new URL(page.url()).pathname).toBe(item.id);
    });
  }
});

test.describe("Navegação única", () => {
  test("mostra somente os departamentos que a pessoa alcança, uma vez cada", () => {
    const acesso: Acesso = {
      plataforma: null,
      departamentos: [
        { departamento: "crm", nivel: "membro" },
        { departamento: "suprimentos", nivel: "membro" },
        { departamento: "financeiro", nivel: "gerente" },
        { departamento: "engenharia-obras", nivel: "membro" },
      ],
    };
    const departamentos = navGroupsForAccess(acesso).filter((group) => group.collapsible);

    expect(departamentos.map((group) => group.label)).toEqual([
      "CRM",
      "Financeiro",
      "Suprimentos",
      "Engenharia e Obras",
    ]);
    expect(departamentos.filter((group) => group.label === "Financeiro")).toHaveLength(1);
  });

  test("não mostra seletor nem repete CRM, Suprimentos ou Financeiro", async ({ page }) => {
    await page.goto("/");

    await expect(page.getByRole("group", { name: "Empresa ativa" })).toHaveCount(0);
    await expect(
      page.locator(".sidebar-nav .nav-parent", { hasText: "Engenharia e Obras" }),
    ).toBeVisible();
    await expect(page.locator(".sidebar-nav .nav-parent", { hasText: "Energia" })).toBeVisible();
    await expect(page.locator(".sidebar-nav .nav-parent", { hasText: "CRM" })).toHaveCount(1);
    await expect(page.locator(".sidebar-nav .nav-parent", { hasText: "Suprimentos" })).toHaveCount(1);
    await expect(page.locator(".sidebar-nav .nav-parent", { hasText: "Financeiro" })).toHaveCount(1);
    await expect(page.locator(".sidebar-nav .nav-tag")).toHaveCount(0);
  });

  test("cabeçalho permanece no topo durante a rolagem do conteúdo", async ({ page }) => {
    await page.goto("/");
    const header = page.locator(".topbar");
    const yInicial = (await header.boundingBox())?.y;
    await page.locator(".main-content").evaluate((main) => { main.scrollTop = main.scrollHeight; });
    const rolagem = await page.locator(".main-content").evaluate((main) => main.scrollTop);

    expect(rolagem).toBeGreaterThan(0);
    expect((await header.boundingBox())?.y).toBe(yInicial);
  });

  test("visão geral permanece visível sem contexto global de empresa", async ({ page }) => {
    await page.goto("/");
    for (const processo of VISAO_GERAL) {
      const rotulo = processo.label;
      await expect(
        page.locator(".sidebar-nav").getByRole("button", { name: rotulo, exact: true }),
      ).toBeVisible();
    }
  });

  test("o departamento da página fica à vista na barra e os itens que não cabem rolam", async ({ page }) => {
    // A 1280×720, a Engenharia aberta não cabe acima do card "Meta trimestral": a lista
    // rola até o departamento da página, e o resto fica alcançável pela rolagem.
    await page.setViewportSize({ width: 1280, height: 720 });
    await page.goto("/engenharia/ordens-de-servico");
    const lista = page.locator(".sidebar-nav");
    const cabecalho = lista.locator(".nav-parent", { hasText: "Engenharia e Obras" });
    const ativo = lista.locator('[aria-current="page"]');
    await expect(ativo).toHaveText("Ordens de serviço");
    const dentroDaLista = (alvo: typeof ativo) => alvo.evaluate((elemento) => {
      const area = elemento.closest(".sidebar-nav")!.getBoundingClientRect();
      const caixa = elemento.getBoundingClientRect();
      return caixa.top >= area.top - 1 && caixa.bottom <= area.bottom + 1;
    });
    await expect.poll(() => dentroDaLista(cabecalho)).toBe(true);
    await expect.poll(() => dentroDaLista(ativo)).toBe(true);
    const obras = lista.getByRole("button", { name: "Obras", exact: true });
    await lista.evaluate((nav) => { nav.scrollTop = nav.scrollHeight; });
    await expect.poll(() => dentroDaLista(obras)).toBe(true);
  });

  test("abrir outro departamento fecha o da página e traz o aberto à vista", async ({ page }) => {
    // Na página do CRM (no topo), abrir a Engenharia (embaixo): o acordeão fecha o CRM,
    // que ficava aberto por ser o da página, e a lista rola até a Engenharia.
    await page.setViewportSize({ width: 1280, height: 720 });
    await page.goto("/comercial/pipelines");
    const lista = page.locator(".sidebar-nav");
    await expect(lista.locator('[aria-current="page"]')).toHaveText("Pipelines");
    const engenharia = lista.locator(".nav-parent", { hasText: "Engenharia e Obras" });
    await engenharia.click();
    await expect(engenharia).toHaveAttribute("aria-expanded", "true");
    await expect(lista.locator(".nav-parent", { hasText: "CRM" })).toHaveAttribute("aria-expanded", "false");
    await expect(lista.locator(".nav-children")).toHaveCount(1);
    const dentroDaLista = (alvo: typeof engenharia) => alvo.evaluate((elemento) => {
      const area = elemento.closest(".sidebar-nav")!.getBoundingClientRect();
      const caixa = elemento.getBoundingClientRect();
      return caixa.top >= area.top - 1 && caixa.bottom <= area.bottom + 1;
    });
    await expect.poll(() => dentroDaLista(engenharia)).toBe(true);
    await expect.poll(() => dentroDaLista(lista.getByRole("button", { name: "Visão geral", exact: true }).last())).toBe(true);
  });

  // As áreas de plataforma (jobs, integrações, administração) saíram da
  // sidebar: continuam roteáveis por URL, mas não competem com a estrutura
  // de departamentos no menu.
  test("a sidebar não lista as áreas de plataforma", async ({ page }) => {
    await page.goto("/");

    for (const processo of GLOBAIS) {
      await expect(
        page.locator(".sidebar-nav").getByRole("button", { name: processo.label, exact: true }),
      ).toHaveCount(0);
    }
  });

  test("clicar em CRM abre Pipelines, mesmo a partir de Atividades", async ({ page }) => {
    await page.goto("/comercial/atividades");
    const lista = page.locator(".sidebar-nav");
    await expect(lista.locator('[aria-current="page"]')).toHaveText("Atividades");
    const crm = lista.locator(".nav-parent", { hasText: "CRM" });
    await crm.click();
    await expect(page).toHaveURL((url) => url.pathname === "/comercial/pipelines", { timeout: 15_000 });
    await expect(crm).toHaveAttribute("aria-expanded", "true");
    await expect(lista.locator('[aria-current="page"]')).toHaveText("Pipelines");
    // Já em Pipelines, o clique só recolhe o grupo.
    await crm.click();
    await expect(crm).toHaveAttribute("aria-expanded", "false");
    await expect(page).toHaveURL((url) => url.pathname === "/comercial/pipelines");
  });

  test("CRM navega sem propagar a antiga empresa global", async ({ page }) => {
    await page.goto("/?empresa=waze");
    await abrirGrupo(page, { label: "CRM", collapsible: true });

    await page
      .locator(".sidebar-nav")
      .getByRole("button", { name: "Clientes", exact: true })
      .click();
    await expect(page).toHaveURL((url) => url.pathname === "/clientes", { timeout: 15_000 });
    expect(new URL(page.url()).searchParams.has("empresa")).toBe(false);
  });
});

test.describe("Mapa da estrutura", () => {
  test("Admin não abre a tela técnica de estrutura por URL direta", async ({ page }) => {
    await page.goto("/estrutura");
    await expect(page).toHaveURL("/");
    await expect(page.getByRole("heading", { name: "Departamento → Processo", exact: true })).toHaveCount(0);
  });

  test("Compras é de Suprimentos, e sai do Financeiro", () => {
    const suprimentos = DEPARTAMENTOS.find((d) => d.id === "suprimentos");
    const financeiro = DEPARTAMENTOS.find((d) => d.id === "financeiro");
    expect(suprimentos?.processos.some((p) => p.label === "Compras")).toBe(true);
    expect(financeiro?.processos.some((p) => p.label === "Compras")).toBe(false);
    expect(navGroupsForAccess().some((group) => group.label === "Engenharia e Obras")).toBe(true);
  });
});

