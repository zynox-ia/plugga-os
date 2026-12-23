import { proxyar } from "../../../lib/proxy";

export function POST(request: Request): Promise<Response> {
  return proxyar(request, { metodo: "POST", modelo: "/notificacoes/lidas", semCache: true });
}
