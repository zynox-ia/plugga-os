"use client";

import { UserRound } from "lucide-react";

import { ROTULO_DA_ETAPA_DO_LEAD, type CidadeDaProposta, type LeadParaProposta } from "../../../lib/propostas";
import { ROTULO_DA_INSTALACAO } from "../../../lib/propostas-contas";
import { aoEscolherLead, type RascunhoDaProposta } from "../../../lib/propostas-rascunho";
import type { ErroDoKit } from "../../../lib/propostas-solar";
import { EmpresaComPonto } from "../../suprimentos/empresa";
import { CampoDeMenu } from "../../suprimentos/menu-com-busca";
import visao from "../../pipelines/resumo-do-lead.module.css";

export type PropsDaEtapa = {
  r: RascunhoDaProposta;
  /** Troca o rascunho inteiro (quando a mudança mexe em vários campos). */
  trocar: (novo: RascunhoDaProposta) => void;
  mudar: (parcial: Partial<RascunhoDaProposta>) => void;
  leads: readonly LeadParaProposta[];
  cidades: readonly CidadeDaProposta[];
  /** Depois de tentar seguir com algo faltando, os campos que faltam mostram o erro. */
  tentou: boolean;
  /** O kit que as etapas montam não vale (sem módulo, sem inversor ou com capacidade curta). */
  erroDoKit: ErroDoKit | null;
};

/** 1. Lead ou cliente: a proposta parte de um lead do CRM, que traz o projeto, a cidade, a instalação e as contas de energia. */
export function EtapaLead({ r, trocar, leads, cidades, tentou, travado }: PropsDaEtapa & { travado: boolean }) {
  const lead = leads.find((l) => l.id === r.leadId);
  const cidade = cidades.find((c) => c.id === lead?.cidadeId);
  return <div className={visao.resumo}>
    <section className={visao.secao} aria-labelledby="etapa-lead">
      <h3 id="etapa-lead">Lead ou cliente</h3>
      <div data-campo="leadId">
        <CampoDeMenu label="Lead ou cliente" required disabled={travado} icon={<UserRound />} placeholder="Selecione o lead ou cliente" sempreComBusca dicaDaBusca="Buscar lead ou cliente…"
          options={leads.map((l) => ({ value: l.id, label: l.nome, icon: <UserRound />, description: `${l.projeto} · ${ROTULO_DA_ETAPA_DO_LEAD[l.etapa]}` }))} value={r.leadId || undefined}
          {...(tentou && !r.leadId ? { error: "Escolha o lead ou cliente." } : {})}
          onChange={(id) => { const escolhido = leads.find((l) => l.id === id); if (escolhido && id !== r.leadId) trocar(aoEscolherLead(r, escolhido, cidades)); }} />
      </div>
    </section>
    {lead ? <section className={visao.secao} aria-labelledby="etapa-lead-dados">
      <h3 id="etapa-lead-dados">Do lead</h3>
      <dl className={visao.grade}>
        <div><dt>Lead ou cliente</dt><dd>{lead.nome}</dd></div>
        <div><dt>Projeto</dt><dd>{lead.projeto}</dd></div>
        <div><dt>Etapa no pipeline</dt><dd>{ROTULO_DA_ETAPA_DO_LEAD[lead.etapa]}</dd></div>
        <div><dt>Empresa</dt><dd><EmpresaComPonto empresa={lead.empresa} /></dd></div>
        <div><dt>Cidade</dt><dd>{cidade ? `${cidade.nome}/${cidade.uf}` : "—"}</dd></div>
        <div><dt>Instalação</dt><dd>{ROTULO_DA_INSTALACAO[lead.tipoDeInstalacao]} · {lead.tipoDeTelhado}</dd></div>
      </dl>
    </section> : null}
  </div>;
}
