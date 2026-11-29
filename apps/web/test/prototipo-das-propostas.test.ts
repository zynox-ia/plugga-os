import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";

import type { Acesso } from "@plugga/shared";

import { fechadaPeloPortaoDasPropostas, podeAbrirPagina } from "../app/lib/acesso-paginas.ts";
import { DEPARTAMENTOS } from "../app/lib/organizacao.ts";
import { itemDasPropostas, prototipoDasPropostas } from "../app/lib/prototipo-das-propostas.ts";

const ROTA = "/comercial/propostas";
const comercial: Acesso = { plataforma: null, departamentos: [{ departamento: "crm", nivel: "membro", telas: ["crm.propostas"] }] };
const soPipelines: Acesso = { plataforma: null, departamentos: [{ departamento: "crm", nivel: "membro", telas: ["crm.pipelines"] }] };

describe("o middleware responde 404 ao protótipo das Propostas fora do desenvolvimento (PLU-315)", () => {
  it("na produção, na CI e sem NODE_ENV, a rota e as variações do caminho fecham; o resto do CRM, não", () => {
    for (const ambiente of [{ NODE_ENV: "production" }, { NODE_ENV: "production", NEXT_PUBLIC_ENGENHARIA_HABILITADO: "true" }, {}, { NODE_ENV: "staging" }]) {
      for (const caminho of [ROTA, `${ROTA}/`, `${ROTA}/pp-31`, "/comercial/Propostas", "/comercial//propostas", "/comercial/%70ropostas"]) {
        assert.equal(fechadaPeloPortaoDasPropostas(caminho, ambiente), true, `${JSON.stringify(ambiente)} ${caminho}`);
        assert.equal(podeAbrirPagina(comercial, caminho, ambiente), false, `${JSON.stringify(ambiente)} ${caminho}`);
      }
      assert.equal(fechadaPeloPortaoDasPropostas("/comercial/contratos", ambiente), false);
      assert.equal(fechadaPeloPortaoDasPropostas("/comercial/propostas-de-verdade", ambiente), false);
    }
  });

  it("no desenvolvimento e nos testes, a rota abre para quem tem a tela Propostas, e só para ela", () => {
    for (const NODE_ENV of ["development", "test"]) {
      assert.equal(fechadaPeloPortaoDasPropostas(ROTA, { NODE_ENV }), false, NODE_ENV);
      assert.equal(podeAbrirPagina(comercial, ROTA, { NODE_ENV }), true, NODE_ENV);
      assert.equal(podeAbrirPagina(soPipelines, ROTA, { NODE_ENV }), false, NODE_ENV);
    }
  });
});

describe("protótipo das Propostas só fora da produção (PLU-315)", () => {
  it("abre no desenvolvimento e nos testes; o item do menu ganha a rota", () => {
    assert.equal(prototipoDasPropostas({ NODE_ENV: "development" }), true);
    assert.equal(prototipoDasPropostas({ NODE_ENV: "test" }), true);
    assert.deepEqual(itemDasPropostas({ NODE_ENV: "development" }), { rota: ROTA, status: "parcial" });
  });
  it("na produção, o item fica em breve, sem rota, e nem o build da CI o abre", () => {
    for (const ambiente of [{ NODE_ENV: "production" }, { NODE_ENV: "production", NEXT_PUBLIC_ENGENHARIA_HABILITADO: "true" }, {}, { NODE_ENV: "" }, { NODE_ENV: "staging" }]) {
      assert.equal(prototipoDasPropostas(ambiente), false, JSON.stringify(ambiente));
      assert.deepEqual(itemDasPropostas(ambiente), { status: "em-breve" });
    }
  });
  it("o menu do CRM usa o item dele: Propostas, com a tela crm.propostas", () => {
    const item = DEPARTAMENTOS.find((d) => d.id === "crm")!.processos.find((p) => p.id === "crm.propostas")!;
    assert.equal(item.label, "Propostas");
    const esperado = itemDasPropostas({ NODE_ENV: process.env.NODE_ENV });
    assert.equal(item.status, esperado.status);
    assert.equal(item.rota, "rota" in esperado ? esperado.rota : undefined);
  });
});

const WEB = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const EXEMPLOS = path.join(WEB, "app/lib/propostas-exemplo.ts");

/** Fim de linha LF: um checkout no Windows (core.autocrlf) pode trazer o código com CRLF. */
const emLf = (texto: string) => texto.replace(/\r\n/g, "\n");
const comCrlf = (texto: string) => emLf(texto).replace(/\n/g, "\r\n");
const lerFonte = (arquivo: string) => emLf(readFileSync(arquivo, "utf8"));

