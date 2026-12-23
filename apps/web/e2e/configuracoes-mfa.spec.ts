import { expect, test, type Page } from "@playwright/test";

const SECRET = "JBSWY3DPEHPK3PXP";
const CODES = ["aaaa-bbbb-cccc-dddd-eeee", "ffff-0000-1111-2222-3333"];
const setup = (validade = 300_000) => ({ secret: SECRET, otpauthUri: `otpauth://totp/Plugga:test?secret=${SECRET}&issuer=Plugga`, expiresAt: new Date(Date.now() + validade).toISOString() });
const POLITICA = { administradores: false, comercial: false };

/** Segurança em memória: a suíte não liga o segundo fator nem muda a política da conta local. */
async function conta(page: Page, { enabled = false, recentlyVerified = false, seguranca = {} }: { enabled?: boolean; recentlyVerified?: boolean; seguranca?: object } = {}) {
  await page.route("**/api/auth/mfa/status", (route) => route.fulfill({ json: { enabled, recentlyVerified, recoveryCodesRemaining: enabled ? 8 : 0 } }));
  await page.route("**/api/auth/seguranca", (route) => route.fulfill({ json: { senhaAlteradaEm: "2025-10-05T12:00:00.000Z", politica: POLITICA, podeEditarPolitica: true, exigida: false, ...seguranca } }));
}
const botao = (page: Page, name: string) => page.getByRole("button", { name, exact: true });
const cartao = (page: Page, name: string) => page.getByRole("region", { name, exact: true });

test("ativação: vincular, código recusado, código certo e códigos mostrados uma única vez", async ({ page }) => {
  await conta(page);
  await page.route("**/api/auth/mfa/setup", (route) => route.fulfill({ json: setup() }));
  let tentativas = 0;
  await page.route("**/api/auth/mfa/enable", async (route) => {
    expect(route.request().postDataJSON()).toEqual({ code: "123456" });
    tentativas += 1;
    await route.fulfill({ status: tentativas === 1 ? 401 : 200, json: tentativas === 1 ? {} : { recoveryCodes: CODES } });
  });
  await page.goto("/configuracoes?aba=seguranca");
  const etapas = cartao(page, "Duas etapas");
  await botao(page, "Ativar").click();
  await expect(etapas.getByRole("img", { name: /QR code/ })).toBeVisible();
  await expect(etapas.getByText("JBSW Y3DP EHPK 3PXP")).toBeVisible();
  await expect(cartao(page, "Senha de acesso")).toHaveCount(0);
  await botao(page, "Continuar").click();
  await expect(etapas.getByLabel("Dígito 1 de 6")).toBeFocused();
  await expect(botao(page, "Verificar")).toBeDisabled();
  await page.keyboard.type("123456");
  await botao(page, "Verificar").click();
  await expect(etapas.getByRole("alert")).toContainText("Código inválido ou expirado");
  await expect(etapas.getByText(CODES[0]!)).toHaveCount(0);
  // Digitar de novo por cima limpa a marca de erro.
  await etapas.getByLabel("Dígito 6 de 6").press("Backspace");
  await expect(etapas.getByRole("alert")).toHaveCount(0);
  await etapas.getByLabel("Dígito 6 de 6").fill("6");
  await botao(page, "Verificar").or(botao(page, "Verificar novamente")).click();
  await expect(etapas.getByText(CODES[0]!)).toBeVisible();
  const download = page.waitForEvent("download");
  await botao(page, "Baixar").click();
  expect((await download).suggestedFilename()).toBe("plugga-codigos-de-recuperacao.txt");
  await botao(page, "Concluir ativação").click();
  await expect(etapas.getByText("Ativada", { exact: true })).toBeVisible();
  await expect(page.getByText(CODES[0]!)).toHaveCount(0);
  await expect(cartao(page, "Códigos de recuperação").getByText("2 disponíveis")).toBeVisible();
  const guardado = await page.evaluate(() => JSON.stringify({ local: { ...localStorage }, session: { ...sessionStorage } }));
  for (const segredo of [SECRET, ...CODES]) expect(guardado).not.toContain(segredo);
});

test("código do aplicativo: colar distribui nas caixas, inclusive com espaço", async ({ page }) => {
  await conta(page);
  await page.route("**/api/auth/mfa/setup", (route) => route.fulfill({ json: setup() }));
  await page.goto("/configuracoes?aba=seguranca");
  await botao(page, "Ativar").click();
  await botao(page, "Continuar").click();
  await page.getByLabel("Dígito 1 de 6").evaluate((caixa) => {
    const dados = new DataTransfer();
    dados.setData("text", "482 915");
    caixa.dispatchEvent(new ClipboardEvent("paste", { clipboardData: dados, bubbles: true, cancelable: true }));
  });
  for (const [i, digito] of [..."482915"].entries()) await expect(page.getByLabel(`Dígito ${i + 1} de 6`)).toHaveValue(digito);
});

