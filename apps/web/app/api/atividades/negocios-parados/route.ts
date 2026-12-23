import { proxyar } from "../../../lib/proxy.ts";

export async function GET(request: Request): Promise<Response> {
  return proxyar(request, { metodo: "GET", modelo: "/atividades/negocios-parados", consulta: new URL(request.url).search });
}
