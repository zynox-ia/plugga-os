import assert from "node:assert/strict";
import test from "node:test";

import { formularioDoAnexo } from "../app/lib/anexo-do-lancamento.ts";

const arquivo = new File(["x"], "comprovante.pdf", { type: "application/pdf" });

test("o comprovante de um pagamento ou recebimento diz para que é e o saldo visto; o da ficha não", () => {
  const campos = (f: FormData) => [...f.keys()].sort();
  assert.deepEqual(campos(formularioDoAnexo("comprovante", arquivo)), ["arquivo", "tipo"]);
  const pagar = formularioDoAnexo("comprovante", arquivo, { paraBaixa: "pagamento" });
  assert.equal(pagar.get("paraBaixa"), "pagamento");
  const receber = formularioDoAnexo("comprovante", arquivo, { paraBaixa: "recebimento", saldoEsperado: "50.00" });
  assert.equal(receber.get("paraBaixa"), "recebimento");
  assert.equal(receber.get("saldoEsperado"), "50.00");
  assert.deepEqual(campos(formularioDoAnexo("comprovante", arquivo, { paraBaixa: "recebimento", saldoEsperado: undefined })), ["arquivo", "paraBaixa", "tipo"]);
});