test("QR code vencido some e dá para gerar outro", async ({ page }) => {
  await conta(page);
  let pedidos = 0;
  await page.route("**/api/auth/mfa/setup", (route) => { pedidos += 1; return route.fulfill({ json: setup(pedidos === 1 ? 1_500 : 300_000) }); });
  await page.goto("/configuracoes?aba=seguranca");
  await botao(page, "Ativar").click();
  await expect(page.getByText("O QR code venceu")).toBeVisible();
  await expect(page.getByRole("img", { name: /QR code/ })).toHaveCount(0);
  await botao(page, "Gerar outro").click();
  await expect(page.getByRole("img", { name: /QR code/ })).toBeVisible();
});

test("cópia só confirma sucesso após o navegador aceitar e oferece alternativa quando falha", async ({ page }) => {
  await page.addInitScript(() => {
    let attempts = 0;
    Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText: async () => { attempts += 1; if (attempts === 1) throw new DOMException("Permission denied", "NotAllowedError"); } } });
  });
  await conta(page, { enabled: true, recentlyVerified: true });
  await page.route("**/api/auth/mfa/recovery-codes", (route) => route.fulfill({ json: { recoveryCodes: CODES } }));
  await page.goto("/configuracoes?aba=seguranca");
  await botao(page, "Renovar").click();
  await botao(page, "Gerar novos códigos").click();
  await botao(page, "Copiar").click();
  await expect(page.getByText(/Baixe os códigos ou selecione-os e copie/)).toBeVisible();
  await botao(page, "Copiar").click();
  await expect(botao(page, "Copiado")).toBeVisible();
});

test("renovar pede o código do aplicativo, não a senha, e só uma vez em cinco minutos", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 800 });
  await conta(page, { enabled: true });
  let confirmacoes = 0;
  await page.route("**/api/auth/mfa/confirm", async (route) => { confirmacoes += 1; expect(route.request().postDataJSON()).toEqual({ code: "123456" }); await route.fulfill({ json: { ok: true } }); });
  await page.route("**/api/auth/mfa/recovery-codes", (route) => route.fulfill({ json: { recoveryCodes: CODES } }));
  await page.route("**/api/auth/mfa/setup", (route) => route.fulfill({ json: setup() }));
  await page.goto("/configuracoes?aba=seguranca");
  await botao(page, "Renovar").click();
  await expect(page.getByLabel(/senha/i)).toHaveCount(0);
  await page.getByLabel("Código do aplicativo ou de recuperação").fill("123456");
  await botao(page, "Gerar novos códigos").click();
  await expect(page.getByText(CODES[1]!)).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await botao(page, "Concluir").click();
  await botao(page, "Trocar aplicativo").click();
  await botao(page, "Configurar o novo").click();
  await expect(page.getByRole("img", { name: /QR code/ })).toBeVisible();
  await botao(page, "Cancelar").click();
  await expect(cartao(page, "Duas etapas").getByText("Ativada", { exact: true })).toBeVisible();
  expect(confirmacoes).toBe(1);
});

test("desativar pede senha e código; a recusa da senha não repete o código, e código de recuperação também serve", async ({ page }) => {
  await conta(page, { enabled: true });
  const pedidos: unknown[] = [];
  await page.route("**/api/auth/mfa/confirm", (route) => { pedidos.push(route.request().postDataJSON()); return route.fulfill({ json: { ok: true } }); });
  await page.route("**/api/auth/mfa/disable", (route) => {
    const corpo = route.request().postDataJSON() as { currentPassword: string };
    pedidos.push(corpo);
    return corpo.currentPassword === "certa" ? route.fulfill({ json: { ok: true } }) : route.fulfill({ status: 400, json: { message: "A senha atual não confere." } });
  });
  await page.goto("/configuracoes?aba=seguranca");
  await botao(page, "Desativar").click();
  await expect(botao(page, "Desativar duas etapas")).toBeDisabled();
  await page.getByLabel("Senha atual", { exact: true }).fill("errada");
  await botao(page, "Usar código de recuperação").click();
  await page.getByLabel("Código de recuperação", { exact: true }).fill(CODES[0]!);
  await botao(page, "Desativar duas etapas").click();
  await expect(page.getByRole("alert").filter({ hasText: "A senha atual não confere." })).toBeVisible();
  await expect(page.getByText("Segundo fator confirmado há pouco.")).toBeVisible();
  await page.getByLabel("Senha atual", { exact: true }).fill("certa");
  await botao(page, "Desativar duas etapas").click();
  await expect(cartao(page, "Duas etapas").getByText("Desativada", { exact: true })).toBeVisible();
  expect(pedidos).toEqual([{ code: CODES[0] }, { currentPassword: "errada" }, { currentPassword: "certa" }]);
});

