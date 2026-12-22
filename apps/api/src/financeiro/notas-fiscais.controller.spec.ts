import { Readable } from "node:stream";
import { describe, expect, it, vi } from "vitest";

import type { AuthPrincipal } from "../core/auth/auth.types";
import { CSP_DO_ARQUIVO_DA_NOTA, NOME_DO_ZIP_DAS_NOTAS, NotasFiscaisController } from "./notas-fiscais.controller";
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

describe("o .zip dos arquivos das notas escolhidas (POST arquivos)", () => {
  const pedido = { ids: [ID], formato: "todos" as const };
  const resposta = () => {
    const cabecalhos = new Map<string, string>();
    const res = { status: vi.fn(), setHeader: (k: string, v: string) => { cabecalhos.set(k.toLowerCase(), v); }, end: vi.fn(), destroy: vi.fn() };
    return { res, cabecalhos };
  };

  it("responde 200 com o .zip como anexo `notas-fiscais.zip`, nosniff e sem cache, e fecha a resposta ao fim", async () => {
    const { res, cabecalhos } = resposta();
    const escrever = vi.fn(async () => undefined);
    const notas = { prepararZipDosArquivos: vi.fn(async () => ({ arquivos: 1, escrever })) };
    await new NotasFiscaisController(notas as unknown as NotasFiscaisService).baixarArquivos(pedido, principal, res as never);
    expect(notas.prepararZipDosArquivos).toHaveBeenCalledWith(pedido, principal);
    expect(res.status).toHaveBeenCalledWith(200);
    expect(cabecalhos.get("content-type")).toBe("application/zip");
    expect(cabecalhos.get("content-disposition")).toContain(NOME_DO_ZIP_DAS_NOTAS);
    expect(cabecalhos.get("content-disposition")).toMatch(/^attachment;/);
    expect(cabecalhos.get("x-content-type-options")).toBe("nosniff");
    expect(cabecalhos.get("cache-control")).toBe("no-store");
    expect(escrever).toHaveBeenCalledWith(res);
    expect(res.end).toHaveBeenCalled();
  });

  it("o erro antes de abrir a resposta (nenhum arquivo) sobe como erro, sem cabeçalho de .zip", async () => {
    const { res, cabecalhos } = resposta();
    const notas = { prepararZipDosArquivos: vi.fn(async () => { throw new Error("nada para baixar"); }) };
    await expect(new NotasFiscaisController(notas as unknown as NotasFiscaisService).baixarArquivos(pedido, principal, res as never)).rejects.toThrow("nada para baixar");
    expect(res.status).not.toHaveBeenCalled();
    expect(cabecalhos.size).toBe(0);
  });

  it("o erro no meio da escrita corta a resposta, para o arquivo chegar incompleto e não parecer válido", async () => {
    const { res } = resposta();
    const notas = { prepararZipDosArquivos: vi.fn(async () => ({ arquivos: 1, escrever: async () => { throw new Error("storage fora do ar"); } })) };
    await new NotasFiscaisController(notas as unknown as NotasFiscaisService).baixarArquivos(pedido, principal, res as never);
    expect(res.destroy).toHaveBeenCalled();
    expect(res.end).not.toHaveBeenCalled();
  });
});
