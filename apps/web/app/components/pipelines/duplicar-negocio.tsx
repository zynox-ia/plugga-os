"use client";

import type { Deal, Pipeline, PipelinePerson } from "@plugga/shared";
import { Kanban, Plus, Type, User } from "lucide-react";
import { useState } from "react";

import { PopupDeConfirmacao } from "../ui/popup-de-confirmacao";
import { CampoSeletorDoPopup, CampoTextoDoPopup, LinhaDoPopup, ListaDoPopup } from "./campos-do-popup-em-lote";
import estilos from "./acoes-em-lote.module.css";

/** A API ainda não duplica negócio (não há endpoint de cópia): o botão fica desabilitado. */
const DUPLICAR_DISPONIVEL = false;

/**
 * Pop-up "Duplicar negócio" (Figma 245:101985 desktop e 245:102078 mobile): nome, pipeline e responsável
 * da cópia, com o contato incluído e as atividades anteriores fora da cópia.
 */
export function DuplicarNegocio({
  negocio,
  pipeline,
  pipelines,
  responsaveis,
  aoFechar,
}: {
  negocio: Deal;
  pipeline: Pipeline;
  pipelines: Pipeline[];
  responsaveis: PipelinePerson[];
  aoConcluir: (novo: Deal) => void;
  aoFechar: () => void;
}) {
  const destinos = pipelines.length > 0 ? pipelines : [pipeline];
  const [nome, setNome] = useState(`${negocio.title} (cópia)`);
  const [pipelineId, setPipelineId] = useState(destinos.some((p) => p.id === negocio.pipelineId) ? negocio.pipelineId : (destinos[0]?.id ?? ""));
  const [responsavelId, setResponsavelId] = useState(negocio.owner.id);
  const opcoesDeResponsavel = responsaveis.some((pessoa) => pessoa.id === negocio.owner.id)
    ? responsaveis.map((pessoa) => ({ id: pessoa.id, nome: pessoa.name }))
    : [{ id: negocio.owner.id, nome: negocio.owner.name }, ...responsaveis.map((pessoa) => ({ id: pessoa.id, nome: pessoa.name }))];

  return (
    <PopupDeConfirmacao
      titulo="Duplicar negócio"
      mensagem={<>A cópia nasce com os dados abaixo. <br />O negócio original não muda.</>}
      tom="sucesso"
      icone={Plus}
      rotuloDaAcao="Criar cópia"
      rotuloDoVoltar="Cancelar"
      iconeDaAcao={Plus}
      acaoDesabilitada={!DUPLICAR_DISPONIVEL || nome.trim() === ""}
      aoConfirmar={() => {
        // Quando houver endpoint: criar a cópia e chamar `aoConcluir(novo)`.
      }}
      aoVoltar={aoFechar}
    >
      <CampoTextoDoPopup rotulo="Nome" icone={Type} valor={nome} aoMudar={setNome} limite={120} />
      <div className={estilos.camposEmLinha}>
        <CampoSeletorDoPopup rotulo="Pipeline" icone={Kanban} valor={pipelineId} aoMudar={setPipelineId} opcoes={destinos.map((p) => ({ id: p.id, nome: p.name }))} />
        <CampoSeletorDoPopup rotulo="Responsável" icone={User} valor={responsavelId} aoMudar={setResponsavelId} opcoes={opcoesDeResponsavel} />
      </div>
      <ListaDoPopup rotulo="O que entra na cópia">
        <LinhaDoPopup titulo="Contato" apoio={negocio.contact?.name ?? negocio.lead.name} selo={{ rotulo: "Incluir", tom: "verde" }} />
        <LinhaDoPopup titulo="Atividades anteriores" apoio="Permanecem no original" selo={{ rotulo: "Excluir da cópia", tom: "neutro" }} />
      </ListaDoPopup>
    </PopupDeConfirmacao>
  );
}
