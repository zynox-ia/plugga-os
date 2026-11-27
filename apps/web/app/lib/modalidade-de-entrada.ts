/**
 * Anel de foco só com teclado. O navegador já não mostra `:focus-visible` num clique de botão, mas o foco
 * que o código move (menus, diálogos, devolver o foco ao gatilho) às vezes o acende mesmo assim. Esta regra
 * guarda como a pessoa está usando a tela ("mouse" ou "teclado") para o CSS apagar o anel no modo mouse.
 */
export type ModalidadeDeEntrada = "mouse" | "teclado";

const TECLAS_DE_NAVEGACAO = new Set(["Tab", "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Home", "End", "PageUp", "PageDown"]);

/** O modo depois de um evento. Digitar, Enter, Espaço, Escape e modificadores não o mudam: só tocar (mouse, caneta, dedo) ou navegar. */
export function modalidadeApos(evento: { tipo: "pointerdown" | "keydown"; tecla?: string }, atual: ModalidadeDeEntrada | undefined): ModalidadeDeEntrada | undefined {
  if (evento.tipo === "pointerdown") return "mouse";
  return evento.tecla && TECLAS_DE_NAVEGACAO.has(evento.tecla) ? "teclado" : atual;
}
