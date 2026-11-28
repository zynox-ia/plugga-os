import { proxyar } from "../../../../lib/proxy";

type Contexto = { params: Promise<{ id: string }> };

/** A nota com o histórico e a correção com motivo (multipart: `dados` e, se houver, o `arquivo` novo) (PLU-361). */
export async function GET(request: Request, { params }: Contexto): Promise<Response> {
  const { id } = await params;
  return proxyar(request, { metodo: "GET", modelo: "/financeiro/notas-fiscais/:id", ids: { id } });
}

export async function PATCH(request: Request, { params }: Contexto): Promise<Response> {
  const { id } = await params;
  return proxyar(request, { metodo: "PATCH", modelo: "/financeiro/notas-fiscais/:id", ids: { id }, corpo: "multipart" });
}
