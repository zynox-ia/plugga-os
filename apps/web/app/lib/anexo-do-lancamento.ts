import type { EnviarAnexo, TipoDeAnexo } from "@plugga/shared";

/** O comprovante que sobe para pagar ou receber: a API o recusa se a conta mudou, sem trocar o de quem já pagou. */
export type BaixaDoComprovante = Omit<EnviarAnexo, "tipo">;

export function formularioDoAnexo(tipo: TipoDeAnexo, arquivo: File, baixa?: BaixaDoComprovante): FormData {
  const formulario = new FormData();
  formulario.set("tipo", tipo);
  if (baixa?.paraBaixa) formulario.set("paraBaixa", baixa.paraBaixa);
  if (baixa?.saldoEsperado !== undefined) formulario.set("saldoEsperado", baixa.saldoEsperado);
  formulario.set("arquivo", arquivo);
  return formulario;
}
