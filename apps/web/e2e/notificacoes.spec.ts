import { expect, test, type Page } from "@playwright/test";
import type { CaixaDeNotificacoes, EdicaoDePreferencias, PreferenciasDeNotificacao } from "@plugga/shared";

/** Configurações → Notificações (Figma 03A e 03B) e o sino. O motor que gera os avisos é provado na API. */

const PREFERENCIAS: PreferenciasDeNotificacao = {
  canais: { email: { endereco: "ana@example.com", ativo: true }, celular: null },
  escolhas: [
    { categoria: "aprovacoes", sistema: true, email: true }, { categoria: "tarefas", sistema: true, email: true },
    { categoria: "ordens_de_servico", sistema: true, email: false }, { categoria: "compras", sistema: true, email: true },
    { categoria: "integracoes", sistema: true, email: false },
  ],
};
const caixa = (page: Page, name: string) => page.getByRole("checkbox", { name, exact: true });
const botao = (page: Page, name: string) => page.getByRole("button", { name, exact: true });

/** Preferências em memória: a suíte não muda as da conta local. */
async function preferencias(page: Page, inicial: PreferenciasDeNotificacao = PREFERENCIAS) {
  const estado = { atual: inicial, falhar: false, gravadas: [] as EdicaoDePreferencias[] };
  await page.route("**/api/notificacoes/preferencias", async (route) => {
    if (route.request().method() === "PUT") {
      if (estado.falhar) { await route.abort(); return; }
      const corpo = route.request().postDataJSON() as EdicaoDePreferencias;
      estado.gravadas.push(corpo);
      estado.atual = { ...estado.atual, escolhas: corpo.escolhas };
    }
    await route.fulfill({ json: estado.atual });
  });
  return estado;
}

test("mudar, descartar, falhar e salvar", async ({ page }) => {
  const estado = await preferencias(page);
  await page.goto("/configuracoes?aba=notificacoes");
  await expect(page.getByRole("row")).toHaveCount(6);
  await expect(botao(page, "Salvar preferências")).toHaveCount(0);
  await caixa(page, "Ordens de serviço, e-mail").check();
  await caixa(page, "Integrações e automações, e-mail").check();
  await expect(page.getByText("2 alterações não salvas")).toBeVisible();
  await expect(page.getByText("Ordens de serviço e Integrações passam a chegar por e-mail.")).toBeVisible();
  await botao(page, "Descartar").click();
  await expect(caixa(page, "Ordens de serviço, e-mail")).not.toBeChecked();
  await expect(page.getByText(/não salva/)).toHaveCount(0);

  await caixa(page, "Compras, no sistema").uncheck();
  estado.falhar = true;
  await botao(page, "Salvar preferências").click();
  await expect(page.getByText("Não foi possível salvar")).toBeVisible();
  await expect(caixa(page, "Compras, no sistema")).not.toBeChecked();
  estado.falhar = false;
  await botao(page, "Tentar novamente").click();
  await expect(page.getByText("Preferências salvas", { exact: true })).toBeVisible();
  await expect(botao(page, "Descartar")).toHaveCount(0);
  expect(estado.gravadas).toHaveLength(1);
  expect(estado.gravadas[0]!.escolhas.find((item) => item.categoria === "compras")).toEqual({ categoria: "compras", sistema: false, email: true });
});

test("WhatsApp fica indisponível, e Adicionar celular leva ao campo do Perfil", async ({ page }) => {
  await preferencias(page);
  await page.goto("/configuracoes?aba=notificacoes");
  await expect(page.getByText("Indisponível", { exact: true })).toBeVisible();
  for (const nome of ["Compras, WhatsApp indisponível", "Tarefas atrasadas, WhatsApp indisponível"]) await expect(caixa(page, nome)).toBeDisabled();
  await botao(page, "Adicionar celular").click();
  await expect(page.getByRole("tab", { name: "Perfil" })).toHaveAttribute("aria-selected", "true");
  await expect(page.getByLabel(/^Celular/)).toBeFocused();
});

test("sem provedor, o canal de e-mail diz que não está configurado", async ({ page }) => {
  await preferencias(page, { ...PREFERENCIAS, canais: { email: { endereco: "ana@example.com", ativo: false }, celular: "92999990000" } });
  await page.goto("/configuracoes?aba=notificacoes");
  await expect(page.getByText("Não configurado", { exact: true })).toBeVisible();
  await expect(page.getByText("(92) 99999-0000 · envio ainda não disponível")).toBeVisible();
  await expect(botao(page, "Adicionar celular")).toHaveCount(0);
});

