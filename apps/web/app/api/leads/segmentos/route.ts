import { proxyar } from "../../../lib/proxy.ts";

/** Catálogo de segmentos do lead: listar (quem usa os pipelines) e cadastrar (gestão do CRM). */
export async function GET(request: Request): Promise<Response> {
  return proxyar(request, { metodo: "GET", modelo: "/leads/segmentos" });
}

export async function POST(request: Request): Promise<Response> {
  return proxyar(request, { metodo: "POST", modelo: "/leads/segmentos" });
}
