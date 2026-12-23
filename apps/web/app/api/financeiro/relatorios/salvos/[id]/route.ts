import { proxyApiMutation, proxyar } from "../../../../../lib/proxy.ts";

/** Lê um relatório ou modelo salvo (a ficha abre pelo id); o corpo é o contrato `relatorioSalvoSchema`. */
export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }): Promise<Response> {
  const { id } = await params;
  return proxyar(request, { metodo: "GET", modelo: "/financeiro/relatorios/salvos/:id", ids: { id }, semCache: true });
}

/** Edita o relatório ou o modelo: só o autor e a gerência do Financeiro (o banco recusa o resto, e a API devolve 403). */
export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }): Promise<Response> {
  const { id } = await params;
  return proxyApiMutation(request, "PATCH", "/financeiro/relatorios/salvos/:id", { id }, true);
}

/** Apaga o relatório ou o modelo, sem motivo: só o autor e a gerência do Financeiro (a API devolve 204, ou 403 na recusa do banco). */
export async function DELETE(request: Request, { params }: { params: Promise<{ id: string }> }): Promise<Response> {
  const { id } = await params;
  return proxyar(request, { metodo: "DELETE", modelo: "/financeiro/relatorios/salvos/:id", ids: { id }, semCache: true });
}
