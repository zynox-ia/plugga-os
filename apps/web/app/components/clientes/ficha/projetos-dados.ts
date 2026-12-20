"use client";

import type { ClientDealsResponse, Deal, LeadProposal, LeadSolarProject } from "@plugga/shared";
import { useCallback, useEffect, useState } from "react";

import { enviar } from "../../../lib/clientes";
import { carregarPropostas } from "../../../lib/propostas-lead";
import { listarProjetosSolaresDoLead } from "../../../lib/projetos-solares-lead";

/** Negócio do cliente (o lead que já virou, ou foi vinculado ao, cliente) com o que as abas Projetos e Propostas precisam. */
export type NegocioDoCliente = {
  id: string;
  numero: number;
  titulo: string;
  pipelineId: string;
  pipelineNome: string;
  etapa: string;
  status: Deal["status"];
  /** Só pipelines do processo Solar guardam projetos solares (a API recusa os demais). */
  solar: boolean;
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

async function carregarNegociosDoCliente(clienteId: string, signal: AbortSignal): Promise<NegocioDoCliente[]> {
  const resposta = await enviar<ClientDealsResponse>(`/api/clientes/${clienteId}/negocios`, "GET", undefined, signal);
  if (!resposta.ok) throw new Error("Não foi possível carregar os negócios do cliente.");
  return resposta.dados.deals
    .map<NegocioDoCliente>((negocio) => ({
      id: negocio.id,
      numero: negocio.number,
      titulo: negocio.title,
      pipelineId: negocio.pipelineId,
      pipelineNome: negocio.pipelineName,
      etapa: negocio.stageName,
      status: negocio.status,
      solar: negocio.solar,
    }))
    .sort((a, b) => b.numero - a.numero);
}

/**
 * Projetos e propostas do cliente: os negócios dele vêm de `/clientes/:id/negocios` e, de cada um, os projetos
 * (`/leads/:id/projetos-solares`, só pipelines Solar) e as propostas (`/leads/:id/propostas`).
 */
export function useDadosComerciais(clienteId: string) {
  const [dados, setDados] = useState<DadosComerciais>({ estado: "carregando" });
  const [tentativa, setTentativa] = useState(0);
  const recarregar = useCallback(() => { setDados({ estado: "carregando" }); setTentativa((valor) => valor + 1); }, []);

  useEffect(() => {
    const controle = new AbortController();
    void (async () => {
      try {
        const negocios = await carregarNegociosDoCliente(clienteId, controle.signal);
        let falhas = 0;
        const porNegocio = await Promise.all(negocios.map(async (negocio) => {
          const [projetos, propostas] = await Promise.all([
            (negocio.solar ? listarProjetosSolaresDoLead(negocio.id, controle.signal) : Promise.resolve([] as LeadSolarProject[])).catch((erro: unknown) => { if (controle.signal.aborted) throw erro; falhas += 1; return [] as LeadSolarProject[]; }),
            carregarPropostas(negocio.id, controle.signal).catch((erro: unknown) => { if (controle.signal.aborted) throw erro; falhas += 1; return [] as LeadProposal[]; }),
          ]);
          return {
            projetos: projetos.map<ProjetoDoCliente>((projeto) => ({ projeto, negocio })),
            propostas: propostas.map<PropostaDoCliente>((proposta) => ({ proposta, negocio })),
          };
        }));
        if (controle.signal.aborted) return;
        setDados({
          estado: "pronto",
          negocios,
          projetos: porNegocio.flatMap((item) => item.projetos).sort((a, b) => b.projeto.createdAt.localeCompare(a.projeto.createdAt)),
          propostas: porNegocio.flatMap((item) => item.propostas).sort((a, b) => b.proposta.createdAt.localeCompare(a.proposta.createdAt)),
          falhas,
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
