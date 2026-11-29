import { Injectable, type CanActivate, type ExecutionContext } from "@nestjs/common";
import { departamentoComTarefasSchema } from "@plugga/shared";

import { RequisicaoInvalida } from "../common/errors/dominio";

/**
 * Confere o departamento da rota das Tarefas antes da sessão: um departamento que
 * não tem Tarefas é identificador inválido (400), como todo parâmetro de rota fora
 * do formato. Nenhum departamento tem portão (PLU-365).
 */
@Injectable()
export class DepartamentoDaRotaGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    const { params } = context.switchToHttp().getRequest<{ params?: Record<string, string> }>();
    const departamento = departamentoComTarefasSchema.safeParse(params?.departamento);
    if (!departamento.success) throw new RequisicaoInvalida("Departamento inválido.", [{ campo: "departamento", problema: "Use financeiro, engenharia-obras ou energia-opm." }]);
    return true;
  }
}
