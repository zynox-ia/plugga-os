import { formatarReais } from "../../../lib/propostas";
import { formatarDecimal } from "../../../lib/propostas-solar";

/** Centavos em "R$ 138 mil" (a partir de mil reais) ou "R$ 1,2 mi"; abaixo disso, o valor inteiro, como nos cartões do Figma 07J e 07M. */
export function reaisCompactos(centavos: number): string {
  const reais = centavos / 100;
  if (Math.abs(reais) >= 1_000_000) return `R$ ${formatarDecimal(Math.round(reais / 100_000) / 10, 1)} mi`;
  if (Math.abs(reais) >= 1_000) return `R$ ${formatarDecimal(Math.round(reais / 1_000), 0)} mil`;
  return formatarReais(centavos, true);
}
