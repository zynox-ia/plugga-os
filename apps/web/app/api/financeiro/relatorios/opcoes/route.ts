import { proxyar } from "../../../../lib/proxy.ts";

/** As opções dos filtros do relatório; a busca no servidor das listas que passam do teto (PLU-360). */
export async function GET(request: Request): Promise<Response> {
  return proxyar(request, { metodo: "GET", modelo: "/financeiro/relatorios/opcoes", consulta: new URL(request.url).search, semCache: true });
}
