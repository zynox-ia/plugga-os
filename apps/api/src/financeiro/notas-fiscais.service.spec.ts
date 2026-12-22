import { Readable, Writable } from "node:stream";

import { baixarArquivosDasNotasSchema, criarNotaSchema, excluirNotaSchema, type CriarNota } from "@plugga/shared";
import { describe, expect, it, vi } from "vitest";

import { AcessoNegado, ArquivoRecusado, Conflito, LimiteExcedido, NaoEncontrado, RequisicaoInvalida, TipoNaoPermitido } from "../common/errors/dominio";
import type { AuthPrincipal } from "../core/auth/auth.types";
import type { ArmazenamentoDeDocumentos } from "../lead-documentos/armazenamento-de-documentos";
import { NotasFiscaisService } from "./notas-fiscais.service";
import type { PrismaNotasFiscaisRepository } from "./prisma-notas-fiscais.repository";

const CHAVE = "13261199999001000159550010000459011000459019";
const xml = (chave = CHAVE, numero = "45901", emitente = "99999001000159", serie = "1") =>
  `<?xml version="1.0"?><nfeProc xmlns="http://www.portalfiscal.inf.br/nfe"><NFe><infNFe Id="NFe${chave}"><ide><serie>${serie}</serie><nNF>${numero}</nNF></ide><emit><CNPJ>${emitente}</CNPJ></emit></infNFe></NFe></nfeProc>`;

const fiscal: AuthPrincipal = { id: "6f0c2a9e-3b1d-4f64-9a5e-1c2d3e4f5a6b", kind: "user", acesso: { plataforma: null, departamentos: [{ departamento: "financeiro", nivel: "membro", telas: ["financeiro.fiscal"] }] } };
const gerente: AuthPrincipal = { ...fiscal, acesso: { plataforma: null, departamentos: [{ departamento: "financeiro", nivel: "gerente", telas: ["financeiro.fiscal"] }] } };
const pagar: AuthPrincipal = { ...fiscal, acesso: { plataforma: null, departamentos: [{ departamento: "financeiro", nivel: "membro", telas: ["financeiro.pagar"] }] } };
const dados = (extra: Record<string, unknown> = {}): CriarNota => criarNotaSchema.parse({
  tipo: "entrada", empresa: "plugga", modelo: "nfe", numero: "45901", emitidaEm: "2026-11-20", valor: "100.00", contraparteId: "7f0c2a9e-3b1d-4f64-9a5e-1c2d3e4f5a6b", ...extra,
});

