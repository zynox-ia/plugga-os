"use client";

import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";

import { formatarReais } from "../../../lib/propostas";
import type { LinhaDoAno } from "../../../lib/propostas-retorno";
import { formatarDecimal } from "../../../lib/propostas-solar";
import { passoDoEixo } from "../../../lib/grafico";
import { AZUL_ESCURO } from "../../graficos/grafico-de-colunas";
import styles from "./resultado.module.css";

const mil = (centavos: number) => `${centavos < 0 ? "−" : ""}R$ ${formatarDecimal(Math.round(Math.abs(centavos) / 100_000), 0)} mil`;

/**
 * O fluxo de caixa acumulado em 25 anos (skill dataviz): uma linha só, partindo do investimento (negativo), com a base
 * em zero em destaque; o ponto em que a linha cruza o zero é o payback. A leitura por teclado e a tabela ficam na
 * "Tabela de 25 anos", logo abaixo. O SVG é desenhado na largura real, para o texto ficar no tamanho certo.
 */
export function GraficoDeFluxoDeCaixa({ anos, investimento }: { anos: readonly LinhaDoAno[]; investimento: number }) {
  const id = useId().replace(/:/g, "");
  const area = useRef<HTMLDivElement>(null);
  const [largura, setLargura] = useState(0);
  const [ativo, setAtivo] = useState<number | null>(null);
  useLayoutEffect(() => { if (area.current) setLargura(area.current.clientWidth); }, []);
  useEffect(() => {
    const el = area.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const obs = new ResizeObserver(([e]) => { if (e) setLargura(Math.round(e.contentRect.width)); });
    obs.observe(el);
    return () => obs.disconnect();
  }, []);
  const pontos = [{ rotulo: "Hoje", valor: -investimento }, ...anos.map((a) => ({ rotulo: String(a.ano), valor: a.fluxoAcumulado }))];
  const movel = largura > 0 && largura < 480;
  const W = Math.max(280, largura || 720), H = movel ? 200 : 230, L = movel ? 52 : 62, R = 10, T = 14, B = 30;
  const pw = W - L - R, ph = H - T - B;
  const minimo = Math.min(0, ...pontos.map((p) => p.valor)), maximo = Math.max(0, ...pontos.map((p) => p.valor));
  const passo = Math.max(1, passoDoEixo(Math.max(maximo, -minimo, 1) / 2));
  const base = Math.floor(minimo / passo) * passo, topo = Math.max(base + passo, Math.ceil(maximo / passo) * passo);
  const x = (i: number) => L + (pw * i) / Math.max(1, pontos.length - 1);
  const y = (v: number) => T + ph - ((v - base) / (topo - base)) * ph;
  const ticks = Array.from({ length: Math.round((topo - base) / passo) + 1 }, (_, k) => base + k * passo);
  const linha = pontos.map((p, i) => `${i ? "L" : "M"}${x(i).toFixed(1)} ${y(p.valor).toFixed(1)}`).join("");
  const dica = ativo === null ? null : pontos[ativo];
  return <figure className={styles.fluxo}>
    <figcaption className={styles.fluxoTitulo}><span>Fluxo de caixa acumulado</span><small>{formatarReais(anos[anos.length - 1]?.fluxoAcumulado ?? 0, true)} em {anos.length} anos, já descontados o investimento, o OPEX e a troca do inversor</small></figcaption>
    <div ref={area} className={styles.fluxoArea} onPointerLeave={() => setAtivo(null)}>
      {largura > 0 ? <svg viewBox={`0 0 ${W} ${H}`} width={W} height={H} role="img" aria-label={`Fluxo de caixa acumulado em ${anos.length} anos, partindo de ${formatarReais(-investimento, true)} e chegando a ${formatarReais(anos[anos.length - 1]?.fluxoAcumulado ?? 0, true)}. Os números ano a ano estão na tabela abaixo.`}>
        <defs><clipPath id={`${id}-pos`}><rect x={L} y={T} width={pw} height={Math.max(0, y(0) - T)} /></clipPath><clipPath id={`${id}-neg`}><rect x={L} y={y(0)} width={pw} height={Math.max(0, T + ph - y(0))} /></clipPath></defs>
        {ticks.map((t) => <g key={t}><line x1={L} x2={W - R} y1={y(t)} y2={y(t)} className={t === 0 ? styles.zero : styles.grade} /><text x={L - 8} y={y(t) + 4} textAnchor="end" className={styles.eixo}>{mil(t)}</text></g>)}
        <path d={`${linha}L${x(pontos.length - 1)} ${y(0)}L${x(0)} ${y(0)}Z`} className={styles.areaPositiva} clipPath={`url(#${id}-pos)`} />
        <path d={`${linha}L${x(pontos.length - 1)} ${y(0)}L${x(0)} ${y(0)}Z`} className={styles.areaNegativa} clipPath={`url(#${id}-neg)`} />
        <path d={linha} fill="none" stroke={AZUL_ESCURO} strokeWidth="2" strokeLinejoin="round" />
        {[0, 5, 10, 15, 20, 25].filter((i) => i < pontos.length).map((i) => <text key={i} x={x(i)} y={H - 10} textAnchor="middle" className={styles.eixo}>{pontos[i]!.rotulo}</text>)}
        {pontos.map((p, i) => <rect key={i} x={x(i) - pw / pontos.length / 2} y={T} width={pw / pontos.length} height={ph} className={`${styles.alvo} ${ativo === i ? styles.alvoAtivo : ""}`} tabIndex={0} role="img"
          aria-label={`${p.rotulo}: ${formatarReais(p.valor, true)} acumulados`} onPointerEnter={() => setAtivo(i)} onPointerDown={() => setAtivo(i)} onFocus={() => setAtivo(i)} onBlur={() => setAtivo(null)} />)}
        {ativo !== null ? <circle cx={x(ativo)} cy={y(pontos[ativo]!.valor)} r="4" fill={AZUL_ESCURO} /> : null}
      </svg> : <div style={{ height: 230 }} />}
      {dica && ativo !== null ? <div className={styles.dica} role="status" style={{ left: `clamp(4px, calc(${x(ativo)}px - 80px), calc(100% - 164px))` }}><strong>{dica.rotulo}</strong><span>{formatarReais(dica.valor, true)}</span></div> : null}
    </div>
  </figure>;
}
