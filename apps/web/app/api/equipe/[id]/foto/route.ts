import { proxyar } from "../../../../lib/proxy";

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }): Promise<Response> {
  return proxyar(request, { metodo: "GET", modelo: "equipe/:id/foto", ids: await params, resposta: "arquivo" });
}
