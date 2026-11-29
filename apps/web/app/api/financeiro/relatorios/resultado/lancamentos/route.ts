import { proxyar } from "../../../../../lib/proxy.ts";

/** Os lançamentos de uma linha do relatório, lidos quando a categoria se expande (PLU-360). */
export async function GET(request: Request): Promise<Response> {
  return proxyar(request, { metodo: "GET", modelo: "/financeiro/relatorios/resultado/lancamentos", consulta: new URL(request.url).search, semCache: true });
}
