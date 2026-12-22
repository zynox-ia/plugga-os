"use client";

import type { CompraDoProjeto } from "@plugga/shared";

import { avisoDoPedidoCancelado } from "../../../../lib/centro-de-custo-janelas";
import { PopupDeCancelamento } from "./popup-de-cancelamento";

/** Cancelar pedido (Figma 06R): o pedido de compra para na etapa atual e não volta. Sem motivo. */
export function CancelarPedidoPopup({ compra, aoFechar, aoConcluido }: {
  compra: CompraDoProjeto;
  aoFechar: () => void;
  aoConcluido: (mensagem: string) => void;
}) {
  return <PopupDeCancelamento titulo="Cancelar este pedido?" mensagem="Ele para na etapa atual e não dá para desfazer." rotuloDaAcao="Cancelar pedido" rotuloEnviando="Cancelando…"
    caminho={`/api/suprimentos/compras/pedidos/${compra.id}/acoes`} aviso={avisoDoPedidoCancelado(compra)} aoFechar={aoFechar} aoConcluido={aoConcluido} />;
}
