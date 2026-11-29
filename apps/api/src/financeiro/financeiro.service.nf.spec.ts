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
const CHAVE = "13261199999001000159550010000459011000459019";
const xml = (numero = "410", serie = "1") =>
  `<?xml version="1.0"?><nfeProc xmlns="http://www.portalfiscal.inf.br/nfe"><NFe><infNFe Id="NFe${CHAVE}"><ide><serie>${serie}</serie><nNF>${numero}</nNF></ide><emit><CNPJ>99999001000159</CNPJ></emit></infNFe></NFe></nfeProc>`;
const pdf = { buffer: Buffer.from("%PDF-1.7\nx"), nomeOriginal: "DANFE 410.pdf" };
const ID = "7f0c2a9e-3b1d-4f64-9a5e-1c2d3e4f5a6b";
const receber: AuthPrincipal = { id: "6f0c2a9e-3b1d-4f64-9a5e-1c2d3e4f5a6b", kind: "user", acesso: { plataforma: null, departamentos: [{ departamento: "financeiro", nivel: "membro", telas: ["financeiro.receber"] }] } };
const nf = (extra: Record<string, unknown> = {}): AcaoDoLancamento => ({ acao: "registrar_nf", numero: "410", ...extra }) as AcaoDoLancamento;

function montar(executar: () => Promise<unknown> = async () => ({ notaFiscalCriada: null })) {
  const repositorio = { executarAcao: vi.fn(executar), obter: vi.fn(async () => ({ empresa: "plugga" })) };
  const armazenamento = { enviar: vi.fn(async () => undefined), excluir: vi.fn(async () => undefined) };
  const notasRepositorio = { cnpjDaEmpresa: vi.fn(async () => "99999001000159"), arquivoEstaNaNota: vi.fn(async () => false) };
  const relogio = () => new Date("2026-11-27T14:00:00Z");
  const notas = new NotasFiscaisService(notasRepositorio as unknown as PrismaNotasFiscaisRepository, armazenamento as unknown as ArmazenamentoDeDocumentos, relogio);
  const service = new FinanceiroService(repositorio as unknown as PrismaFinanceiroRepository, relogio, armazenamento as unknown as ArmazenamentoDeDocumentos, notas);
  // A resposta é validada contra o contrato: aqui só importa o que o serviço pediu ao repositório e ao armazenamento.
  const agir = (acao: AcaoDoLancamento, arquivo?: { buffer: Buffer; nomeOriginal: string }) => service.executarAcao(ID, acao, receber, arquivo).catch((e: unknown) => { if (e instanceof Error && e.name === "ZodError") return null; throw e; });
  return { repositorio, armazenamento, notasRepositorio, agir, service };
}

