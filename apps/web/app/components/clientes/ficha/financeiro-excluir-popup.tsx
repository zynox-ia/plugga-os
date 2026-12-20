"use client";

import { Trash2 } from "lucide-react";

import { PopupPadrao } from "../base/popup-padrao";
import { ROTULO_DA_SITUACAO, situacaoDaCobranca, type Cobranca } from "./financeiro-dados";
import { valorEmReais } from "../../../lib/compras";

/** Pop-up "Excluir cobrança" (Figma 336:346395 desktop, 336:347047 mobile). */
export function ExcluirCobrancaPopup({ cobranca, aoVoltar, aoConfirmar }: { cobranca: Cobranca; aoVoltar: () => void; aoConfirmar: () => void }) {
  const c = cobranca.resumo;
  return <PopupPadrao
    titulo={`Excluir ${c.descricao}?`}
    mensagem={<>A cobrança sai da ficha do cliente.<br />Essa ação não pode ser desfeita.</>}
    registros={[{ titulo: `${c.descricao} · ${c.codigo}`, detalhe: `${valorEmReais(c.valor)} · ${ROTULO_DA_SITUACAO[situacaoDaCobranca(c)]}` }]}
    rotuloDoVoltar="Cancelar"
    rotuloDaAcao="Excluir"
    iconeDaAcao={Trash2}
    aoVoltar={aoVoltar}
    aoConfirmar={aoConfirmar}
  />;
}
