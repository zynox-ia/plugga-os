import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  ARQUIVO_DA_NOTA_MAX_BYTES,
  cancelarNotaSchema,
  chaveDeAcessoSchema,
  criarNotaSchema,
  editarNotaCorpoSchema,
  editarNotaSchema,
  excluirNotaSchema,
  formatoDoArquivoDaNota,
  listarNotasQuerySchema,
  numeroDaNotaSchema,
  registrarNotaCorpoSchema,
  serieDaNotaSchema,
} from "../dist/notas-fiscais.js";

const ID = "6f0c2a9e-3b1d-4f64-9a5e-1c2d3e4f5a6b";
const CHAVE = "13261100000000000191550010000459011000459019";
const nota = (extra: Record<string, unknown> = {}) => ({
  tipo: "saida", empresa: "waze", modelo: "nfe", numero: "45901", emitidaEm: "2026-11-20", valor: "8432.17", contraparteId: ID, ...extra,
});

describe("número, série e chave da nota (PLU-361)", () => {
  it("o número aceita algarismos, pontos e espaços e sai sem zeros à esquerda", () => {
    assert.equal(numeroDaNotaSchema.parse("000.001.287"), "1287");
    assert.equal(numeroDaNotaSchema.parse(" 45 901 "), "45901");
  });
  it("o número recusa letras, zero, vazio e mais de 9 algarismos, com a mensagem da tela", () => {
    const msg = (v: string) => numeroDaNotaSchema.safeParse(v).error?.issues[0]?.message;
    assert.equal(msg("12A"), "Use só algarismos no número, como 1287.");
    assert.equal(msg("0"), "O número da nota começa em 1.");
    assert.equal(msg(""), "Informe o número da nota.");
    assert.equal(msg("1234567890"), "O número da nota tem até 9 algarismos.");
  });
  it("a série vai de 1 a 5 letras ou algarismos, em maiúsculas, e sem zeros à esquerda quando é número", () => {
    assert.equal(serieDaNotaSchema.parse("001"), "1");
    assert.equal(serieDaNotaSchema.parse("0"), "0");
    assert.equal(serieDaNotaSchema.parse(" a1 "), "A1");
    assert.equal(serieDaNotaSchema.safeParse("ABCDEF").success, false);
    assert.equal(serieDaNotaSchema.safeParse("a-1").success, false);
  });
  it("a chave de acesso tem 44 algarismos; espaços e pontos são ignorados", () => {
    assert.equal(chaveDeAcessoSchema.parse(CHAVE), CHAVE);
    assert.equal(chaveDeAcessoSchema.parse(`${CHAVE.slice(0, 4)} ${CHAVE.slice(4)}`), CHAVE);
    assert.equal(chaveDeAcessoSchema.safeParse(CHAVE.slice(1)).success, false);
    assert.equal(chaveDeAcessoSchema.safeParse(`${CHAVE.slice(1)}x`).success, false);
  });
});

describe("registrar a nota (PLU-361)", () => {
  it("aceita o mínimo e põe o resto como ausente", () => {
    const dados = criarNotaSchema.parse(nota());
    assert.equal(dados.serie, undefined);
    assert.equal(dados.lancamentoId, undefined);
    assert.equal(dados.numero, "45901");
  });
  it("aceita série, chave e lançamento, e o lançamento pode vir nulo", () => {
    const dados = criarNotaSchema.parse(nota({ serie: "001", chaveDeAcesso: CHAVE, lancamentoId: ID }));
    assert.deepEqual([dados.serie, dados.chaveDeAcesso, dados.lancamentoId], ["1", CHAVE, ID]);
    assert.equal(criarNotaSchema.parse(nota({ lancamentoId: null })).lancamentoId, null);
  });
  it("modelo, tipo e empresa são os conhecidos", () => {
    for (const ruim of [{ modelo: "cupom" }, { tipo: "transferencia" }, { empresa: "outra" }]) assert.equal(criarNotaSchema.safeParse(nota(ruim)).success, false);
    for (const modelo of ["nfe", "nfse", "outra"]) assert.equal(criarNotaSchema.safeParse(nota({ modelo })).success, true);
  });
  it("valor positivo com até duas casas, e a data é um dia do calendário", () => {
    for (const valor of ["0", "0.00", "-1.00", "1,5", "1.234", "", "1000000000000.00"]) assert.equal(criarNotaSchema.safeParse(nota({ valor })).success, false, valor);
    for (const emitidaEm of ["20/11/2026", "2026-02-30", "2026-11-20T10:00:00Z"]) assert.equal(criarNotaSchema.safeParse(nota({ emitidaEm })).success, false, emitidaEm);
  });
  it("não aceita campo desconhecido: quem registra e o estado não vêm do cliente", () => {
    assert.equal(criarNotaSchema.safeParse(nota({ registradaPorId: ID })).success, false);
    assert.equal(criarNotaSchema.safeParse(nota({ estado: "viva" })).success, false);
  });
});

