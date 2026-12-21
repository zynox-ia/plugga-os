import type { LeadSolarProject } from "@plugga/shared";
import { RequisicaoInvalida } from "../common/errors/dominio";

type Beneficiaria = Pick<LeadSolarProject["beneficiaryUcs"][number], "id" | "code" | "averageConsumptionKwh">;

/** A UC beneficiária nova pode vir só com o código; o consumo já informado de uma UC não se apaga. */
export function validarBeneficiarias(atuais: Beneficiaria[], anteriores: Beneficiaria[]): void {
  const antigas = new Map(anteriores.map((item) => [item.id, item]));
  for (const item of atuais) {
    const anterior = antigas.get(item.id);
    if (!item.averageConsumptionKwh && anterior?.code === item.code && anterior.averageConsumptionKwh) {
      throw new RequisicaoInvalida("O consumo já informado da unidade beneficiária não pode ficar em branco.", [{ campo: "beneficiaryUcs", problema: "Informe o consumo médio desta beneficiária." }]);
    }
  }
}
