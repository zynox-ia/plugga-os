"use client";

import { Banknote, CalendarClock, Leaf, Percent, PiggyBank, TrendingUp, Zap, type LucideIcon } from "lucide-react";

import { formatarReais } from "../../../lib/propostas";
import { consumoDasContas } from "../../../lib/propostas-contas";
import { avisoDoFioB } from "../../../lib/propostas-premissas";
import { formatarDecimal, ROTULO_DO_MES, type EntradasDaProposta, type ResultadoDaProposta } from "../../../lib/propostas-solar";
import { AZUL_CLARO, AZUL_ESCURO, GraficoDeColunas } from "../../graficos/grafico-de-colunas";
import { GraficoDeFluxoDeCaixa } from "./grafico-de-fluxo";
import styles from "./resultado.module.css";
import { TabelaDeAnos } from "./tabela-de-25-anos";

const kwh = (n: number) => `${formatarDecimal(Math.round(n), 0)} kWh`;

/** "3 anos e 7 meses", "11 meses" ou "—". */
export function tempoDeRetorno(meses: number | null): string {
  if (meses === null) return "—";
  const anos = Math.floor(meses / 12), resto = meses % 12;
  return [anos ? `${anos} ${anos === 1 ? "ano" : "anos"}` : "", resto ? `${resto} ${resto === 1 ? "mês" : "meses"}` : ""].filter(Boolean).join(" e ") || "0 mês";
}

/**
 * Os números que o cliente lê: geração, economia, payback, TIR, VPL e o impacto ambiental; o gráfico de geração ×
 * consumo mês a mês, o fluxo de caixa acumulado e a tabela de 25 anos.
 */
export function ResultadoParaOCliente({ entradas, resultado }: { entradas: EntradasDaProposta; resultado: ResultadoDaProposta }) {
  const { premissas: p } = entradas;
  const indicadores: { rotulo: string; valor: string; detalhe: string; icone: LucideIcon }[] = [
    { rotulo: "Geração por ano", valor: kwh(resultado.geracaoAnualKwh), detalhe: `${Math.round(resultado.cobertura * 100)}% do consumo`, icone: Zap },
    { rotulo: "Economia por mês", valor: formatarReais(resultado.economiaMensal, true), detalhe: "média de um ano cheio", icone: Banknote },
    { rotulo: "Economia por ano", valor: formatarReais(resultado.economiaAnual, true), detalhe: "no primeiro ano cheio", icone: PiggyBank },
    { rotulo: "Retorno (payback)", valor: tempoDeRetorno(resultado.paybackMeses), detalhe: resultado.paybackMeses === null ? "sem retorno em 25 anos" : `${resultado.paybackMeses} meses`, icone: CalendarClock },
    { rotulo: "TIR", valor: resultado.tirIndefinida ? "Não definida" : resultado.tir === null ? "—" : `${formatarDecimal(resultado.tir * 100, 1)}% ao ano`, detalhe: resultado.tirIndefinida ? "o fluxo tem mais de uma taxa possível" : "taxa interna de retorno", icone: Percent },
    { rotulo: "VPL", valor: formatarReais(resultado.vpl, true), detalhe: `TMA de ${formatarDecimal(p.tma * 100, 1)}% ao ano`, icone: TrendingUp },
    { rotulo: "Economia em 25 anos", valor: formatarReais(resultado.economia25Anos, true), detalhe: `inflação da energia de ${formatarDecimal(p.inflacaoDaEnergia * 100, 1)}% ao ano`, icone: PiggyBank },
    { rotulo: "CO₂ evitado", valor: `${formatarDecimal(resultado.co2Kg / 1000, 1)} t`, detalhe: `${formatarDecimal(resultado.arvores, 0)} árvores equivalentes`, icone: Leaf },
  ];
  const consumo = consumoDasContas(entradas.contas);
  return <div className={styles.resultado}>
    <ul className={styles.indicadores} aria-label="Resultado para o cliente">
      {indicadores.map(({ rotulo, valor, detalhe, icone: Icone }) => <li key={rotulo} className={styles.indicador}>
        <span className={styles.icone} aria-hidden="true"><Icone size={16} /></span>
        <span className={styles.rotulo}>{rotulo}</span>
        <strong>{valor}</strong>
        <small>{detalhe}</small>
      </li>)}
    </ul>
    <GraficoDeColunas titulo="Geração estimada e consumo, mês a mês"
      series={[{ chave: "geracao", rotulo: "Geração", cor: AZUL_ESCURO }, { chave: "consumo", rotulo: "Consumo", cor: AZUL_CLARO }]}
      pontos={ROTULO_DO_MES.map((mes, i) => ({ rotulo: mes, valores: { geracao: resultado.geracaoMensalKwh[i] ?? 0, consumo: consumo[i] ?? 0 } }))}
      formatarValor={kwh} formatarEixo={(n) => formatarDecimal(n, 0)} rotuloDoPonto={(ponto) => ponto.rotulo}
      vazio={{ titulo: "Ainda sem números", texto: "Informe as contas de energia e o kit para ver a geração." }} />
    <GraficoDeFluxoDeCaixa anos={resultado.anos} investimento={resultado.preco.valor} />
    <TabelaDeAnos anos={resultado.anos} />
    <p className={styles.hipotese} role="note">{avisoDoFioB(p.fioBDe2029)}</p>
  </div>;
}
