import { validarRascunhoProjetoSolar, type RascunhoProjetoSolar } from "./projetos-solares-lead.ts";

export function validarQualificacaoSolar(dados: RascunhoProjetoSolar): Record<string, string> {
  const erros = validarRascunhoProjetoSolar(dados);
  if (!dados.energyBillDocumentIds.length) erros.energyBillDocumentIds = "Anexe a conta de energia da unidade principal.";
  return erros;
}
