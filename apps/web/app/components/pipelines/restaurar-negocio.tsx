"use client";

import type { Deal, Pipeline } from "@plugga/shared";
import { Flag, History, Kanban } from "lucide-react";
import { useState } from "react";

import { restaurarNegocio } from "../../lib/negocios-arquivo";
import { PopupDeConfirmacao } from "../ui/popup-de-confirmacao";
import { CampoSeletorDoPopup, ErroDoPopup, LinhaDoPopup, ListaDoPopup } from "./campos-do-popup-em-lote";
import estilos from "./acoes-em-lote.module.css";

/**
 * Pop-up "Restaurar negócio" (Figma 245:101852 desktop e 245:101935 mobile).
 * A API (POST /leads/:id/restaurar) devolve o negócio à mesma etapa em que foi arquivado: pipeline e etapa
 * mostram os dados reais do negócio, sem edição, até a API aceitar outro destino.
 */
export function RestaurarNegocio({
  negocio,
  pipeline,
  pipelines,
  aoConcluir,
  aoFechar,
}: {
  negocio: Deal;
  pipeline: Pipeline;
  pipelines: Pipeline[];
  aoConcluir: (negocio: Deal) => void;
  aoFechar: () => void;
}) {
  const destinos = pipelines.length > 0 ? pipelines : [pipeline];
  const destino = destinos.find((p) => p.id === negocio.pipelineId) ?? pipeline;
  const [erro, setErro] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);
  const codigo = `PLU-${String(negocio.number).padStart(4, "0")}`;

  async function confirmar() {
    if (enviando) return;
    setEnviando(true);
    setErro(null);
    const resposta = await restaurarNegocio(negocio.id, negocio.version === undefined ? {} : { version: negocio.version });
    setEnviando(false);
    if (!resposta.ok) return setErro(resposta.erro.mensagem);
    aoConcluir(resposta.dados);
    aoFechar();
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
      acaoDesabilitada={enviando}
      aoConfirmar={() => void confirmar()}
      aoVoltar={aoFechar}
    >
      <ListaDoPopup rotulo="Negócio a restaurar">
        <LinhaDoPopup titulo={negocio.title} apoio={`${codigo} · ${negocio.lead.mainInterest || negocio.lead.companyName || negocio.lead.name}`} selo={{ rotulo: "Arquivado", tom: "neutro" }} />
      </ListaDoPopup>
      <div className={estilos.camposEmLinha}>
        <CampoSeletorDoPopup rotulo="Pipeline" icone={Kanban} valor={destino.id} aoMudar={() => undefined} opcoes={destinos.map((p) => ({ id: p.id, nome: p.name }))} desabilitado />
        <CampoSeletorDoPopup rotulo="Etapa" icone={Flag} valor={negocio.stageId} aoMudar={() => undefined} opcoes={destino.stages.map((etapa) => ({ id: etapa.id, nome: etapa.name }))} desabilitado />
      </div>
      <ErroDoPopup mensagem={erro} />
    </PopupDeConfirmacao>
  );
}
