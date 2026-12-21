import { proxyApiMutation } from "../../../../../../lib/proxy";
import { ehDepartamentoComTarefas } from "../../../../../../lib/tarefas";

type Contexto = { params: Promise<{ departamento: string; id: string }> };

/** Desfaz a conclusão logo depois de concluir (o "Desfazer" do aviso; só no Financeiro, por até 2 minutos). */
export async function POST(request: Request, { params }: Contexto): Promise<Response> {
  const { departamento, id } = await params;
  if (!ehDepartamentoComTarefas(departamento)) return Response.json({ codigo: "NAO_ENCONTRADO", message: "departamento sem Tarefas" }, { status: 404 });
  return proxyApiMutation(request, "POST", `/tarefas/${departamento}/ocorrencias/:id/desfazer`, { id });
}
