import { proxyar } from "../../../lib/proxy.ts";

export async function GET(request: Request): Promise<Response> {
  return proxyar(request, { metodo: "GET", modelo: "/processo-solar/tecnicos-visita", semCache: true });
}
