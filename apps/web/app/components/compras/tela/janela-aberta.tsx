"use client";

import type { OpcoesDeCompraResposta, PedidoDeCompra } from "@plugga/shared";
import { Check, History, UserRound } from "lucide-react";
import { useState, type FormEvent } from "react";

import { enviar } from "../../../lib/clientes";
import { hojeEmManaus, numeroDoPedido } from "../../../lib/compras";
import { CampoDeSelecao, estilosDoModal as m, ModalPadrao } from "../../clientes/base/modal-padrao";
import { FecharModal } from "../../modal";
import styles from "../ficha-do-pedido.module.css";
import { LinhaDoTempoDoPedido } from "../linha-do-tempo-do-pedido";
import { caminhoDoPedido } from "./acoes";
import type { JanelaDoPedido as PropsDaJanela } from "./base-das-janelas";
import { JanelaDoPedido } from "./janela-do-pedido";
import { JanelaRetirada } from "./janela-retirada";
import { JanelaAnalise, JanelaAprovar, JanelaCotacao, JanelaPagamento, PopupCancelar, PopupDevolver } from "./janelas-da-etapa";
import { ICONE } from "./pecas";

export type TipoDeJanela =
  | "analise_estoque" | "analise_compra" | "cotacao" | "aprovar" | "pagamento" | "retirada"
  | "devolver" | "cancelar" | "editar" | "responsavel" | "historico";

/** A janela escolhida para um pedido, seja aberta pelo card, pela lista ou pela ficha. */
export function JanelaAberta({ tipo, opcoes, podeCadastrarFornecedor, aoFornecedorNovo, ...p }: PropsDaJanela & {
  tipo: TipoDeJanela;
  opcoes: OpcoesDeCompraResposta;
  podeCadastrarFornecedor: boolean;
  aoFornecedorNovo: () => void;
}) {
  const [devolvendo, setDevolvendo] = useState(false);
  switch (tipo) {
    case "analise_estoque": return <JanelaAnalise {...p} quemComprar={false} />;
    case "analise_compra": return <JanelaAnalise {...p} quemComprar />;
    case "cotacao": return <JanelaCotacao {...p} opcoes={opcoes} podeCadastrarFornecedor={podeCadastrarFornecedor} aoFornecedorNovo={aoFornecedorNovo} />;
    case "aprovar": return <>
      <JanelaAprovar {...p} aoDevolver={() => setDevolvendo(true)} />
      {devolvendo ? <PopupDevolver {...p} aoFechar={() => setDevolvendo(false)} /> : null}
    </>;
    case "pagamento": return <JanelaPagamento {...p} />;
    case "retirada": return <JanelaRetirada key={p.pedido.recebimentos?.length ?? 0} {...p} />;
    case "devolver": return <PopupDevolver {...p} />;
    case "cancelar": return <PopupCancelar {...p} />;
    case "editar": return <JanelaDoPedido opcoes={opcoes} pedido={p.pedido} aoFechar={p.aoFechar} aoSalvar={(novo) => p.aoMudar(novo, "Pedido atualizado.")} />;
    case "responsavel": return <JanelaResponsavel {...p} opcoes={opcoes} />;
    case "historico": return <ModalPadrao titulo="Histórico do pedido" subtitulo={`${numeroDoPedido(p.pedido.numero)} · ${p.pedido.titulo}`} icone={History} larguraDoModal={760} className={styles.modalHistorico} aoFechar={p.aoFechar}>
      <LinhaDoTempoDoPedido pedido={p.pedido} hoje={hojeEmManaus()} />
    </ModalPadrao>;
  }
}

const NINGUEM = "-";

function JanelaResponsavel({ pedido, opcoes, aoFechar, aoMudar }: PropsDaJanela & { opcoes: OpcoesDeCompraResposta }) {
  const [responsavel, setResponsavel] = useState(pedido.responsavel?.id ?? NINGUEM);
  const [erro, setErro] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);
  async function salvar(evento: FormEvent) {
    evento.preventDefault();
    setEnviando(true); setErro(null);
    const r = await enviar<PedidoDeCompra>(caminhoDoPedido(pedido.id), "PATCH", { responsavelId: responsavel === NINGUEM ? null : responsavel });
    setEnviando(false);
    if (r.ok) aoMudar(r.dados, "Responsável atualizado.");
    else setErro(r.erro.porCampo.responsavelId ?? r.erro.mensagem);
  }
  return <ModalPadrao titulo="Mudar responsável" subtitulo={`${numeroDoPedido(pedido.numero)} · ${pedido.titulo}`} icone={UserRound} larguraDoModal={440} aoFechar={aoFechar} onSubmit={salvar}
    rodape={<><FecharModal>{(fechar) => <button type="button" className={m.texto} onClick={fechar}>Cancelar</button>}</FecharModal>
      <button type="submit" className={m.primario} disabled={enviando}><Check size={16} {...ICONE} />Salvar</button></>}>
    <CampoDeSelecao id="novo-responsavel" rotulo="Responsável" icone={UserRound} valor={responsavel} aoMudar={setResponsavel} erro={erro}
      opcoes={[{ value: NINGUEM, label: "Sem responsável" }, ...opcoes.pessoas.map((x) => ({ value: x.id, label: x.nome }))]} />
  </ModalPadrao>;
}
