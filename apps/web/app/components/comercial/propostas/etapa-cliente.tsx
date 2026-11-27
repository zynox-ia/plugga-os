"use client";

import { BarChart3, CalendarDays, FolderKanban, UserRound, MapPin, Home } from "lucide-react";

import type { ErroDoKit } from "../../../lib/propostas-solar";
import { aoEscolherCidade, aoEscolherProjeto, consumoDoRascunho, trocarModoDeConsumo, type RascunhoDaProposta } from "../../../lib/propostas-rascunho";
import { ROTULO_DO_MES } from "../../../lib/propostas-solar";
import { TIPOS_DE_TELHADO, type CidadeDaProposta, type ClienteParaProposta } from "../../../lib/propostas";
import { SeletorEmCartoes } from "../../financeiro/seletor-em-cartoes";
import { PontoDaEmpresa } from "../../suprimentos/empresa";
import { CampoDeMenu } from "../../suprimentos/menu-com-busca";
import { TextField } from "../../ui";
import visao from "../../pipelines/resumo-do-lead.module.css";
import { CampoNumerico } from "./campo-numerico";
import styles from "./nova-proposta.module.css";

export type PropsDaEtapa = {
  r: RascunhoDaProposta;
  /** Troca o rascunho inteiro (quando a mudança mexe em vários campos). */
  trocar: (novo: RascunhoDaProposta) => void;
  mudar: (parcial: Partial<RascunhoDaProposta>) => void;
  clientes: readonly ClienteParaProposta[];
  cidades: readonly CidadeDaProposta[];
  /** Depois de tentar seguir com algo faltando, os campos que faltam mostram o erro. */
  tentou: boolean;
  /** O kit que as etapas montam não vale (sem módulo, sem inversor ou com capacidade curta). */
  erroDoKit: ErroDoKit | null;
};

const EMPRESAS = [
  { value: "waze" as const, titulo: "Waze Energia", icone: <PontoDaEmpresa empresa="waze" /> },
  { value: "plugga" as const, titulo: "Plugga", icone: <PontoDaEmpresa empresa="plugga" /> },
];

/** 1. Cliente e projeto: a empresa que propõe, o cliente e o projeto, os dois de listas. */
export function EtapaCliente({ r, trocar, mudar, clientes, cidades, tentou, travado }: PropsDaEtapa & { travado: boolean }) {
  const cliente = clientes.find((c) => c.id === r.clienteId);
  return <div className={visao.resumo}>
    <section className={visao.secao} aria-labelledby="etapa-empresa">
      <h3 id="etapa-empresa">Empresa</h3>
      <SeletorEmCartoes legenda="Empresa que faz a proposta" nome="empresa-da-proposta" valor={r.empresa} aoMudar={(empresa) => { if (!travado) mudar({ empresa }); }} opcoes={EMPRESAS} />
    </section>
    <section className={visao.secao} aria-labelledby="etapa-quem">
      <h3 id="etapa-quem">Cliente e projeto</h3>
      <div className={styles.campos}>
        <div data-campo="clienteId"><CampoDeMenu label="Cliente" required disabled={travado} options={clientes.map((c) => ({ value: c.id, label: c.nome, icon: <UserRound /> }))} value={r.clienteId || undefined} icon={<UserRound />}
          placeholder="Selecione o cliente" sempreComBusca dicaDaBusca="Buscar cliente…" {...(tentou && !r.clienteId ? { error: "Escolha o cliente." } : {})}
          onChange={(id) => { if (id !== r.clienteId) trocar({ ...r, clienteId: id, projetoId: "" }); }} /></div>
        <div data-campo="projetoId"><CampoDeMenu label="Projeto" required disabled={travado || !cliente} options={(cliente?.projetos ?? []).map((p) => ({ value: p.id, label: p.nome, icon: <FolderKanban />, description: `${cidades.find((c) => c.id === p.cidadeId)?.nome ?? ""} · ${p.tipoDeTelhado}` }))}
          value={r.projetoId || undefined} icon={<FolderKanban />} placeholder={cliente ? "Selecione o projeto" : "Escolha o cliente primeiro"} {...(tentou && !r.projetoId ? { error: "Escolha o projeto." } : {})}
          onChange={(id) => { const projeto = cliente?.projetos.find((p) => p.id === id); if (cliente && projeto) trocar(aoEscolherProjeto(r, cliente, projeto, cidades)); }} /></div>
      </div>
    </section>
  </div>;
}

