"use client";

import { BarChart3, CalendarDays, Plug, Trash2 } from "lucide-react";

import { fasesPossiveis, ROTULO_DAS_FASES, trocarFases, type ContaDeEnergia } from "../../../lib/propostas-contas";
import { ROTULO_DO_MES } from "../../../lib/propostas-solar";
import { SeletorEmCartoes } from "../../financeiro/seletor-em-cartoes";
import { CampoDeMenu } from "../../suprimentos/menu-com-busca";
import { Button, CurrencyField, TextField } from "../../ui";
import { CampoNumerico } from "./campo-numerico";
import styles from "./contas.module.css";

const MODOS = [
  { value: "media" as const, titulo: "Média mensal", icone: <BarChart3 size={16} /> },
  { value: "meses" as const, titulo: "Mês a mês", icone: <CalendarDays size={16} /> },
];
const emReais = (centavos: number) => (centavos / 100).toFixed(2);

/**
 * Uma conta de energia da proposta: grupo e subgrupo (por ora só o B convencional), fases, distribuidora, % do crédito,
 * tarifa, Fio B, consumo mínimo (que acompanha as fases), consumo médio ou mês a mês e outras cobranças.
 */
export function ContaDeEnergiaForm({ conta, indice, podeRemover, tentou, aoMudar, aoRemover }: {
  conta: ContaDeEnergia;
  indice: number;
  podeRemover: boolean;
  tentou: boolean;
  aoMudar: (parcial: ContaDeEnergia) => void;
  aoRemover: () => void;
}) {
  const mudar = (parcial: Partial<ContaDeEnergia>) => aoMudar({ ...conta, ...parcial });
  const nome = conta.nome || `Conta ${indice + 1}`;
  return <article className={styles.conta} aria-label={`Conta de energia: ${nome}`}>
    <header className={styles.topo}>
      <span className={styles.icone} aria-hidden="true"><Plug size={16} /></span>
      <strong>{nome}</strong>
      <span className={styles.grupo}>Grupo B · Convencional</span>
      {podeRemover ? <Button variant="secondary" size="sm" iconOnly icon={<Trash2 size={14} />} aria-label={`Remover a conta ${nome}`} onClick={aoRemover} /> : null}
    </header>
    <div className={styles.campos}>
      <TextField label="Nome da conta" maxLength={40} value={conta.nome} onChange={(e) => mudar({ nome: e.target.value })} />
      <TextField label="Distribuidora" maxLength={60} value={conta.distribuidora} onChange={(e) => mudar({ distribuidora: e.target.value })} />
      <CampoDeMenu label="Fases" options={fasesPossiveis.map((f) => ({ value: f, label: ROTULO_DAS_FASES[f], icon: <Plug /> }))} value={conta.fases} icon={<Plug />} onChange={(f) => aoMudar(trocarFases(conta, f as ContaDeEnergia["fases"]))} />
      <CampoNumerico label="Consumo mínimo" sufixo="kWh/mês" max={10_000} valor={conta.consumoMinimoKwh} aoMudar={(consumoMinimoKwh) => mudar({ consumoMinimoKwh })} />
      <CampoNumerico label="% do crédito" sufixo="%" casas={0} max={100} valor={conta.creditoPct} aoMudar={(creditoPct) => mudar({ creditoPct })} />
      <div data-campo="tarifa"><CampoNumerico label="Tarifa" required prefixo="R$" sufixo="/kWh" casas={4} max={100} valor={conta.tarifa} aoMudar={(tarifa) => mudar({ tarifa })} {...(tentou && !(conta.tarifa > 0) ? { erro: "Informe a tarifa." } : {})} /></div>
      <CampoNumerico label="Fio B" prefixo="R$" sufixo="/kWh" casas={4} max={100} valor={conta.fioB} aoMudar={(fioB) => mudar({ fioB })} />
      <CurrencyField label="Outras cobranças por mês" mascaraDeCentavos maximoDeAlgarismos={9} value={emReais(conta.outrasCobrancas)} onValueChange={(v) => mudar({ outrasCobrancas: Math.round(Number(v || "0") * 100) })} />
    </div>
    <div className={styles.consumo} data-campo="consumo">
      <SeletorEmCartoes legenda={`Como informar o consumo da conta ${nome}`} nome={`modo-${conta.id}`} valor={conta.modoDeConsumo} opcoes={MODOS}
        aoMudar={(modoDeConsumo) => mudar(modoDeConsumo === "meses" && conta.consumoMeses.every((v) => v === 0) ? { modoDeConsumo, consumoMeses: Array.from({ length: 12 }, () => conta.consumoMedioKwh) } : { modoDeConsumo })} />
      {conta.modoDeConsumo === "media"
        ? <CampoNumerico label="Consumo médio mensal" required sufixo="kWh" max={10_000_000} valor={conta.consumoMedioKwh} aoMudar={(consumoMedioKwh) => mudar({ consumoMedioKwh })} {...(tentou && !(conta.consumoMedioKwh > 0) ? { erro: "Informe o consumo." } : {})} />
        : <div className={styles.meses}>{ROTULO_DO_MES.map((mes, i) => <CampoNumerico key={mes} label={mes} sufixo="kWh" max={10_000_000} valor={conta.consumoMeses[i] ?? 0}
            aoMudar={(v) => mudar({ consumoMeses: conta.consumoMeses.map((atual, k) => (k === i ? v : atual)) })} />)}</div>}
    </div>
  </article>;
}
