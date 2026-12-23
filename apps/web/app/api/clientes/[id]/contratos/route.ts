import { proxyar } from "../../../../lib/proxy";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Contratos de um cliente (ficha do cliente, aba Contratos): lista da API comercial filtrada por `clientId`. */
export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }): Promise<Response> {
  const { id } = await params;
  if (!UUID.test(id)) return Response.json({ codigo: "REQUISICAO_INVALIDA", message: "identificador inválido" }, { status: 400 });
  return proxyar(request, {
    metodo: "GET",
    prefixo: "/commercial",
    modelo: "/contracts",
    consulta: { clientId: id },
    semCache: true,
    mensagemIndisponivel: "commercial service unavailable",
  });
}