const MODOS = [
  { value: "media" as const, titulo: "Média mensal", icone: <BarChart3 size={16} /> },
  { value: "meses" as const, titulo: "12 meses da fatura", icone: <CalendarDays size={16} /> },
];

/** 2. Consumo: a média ou os 12 meses, a tarifa, a cidade (que traz a irradiação), a distribuidora e o telhado. */
export function EtapaConsumo({ r, trocar, mudar, cidades, tentou }: PropsDaEtapa) {
  const meses = consumoDoRascunho(r);
  return <div className={visao.resumo}>
    <section className={visao.secao} aria-labelledby="etapa-consumo">
      <h3 id="etapa-consumo">Consumo de energia</h3>
      <SeletorEmCartoes legenda="Como informar o consumo" nome="modo-de-consumo" valor={r.modoDeConsumo} aoMudar={(modo) => trocar(trocarModoDeConsumo(r, modo))} opcoes={MODOS} />
      {r.modoDeConsumo === "media"
        ? <div className={styles.campos} data-campo="consumo"><CampoNumerico label="Consumo médio mensal" required sufixo="kWh" max={10_000_000} valor={r.consumoMedioKwh} aoMudar={(consumoMedioKwh) => mudar({ consumoMedioKwh })} {...(tentou && !(r.consumoMedioKwh > 0) ? { erro: "Informe o consumo." } : {})} /></div>
        : <div className={styles.meses}>{ROTULO_DO_MES.map((mes, i) => <CampoNumerico key={mes} label={mes} sufixo="kWh" max={10_000_000} valor={meses[i] ?? 0}
            aoMudar={(v) => mudar({ consumoMeses: r.consumoMeses.map((atual, k) => (k === i ? v : atual)) })} />)}</div>}
    </section>
    <section className={visao.secao} aria-labelledby="etapa-local">
      <h3 id="etapa-local">Local e tarifa</h3>
      <div className={styles.campos}>
        <div data-campo="cidadeId"><CampoDeMenu label="Cidade" required options={cidades.map((c) => ({ value: c.id, label: `${c.nome}/${c.uf}`, icon: <MapPin /> }))} value={r.cidadeId || undefined} icon={<MapPin />}
          placeholder="Selecione a cidade" sempreComBusca dicaDaBusca="Buscar cidade…" {...(tentou && !r.cidadeId ? { error: "Escolha a cidade." } : {})}
          onChange={(id) => { const cidade = cidades.find((c) => c.id === id); if (cidade) trocar(aoEscolherCidade(r, cidade)); }} /></div>
        <TextField label="Distribuidora" maxLength={60} value={r.distribuidora} onChange={(e) => mudar({ distribuidora: e.target.value })} />
        <div data-campo="tarifa"><CampoNumerico label="Tarifa" required prefixo="R$" sufixo="/kWh" casas={4} max={100} valor={r.tarifa} aoMudar={(tarifa) => mudar({ tarifa })} {...(tentou && !(r.tarifa > 0) ? { erro: "Informe a tarifa." } : {})} /></div>
        <CampoDeMenu label="Telhado ou estrutura" options={TIPOS_DE_TELHADO.map((t) => ({ value: t, label: t, icon: <Home /> }))} value={r.tipoDeTelhado || undefined} icon={<Home />} placeholder="Selecione o tipo" onChange={(tipoDeTelhado) => mudar({ tipoDeTelhado })} />
      </div>
    </section>
  </div>;
}
