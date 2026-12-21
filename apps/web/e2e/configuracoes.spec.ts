import { expect, test, type Page } from "@playwright/test";

/** No computador as seções são abas; no celular (até 820 px), um seletor. */
async function secaoAberta(page: Page, largura: number, secao: string) {
  if (largura > 820) await expect(page.getByRole("tab", { name: secao, exact: true })).toHaveAttribute("aria-selected", "true");
  else await expect(page.getByRole("button", { name: `Seção: ${secao}` })).toBeVisible();
}

test("deep link pessoal permite trocar abas pelo mouse e teclado", async ({ page }) => {
  await page.route("**/api/auth/mfa/status", (route) => route.fulfill({ json: { enabled: false, recentlyVerified: false, recoveryCodesRemaining: 0 } }));
  await page.goto("/configuracoes?aba=seguranca");
  const perfil = page.getByRole("tab", { name: "Perfil", exact: true });
  const seguranca = page.getByRole("tab", { name: "Segurança", exact: true });
  const notificacoes = page.getByRole("tab", { name: "Notifica\u00e7\u00f5es", exact: true });
  await expect(seguranca).toHaveAttribute("aria-selected", "true");
  await expect(page.getByRole("tabpanel")).toHaveAccessibleName("Segurança");
  await expect(page.getByRole("region", { name: "Autenticação em duas etapas", exact: true })).toBeVisible();
  await expect(page.getByRole("region", { name: "Identificação e contato", exact: true })).toHaveCount(0);
  await expect(page.getByLabel("Senha atual", { exact: true })).toBeEnabled();
  await expect(page.getByLabel("Senha atual", { exact: true })).toHaveValue("");
  await page.reload();
  await expect(seguranca).toHaveAttribute("aria-selected", "true");
  await notificacoes.click();
  await expect(notificacoes).toHaveAttribute("aria-selected", "true");
  await expect(page.getByRole("tabpanel")).toHaveAccessibleName("Notifica\u00e7\u00f5es");
  await expect(page.getByRole("button", { name: "Salvar prefer\u00eancias" })).toBeDisabled();
  await notificacoes.press("ArrowLeft");
  await expect(seguranca).toBeFocused();
  await expect(seguranca).toHaveAttribute("aria-selected", "true");
  await seguranca.press("ArrowLeft");
  await expect(perfil).toBeFocused();
  await expect(perfil).toHaveAttribute("aria-selected", "true");
  await expect(page.getByRole("region", { name: "Identificação e contato", exact: true })).toBeVisible();
  await expect(page.getByLabel("Senha atual", { exact: true })).toHaveCount(0);
  await expect(page.getByRole("region", { name: "Autenticação em duas etapas", exact: true })).toHaveCount(0);
  await perfil.press("ArrowRight");
  await expect(seguranca).toBeFocused();
  await seguranca.press("ArrowRight");
  await expect(notificacoes).toBeFocused();
  await expect(notificacoes).toHaveAttribute("aria-selected", "true");
  await page.reload();
  await expect(notificacoes).toHaveAttribute("aria-selected", "true");
});

