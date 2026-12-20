"use client";

import type { Deal, Pipeline, PipelinePerson } from "@plugga/shared";
import { useState } from "react";

import { enviar } from "../../lib/clientes";
import { negocioConvertido } from "../../lib/negocios";
import { EMPRESAS_POR_ID } from "../../lib/organizacao";
import { ArrowRight, Check, Info, Kanban, User } from "lucide-react";

import { Checkbox } from "../ui";
import { PopupDeConfirmacao } from "../ui/popup-de-confirmacao";
import { CampoSolar, SelecaoSolar } from "./campos-solar";
import { ErroSolar, GradeSolar } from "./modal-solar";
import estilos from "./transferir-negocio.module.css";

/**
 * Mover o negócio para outro pipeline, escolhendo a etapa. O negócio passa a
 * ser da empresa do destino; as etiquetas, que são do pipeline, ficam para trás.
 */
export function TransferirNegocio({
  pipelines,
  responsaveis,
  origem,
  negocio,
  podeAtribuir,
  aoConcluir,
  aoFechar,
}: {
  pipelines: Pipeline[];
  responsaveis: PipelinePerson[];
  origem: Pipeline;
  negocio: Deal;
  podeAtribuir: boolean;
  aoConcluir: (negocio: Deal) => void;
  aoFechar: () => void;
}) {
  const destinos = pipelines.filter((p) => p.id !== origem.id);
  const [destinoId, setDestinoId] = useState(destinos[0]?.id ?? "");
  const destino = destinos.find((p) => p.id === destinoId) ?? null;
  const [etapaId, setEtapaId] = useState(destinos[0]?.stages[0]?.id ?? "");
  const [converterEmCliente, setConverterEmCliente] = useState(Boolean(destinos[0]?.stages[0]?.asksClientConversion && !negocioConvertido(negocio)));
  const [responsavelId, setResponsavelId] = useState("");
  const [enviando, setEnviando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const responsavelNoDestino = responsaveis.some((m) => m.id === negocio.owner.id);
  const trocaEmpresa = destino !== null && destino.companyId !== origem.companyId;
  const etapaDestino = destino?.stages.find((stage) => stage.id === etapaId);
  const perguntaConversao = Boolean(etapaDestino?.asksClientConversion && !negocioConvertido(negocio));

  function escolherDestino(id: string) {
    const proximo = destinos.find((p) => p.id === id);
    setDestinoId(id);
    const primeiraEtapa = proximo?.stages[0];
    setEtapaId(primeiraEtapa?.id ?? "");
    setConverterEmCliente(Boolean(primeiraEtapa?.asksClientConversion && !negocioConvertido(negocio)));
    setResponsavelId("");
  }

  function escolherEtapa(id: string) {
    setEtapaId(id);
    const etapa = destino?.stages.find((stage) => stage.id === id);
    setConverterEmCliente(Boolean(etapa?.asksClientConversion && !negocioConvertido(negocio)));
  }

  async function confirmar() {
    if (!destino || (!responsavelNoDestino && (!podeAtribuir || !responsavelId))) return;
    setEnviando(true);
    setErro(null);
    const corpo = { pipelineId: destino.id, stageId: etapaId, ...(podeAtribuir && responsavelId ? { ownerId: responsavelId } : {}), convertToClient: perguntaConversao && converterEmCliente, version: negocio.version };
    const resposta = await enviar<Deal>(`/api/leads/${negocio.id}/transferencia`, "POST", corpo);
    setEnviando(false);
    if (resposta.ok) aoConcluir(resposta.dados);
    else setErro(resposta.erro.mensagem);
  }

  const semDestino = destinos.length === 0;
  const precisaResponsavel = !responsavelNoDestino && podeAtribuir && responsaveis.length > 0;
  return (
    <PopupDeConfirmacao
      titulo="Mover para outro pipeline"
      mensagem={<>{negocio.title} sai de {origem.name}<br />e vai para a etapa escolhida do destino.</>}
      tom="sucesso"
      icone={ArrowRight}
      rotuloDoVoltar="Cancelar"
      rotuloDaAcao={enviando ? "Movendo…" : "Confirmar mudança"}
      iconeDaAcao={Check}
      acaoDesabilitada={enviando || !destino || !etapaId || (!responsavelNoDestino && (!podeAtribuir || !responsavelId))}
      aoConfirmar={() => void confirmar()}
      aoVoltar={aoFechar}
    >
      {semDestino ? (
        <p className={estilos.nota}>Não há outro pipeline ativo que você alcance.</p>
      ) : (
        <>
          <GradeSolar>
            <CampoSolar rotulo="Pipeline atual" icone={Kanban} valor={origem.name} somenteLeitura />
            <SelecaoSolar rotulo="Destino" icone={Kanban} valor={destinoId} aoAlterar={escolherDestino}
              opcoes={destinos.map((p) => ({ value: p.id, label: `${p.name} · ${EMPRESAS_POR_ID[p.companyId].nome}` }))} />
          </GradeSolar>
          <SelecaoSolar rotulo="Etapa" icone={Kanban} valor={etapaId || undefined} aoAlterar={escolherEtapa}
            opcoes={(destino?.stages ?? []).map((e) => ({ value: e.id, label: e.name }))} />
          {perguntaConversao ? (
            <Checkbox
              label="Deseja converter este lead em cliente ao mover?"
              description="A negociação será encerrada como ganha e sairá do Kanban."
              checked={converterEmCliente}
              onChange={(evento) => setConverterEmCliente(evento.target.checked)}
            />
          ) : null}
          {!responsavelNoDestino && !podeAtribuir ? (
            <p className={estilos.nota}>Peça à gestão para escolher um responsável ativo para este negócio.</p>
          ) : !responsavelNoDestino && responsaveis.length === 0 ? (
            <p className={estilos.nota}>Nenhuma pessoa ativa com acesso ao CRM está disponível.</p>
          ) : precisaResponsavel ? (
            <SelecaoSolar rotulo="Novo responsável" icone={User} valor={responsavelId || undefined} aoAlterar={setResponsavelId} placeholder="Escolha alguém com acesso ao CRM"
              opcoes={responsaveis.map((m) => ({ value: m.id, label: m.name }))} />
          ) : null}
          {precisaResponsavel ? <p className={estilos.nota}>{negocio.owner.name} não está ativo ou não tem mais acesso ao CRM.</p> : null}
          {trocaEmpresa && destino ? (
            <p className={estilos.nota}><Info size={14} strokeWidth={1.3} absoluteStrokeWidth aria-hidden="true" />O negócio passa a ser da {EMPRESAS_POR_ID[destino.companyId].nome}. As etiquetas de {origem.name} não vão junto.</p>
          ) : null}
        </>
      )}
      {erro ? <ErroSolar>{erro}</ErroSolar> : null}
    </PopupDeConfirmacao>
  );
}
