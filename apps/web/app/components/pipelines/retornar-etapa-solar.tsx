"use client";

import type { Deal, DealTransitionOrigin, Pipeline } from "@plugga/shared";
import { Check, Columns3, ArrowLeft } from "lucide-react";
import { useState } from "react";

import { enviar } from "../../lib/clientes";
import { etapasDeRetornoSolar } from "../../lib/processo-solar";
import { SelecaoSolar } from "./campos-solar";
import { ErroSolar, ModalSolar } from "./modal-solar";

/**
 * Retornar etapa (processo Solar) — Figma 245:119415 (desktop) / 245:119495 (mobile).
 * O campo "Motivo" do desenho não tem onde ser gravado na API de movimentação e fica de fora.
 */
export function RetornarEtapaSolar({ pipeline, negocio, etapaDestinoId, origem = "quadro", aoConcluir, aoFechar }: {
  pipeline: Pipeline; negocio: Deal; etapaDestinoId: string; origem?: DealTransitionOrigin;
  aoConcluir: (negocio: Deal) => void; aoFechar: () => void;
}) {
  const opcoes = etapasDeRetornoSolar(pipeline, negocio.stageId);
  const [destino, setDestino] = useState(opcoes.some((etapa) => etapa.id === etapaDestinoId) ? etapaDestinoId : "");
  const [enviando, setEnviando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);

  async function confirmar() {
    if (!destino || enviando) return;
    setEnviando(true); setErro(null);
    const resposta = await enviar<Deal>(`/api/leads/${negocio.id}/etapa`, "POST", { stageId: destino, version: negocio.version, origin: origem });
    setEnviando(false);
    if (resposta.ok) aoConcluir(resposta.dados);
    else setErro(resposta.erro.mensagem);
  }

  return (
    <ModalSolar titulo="Retornar etapa" descricao={"A tarefa original será retomada\ncom seu histórico e evidências."} icone={ArrowLeft} tom="aviso" aoFechar={() => { if (!enviando) aoFechar(); }}
      rotuloDaAcao={enviando ? "Retornando…" : "Confirmar retorno"} iconeDaAcao={Check} aoConfirmar={() => void confirmar()} acaoDesabilitada={!destino} ocupado={enviando}>
      {erro ? <ErroSolar>{erro}</ErroSolar> : null}
      <SelecaoSolar rotulo="Retornar para" icone={Columns3} valor={destino} aoAlterar={setDestino} desabilitado={enviando} opcoes={opcoes.map((etapa) => ({ value: etapa.id, label: etapa.name }))} />
    </ModalSolar>
  );
}