function montar(criar: () => Promise<void> = async () => undefined) {
  const repositorio = {
    criar: vi.fn(criar),
    obter: vi.fn(async () => ({ historico: [], empresa: "plugga" })),
    corrigir: vi.fn(async () => undefined),
    trocarArquivo: vi.fn(async () => undefined),
    excluir: vi.fn(async () => undefined),
    arquivosParaZip: vi.fn(async (): Promise<unknown[]> => []),
    cnpjDaEmpresa: vi.fn(async () => "99999001000159"),
    arquivoEstaNaNota: vi.fn(async () => false),
  };
  const armazenamento = {
    enviar: vi.fn(async () => undefined),
    excluir: vi.fn(async () => undefined),
    ler: vi.fn(async (chave: string) => ({ objeto: { corpo: Readable.from([Buffer.from(`conteudo de ${chave}`)]) }, cliente: { destroy: vi.fn() } })),
  };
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
    expect(chave).toMatch(/^financeiro\/notas-fiscais\/plugga\/[0-9a-f-]{36}\/[0-9a-f-]{36}-DANFE_1287_final_\.pdf$/);
    expect(tipo).toBe("application/pdf");
    const [id, , arquivo] = repositorio.criar.mock.calls[0] as unknown as [string, unknown, { chave: string; nome: string; tipo: string; tamanho: number }];
    expect(chave).toContain(id);
    expect(arquivo).toMatchObject({ chave, nome: "../DANFE 1287 (final).pdf", tipo: "application/pdf", tamanho: 10 });
  });

  it("a chave do objeto leva a empresa da nota", async () => {
    const { armazenamento, registrar } = montar();
    await registrar(dados({ empresa: "waze" }), { buffer: Buffer.from("%PDF-1.7\nx"), nomeOriginal: "n.pdf" });
    expect((armazenamento.enviar.mock.calls as unknown as string[][])[0]![0]).toMatch(/^financeiro\/notas-fiscais\/waze\//);
  });

  it("XML de NF-e com chave ou número diferentes é recusado antes de ir ao armazenamento", async () => {
    const { armazenamento, repositorio, registrar } = montar();
    await expect(registrar(dados({ chaveDeAcesso: CHAVE }), { buffer: Buffer.from(xml(CHAVE, "7")), nomeOriginal: "n.xml" })).rejects.toBeInstanceOf(ArquivoRecusado);
    expect(armazenamento.enviar).not.toHaveBeenCalled();
    expect(repositorio.criar).not.toHaveBeenCalled();
  });

  it("o XML que se declara NF-e e não dá para ler é recusado, e o de 2 MB ou mais nem é guardado", async () => {
    const { armazenamento, repositorio, registrar } = montar();
    await expect(registrar(dados(), { buffer: Buffer.from(xml().slice(0, 150)), nomeOriginal: "n.xml" })).rejects.toBeInstanceOf(ArquivoRecusado);
    await expect(registrar(dados(), { buffer: Buffer.from(xml() + " ".repeat(2 * 1024 * 1024)), nomeOriginal: "n.xml" })).rejects.toBeInstanceOf(LimiteExcedido);
    expect(armazenamento.enviar).not.toHaveBeenCalled();
    expect(repositorio.criar).not.toHaveBeenCalled();
  });

  it("o XML de outro tipo (NFS-e municipal) é guardado sem identidade e com aviso no histórico", async () => {
    const { repositorio, registrar } = montar();
    await registrar(dados(), { buffer: Buffer.from('<?xml version="1.0"?><CompNfse><Numero>7</Numero></CompNfse>'), nomeOriginal: "n.xml" });
    const [, , arquivo, avisos] = (repositorio.criar.mock.calls as unknown as unknown[][])[0]! as [string, unknown, { identidade: unknown }, string[]];
    expect(arquivo.identidade).toBeNull();
    expect(avisos).toEqual(["O XML não é de NF-e: não foi conferido com o número, a série e a chave informados."]);
  });

  it("o XML de NF-e sem série é recusado no registro e na correção com arquivo", async () => {
    const { armazenamento, registrar, service } = montar();
    const semSerie = Buffer.from(xml().replace("<serie>1</serie>", ""));
    await expect(registrar(dados(), { buffer: semSerie, nomeOriginal: "n.xml" })).rejects.toBeInstanceOf(ArquivoRecusado);
    await expect(service.corrigir("7f0c2a9e-3b1d-4f64-9a5e-1c2d3e4f5a6b", { motivo: "Número errado.", numero: "45901" } as never, { buffer: semSerie, nomeOriginal: "n.xml" }, gerente)).rejects.toBeInstanceOf(ArquivoRecusado);
    expect(armazenamento.enviar).not.toHaveBeenCalled();
  });

  it("a série do XML diferente da informada é recusada", async () => {
    const { registrar } = montar();
    await expect(registrar(dados({ serie: "2" }), { buffer: Buffer.from(xml()), nomeOriginal: "n.xml" })).rejects.toBeInstanceOf(ArquivoRecusado);
  });

  it("o XML de NF-e guarda a identidade que leu (número, série e chave)", async () => {
    const { repositorio, registrar } = montar();
    await registrar(dados({ serie: "1", chaveDeAcesso: CHAVE }), { buffer: Buffer.from(xml()), nomeOriginal: "n.xml" });
    const arquivo = (repositorio.criar.mock.calls as unknown as unknown[][])[0]![2] as { identidade: unknown };
    expect(arquivo.identidade).toEqual({ numero: "45901", serie: "1", chave: CHAVE });
  });

  it("o CNPJ do XML que não é o da empresa vira aviso no histórico, não recusa", async () => {
    const { repositorio, registrar } = montar();
    await registrar(dados(), { buffer: Buffer.from(xml(CHAVE, "45901", "99999002000101")), nomeOriginal: "n.xml" });
    const avisos = (repositorio.criar.mock.calls as unknown as unknown[][])[0]![3];
    expect(avisos).toEqual(["O CNPJ do emitente do XML não é o da empresa da nota."]);
  });

  it("se a gravação falha, o arquivo recém-enviado sai do armazenamento", async () => {
    const { armazenamento, registrar } = montar(async () => { throw new Conflito("Já existe."); });
    await expect(registrar(dados(), { buffer: Buffer.from("%PDF-1.7\nx"), nomeOriginal: "n.pdf" })).rejects.toBeInstanceOf(Conflito);
    const chave = (armazenamento.enviar.mock.calls as unknown as string[][])[0]![0];
    expect(armazenamento.excluir).toHaveBeenCalledWith(chave);
  });

  it("COMMIT ambíguo no registro nunca apaga o arquivo, qualquer que seja a releitura", async () => {
    const { armazenamento, repositorio, registrar } = montar(async () => { throw new Error("Connection terminated"); });
    const releitura = (repositorio as unknown as { arquivoEstaNaNota: ReturnType<typeof vi.fn> }).arquivoEstaNaNota;
    for (const resultado of [true, false]) {
      releitura.mockResolvedValueOnce(resultado);
      await expect(registrar(dados(), { buffer: Buffer.from("%PDF-1.7\nx"), nomeOriginal: "n.pdf" })).rejects.toThrow("Connection");
    }
    releitura.mockRejectedValueOnce(new Error("fora do ar"));
    await expect(registrar(dados(), { buffer: Buffer.from("%PDF-1.7\nx"), nomeOriginal: "n.pdf" })).rejects.toThrow("Connection");
    expect(armazenamento.excluir).not.toHaveBeenCalled();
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

  it("trocar o arquivo entrega ao repositório a conferência, que só aceita o XML da nota como ela está no lock", async () => {
    const { repositorio, service } = montar();
    await service.trocarArquivo("7f0c2a9e-3b1d-4f64-9a5e-1c2d3e4f5a6b", { buffer: Buffer.from(xml()), nomeOriginal: "n.xml" }, gerente).catch((e: unknown) => { if (!(e instanceof Error && e.name === "ZodError")) throw e; });
    const troca = (repositorio.trocarArquivo.mock.calls as unknown as unknown[][])[0]![1] as { conferir: (n: { numero: string; serie: string | null; chaveDeAcesso: string | null }) => void; arquivo: { chave: string } };
    expect(() => troca.conferir({ numero: "45901", serie: "1", chaveDeAcesso: CHAVE })).not.toThrow();
    expect(() => troca.conferir({ numero: "99999", serie: "1", chaveDeAcesso: CHAVE })).toThrow(ArquivoRecusado);
    expect(troca.arquivo.chave).toMatch(/^financeiro\/notas-fiscais\/plugga\//);
  });

  it("corrigir sem arquivo não envia nada; com arquivo, o envia e o descarta se a correção falha", async () => {
    const { armazenamento, repositorio, service } = montar();
    const dadosDaCorrecao = { motivo: "Valor errado.", valor: "10.00" } as never;
    await service.corrigir("7f0c2a9e-3b1d-4f64-9a5e-1c2d3e4f5a6b", dadosDaCorrecao, undefined, gerente).catch(() => undefined);
    expect(armazenamento.enviar).not.toHaveBeenCalled();
    expect((repositorio.corrigir.mock.calls as unknown as unknown[][])[0]![5]).toBeUndefined();
    repositorio.corrigir.mockRejectedValueOnce(new Conflito("Já existe."));
    await expect(service.corrigir("7f0c2a9e-3b1d-4f64-9a5e-1c2d3e4f5a6b", dadosDaCorrecao, { buffer: Buffer.from("%PDF-1.7\nx"), nomeOriginal: "n.pdf" }, gerente)).rejects.toBeInstanceOf(Conflito);
    expect(armazenamento.excluir).toHaveBeenCalledOnce();
  });

  it("corrigir e trocar o arquivo são da gerência: sem ela, nada é enviado", async () => {
    const { armazenamento, service } = montar();
    await expect(service.corrigir("7f0c2a9e-3b1d-4f64-9a5e-1c2d3e4f5a6b", { motivo: "x", valor: "1.00" } as never, { buffer: Buffer.from("%PDF-1.7\nx"), nomeOriginal: "n.pdf" }, fiscal)).rejects.toBeInstanceOf(AcessoNegado);
    await expect(service.trocarArquivo("7f0c2a9e-3b1d-4f64-9a5e-1c2d3e4f5a6b", { buffer: Buffer.from("%PDF-1.7\nx"), nomeOriginal: "n.pdf" }, fiscal)).rejects.toBeInstanceOf(AcessoNegado);
    expect(armazenamento.enviar).not.toHaveBeenCalled();
  });

  it("corrigir com arquivo: o XML de NF-e leva a identidade e a conferência; o PDF e o XML de outro tipo vão sem identidade, para o repositório decidir", async () => {
    const { repositorio, service } = montar();
    const id = "7f0c2a9e-3b1d-4f64-9a5e-1c2d3e4f5a6b";
    const corrigirCom = async (conteudo: string) => {
      repositorio.corrigir.mockClear();
      await service.corrigir(id, { motivo: "Número errado.", numero: "45901" } as never, { buffer: Buffer.from(conteudo), nomeOriginal: "arquivo" }, gerente).catch((e: unknown) => { if (!(e instanceof Error && e.name === "ZodError")) throw e; });
      return (repositorio.corrigir.mock.calls as unknown as unknown[][])[0]![5] as { arquivo: { identidade: unknown; tipo: string }; conferir: (n: { numero: string; serie: string | null; chaveDeAcesso: string | null }) => void };
    };
    const nfe = await corrigirCom(xml());
    expect(nfe.arquivo.identidade).toEqual({ numero: "45901", serie: "1", chave: CHAVE });
    expect(() => nfe.conferir({ numero: "45901", serie: "1", chaveDeAcesso: CHAVE })).not.toThrow();
    expect(() => nfe.conferir({ numero: "45902", serie: "1", chaveDeAcesso: CHAVE })).toThrow(ArquivoRecusado);
    const pdfTroca = await corrigirCom("%PDF-1.7\nx");
    expect(pdfTroca.arquivo).toMatchObject({ tipo: "application/pdf", identidade: null });
    const outro = await corrigirCom('<?xml version="1.0"?><CompNfse><Numero>7</Numero></CompNfse>');
    expect(outro.arquivo).toMatchObject({ tipo: "application/xml", identidade: null });
  });
});

describe("excluir a nota sem motivo (Figma 05H)", () => {
  const ID = "7f0c2a9e-3b1d-4f64-9a5e-1c2d3e4f5a6b";

  it("o corpo vazio é aceito e o motivo vira o texto padrão; o motivo digitado vale, sem espaços nas pontas", async () => {
    const { repositorio, service } = montar();
    await service.excluir(ID, excluirNotaSchema.parse({}), gerente);
    await service.excluir(ID, excluirNotaSchema.parse({ motivo: "  Nota de outro cliente. " }), gerente);
    const motivos = (repositorio.excluir.mock.calls as unknown as unknown[][]).map((c) => c[1]);
    expect(motivos).toEqual(["Registrada por engano.", "Nota de outro cliente."]);
  });

  it("o motivo em branco é recusado pelo contrato (some o campo, não vira texto vazio)", () => {
    expect(excluirNotaSchema.safeParse({ motivo: "   " }).success).toBe(false);
  });
});

describe("o .zip dos arquivos das notas escolhidas", () => {
  const A = "7f0c2a9e-3b1d-4f64-9a5e-1c2d3e4f5a6b";
  const B = "8f0c2a9e-3b1d-4f64-9a5e-1c2d3e4f5a6b";
  const item = (nomeNoZip: string, chave: string, tamanho = 10) => ({ chave, nome: "original.pdf", tamanho, tipo: "application/pdf", nomeNoZip, data: new Date("2026-11-20T04:00:00Z") });
  const juntar = async (zip: { escrever: (d: Writable) => Promise<void> }) => {
    const pedacos: Buffer[] = [];
    await zip.escrever(new Writable({ write(c, _e, cb) { pedacos.push(Buffer.from(c)); cb(); } }));
    return Buffer.concat(pedacos);
  };

  it("pede ao repositório os ids sem repetição, o formato e o papel de quem baixa, e monta o .zip com os nomes e o conteúdo de cada arquivo", async () => {
    const { repositorio, armazenamento, service } = montar();
    repositorio.arquivosParaZip.mockResolvedValueOnce([item("2026-11-20 · NF nº 1 · Cliente.pdf", "k1"), item("2026-11-21 · NF nº 2 · Cliente.pdf", "k2")]);
    const zip = await service.prepararZipDosArquivos(baixarArquivosDasNotasSchema.parse({ ids: [A, A, B], formato: "pdf" }), fiscal);
    const chamada = repositorio.arquivosParaZip.mock.calls[0] as unknown as [string[], string, { entradas: boolean; saidas: boolean }];
    expect(chamada[0]).toEqual([A, B]);
    expect(chamada[1]).toBe("pdf");
    expect(chamada[2]).toMatchObject({ entradas: true, saidas: true });
    expect(zip.arquivos).toBe(2);
    // Nada é lido do armazenamento até o .zip ser escrito.
    expect(armazenamento.ler).not.toHaveBeenCalled();
    const bytes = await juntar(zip);
    expect(bytes.subarray(0, 4).toString("hex")).toBe("504b0304");
    expect(bytes.includes(Buffer.from("2026-11-20 · NF nº 1 · Cliente.pdf"))).toBe(true);
    expect(bytes.includes(Buffer.from("conteudo de k1"))).toBe(true);
    expect(bytes.includes(Buffer.from("conteudo de k2"))).toBe(true);
    expect(armazenamento.ler.mock.calls.map((c) => c[0])).toEqual(["k1", "k2"]);
  });

  it("o formato padrão é todos", () => {
    expect(baixarArquivosDasNotasSchema.parse({ ids: [A] }).formato).toBe("todos");
  });

  it("sem nenhum arquivo que sirva, é 404 com a mensagem do formato pedido, e nada é lido do armazenamento", async () => {
    const { armazenamento, service } = montar();
    await expect(service.prepararZipDosArquivos(baixarArquivosDasNotasSchema.parse({ ids: [A] }), fiscal)).rejects.toThrow(new NaoEncontrado("Nenhuma das notas escolhidas tem arquivo para baixar."));
    await expect(service.prepararZipDosArquivos(baixarArquivosDasNotasSchema.parse({ ids: [A], formato: "xml" }), fiscal)).rejects.toThrow("tem arquivo XML para baixar");
    await expect(service.prepararZipDosArquivos(baixarArquivosDasNotasSchema.parse({ ids: [A], formato: "pdf" }), fiscal)).rejects.toThrow("tem arquivo PDF para baixar");
    expect(armazenamento.ler).not.toHaveBeenCalled();
  });

  it("o corpo passa de 200 ids ou vem sem ids: o contrato recusa", () => {
    expect(baixarArquivosDasNotasSchema.safeParse({ ids: [] }).success).toBe(false);
    expect(baixarArquivosDasNotasSchema.safeParse({ ids: Array.from({ length: 201 }, (_, i) => `${String(i).padStart(8, "0")}-3b1d-4f64-9a5e-1c2d3e4f5a6b`) }).success).toBe(false);
  });

  it("os arquivos que passam de 4 GiB juntos são recusados antes de abrir a resposta", async () => {
    const { repositorio, service } = montar();
    repositorio.arquivosParaZip.mockResolvedValueOnce([item("a.pdf", "k1", 0x80000000), item("b.pdf", "k2", 0x80000000)]);
    await expect(service.prepararZipDosArquivos(baixarArquivosDasNotasSchema.parse({ ids: [A, B] }), fiscal)).rejects.toBeInstanceOf(RequisicaoInvalida);
  });
});
