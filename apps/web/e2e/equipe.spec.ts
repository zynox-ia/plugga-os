import { expect, test } from "@playwright/test";
import { randomUUID } from "node:crypto";
import { confirmarEmailDesligado } from "./support/email-desligado";

/**
 * Configurações → Equipe e acessos, pela sessão do admin semeado.
 *
 * Cobre o que só o navegador prova: a seção deixou de ser "em breve", a lista
 * chega da API real e a área permanece concentrada na tabela de equipe. A
 * escada de quem dá cada papel é exercitada no e2e da API
 * (apps/api/test/equipe.e2e.spec.ts), onde dá para criar cada perfil sem
 * depender do estado do banco local.
 */

// Cada spec tem o seu IP sintético: os logins da suíte saem todos desta mesma
// máquina e sem isso dividiriam o balde de 10 req/60s do /auth/login.
test.use({ extraHTTPHeaders: { "x-forwarded-for": "203.0.113.205" } });

const adminEmail = process.env.SEED_ADMIN_EMAIL ?? "admin@plugga.local";

async function abrirEquipe(page: import("@playwright/test").Page) {
  await page.goto("/configuracoes");
  await page.getByRole("tab", { name: "Equipe" }).click();
}

test.describe("Configurações → Equipe e Acessos", () => {
  test("painel ocupa a largura disponível e mantém a paginação compacta no rodapé", async ({ page }) => {
    await abrirEquipe(page);
    const painel = page.locator(".equipe-card");
    const paginacao = page.getByRole("navigation", { name: "Paginação da lista de membros" });
    for (const width of [1440, 1024, 390]) {
      await page.setViewportSize({ width, height: 900 });
      await expect(paginacao).toBeVisible();
      await expect(paginacao.getByRole("button", { name: "Primeira página" })).toHaveCSS("width", "26px");
      await expect(paginacao.getByRole("button", { name: "Primeira página" })).toHaveCSS("height", "28px");
      const card = (await painel.boundingBox())!;
      const area = (await page.locator(".config-layout").boundingBox())!;
      const rodape = (await paginacao.boundingBox())!;
      const agent = (await page.getByRole("button", { name: "Agent", exact: true }).boundingBox())!;
      expect(Math.abs(card.width - area.width)).toBeLessThan(2);
      expect(Math.abs(card.y + card.height - rodape.y - rodape.height)).toBeLessThan(2);
      expect(rodape.y + rodape.height).toBeLessThanOrEqual(agent.y);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    }
    await page.getByLabel("Filtrar pessoas da equipe").fill(adminEmail);
    await expect(paginacao).toContainText("Mostrando 1–1 de 1 membro");
    await expect(paginacao.getByRole("button", { name: "Próxima página" })).toBeDisabled();
    await expect(paginacao.getByRole("button", { name: "Última página" })).toBeDisabled();
  });

  test("lista a equipe e mostra o próprio admin com acesso de plataforma", async ({ page }) => {
    await abrirEquipe(page);

    const navegacao = page.getByRole("tablist", { name: "Seções de configuração" });
    const titulo = page.getByRole("heading", { name: "Configurações", level: 1, exact: true });
    await expect(titulo).toBeVisible();
    await expect(page.getByRole("columnheader", { name: "Papel" })).toBeVisible();
    await expect(page.getByRole("columnheader", { name: "Departamentos" })).toBeVisible();
    await expect(navegacao).toHaveCSS("display", "flex");
    const navBox = await navegacao.boundingBox();
    const headingBox = await titulo.boundingBox();
    expect(navBox).not.toBeNull();
    expect(headingBox).not.toBeNull();
    // Figma 268:352456: título à esquerda e abas à direita, na mesma faixa.
    expect(navBox!.x).toBeGreaterThan(headingBox!.x + headingBox!.width);
    expect(Math.abs(navBox!.y + navBox!.height / 2 - (headingBox!.y + headingBox!.height / 2))).toBeLessThan(30);
    const linha = page.locator("tbody tr", { hasText: adminEmail });
    await expect(linha).toBeVisible();
    await expect(linha).toContainText("Admin");
    await expect(linha).toContainText("Todos os departamentos");
  });

  test("o admin não pode desativar a si mesmo pela própria lista", async ({ page }) => {
    await abrirEquipe(page);

    const linha = page.locator("tbody tr", { hasText: adminEmail });
    await expect(linha.getByRole("button", { name: "Desativar" })).toHaveCount(0);
  });

  test("abre o novo membro em diálogo, sem painel abaixo da tabela", async ({ page }) => {
    await abrirEquipe(page);

    await expect(page.getByText("Você administra a plataforma", { exact: false })).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Novo Membro" })).toBeVisible();
    await expect(page.getByRole("table", { name: "Pessoas com acesso ao sistema" })).toBeVisible();
    await page.getByRole("button", { name: "Novo Membro" }).click();
    await expect(page.getByRole("heading", { name: "Novo Membro" })).toBeVisible();
  });

  test("o editor escolhe o papel (Membro, Diretor, Admin) e expande telas por departamento", async ({ page }) => {
    await abrirEquipe(page);
    await page.getByRole("button", { name: "Novo Membro" }).click();
    const dialogo = page.getByRole("dialog", { name: "Novo Membro" });

    // O admin dá admin, diretor e membro, mas não o papel de desenvolvedor.
    await expect(dialogo.getByRole("radio", { name: /^Admin/ })).toBeVisible();
    await expect(dialogo.getByRole("radio", { name: /^Diretor/ })).toBeVisible();
    await expect(dialogo.getByRole("radio", { name: /^Membro/ })).toBeChecked();
    await expect(dialogo.getByRole("radio", { name: /^Desenvolvedor/ })).toHaveCount(0);

    await dialogo.getByRole("checkbox", { name: "CRM" }).check();
    await expect(dialogo.getByText("Telas Internas de CRM:")).toBeVisible();
    await expect(dialogo.getByText("4/4")).toBeVisible();
    await expect(dialogo.getByLabel("Pipelines")).toBeChecked();
    await expect(dialogo.getByLabel("Clientes")).toBeChecked();
    await expect(dialogo.getByText("Em breve")).toHaveCount(0);

    await dialogo.getByRole("radio", { name: /^Diretor/ }).check();
    await expect(dialogo.getByRole("radio", { name: /^Diretor/ })).toBeChecked();

    await dialogo.getByRole("radio", { name: /^Admin/ }).check();
    await expect(dialogo.getByRole("checkbox", { name: "CRM" })).toHaveCount(0);
    await expect(dialogo.getByText("alcança todos os departamentos")).toBeVisible();
  });

  test("concentra as ações do membro em detalhes e menu contextual", async ({ page }) => {
    await abrirEquipe(page);

    const linha = page.locator("tbody tr", { hasText: adminEmail });
    await expect(linha.getByRole("button", { name: /Ver detalhes de/ })).toBeVisible();
    await linha.getByRole("button", { name: /Mais ações para/ }).click();
    await expect(page.getByRole("menuitem", { name: "Mudar acesso" })).toBeVisible();
    await expect(page.getByRole("menuitem", { name: "Enviar link de acesso" })).toBeVisible();
    await expect(page.getByRole("menuitem", { name: "Desativar acesso" })).toBeVisible();
    await expect(page.getByRole("menuitem", { name: "Remover membro" })).toBeVisible();
  });

  test("pagina a tabela com 7 membros por página e alinha ações", async ({ page, request, baseURL }) => {
    const api = new URL(baseURL!);
    expect(["localhost", "127.0.0.1"]).toContain(api.hostname);
    api.port = String(Number(api.port) + 1);
    await confirmarEmailDesligado(baseURL!, api.origin, "203.0.113.247");
    // Dados próprios: quantidade e paginação não dependem do seed nem de outros testes.
    const prefixo = `paginacao-${randomUUID()}`;
    const ids: string[] = [];
    const total = 9;
    try {
      for (let i = 0; i < total; i++) {
        const resposta = await request.post("/api/equipe/convites", {
          headers: { origin: baseURL! },
          data: { email: `${prefixo}-${i}@teste.local`, name: `Pessoa sintética ${i}`, acesso: {
            plataforma: null, departamentos: [{ departamento: "crm", nivel: "membro", telas: [] }],
          } },
        });
        expect(resposta.ok()).toBe(true);
        ids.push((await resposta.json()).id);
      }
      await abrirEquipe(page);
      await page.getByRole("searchbox", { name: "Filtrar pessoas da equipe" }).fill(prefixo);

      // Exatamente 7 linhas na primeira página
      const linhas = page.locator(".equipe-card tbody tr");
      await expect(linhas).toHaveCount(7);

      // Controles de paginação presentes
      const paginacao = page.getByRole("navigation", { name: "Paginação da lista de membros" });
      await expect(paginacao).toBeVisible();
      await expect(paginacao).toContainText(`Mostrando 1–7 de ${total} membros`);

      // Botão de 3 pontinhos sem fundo (background transparente)
      const btnTresPontinhos = page.locator(".equipe-card tbody tr:first-child .ui-menu-trigger--icon");
      await expect(btnTresPontinhos).toBeVisible();
      const bg = await btnTresPontinhos.evaluate((el) => window.getComputedStyle(el).backgroundColor);
      expect(bg === "rgba(0, 0, 0, 0)" || bg === "transparent").toBe(true);

      // Cabeçalho de ações e células centralizados
      const thAcoes = page.locator(".equipe-card th:last-child");
      await expect(thAcoes).toHaveText("Ações");
      const thAlign = await thAcoes.evaluate((el) => window.getComputedStyle(el).textAlign);
      expect(thAlign).toBe("center");

      // Navega para a página 2
      await page.getByRole("button", { name: "Próxima página" }).click();
      await expect(page.locator(".equipe-card tbody tr")).toHaveCount(Math.min(total - 7, 7));
      await expect(paginacao).toContainText(`Mostrando 8–${Math.min(total, 14)} de ${total} membros`);

      // Volta para a página 1
      await page.getByRole("button", { name: "Página anterior" }).click();
      await expect(page.locator(".equipe-card tbody tr")).toHaveCount(7);
      await expect(paginacao).toContainText(`Mostrando 1–7 de ${total} membros`);
    } finally {
      for (const id of ids) {
        const resposta = await request.post(`/api/equipe/${id}/remover`, { headers: { origin: baseURL! }, data: {} });
        expect(resposta.ok()).toBe(true);
      }
    }
  });
});
