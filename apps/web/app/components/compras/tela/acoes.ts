import type { AcaoDoPedido, PedidoDeCompra } from "@plugga/shared";

import { enviarComArquivo } from "../nova-cotacao";
import { enviar } from "../../../lib/clientes";
import { avisoDaAcao, textoDaRecusa } from "../../../lib/ficha-do-pedido";

export const caminhoDoPedido = (id: string) => `/api/suprimentos/compras/pedidos/${encodeURIComponent(id)}`;

export const buscarPedido = (id: string) => enviar<PedidoDeCompra>(caminhoDoPedido(id), "GET");

export type ResultadoDaAcao =
  | { ok: true; pedido: PedidoDeCompra; aviso: string | null }
  | { ok: false; erro: string; porCampo: Record<string, string>; atualizado: PedidoDeCompra | null };

/**
 * Executa uma ação do pedido. Se o pedido mudou enquanto a janela estava aberta
 * (conflito), relê e devolve a versão atual junto da recusa.
 */
export async function executarAcao(pedido: PedidoDeCompra, acao: AcaoDoPedido, arquivo?: File): Promise<ResultadoDaAcao> {
  const enviarNota = (nota: File) => {
    const dados = new FormData();
    dados.set("dados", JSON.stringify(acao));
    dados.set("arquivo", nota);
    return enviarComArquivo(`${caminhoDoPedido(pedido.id)}/recebimentos`, dados);
  };
  const r = arquivo ? await enviarNota(arquivo) : await enviar<PedidoDeCompra>(`${caminhoDoPedido(pedido.id)}/acoes`, "POST", acao);
  if (r.ok) return { ok: true, pedido: r.dados, aviso: avisoDaAcao(acao, r.dados) };
  if (r.erro.porCampo.confirmarDiferenca) {
    return { ok: false, erro: r.erro.porCampo.confirmarDiferenca, porCampo: r.erro.porCampo, atualizado: null };
  }
  if (r.erro.codigo === "CONFLITO_ESTADO") {
    const atual = await buscarPedido(pedido.id);
    if (atual.ok && (atual.dados.etapa !== pedido.etapa || atual.dados.situacao !== pedido.situacao)) {
      return { ok: false, erro: `${r.erro.mensagem} O pedido mudou enquanto a ficha estava aberta: ela foi atualizada.`, porCampo: {}, atualizado: atual.dados };
    }
    return { ok: false, erro: r.erro.mensagem, porCampo: {}, atualizado: atual.ok ? atual.dados : null };
  }
  return { ok: false, erro: textoDaRecusa(r.erro), porCampo: r.erro.porCampo, atualizado: null };
}

/** Os erros da janela sem o do campo que a pessoa acabou de mudar. */
export function semErro(erros: Record<string, string>, campo: string): Record<string, string> {
  const resto = { ...erros };
  delete resto[campo];
  return resto;
}
