"use client";

import type { Premissas } from "../../../lib/propostas-premissas";
import { Switch, TextField } from "../../ui";
import { CampoNumerico } from "./campo-numerico";
import styles from "./nova-proposta.module.css";

/**
 * O bloco "Premissas": tudo o que as contas de geração, economia e retorno assumem, editável. O que muda os
 * números do dia a dia fica à vista (perdas, simultaneidade, degradação, inflação da energia, início da operação,
 * OPEX, troca do inversor, ICMS e TMA); o impacto ambiental fica recolhido.
 */
export function BlocoDePremissas({ premissas: p, aoMudar, erroDoModulo }: { premissas: Premissas; aoMudar: (parcial: Partial<Premissas>) => void; erroDoModulo?: string }) {
  const percentual = { sufixo: "%", escala: 100 } as const;
  return <div className={styles.grupos}>
    <div className={styles.premissas}>
      <CampoNumerico label="Irradiação média" sufixo="kWh/m²/dia" casas={2} max={12} valor={p.irradiacao} aoMudar={(irradiacao) => aoMudar({ irradiacao })} />
      <CampoNumerico label="Perdas do sistema" {...percentual} casas={0} max={90} valor={p.perdas} aoMudar={(perdas) => aoMudar({ perdas })} />
      <div data-campo="potenciaDoModulo"><CampoNumerico label="Potência do módulo" sufixo="Wp" max={1000} valor={p.potenciaDoModuloWp} aoMudar={(potenciaDoModuloWp) => aoMudar({ potenciaDoModuloWp })} {...(erroDoModulo ? { erro: erroDoModulo } : {})} /></div>
      <CampoNumerico label="Simultaneidade" {...percentual} casas={2} max={100} valor={p.simultaneidade} aoMudar={(simultaneidade) => aoMudar({ simultaneidade })} />
      <CampoNumerico label="Degradação no 1º ano" {...percentual} casas={1} max={10} valor={p.degradacaoPrimeiroAno} aoMudar={(degradacaoPrimeiroAno) => aoMudar({ degradacaoPrimeiroAno })} />
      <CampoNumerico label="Degradação por ano depois" {...percentual} casas={1} max={5} valor={p.degradacaoAnual} aoMudar={(degradacaoAnual) => aoMudar({ degradacaoAnual })} />
      <CampoNumerico label="Inflação da energia" sufixo="% ao ano" escala={100} casas={1} max={30} valor={p.inflacaoDaEnergia} aoMudar={(inflacaoDaEnergia) => aoMudar({ inflacaoDaEnergia })} />
      <TextField label="Início da operação" type="month" value={p.inicioDaOperacao} min="2026-01" max="2040-12" onChange={(e) => { if (e.target.value) aoMudar({ inicioDaOperacao: e.target.value }); }} />
      <CampoNumerico label="OPEX" sufixo="% do valor ao ano" escala={100} casas={2} max={10} valor={p.opexAnual} aoMudar={(opexAnual) => aoMudar({ opexAnual })} />
      <CampoNumerico label="Troca do inversor" sufixo="% do valor" escala={100} casas={0} max={100} valor={p.trocaDoInversorPct} aoMudar={(trocaDoInversorPct) => aoMudar({ trocaDoInversorPct })} />
      <CampoNumerico label="Troca do inversor a cada" sufixo="anos" max={25} valor={p.trocaDoInversorAnos} aoMudar={(trocaDoInversorAnos) => aoMudar({ trocaDoInversorAnos: Math.round(trocaDoInversorAnos) })} />
      <CampoNumerico label="Fio B a partir de 2029 (hipótese)" sufixo="% do valor cheio" escala={100} casas={0} max={100} valor={p.fioBDe2029} aoMudar={(fioBDe2029) => aoMudar({ fioBDe2029 })} />
      <CampoNumerico label="TMA do VPL" sufixo="% ao ano" escala={100} casas={1} max={50} valor={p.tma} aoMudar={(tma) => aoMudar({ tma })} />
    </div>
    <div className={styles.icms}>
      <Switch label="ICMS sobre a energia compensada" checked={p.icmsNaCompensada} onChange={(e) => aoMudar({ icmsNaCompensada: e.target.checked })} />
      {p.icmsNaCompensada ? <CampoNumerico label="ICMS" {...percentual} casas={1} max={40} valor={p.icmsPct} aoMudar={(icmsPct) => aoMudar({ icmsPct })} /> : null}
    </div>
    <details className={styles.recolhido}>
      <summary>Impacto ambiental</summary>
      <div className={styles.premissas}>
        <CampoNumerico label="CO₂ evitado por kWh" sufixo="kg" casas={4} max={2} valor={p.fatorDeEmissaoKgKwh} aoMudar={(fatorDeEmissaoKgKwh) => aoMudar({ fatorDeEmissaoKgKwh })} />
        <CampoNumerico label="CO₂ que uma árvore absorve" sufixo="kg" max={10_000} valor={p.kgDeCO2PorArvore} aoMudar={(kgDeCO2PorArvore) => aoMudar({ kgDeCO2PorArvore })} />
        <CampoNumerico label="Custo de plantar uma árvore" prefixo="R$" casas={2} escala={0.01} max={10_000} valor={p.custoDaArvore} aoMudar={(c) => aoMudar({ custoDaArvore: Math.round(c) })} />
      </div>
    </details>
  </div>;
}
