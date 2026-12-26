import { proxyar } from "../../../../../../../lib/proxy";

export async function GET(request: Request, { params }: { params: Promise<{ id: string; notaId: string }> }): Promise<Response> {
  return proxyar(request, { metodo: "GET", modelo: "/suprimentos/compras/pedidos/:id/notas/:notaId", ids: await params, resposta: "arquivo", semCache: true });
}
