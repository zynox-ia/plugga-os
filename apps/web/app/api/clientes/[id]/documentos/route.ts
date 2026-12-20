import { proxyar } from "../../../../lib/proxy";

/** Documentos do cliente (aba Documentos da ficha): os não arquivados de todos os negócios do cliente. */
export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }): Promise<Response> {
  const { id } = await params;
  return proxyar(request, { metodo: "GET", modelo: "/clientes/:id/documentos", ids: { id }, semCache: true });
}
