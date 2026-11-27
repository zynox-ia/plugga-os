/**
 * Divide as linhas de uma tabela da folha da proposta em páginas, sem perder nenhuma: a primeira leva `primeira` linhas
 * (ela divide a folha com outros blocos) e as seguintes, `demais`. Sempre devolve ao menos uma página, mesmo vazia.
 */
export function paginar<T>(itens: readonly T[], primeira: number, demais: number): T[][] {
  if (!(primeira >= 1) || !(demais >= 1)) throw new Error("A página precisa de ao menos uma linha.");
  const paginas: T[][] = [itens.slice(0, primeira)];
  for (let i = primeira; i < itens.length; i += demais) paginas.push(itens.slice(i, i + demais));
  return paginas;
}
