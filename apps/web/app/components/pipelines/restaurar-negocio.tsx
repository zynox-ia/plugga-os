"use client";

import type { Deal, Pipeline } from "@plugga/shared";
import { Flag, History, Kanban } from "lucide-react";
import { useState } from "react";

import { PopupDeConfirmacao } from "../ui/popup-de-confirmacao";
import { CampoSeletorDoPopup, LinhaDoPopup, ListaDoPopup } from "./campos-do-popup-em-lote";
import estilos from "./acoes-em-lote.module.css";

/** A API ainda não restaura negócio arquivado (sem campo "arquivado" nem endpoint): o botão fica desabilitado. */
const RESTAURAR_DISPONIVEL = false;

/**
 * Pop-up "Restaurar negócio" (Figma 245:101852 desktop e 245:101935 mobile): escolhe o pipeline e a etapa
 * em que o negócio volta ao quadro. Abre com os dados reais; não mostra o selo "Arquivado" porque o
 * negócio não tem esse estado.
 */
export function RestaurarNegocio({
  negocio,
  pipeline,
  pipelines,
  aoFechar,
}: {
  negocio: Deal;
  pipeline: Pipeline;
  pipelines: Pipeline[];
  aoConcluir: (negocio: Deal) => void;
  aoFechar: () => void;
}) {
  const destinos = pipelines.length > 0 ? pipelines : [pipeline];
  const [pipelineId, setPipelineId] = useState(destinos.some((p) => p.id === negocio.pipelineId) ? negocio.pipelineId : (destinos[0]?.id ?? ""));
  const destino = destinos.find((p) => p.id === pipelineId) ?? destinos[0];
  const [etapaId, setEtapaId] = useState(negocio.stageId);
  const etapaValida = destino?.stages.some((etapa) => etapa.id === etapaId) ? etapaId : (destino?.stages[0]?.id ?? "");
  const codigo = `PLU-${String(negocio.number).padStart(4, "0")}`;

  function escolherPipeline(id: string) {
    setPipelineId(id);
    setEtapaId(destinos.find((p) => p.id === id)?.stages[0]?.id ?? "");
  }

  return (
    <PopupDeConfirmacao
      titulo="Restaurar negócio"
      mensagem={`${negocio.title} volta ao quadro no pipeline e na etapa escolhidos.`}
      tom="sucesso"
      icone={History}
      rotuloDaAcao="Restaurar"
      rotuloDoVoltar="Cancelar"
      iconeDaAcao={History}
      acaoDesabilitada={!RESTAURAR_DISPONIVEL || !etapaValida}
      aoConfirmar={() => {
        // Quando houver endpoint: restaurar no pipeline/etapa escolhidos e chamar `aoConcluir(negocio)`.
      }}
      aoVoltar={aoFechar}
    >
      <ListaDoPopup rotulo="Negócio a restaurar">
        <LinhaDoPopup titulo={negocio.title} apoio={`${codigo} · ${negocio.lead.mainInterest || negocio.lead.companyName || negocio.lead.name}`} />
      </ListaDoPopup>
      <div className={estilos.camposEmLinha}>
        <CampoSeletorDoPopup rotulo="Pipeline" icone={Kanban} valor={destino?.id ?? ""} aoMudar={escolherPipeline} opcoes={destinos.map((p) => ({ id: p.id, nome: p.name }))} />
        <CampoSeletorDoPopup rotulo="Etapa" icone={Flag} valor={etapaValida} aoMudar={setEtapaId} opcoes={(destino?.stages ?? []).map((etapa) => ({ id: etapa.id, nome: etapa.name }))} />
      </div>
    </PopupDeConfirmacao>
  );
}
