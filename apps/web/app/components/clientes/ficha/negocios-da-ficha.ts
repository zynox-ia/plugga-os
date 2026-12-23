/** Os leads em que a ficha do cliente pode gravar (projeto, proposta, documento). O arquivado só fica no histórico. */
export function negociosEmAberto<T extends { status: string; arquivado: boolean }>(negocios: readonly T[]): T[] {
  return negocios.filter((negocio) => negocio.status === "open" && !negocio.arquivado);
}
