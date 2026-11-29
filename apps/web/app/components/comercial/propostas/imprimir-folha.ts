/** O atributo que o <html> carrega enquanto a prévia é impressa (previa.module.css libera a altura e o overflow). */
export const ATRIBUTO_DA_IMPRESSAO = "data-imprimindo-proposta";

/**
 * Imprime só a folha da proposta (o "Baixar PDF" do protótipo: no diálogo de impressão, "Salvar como PDF").
 * Clona a folha para fora da tela, esconde o resto da página na impressão e limpa tudo quando a impressão
 * termina. Não envia nada a ninguém: imprimir ou gerar o PDF não muda o estado da proposta.
 */
export function imprimirFolha(origem: HTMLElement): void {
  const raiz = document.createElement("div");
  raiz.id = "impressao-da-proposta";
  raiz.append(origem.cloneNode(true));
  const estilo = document.createElement("style");
  estilo.textContent = "@page { size: A4; margin: 0; } @media screen { #impressao-da-proposta { display: none; } } @media print { body > :not(#impressao-da-proposta) { display: none !important; } }";
  document.body.append(estilo, raiz);
  // O CSS global prende html e body na altura da janela com overflow escondido, e o Chromium imprime só uma página.
  // Este atributo (só durante a impressão) libera os dois; a regra mora em previa.module.css.
  document.documentElement.setAttribute(ATRIBUTO_DA_IMPRESSAO, "");
  const limpar = () => { window.removeEventListener("afterprint", limpar); raiz.remove(); estilo.remove(); document.documentElement.removeAttribute(ATRIBUTO_DA_IMPRESSAO); };
  window.addEventListener("afterprint", limpar);
  window.print();
}
