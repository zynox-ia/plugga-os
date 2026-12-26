import { valorEmReais } from "../../../lib/compras";

/** "R$ 12.800" quando não há centavos; "R$ 12.800,50" quando há. */
export const dinheiro = (valor: string | number | null | undefined): string =>
  valorEmReais(valor === null || valor === undefined ? null : String(valor), Number(valor) % 1 === 0) ?? "Sem valor";
