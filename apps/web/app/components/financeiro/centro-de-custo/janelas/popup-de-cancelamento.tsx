"use client";

import { X } from "lucide-react";
import { useState } from "react";

import { enviar } from "../../../../lib/clientes";
import { CORPO_DO_CANCELAMENTO } from "../../../../lib/centro-de-custo-janelas";
import { PopupPadrao } from "../../../clientes/base/popup-padrao";
import estilos from "./popups.module.css";

/**
 * O pop-up vermelho de cancelamento do Centro de custo (Figma 06P, 06Q e 06R): título, uma linha de explicação e Voltar / Cancelar. Não pede motivo:
 * manda só a ação "cancelar" e a API guarda o texto padrão. Ao cancelar chama `aoConcluido` com o aviso e fecha; se a API recusar, o motivo aparece
 * no pop-up e ele continua aberto.
 */
export function PopupDeCancelamento({ titulo, mensagem, rotuloDaAcao, rotuloEnviando, caminho, aviso, aoFechar, aoConcluido }: {
  titulo: string;
  mensagem: string;
  rotuloDaAcao: string;
  rotuloEnviando: string;
  /** A rota `…/acoes` do registro que se cancela, como o web a serve (`/api/…`). */
  caminho: string;
  aviso: string;
  aoFechar: () => void;
  aoConcluido: (mensagem: string) => void;
}) {
  const [falha, setFalha] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);

  async function cancelar() {
    if (enviando) return;
    setEnviando(true);
    setFalha(null);
    const r = await enviar<unknown>(caminho, "POST", CORPO_DO_CANCELAMENTO);
    if (r.ok) { aoConcluido(aviso); aoFechar(); return; }
    setEnviando(false);
    setFalha(Object.values(r.erro.porCampo)[0] ?? r.erro.mensagem);
  }

  return <PopupPadrao titulo={titulo} mensagem={mensagem} tom="perigo" icone={X} mensagemCompacta rotuloDoVoltar="Voltar"
    rotuloDaAcao={enviando ? rotuloEnviando : rotuloDaAcao} iconeDaAcao={X} acaoDesabilitada={enviando} aoConfirmar={() => void cancelar()} aoVoltar={() => { if (!enviando) aoFechar(); }}>
    {falha ? <p className={estilos.falha} role="alert">{falha}</p> : null}
  </PopupPadrao>;
}
