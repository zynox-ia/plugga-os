import { Readable } from "node:stream";
import { describe, expect, it, vi } from "vitest";

import type { AuthPrincipal } from "../core/auth/auth.types";
import { CSP_DO_ARQUIVO_DA_NOTA, NotasFiscaisController } from "./notas-fiscais.controller";
import type { NotasFiscaisService } from "./notas-fiscais.service";

const ID = "7f0c2a9e-3b1d-4f64-9a5e-1c2d3e4f5a6b";
const principal = { id: ID, kind: "user", acesso: { plataforma: null, departamentos: [] } } as AuthPrincipal;

/** O download do arquivo da nota sai pela rota da web sem o middleware (que punha a CSP com nonce): a própria resposta traz a política. */
async function baixar(tipo: string, nome: string) {
  const cabecalhos = new Map<string, string>();
  const res = { status: vi.fn(), setHeader: (k: string, v: string) => { cabecalhos.set(k.toLowerCase(), v); } };
  const stream = Object.assign(Readable.from([Buffer.from("conteudo")]), { pipe: vi.fn() });
  const notas = { baixarArquivo: vi.fn(async () => ({ arquivo: { chave: "k", nome, tamanho: 8, tipo }, stream, encerrar: vi.fn() })) };
  await new NotasFiscaisController(notas as unknown as NotasFiscaisService).baixarArquivo(ID, res as never, principal);
  return cabecalhos;
}

describe("o download do arquivo da nota (PLU-361)", () => {
  it("a política é estática e restritiva: nada carrega, só a própria origem enquadra, tudo em sandbox", () => {
    expect(CSP_DO_ARQUIVO_DA_NOTA).toBe("default-src 'none'; frame-ancestors 'self'; sandbox");
  });

  it("o PDF abre inline com a CSP, o nosniff e o tipo detectado, sem cache", async () => {
    const h = await baixar("application/pdf", "DANFE 410.pdf");
    expect(h.get("content-security-policy")).toBe(CSP_DO_ARQUIVO_DA_NOTA);
    expect(h.get("x-content-type-options")).toBe("nosniff");
    expect(h.get("content-type")).toBe("application/pdf");
    expect(h.get("content-disposition")).toMatch(/^inline;/);
    expect(h.get("cache-control")).toBe("no-store");
  });

  it("o XML baixa como anexo, com os mesmos cabeçalhos de proteção", async () => {
    const h = await baixar("application/xml", "nota.xml");
    expect(h.get("content-security-policy")).toBe(CSP_DO_ARQUIVO_DA_NOTA);
    expect(h.get("x-content-type-options")).toBe("nosniff");
    expect(h.get("content-disposition")).toMatch(/^attachment;/);
  });
});
