import { proxyar } from "../../lib/proxy";

/** O sino de quem está logado. */
export function GET(request: Request): Promise<Response> {
  return proxyar(request, { metodo: "GET", modelo: "/notificacoes", semCache: true });
}
