"use client";

import type { Deal, DealTransitionOrigin, Pipeline } from "@plugga/shared";
import { ArrowLeft, Check, Kanban, MessageSquare } from "lucide-react";
import { useState } from "react";

import { descricaoDoRetorno } from "../../lib/achados-do-pipeline";
import { enviar } from "../../lib/clientes";
import { etapasAnteriores, processoSolarAtivo } from "../../lib/processo-solar";
import { CampoSolar, SelecaoSolar } from "./campos-solar";
import { ErroSolar, ModalSolar } from "./modal-solar";

/**
 * Retornar etapa — Figma 245:119415 (desktop) / 245:119495 (mobile).
 * Voltar de etapa exige o motivo (a API recusa o retorno sem `note`), em qualquer pipeline. O desenho do processo Solar
 * vale para todos os pipelines (decisão de produto).
 * `aoConfirmar` devolve a mensagem de erro, ou null quando o retorno foi feito.
 */
export function RetornarEtapaModal({ etapas, etapaDestinoId, comProcesso, aoConfirmar, aoFechar }: {
  etapas: { id: string; name: string }[]; etapaDestinoId?: string; comProcesso: boolean;
  aoConfirmar: (etapaId: string, motivo: string) => Promise<string | null>; aoFechar: () => void;
}) {
  const [destino, setDestino] = useState(etapas.some((etapa) => etapa.id === etapaDestinoId) ? etapaDestinoId! : "");
  const [motivo, setMotivo] = useState("");
  const [enviando, setEnviando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);

  async function confirmar() {
    if (!destino || !motivo.trim() || enviando) return;
    setEnviando(true); setErro(null);
    const falha = await aoConfirmar(destino, motivo.trim());
    setEnviando(false);
    if (falha) setErro(falha);
  }

  return (
    <ModalSolar titulo="Retornar etapa" descricao={descricaoDoRetorno(comProcesso)} icone={ArrowLeft} tom="aviso" aoFechar={() => { if (!enviando) aoFechar(); }}
      rotuloDaAcao={enviando ? "Retornando…" : "Confirmar retorno"} iconeDaAcao={Check} aoConfirmar={() => void confirmar()} acaoDesabilitada={!destino || !motivo.trim()} ocupado={enviando}>
      {erro ? <ErroSolar>{erro}</ErroSolar> : null}
      <SelecaoSolar rotulo="Retornar para" icone={Kanban} valor={destino} aoAlterar={setDestino} desabilitado={enviando} opcoes={etapas.map((etapa) => ({ value: etapa.id, label: etapa.name }))} />
      <CampoSolar rotulo="Motivo" icone={MessageSquare} valor={motivo} aoAlterar={setMotivo} maxLength={2000} desabilitado={enviando} />
    </ModalSolar>
  );
}

/** Retornar etapa de um negócio: move para a etapa anterior escolhida e grava o motivo no histórico. */
export function RetornarEtapaSolar({ pipeline, negocio, etapaDestinoId, origem = "quadro", aoConcluir, aoFechar }: {
  pipeline: Pipeline; negocio: Deal; etapaDestinoId: string; origem?: DealTransitionOrigin;
  aoConcluir: (negocio: Deal) => void; aoFechar: () => void;
}) {
  return (
    <RetornarEtapaModal etapas={etapasAnteriores(pipeline, negocio.stageId)} etapaDestinoId={etapaDestinoId} comProcesso={processoSolarAtivo(pipeline)} aoFechar={aoFechar}
      aoConfirmar={async (stageId, note) => {
        const resposta = await enviar<Deal>(`/api/leads/${negocio.id}/etapa`, "POST", { stageId, version: negocio.version, origin: origem, note });
        if (resposta.ok) { aoConcluir(resposta.dados); return null; }
        return resposta.erro.mensagem;
      }} />
  );
}
