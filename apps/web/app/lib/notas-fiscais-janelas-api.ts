import type { NotaFiscalDetalhada } from "@plugga/shared";

import { enviar, type RespostaDeEnvio } from "./clientes.ts";
import { motivoDaVinculacao } from "./notas-fiscais-janelas.ts";
import { corrigirNota } from "./notas-fiscais-api.ts";

/**
 * As chamadas das janelas das notas fiscais que as funções de `notas-fiscais-api.ts` não cobrem: excluir sem motivo (o servidor grava
 * "Registrada por engano.") e vincular o lançamento pela correção, com o motivo automático.
 */

const BASE = "/api/financeiro/notas-fiscais";

/** A API responde 204: sem corpo. O corpo vazio `{}` não leva motivo; o servidor usa o padrão. */
export const excluirNotaSemMotivo = (id: string): Promise<RespostaDeEnvio<null>> => enviar<null>(`${BASE}/${id}/excluir`, "POST", {});

/** Liga a nota ao lançamento pela correção (`PATCH`), com o motivo "Vinculada ao lançamento <código>.". */
export const vincularNotaAoLancamento = (id: string, lancamento: { id: string; codigo: string }): Promise<RespostaDeEnvio<NotaFiscalDetalhada>> =>
  corrigirNota(id, { lancamentoId: lancamento.id, motivo: motivoDaVinculacao(lancamento.codigo) }, null);
