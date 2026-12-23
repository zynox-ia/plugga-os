import type { ClientDuplicateCandidate } from "@plugga/shared";
import type { ErroDoFormulario } from "./clientes.ts";

/** "Criar cliente" recusado porque o documento já tem cadastro: o cliente a oferecer no passo "Vincular". */
export function clientesDoMesmoDocumento(erro: ErroDoFormulario): ClientDuplicateCandidate[] {
  return erro.candidatos?.filter((candidato) => candidato.matchedOn.includes("document")) ?? [];
}

/** Só pipeline com processo tem tarefa a retomar no retorno. */
export function descricaoDoRetorno(comProcesso: boolean): string {
  return comProcesso
    ? "A tarefa original será retomada\ncom seu histórico e evidências."
    : "O negócio volta à etapa escolhida\ne o motivo fica no histórico.";
}
