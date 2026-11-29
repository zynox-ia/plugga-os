import { proxyar } from "../../../../lib/proxy.ts";

/** O projeto com as linhas das quatro abas, lido quando a ficha abre (PLU-362). A lista vem direto do servidor, sem proxy. */
export async function GET(request: Request, { params }: { params: Promise<{ projetoId: string }> }): Promise<Response> {
  const { projetoId } = await params;
  return proxyar(request, { metodo: "GET", modelo: "/financeiro/centro-de-custo/:projetoId", ids: { projetoId } });
}
