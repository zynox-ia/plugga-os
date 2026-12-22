import { proxyar } from "../../../../../../lib/proxy.ts";

/** O relatório salvo inteiro em páginas, para folhear (`?pagina=apresentacao|a4`): os mesmos dados que o PDF desenha (PLU-360). */
export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }): Promise<Response> {
  const { id } = await params;
  return proxyar(request, { metodo: "GET", modelo: "/financeiro/relatorios/salvos/:id/completo", ids: { id }, consulta: new URL(request.url).search, semCache: true, tempoMaximoMs: 60_000 });
}
