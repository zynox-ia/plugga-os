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
  const limpar = () => { window.removeEventListener("afterprint", limpar); raiz.remove(); estilo.remove(); };
  window.addEventListener("afterprint", limpar);
  window.print();
}