describe("a resposta da ação registrar_nf traz a nota criada nela (PLU-361)", () => {
  /** A ficha lida depois do commit (`obter`) é a de AGORA; o id da nota criada vem do INSERT da transação, que o repositório devolve. */
  const lancamentoLido = { id: ID } as never;
  it("registrar_nf devolve a ficha mais o id que o repositório devolveu do INSERT, sem consultar o vínculo atual", async () => {
    const { repositorio, service } = montar();
    repositorio.executarAcao.mockResolvedValueOnce({ notaFiscalCriada: { id: "criada-na-transacao" } } as never);
    const obter = vi.spyOn(service, "obter").mockResolvedValue(lancamentoLido);
    const r = await service.executarAcao(ID, nf(), receber);
    expect(r).toMatchObject({ id: ID, notaFiscalCriada: { id: "criada-na-transacao" } });
    expect(obter).toHaveBeenCalledOnce();
  });

  it("as outras ações devolvem só a ficha, sem o campo", async () => {
    const { repositorio, service } = montar();
    repositorio.executarAcao.mockResolvedValueOnce({ notaFiscalCriada: null } as never);
    vi.spyOn(service, "obter").mockResolvedValue(lancamentoLido);
    const r = await service.executarAcao(ID, { acao: "aprovar" }, receber);
    expect("notaFiscalCriada" in r).toBe(false);
  });
});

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

  describe("a compensação do armazenamento só apaga com o rollback COMPROVADO (lista explícita)", () => {
    const erroDoBanco = (sqlstate: string) => new Prisma.PrismaClientKnownRequestError("falhou", { code: "P2010", clientVersion: "x", meta: { code: sqlstate } });
    const comFalha = (erro: Error) => montar(async () => { throw erro; });
    const registro = () => vi.spyOn(Logger.prototype, "error").mockImplementation(() => undefined);

    it("erro de domínio e erro do banco nas classes 22, 23 e 42, P0001, 40001 e 40P01 apagam, sem reler nem logar", async () => {
      const aviso = registro();
      try {
        for (const erro of [new Conflito("Já existe."), new Prisma.PrismaClientKnownRequestError("único", { code: "P2002", clientVersion: "x" }),
          ...["22003", "23505", "23514", "23503", "42501", "42P01", "P0001", "40001", "40P01"].map(erroDoBanco)]) {
          const { armazenamento, notasRepositorio, agir } = comFalha(erro);
          await expect(agir(nf(), pdf)).rejects.toBe(erro);
          expect(armazenamento.excluir, String((erro as { meta?: unknown }).meta ?? erro.name)).toHaveBeenCalledOnce();
          expect(notasRepositorio.arquivoEstaNaNota).not.toHaveBeenCalled();
        }
        expect(aviso).not.toHaveBeenCalled();
      } finally {
        aviso.mockRestore();
      }
    });

    it("tudo o mais é ambíguo e NUNCA apaga: 40003, classes 08, 57, 58 e XX, P2028, erro sem SQLSTATE e erro comum", async () => {
      const aviso = registro();
      try {
        for (const erro of [erroDoBanco("40003"), erroDoBanco("08006"), erroDoBanco("57P01"), erroDoBanco("58000"), erroDoBanco("XX000"),
          new Prisma.PrismaClientKnownRequestError("commit", { code: "P2028", clientVersion: "x" }), new Prisma.PrismaClientKnownRequestError("sem sqlstate", { code: "P2010", clientVersion: "x" }),
          new Error("Connection terminated unexpectedly"), new Error("timeout")]) {
          const { armazenamento, agir } = comFalha(erro);
          await expect(agir(nf(), pdf)).rejects.toBe(erro);
          expect(armazenamento.excluir, erro.message).not.toHaveBeenCalled();
        }
      } finally {
        aviso.mockRestore();
      }
    });

    it("no ambíguo a releitura não decide: com nota, sem nota ou falhando, o objeto fica e o log diz o que a releitura viu, com id, chave e quando", async () => {
      const aviso = registro();
      try {
        for (const [releitura, esperado] of [[true, "referenciado"], [false, "sem_referencia"], [new Error("banco fora do ar"), "falhou"]] as const) {
          aviso.mockClear();
          const { armazenamento, notasRepositorio, repositorio, agir } = comFalha(new Error("conexão caiu"));
          if (releitura instanceof Error) notasRepositorio.arquivoEstaNaNota.mockRejectedValueOnce(releitura);
          else notasRepositorio.arquivoEstaNaNota.mockResolvedValueOnce(releitura);
          await expect(agir(nf(), pdf)).rejects.toThrow("conexão caiu");
          expect(armazenamento.excluir).not.toHaveBeenCalled();
          const nota = (repositorio.executarAcao.mock.calls as unknown as unknown[][])[0]![5] as { id: string; arquivo: { chave: string } };
          expect(aviso).toHaveBeenCalledOnce();
          expect(JSON.parse(String(aviso.mock.calls[0]![0]))).toEqual({
            evento: "arquivo_de_nota_com_destino_incerto", notaId: nota.id, chave: nota.arquivo.chave, quando: "2026-11-27T14:00:00.000Z", releitura: esperado,
          });
        }
      } finally {
        aviso.mockRestore();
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
