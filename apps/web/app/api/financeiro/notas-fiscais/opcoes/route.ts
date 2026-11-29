import { proxyar } from "../../../../lib/proxy";

/** O cliente ou fornecedor e os lançamentos que o formulário de nota fiscal oferece (PLU-361). */
export async function GET(request: Request): Promise<Response> {
  return proxyar(request, { metodo: "GET", modelo: "/financeiro/notas-fiscais/opcoes", consulta: new URL(request.url).search });
}
