// No topo: o carregamento do pdfjs não conta no tempo limite do teste.
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";

/** O texto de cada página de um PDF, como um leitor o extrai (para conferir o que um relatório exportado diz). */
export async function paginasDoPdf(buffer: Buffer): Promise<string[]> {
  const pdf = await getDocument({ data: new Uint8Array(buffer), useSystemFonts: false, isEvalSupported: false }).promise;
  try {
    const textos: string[] = [];
    for (let n = 1; n <= pdf.numPages; n += 1) {
      const conteudo = await (await pdf.getPage(n)).getTextContent();
      textos.push(conteudo.items.flatMap((item) => ("str" in item ? [item.str] : [])).join(" "));
    }
    return textos;
  } finally {
    await pdf.destroy();
  }
}
