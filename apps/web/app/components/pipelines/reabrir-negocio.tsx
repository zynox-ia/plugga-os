"use client";

import type { Deal, Pipeline, PipelinePerson } from "@plugga/shared";
import { History, Kanban, MessageSquare, User } from "lucide-react";
import { useState } from "react";

import { CampoSolar, SelecaoSolar } from "./campos-solar";
import { GradeSolar, LinhaSolar, ListaSolar, ModalSolar } from "./modal-solar";

/**
 * Reabrir negócio perdido (Figma 245:101280 desktop, 245:101367 mobile): etapa e responsável de volta ao quadro
 * e o motivo. A API ainda não tem a ação de reabrir, então o botão fica desabilitado até existir o endpoint;
 * `aoConcluir` é o ponto de ligação quando ele existir.
 */
export function ReabrirNegocio({ negocio, pipeline, responsaveis, aoFechar }: {
  negocio: Deal;
  pipeline: Pipeline;
  responsaveis: PipelinePerson[];
  aoConcluir: (negocio: Deal) => void;
  aoFechar: () => void;
}) {
  const etapas = [...pipeline.stages].sort((a, b) => a.position - b.position);
  const [etapaId, setEtapaId] = useState(etapas.some((etapa) => etapa.id === negocio.stageId) ? negocio.stageId : (etapas[0]?.id ?? ""));
  const [responsavelId, setResponsavelId] = useState(responsaveis.some((pessoa) => pessoa.id === negocio.owner.id) ? negocio.owner.id : "");
  const [motivo, setMotivo] = useState("");

  return (
    <ModalSolar titulo="Reabrir negócio" descricao={<>O negócio volta ao quadro na etapa<br />e com o responsável escolhidos.</>} icone={History}
      aoFechar={aoFechar} rotuloDaAcao="Reabrir" iconeDaAcao={History} acaoDesabilitada>
      <ListaSolar rotulo="Negócio perdido">
        <LinhaSolar titulo={negocio.title} detalhe={negocio.lossReason ? `Motivo da perda: ${negocio.lossReason}` : undefined} selo={{ texto: pipeline.lostLabel, tom: "vermelho" }} />
      </ListaSolar>
      <GradeSolar>
        <SelecaoSolar rotulo="Etapa" icone={Kanban} valor={etapaId || undefined} aoAlterar={setEtapaId} opcoes={etapas.map((etapa) => ({ value: etapa.id, label: etapa.name }))} />
        <SelecaoSolar rotulo="Responsável" icone={User} valor={responsavelId || undefined} aoAlterar={setResponsavelId} placeholder="Escolha o responsável"
          opcoes={responsaveis.map((pessoa) => ({ value: pessoa.id, label: pessoa.name }))} />
      </GradeSolar>
      <CampoSolar rotulo="Motivo" icone={MessageSquare} valor={motivo} aoAlterar={setMotivo} maxLength={500} />
    </ModalSolar>
  );
}