test("troca de senha: valida na tela, mostra a recusa do servidor e confirma o sucesso", async ({ page }) => {
  await page.route("**/api/auth/mfa/status", (route) => route.fulfill({ json: { enabled: false, recentlyVerified: false, recoveryCodesRemaining: 0 } }));
  const pedidos: unknown[] = [];
  let resposta: { status: number; json: object } = { status: 400, json: { message: "A senha atual não confere." } };
  await page.route("**/api/auth/password", (route) => {
    pedidos.push(route.request().postDataJSON());
    return route.fulfill(resposta);
  });
  await page.goto("/configuracoes?aba=seguranca");
  const atual = page.getByLabel("Senha atual", { exact: true });
  const nova = page.getByLabel("Nova senha", { exact: true });
  const confirmacao = page.getByLabel("Confirmar nova senha", { exact: true });
  const enviar = page.getByRole("button", { name: "Atualizar senha" });

  await enviar.click();
  await expect(page.getByText("Informe a senha atual.")).toBeVisible();
  expect(pedidos).toHaveLength(0);

  await atual.fill("senha-atual-qualquer");
  await nova.fill("curta");
  await enviar.click();
  await expect(page.getByText("Use pelo menos 12 caracteres.")).toBeVisible();
  await nova.fill("frase nova bem comprida");
  await confirmacao.fill("frase diferente da nova");
  await enviar.click();
  await expect(page.getByText("As senhas não são iguais.")).toBeVisible();
  expect(pedidos).toHaveLength(0);

  await confirmacao.fill("frase nova bem comprida");
  await enviar.click();
  await expect(page.getByRole("alert").filter({ hasText: "A senha atual não confere." })).toBeVisible();
  expect(pedidos).toEqual([{ currentPassword: "senha-atual-qualquer", newPassword: "frase nova bem comprida" }]);

  resposta = { status: 200, json: { ok: true } };
  await enviar.click();
  await expect(page.getByText("Senha atualizada.")).toBeVisible();
  await expect(atual).toHaveValue("");
  await expect(nova).toHaveValue("");
});

