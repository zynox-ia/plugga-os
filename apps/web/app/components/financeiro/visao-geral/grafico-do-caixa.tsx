"use client";

import type { CaixaDiaADia } from "@plugga/shared";
import { useEffect, useMemo, useRef, useState } from "react";

import { valorEmReais } from "../../../lib/compras";
import { MEDIDAS_DESKTOP, MEDIDAS_MOBILE, pontosDoGrafico, valorCompacto } from "../../../lib/visao-geral-do-financeiro";
import styles from "./visao-geral.module.css";

const LARGURA_DO_CELULAR = 520;

/** O texto lido pelo leitor de tela de cada coluna. */
function descricaoDoPonto(titulo: string, entradas: number, saidas: number, saldo: number | null, temEntradas: boolean, temSaidas: boolean): string {
  return [titulo, saldo !== null ? `saldo ${valorEmReais(String(saldo))}` : null, temEntradas ? `entradas ${valorEmReais(String(entradas))}` : null, temSaidas ? `saídas ${valorEmReais(String(saidas))}` : null].filter(Boolean).join(", ");
}

/**
 * "Caixa dia a dia" (Figma 378:273373): uma coluna por ponto (vencidos, hoje e os dias até o fim do mês), entradas para
 * cima e saídas para baixo da linha do zero, e a linha pontilhada do saldo. Passar o mouse ou focar uma coluna abre o
 * detalhe do dia. As medidas vêm do Figma (desktop e celular), e a largura é lida do próprio gráfico.
 */
export function GraficoDoCaixa({ caixa }: { caixa: CaixaDiaADia }) {
  const raiz = useRef<HTMLDivElement>(null);
  const [largura, setLargura] = useState(668);
  const [ativo, setAtivo] = useState<number | null>(null);
  useEffect(() => {
    const el = raiz.current;
    if (!el) return;
    const ler = () => setLargura(Math.round(el.getBoundingClientRect().width) || 668);
    ler();
    const observador = new ResizeObserver(ler);
    observador.observe(el);
    return () => observador.disconnect();
  }, []);

  const celular = largura < LARGURA_DO_CELULAR;
  const medidas = celular ? MEDIDAS_MOBILE : MEDIDAS_DESKTOP;
  const altura = celular ? 252 : 282;
  const pontos = useMemo(() => pontosDoGrafico(caixa, { largura, ...medidas }), [caixa, largura, medidas]);
  const coluna = largura / Math.max(1, pontos.length);
  const larguraDaBarra = celular ? 12 : 22;
  const raio = celular ? 4 : 6;
  const comSaldo = pontos.every((p) => p.yDoSaldo !== null) && pontos.length > 0;
  const linha = comSaldo ? pontos.map((p, i) => `${i === 0 ? "M" : "L"}${p.centro.toFixed(1)} ${p.yDoSaldo}`).join(" ") : "";
  const detalhe = ativo !== null ? pontos[ativo] : null;
  const larguraDoDetalhe = celular ? 127 : 141;
  const naMetadeDireita = detalhe ? detalhe.centro > largura / 2 : false;
  const esquerdaDoDetalhe = detalhe
    ? Math.max(0, Math.min(largura - larguraDoDetalhe, naMetadeDireita ? detalhe.centro - coluna / 2 - 8 - larguraDoDetalhe : detalhe.centro + coluna / 2 + 8))
    : 0;
  const ultimo = pontos.length - 1;

  return <div ref={raiz} className={styles.grafico} style={{ height: altura }} onMouseLeave={() => setAtivo(null)}>
    {detalhe ? <span className={styles.destaque} aria-hidden="true" style={{ left: detalhe.centro - (celular ? 11.5 : 26), width: celular ? 23 : 52, height: celular ? 232 : 258 }} /> : null}
    <span className={styles.zero} style={{ top: medidas.yDoZero }} aria-hidden="true" />
    {comSaldo ? <svg className={styles.linhaDoSaldo} width={largura} height={altura} viewBox={`0 0 ${largura} ${altura}`} aria-hidden="true">
      <path d={linha} fill="none" stroke="#007C5F" strokeWidth={celular ? 2 : 2.5} strokeLinecap="round" strokeDasharray={celular ? "0.5 5" : "0.5 6"} />
      {detalhe && ativo !== ultimo ? <circle cx={detalhe.centro} cy={detalhe.yDoSaldo!} r={celular ? 4.5 : 5.5} fill="#007C5F" stroke="#ffffff" strokeWidth={2} /> : null}
      <circle cx={pontos[ultimo]!.centro} cy={pontos[ultimo]!.yDoSaldo!} r={celular ? 4.5 : 5.5} fill="#ffffff" stroke="#007C5F" strokeWidth={2} />
    </svg> : null}
    {pontos.map((p, i) => {
      const vencido = p.dia === null;
      const hoje = p.rotulo === "Hoje";
      const marcado = ativo === i;
      return <button key={p.dia ?? "vencidos"} type="button" className={styles.coluna} style={{ left: i * coluna, width: coluna, height: altura }}
        aria-label={descricaoDoPonto(p.titulo, p.entradas, p.saidas, p.saldo, caixa.alcance.entradas, caixa.alcance.saidas)}
        onMouseEnter={() => setAtivo(i)} onFocus={() => setAtivo(i)} onBlur={() => setAtivo((atual) => (atual === i ? null : atual))}>
        {p.alturaDeEntradas ? <i className={styles.pilar} style={{ width: larguraDaBarra, height: p.alturaDeEntradas, top: medidas.yDoZero - 3 - p.alturaDeEntradas, borderRadius: raio, background: vencido ? "#E5484D" : "#007C5F" }} /> : null}
        {p.alturaDeSaidas ? <i className={styles.pilar} style={{ width: larguraDaBarra, height: p.alturaDeSaidas, top: medidas.yDoZero + 4, borderRadius: raio, background: vencido ? "#F97066" : "#91CAC9" }} /> : null}
        <span className={`${styles.diaDoEixo} ${vencido ? styles.diaVencido : ""} ${hoje || marcado ? styles.diaForte : ""}`} style={{ top: celular ? 238 : 266, ...(celular ? { fontSize: 10, lineHeight: "13.5px" } : {}) }}>{vencido && celular ? "Venc." : p.rotulo}</span>
      </button>;
    })}
    {detalhe ? <div className={styles.detalheDoDia} style={{ left: esquerdaDoDetalhe, width: larguraDoDetalhe }} role="status">
      <span>{detalhe.titulo}</span>
      {detalhe.saldo !== null ? <strong>{valorCompacto(detalhe.saldo)}</strong> : null}
      <span className={styles.movimento}>
        {caixa.alcance.entradas ? <em className={styles.movimentoEntrada}>+ {valorCompacto(detalhe.entradas, true)}</em> : null}
        {caixa.alcance.saidas ? <em>− {valorCompacto(detalhe.saidas, true)}</em> : null}
      </span>
    </div> : null}
  </div>;
}
