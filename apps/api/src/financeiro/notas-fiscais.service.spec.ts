import { criarNotaSchema, type CriarNota } from "@plugga/shared";
import { describe, expect, it, vi } from "vitest";

import { AcessoNegado, ArquivoRecusado, Conflito, LimiteExcedido, TipoNaoPermitido } from "../common/errors/dominio";
import type { AuthPrincipal } from "../core/auth/auth.types";
import type { ArmazenamentoDeDocumentos } from "../lead-documentos/armazenamento-de-documentos";
import { NotasFiscaisService } from "./notas-fiscais.service";
import type { PrismaNotasFiscaisRepository } from "./prisma-notas-fiscais.repository";

const CHAVE = "13261100000000000191550010000459011000459019";
const xml = (chave = CHAVE, numero = "45901", emitente = "00000000000191") =>
  `<?xml version="1.0"?><nfeProc xmlns="http://www.portalfiscal.inf.br/nfe"><NFe><infNFe Id="NFe${chave}"><ide><nNF>${numero}</nNF></ide><emit><CNPJ>${emitente}</CNPJ></emit></infNFe></NFe></nfeProc>`;

const fiscal: AuthPrincipal = { id: "6f0c2a9e-3b1d-4f64-9a5e-1c2d3e4f5a6b", kind: "user", acesso: { plataforma: null, departamentos: [{ departamento: "financeiro", nivel: "membro", telas: ["financeiro.fiscal"] }] } };
const pagar: AuthPrincipal = { ...fiscal, acesso: { plataforma: null, departamentos: [{ departamento: "financeiro", nivel: "membro", telas: ["financeiro.pagar"] }] } };
const dados = (extra: Record<string, unknown> = {}): CriarNota => criarNotaSchema.parse({
  tipo: "entrada", empresa: "plugga", modelo: "nfe", numero: "45901", emitidaEm: "2026-11-20", valor: "100.00", contraparteId: "7f0c2a9e-3b1d-4f64-9a5e-1c2d3e4f5a6b", ...extra,
});

function montar(criar: () => Promise<void> = async () => undefined) {
  const repositorio = {
    criar: vi.fn(criar),
    obter: vi.fn(async () => ({ historico: [] })),
    cnpjDaEmpresa: vi.fn(async () => "00000000000191"),
  };
  const armazenamento = { enviar: vi.fn(async () => undefined), excluir: vi.fn(async () => undefined) };
  const service = new NotasFiscaisService(repositorio as unknown as PrismaNotasFiscaisRepository, armazenamento as unknown as ArmazenamentoDeDocumentos, () => new Date("2026-11-27T14:00:00Z"));
  // A resposta é validada contra o contrato: aqui o que importa é o que o serviço pediu ao repositório e ao armazenamento.
  const registrar = (d: CriarNota, arquivo?: { buffer: Buffer; nomeOriginal: string }, por = fiscal) => service.registrar(d, arquivo, por).catch((e: unknown) => { if (e instanceof Error && e.name === "ZodError") return null; throw e; });
  return { repositorio, armazenamento, registrar, service };
}

describe("registrar a nota com o arquivo (PLU-361)", () => {
  it("o PDF vai ao armazenamento numa chave da nota, com o nome seguro, e a nota é gravada com ele", async () => {
    const { repositorio, armazenamento, registrar } = montar();
    await registrar(dados(), { buffer: Buffer.from("%PDF-1.7\nx"), nomeOriginal: "../DANFE 1287 (final).pdf" });
    expect(armazenamento.enviar).toHaveBeenCalledOnce();
    const [chave, , tipo] = armazenamento.enviar.mock.calls[0] as unknown as [string, Buffer, string];
    expect(chave).toMatch(/^financeiro\/notas-fiscais\/[0-9a-f-]{36}\/[0-9a-f-]{36}-DANFE_1287_final_\.pdf$/);
    expect(tipo).toBe("application/pdf");
    const [id, , arquivo] = repositorio.criar.mock.calls[0] as unknown as [string, unknown, { chave: string; nome: string; tipo: string; tamanho: number }];
    expect(chave).toContain(id);
    expect(arquivo).toMatchObject({ chave, nome: "../DANFE 1287 (final).pdf", tipo: "application/pdf", tamanho: 10 });
  });

  it("XML de NF-e com chave ou número diferentes é recusado antes de ir ao armazenamento", async () => {
    const { armazenamento, repositorio, registrar } = montar();
    await expect(registrar(dados({ chaveDeAcesso: CHAVE }), { buffer: Buffer.from(xml(CHAVE, "7")), nomeOriginal: "n.xml" })).rejects.toBeInstanceOf(ArquivoRecusado);
    expect(armazenamento.enviar).not.toHaveBeenCalled();
    expect(repositorio.criar).not.toHaveBeenCalled();
  });

  it("o CNPJ do XML que não é o da empresa vira aviso no histórico, não recusa", async () => {
    const { repositorio, registrar } = montar();
    await registrar(dados(), { buffer: Buffer.from(xml(CHAVE, "45901", "11111111000111")), nomeOriginal: "n.xml" });
    const avisos = (repositorio.criar.mock.calls as unknown as unknown[][])[0]![3];
    expect(avisos).toEqual(["O CNPJ do emitente do XML não é o da empresa da nota."]);
  });

  it("se a gravação falha, o arquivo recém-enviado sai do armazenamento", async () => {
    const { armazenamento, registrar } = montar(async () => { throw new Conflito("Já existe."); });
    await expect(registrar(dados(), { buffer: Buffer.from("%PDF-1.7\nx"), nomeOriginal: "n.pdf" })).rejects.toBeInstanceOf(Conflito);
    const chave = (armazenamento.enviar.mock.calls as unknown as string[][])[0]![0];
    expect(armazenamento.excluir).toHaveBeenCalledWith(chave);
  });

  it("arquivo vazio, de outro tipo ou grande demais não vai ao armazenamento", async () => {
    const { armazenamento, registrar } = montar();
    await expect(registrar(dados(), { buffer: Buffer.alloc(0), nomeOriginal: "n.pdf" })).rejects.toBeInstanceOf(TipoNaoPermitido);
    await expect(registrar(dados(), { buffer: Buffer.from("MZ\u0090\u0000"), nomeOriginal: "n.pdf" })).rejects.toBeInstanceOf(TipoNaoPermitido);
    await expect(registrar(dados(), { buffer: Buffer.alloc(25 * 1024 * 1024 + 1, 0x20), nomeOriginal: "n.pdf" })).rejects.toBeInstanceOf(LimiteExcedido);
    expect(armazenamento.enviar).not.toHaveBeenCalled();
  });

  it("quem não registra o lado é recusado antes de qualquer arquivo ser enviado", async () => {
    const { armazenamento, repositorio, registrar } = montar();
    await expect(registrar(dados(), { buffer: Buffer.from("%PDF-1.7\nx"), nomeOriginal: "n.pdf" }, pagar)).rejects.toBeInstanceOf(AcessoNegado);
    expect(armazenamento.enviar).not.toHaveBeenCalled();
    expect(repositorio.criar).not.toHaveBeenCalled();
  });
});
