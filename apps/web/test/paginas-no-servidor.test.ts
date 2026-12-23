import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { test } from "node:test";

import { podeAbrirPagina } from "../app/lib/acesso-paginas.ts";

const app = fileURLToPath(new URL("../app/", import.meta.url));
// "/indisponivel" (PLU-343) é pública por natureza: aparece justamente quando a sessão não pôde ser
// conferida (API fora do ar) e não lê dado nenhum; exigir sessão ali a mandaria de volta para si mesma.
const publicas = new Set(["/login", "/auth/mfa", "/auth/accept-invite", "/auth/reset", "/privacidade", "/termos", "/indisponivel"]);
const arquivos = readdirSync(app, { recursive: true, withFileTypes: true })
  .filter((arquivo) => arquivo.isFile() && arquivo.name === "page.tsx")
  .map((arquivo) => join(arquivo.parentPath, arquivo.name));

test("inventário de páginas exige regra e guarda no servidor, sem depender só do middleware", (t) => {
  // A regra de cada página é conferida com os portões abertos (Financeiro e Engenharia), sem depender
  // de NODE_ENV nem das flags de quem roda o teste; fechados, o middleware responde por eles.
  const ambiente = process.env as Record<string, string | undefined>;
  const nodeEnvAnterior = ambiente.NODE_ENV;
  ambiente.NODE_ENV = "test";
  t.after(() => {
    if (nodeEnvAnterior === undefined) delete ambiente.NODE_ENV;
    else ambiente.NODE_ENV = nodeEnvAnterior;
  });
  for (const arquivo of arquivos) {
    const rota = `/${relative(app, arquivo).replaceAll("\\", "/").replace(/\/?page\.tsx$/, "")}`;
    if (publicas.has(rota)) continue;
    const codigo = readFileSync(arquivo, "utf8");
    if (rota === "/design-system") {
      const layout = readFileSync(join(app, "design-system/layout.tsx"), "utf8");
      assert.match(layout, /await exigirPagina\("\/design-system"\)/);
    } else {
      assert.match(codigo, /await exigirPagina\(/, rota);
      const leitura = codigo.search(/\bfetch[A-Z]\w*\(/);
      assert.ok(leitura === -1 || codigo.indexOf("await exigirPagina(") < leitura, `guard deve preceder leitura: ${rota}`);
    }
    assert.equal(podeAbrirPagina({ plataforma: "desenvolvedor", departamentos: [] }, rota), true, `sem regra: ${rota}`);
  }
});

test("Configurações só pré-carrega Equipe depois de verificar a seção do usuário", () => {
  const pagina = readFileSync(join(app, "configuracoes/page.tsx"), "utf8");
  assert.match(pagina, /configuracoesParaAcesso\(usuario\.acesso\)/);
  assert.match(pagina, /veEquipe \? await fetchEquipe\(\) : null/);
});

test("o Dashboard vale para todos e só leva ao HTML o que a API recortou pelo acesso", () => {
  const pagina = readFileSync(join(app, "page.tsx"), "utf8");
  assert.ok(pagina.indexOf("await exigirPagina") < pagina.indexOf("await fetchDashboard()"));
  // Nenhuma outra leitura na página: o recorte por área é todo do GET /dashboard.
  assert.deepEqual(pagina.match(/fetch\w+\(/g), ["fetchDashboard("]);
});

test("Configurações autoriza a equipe antes de consultar e não carrega integrações nem jobs no servidor", () => {
  const pagina = readFileSync(join(app, "configuracoes/page.tsx"), "utf8");
  assert.doesNotMatch(pagina, /fetchIntegrations|fetchEmailStatus|fetchJobs/);
  assert.match(pagina, /veEquipe \? await fetchEquipe\(\) : null/);
  assert.doesNotMatch(pagina, /FALLBACK_|estado === "erro" \? .*dados/);
});
