import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

import { ARQUIVO_DE_ORDEM_MAX_BYTES, DOCUMENTO_DE_OBRA_MAX_BYTES, PRINT_DA_CONFERENCIA_MAX_BYTES } from "@plugga/shared";

import {
  CORPO_MAXIMO_DA_CONFERENCIA_BYTES, CORPO_MAXIMO_DA_FOTO_OU_DO_PDF_DA_ORDEM_BYTES, CORPO_MAXIMO_DO_DOCUMENTO_DA_OBRA_BYTES,
} from "../app/lib/limites-de-envio-da-engenharia.ts";

const MIB = 1024 * 1024;
const rota = (caminho: string) => readFileSync(new URL(`../app/api/engenharia/${caminho}/route.ts`, import.meta.url), "utf8");

describe("o teto de corpo das rotas de upload da Engenharia (PLU-365)", () => {
  it("cada teto é o maior arquivo da API mais uma folga de 1 MiB, e passa dos 10 MiB do middleware", () => {
    assert.equal(CORPO_MAXIMO_DA_FOTO_OU_DO_PDF_DA_ORDEM_BYTES, ARQUIVO_DE_ORDEM_MAX_BYTES + MIB);
    assert.equal(CORPO_MAXIMO_DO_DOCUMENTO_DA_OBRA_BYTES, DOCUMENTO_DE_OBRA_MAX_BYTES + MIB);
    assert.equal(CORPO_MAXIMO_DA_CONFERENCIA_BYTES, PRINT_DA_CONFERENCIA_MAX_BYTES + MIB);
    for (const teto of [CORPO_MAXIMO_DA_FOTO_OU_DO_PDF_DA_ORDEM_BYTES, CORPO_MAXIMO_DO_DOCUMENTO_DA_OBRA_BYTES, CORPO_MAXIMO_DA_CONFERENCIA_BYTES]) assert.ok(teto > 10 * MIB);
  });

  it("as quatro rotas fora do matcher passam o teto ao proxy, que conta os bytes reais", () => {
    const esperado: Record<string, string> = {
      "obras/[id]/documentos": "CORPO_MAXIMO_DO_DOCUMENTO_DA_OBRA_BYTES",
      "ordens-de-servico/[id]/fotos": "CORPO_MAXIMO_DA_FOTO_OU_DO_PDF_DA_ORDEM_BYTES",
      "ordens-de-servico/[id]/termo/pdf-assinado": "CORPO_MAXIMO_DA_FOTO_OU_DO_PDF_DA_ORDEM_BYTES",
      "monitoramento/[plataformaId]/conferir": "CORPO_MAXIMO_DA_CONFERENCIA_BYTES",
    };
    for (const [caminho, constante] of Object.entries(esperado)) {
      assert.match(rota(caminho), new RegExp(`corpo: "multipart", limiteDoCorpoBytes: ${constante} \}`), caminho);
    }
  });
});
