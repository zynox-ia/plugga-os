import { proxyar } from "../../../../../lib/proxy";

/** As contas marcadas do projeto (entradas ou saídas), em PDF ou CSV, para baixar (Centro de custo, Detalhes do projeto). O corpo é `{ aba, ids, formato }`. */
export async function POST(request: Request, { params }: { params: Promise<{ projetoId: string }> }): Promise<Response> {
  const { projetoId } = await params;
  return proxyar(request, { metodo: "POST", modelo: "/financeiro/centro-de-custo/:projetoId/exportar-contas", ids: { projetoId }, resposta: "arquivo", semCache: true });
}
