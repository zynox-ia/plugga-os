import { proxyar } from "../../../../lib/proxy";

export function PUT(request: Request): Promise<Response> {
  return proxyar(request, { metodo: "PUT", modelo: "/auth/seguranca/politica", semCache: true });
}
