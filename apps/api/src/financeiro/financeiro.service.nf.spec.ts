import { Logger } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import type { AcaoDoLancamento } from "@plugga/shared";
import { describe, expect, it, vi } from "vitest";

import { ArquivoRecusado, Conflito, RequisicaoInvalida, TipoNaoPermitido } from "../common/errors/dominio";
import type { AuthPrincipal } from "../core/auth/auth.types";
import type { ArmazenamentoDeDocumentos } from "../lead-documentos/armazenamento-de-documentos";
import { FinanceiroService } from "./financeiro.service";
import { NotasFiscaisService } from "./notas-fiscais.service";
import type { PrismaFinanceiroRepository } from "./prisma-financeiro.repository";
import type { PrismaNotasFiscaisRepository } from "./prisma-notas-fiscais.repository";

/** A NF da cobrança é o arquivo DA NOTA, enviado na mesma requisição da ação e compensado no armazenamento se a ação falhar (PLU-361). */
const CHAVE = "13261100000000000191550010000459011000459019";
const xml = (numero = "410", serie = "1") =>
  `<?xml version="1.0"?><nfeProc xmlns="http://www.portalfiscal.inf.br/nfe"><NFe><infNFe Id="NFe${CHAVE}"><ide><serie>${serie}</serie><nNF>${numero}</nNF></ide><emit><CNPJ>00000000000191</CNPJ></emit></infNFe></NFe></nfeProc>`;
const pdf = { buffer: Buffer.from("%PDF-1.7\nx"), nomeOriginal: "DANFE 410.pdf" };
const ID = "7f0c2a9e-3b1d-4f64-9a5e-1c2d3e4f5a6b";
const receber: AuthPrincipal = { id: "6f0c2a9e-3b1d-4f64-9a5e-1c2d3e4f5a6b", kind: "user", acesso: { plataforma: null, departamentos: [{ departamento: "financeiro", nivel: "membro", telas: ["financeiro.receber"] }] } };
const nf = (extra: Record<string, unknown> = {}): AcaoDoLancamento => ({ acao: "registrar_nf", numero: "410", ...extra }) as AcaoDoLancamento;

function montar(executar: () => Promise<void> = async () => undefined) {
  const repositorio = { executarAcao: vi.fn(executar), obter: vi.fn(async () => ({ empresa: "plugga" })) };
  const armazenamento = { enviar: vi.fn(async () => undefined), excluir: vi.fn(async () => undefined) };
  const notasRepositorio = { cnpjDaEmpresa: vi.fn(async () => "00000000000191"), arquivoEstaNaNota: vi.fn(async () => false) };
  const relogio = () => new Date("2026-11-27T14:00:00Z");
  const notas = new NotasFiscaisService(notasRepositorio as unknown as PrismaNotasFiscaisRepository, armazenamento as unknown as ArmazenamentoDeDocumentos, relogio);
  const service = new FinanceiroService(repositorio as unknown as PrismaFinanceiroRepository, relogio, armazenamento as unknown as ArmazenamentoDeDocumentos, notas);
  // A resposta é validada contra o contrato: aqui só importa o que o serviço pediu ao repositório e ao armazenamento.
  const agir = (acao: AcaoDoLancamento, arquivo?: { buffer: Buffer; nomeOriginal: string }) => service.executarAcao(ID, acao, receber, arquivo).catch((e: unknown) => { if (e instanceof Error && e.name === "ZodError") return null; throw e; });
  return { repositorio, armazenamento, notasRepositorio, agir, service };
}

