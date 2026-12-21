import { proxyar } from "../../../lib/proxy";

export function GET(request: Request): Promise<Response> {
  return proxyar(request, { metodo: "GET", modelo: "/notificacoes/preferencias", semCache: true });
}

export function PUT(request: Request): Promise<Response> {
  return proxyar(request, { metodo: "PUT", modelo: "/notificacoes/preferencias", semCache: true });
}
