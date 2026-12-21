import type { CompanyKey, ForecastGoal, ListForecastGoalsResponse } from "@plugga/shared";

import { enviar, type RespostaDeEnvio } from "./clientes";

/**
 * Meta do trimestre da Previsão (API: GET /pipelines/meta-da-previsao e PUT /pipelines/meta-da-previsao/:empresa).
 * Não há mais meta padrão no código: `quarterlyGoal` é nulo até a gestão do CRM definir a da empresa.
 */
export const listarMetasDaPrevisao = (): Promise<RespostaDeEnvio<ListForecastGoalsResponse>> =>
  enviar<ListForecastGoalsResponse>("/api/pipelines/meta-da-previsao", "GET");

/** `quarterlyGoal` em decimal ("4400000" ou "4400000.50"); nulo ou vazio remove a meta. Devolve a meta resultante. */
export const definirMetaDaPrevisao = (empresa: CompanyKey, quarterlyGoal: string | null): Promise<RespostaDeEnvio<ForecastGoal>> =>
  enviar<ForecastGoal>(`/api/pipelines/meta-da-previsao/${empresa}`, "PUT", { quarterlyGoal });

/** A meta de uma empresa na lista devolvida pela API, em número para os cálculos da Previsão; nulo se não houver. */
export function metaTrimestralDaEmpresa(metas: readonly ForecastGoal[], empresa: CompanyKey): number | null {
  const valor = metas.find((meta) => meta.companyId === empresa)?.quarterlyGoal;
  return valor ? Number(valor) : null;
}
