"use client";

import type { Deal, Pipeline, PipelinePerson } from "@plugga/shared";
import { History, Kanban, MessageSquare, User } from "lucide-react";
import { useState } from "react";

import { reabrirNegocio } from "../../lib/negocios-arquivo";
import { CampoSolar, SelecaoSolar } from "./campos-solar";
import { ErroSolar, GradeSolar, LinhaSolar, ListaSolar, ModalSolar } from "./modal-solar";

/**
 * Reabrir negócio perdido (Figma 245:101280 desktop, 245:101367 mobile): etapa e responsável de volta ao quadro
 * e o motivo. Chama `POST /api/leads/:id/reabertura`; só a gestão troca o responsável (`podeAtribuir`).
 */
export function ReabrirNegocio({ negocio, pipeline, responsaveis, podeAtribuir = true, aoConcluir, aoFechar }: {
  negocio: Deal;
  pipeline: Pipeline;
  responsaveis: PipelinePerson[];
  /** Só quem gere o CRM muda o responsável; para os demais o campo fica travado e o pedido não o envia. */
  podeAtribuir?: boolean;
  aoConcluir: (negocio: Deal) => void;
  aoFechar: () => void;
}) {
  const etapas = [...pipeline.stages].sort((a, b) => a.position - b.position);
  const [etapaId, setEtapaId] = useState(etapas.some((etapa) => etapa.id === negocio.stageId) ? negocio.stageId : (etapas[0]?.id ?? ""));
  const [responsavelId, setResponsavelId] = useState(responsaveis.some((pessoa) => pessoa.id === negocio.owner.id) ? negocio.owner.id : "");
  const [motivo, setMotivo] = useState("");
  const [enviando, setEnviando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);

  async function reabrir() {
    if (enviando || !etapaId || (podeAtribuir && !responsavelId)) return;
    setEnviando(true);
    setErro(null);
    const resposta = await reabrirNegocio(negocio.id, { stageId: etapaId, ...(podeAtribuir ? { ownerId: responsavelId } : {}), note: motivo.trim(), version: negocio.version });
    setEnviando(false);
    if (resposta.ok) { aoConcluir(resposta.dados); aoFechar(); }
    else setErro(resposta.erro.mensagem);
  }

  return (
    <ModalSolar titulo="Reabrir negócio" descricao={<>O negócio volta ao quadro na etapa<br />e com o responsável escolhidos.</>} icone={History}
      aoFechar={aoFechar} rotuloDaAcao={enviando ? "Reabrindo…" : "Reabrir"} iconeDaAcao={History} aoConfirmar={() => void reabrir()} acaoDesabilitada={!etapaId || (podeAtribuir && !responsavelId)} ocupado={enviando}>
      <ListaSolar rotulo="Negócio perdido">
        <LinhaSolar titulo={negocio.title} detalhe={negocio.lossReason ? `Motivo da perda: ${negocio.lossReason}` : undefined} selo={{ texto: pipeline.lostLabel, tom: "vermelho" }} />
      </ListaSolar>
      <GradeSolar>
        <SelecaoSolar rotulo="Etapa" icone={Kanban} valor={etapaId || undefined} aoAlterar={setEtapaId} opcoes={etapas.map((etapa) => ({ value: etapa.id, label: etapa.name }))} desabilitado={enviando} />
        <SelecaoSolar rotulo="Responsável" icone={User} valor={responsavelId || undefined} aoAlterar={setResponsavelId} placeholder="Escolha o responsável"
          opcoes={responsaveis.map((pessoa) => ({ value: pessoa.id, label: pessoa.name }))} desabilitado={enviando || !podeAtribuir} />
      </GradeSolar>
      <CampoSolar rotulo="Motivo" icone={MessageSquare} valor={motivo} aoAlterar={setMotivo} maxLength={500} desabilitado={enviando} />
      {erro ? <ErroSolar>{erro}</ErroSolar> : null}
    </ModalSolar>
  );
}