describe("o corpo multipart do registro (PLU-361)", () => {
  it("`dados` é o JSON da nota em texto, e sai já validado e normalizado", () => {
    const corpo = registrarNotaCorpoSchema.parse({ dados: JSON.stringify(nota({ numero: "000.045.901", serie: "001" })) });
    assert.deepEqual([corpo.dados.numero, corpo.dados.serie], ["45901", "1"]);
  });
  it("JSON quebrado, nota inválida ou campo a mais não passam", () => {
    assert.equal(registrarNotaCorpoSchema.safeParse({ dados: "{quebrado" }).success, false);
    assert.equal(registrarNotaCorpoSchema.safeParse({ dados: JSON.stringify(nota({ valor: "0" })) }).success, false);
    assert.equal(registrarNotaCorpoSchema.safeParse({ dados: JSON.stringify(nota()), extra: 1 }).success, false);
    assert.equal(registrarNotaCorpoSchema.safeParse({}).success, false);
  });
});

describe("o corpo multipart da correção (PLU-361)", () => {
  it("`dados` é o JSON da correção em texto, com o motivo", () => {
    const corpo = editarNotaCorpoSchema.parse({ dados: JSON.stringify({ motivo: "Número errado.", numero: "000.12" }) });
    assert.deepEqual([corpo.dados.motivo, corpo.dados.numero], ["Número errado.", "12"]);
  });
  it("sem motivo, sem campo, JSON quebrado ou campo a mais não passam", () => {
    for (const dados of ['{"numero":"1"}', '{"motivo":"x"}', "{quebrado", '{"motivo":"x","empresa":"waze"}']) assert.equal(editarNotaCorpoSchema.safeParse({ dados }).success, false, dados);
  });
});

describe("corrigir, cancelar e excluir (PLU-361)", () => {
  it("corrigir pede o motivo e ao menos um campo; tipo e empresa não mudam", () => {
    assert.equal(editarNotaSchema.safeParse({ valor: "10.00" }).success, false, "sem motivo");
    assert.equal(editarNotaSchema.safeParse({ motivo: "Valor digitado errado." }).success, false, "sem campo");
    assert.equal(editarNotaSchema.safeParse({ motivo: "Valor digitado errado.", valor: "10.00" }).success, true);
    assert.equal(editarNotaSchema.safeParse({ motivo: "x", empresa: "plugga" }).success, false);
    assert.equal(editarNotaSchema.safeParse({ motivo: "x", tipo: "entrada" }).success, false);
  });
  it("corrigir pode soltar o vínculo (nulo), a série e a chave", () => {
    const dados = editarNotaSchema.parse({ motivo: "Vínculo errado.", lancamentoId: null, serie: null, chaveDeAcesso: null });
    assert.deepEqual([dados.lancamentoId, dados.serie, dados.chaveDeAcesso], [null, null, null]);
  });
  it("cancelar pede o motivo e excluir o aceita sem ele; os dois limitam a 500 caracteres", () => {
    assert.equal(cancelarNotaSchema.safeParse({}).success, false);
    assert.equal(excluirNotaSchema.safeParse({}).success, true);
    for (const schema of [cancelarNotaSchema, excluirNotaSchema]) {
      assert.equal(schema.safeParse({ motivo: "   " }).success, false);
      assert.equal(schema.safeParse({ motivo: "a".repeat(501) }).success, false);
      assert.equal(schema.parse({ motivo: "  Emitida por engano.  " }).motivo, "Emitida por engano.");
    }
  });
});

