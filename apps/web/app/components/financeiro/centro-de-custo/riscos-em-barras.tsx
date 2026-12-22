"use client";

import { useEffect, useRef, useState } from "react";

import { distribuirRiscos, LARGURA_DO_RISCO, quantosRiscosCabem } from "./detalhes-do-projeto";
import estilos from "./riscos-em-barras.module.css";

export type ParteDosRiscos = { valor: number; cor: string };

const COR_DO_VAZIO = "#ddf0ef";
const ALTURA = 24;

/**
 * O "gráfico em riscos" do Figma (06E a 06G): uma fileira de traços verticais de 3 px, um a cada 6 px, repartidos entre as partes na
 * proporção dos valores. O número de riscos acompanha a largura (676 px dão 113). Sem valor nenhum, os riscos ficam todos apagados.
 */
export function RiscosEmBarras({ partes, rotulo }: { partes: readonly ParteDosRiscos[]; rotulo: string }) {
  const raiz = useRef<HTMLDivElement>(null);
  const [largura, setLargura] = useState(0);

  useEffect(() => {
    const elemento = raiz.current;
    if (!elemento) return;
    setLargura(elemento.clientWidth);
    const observador = new ResizeObserver(([entrada]) => { if (entrada) setLargura(Math.round(entrada.contentRect.width)); });
    observador.observe(elemento);
    return () => observador.disconnect();
  }, []);

  const riscos = quantosRiscosCabem(largura);
  const total = partes.reduce((s, p) => s + Math.max(0, p.valor), 0);
  const contagens = total > 0 ? distribuirRiscos(partes.map((p) => p.valor), riscos) : [riscos];
  const cores = total > 0 ? partes.map((p) => p.cor) : [COR_DO_VAZIO];
  const passo = riscos > 1 ? (largura - LARGURA_DO_RISCO) / (riscos - 1) : 0;

  let usados = 0;
  const caminhos = contagens.map((quantos, i) => {
    let d = "";
    for (let k = 0; k < quantos; k++) d += `M${(LARGURA_DO_RISCO / 2 + (usados + k) * passo).toFixed(2)} 1.5V22.5`;
    usados += quantos;
    return d ? <path key={i} d={d} stroke={cores[i]} strokeWidth={LARGURA_DO_RISCO} strokeLinecap="round" /> : null;
  });

  return <div ref={raiz} className={estilos.raiz} role="img" aria-label={rotulo}>
    {largura > 0 ? <svg width={largura} height={ALTURA} viewBox={`0 0 ${largura} ${ALTURA}`} fill="none" aria-hidden="true">{caminhos}</svg> : null}
  </div>;
}
