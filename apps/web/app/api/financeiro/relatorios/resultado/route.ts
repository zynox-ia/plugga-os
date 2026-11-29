import { proxyar } from "../../../../lib/proxy.ts";

/** O relatório aberto (PLU-360): a definição vai na query e o motor da API soma e agrupa. */
export async function GET(request: Request): Promise<Response> {
  return proxyar(request, { metodo: "GET", modelo: "/financeiro/relatorios/resultado", consulta: new URL(request.url).search, semCache: true });
}
