import { expect, type Page } from "@playwright/test";
import type { ListaDaEquipe, MembroDaEquipe, PapelDaEquipe } from "@plugga/shared";

export const pessoa = (o: Partial<MembroDaEquipe> = {}): MembroDaEquipe => ({
  id: "00000000-0000-4000-8000-000000000001", email: "bruno@plugga.test", name: "Bruno Costa", status: "active", tipo: "pessoa",
  acesso: { plataforma: null, departamentos: [{ departamento: "crm", nivel: "gerente", telas: ["crm.pipelines", "crm.clientes", "crm.propostas", "crm.contratos"] }] },
  createdAt: "2025-03-10T12:00:00.000Z", fotoEm: null, ultimoAcessoEm: "2026-01-02T12:00:00.000Z", dispositivo: "Chrome · Windows", duasEtapas: true, convite: null, inativo: null,
  podeEditar: true, podeDesativar: true, podeRemover: true, podeReativar: false, podeCancelarConvite: false, podeReenviarConvite: true, ...o,
});

/**
 * Abre a Equipe com uma lista de mentira. A primeira lista vem do servidor; o convite simulado
 * causa a releitura pelo navegador, sem criar contas nem enviar mensagens.
 */
export async function abrirEquipeSimulada(page: Page, membros: () => MembroDaEquipe[], papel: PapelDaEquipe = "admin") {
  await page.route("**/api/equipe", (route) => route.fulfill({ json: {
    membros: membros(),
    escopo: { papel, podeConvidar: true, papeisConcediveis: ["admin", "gerente", "membro", "leitura"], departamentos: ["crm", "energia-opm", "produto-tecnologia", "financeiro", "suprimentos", "engenharia-obras"] },
  } satisfies ListaDaEquipe }));
  await page.route("**/api/equipe/convites", (route) => route.fulfill({ json: { ok: true } }));
  await page.goto("/configuracoes?aba=equipe");
  await page.getByRole("button", { name: "Convidar pessoa", exact: true }).click();
  const convite = page.getByRole("dialog", { name: "Convidar pessoa", exact: true });
  await convite.getByLabel("Nome", { exact: true }).fill("Pessoa sintética");
  await convite.getByLabel("E-mail", { exact: true }).fill("pessoa@example.test");
  await convite.getByRole("checkbox", { name: "CRM", exact: true }).check();
  await convite.getByRole("button", { name: "Enviar convite", exact: true }).click();
  await expect(convite).toHaveCount(0);
  await page.getByRole("radio", { name: "Todos", exact: true }).check();
}
