import { PassThrough, Readable } from "node:stream";

import type { AcaoEmLote } from "@plugga/shared";
import { describe, expect, it, vi } from "vitest";

import { AcessoNegado, RequisicaoInvalida } from "../common/errors/dominio";
import type { AuthPrincipal } from "../core/auth/auth.types";
import type { ArmazenamentoDeDocumentos } from "../lead-documentos/armazenamento-de-documentos";
import { FinanceiroService } from "./financeiro.service";
import type { NotasFiscaisService } from "./notas-fiscais.service";
import type { PrismaFinanceiroRepository } from "./prisma-financeiro.repository";

/** O lote e o .zip por ids no serviço: o recorte de alcance e as recusas; o banco tem a integração própria. */
const u = (n: number) => `6f1c2a3b-0000-4000-8000-${String(n).padStart(12, "0")}`;
const principal = (nivel: "membro" | "gerente", telas: string[]): AuthPrincipal =>
  ({ id: u(99), kind: "user", acesso: { plataforma: null, departamentos: [{ departamento: "financeiro", nivel, telas }] } }) as AuthPrincipal;
const GERENTE = principal("gerente", ["financeiro.pagar", "financeiro.receber"]);
const SO_SAIDAS = principal("membro", ["financeiro.pagar"]);
const SEM_TELA = principal("membro", []);

const item = (n: number) => ({ chave: `financeiro/lancamentos/${u(n)}/comprovante/x.pdf`, nome: "x.pdf", tamanho: 100, tipo: "application/pdf", nomePadronizado: `2026-11-22 · CP-000${n} · Alfa · R$ 10,00.pdf`, data: new Date("2026-11-22T14:00:00Z") });

function montar(comprovantes: { total: number; itens: ReturnType<typeof item>[] } = { total: 1, itens: [item(1)] }) {
  const repositorio = {
    comprovantesDosIds: vi.fn(async () => comprovantes),
    executarLote: vi.fn(async (lote: AcaoEmLote) => ({ resultados: lote.ids.map((id) => ({ id, codigo: "CP-0001", ok: true as const })), passaram: lote.ids.length, falharam: 0 })),
  };
  const armazenamento = { ler: vi.fn(async () => ({ objeto: { corpo: Readable.from([Buffer.from("%PDF-1.4")]) }, cliente: { destroy: () => undefined } })) };
  const service = new FinanceiroService(repositorio as unknown as PrismaFinanceiroRepository, () => new Date("2026-12-21T14:00:00Z"), armazenamento as unknown as ArmazenamentoDeDocumentos, {} as NotasFiscaisService);
  return { repositorio, armazenamento, service };
}

describe("lote no serviço", () => {
  it("entrega a ação ao repositório com o papel da pessoa e confere a resposta contra o contrato", async () => {
    const { repositorio, service } = montar();
    const lote: AcaoEmLote = { acao: "aprovar", ids: [u(1), u(2)] };
    const r = await service.executarEmLote(lote, GERENTE);
    expect(r).toMatchObject({ passaram: 2, falharam: 0 });
    expect(repositorio.executarLote).toHaveBeenCalledWith(lote, GERENTE, expect.objectContaining({ gerente: true, saidas: true, entradas: true }), new Date("2026-12-21T14:00:00Z"));
  });

  it("uma resposta fora do contrato do lote não sai (o serviço valida o que o repositório devolve)", async () => {
    const { repositorio, service } = montar();
    repositorio.executarLote.mockResolvedValueOnce({ resultados: [{ id: "não é uuid", codigo: "x", ok: true as const }], passaram: 1, falharam: 0 });
    await expect(service.executarEmLote({ acao: "aprovar", ids: [u(1)] }, GERENTE)).rejects.toThrow();
  });
});

describe("comprovantes por ids no serviço", () => {
  it("pede só os tipos que a pessoa alcança, sem repetir id, e escreve o .zip lendo cada comprovante do armazenamento", async () => {
    const { repositorio, armazenamento, service } = montar();
    const zip = await service.prepararZipDosComprovantesDosIds({ ids: [u(1), u(1), u(2)] }, SO_SAIDAS);
    expect(repositorio.comprovantesDosIds).toHaveBeenCalledWith([u(1), u(2)], ["saida"], 500);
    expect(zip.arquivos).toBe(1);
    const destino = new PassThrough();
    const pedacos: Buffer[] = [];
    destino.on("data", (c: Buffer) => pedacos.push(c));
    await zip.escrever(destino);
    destino.end();
    const bytes = Buffer.concat(pedacos);
    expect(bytes.subarray(0, 2).toString()).toBe("PK");
    expect(bytes.toString("utf8")).toContain("CP-0001");
    expect(armazenamento.ler).toHaveBeenCalledWith(item(1).chave);
  });

  it("quem não alcança nenhum tipo recebe 403, antes de consultar o banco", async () => {
    const { repositorio, service } = montar();
    await expect(service.prepararZipDosComprovantesDosIds({ ids: [u(1)] }, SEM_TELA)).rejects.toBeInstanceOf(AcessoNegado);
    expect(repositorio.comprovantesDosIds).not.toHaveBeenCalled();
  });

  it("sem nenhum comprovante entre os escolhidos, 400 com a mensagem; acima do limite, 400 pedindo menos lançamentos", async () => {
    await expect(montar({ total: 0, itens: [] }).service.prepararZipDosComprovantesDosIds({ ids: [u(1)] }, GERENTE)).rejects.toMatchObject({ message: "Nenhum dos lançamentos escolhidos tem comprovante." });
    await expect(montar({ total: 0, itens: [] }).service.prepararZipDosComprovantesDosIds({ ids: [u(1)] }, GERENTE)).rejects.toBeInstanceOf(RequisicaoInvalida);
    await expect(montar({ total: 501, itens: [item(1)] }).service.prepararZipDosComprovantesDosIds({ ids: [u(1)] }, GERENTE)).rejects.toMatchObject({ message: expect.stringContaining("o limite é 500") });
  });

  it("os comprovantes que juntos passam de 4 GiB são recusados antes de abrir a resposta", async () => {
    const grande = { ...item(1), tamanho: 4 * 1024 ** 3 };
    await expect(montar({ total: 1, itens: [grande] }).service.prepararZipDosComprovantesDosIds({ ids: [u(1)] }, GERENTE)).rejects.toMatchObject({ message: expect.stringContaining("4 GiB") });
  });
});
