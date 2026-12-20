import { proxyar } from "../../../../lib/proxy";

export async function DELETE(request: Request, { params }: { params: Promise<{ id: string }> }): Promise<Response> {
  const { id } = await params;
  return proxyar(request, {
    metodo: "DELETE",
    prefixo: "/commercial",
    modelo: "contracts/:id",
    ids: { id },
    mensagemIndisponivel: "commercial service unavailable",
  });
}
