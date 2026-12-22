import { relatorioSalvoSchema, type CriarRelatorio, type RelatorioSalvo } from "@plugga/shared";

import { enviar, type ErroDoFormulario } from "../../../../lib/clientes";
import { corpoDaEdicao } from "../../../../lib/relatorios-novo";

const ENDERECO = "/api/financeiro/relatorios/salvos";

export type ResultadoDaGravacao = { ok: true; relatorio: RelatorioSalvo } | { ok: false; erro: ErroDoFormulario };

/**
 * Grava o relatório ou o modelo da equipe: `POST` para criar e `PATCH` na edição (a definição inteira; a espécie e o autor não mudam).
 * A resposta é conferida no contrato; o que a API recusa volta como `erro`, com o aviso de cada campo.
 */
export async function gravarSalvo(corpo: CriarRelatorio, editando?: string): Promise<ResultadoDaGravacao> {
  const resposta = editando
    ? await enviar<unknown>(`${ENDERECO}/${editando}`, "PATCH", corpoDaEdicao(corpo))
    : await enviar<unknown>(ENDERECO, "POST", corpo);
  if (!resposta.ok) return resposta;
  const lido = relatorioSalvoSchema.safeParse(resposta.dados);
  return lido.success ? { ok: true, relatorio: lido.data } : { ok: false, erro: { mensagem: "A resposta do servidor não pôde ser lida.", porCampo: {} } };
}
