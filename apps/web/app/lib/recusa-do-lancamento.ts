import { errosDaJanelaDoExtrato } from "./novo-lancamento-do-extrato.ts";
import { recusaDaApi } from "./recusa-da-api.ts";

/** Novo e Editar lançamento: os campos com erro embaixo mudam com o tipo (despesa ou receita), a criação e o motivo da correção. */
export function recusaDoLancamento(erro: { mensagem: string; porCampo: Record<string, string> }, janela: { despesa: boolean; novo: boolean; pedeMotivo: boolean }): { porCampo: Record<string, string>; geral: string | null } {
  const { motivo, ...resto } = errosDaJanelaDoExtrato(erro.porCampo);
  const porCampo = motivo ? { ...resto, motivoDaCorrecao: motivo } : resto;
  return recusaDaApi({ mensagem: erro.mensagem, porCampo }, [
    "valor", "vencimento", "empresa", "descricao", "responsavelId", "categoriaId", "projetoId", "contaCorrenteId", "observacao",
    ...(janela.despesa ? ["fornecedorId", "forma"] : ["competencia", ...(janela.novo ? ["clientId"] : [])]),
    ...(janela.novo ? ["status", "arquivo"] : []),
    ...(janela.pedeMotivo ? ["motivoDaCorrecao"] : []),
  ]);
}
