import { Readable, Writable } from "node:stream";

import { describe, expect, it } from "vitest";

import { conferirPlanilha, lerPlanilha, modeloDaPlanilha } from "./planilha-de-categorias";
import { escreverZip } from "./zip-armazenado";

const csv = (...linhas: string[]) => Buffer.from(linhas.join("\r\n"), "utf8");
const CABECALHO = "Código;Nome;Grupo;Tipo;Natureza";
const PLANO = { codigos: new Set(["2.01.01"]), grupos: [{ codigo: "2.01", nome: "Materiais", tipo: "despesa" as const }] };

async function xlsx(partes: Record<string, string>): Promise<Buffer> {
  const pedacos: Buffer[] = [];
  const destino = new Writable({ write(d: Buffer, _c, pronto) { pedacos.push(d); pronto(); } });
  await escreverZip(destino, Object.entries(partes).map(([nome, corpo]) => ({ nome, data: new Date(), abrir: async () => Readable.from([Buffer.from(corpo)]) })));
  return Buffer.concat(pedacos);
}

describe("leitura da planilha de categorias", () => {
  it("lê CSV com BOM, aspas, vírgula como separador e colunas fora de ordem", () => {
    const arquivo = Buffer.from("\ufeffNome,Código,Tipo,Grupo\n\"Cabos, conectores\",2.01.02,Despesa,Materiais\n\n", "utf8");
    expect(lerPlanilha(arquivo)).toEqual([{ linha: 2, codigo: "2.01.02", nome: "Cabos, conectores", grupo: "Materiais", tipo: "Despesa", natureza: "" }]);
  });

  it("lê o CSV do Excel em Windows-1252", () => {
    expect(lerPlanilha(Buffer.from(`${CABECALHO}\n2.01.02;Manutenção;Materiais;Despesa;Serviço`, "latin1"))[0]).toMatchObject({ nome: "Manutenção", natureza: "Serviço" });
  });

  it("lê XLSX com texto compartilhado e inline, e a fórmula entra como texto, sem o resultado", async () => {
    const arquivo = await xlsx({
      "xl/workbook.xml": '<workbook><sheets><sheet name="A" sheetId="1" r:id="rId7"/></sheets></workbook>',
      "xl/_rels/workbook.xml.rels": '<Relationships><Relationship Id="rId7" Target="worksheets/plan.xml"/></Relationships>',
      "xl/sharedStrings.xml": "<sst><si><t>Código</t></si><si><t>Nome</t></si><si><t>Grupo</t></si><si><r><t>Ti</t></r><r><t>po</t></r></si></sst>",
      "xl/worksheets/plan.xml": '<worksheet><sheetData><row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1" t="s"><v>1</v></c><c r="C1" t="s"><v>2</v></c><c r="D1" t="s"><v>3</v></c></row>'
        + '<row r="3"><c r="A3" t="inlineStr"><is><t>2.01.02</t></is></c><c r="B3" t="str"><f>HYPERLINK("x";"y")</f><v>y</v></c><c r="D3" t="inlineStr"><is><t>Despesa &amp; cia</t></is></c></row></sheetData></worksheet>',
    });
    expect(lerPlanilha(arquivo)).toEqual([{ linha: 3, codigo: "2.01.02", nome: '=HYPERLINK("x";"y")', grupo: "", tipo: "Despesa & cia", natureza: "" }]);
  });

  it("o modelo para baixar só tem o cabeçalho, sem categoria pronta", async () => {
    await expect(async () => lerPlanilha(await modeloDaPlanilha())).rejects.toThrow("nenhuma linha depois do cabeçalho");
  });

  it("recusa arquivo sem as colunas, binário qualquer e mais linhas que o limite", () => {
    expect(() => lerPlanilha(csv("Nome;Tipo", "a;b"))).toThrow("Use o modelo");
    expect(() => lerPlanilha(Buffer.from([0x25, 0x50, 0x44, 0x46, 0, 1, 2]))).toThrow();
    expect(() => lerPlanilha(Buffer.from([0x50, 0x4b, 3, 4, 0, 0]))).toThrow("XLSX válido");
    expect(() => lerPlanilha(csv(CABECALHO, ...Array.from({ length: 1001 }, () => "2.01.02;a;b;c;")))).toThrow("passa de 1000 linhas");
  });
});

describe("conferência da planilha de categorias", () => {
  const conferir = (...linhas: string[]) => conferirPlanilha(lerPlanilha(csv(CABECALHO, ...linhas)), PLANO);

  it("separa novas, já existentes e com erro, e marca o grupo novo", () => {
    const linhas = conferir("2.01.01;Repetida;Materiais;Despesa;", "2.01.02;Ferramentas;materiais;Despesa;", "2.07.01;Combustível;Veículos;Despesa;", "2.06;Manutenção;x;Despesa;");
    expect(linhas.map((l) => [l.situacao, l.grupo, l.grupoNovo, l.problema])).toEqual([
      ["existe", "Materiais", false, undefined], ["nova", "Materiais", false, undefined], ["nova", "Veículos", true, undefined], ["erro", "x", false, "Código incompleto"],
    ]);
    expect(linhas[1]!.dados).toMatchObject({ natureza: "outros", grupoNome: "Materiais" });
  });

  it("recusa grupo com outro nome ou tipo, código repetido e campos inválidos", () => {
    const linhas = conferir(
      "2.01.03;A nova;Outro;Despesa;", "2.01.04;A nova;Materiais;Receita;", "2.08.01;Um;Frota;Despesa;", "2.08.02;Dois;Carros;Despesa;",
      "2.08.01;Um;Frota;Despesa;", "2.09.01;;Frota;Despesa;", "2.09.02;Nome;Frota;Gasto;", "2.09.03;Nome;Frota;Despesa;Voador",
    );
    expect(linhas.map((l) => l.problema)).toEqual([
      'O grupo 2.01 já se chama "Materiais"', "O grupo 2.01 é de despesas", undefined, 'O grupo 2.08 já se chama "Frota"',
      "Código repetido na planilha", "Informe o nome da categoria", "Tipo deve ser Despesa ou Receita", "Natureza desconhecida",
    ]);
  });
});
