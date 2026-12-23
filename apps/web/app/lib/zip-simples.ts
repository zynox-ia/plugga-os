/**
 * Um zip sem compressão (método "armazenado"), montado no navegador: serve para juntar arquivos que já vêm prontos (PDF, CSV) num só download.
 * Nomes em UTF-8 (bit 11). Regra pura sobre bytes, sem DOM.
 */

const TABELA = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

export function crc32(bytes: Uint8Array): number {
  let c = 0xffffffff;
  for (const b of bytes) c = TABELA[(c ^ b) & 0xff]! ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

export type ArquivoParaOZip = { nome: string; bytes: Uint8Array };

/** O zip dos arquivos, na ordem dada. Data fixa (1980-01-01) para o resultado não depender do relógio. */
export function montarZip(arquivos: readonly ArquivoParaOZip[]): Uint8Array {
  const nomes = new TextEncoder();
  const partes: Uint8Array[] = [];
  const central: Uint8Array[] = [];
  let deslocamento = 0;
  for (const arquivo of arquivos) {
    const nome = nomes.encode(arquivo.nome);
    const crc = crc32(arquivo.bytes);
    const tamanho = arquivo.bytes.length;

    const local = new DataView(new ArrayBuffer(30));
    local.setUint32(0, 0x04034b50, true);
    local.setUint16(4, 20, true);
    local.setUint16(6, 0x0800, true);
    local.setUint16(8, 0, true);
    local.setUint16(10, 0, true);
    local.setUint16(12, 0x0021, true);
    local.setUint32(14, crc, true);
    local.setUint32(18, tamanho, true);
    local.setUint32(22, tamanho, true);
    local.setUint16(26, nome.length, true);
    local.setUint16(28, 0, true);
    partes.push(new Uint8Array(local.buffer), nome, arquivo.bytes);

    const registro = new DataView(new ArrayBuffer(46));
    registro.setUint32(0, 0x02014b50, true);
    registro.setUint16(4, 20, true);
    registro.setUint16(6, 20, true);
    registro.setUint16(8, 0x0800, true);
    registro.setUint16(10, 0, true);
    registro.setUint16(12, 0, true);
    registro.setUint16(14, 0x0021, true);
    registro.setUint32(16, crc, true);
    registro.setUint32(20, tamanho, true);
    registro.setUint32(24, tamanho, true);
    registro.setUint16(28, nome.length, true);
    registro.setUint32(42, deslocamento, true);
    central.push(new Uint8Array(registro.buffer), nome);

    deslocamento += 30 + nome.length + tamanho;
  }
  const tamanhoDaCentral = central.reduce((s, p) => s + p.length, 0);
  const fim = new DataView(new ArrayBuffer(22));
  fim.setUint32(0, 0x06054b50, true);
  fim.setUint16(8, arquivos.length, true);
  fim.setUint16(10, arquivos.length, true);
  fim.setUint32(12, tamanhoDaCentral, true);
  fim.setUint32(16, deslocamento, true);

  const todos = [...partes, ...central, new Uint8Array(fim.buffer)];
  const saida = new Uint8Array(todos.reduce((s, p) => s + p.length, 0));
  let ponta = 0;
  for (const p of todos) { saida.set(p, ponta); ponta += p.length; }
  return saida;
}
