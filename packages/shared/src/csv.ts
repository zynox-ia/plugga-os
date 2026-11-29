/**
 * CSV para planilha em pt-BR e neutralização de texto livre (OWASP, CSV Injection). Fica no shared porque a tela do
 * Financeiro e a exportação dos Relatórios (PLU-360) escrevem CSV pela mesma regra.
 */

/** O BOM do UTF-8, que faz o Excel ler os acentos. */
export const BOM_DO_CSV = String.fromCharCode(0xfeff);

/** O separador de colunas do CSV em pt-BR (a vírgula é o decimal). */
export const SEPARADOR_DO_CSV = ";";

/** Uma célula numérica (decimal já com vírgula): vai crua, para a planilha somar, mesmo negativa. */
export type NumeroDoCsv = { numero: string };
export const numeroDoCsv = (valor: string): NumeroDoCsv => ({ numero: valor });
export type CelulaDoCsv = string | NumeroDoCsv;

/** Decimal do servidor ("-1234.5") no formato das planilhas em pt-BR ("-1234,50"), sem passar por número. */
export function decimalNoCsv(valor: string): string {
  const [inteiro, casas = ""] = valor.split(".");
  return `${inteiro},${(casas + "00").slice(0, 2)}`;
}

/**
 * Texto livre (nome de grupo, de categoria, descrição, favorecido) que a planilha executaria como fórmula. Decide a
 * forma canônica: o primeiro caractere significativo, depois de normalizar (NFKC, que leva `＝ ＋ － ＠` de largura
 * cheia a `= + - @`) e de pular espaços e caracteres de controle iniciais. Tab e retorno no começo também contam.
 */
export function pareceFormula(valor: string): boolean {
  if (/^[\t\r]/.test(valor)) return true;
  const significativo = valor.normalize("NFKC").replace(/^[\s\p{Cc}]+/u, "");
  return /^[=+\-@]/.test(significativo);
}

/**
 * Neutraliza o texto que a planilha leria como fórmula: ganha um apóstrofo na frente (a planilha o lê como texto).
 * Não mexe em texto comum nem em número.
 */
export const textoSemFormula = (valor: string): string => (pareceFormula(valor) ? `'${valor}` : valor);

/**
 * Uma célula do CSV: o texto neutralizado e, quando precisa (neutralizado, com o separador, aspas ou quebra de linha),
 * entre aspas com as aspas duplicadas. O número vai cru.
 */
export function celulaDoCsv(valor: CelulaDoCsv): string {
  if (typeof valor !== "string") return valor.numero;
  const texto = textoSemFormula(valor);
  return texto !== valor || /[;"\n\r]/.test(texto) ? `"${texto.replace(/"/g, "\"\"")}"` : texto;
}

/** Uma linha do CSV, as células separadas por `;`. */
export const linhaDoCsv = (celulas: readonly CelulaDoCsv[]): string => celulas.map(celulaDoCsv).join(SEPARADOR_DO_CSV);

/** O arquivo: BOM, linhas separadas por CRLF e uma quebra no fim. */
export const textoDoCsv = (linhas: readonly (readonly CelulaDoCsv[])[]): string => `${BOM_DO_CSV}${linhas.map(linhaDoCsv).join("\r\n")}\r\n`;
