"use client";

import type { Lancamento } from "@plugga/shared";
import { Check, CircleCheck } from "lucide-react";
import { useState } from "react";

import { valorEmReais } from "../../../lib/compras";
import { tituloDaDespesa, vencimentoNoApoio } from "../../../lib/janelas-do-lancamento";
import { PopupPadrao } from "../../clientes/base/popup-padrao";
import estilos from "./popups-da-despesa.module.css";

/**
 * Aprovar despesa (Figma 02F, desktop 378:308675 e celular 378:309057): o pop-up de confirmação com o resumo da conta. Aprovar libera a conta
 * para o pagamento (ação `aprovar`). `aoAprovar` devolve o problema em texto (que fica no pop-up) ou nulo quando deu certo.
 */
export function AprovarDespesa({ lancamento: l, aoAprovar, aoVoltar }: {
  lancamento: Pick<Lancamento, "descricao" | "favorecido" | "valor" | "vencimento" | "prazo">;
  aoAprovar: () => Promise<string | null>;
  aoVoltar: () => void;
}) {
  const [aprovando, setAprovando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);

  async function aprovar() {
    if (aprovando) return;
    setAprovando(true); setErro(null);
    const falha = await aoAprovar();
    setAprovando(false);
    if (falha) setErro(falha);
  }

  return <PopupPadrao titulo="Aprovar esta despesa?" mensagem="A conta fica liberada para pagamento." tom="sucesso" icone={CircleCheck} voltarEmPerigo
    registros={[{ titulo: `${tituloDaDespesa(l)} · ${valorEmReais(l.valor)}`, detalhe: `${l.favorecido.nome} · ${vencimentoNoApoio(l)}` }]}
    rotuloDoVoltar="Voltar" rotuloDaAcao={aprovando ? "Aprovando…" : "Aprovar"} iconeDaAcao={Check} acaoDesabilitada={aprovando}
    aoConfirmar={() => void aprovar()} aoVoltar={() => { if (!aprovando) aoVoltar(); }}>
    {erro ? <p className={estilos.falha} role="alert">{erro}</p> : null}
  </PopupPadrao>;
}