test("falha de status nunca é tratada como proteção desativada", async ({ page }) => {
  await page.route("**/api/auth/mfa/status", (route) => route.fulfill({ status: 503, json: {} }));
  await page.goto("/configuracoes?aba=seguranca");
  await expect(cartao(page, "Duas etapas").getByRole("alert")).toContainText("Tente novamente");
  await expect(page.getByText("Desativada", { exact: true })).toHaveCount(0);
  await expect(botao(page, "Ativar")).toHaveCount(0);
  await conta(page);
  await botao(page, "Tentar de novo").click();
  await expect(botao(page, "Ativar")).toBeVisible();
});

test("login de mais de cinco minutos: confirma a senha ali mesmo e segue para o QR code", async ({ page }) => {
  await conta(page);
  const pedidos: unknown[] = [];
  await page.route("**/api/auth/mfa/setup", (route) => {
    const corpo = route.request().postDataJSON() as { currentPassword?: string };
    pedidos.push(corpo);
    if (!corpo.currentPassword) return route.fulfill({ status: 403, json: { message: "Entre novamente para configurar a autenticação em duas etapas." } });
    return corpo.currentPassword === "certa" ? route.fulfill({ json: setup() }) : route.fulfill({ status: 400, json: { message: "A senha atual não confere." } });
  });
  await page.goto("/configuracoes?aba=seguranca");
  await botao(page, "Ativar").click();
  const senha = page.getByLabel("Confirme sua senha", { exact: true });
  await expect(senha).toBeFocused();
  await expect(page.getByText("Entre novamente")).toHaveCount(0);
  await senha.fill("errada");
  await botao(page, "Continuar").click();
  await expect(page.getByRole("alert").filter({ hasText: "A senha atual não confere." })).toBeVisible();
  await senha.fill("certa");
  await senha.press("Enter");
  await expect(page.getByRole("img", { name: /QR code/ })).toBeVisible();
  expect(pedidos).toEqual([{}, { currentPassword: "errada" }, { currentPassword: "certa" }]);
});

test("conta só do Google, sem senha: pede novo login e preserva o destino de segurança", async ({ page }) => {
  await conta(page, { seguranca: { senhaAlteradaEm: null } });
  await page.route("**/api/auth/mfa/setup", (route) => route.fulfill({ status: 403, json: { message: "Entre novamente para configurar a autenticação em duas etapas." } }));
  let logout = false;
  await page.route("**/api/auth/logout", async (route) => { logout = true; await route.fulfill({ json: { ok: true }, headers: { "set-cookie": "plugga_session=; Path=/; Max-Age=0" } }); });
  await page.goto("/configuracoes?aba=seguranca");
  await botao(page, "Ativar").click();
  await expect(cartao(page, "Duas etapas").getByRole("alert")).toContainText("Entre novamente");
  await botao(page, "Sair e entrar de novo").click();
  await expect(page).toHaveURL(/\/login\?redirectTo=%2Fconfiguracoes%3Faba%3Dseguranca/);
  expect(logout).toBe(true);
});

test("política da equipe: avisa antes de exigir, mostra a recusa e reflete no cartão; quem é obrigado não desativa", async ({ page }) => {
  await conta(page, { enabled: true });
  let resposta: { status: number; json: object } = { status: 409, json: { message: "Ative as duas etapas na sua conta antes de exigir dos administradores." } };
  await page.route("**/api/auth/seguranca/politica", (route) => { expect(route.request().postDataJSON()).toEqual({ administradores: true, comercial: false }); return route.fulfill(resposta); });
  await page.goto("/configuracoes?aba=seguranca");
  await botao(page, "Ver regras").click();
  await expect(page.getByText("Vale assim que você salvar")).toHaveCount(0);
  await page.getByRole("radiogroup", { name: "Administradores" }).getByRole("radio", { name: "Obrigatório" }).check();
  await expect(page.getByText("Vale assim que você salvar")).toBeVisible();
  await botao(page, "Salvar política").click();
  await expect(page.getByRole("alert").filter({ hasText: "Ative as duas etapas na sua conta antes" })).toBeVisible();
  resposta = { status: 200, json: { senhaAlteradaEm: null, politica: { administradores: true, comercial: false }, podeEditarPolitica: true, exigida: true } };
  await botao(page, "Salvar política").click();
  await expect(cartao(page, "Acesso da equipe").getByText("Obrigatório", { exact: true })).toBeVisible();
  await expect(botao(page, "Trocar aplicativo")).toBeVisible();
  await expect(botao(page, "Desativar")).toHaveCount(0);
});

test("quem não administra vê a política sem Ver regras", async ({ page }) => {
  await conta(page, { seguranca: { podeEditarPolitica: false } });
  await page.goto("/configuracoes?aba=seguranca");
  await expect(cartao(page, "Acesso da equipe")).toBeVisible();
  await expect(botao(page, "Ver regras")).toHaveCount(0);
});
