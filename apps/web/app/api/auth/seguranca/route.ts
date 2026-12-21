import { proxyar } from "../../../lib/proxy";

export function GET(request: Request): Promise<Response> {
  return proxyar(request, { metodo: "GET", modelo: "/auth/seguranca", semCache: true });
}
