import type { Acesso } from "@plugga/shared";
import { describe, expect, it, vi } from "vitest";

import { AcessoNegado, EstadoInvalido, RequisicaoInvalida, TipoNaoPermitido } from "../common/errors/dominio";
import type { AuthPrincipal } from "../core/auth/auth.types";
import type { ArmazenamentoDeDocumentos } from "../lead-documentos/armazenamento-de-documentos";
import { ComprasService } from "./compras.service";
import type { PrismaComprasRepository } from "./prisma-compras.repository";

const ID = "00000000-0000-4000-8000-000000000401";
const PDF = Buffer.from("%PDF-1.4\n1 0 obj<</Type/Catalog>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF\n");
const PNG = Buffer.from("89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d4944415478da63f8ffff3f0005fe02fea7d6a4b00000000049454e44ae426082", "hex");

const principal = (acesso: Acesso): AuthPrincipal => ({ id: "00000000-0000-4000-8000-000000000001", kind: "user", acesso });
const compras = principal({ plataforma: null, departamentos: [{ departamento: "suprimentos", nivel: "membro", telas: ["suprimentos.compras"] }] });
const financeiroMembro = principal({ plataforma: null, departamentos: [{ departamento: "financeiro", nivel: "membro" }] });
const financeiroGerente = principal({ plataforma: null, departamentos: [{ departamento: "financeiro", nivel: "gerente" }] });
const fornecedoresSo = principal({ plataforma: null, departamentos: [{ departamento: "suprimentos", nivel: "membro", telas: ["suprimentos.fornecedores"] }] });

function montar() {
  const repositorio = {
    executarAcao: vi.fn().mockResolvedValue(undefined),
    validarXml: vi.fn().mockResolvedValue(true),
    notaSemReferencia: vi.fn().mockResolvedValue(true),
    criar: vi.fn().mockResolvedValue(ID),
    estado: vi.fn().mockResolvedValue({ etapa: "cotacoes", canceladoEm: null, companyId: "plugga" }),
    registrarCotacao: vi.fn().mockResolvedValue("cotacao"),
    registrarComprovante: vi.fn().mockResolvedValue(undefined),
    buscarClientes: vi.fn().mockResolvedValue([]),
    resumos: vi.fn().mockResolvedValue({ itens: [], total: 0 }),
    filtroDaLista: vi.fn().mockReturnValue({}),
  };
  const armazenamento = { enviar: vi.fn().mockResolvedValue(undefined), excluir: vi.fn().mockResolvedValue(undefined) };
  const servico = new ComprasService(repositorio as unknown as PrismaComprasRepository, armazenamento as unknown as ArmazenamentoDeDocumentos, () => new Date("2026-11-23T14:00:00Z"));
  // O detalhe devolvido depois de cada escrita não é o que estes testes olham.
  vi.spyOn(servico, "obter").mockResolvedValue({} as never);
  return { servico, repositorio, armazenamento };
}

const dadosDaBaixa = { contaCorrenteId: "banco", pagoEm: "2026-11-23", comprovanteId: "arquivo", valorEsperado: "110.00", anexoFinanceiroEsperado: null };

describe("arquivo opcional da nota", () => {
  const acao = { acao: "confirmar_recebimento" as const, operacaoId: ID, versao: 0, recebidoEm: "2026-11-23", valorFaturado: "1.00", linhas: [{ itemDoPedidoId: ID, quantidade: "1" }] };
  const xml = { nomeOriginal: "nota.XML", buffer: Buffer.from("<nota/>") };

  it("exige operação em Compras para enviar e leitura para baixar", async () => {
    const { servico, repositorio, armazenamento } = montar();
    await expect(servico.receberComArquivo(ID, acao, xml, financeiroMembro)).rejects.toBeInstanceOf(AcessoNegado);
    await expect(servico.baixarNota(ID, ID, fornecedoresSo)).rejects.toBeInstanceOf(AcessoNegado);
    expect(repositorio.estado).not.toHaveBeenCalled();
    expect(armazenamento.enviar).not.toHaveBeenCalled();
  });

  it("recusa DTD, entidade, folha de estilo e UTF-8 inválido antes da análise do XML", async () => {
    const { servico, repositorio, armazenamento } = montar();
    for (const buffer of [Buffer.from("<!DOCTYPE nota><nota/>"), Buffer.from('<!ENTITY x "y">'), Buffer.from("<?xml-stylesheet?><nota/>"), Buffer.from([255])]) {
      await expect(servico.receberComArquivo(ID, acao, { ...xml, buffer }, compras)).rejects.toBeInstanceOf(TipoNaoPermitido);
    }
    expect(repositorio.validarXml).not.toHaveBeenCalled();
    expect(armazenamento.enviar).not.toHaveBeenCalled();
  });

  it("descarta o arquivo novo no reenvio e no rollback, preservando o arquivo se o commit for incerto", async () => {
    const { servico, repositorio, armazenamento } = montar();
    repositorio.executarAcao.mockResolvedValueOnce("repetida").mockRejectedValue(new EstadoInvalido("conflito"));
    await servico.receberComArquivo(ID, acao, xml, compras);
    await expect(servico.receberComArquivo(ID, acao, xml, compras)).rejects.toThrow("conflito");
    repositorio.notaSemReferencia.mockResolvedValueOnce(false).mockRejectedValueOnce(new Error("sem conexão"));
    for (let i = 0; i < 2; i++) await expect(servico.receberComArquivo(ID, acao, xml, compras)).rejects.toThrow("conflito");
    expect(armazenamento.enviar).toHaveBeenCalledTimes(4);
    expect(armazenamento.excluir.mock.calls).toEqual(armazenamento.enviar.mock.calls.slice(0, 2).map(([chave]) => [chave]));
  });
});

