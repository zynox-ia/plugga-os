import { proxyApiMutation } from "../../../../../lib/proxy.ts";

/** Edita o relatório ou o modelo: só o autor e a gerência do Financeiro (o banco recusa o resto, e a API devolve 403). */
export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }): Promise<Response> {
  const { id } = await params;
  return proxyApiMutation(request, "PATCH", "/financeiro/relatorios/salvos/:id", { id }, true);
}