describe("registrar a NF pela ficha, com o arquivo da nota (PLU-361)", () => {
  it("o PDF vai ao armazenamento numa chave da nota e da empresa, e a ação leva o id e o arquivo da nota ao repositório", async () => {
    const { repositorio, armazenamento, agir } = montar();
    await agir(nf(), pdf);
    expect(armazenamento.enviar).toHaveBeenCalledOnce();
    const chave = (armazenamento.enviar.mock.calls as unknown as string[][])[0]![0]!;
    expect(chave).toMatch(/^financeiro\/notas-fiscais\/plugga\/[0-9a-f-]{36}\/[0-9a-f-]{36}-DANFE_410\.pdf$/);
    const nota = (repositorio.executarAcao.mock.calls as unknown as unknown[][])[0]![5] as { id: string; arquivo: { chave: string; tipo: string; identidade: unknown } };
    expect(nota.arquivo).toMatchObject({ chave, tipo: "application/pdf", identidade: null });
    expect(chave).toContain(nota.id);
  });

  it("se a ação falha (número repetido, etapa errada), o objeto recém-gravado, que nenhuma nota referencia, sai do armazenamento", async () => {
    const { armazenamento, agir } = montar(async () => { throw new Conflito("A Plugga já tem a nota de entrada nº 410."); });
    await expect(agir(nf(), pdf)).rejects.toBeInstanceOf(Conflito);
    const chave = (armazenamento.enviar.mock.calls as unknown as string[][])[0]![0];
    expect(armazenamento.enviar).toHaveBeenCalledOnce();
    expect(armazenamento.excluir).toHaveBeenCalledOnce();
    expect(armazenamento.excluir).toHaveBeenCalledWith(chave);
  });

  describe("a compensação do armazenamento só apaga com o rollback confirmado", () => {
    const erroDoBanco = (sqlstate: string) => new Prisma.PrismaClientKnownRequestError("falhou", { code: "P2010", clientVersion: "x", meta: { code: sqlstate } });
    const comFalha = (erro: Error) => montar(async () => { throw erro; });

    it("erro de domínio, de constraint ou de comando do banco, devolvido antes do COMMIT, apaga sem reler", async () => {
      for (const erro of [new Conflito("Já existe."), erroDoBanco("23505"), erroDoBanco("23514"), new Prisma.PrismaClientKnownRequestError("único", { code: "P2002", clientVersion: "x" })]) {
        const { armazenamento, notasRepositorio, agir } = comFalha(erro);
        await expect(agir(nf(), pdf)).rejects.toBe(erro);
        expect(armazenamento.excluir).toHaveBeenCalledOnce();
        expect(notasRepositorio.arquivoEstaNaNota).not.toHaveBeenCalled();
      }
    });

    it("COMMIT ambíguo (a conexão caiu, o tempo acabou) com a nota já gravada mantém o objeto", async () => {
      for (const erro of [new Error("Connection terminated unexpectedly"), new Prisma.PrismaClientKnownRequestError("commit", { code: "P2028", clientVersion: "x" }), erroDoBanco("08006")]) {
        const { armazenamento, notasRepositorio, repositorio, agir } = comFalha(erro);
        notasRepositorio.arquivoEstaNaNota.mockResolvedValueOnce(true);
        await expect(agir(nf(), pdf)).rejects.toBe(erro);
        const nota = (repositorio.executarAcao.mock.calls as unknown as unknown[][])[0]![5] as { id: string; arquivo: { chave: string } };
        expect(notasRepositorio.arquivoEstaNaNota).toHaveBeenCalledWith(nota.id, nota.arquivo.chave);
        expect(armazenamento.excluir).not.toHaveBeenCalled();
      }
    });

    it("COMMIT ambíguo sem nota gravada apaga o objeto: ninguém o referencia", async () => {
      const { armazenamento, notasRepositorio, agir } = comFalha(new Error("timeout"));
      notasRepositorio.arquivoEstaNaNota.mockResolvedValueOnce(false);
      await expect(agir(nf(), pdf)).rejects.toThrow("timeout");
      expect(notasRepositorio.arquivoEstaNaNota).toHaveBeenCalledOnce();
      expect(armazenamento.excluir).toHaveBeenCalledOnce();
    });

    it("se a releitura também falha, deixa o objeto (órfão é melhor que nota quebrada) e registra o id e a chave para limpeza", async () => {
      const registro = vi.spyOn(Logger.prototype, "error").mockImplementation(() => undefined);
      try {
        const { armazenamento, notasRepositorio, repositorio, agir } = comFalha(new Error("conexão caiu"));
        notasRepositorio.arquivoEstaNaNota.mockRejectedValueOnce(new Error("banco fora do ar"));
        await expect(agir(nf(), pdf)).rejects.toThrow("conexão caiu");
        expect(armazenamento.excluir).not.toHaveBeenCalled();
        const nota = (repositorio.executarAcao.mock.calls as unknown as unknown[][])[0]![5] as { id: string; arquivo: { chave: string } };
        expect(registro).toHaveBeenCalledOnce();
        const linha = JSON.parse(String(registro.mock.calls[0]![0])) as { evento: string; notaId: string; chave: string };
        expect(linha).toEqual({ evento: "arquivo_de_nota_com_destino_incerto", notaId: nota.id, chave: nota.arquivo.chave });
      } finally {
        registro.mockRestore();
      }
    });
  });

  it("o XML de NF-e leva a identidade e a série dele à nota; o que não bate com o número informado é recusado antes de gravar", async () => {
    const { repositorio, armazenamento, agir } = montar();
    await agir(nf({ serie: "1" }), { buffer: Buffer.from(xml()), nomeOriginal: "nota.xml" });
    const nota = (repositorio.executarAcao.mock.calls as unknown as unknown[][])[0]![5] as { arquivo: { identidade: unknown } };
    expect(nota.arquivo.identidade).toEqual({ numero: "410", serie: "1", chave: CHAVE });
    armazenamento.enviar.mockClear();
    await expect(agir(nf({ numero: "999" }), { buffer: Buffer.from(xml()), nomeOriginal: "nota.xml" })).rejects.toBeInstanceOf(ArquivoRecusado);
    expect(armazenamento.enviar).not.toHaveBeenCalled();
  });

  it("arquivo que não é PDF nem XML não vai ao armazenamento nem à ação", async () => {
    const { repositorio, armazenamento, agir } = montar();
    await expect(agir(nf(), { buffer: Buffer.from("MZ\u0090\u0000"), nomeOriginal: "x.pdf" })).rejects.toBeInstanceOf(TipoNaoPermitido);
    expect(armazenamento.enviar).not.toHaveBeenCalled();
    expect(repositorio.executarAcao).not.toHaveBeenCalled();
  });

  it("só o registro da NF leva arquivo", async () => {
    const { repositorio, armazenamento, agir } = montar();
    await expect(agir({ acao: "aprovar" }, pdf)).rejects.toBeInstanceOf(RequisicaoInvalida);
    expect(armazenamento.enviar).not.toHaveBeenCalled();
    expect(repositorio.executarAcao).not.toHaveBeenCalled();
  });

  it("sem arquivo, nada é enviado e a ação segue como antes", async () => {
    const { repositorio, armazenamento, agir } = montar();
    await agir(nf());
    expect(armazenamento.enviar).not.toHaveBeenCalled();
    expect((repositorio.executarAcao.mock.calls as unknown as unknown[][])[0]!.length).toBe(5);
  });

  it("o anexo antigo \"nf\" do lançamento deixa de receber NF nova: o arquivo é o da nota", async () => {
    const { service, armazenamento } = montar();
    await expect(service.enviarAnexo(ID, "nf", pdf, receber)).rejects.toBeInstanceOf(RequisicaoInvalida);
    expect(armazenamento.enviar).not.toHaveBeenCalled();
  });
});
