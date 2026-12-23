"use client";

import estilos from "./projetos-grafico.module.css";

const MESES = ["Jan", "Fev", "Mar", "Abr", "Mai", "Jun", "Jul", "Ago", "Set", "Out", "Nov", "Dez"] as const;

/**
 * "Gráfico · Geração mensal" da aba Projetos (Figma 330:328298 desktop, 330:328443 mobile): grade, escala, 12 barras e
 * tooltip do mês atual. `valores` são os kWh por mês de janeiro a dezembro; enquanto a API não traz a geração estimada,
 * ele vem vazio e o gráfico mostra a estrutura sem barras e o tooltip com "—".
 */
export function GraficoDeGeracao({ valores, mesAtual = new Date().getMonth() }: { valores?: ReadonlyArray<number | null>; mesAtual?: number }) {
  const maior = Math.max(0, ...(valores ?? []).map((valor) => valor ?? 0));
  const topo = Math.max(12000, Math.ceil(maior / 6000) * 6000);
  const escala = [0, topo / 2, topo].map((valor) => (valor === 0 ? "0" : `${valor / 1000}k`));
  const atual = valores?.[mesAtual];
  const textoDoTooltip = typeof atual === "number" ? `${MESES[mesAtual]} · ${atual.toLocaleString("pt-BR")} kWh` : `${MESES[mesAtual]} · — kWh`;

  return <div className={estilos.grafico} role="img" aria-label={`Geração mensal estimada. ${textoDoTooltip}`}>
    <span className={estilos.linha} data-linha="topo" />
    <span className={estilos.linha} data-linha="meio" />
    <span className={estilos.linha} data-linha="base" />
    {escala.map((rotulo, indice) => <span key={rotulo} className={estilos.escala} data-escala={["base", "meio", "topo"][indice]}>{rotulo}</span>)}
    <div className={estilos.colunas}>
      {MESES.map((mes, indice) => {
        const valor = valores?.[indice];
        const atualDoAno = indice === mesAtual;
        return <div key={mes} className={estilos.coluna}>
          {typeof valor === "number" && valor > 0 ? <span className={estilos.barra} data-atual={atualDoAno} style={{ height: `${Math.min(100, (valor / topo) * 100)}%` }} /> : null}
          <span className={estilos.mes} data-atual={atualDoAno}><span className={estilos.mesLongo}>{mes}</span><span className={estilos.mesCurto}>{mes[0]}</span></span>
          {atualDoAno ? <span className={estilos.tooltip} data-lado={indice >= 6 ? "direita" : "esquerda"}>{textoDoTooltip}</span> : null}
        </div>;
      })}
    </div>
  </div>;
}