function fontes(dir: string): string[] {
  return readdirSync(dir).flatMap((nome) => {
    const caminho = path.join(dir, nome);
    if (nome === "node_modules" || nome === ".next") return [];
    if (statSync(caminho).isDirectory()) return fontes(caminho);
    return /\.(ts|tsx)$/.test(nome) ? [caminho] : [];
  });
}
/** Os imports relativos de um texto de código, resolvidos para o caminho no disco (estáticos e dinâmicos). */
function importsRelativos(arquivo: string, texto = lerFonte(arquivo)): string[] {
  const especificadores = [...emLf(texto).matchAll(/(?:from\s+|import\s*\(\s*|import\s+)["'](\.{1,2}\/[^"']+)["']/g)].map((m) => m[1]!);
  return especificadores.flatMap((esp) => {
    const base = path.resolve(path.dirname(arquivo), esp);
    const candidato = [base, `${base}.ts`, `${base}.tsx`, path.join(base, "index.ts"), path.join(base, "index.tsx")].find((c) => existsSync(c) && statSync(c).isFile());
    return candidato ? [candidato] : [];
  });
}
const ehCliente = (texto: string) => /^\s*(?:\/\/[^\n]*\n\s*|\/\*[\s\S]*?\*\/\s*)*["']use client["']/.test(emLf(texto));

/** O que falta na página para os exemplos sumirem do build de produção; nulo quando ela está certa. */
function problemaDaPagina(texto: string): string | null {
  const pagina = emLf(texto);
  if (/^import[^\n]*propostas-exemplo/m.test(pagina)) return "import estático dos exemplos";
  const inicio = pagina.indexOf('if (process.env.NODE_ENV === "development" || process.env.NODE_ENV === "test") {');
  if (inicio < 0) return "a condição não vai literal, e o webpack não a avalia no build";
  const importDinamico = pagina.indexOf('import("../../lib/propostas-exemplo")');
  const fimDoRamo = pagina.indexOf("\n  }\n  notFound();", inicio);
  if (fimDoRamo < 0 || importDinamico < inicio || importDinamico > fimDoRamo) return "o import() não fica dentro do ramo";
  const exigir = pagina.indexOf("await exigirPagina(");
  if (exigir < inicio || exigir > importDinamico) return "exigirPagina não vem antes do import dos exemplos";
  return null;
}

describe("os exemplos das Propostas fora do bundle de cliente e do de produção (PLU-315)", () => {
  it("nenhum componente cliente alcança o módulo dos exemplos, nem por import indireto", () => {
    const clientes = fontes(path.join(WEB, "app")).filter((arquivo) => ehCliente(lerFonte(arquivo)));
    assert.ok(clientes.some((c) => c.endsWith("propostas-view.tsx")), "a view das Propostas é cliente");
    const alcancam = clientes.filter((inicio) => {
      const vistos = new Set<string>();
      const fila = [inicio];
      while (fila.length) {
        const atual = fila.pop()!;
        if (vistos.has(atual)) continue;
        vistos.add(atual);
        if (atual === EXEMPLOS) return true;
        fila.push(...importsRelativos(atual));
      }
      return false;
    });
    assert.deepEqual(alcancam.map((c) => path.relative(WEB, c)), []);
  });

  it("a página importa os exemplos só por import() dentro do ramo do NODE_ENV escrito por extenso, depois de exigirPagina", () => {
    const pagina = readFileSync(path.join(WEB, "app/comercial/propostas/page.tsx"), "utf8");
    for (const [rotulo, versao] of [["disco", pagina], ["LF", emLf(pagina)], ["CRLF", comCrlf(pagina)]] as const) assert.equal(problemaDaPagina(versao), null, rotulo);
    const importFora = emLf(pagina)
      .replace('import("../../lib/propostas-exemplo"),', "Promise.resolve({} as never),")
      .replace("\n  notFound();", '\n  notFound();\n  void import("../../lib/propostas-exemplo");');
    const importEstatico = 'import { propostasDeExemplo } from "../../lib/propostas-exemplo";\n' + emLf(pagina);
    for (const versao of [importFora, comCrlf(importFora)]) assert.equal(problemaDaPagina(versao), "o import() não fica dentro do ramo");
    for (const versao of [importEstatico, comCrlf(importEstatico)]) assert.equal(problemaDaPagina(versao), "import estático dos exemplos");
    for (const NODE_ENV of ["development", "test", "production", "", "staging", undefined]) {
      assert.equal(prototipoDasPropostas({ NODE_ENV }), NODE_ENV === "development" || NODE_ENV === "test", String(NODE_ENV));
    }
  });
});
