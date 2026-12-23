import { proxyar } from "../../../lib/proxy";

/** O perfil de quem está logado. */
export function GET(request: Request): Promise<Response> {
  return proxyar(request, { metodo: "GET", modelo: "/auth/perfil", semCache: true });
}

export function PUT(request: Request): Promise<Response> {
  return proxyar(request, { metodo: "PUT", modelo: "/auth/perfil", semCache: true });
}
