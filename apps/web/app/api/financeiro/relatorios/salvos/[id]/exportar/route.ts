import { proxyar } from "../../../../../../lib/proxy.ts";

/** O arquivo de um relatório salvo (pdf, csv ou xlsx): o corpo, o tipo e o nome vêm da API (PLU-360). */
export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }): Promise<Response> {
  const { id } = await params;
  return proxyar(request, { metodo: "GET", modelo: "/financeiro/relatorios/salvos/:id/exportar", ids: { id }, consulta: new URL(request.url).search, resposta: "arquivo", tempoMaximoMs: 60_000, semCache: true });
}
