"use client";

import { clientDealsResponseSchema, type ClientDealsResponse, type Deal, type LeadProposal, type LeadSolarProject } from "@plugga/shared";
import { useCallback, useEffect, useState } from "react";

import { enviar } from "../../../lib/clientes";

/** Negócio do cliente (o lead que já virou, ou foi vinculado ao, cliente) com o que as abas Projetos e Propostas precisam. */
export type NegocioDoCliente = {
  id: string;
  numero: number;
  titulo: string;
  pipelineId: string;
  pipelineNome: string;
  etapa: string;
  status: Deal["status"];
  /** O negócio está num pipeline do processo Solar. */
  solar: boolean;
  arquivado: boolean;
};

export type ProjetoDoCliente = { projeto: LeadSolarProject; negocio: NegocioDoCliente };
export type PropostaDoCliente = { proposta: LeadProposal; negocio: NegocioDoCliente };

export type DadosComerciais =
  | { estado: "carregando" }
  | { estado: "erro"; mensagem: string }
  | { estado: "pronto"; negocios: NegocioDoCliente[]; projetos: ProjetoDoCliente[]; propostas: PropostaDoCliente[]; falhas: number };

/** Link do negócio no Pipelines (abre a ficha do lead). */
export const hrefDoNegocio = (negocio: Pick<NegocioDoCliente, "pipelineId" | "id">) =>
  `/comercial/pipelines?pipeline=${negocio.pipelineId}&lead=${negocio.id}`;

async function carregarDadosDoCliente(clienteId: string, signal: AbortSignal): Promise<ClientDealsResponse> {
  const resposta = await enviar<unknown>(`/api/clientes/${clienteId}/negocios`, "GET", undefined, signal);
  const lido = resposta.ok ? clientDealsResponseSchema.safeParse(resposta.dados) : null;
  if (!lido?.success) throw new Error("Não foi possível carregar os negócios do cliente.");
  return lido.data;
}

function negociosDaResposta(deals: ClientDealsResponse["deals"]): NegocioDoCliente[] {
  return deals
    .map<NegocioDoCliente>((negocio) => ({
      id: negocio.id,
      numero: negocio.number,
      titulo: negocio.title,
      pipelineId: negocio.pipelineId,
      pipelineNome: negocio.pipelineName,
      etapa: negocio.stageName,
      status: negocio.status,
      solar: negocio.solar,
      arquivado: negocio.archived,
    }))
    .sort((a, b) => b.numero - a.numero);
}

/** Negócios, projetos e propostas do cliente, numa chamada só (`/clientes/:id/negocios`), já do mais recente ao mais antigo. */
export function useDadosComerciais(clienteId: string) {
  const [dados, setDados] = useState<DadosComerciais>({ estado: "carregando" });
  const [tentativa, setTentativa] = useState(0);
  const recarregar = useCallback(() => { setDados({ estado: "carregando" }); setTentativa((valor) => valor + 1); }, []);

  useEffect(() => {
    const controle = new AbortController();
    void (async () => {
      try {
        const { deals, projects, proposals, failures } = await carregarDadosDoCliente(clienteId, controle.signal);
        if (controle.signal.aborted) return;
        const negocios = negociosDaResposta(deals);
        const porId = new Map(negocios.map((negocio) => [negocio.id, negocio]));
        setDados({
          estado: "pronto",
          negocios,
          projetos: projects.flatMap(({ dealId, project }) => { const negocio = porId.get(dealId); return negocio ? [{ projeto: project, negocio }] : []; }),
          propostas: proposals.flatMap((proposta) => { const negocio = porId.get(proposta.dealId); return negocio ? [{ proposta, negocio }] : []; }),
          falhas: failures,
        });
      } catch (erro) {
        if (controle.signal.aborted) return;
        setDados({ estado: "erro", mensagem: erro instanceof Error ? erro.message : "Não foi possível carregar os dados do cliente." });
      }
    })();
    return () => controle.abort();
  }, [clienteId, tentativa]);

  return { dados, recarregar };
}
