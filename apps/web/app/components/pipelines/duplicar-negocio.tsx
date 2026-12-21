"use client";

import type { Deal, Pipeline, PipelinePerson } from "@plugga/shared";
import { Kanban, Plus, Type, User } from "lucide-react";
import { useState } from "react";

import { duplicarNegocio } from "../../lib/negocios-arquivo";
import { useSessionUser } from "../../lib/use-session-user";
import { PopupDeConfirmacao } from "../ui/popup-de-confirmacao";
import { CampoSeletorDoPopup, CampoTextoDoPopup, ErroDoPopup, LinhaDoPopup, ListaDoPopup } from "./campos-do-popup-em-lote";
import estilos from "./acoes-em-lote.module.css";

/**
 * Pop-up "Duplicar negócio" (Figma 245:101985 desktop e 245:102078 mobile): nome, pipeline e responsável
 * da cópia, com o contato incluído e as atividades anteriores fora da cópia.
 * A API (POST /leads/:id/duplicar) cria a cópia "(cópia)" no mesmo pipeline e com quem duplica como responsável:
 * os três campos mostram exatamente isso, sem edição, até a API aceitar nome, pipeline e responsável.
 */
export function DuplicarNegocio({
  negocio,
  pipeline,
  pipelines,
  responsaveis,
  aoConcluir,
  aoFechar,
}: {
  negocio: Deal;
  pipeline: Pipeline;
  pipelines: Pipeline[];
  responsaveis: PipelinePerson[];
  aoConcluir: (novo: Deal) => void;
  aoFechar: () => void;
}) {
  const { usuario } = useSessionUser();
  const destinos = pipelines.length > 0 ? pipelines : [pipeline];
  const pipelineId = destinos.some((p) => p.id === negocio.pipelineId) ? negocio.pipelineId : (destinos[0]?.id ?? "");
  // Quem duplica vira o responsável da cópia.
  const responsavelId = usuario?.id ?? negocio.owner.id;
  const responsavelNome = usuario?.name ?? negocio.owner.name;
  const [erro, setErro] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);
  const opcoesDeResponsavel = responsaveis.some((pessoa) => pessoa.id === responsavelId)
    ? responsaveis.map((pessoa) => ({ id: pessoa.id, nome: pessoa.name }))
    : [{ id: responsavelId, nome: responsavelNome }, ...responsaveis.map((pessoa) => ({ id: pessoa.id, nome: pessoa.name }))];

  async function confirmar() {
    if (enviando) return;
    setEnviando(true);
    setErro(null);
    const resposta = await duplicarNegocio(negocio.id);
    setEnviando(false);
    if (!resposta.ok) return setErro(resposta.erro.mensagem);
    aoConcluir(resposta.dados);
    aoFechar();
  }

  return (
    <PopupDeConfirmacao
      titulo="Duplicar negócio"
      mensagem={<>A cópia nasce com os dados abaixo. <br />O negócio original não muda.</>}
      tom="sucesso"
      icone={Plus}
      rotuloDaAcao="Criar cópia"
      rotuloDoVoltar="Cancelar"
      iconeDaAcao={Plus}
      acaoDesabilitada={enviando}
      aoConfirmar={() => void confirmar()}
      aoVoltar={aoFechar}
    >
      <CampoTextoDoPopup rotulo="Nome" icone={Type} valor={`${negocio.title} (cópia)`} aoMudar={() => undefined} limite={120} desabilitado />
      <div className={estilos.camposEmLinha}>
        <CampoSeletorDoPopup rotulo="Pipeline" icone={Kanban} valor={pipelineId} aoMudar={() => undefined} opcoes={destinos.map((p) => ({ id: p.id, nome: p.name }))} desabilitado />
        <CampoSeletorDoPopup rotulo="Responsável" icone={User} valor={responsavelId} aoMudar={() => undefined} opcoes={opcoesDeResponsavel} desabilitado />
      </div>
      <ListaDoPopup rotulo="O que entra na cópia">
        <LinhaDoPopup titulo="Contato" apoio={negocio.contact?.name ?? negocio.lead.name} selo={{ rotulo: "Incluir", tom: "verde" }} />
        <LinhaDoPopup titulo="Atividades anteriores" apoio="Permanecem no original" selo={{ rotulo: "Excluir da cópia", tom: "neutro" }} />
      </ListaDoPopup>
      <ErroDoPopup mensagem={erro} />
    </PopupDeConfirmacao>
  );
}
