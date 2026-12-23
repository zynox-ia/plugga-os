import { proxyar } from "../../../../../lib/proxy";

/** Cobranças de um cliente (valor em aberto e vencidas), para a ficha do CRM; exige a tela Contas a receber. */
export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }): Promise<Response> {
  const { id } = await params;
  return proxyar(request, { metodo: "GET", modelo: "/financeiro/clientes/:id/cobrancas", ids: { id }, semCache: true });
}
