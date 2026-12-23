import { proxyar } from "../../../../lib/proxy";

/** Negócios de um cliente (abas Projetos e Propostas da ficha): a API filtra no banco por cliente. */
export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }): Promise<Response> {
  const { id } = await params;
  return proxyar(request, { metodo: "GET", modelo: "/clientes/:id/negocios", ids: { id }, semCache: true });
}
