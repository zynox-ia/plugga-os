import type { LeadSolarProject } from "@plugga/shared";
import { RequisicaoInvalida } from "../common/errors/dominio";

type Beneficiaria = Pick<LeadSolarProject["beneficiaryUcs"][number], "id" | "code" | "averageConsumptionKwh">;

/** Cadastros anteriores permanecem legíveis; uma nova UC precisa de consumo. */
export function validarBeneficiarias(atuais: Beneficiaria[], anteriores: Beneficiaria[]): void {
  const antigas = new Map(anteriores.map((item) => [item.id, item]));
  for (const item of atuais) {
    const anterior = antigas.get(item.id);
    if (!item.averageConsumptionKwh && (!anterior || anterior.code !== item.code || !!anterior.averageConsumptionKwh)) {
      throw new RequisicaoInvalida("Informe o consumo da unidade beneficiária.", [{ campo: "beneficiaryUcs", problema: "Informe o consumo médio da nova beneficiária." }]);
    }
  }
}
