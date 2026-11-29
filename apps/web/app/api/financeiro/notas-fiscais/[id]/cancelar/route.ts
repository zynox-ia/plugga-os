import { proxyApiMutation } from "../../../../../lib/proxy";

/** Cancela a nota, com o motivo (PLU-361). */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }): Promise<Response> {
  const { id } = await params;
  return proxyApiMutation(request, "POST", "/financeiro/notas-fiscais/:id/cancelar", { id });
}
