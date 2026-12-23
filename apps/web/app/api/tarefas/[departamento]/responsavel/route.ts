import { proxyApiMutation } from "../../../../lib/proxy";
import { ehDepartamentoComTarefas } from "../../../../lib/tarefas";

type Contexto = { params: Promise<{ departamento: string }> };

/** Troca o responsável da tarefa de cada ocorrência, em lote (a valer da atual em diante). */
export async function POST(request: Request, { params }: Contexto): Promise<Response> {
  const { departamento } = await params;
  if (!ehDepartamentoComTarefas(departamento)) return Response.json({ codigo: "NAO_ENCONTRADO", message: "departamento sem Tarefas" }, { status: 404 });
  return proxyApiMutation(request, "POST", `/tarefas/${departamento}/responsavel`);
}
