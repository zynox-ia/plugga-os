import { proxyApiMutation, proxyar } from "../../../../lib/proxy";

/** Anotações do cliente (aba Perfil da ficha): lista as 200 mais recentes e cria uma nova, com autor e data. */
export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }): Promise<Response> {
  const { id } = await params;
  return proxyar(request, { metodo: "GET", modelo: "/clientes/:id/anotacoes", ids: { id }, semCache: true });
}

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }): Promise<Response> {
  const { id } = await params;
  return proxyApiMutation(request, "POST", "/clientes/:id/anotacoes", { id });
}
