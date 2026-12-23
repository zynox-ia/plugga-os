"use client";

import { areaDoSistemaM2, formatarDecimal } from "../../../lib/propostas-solar";
import { CampoDeNumero } from "./campos";
import { CartoesDeNumeros } from "./cartoes-de-numeros";
import { GraficoMensal } from "./grafico-mensal";
import styles from "./passos.module.css";
import type { PropsDoPasso } from "./tipos-do-assistente";

/** 3. Dimensionamento (Figma 07E, 245:77200): sistema, geração e área; irradiação, desempenho e módulo; o gráfico mensal e a estimativa de módulos. */
export function PassoDimensionamento({ r, mudar, entradas, resultado, erroDoKit }: PropsDoPasso) {
  const p = r.premissas;
  const modulos = entradas.kit.modulos;
  return <div className={styles.passo}>
    <CartoesDeNumeros rotulo="Resumo do sistema" itens={[
      { rotulo: "Sistema", valor: `${formatarDecimal(resultado.potenciaKwp, 1)} kWp` },
      { rotulo: "Geração média estimada", valor: `${formatarDecimal(resultado.geracaoAnualKwh / 12 / 1000, 2)} MWh` },
      { rotulo: "Área", valor: `${formatarDecimal(areaDoSistemaM2(modulos), 0)} m²` },
    ]} />
    <div className={`${styles.campos} ${styles.campos3}`}>
      <CampoDeNumero variante="plano" rotulo="Irradiação diária" valor={p.irradiacao} sufixo="kWh/m²" casas={2} max={12} aoMudar={(irradiacao) => mudar({ premissas: { ...p, irradiacao } })} />
      <CampoDeNumero variante="plano" rotulo="Desempenho" aparar valor={1 - p.perdas} escala={100} casas={1} sufixo="%" max={100} aoMudar={(v) => mudar({ premissas: { ...p, perdas: Math.round((1 - v) * 1e6) / 1e6 } })} />
      <div data-campo="potenciaDoModulo"><CampoDeNumero variante="plano" rotulo="Módulo" valor={p.potenciaDoModuloWp} sufixo="Wp" max={2000}
        {...(!(p.potenciaDoModuloWp > 0) ? { erro: "Informe a potência do módulo (Wp)." } : erroDoKit?.campo === "potenciaDoModulo" ? { erro: erroDoKit.mensagem } : {})}
        aoMudar={(potenciaDoModuloWp) => mudar({ premissas: { ...p, potenciaDoModuloWp } })} /></div>
    </div>
    <GraficoMensal valoresKwh={resultado.geracaoMensalKwh} />
    <div className={styles.estimativa} data-campo="modulos">
      <strong>{modulos} {modulos === 1 ? "módulo estimado" : "módulos estimados"}</strong>
      <span>A visita técnica confirma a área disponível e a composição do kit.</span>
    </div>
  </div>;
}
