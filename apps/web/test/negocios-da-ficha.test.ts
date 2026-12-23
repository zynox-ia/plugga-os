import assert from "node:assert/strict";
import { test } from "node:test";

import { negociosEmAberto } from "../app/components/clientes/ficha/negocios-da-ficha.ts";

test("a ficha só grava em lead em aberto e fora do arquivo", () => {
  const negocios = [{ id: "arquivado", status: "open", arquivado: true }, { id: "ganho", status: "won", arquivado: false }, { id: "aberto", status: "open", arquivado: false }] as const;
  assert.deepEqual(negociosEmAberto(negocios).map((n) => n.id), ["aberto"]);
});
