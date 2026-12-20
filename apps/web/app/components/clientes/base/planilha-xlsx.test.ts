import assert from "node:assert/strict";
import { test } from "node:test";
import { crc32 } from "node:zlib";

import { bytesDaPlanilha } from "./planilha-xlsx.ts";

/** Lê o diretório central de um ZIP sem compressão e devolve cada parte já conferida contra o CRC gravado. */
function lerPacote(bytes: Uint8Array): Map<string, string> {
  const visao = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const fim = bytes.byteLength - 22;
  assert.equal(visao.getUint32(fim, true), 0x06054b50, "fim do diretório central");
  const total = visao.getUint16(fim + 10, true);
  let posicao = visao.getUint32(fim + 16, true);
  const partes = new Map<string, string>();
  for (let i = 0; i < total; i += 1) {
    assert.equal(visao.getUint32(posicao, true), 0x02014b50);
    const crc = visao.getUint32(posicao + 16, true);
    const tamanho = visao.getUint32(posicao + 24, true);
    const tamanhoDoNome = visao.getUint16(posicao + 28, true);
    const deslocamento = visao.getUint32(posicao + 42, true);
    const nome = new TextDecoder().decode(bytes.subarray(posicao + 46, posicao + 46 + tamanhoDoNome));
    assert.equal(visao.getUint32(deslocamento, true), 0x04034b50);
    const inicio = deslocamento + 30 + visao.getUint16(deslocamento + 26, true);
    const conteudo = bytes.subarray(inicio, inicio + tamanho);
    assert.equal(crc32(conteudo), crc, `crc de ${nome}`);
    partes.set(nome, new TextDecoder().decode(conteudo));
    posicao += 46 + tamanhoDoNome;
  }
  return partes;
}

test("gera um pacote com as partes do xlsx e uma aba por tabela", () => {
  const partes = lerPacote(bytesDaPlanilha([
    { nome: "Dados cadastrais", linhas: [["Campo", "Valor"], ["Razão social", "Solaris & Cia <ltda>"]] },
    { nome: "Contratos/financeiro: [x]", linhas: [["a", "", "c"]] },
  ]));
  assert.deepEqual([...partes.keys()], ["[Content_Types].xml", "_rels/.rels", "xl/workbook.xml", "xl/_rels/workbook.xml.rels", "xl/worksheets/sheet1.xml", "xl/worksheets/sheet2.xml"]);
  assert.match(partes.get("xl/workbook.xml") ?? "", /<sheet name="Dados cadastrais" sheetId="1" r:id="rId1"\/>/);
  assert.match(partes.get("xl/workbook.xml") ?? "", /<sheet name="Contratos financeiro {3}x" sheetId="2"/);
  const primeira = partes.get("xl/worksheets/sheet1.xml") ?? "";
  assert.match(primeira, /<c r="A2" t="inlineStr"><is><t xml:space="preserve">Razão social<\/t><\/is><\/c>/);
  assert.match(primeira, /Solaris &amp; Cia &lt;ltda&gt;/);
  const segunda = partes.get("xl/worksheets/sheet2.xml") ?? "";
  assert.ok(!segunda.includes('r="B1"'), "célula vazia não é gravada");
  assert.match(segunda, /r="C1"/);
});

test("sem abas, grava uma aba vazia para o Excel abrir o arquivo", () => {
  const partes = lerPacote(bytesDaPlanilha([]));
  assert.match(partes.get("xl/workbook.xml") ?? "", /<sheet name="Dados"/);
});
