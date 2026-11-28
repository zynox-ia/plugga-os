import { proxyApiMutation } from "../../../../../lib/proxy";

/** Exclui a nota registrada por engano, com o motivo; a API responde 204 (PLU-361). */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }): Promise<Response> {
  const { id } = await params;
  return proxyApiMutation(request, "POST", "/financeiro/notas-fiscais/:id/excluir", { id });
}