describe("acesso por papel", () => {
  it("não libera pagamento, reconhecimento ou comprovante sem operação em Contas a pagar", async () => {
    const { servico, repositorio } = montar();
    for (const pessoa of [
      principal({ plataforma: null, departamentos: [{ departamento: "financeiro", nivel: "membro", telas: ["financeiro.receber"] }] }),
      principal({ plataforma: null, departamentos: [{ departamento: "financeiro", nivel: "leitura", telas: ["financeiro.pagar"] }] }),
    ]) {
      await expect(servico.executarAcao(ID, { acao: "registrar_pagamento", ...dadosDaBaixa, forma: "pix" }, pessoa)).rejects.toBeInstanceOf(AcessoNegado);
      await expect(servico.executarAcao(ID, { acao: "seguir_para_retirada" }, pessoa)).rejects.toBeInstanceOf(AcessoNegado);
      await expect(servico.registrarComprovante(ID, { buffer: PDF, nomeOriginal: "pix.pdf" }, pessoa)).rejects.toBeInstanceOf(AcessoNegado);
    }
    expect(repositorio.executarAcao).not.toHaveBeenCalled();
  });

  it("quem opera Compras cria; o Financeiro e a tela de Fornecedores não", async () => {
    const { servico } = montar();
    const pedido = {} as never;
    await expect(servico.criar(pedido, compras)).resolves.toBeDefined();
    await expect(servico.criar(pedido, financeiroGerente)).rejects.toBeInstanceOf(AcessoNegado);
    await expect(servico.criar(pedido, fornecedoresSo)).rejects.toBeInstanceOf(AcessoNegado);
  });

  it("aprovar e revisar só com o gerente do Financeiro; pagar com quem é do Financeiro", async () => {
    const { servico, repositorio } = montar();
    await expect(servico.executarAcao(ID, { acao: "aprovar" }, compras)).rejects.toBeInstanceOf(AcessoNegado);
    await expect(servico.executarAcao(ID, { acao: "aprovar" }, financeiroMembro)).rejects.toBeInstanceOf(AcessoNegado);
    await expect(servico.executarAcao(ID, { acao: "revisar", motivo: "x" }, financeiroGerente)).resolves.toBeDefined();
    await expect(servico.executarAcao(ID, { acao: "registrar_pagamento", ...dadosDaBaixa, forma: "pix" }, compras)).rejects.toBeInstanceOf(AcessoNegado);
    await expect(servico.executarAcao(ID, { acao: "registrar_pagamento", ...dadosDaBaixa, forma: "pix" }, financeiroMembro)).resolves.toBeDefined();
    expect(repositorio.executarAcao).toHaveBeenCalledTimes(2);
  });

  it("a recusa de acesso acontece antes de tocar o banco", async () => {
    const { servico, repositorio } = montar();
    await expect(servico.executarAcao(ID, { acao: "iniciar_analise" }, financeiroMembro)).rejects.toBeInstanceOf(AcessoNegado);
    await expect(servico.executarAcao(ID, { acao: "iniciar_analise" }, fornecedoresSo)).rejects.toBeInstanceOf(AcessoNegado);
    expect(repositorio.executarAcao).not.toHaveBeenCalled();
  });

  it("a busca de clientes do destino é de quem opera Compras", async () => {
    const { servico } = montar();
    await expect(servico.buscarClientes({ busca: "ho" }, financeiroGerente)).rejects.toBeInstanceOf(AcessoNegado);
    await expect(servico.buscarClientes({ busca: "ho" }, compras)).resolves.toEqual({ itens: [] });
  });
});

describe("o que o card pode mostrar", () => {
  it("categorias de Fornecedores e Estoque só para quem abre essas telas", async () => {
    const { servico, repositorio } = montar();
    await servico.listar({}, financeiroMembro);
    await servico.listar({}, principal({ plataforma: null, departamentos: [{ departamento: "suprimentos", nivel: "membro", telas: ["suprimentos.compras", "suprimentos.estoque"] }] }));
    expect(repositorio.resumos.mock.calls.map((chamada) => chamada[1].cadastros)).toEqual([
      { fornecedores: false, estoque: false },
      { fornecedores: false, estoque: true },
    ]);
  });
});

