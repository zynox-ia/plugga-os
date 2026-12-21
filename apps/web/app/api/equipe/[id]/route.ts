import { proxyar } from "../../../lib/proxy";

export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }): Promise<Response> {
  return proxyar(request, { metodo: "PATCH", modelo: "equipe/:id", ids: await params });
}
