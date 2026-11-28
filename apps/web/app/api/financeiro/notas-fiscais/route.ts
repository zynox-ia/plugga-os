import { proxyar } from "../../../lib/proxy";

/** A lista das notas fiscais de um lado (PLU-361) e o registro de uma nota nova (multipart: `dados` e o `arquivo`). */
export async function GET(request: Request): Promise<Response> {
  return proxyar(request, { metodo: "GET", modelo: "/financeiro/notas-fiscais", consulta: new URL(request.url).search });
}

export async function POST(request: Request): Promise<Response> {
  return proxyar(request, { metodo: "POST", modelo: "/financeiro/notas-fiscais", corpo: "multipart" });
}
