import { proxyar } from "../../../../lib/proxy";

/** Histórico do cliente (aba Perfil): contratos, propostas e atividades numa linha do tempo, do mais recente ao mais antigo. */
export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }): Promise<Response> {
  const { id } = await params;
  return proxyar(request, { metodo: "GET", modelo: "/clientes/:id/historico", ids: { id }, semCache: true });
}