test("no Figma: colunas de 120 px no computador e cartões no celular, sem rolagem lateral", async ({ page }) => {
  await preferencias(page);
  await page.setViewportSize({ width: 1440, height: 953 });
  await page.goto("/configuracoes?aba=notificacoes");
  const meio = async (nome: string) => { const c = (await caixa(page, nome).boundingBox())!; return c.x + c.width / 2; };
  const colunas = [await meio("Compras, no sistema"), await meio("Compras, e-mail"), await meio("Compras, WhatsApp indisponível")].map(Math.round);
  expect(colunas.map((x) => x - colunas[0]!)).toEqual([0, 120, 240]);
  expect(Math.round((await page.getByRole("row").nth(1).boundingBox())!.height)).toBe(65);
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.getByRole("columnheader", { name: "E-mail" })).toBeHidden();
  await caixa(page, "Compras, e-mail").uncheck();
  await expect(botao(page, "Descartar")).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

test("sino: conta as não lidas, abre a ficha marcando como lida, marca todas e leva às preferências", async ({ page }) => {
  await preferencias(page);
  const agora = Date.now();
  const item = (id: number, titulo: string, link: string) => ({ id: `00000000-0000-4000-8000-00000000000${id}`, categoria: "compras" as const, titulo, texto: `PC-000${id} · Cabo`, link, em: new Date(agora - id * 60_000).toISOString(), lida: false });
  let estado: CaixaDeNotificacoes = { naoLidas: 2, itens: [item(1, "Compra aprovada", "/configuracoes?aba=seguranca"), item(2, "Pedido de compra vencido", "/configuracoes?aba=perfil")] };
  const marcadas: unknown[] = [];
  await page.route("**/api/notificacoes", (route) => route.fulfill({ json: estado }));
  await page.route("**/api/notificacoes/lidas", async (route) => {
    const { ids } = route.request().postDataJSON() as { ids?: string[] };
    marcadas.push(ids ?? "todas");
    const itens = estado.itens.map((n) => (!ids || ids.includes(n.id) ? { ...n, lida: true } : n));
    estado = { itens, naoLidas: itens.filter((n) => !n.lida).length };
    await route.fulfill({ json: estado });
  });
  await page.goto("/configuracoes?aba=perfil");
  await botao(page, "Abrir notificações, 2 não lidas").click();
  const painel = page.getByRole("menu", { name: "Notificações" });
  await expect(painel.getByText("2 novas atualizações")).toBeVisible();
  await painel.getByRole("menuitem", { name: /Compra aprovada/ }).click();
  await expect(page.getByRole("tab", { name: "Segurança" })).toHaveAttribute("aria-selected", "true");
  expect(marcadas).toEqual([[estado.itens[0]!.id]]);
  await botao(page, "Abrir notificações, 1 não lida").click();
  await painel.getByRole("button", { name: "Marcar todas como lidas" }).click();
  await expect(painel.getByText("Todas lidas")).toBeVisible();
  expect(marcadas).toHaveLength(2);
  await painel.getByRole("link", { name: "Escolher o que recebo" }).click();
  await expect(page.getByRole("tab", { name: "Notificações" })).toHaveAttribute("aria-selected", "true");
});

test("as preferências gravam na API de verdade e o sino responde", async ({ page, request, baseURL }) => {
  const antes = await (await request.get("/api/notificacoes/preferencias")).json() as PreferenciasDeNotificacao;
  const alvo = antes.escolhas.find((item) => item.categoria === "integracoes")!;
  try {
    await page.goto("/configuracoes?aba=notificacoes");
    await caixa(page, "Integrações e automações, e-mail").setChecked(!alvo.email);
    await botao(page, "Salvar preferências").click();
    await expect(page.getByText("Preferências salvas", { exact: true })).toBeVisible();
    await page.reload();
    await expect(caixa(page, "Integrações e automações, e-mail")).toBeChecked({ checked: !alvo.email });
    expect((await request.get("/api/notificacoes")).ok()).toBe(true);
  } finally {
    const volta = await request.put("/api/notificacoes/preferencias", { headers: { origin: baseURL! }, data: { escolhas: antes.escolhas } });
    expect(volta.ok()).toBe(true);
  }
});
