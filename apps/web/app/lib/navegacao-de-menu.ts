/** Teclas de um menu aberto: o índice que recebe o foco, ou -1 quando a tecla não é de navegação. */
export function proximoItemDoMenu(tecla: string, atual: number, total: number): number {
  if (total === 0) return -1;
  if (tecla === "ArrowDown") return (atual + 1) % total;
  if (tecla === "ArrowUp") return atual <= 0 ? total - 1 : atual - 1;
  if (tecla === "Home") return 0;
  if (tecla === "End") return total - 1;
  return -1;
}
