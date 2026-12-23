import { lerErro } from "../../../lib/clientes";
import { salvarArquivo } from "../../../lib/notas-fiscais-arquivos";
import { nomeDoArquivoBaixado } from "./detalhes-do-projeto";
import { fraseDaRecusa } from "../../../lib/recusa-da-api";

/**
 * Pede um arquivo por POST (a exportação das contas ou do resumo do projeto) e o entrega ao navegador. Devolve o problema em texto, ou
 * nulo quando o arquivo foi baixado. O nome vem do servidor (`Content-Disposition`); sem ele, `nomePadrao`.
 */
export async function baixarPorPost(caminho: string, corpo: unknown, nomePadrao: string): Promise<string | null> {
  try {
    const resposta = await fetch(caminho, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(corpo) });
    if (!resposta.ok) return fraseDaRecusa(lerErro(await resposta.json().catch(() => null), "Não foi possível exportar. Tente de novo."));
    salvarArquivo(await resposta.blob(), nomeDoArquivoBaixado(resposta.headers.get("content-disposition"), nomePadrao));
    return null;
  } catch {
    return "Sem conexão com o servidor. Tente de novo.";
  }
}
