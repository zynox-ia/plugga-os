"use client";

import { Banknote, CalendarClock, PiggyBank, TrendingUp, Zap, type LucideIcon } from "lucide-react";

import { formatarReais } from "../../../lib/propostas";
import { formatarDecimal, ROTULO_DO_MES, type EntradasDaProposta, type ResultadoDaProposta } from "../../../lib/propostas-solar";
import { AZUL_CLARO, AZUL_ESCURO, GraficoDeColunas } from "../../graficos/grafico-de-colunas";
import styles from "./resultado.module.css";

const kwh = (n: number) => `${formatarDecimal(Math.round(n), 0)} kWh`;

/** Os números que o cliente lê: geração, economia, payback e 25 anos, com o gráfico de geração × consumo. */
export function ResultadoParaOCliente({ entradas, resultado }: { entradas: EntradasDaProposta; resultado: ResultadoDaProposta }) {
  const { premissas: p } = entradas;
  const indicadores: { rotulo: string; valor: string; detalhe: string; icone: LucideIcon }[] = [
    { rotulo: "Geração por ano", valor: kwh(resultado.geracaoAnualKwh), detalhe: `${Math.round(resultado.cobertura * 100)}% do consumo`, icone: Zap },
    { rotulo: "Economia por mês", valor: formatarReais(resultado.economiaMensal, true), detalhe: "média do primeiro ano", icone: Banknote },
    { rotulo: "Economia por ano", valor: formatarReais(resultado.economiaAnual, true), detalhe: "no primeiro ano", icone: PiggyBank },
    { rotulo: "Retorno do investimento", valor: resultado.paybackAnos === null ? "—" : `${formatarDecimal(resultado.paybackAnos, 1)} anos`, detalhe: "payback simples", icone: CalendarClock },
    { rotulo: "Economia em 25 anos", valor: formatarReais(resultado.economia25Anos, true), detalhe: `com reajuste de ${formatarDecimal(p.reajusteAnual * 100, 1)}% ao ano`, icone: TrendingUp },
  ];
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
      pontos={ROTULO_DO_MES.map((mes, i) => ({ rotulo: mes, valores: { geracao: resultado.geracaoMensalKwh[i] ?? 0, consumo: entradas.consumoMensalKwh[i] ?? 0 } }))}
      formatarValor={kwh} formatarEixo={(n) => formatarDecimal(n, 0)} rotuloDoPonto={(ponto) => ponto.rotulo}
      vazio={{ titulo: "Ainda sem números", texto: "Informe o consumo e o kit para ver a geração." }} />
  </div>;
}