describe("anexos", () => {
  const cotacao = { fornecedorId: ID, valor: "10.00" };

  it("aceita PDF e imagem, conferidos pelo conteúdo, e guarda sob suprimentos/compras", async () => {
    const { servico, armazenamento, repositorio } = montar();
    await servico.registrarCotacao(ID, cotacao, { buffer: PDF, nomeOriginal: "orcamento.pdf" }, compras);
    await servico.registrarCotacao(ID, cotacao, { buffer: PNG, nomeOriginal: "foto.png" }, compras);
    expect(armazenamento.enviar.mock.calls.map((chamada) => chamada[2])).toEqual(["application/pdf", "image/png"]);
    expect(armazenamento.enviar.mock.calls[0]![0]).toMatch(new RegExp(`^suprimentos/compras/${ID}/cotacoes/`));
    expect(repositorio.registrarCotacao.mock.calls[0]![2]).toMatchObject({ nome: "orcamento.pdf", tipo: "application/pdf", tamanho: PDF.length });
  });

  it("recusa anexo ausente, vazio ou de outro tipo, mesmo com extensão de PDF", async () => {
    const { servico, armazenamento } = montar();
    await expect(servico.registrarCotacao(ID, cotacao, undefined, compras)).rejects.toBeInstanceOf(RequisicaoInvalida);
    await expect(servico.registrarCotacao(ID, cotacao, { buffer: Buffer.alloc(0), nomeOriginal: "a.pdf" }, compras)).rejects.toBeInstanceOf(TipoNaoPermitido);
    await expect(servico.registrarCotacao(ID, cotacao, { buffer: Buffer.from("texto qualquer"), nomeOriginal: "a.pdf" }, compras)).rejects.toBeInstanceOf(TipoNaoPermitido);
    expect(armazenamento.enviar).not.toHaveBeenCalled();
  });

  it("fora da etapa, a cotação e o comprovante são recusados antes de subir o arquivo", async () => {
    const { servico, armazenamento, repositorio } = montar();
    repositorio.estado.mockResolvedValue({ etapa: "aprovacao_compra", canceladoEm: null, companyId: "plugga" });
    await expect(servico.registrarCotacao(ID, cotacao, { buffer: PDF, nomeOriginal: "a.pdf" }, compras)).rejects.toBeInstanceOf(EstadoInvalido);
    await expect(servico.registrarComprovante(ID, { buffer: PDF, nomeOriginal: "a.pdf" }, financeiroMembro)).rejects.toBeInstanceOf(EstadoInvalido);
    expect(armazenamento.enviar).not.toHaveBeenCalled();
  });

  it("se a gravação da cotação falha, o arquivo enviado é apagado", async () => {
    const { servico, armazenamento, repositorio } = montar();
    repositorio.registrarCotacao.mockRejectedValueOnce(new Error("etapa errada"));
    await expect(servico.registrarCotacao(ID, cotacao, { buffer: PDF, nomeOriginal: "a.pdf" }, compras)).rejects.toThrow("etapa errada");
    expect(armazenamento.excluir).toHaveBeenCalledWith(armazenamento.enviar.mock.calls[0]![0]);
  });

  it("não adota o comprovante que outra sessão enviou depois do nosso", async () => {
    const { servico, armazenamento, repositorio } = montar();
    repositorio.estado.mockResolvedValue({ etapa: "pagamento", canceladoEm: null, companyId: "plugga" });
    repositorio.registrarComprovante.mockResolvedValue("primeiro");
    vi.mocked(servico.obter).mockResolvedValue({ comprovantePendente: { id: "segundo" } } as never);
    await expect(servico.registrarComprovante(ID, { buffer: PDF, nomeOriginal: "pix.pdf" }, financeiroMembro)).rejects.toThrow(/comprovante mudou/);
    expect(armazenamento.excluir).not.toHaveBeenCalled();
  });

  it("o comprovante é de quem paga, e trocar o comprovante não apaga nada do armazenamento", async () => {
    const { servico, armazenamento, repositorio } = montar();
    repositorio.estado.mockResolvedValue({ etapa: "pagamento", canceladoEm: null, companyId: "plugga" });
    await expect(servico.registrarComprovante(ID, { buffer: PDF, nomeOriginal: "pix.pdf" }, compras)).rejects.toBeInstanceOf(AcessoNegado);
    repositorio.registrarComprovante.mockResolvedValue(ID);
    vi.mocked(servico.obter).mockResolvedValue({ comprovantePendente: { id: ID } } as never);
    await servico.registrarComprovante(ID, { buffer: PDF, nomeOriginal: "pix.pdf" }, financeiroMembro);
    await servico.registrarComprovante(ID, { buffer: PDF, nomeOriginal: "pix-corrigido.pdf" }, financeiroMembro);
    expect(armazenamento.enviar).toHaveBeenCalledTimes(2);
    expect(armazenamento.excluir).not.toHaveBeenCalled();
  });
});
