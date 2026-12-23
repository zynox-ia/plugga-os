/**
 * O leitor dos campos numéricos digitados em pt-BR. Só vale para texto que a pessoa digitou:
 * o decimal que vem da API ("1.500" é um e meio) passa antes por `decimalParaCampo`.
 *
 * Com vírgula, os pontos são de milhar. Sem vírgula, o ponto só é milhar quando separa grupos
 * de exatamente três algarismos ("1.500", "1.234.567"); "1.5" e "0.500" são decimais.
 * O que não for número volta como veio, para o contrato recusar.
 */
export function lerNumeroDigitado(texto: string): string {
  const limpo = texto.replace(/\s|R\$/g, "");
  if (limpo.includes(",")) return limpo.replace(/\./g, "").replace(",", ".");
  return /^-?[1-9]\d{0,2}(\.\d{3})+$/.test(limpo) ? limpo.replace(/\./g, "") : limpo;
}

/** O decimal da API ("1.500") como o campo o mostra ("1,500"), para `lerNumeroDigitado` ler o mesmo número. */
export function decimalParaCampo(valor: string | null | undefined): string {
  return (valor ?? "").replace(".", ",");
}
