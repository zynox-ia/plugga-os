"use client";

import type { AcaoDoPedido, PedidoDeCompra } from "@plugga/shared";
import { CircleAlert } from "lucide-react";
import { useState } from "react";

import { numeroDoPedido } from "../../../lib/compras";
import { estilosDoModal as m } from "../../clientes/base/modal-padrao";
import { FecharModal } from "../../modal";
import { executarAcao } from "./acoes";
import { ICONE } from "./pecas";

export type JanelaDoPedido = {
  pedido: PedidoDeCompra;
  aoFechar: () => void;
  /** A ação deu certo: o pedido já na etapa nova. */
  aoMudar: (pedido: PedidoDeCompra, aviso: string | null) => void;
  /** O pedido mudou por fora (conflito): a tela troca o que está mostrando. */
  aoRecarregar: (pedido: PedidoDeCompra) => void;
};

export const subtituloDe = (p: PedidoDeCompra) => `${numeroDoPedido(p.numero)} · ${p.titulo}`;

/** Envio de uma ação do pedido, com o estado de ocupado e a recusa para mostrar na janela. */
export function useEnvio({ pedido, aoMudar, aoRecarregar }: Pick<JanelaDoPedido, "pedido" | "aoMudar" | "aoRecarregar">) {
  const [enviando, setEnviando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const [porCampo, setPorCampo] = useState<Record<string, string>>({});
  async function agir(acao: AcaoDoPedido, arquivo?: File): Promise<boolean> {
    setEnviando(true); setErro(null);
    const r = await executarAcao(pedido, acao, arquivo);
    setEnviando(false);
    if (r.ok) { aoMudar(r.pedido, r.aviso); return true; }
    setPorCampo(r.porCampo);
    setErro(r.erro);
    if (r.atualizado) aoRecarregar(r.atualizado);
    return false;
  }
  return { enviando, setEnviando, erro, setErro, porCampo, setPorCampo, agir };
}

export const Recusa = ({ texto }: { texto: string | null }) => texto
  ? <p className={`${m.aviso} ${m.avisoErro}`} role="alert"><CircleAlert size={16} {...ICONE} />{texto}</p>
  : null;

export const Cancelar = () => <FecharModal>{(fechar) => <button type="button" className={m.texto} onClick={fechar}>Cancelar</button>}</FecharModal>;
