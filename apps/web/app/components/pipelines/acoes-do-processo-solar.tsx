"use client";

import { listLeadDocumentsResponseSchema, type Deal, type LeadDocument, type LeadProposal, type LeadSolarProject, type Pipeline, type SolarPendency } from "@plugga/shared";
import { CircleAlert, CircleCheck, FolderOpen, Package, PackageCheck } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { createPortal } from "react-dom";

import { formatarNumero } from "../../lib/format";
import { listarProjetosSolaresDoLead } from "../../lib/projetos-solares-lead";
import { carregarPropostas } from "../../lib/propostas-lead";
import { papelDaEtapaSolar, processoSolarAtivo } from "../../lib/processo-solar";
import estilos from "./acoes-do-processo-solar.module.css";
import { AceitesSolar } from "./aceites-solar";
import { CancelamentoAposAceiteSolar } from "./cancelamento-solar";
import { CompraBloqueadaSolar, EncaminharParaComprasSolar } from "./compras-solar";
import { DossieSolar } from "./dossie-solar";
import { EnvioParaContratosSolar } from "./envio-contratos-solar";
import { ReanaliseKitSolar, ValidacaoKitSolar } from "./validacao-kit-solar";

type Janela = "dossie" | "envio" | "kit" | "reanalise" | "aceites" | "compras" | "cancelamento" | null;

async function carregarDocumentos(negocioId: string, sinal: AbortSignal): Promise<LeadDocument[]> {
  const resposta = await fetch(`/api/leads/${encodeURIComponent(negocioId)}/documentos`, { cache: "no-store", signal: sinal });
  const lista = listLeadDocumentsResponseSchema.safeParse(await resposta.json().catch(() => null));
  return resposta.ok && lista.success ? lista.data.documents : [];
}

/**
 * Entrada dos pop-ups do processo Solar na Visão geral da ficha (Figma 245:117804 a 245:143260).
 * Só renderiza com o processo Solar ativo e na etapa certa: Documentos, Validação do Kit ou negócio ganho.
 */
export function AcoesDoProcessoSolar({ negocio, pipeline, pendencias = [], aoAtualizar }: {
  negocio: Deal; pipeline: Pipeline; pendencias?: SolarPendency[]; aoAtualizar?: () => void;
}) {
  const ativo = processoSolarAtivo(pipeline);
  const papel = ativo ? papelDaEtapaSolar(pipeline, negocio.stageId) : null;
  const aberto = negocio.status === "open";
  const ganho = negocio.status === "won";
  const relevante = ativo && ((aberto && (papel === "documentos" || papel === "validacaoKit")) || ganho);
  const [janela, setJanela] = useState<Janela>(null);
  const [projetos, setProjetos] = useState<LeadSolarProject[]>([]);
  const [propostas, setPropostas] = useState<LeadProposal[]>([]);
  const [documentos, setDocumentos] = useState<LeadDocument[]>([]);
  const [revisao, setRevisao] = useState(0);

  useEffect(() => {
    if (!relevante) return;
    const controle = new AbortController();
    void listarProjetosSolaresDoLead(negocio.id, controle.signal).then((lista) => { if (!controle.signal.aborted) setProjetos(lista); }).catch(() => undefined);
    void carregarPropostas(negocio.id, controle.signal).then((lista) => { if (!controle.signal.aborted) setPropostas(lista); }).catch(() => undefined);
    void carregarDocumentos(negocio.id, controle.signal).then((lista) => { if (!controle.signal.aborted) setDocumentos(lista); }).catch(() => undefined);
    return () => controle.abort();
  }, [relevante, negocio.id, revisao]);

  const atualizar = useCallback(() => { setRevisao((valor) => valor + 1); aoAtualizar?.(); }, [aoAtualizar]);
  if (!relevante) return null;

  const vigente = propostas.filter((proposta) => proposta.status === "generated" && !proposta.preservedByVisit).sort((a, b) => b.number - a.number || b.version - a.version)[0] ?? null;
  const potencia = projetos.map((projeto) => Number(projeto.estimatedPowerKwp)).filter((valor) => Number.isFinite(valor) && valor > 0).reduce((soma, valor) => soma + valor, 0);
  const kwp = potencia > 0 ? formatarNumero(potencia) : null;
  const fechar = () => setJanela(null);
  return <>
    <div className={estilos.acoes} role="group" aria-label="Ações do processo Solar">
      {aberto && papel === "documentos" ? <button type="button" className={estilos.botao} onClick={() => setJanela("dossie")}><FolderOpen size={16} strokeWidth={1.4} absoluteStrokeWidth aria-hidden="true" />Dossiê do negócio</button> : null}
      {aberto && papel === "validacaoKit" ? <>
        <button type="button" className={estilos.botao} onClick={() => setJanela("kit")}><PackageCheck size={16} strokeWidth={1.4} absoluteStrokeWidth aria-hidden="true" />Validação do kit</button>
        <button type="button" className={estilos.botao} disabled={!vigente} onClick={() => setJanela("aceites")}><CircleCheck size={16} strokeWidth={1.4} absoluteStrokeWidth aria-hidden="true" />Aceites da proposta</button>
        <button type="button" className={estilos.botao} onClick={() => setJanela("compras")}><Package size={16} strokeWidth={1.4} absoluteStrokeWidth aria-hidden="true" />Encaminhar para Compras</button>
      </> : null}
      {ganho ? <button type="button" className={estilos.botao} onClick={() => setJanela("cancelamento")}><CircleAlert size={16} strokeWidth={1.4} absoluteStrokeWidth aria-hidden="true" />Cancelamento após aceite</button> : null}
    </div>
    {janela && typeof document !== "undefined" ? createPortal(<>
    {janela === "dossie" ? <DossieSolar negocioId={negocio.id} nomeTitular={negocio.lead.name} documentos={documentos} projetos={projetos} proposta={vigente} aoAtualizar={atualizar} aoRevisarEnvio={() => setJanela("envio")} aoFechar={fechar} /> : null}
    {janela === "envio" ? <EnvioParaContratosSolar aoFechar={fechar} /> : null}
    {janela === "kit" ? <ValidacaoKitSolar kwp={kwp} aoReanalisar={() => setJanela("reanalise")} aoFechar={fechar} /> : null}
    {janela === "reanalise" ? <ReanaliseKitSolar aoFechar={fechar} /> : null}
    {janela === "aceites" && vigente ? <AceitesSolar proposta={vigente} cliente={negocio.contact?.name ?? negocio.lead.name} responsavel={negocio.owner.name} aoFechar={fechar} /> : null}
    {janela === "compras" && pendencias.length ? <CompraBloqueadaSolar pendencias={pendencias} aoVerPendencias={fechar} aoFechar={fechar} /> : null}
    {janela === "compras" && !pendencias.length ? <EncaminharParaComprasSolar kwp={kwp} proposta={vigente} aoFechar={fechar} /> : null}
    {janela === "cancelamento" ? <CancelamentoAposAceiteSolar aoFechar={fechar} /> : null}
    </>, document.body) : null}
  </>;
}