describe("a lista das notas (PLU-361)", () => {
  it("o lado é obrigatório e o limite tem padrão", () => {
    assert.equal(listarNotasQuerySchema.safeParse({}).success, false);
    const q = listarNotasQuerySchema.parse({ lado: "entrada" });
    assert.equal(q.limite, 200);
    assert.equal(q.deslocamento, 0);
  });
  it("de e até vão juntos ou sozinhos, e de não passa de até", () => {
    assert.equal(listarNotasQuerySchema.safeParse({ lado: "saida", de: "2026-11-02", ate: "2026-11-01" }).success, false);
    assert.equal(listarNotasQuerySchema.safeParse({ lado: "saida", de: "2026-11-01", ate: "2026-11-01" }).success, true);
    assert.equal(listarNotasQuerySchema.safeParse({ lado: "saida", de: "2026-11-01" }).success, true);
  });
  it("os números chegam como texto na query e viram inteiros; o limite tem teto", () => {
    assert.equal(listarNotasQuerySchema.parse({ lado: "entrada", limite: "50", deslocamento: "100" }).limite, 50);
    assert.equal(listarNotasQuerySchema.safeParse({ lado: "entrada", limite: "5000" }).success, false);
  });
  it("a busca é aparada e tem teto", () => {
    assert.equal(listarNotasQuerySchema.parse({ lado: "entrada", busca: "  1287 " }).busca, "1287");
    assert.equal(listarNotasQuerySchema.safeParse({ lado: "entrada", busca: "a".repeat(101) }).success, false);
  });
});

describe("o arquivo da nota, pelo conteúdo (PLU-361)", () => {
  const bytes = (texto: string) => new TextEncoder().encode(texto);
  it("PDF começa com %PDF-; XML, depois do BOM e de espaços, com <?xml ou com uma tag", () => {
    assert.equal(formatoDoArquivoDaNota(bytes("%PDF-1.7\n")), "pdf");
    assert.equal(formatoDoArquivoDaNota(bytes('<?xml version="1.0"?><a/>')), "xml");
    assert.equal(formatoDoArquivoDaNota(bytes("  \n<nfeProc/>")), "xml");
    assert.equal(formatoDoArquivoDaNota(new Uint8Array([0xef, 0xbb, 0xbf, ...bytes("<NFe/>")])), "xml");
  });
  it("o XML pode começar por comentário, instrução de processamento, BOM e espaços, por longos que sejam: quem decide é o leitor", () => {
    assert.equal(formatoDoArquivoDaNota(bytes("<!-- gerado pelo emissor -->\n<NFe/>")), "xml");
    assert.equal(formatoDoArquivoDaNota(bytes('<?xml-stylesheet href="a.xsl"?><NFe/>')), "xml");
    assert.equal(formatoDoArquivoDaNota(new Uint8Array([0xef, 0xbb, 0xbf, ...bytes("<!-- c --><NFe/>")])), "xml");
    assert.equal(formatoDoArquivoDaNota(bytes(" ".repeat(500) + "<?xml version=\"1.0\"?><NFe/>")), "xml");
    assert.equal(formatoDoArquivoDaNota(bytes("\n\r\t" + " ".repeat(200) + "%PDF-1.7")), null, "o PDF começa no primeiro byte (depois do BOM)");
  });
  it("o que não é nenhum dos dois vira nulo, qualquer que fosse o nome", () => {
    assert.equal(formatoDoArquivoDaNota(bytes("MZ\u0090\u0000")), null);
    assert.equal(formatoDoArquivoDaNota(bytes("<!DOCTYPE html>")), null);
    assert.equal(formatoDoArquivoDaNota(bytes("texto solto")), null);
    assert.equal(formatoDoArquivoDaNota(new Uint8Array()), null);
  });
  it("o teto do arquivo é de 25 MB", () => {
    assert.equal(ARQUIVO_DA_NOTA_MAX_BYTES, 25 * 1024 * 1024);
  });
});
