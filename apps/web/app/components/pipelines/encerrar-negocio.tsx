"use client";

import type { Deal, DealTransitionOrigin, Pipeline } from "@plugga/shared";
import { useState } from "react";

import { enviar, type ErroDoFormulario } from "../../lib/clientes";
import { CircleX, Flag, MessageSquare, X } from "lucide-react";

import { PopupDeConfirmacao } from "../ui/popup-de-confirmacao";
import { CampoSolar, SelecaoSolar } from "./campos-solar";
import { ErroSolar } from "./modal-solar";

type Props = { pipeline: Pipeline; negocio: Deal; origem?: DealTransitionOrigin; aoConcluir: (negocio: Deal) => void; aoFechar: () => void };

/** Ganho: o mesmo pop-up do Figma (245:118853) em qualquer pipeline. */
export { GanhoSolar as GanhoDoNegocio } from "./ganho-solar";

/**
 * Perdido exige só o motivo (a data de revisita não existe mais: a API aceita a perda sem ela).
 * Pop-up de confirmação (Figma 245:101153 desktop, 245:101233 mobile): ícone de perigo, motivo, observação.
 */
export function PerdaDoNegocio({ pipeline, negocio, origem = "quadro", aoConcluir, aoFechar, sobreFicha = false }: Props & { /** Aberto por cima da ficha do lead (Figma 03A): fundo mais escuro. Também vale quando a origem é "ficha". */ sobreFicha?: boolean }) {
  const [motivoId, setMotivoId] = useState<string | null>(null);
  const [nota, setNota] = useState("");
  const [enviando, setEnviando] = useState(false);
  const [erro, setErro] = useState<ErroDoFormulario | null>(null);
  const motivo = pipeline.lossReasons.find((m) => m.id === motivoId) ?? null;

  async function confirmar() {
    if (enviando) return;
    if (!motivo) return setErro({ mensagem: "Escolha o motivo da perda.", porCampo: { lossReasonId: "obrigatório" } });
    setEnviando(true);
    setErro(null);
    const resposta = await enviar<Deal>(`/api/leads/${negocio.id}/perda`, "POST", { lossReasonId: motivo.id, note: nota, version: negocio.version, origin: origem });
    setEnviando(false);
    if (resposta.ok) aoConcluir(resposta.dados);
    else setErro(resposta.erro);
  }

  const semMotivos = pipeline.lossReasons.length === 0;
  return (
    <PopupDeConfirmacao
      titulo={`Marcar como ${pipeline.lostLabel.toLowerCase()}`}
      mensagem={<>A oportunidade sairá do quadro<br />de negócios abertos.</>}
      tom="perigo"
      icone={CircleX}
      rotuloDoVoltar="Cancelar"
      rotuloDaAcao={enviando ? "Salvando…" : "Registrar perda"}
      iconeDaAcao={X}
      acaoDesabilitada={enviando || semMotivos}
      aoConfirmar={() => void confirmar()}
      aoVoltar={aoFechar}
      sobreFicha={sobreFicha || origem === "ficha"}
    >
      {semMotivos ? (
        <ErroSolar>Este pipeline ainda não tem motivos de perda cadastrados.</ErroSolar>
      ) : (
        <SelecaoSolar rotulo="Motivo" icone={Flag} valor={motivoId ?? undefined} aoAlterar={setMotivoId} placeholder="Escolha o motivo"
          opcoes={pipeline.lossReasons.map((m) => ({ value: m.id, label: m.name }))} erro={erro?.porCampo.lossReasonId ? "Escolha o motivo da perda." : undefined} />
      )}
      <CampoSolar rotulo="Observação" icone={MessageSquare} valor={nota} aoAlterar={setNota} maxLength={500} />
      {erro && !erro.porCampo.lossReasonId ? <ErroSolar>{erro.mensagem}</ErroSolar> : null}
    </PopupDeConfirmacao>
  );
}
