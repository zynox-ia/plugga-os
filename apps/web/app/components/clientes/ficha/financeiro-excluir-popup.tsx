"use client";

import type { Lancamento } from "@plugga/shared";
import { Trash2 } from "lucide-react";
import { useState } from "react";

import { PopupPadrao } from "../base/popup-padrao";
import { ROTULO_DA_SITUACAO, situacaoDaCobranca, type Cobranca } from "./financeiro-dados";
import { valorEmReais } from "../../../lib/compras";
import estilos from "./financeiro.module.css";

/**
 * Pop-up "Excluir cobrança" (Figma 336:346395 desktop, 336:347047 mobile). Excluir é cancelar o lançamento no
 * Financeiro (nada é apagado): o motivo, que a API exige, vem no diálogo seguinte.
 */
export function ExcluirCobrancaPopup({ cobranca, aoVoltar, aoCancelarCobranca }: { cobranca: Cobranca; aoVoltar: () => void; aoCancelarCobranca: (lancamento: Lancamento) => void }) {
  const c = cobranca.resumo;
  const [erro, setErro] = useState<string | null>(null);
  function confirmar() {
    const detalhe = cobranca.detalhe;
    if (detalhe?.acoesPermitidas.includes("cancelar")) aoCancelarCobranca(detalhe);
    else setErro("Esta cobrança não pode ser excluída na etapa em que está.");
  }
  return <PopupPadrao
    titulo={`Excluir ${c.descricao}?`}
    mensagem={<>A cobrança sai da ficha do cliente.<br />Essa ação não pode ser desfeita.</>}
    registros={[{ titulo: `${c.descricao} · ${c.codigo}`, detalhe: `${valorEmReais(c.valor)} · ${ROTULO_DA_SITUACAO[situacaoDaCobranca(c)]}` }]}
    rotuloDoVoltar="Cancelar"
    rotuloDaAcao="Excluir"
    iconeDaAcao={Trash2}
    aoVoltar={aoVoltar}
    aoConfirmar={confirmar}
  >
    {erro ? <p className={estilos.erroDoPopup} role="alert">{erro}</p> : null}
  </PopupPadrao>;
}
