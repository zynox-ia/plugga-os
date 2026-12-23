import { proxyApiMutation, proxyar } from "../../lib/proxy.ts";

/** Lista de negócios de um pipeline (`?pipelineId=&status=`): a ficha do cliente junta os negócios dele para listar os documentos. */
export async function GET(request: Request): Promise<Response> {
  return proxyar(request, { metodo: "GET", modelo: "/leads", consulta: new URL(request.url).search });
}

export async function POST(request: Request): Promise<Response> {
  return proxyApiMutation(request, "POST", "/leads");
}