test("Notificações é uma tabela com duas colunas: no sistema e por e-mail", async ({ page }) => {
  await page.setViewportSize({ width: 1366, height: 960 });
  await page.goto("/configuracoes?aba=notificacoes");
  const tabela = page.getByRole("table", { name: "Quando ser avisado, em cada canal" });
  await expect(tabela.getByRole("columnheader", { name: "No sistema" })).toBeVisible();
  await expect(tabela.getByRole("columnheader", { name: "Por e-mail" })).toBeVisible();
  await expect(tabela.getByRole("row")).toHaveCount(6);
  await expect(tabela.getByRole("switch")).toHaveCount(8);
  const leadsNoSistema = tabela.getByRole("switch", { name: "Novos leads atribuídos, no sistema" });
  await expect(leadsNoSistema).toBeChecked();
  await expect(leadsNoSistema).toBeDisabled();
  await expect(tabela.getByRole("switch", { name: "Novos leads atribuídos, por e-mail" })).not.toBeChecked();
  // O resumo semanal só existe no e-mail; o avanço de etapas, só no sistema.
  await expect(tabela.getByRole("switch", { name: /Resumo semanal, no sistema/ })).toHaveCount(0);
  await expect(tabela.getByRole("switch", { name: /Resumo semanal, por e-mail/ })).toHaveCount(1);
  await expect(tabela.getByRole("switch", { name: /Avanço de etapas no pipeline, por e-mail/ })).toHaveCount(0);
  // As duas colunas ficam lado a lado, cada chave na coluna do seu canal.
  const titulos = {
    sistema: (await tabela.getByRole("columnheader", { name: "No sistema" }).boundingBox())!,
    email: (await tabela.getByRole("columnheader", { name: "Por e-mail" }).boundingBox())!,
  };
  const sistemaBox = (await leadsNoSistema.boundingBox())!;
  const emailBox = (await tabela.getByRole("switch", { name: "Novos leads atribuídos, por e-mail" }).boundingBox())!;
  expect(sistemaBox.x).toBeGreaterThanOrEqual(titulos.sistema.x);
  expect(sistemaBox.x + sistemaBox.width).toBeLessThanOrEqual(titulos.sistema.x + titulos.sistema.width);
  expect(emailBox.x).toBeGreaterThanOrEqual(titulos.email.x);
  expect(emailBox.x).toBeGreaterThan(sistemaBox.x);
  await expect(page.getByRole("button", { name: "Salvar preferências", exact: true })).toBeDisabled();
  await page.setViewportSize({ width: 390, height: 844 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
});

test("Perfil não consulta MFA e links antigos não exibem os campos de sistema", async ({ page }) => {
  let mfaRequests = 0;
  await page.route("**/api/auth/mfa/status", (route) => {
    mfaRequests += 1;
    return route.fulfill({ json: { enabled: false, recentlyVerified: false, recoveryCodesRemaining: 0 } });
  });
  for (const viewport of [{ width: 1366, height: 960 }, { width: 320, height: 844 }]) {
    await page.setViewportSize(viewport);
    await page.goto("/configuracoes?aba=perfil");
    await secaoAberta(page, viewport.width, "Perfil");
    await expect(page.getByRole("region", { name: "Identificação e contato", exact: true })).toBeVisible();
    await expect(page.getByRole("tab", { name: "Configurações do Sistema", exact: true })).toHaveCount(0);
    await page.getByRole("button", { name: "Abrir menu da conta" }).click();
    await expect(page.getByRole("menuitem", { name: "Configurações do sistema", exact: true })).toHaveCount(0);
    await page.keyboard.press("Escape");
    await page.goto("/configuracoes?aba=sistema");
    await secaoAberta(page, viewport.width, "Perfil");
    await expect(page.getByRole("region", { name: "Parâmetros da organização", exact: true })).toHaveCount(0);
    await expect(page.getByRole("region", { name: "Políticas do CRM", exact: true })).toHaveCount(0);
    await expect(page.getByRole("region", { name: "Armazenamento e arquivos", exact: true })).toHaveCount(0);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  }
  expect(mfaRequests).toBe(0);
});

test("Segurança alinha senha e 2FA na mesma linha e empilha os cartões no celular", async ({ page }) => {
  await page.route("**/api/auth/mfa/status", (route) => route.fulfill({ json: { enabled: false, recentlyVerified: false, recoveryCodesRemaining: 0 } }));
  await page.route("**/api/auth/mfa/setup", (route) => route.fulfill({ json: {
    secret: "JBSWY3DPEHPK3PXP", otpauthUri: "otpauth://totp/Plugga:preview?secret=JBSWY3DPEHPK3PXP&issuer=Plugga",
    expiresAt: new Date(Date.now() + 300_000).toISOString(),
  } }));
  for (const viewport of [{ width: 1366, height: 960 }, { width: 320, height: 844 }]) {
    await page.setViewportSize(viewport);
    await page.goto("/configuracoes?aba=seguranca");
    const password = page.getByRole("region", { name: "Segurança e senha", exact: true });
    const mfa = page.getByRole("region", { name: "Autenticação em duas etapas", exact: true });
    await expect(password).toBeVisible();
    await expect(mfa).toBeVisible();
    const titleBox = await mfa.getByRole("heading", { name: "Autenticação em duas etapas", exact: true }).boundingBox();
    const badge = mfa.getByText("Desativada", { exact: true });
    await expect(badge).toBeVisible();
    const badgeBox = await badge.boundingBox();
    expect(badgeBox!.x).toBeGreaterThanOrEqual(titleBox!.x + titleBox!.width);
    expect(Math.abs((badgeBox!.y + badgeBox!.height / 2) - (titleBox!.y + titleBox!.height / 2))).toBeLessThan(2);
    await expect(password.getByText("Alteração de senha em preparação", { exact: true })).toHaveCount(0);
    await expect(password.getByText("A troca de senha nesta tela ainda não está disponível.", { exact: true })).toHaveCount(0);
    await expect(page.getByRole("region", { name: "Dados da sessão atual", exact: true })).toHaveCount(0);
    const left = await mfa.boundingBox();
    const right = await password.boundingBox();
    if (viewport.width > 960) {
      // Cartões lado a lado: mesmo topo e mesma altura (equilíbrio).
      expect(Math.abs(left!.y - right!.y)).toBeLessThan(2);
      expect(Math.abs(left!.height - right!.height)).toBeLessThan(2);
      expect(right!.x).toBeGreaterThanOrEqual(left!.x + left!.width);
    } else {
      expect(right!.y).toBeGreaterThanOrEqual(left!.y + left!.height);
    }
    const ativar = mfa.getByRole("button", { name: "Ativar autenticação em duas etapas", exact: true });
    const alturaAntes = (await mfa.boundingBox())!.height;
    if (viewport.width > 960) {
      // "Ativar" e "Atualizar senha" ficam alinhados na base dos cartões.
      const baseAtivar = (await ativar.boundingBox())!;
      const baseSenha = (await password.getByRole("button", { name: "Atualizar senha", exact: true }).boundingBox())!;
      expect(Math.abs(baseAtivar.y + baseAtivar.height - (baseSenha.y + baseSenha.height))).toBeLessThan(2);
    }
    await ativar.click();
    await expect(mfa.getByRole("img", { name: /QR code/ })).toBeVisible();
    if (viewport.width > 960) {
      // Configurar o autenticador não aumenta o cartão: o layout fica dentro do mesmo espaço.
      expect(Math.abs((await mfa.boundingBox())!.height - alturaAntes)).toBeLessThan(2);
      expect(Math.abs((await password.boundingBox())!.height - alturaAntes)).toBeLessThan(2);
    }
    await expect(mfa.getByLabel("Código do aplicativo")).toBeVisible();
    expect(await mfa.evaluate((node) => node.scrollWidth <= node.clientWidth)).toBe(true);
  }
});

test("Configurações tem título fixo e as seções em abas no computador e em seletor no celular", async ({ page }) => {
  await page.route("**/api/auth/mfa/status", (route) => route.fulfill({ json: { enabled: false, recentlyVerified: false, recoveryCodesRemaining: 0 } }));
  const secoes = ["Perfil", "Segurança", "Notificações", "Equipe", "Integrações"];
  for (const viewport of [{ width: 1366, height: 960 }, { width: 320, height: 844 }]) {
    await page.setViewportSize(viewport);
    await page.goto("/configuracoes?aba=perfil");
    await secaoAberta(page, viewport.width, "Perfil");
    for (const [indice, secao] of secoes.entries()) {
      if (viewport.width > 820) await page.getByRole("tab", { name: secao, exact: true }).click();
      else {
        await page.getByRole("button", { name: /^Seção:/ }).click();
        await page.getByRole("dialog", { name: "Escolher seção" }).getByRole("button", { name: secao, exact: true }).click();
        await expect(page.getByRole("button", { name: /^Seção:/ })).toContainText(`Seção · ${indice + 1} de 5`);
      }
      await secaoAberta(page, viewport.width, secao);
      await expect(page.getByRole("heading", { level: 1 })).toHaveText("Configurações");
      await expect(page).toHaveURL(/aba=/);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${secao} em ${viewport.width}px`).toBe(true);
    }
  }
});

test("Integrações: cartões do Figma, aviso no que ainda não conecta e nada da plataforma para o admin", async ({ page }) => {
  await page.goto("/configuracoes?aba=desenvolvedor");
  await expect(page.getByRole("tab", { name: "Integrações", exact: true })).toHaveAttribute("aria-selected", "true");
  await expect(page.getByRole("tab", { name: "Desenvolvedor", exact: true })).toHaveCount(0);
  await expect(page.getByRole("region", { name: "Integrações", exact: true }).getByRole("article")).toHaveCount(2);
  const mais = page.getByRole("region", { name: "Mais integrações", exact: true });
  await expect(mais.getByRole("listitem")).toHaveCount(4);
  await mais.getByRole("button", { name: "Conectar Gmail" }).click();
  await expect(mais.getByRole("alert")).toHaveText("A conexão com Gmail ainda não está disponível.");
  await expect(page.getByRole("region", { name: "Integrações da plataforma" })).toHaveCount(0);
  expect(await page.locator("main img").evaluateAll((imagens) => imagens.every((img) => (img as HTMLImageElement).naturalWidth > 0))).toBe(true);
});

type PerfilDeTeste = { name: string; email: string; celular: string | null; cargo: string | null; fusoHorario: string | null; fotoEm: string | null };

/** O perfil em memória: o teste não muda a conta local de quem está rodando a suíte. */
async function perfilSimulado(page: Page, inicial: Partial<PerfilDeTeste> = {}) {
  const perfil: PerfilDeTeste = { name: "Ana Lima", email: "ana@example.com", celular: null, cargo: "Comercial", fusoHorario: null, fotoEm: null, ...inicial };
  const pedidos: { metodo: string; caminho: string; corpo?: unknown }[] = [];
  const base = await (await page.request.get("/api/auth/me")).json();
  await page.route("**/api/auth/me", (rota) => rota.fulfill({ json: { ...base, name: perfil.name, email: perfil.email, fusoHorario: perfil.fusoHorario, fotoEm: perfil.fotoEm } }));
  await page.route("**/api/auth/perfil", (rota) => {
    if (rota.request().method() === "PUT") {
      const corpo = rota.request().postDataJSON() as Partial<PerfilDeTeste>;
      pedidos.push({ metodo: "PUT", caminho: "perfil", corpo });
      Object.assign(perfil, corpo);
    }
    return rota.fulfill({ json: perfil });
  });
  const pixel = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64");
  await page.route("**/api/auth/perfil/foto*", (rota) => {
    const metodo = rota.request().method();
    if (metodo === "GET") return rota.fulfill({ contentType: "image/png", body: pixel });
    pedidos.push({ metodo, caminho: "foto" });
    perfil.fotoEm = metodo === "PUT" ? "2026-12-21T12:00:00.000Z" : null;
    return rota.fulfill({ json: perfil });
  });
  return { perfil, pedidos, pixel };
}

test("Perfil: Adicionar leva ao campo, valida o celular, salva e volta à consulta com o e-mail bloqueado", async ({ page }) => {
  const { pedidos } = await perfilSimulado(page);
  await page.goto("/configuracoes?aba=perfil");
  const completo = page.getByRole("region", { name: "Perfil completo", exact: true });
  const dados = page.getByRole("region", { name: "Informações pessoais", exact: true });
  await expect(completo.getByText("75%")).toBeVisible();
  await dados.getByRole("button", { name: "Adicionar celular e whatsapp" }).click();
  const celular = dados.getByLabel("Celular e WhatsApp");
  await expect(celular).toBeFocused();
  await expect(dados.getByLabel("E-mail")).toBeDisabled();
  await celular.fill("9298");
  await page.getByRole("button", { name: "Salvar alterações" }).click();
  await expect(page.getByText("Informe o DDD e o número.")).toBeVisible();
  expect(pedidos).toHaveLength(0);
  await celular.fill("92981234567");
  await expect(celular).toHaveValue("(92) 98123-4567");
  await page.getByRole("button", { name: "Salvar alterações" }).click();
  await expect(dados.getByText("(92) 98123-4567")).toBeVisible();
  await expect(completo.getByText("100%")).toBeVisible();
  await expect(page.getByRole("button", { name: "Editar perfil" })).toBeFocused();
  expect(pedidos).toEqual([{ metodo: "PUT", caminho: "perfil", corpo: { name: "Ana Lima", celular: "92981234567", cargo: "Comercial", fusoHorario: null } }]);
});

test("Perfil: Cancelar descarta tudo; a foto só é enviada ao salvar e aparece no menu lateral", async ({ page }) => {
  const { pedidos, pixel } = await perfilSimulado(page);
  await page.goto("/configuracoes?aba=perfil");
  const identificacao = page.getByRole("region", { name: "Identificação e contato", exact: true });
  const escolher = () => identificacao.locator('input[type="file"]').setInputFiles({ name: "ana.png", mimeType: "image/png", buffer: pixel });
  await page.getByRole("button", { name: "Editar perfil" }).click();
  await page.getByLabel("Nome completo").fill("Outro nome");
  await escolher();
  await expect(page.getByRole("button", { name: "Remover a foto" })).toBeVisible();
  await page.getByRole("button", { name: "Cancelar" }).click();
  await expect(identificacao.getByRole("heading", { name: "Ana Lima" })).toBeVisible();
  await expect(identificacao.locator("img")).toHaveCount(0);
  expect(pedidos).toHaveLength(0);

  await page.getByRole("button", { name: "Editar perfil" }).click();
  await identificacao.locator('input[type="file"]').setInputFiles({ name: "nota.txt", mimeType: "text/plain", buffer: Buffer.from("texto") });
  await expect(page.getByRole("alert").filter({ hasText: "Não foi possível abrir essa imagem" })).toBeVisible();
  await escolher();
  await page.getByRole("button", { name: "Salvar alterações" }).click();
  await expect(identificacao.getByRole("img", { name: "Foto de Ana Lima" })).toBeVisible();
  await expect(page.locator(".sidebar-user img")).toBeVisible();
  expect(pedidos.map((p) => `${p.metodo} ${p.caminho}`)).toEqual(["PUT perfil", "PUT foto"]);
});

test("Perfil: o fuso começa no do navegador e o escolhido passa a valer nos horários", async ({ page, context }) => {
  const { pedidos } = await perfilSimulado(page);
  await page.goto("/configuracoes?aba=perfil");
  const fuso = page.getByRole("region", { name: "Fuso horário", exact: true });
  await expect(fuso.getByText("(GMT-04:00) Manaus")).toBeVisible();
  await expect(fuso.getByText("Detectado pelo navegador")).toBeVisible();
  await page.getByRole("button", { name: "Editar perfil" }).click();
  await fuso.getByRole("combobox").click();
  await page.getByRole("option", { name: "(GMT-03:00) Brasília", exact: true }).click();
  await page.getByRole("button", { name: "Salvar alterações" }).click();
  await expect(fuso.getByText("Escolhido por você")).toBeVisible();
  expect(pedidos[0]?.corpo).toMatchObject({ fusoHorario: "America/Sao_Paulo" });
  await expect.poll(async () => decodeURIComponent((await context.cookies()).find((c) => c.name === "plugga_fuso")?.value ?? "")).toBe("America/Sao_Paulo");
});

test("Perfil no Figma: duas colunas no computador; no celular, consulta sem os campos e edição sem o cartão de progresso", async ({ page }) => {
  await perfilSimulado(page, { name: "Alexandre de Oliveira Albuquerque da Silva e Souza", email: `alexandre.${"a".repeat(40)}@departamento.example.test` });
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/configuracoes?aba=perfil");
  const regiao = (name: string) => page.getByRole("region", { name, exact: true });
  await expect(regiao("Empresa")).toBeVisible();
  const [dados, completo] = [await regiao("Informações pessoais").boundingBox(), await regiao("Perfil completo").boundingBox()];
  expect(Math.round(dados!.width)).toBe(720);
  // Nome comprido: uma linha com reticências, na consulta e na edição.
  const nome = regiao("Identificação e contato").getByRole("heading");
  const emUmaLinha = () => nome.evaluate((no) => no.getBoundingClientRect().height < 33 && no.scrollWidth > no.clientWidth && getComputedStyle(no).textOverflow === "ellipsis");
  expect(await emUmaLinha()).toBe(true);
  await page.getByRole("button", { name: "Editar perfil" }).click();
  expect(await emUmaLinha()).toBe(true);
  await page.getByRole("button", { name: "Cancelar" }).click();
  expect([Math.round(completo!.width), Math.round(completo!.height)]).toEqual([352, 329]);
  expect(await page.locator('form[aria-label="Perfil"] *').evaluateAll((nos) => nos.filter((no) => [...no.childNodes].some((n) => n.nodeType === 3 && n.textContent!.trim()))
    .filter((no) => !/syne|zalando/i.test(getComputedStyle(no).fontFamily.split(",")[0]!)).map((no) => no.textContent))).toEqual([]);

  for (const largura of [390, 320]) {
    await page.setViewportSize({ width: largura, height: 844 });
    await expect(regiao("Perfil completo")).toBeVisible();
    await expect(regiao("Informações pessoais")).toBeHidden();
    await expect(regiao("Empresa")).toBeHidden();
    await page.getByRole("button", { name: "Editar perfil" }).click();
    await expect(regiao("Informações pessoais")).toBeVisible();
    await expect(regiao("Perfil completo")).toBeHidden();
    await expect(regiao("Fuso horário").getByRole("combobox")).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    await page.getByRole("button", { name: "Cancelar" }).click();
  }
});
