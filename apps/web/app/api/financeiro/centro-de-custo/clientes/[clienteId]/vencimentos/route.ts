import { proxyar } from "../../../../../../lib/proxy.ts";

/** Os próximos vencimentos (a receber e a pagar) dos projetos de um cliente, lidos quando o cliente abre na visão Por cliente. */
export async function GET(request: Request, { params }: { params: Promise<{ clienteId: string }> }): Promise<Response> {
  const { clienteId } = await params;
  return proxyar(request, { metodo: "GET", modelo: "/financeiro/centro-de-custo/clientes/:clienteId/vencimentos", ids: { clienteId }, semCache: true });
}
