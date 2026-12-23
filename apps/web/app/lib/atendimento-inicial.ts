import type { CompleteActivityRequest } from "@plugga/shared";

/** Prepara a conclusão apenas depois de terminar o envio das evidências. */
export function prepararConclusaoDoContato(resultado: string, documentos: string[], enviando: boolean): Omit<CompleteActivityRequest, "version" | "roundId"> {
  if (enviando) throw new Error("Aguarde o envio da evidência.");
  const summary = resultado.trim();
  if (!summary) throw new Error("Informe o resultado do primeiro contato.");
  return { outcome: { summary, documentIds: [...new Set(documentos)] } };
}
