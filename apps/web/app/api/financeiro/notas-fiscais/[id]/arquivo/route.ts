import { proxyar } from "../../../../../lib/proxy";

/** Baixa o arquivo (PDF ou XML) de uma nota fiscal: a ficha da cobrança e a tela de Notas fiscais abrem por aqui. */
export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }): Promise<Response> {
  const { id } = await params;
  return proxyar(request, { metodo: "GET", modelo: "/financeiro/notas-fiscais/:id/arquivo", ids: { id }, resposta: "arquivo" });
}
