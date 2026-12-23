/** O que o modal "Novo contrato" grava. A API não guarda arquivo: o PDF não entra no pedido. */

/** Dígitos → `R$ 52.900,00` (os dígitos são os centavos). */
export function mascaraDeValor(digitos: string): string {
  const centavos = digitos.replace(/\D/g, "").replace(/^0+/, "");
  if (!centavos) return "";
  const cheio = centavos.padStart(3, "0");
  const inteiro = cheio.slice(0, -2).replace(/\B(?=(\d{3})+(?!\d))/g, ".");
  return `R$ ${inteiro},${cheio.slice(-2)}`;
}

export function pedidoDoNovoContrato({ clienteId, nome, valor, assinarAte }: {
  clienteId: string;
  nome: string;
  /** Texto do campo, já mascarado. */
  valor: string;
  /** `aaaa-mm-dd` ou vazio. */
  assinarAte: string;
}) {
  const centavos = valor.replace(/\D/g, "");
  return {
    clientId: clienteId,
    ...(nome.trim() ? { title: nome.trim() } : {}),
    ...(centavos ? { value: (Number(centavos) / 100).toFixed(2) } : {}),
    // Meio-dia em Manaus (UTC−4): a data escolhida não escorrega de dia ao virar UTC.
    ...(assinarAte ? { nextActionAt: new Date(`${assinarAte}T12:00:00-04:00`).toISOString() } : {}),
  };
}
