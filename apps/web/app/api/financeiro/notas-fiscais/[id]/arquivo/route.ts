import { proxyar } from "../../../../../lib/proxy";

type Contexto = { params: Promise<{ id: string }> };

/** Baixa o arquivo (PDF ou XML) de uma nota fiscal: a ficha da cobrança e a tela de Notas fiscais abrem por aqui. */
export async function GET(request: Request, { params }: Contexto): Promise<Response> {
  const { id } = await params;
  return proxyar(request, { metodo: "GET", modelo: "/financeiro/notas-fiscais/:id/arquivo", ids: { id }, resposta: "arquivo" });
}

/** Troca o arquivo da nota (multipart: `arquivo`) (PLU-361). */
export async function POST(request: Request, { params }: Contexto): Promise<Response> {
  const { id } = await params;
  return proxyar(request, { metodo: "POST", modelo: "/financeiro/notas-fiscais/:id/arquivo", ids: { id }, corpo: "multipart" });
}
