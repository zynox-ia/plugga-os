"use client";

import { Trash2 } from "lucide-react";
import { useState } from "react";

import { executarAcao } from "../../financeiro/lancamentos/acoes-da-receita";
import { PopupPadrao } from "../base/popup-padrao";
import { ROTULO_DA_SITUACAO, situacaoDaCobranca, type Cobranca } from "./financeiro-dados";
import { valorEmReais } from "../../../lib/compras";
import estilos from "./financeiro.module.css";

/**
 * Pop-up "Excluir cobrança" (Figma 336:346395 desktop, 336:347047 mobile). Excluir é cancelar o lançamento no
 * Financeiro (nada é apagado e não há como reativar); a confirmação é só esta, sem pedir motivo.
 */
export function ExcluirCobrancaPopup({ cobranca, aoVoltar, aoExcluida }: { cobranca: Cobranca; aoVoltar: () => void; aoExcluida: () => void }) {
  const c = cobranca.resumo;
  const [erro, setErro] = useState<string | null>(null);
  const [excluindo, setExcluindo] = useState(false);
  async function confirmar() {
    const detalhe = cobranca.detalhe;
    if (!detalhe?.acoesPermitidas.includes("cancelar")) { setErro("Esta cobrança não pode ser excluída na etapa em que está."); return; }
    setExcluindo(true);
    setErro(null);
    const r = await executarAcao(detalhe.id, { acao: "cancelar" });
    setExcluindo(false);
    if (!r.ok) { setErro(Object.values(r.erro.porCampo)[0] ?? r.erro.mensagem); return; }
    aoExcluida();
  }
  return <PopupPadrao
    titulo={`Excluir ${c.descricao}?`}
    mensagem={<>A cobrança é cancelada no Financeiro e sai da ficha do cliente.<br />O histórico fica guardado. Não dá para reativar.</>}
    registros={[{ titulo: `${c.descricao} · ${c.codigo}`, detalhe: `${valorEmReais(c.valor)} · ${ROTULO_DA_SITUACAO[situacaoDaCobranca(c)]}` }]}
    rotuloDoVoltar="Cancelar"
    rotuloDaAcao={excluindo ? "Excluindo…" : "Excluir"}
    iconeDaAcao={Trash2}
    acaoDesabilitada={excluindo}
    aoVoltar={() => { if (!excluindo) aoVoltar(); }}
    aoConfirmar={() => void confirmar()}
  >
    {erro ? <p className={estilos.erroDoPopup} role="alert">{erro}</p> : null}
  </PopupPadrao>;
}
