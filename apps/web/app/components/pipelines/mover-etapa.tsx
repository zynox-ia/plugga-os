"use client";

import type { Activity, Deal, ListActivitiesResponse, Pipeline } from "@plugga/shared";
import { ArrowRight, Check, Kanban } from "lucide-react";
import { useEffect, useMemo, useState } from "react";

import { enviar } from "../../lib/clientes";
import { CampoSolar, SelecaoSolar } from "./campos-solar";
import { ErroSolar, GradeSolar, LinhaSolar, ListaSolar, ModalSolar } from "./modal-solar";

const dataCurta = new Intl.DateTimeFormat("pt-BR", { day: "numeric", month: "short", timeZone: "America/Manaus" });

/** Tarefas reais do negócio, como no Figma: a última concluída e a próxima pendente (duas linhas). */
function tarefasParaMostrar(atividades: Activity[]) {
  const concluidas = atividades.filter((a) => a.currentRound.status === "done").sort((a, b) => (b.currentRound.completedAt ?? "").localeCompare(a.currentRound.completedAt ?? ""));
  const pendentes = atividades.filter((a) => a.currentRound.status !== "done").sort((a, b) => (a.currentRound.dueAt ?? "9").localeCompare(b.currentRound.dueAt ?? "9"));
  return [...concluidas.slice(0, 1), ...pendentes.slice(0, 1)];
}

/**
 * Mover negócio de etapa (Figma 245:100873 desktop, 245:100959 mobile): etapa atual, destino e as tarefas
 * do negócio. Quem chama aplica a regra de mover (`aoMover`); aqui só se escolhe o destino e se confirma.
 */
export function MoverEtapaDoNegocio({ negocio, pipeline, aoMover, aoFechar }: {
  negocio: Deal;
  pipeline: Pipeline;
  /** Move o negócio; `aoRecusar` recebe a mensagem se o servidor recusar. Devolve o negócio atualizado ou `null`. */
  aoMover: (etapaId: string, aoRecusar: (mensagem: string) => void) => Promise<Deal | null>;
  aoFechar: () => void;
}) {
  const etapas = useMemo(() => [...pipeline.stages].sort((a, b) => a.position - b.position), [pipeline.stages]);
  const atual = etapas.find((etapa) => etapa.id === negocio.stageId) ?? null;
  const destinos = etapas.filter((etapa) => etapa.id !== negocio.stageId);
  const proxima = etapas[etapas.findIndex((etapa) => etapa.id === negocio.stageId) + 1];
  const [destinoId, setDestinoId] = useState(proxima?.id ?? destinos[0]?.id ?? "");
  const [enviando, setEnviando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const [atividades, setAtividades] = useState<Activity[]>([]);

  useEffect(() => {
    const controle = new AbortController();
    void enviar<ListActivitiesResponse>(`/api/atividades?scope=target&dealId=${encodeURIComponent(negocio.id)}&bucket=all&limit=30`, "GET", undefined, controle.signal)
      .then((resposta) => { if (resposta.ok && !controle.signal.aborted) setAtividades(resposta.dados.activities); });
    return () => controle.abort();
  }, [negocio.id]);

  const tarefas = tarefasParaMostrar(atividades);

  async function confirmar() {
    if (!destinoId || enviando) return;
    setEnviando(true);
    setErro(null);
    const atualizado = await aoMover(destinoId, setErro);
    setEnviando(false);
    if (atualizado) aoFechar();
  }

  return (
    <ModalSolar titulo="Mover negócio" descricao={<>{negocio.title} sai de {atual?.name ?? "esta etapa"}<br />e vai para a etapa escolhida.</>} icone={ArrowRight}
      aoFechar={aoFechar} rotuloDaAcao={enviando ? "Movendo…" : "Confirmar mudança"} iconeDaAcao={Check} aoConfirmar={() => void confirmar()} acaoDesabilitada={!destinoId} ocupado={enviando}>
      <GradeSolar>
        <CampoSolar rotulo="Etapa atual" icone={Kanban} valor={atual?.name ?? ""} somenteLeitura />
        <SelecaoSolar rotulo="Destino" icone={Kanban} valor={destinoId || undefined} aoAlterar={setDestinoId} placeholder="Escolha a etapa"
          opcoes={destinos.map((etapa) => ({ value: etapa.id, label: etapa.name }))} />
      </GradeSolar>
      {tarefas.length > 0 ? (
        <ListaSolar rotulo="Tarefas do negócio">
          {tarefas.map((atividade) => atividade.currentRound.status === "done"
            ? <LinhaSolar key={atividade.id} titulo={atividade.title} detalhe={atividade.currentRound.outcome?.summary} selo={{ texto: "Concluído", tom: "verde" }} />
            : <LinhaSolar key={atividade.id} titulo={atividade.title} detalhe={atividade.currentRound.dueAt ? `Prazo: ${dataCurta.format(new Date(atividade.currentRound.dueAt)).replace(/\s+de\s+/i, " ").replace(/\.$/, "")}` : undefined} selo={atividade.currentRound.status === "doing" ? { texto: "Em andamento", tom: "ambar" } : undefined} />)}
        </ListaSolar>
      ) : null}
      {erro ? <ErroSolar>{erro}</ErroSolar> : null}
    </ModalSolar>
  );
}
