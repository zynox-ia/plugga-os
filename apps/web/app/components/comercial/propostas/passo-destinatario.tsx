"use client";

import { Building2, Kanban, MapPin, Sun, UserRound, Users, Home } from "lucide-react";

import { ROTULO_DA_INSTALACAO, tiposDeInstalacao } from "../../../lib/propostas-contas";
import { aoEscolherCidade, aoEscolherLead, RESPONSAVEL_PADRAO, trocarTipoDeInstalacao } from "../../../lib/propostas-rascunho";
import { CampoDeSelecao, CampoDeTexto } from "./campos";
import styles from "./passos.module.css";
import type { PropsDoPasso } from "./tipos-do-assistente";

const ICONE = { size: 20, strokeWidth: 1.3, absoluteStrokeWidth: true } as const;

/** 1. Destinatário (Figma 07A): o lead ou cliente, o responsável, a empresa, o projeto, a cidade e o tipo de instalação. */
export function PassoDestinatario({ r, trocar, mudar, leads, cidades, propostas, tentou, travado }: PropsDoPasso) {
  const lead = leads.find((l) => l.id === r.leadId);
  const responsaveis = [...new Set([RESPONSAVEL_PADRAO, ...propostas.map((p) => p.responsavel)])];
  return <div className={styles.passo}>
    <div className={styles.campos}>
      <div data-campo="leadId"><CampoDeSelecao rotulo="Cliente" icone={<UserRound {...ICONE} />} valor={r.leadId} desabilitado={travado} marcador="Selecione o lead ou cliente"
        erro={tentou && !r.leadId ? "Escolha o cliente." : undefined}
        opcoes={leads.map((l) => ({ value: l.id, label: l.nome }))}
        aoMudar={(id) => { const escolhido = leads.find((l) => l.id === id); if (escolhido && id !== r.leadId) trocar(aoEscolherLead(r, escolhido, cidades)); }} /></div>
      <CampoDeSelecao rotulo="Responsável" icone={<Users {...ICONE} />} valor={r.responsavel} desabilitado={travado}
        opcoes={responsaveis.map((nome) => ({ value: nome, label: nome }))} aoMudar={(responsavel) => mudar({ responsavel })} />
      <CampoDeSelecao rotulo="Empresa" icone={<Building2 {...ICONE} />} valor={r.empresa} desabilitado={travado}
        opcoes={[{ value: "plugga", label: "Plugga" }, { value: "waze", label: "Waze Energia" }]} aoMudar={(empresa) => mudar({ empresa: empresa as typeof r.empresa })} />
      <CampoDeTexto rotulo="Projeto" icone={<Sun {...ICONE} />} value={lead?.projeto ?? ""} readOnly placeholder="Vem do cliente escolhido" />
      <div data-campo="cidadeId"><CampoDeSelecao rotulo="Cidade" icone={<MapPin {...ICONE} />} valor={r.cidadeId} marcador="Selecione a cidade"
        erro={tentou && !r.cidadeId ? "Escolha a cidade." : undefined}
        opcoes={cidades.map((c) => ({ value: c.id, label: `${c.nome} · ${c.uf}` }))}
        aoMudar={(id) => { const escolhida = cidades.find((c) => c.id === id); if (escolhida) trocar(aoEscolherCidade(r, escolhida)); }} /></div>
      <CampoDeSelecao rotulo="Instalação" icone={<Home {...ICONE} />} valor={r.tipoDeInstalacao}
        opcoes={tiposDeInstalacao.map((t) => ({ value: t, label: ROTULO_DA_INSTALACAO[t] }))} aoMudar={(tipo) => trocar(trocarTipoDeInstalacao(r, tipo as typeof r.tipoDeInstalacao))} />
    </div>
    {lead ? <div className={styles.aviso}>
      <span className={styles.avisoIcone} aria-hidden="true"><Kanban size={18} strokeWidth={1.3} absoluteStrokeWidth /></span>
      <div className={styles.avisoTexto}>
        <strong>Negócio vinculado</strong>
        <span>A proposta ficará na ficha deste lead, no pipeline Solar.</span>
      </div>
    </div> : null}
  </div>;
}
