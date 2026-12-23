"use client";

import Link from "next/link";
import { Suspense, useEffect, useRef, useState } from "react";
import {
  Activity,
  ArrowUpRight,
  CircleAlert,
  CircleCheck,
  Clock,
  CreditCard,
  Download,
  HardHat,
  Plus,
  RotateCcw,
  Target,
  Zap,
} from "lucide-react";
import type { Dashboard, SessionUser } from "@plugga/shared";

import { podeAbrirPagina } from "../lib/acesso-paginas";
import { permissoesNoCrm } from "../lib/negocios";
import {
  avisoDoBloco,
  caminhoSuave,
  contar,
  csvDe,
  curvaDoFaturamento,
  diaDaSemana,
  diaEMes,
  emDias,
  linhasDaExportacao,
  marcasDaEscala,
  nomeDoMes,
  porcento,
  reais,
  saudacao,
  subtitulo,
  type AbaDoDashboard,
} from "../lib/dashboard";
import { fusoAtual, relogioNoFuso } from "../lib/fuso";
import { COREOGRAFIA, useEntrada } from "../lib/movimento";
import { Mascara } from "./entrada";
import styles from "./dashboard-figma.module.css";

function useElementSize(ref: React.RefObject<HTMLDivElement | null>) {
  const [size, setSize] = useState<{ w: number; h: number }>({ w: 1086, h: 312 });

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const update = () => {
      const w = el.clientWidth;
      const h = el.clientHeight;
      if (w > 0 && h > 0) {
        setSize((prev) => (prev.w === w && prev.h === h ? prev : { w, h }));
      }
    };
    update();
    window.addEventListener("resize", update);
    if (typeof ResizeObserver === "undefined") {
      return () => window.removeEventListener("resize", update);
    }
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => {
      ro.disconnect();
      window.removeEventListener("resize", update);
    };
  }, [ref]);

  return size;
}

function HeroVisualBox({
  hasNotch,
  showGrid = false,
  children,
}: {
  hasNotch: boolean;
  showGrid?: boolean;
  children: React.ReactNode;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const size = useElementSize(ref);

  const useNotch = hasNotch && size.w > 340 && size.h > 100;
  const panelPath = useNotch
    ? buildNotchedCardPath(size.w, size.h, 304, 62, 14, 20)
    : `M 14 0 H ${size.w - 14} A 14 14 0 0 1 ${size.w} 14 V ${size.h - 14} A 14 14 0 0 1 ${size.w - 14} ${size.h} H 14 A 14 14 0 0 1 0 ${size.h - 14} V 14 A 14 14 0 0 1 14 0 Z`;

  return (
    <div ref={ref} className={styles.heroVisual} data-recorte={useNotch ? "true" : undefined}>
      <svg
        className={styles.heroVisualBg}
        viewBox={`0 0 ${size.w} ${size.h}`}
        fill="none"
        aria-hidden="true"
      >
        <defs>
          <linearGradient id="dashVisualBgGrad" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#eff9f9" stopOpacity="0.45" />
            <stop offset="100%" stopColor="#eff9f9" stopOpacity="0.88" />
          </linearGradient>
          {showGrid ? (
            <pattern id="dashVisualGrid" width="45" height="45" patternUnits="userSpaceOnUse">
              <rect x="7" y="7" width="37" height="37" rx="7" fill="#ffffff" fillOpacity="0.75" />
            </pattern>
          ) : null}
        </defs>
        <path d={panelPath} fill={showGrid ? "#eff9f9" : "url(#dashVisualBgGrad)"} />
        {showGrid ? <path d={panelPath} fill="url(#dashVisualGrid)" /> : null}
      </svg>
      {children}
    </div>
  );
}

function AvisoDoGrafico({ hasNotch, texto }: { hasNotch: boolean; texto: string }) {
  return (
    <HeroVisualBox hasNotch={hasNotch}>
      <p className={styles.chartEmpty}>{texto}</p>
    </HeroVisualBox>
  );
}

const emPorcento = (parte: number, total: number) => `${(parte / total) * 100}%`;

function FinancialGrowthChart({ hasNotch, bloco }: { hasNotch: boolean; bloco: Dashboard["faturamento"] }) {
  if (bloco.estado !== "ok") return <AvisoDoGrafico hasNotch={hasNotch} texto={avisoDoBloco(bloco.estado, "ao Financeiro")} />;
  const { serie, projecao, realizado } = bloco.dados;
  if (Number(projecao) === 0 && serie.every((p) => Number(p.valor) === 0)) {
    return <AvisoDoGrafico hasNotch={hasNotch} texto="Sem receitas nos últimos seis meses" />;
  }
  const curva = curvaDoFaturamento(serie, projecao);
  const atual = curva.pontos.at(-1)!;
  const linha = caminhoSuave(curva.pontos);
  const mes = nomeDoMes(serie.at(-1)!.mes, true);
  const descricao = `Faturamento por mês: ${serie.map((p) => `${nomeDoMes(p.mes)} ${reais(p.valor)}`).join(", ")}. Projeção do mês: ${reais(projecao)}.`;

  return (
    <HeroVisualBox hasNotch={hasNotch} showGrid>
      <div className={styles.chartStage}>
        <div className={styles.chartTagDashed} style={{ "--tag-x": emPorcento(510, 640), "--tag-y": emPorcento(Math.min(curva.projecao.y + 8, atual.y - 24), 256) } as React.CSSProperties}>
          <span className={styles.chartTagSolidMuted}>Projeção</span>
          <span className={styles.chartTagDashedValue}>{reais(projecao)}</span>
        </div>
        <div className={styles.chartTagSolid} style={{ "--tag-x": emPorcento(atual.x + 20, 640), "--tag-y": emPorcento(Math.min(atual.y + 14, 226), 256) } as React.CSSProperties}>
          <span className={styles.chartTagSolidMuted}>{mes}</span>
          <span className={styles.chartTagSolidValue}>{reais(realizado)}</span>
        </div>
        <svg className={styles.chartSvg} viewBox="0 0 640 256" fill="none" preserveAspectRatio="xMidYMax meet" role="img" aria-label={descricao}>
          <defs>
            <linearGradient id="dashFinArea" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#00af88" stopOpacity="0.24" />
              <stop offset="100%" stopColor="#00af88" stopOpacity="0.01" />
            </linearGradient>
          </defs>
          <path className={styles.animAreaFade} d={`${linha} L ${atual.x} 256 L ${curva.pontos[0]!.x} 256 Z`} fill="url(#dashFinArea)" />
          <path className={styles.animLineDraw} pathLength={1} d={linha} stroke="#007c5f" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
          <path className={styles.animLineDrawDelayed} d={`M ${atual.x} ${atual.y} L ${curva.projecao.x} ${curva.projecao.y}`} stroke="#007c5f" strokeWidth="3" strokeDasharray="6 7" strokeLinecap="round" />
          {curva.pontos.map((ponto, i) => (
            <circle
              key={serie[i]!.mes}
              className={styles.animDotPop}
              style={{ animationDelay: `${120 + i * 80}ms` }}
              cx={ponto.x}
              cy={ponto.y}
              r={i === curva.pontos.length - 1 ? 6 : 5}
              fill={i === curva.pontos.length - 1 ? "#00af88" : "#ffffff"}
              stroke="#007c5f"
              strokeWidth="2.5"
            >
              <title>{`${nomeDoMes(serie[i]!.mes)}: ${reais(serie[i]!.valor)}`}</title>
            </circle>
          ))}
          <circle className={styles.animDotPop} style={{ animationDelay: "660ms" }} cx={curva.projecao.x} cy={curva.projecao.y} r="7" fill="#ffffff" stroke="#007c5f" strokeWidth="2.5" strokeDasharray="3 3">
            <title>{`Projeção: ${reais(projecao)}`}</title>
          </circle>
        </svg>
      </div>
    </HeroVisualBox>
  );
}

const CORES_DO_FUNIL = ["rgba(0, 124, 95, 0.38)", "rgba(0, 124, 95, 0.31)", "rgba(0, 124, 95, 0.25)", "#00af88"];

function CommercialFunnelChart({ hasNotch, bloco }: { hasNotch: boolean; bloco: Dashboard["comercial"] }) {
  if (bloco.estado !== "ok") return <AvisoDoGrafico hasNotch={hasNotch} texto={avisoDoBloco(bloco.estado, "ao CRM")} />;
  const { leadsNoMes, fechadosNoMes } = bloco.dados;
  // Qualificados e Propostas não têm regra que valha para todos os pipelines: ficam sem número.
  const linhas = [
    { rotulo: "Leads", total: leadsNoMes },
    { rotulo: "Qualificados", total: null },
    { rotulo: "Propostas", total: null },
    { rotulo: "Fechados", total: fechadosNoMes },
  ];
  const maior = Math.max(leadsNoMes, fechadosNoMes);

  return (
    <HeroVisualBox hasNotch={hasNotch}>
      <div className={styles.funnelWrap} role="group" aria-label="Funil comercial do mês">
        {linhas.map((item, idx) => (
          <div className={styles.funnelRow} key={item.rotulo}>
            <span className={styles.funnelLabel}>{item.rotulo}</span>
            <div className={styles.funnelBarTrack}>
              {item.total ? (
                <div className={styles.funnelBar} style={{ width: `${Math.max(4, (item.total / maior) * 82)}%`, backgroundColor: CORES_DO_FUNIL[idx], animationDelay: `${idx * 90}ms` }} />
              ) : null}
              <span className={item.total === null ? styles.funnelMissing : styles.funnelCount} style={{ animationDelay: `${idx * 90 + 180}ms` }}>
                {item.total === null ? "Sem regra definida" : item.total.toLocaleString("pt-BR")}
              </span>
            </div>
          </div>
        ))}
        <p className={styles.funnelFootnote}>
          {leadsNoMes > 0 ? `Conversão de lead para venda: ${porcento((fechadosNoMes / leadsNoMes) * 100)}` : "Sem leads criados neste mês"}
        </p>
      </div>
    </HeroVisualBox>
  );
}

function OperationsLineChart({ hasNotch, bloco, hoje }: { hasNotch: boolean; bloco: Dashboard["operacao"]; hoje: string }) {
  const area = useRef<HTMLDivElement>(null);
  const { w: largura, h: altura } = useElementSize(area);
  if (bloco.estado !== "ok") return <AvisoDoGrafico hasNotch={hasNotch} texto={avisoDoBloco(bloco.estado, "à Engenharia")} />;
  const { semana } = bloco.dados;
  const marcas = marcasDaEscala(Math.max(0, ...semana.flatMap((d) => [d.concluidas, d.planejadas])));
  const y = (valor: number) => Math.round(altura - 10 - (valor / marcas[2]) * (altura - 52));
  // 36 px de eixo à esquerda e 6 px à direita, os mesmos dos dias embaixo.
  const x = (i: number) => Math.round(36 + ((largura - 42) * (i + 0.5)) / semana.length);
  const total = (campo: "concluidas" | "planejadas") => semana.reduce((soma, d) => soma + d[campo], 0);
  const concluidas = caminhoSuave(semana.map((d, i) => ({ x: x(i), y: y(d.concluidas) })));
  const planejadas = caminhoSuave(semana.map((d, i) => ({ x: x(i), y: y(d.planejadas) })));
  const indice = semana.findIndex((d) => d.dia === hoje);
  const deHoje = indice >= 0 ? semana[indice]! : null;
  const descricao = `Ordens concluídas e planejadas na semana: ${semana.map((d) => `${diaDaSemana(d.dia)} ${d.concluidas} de ${d.planejadas}`).join(", ")}.`;
  // Nos últimos dias da semana os balões passam para a esquerda da guia, para não saírem do gráfico.
  const paraEsquerda = x(indice) > largura - 104;
  const lado = paraEsquerda ? "esquerda" : undefined;
  const posicao = (topo: number) => ({ left: x(indice) + (paraEsquerda ? -8 : 8), top: topo });
  const topoDasPlanejadas = deHoje ? Math.max(0, Math.min(altura - 54, Math.min(y(deHoje.planejadas), y(deHoje.concluidas)) - 30)) : 0;
  const topoDasConcluidas = deHoje ? Math.min(altura - 24, Math.max(topoDasPlanejadas + 24, Math.max(y(deHoje.concluidas), y(deHoje.planejadas)) + 6)) : 0;

  return (
    <HeroVisualBox hasNotch={hasNotch}>
      <div className={styles.opChartWrap}>
        <div className={styles.opLegend}>
          <span className={styles.opSemana}>
            Na semana: <strong>{total("concluidas")} de {total("planejadas")}</strong>
          </span>
          <span className={styles.opLegendItem}>
            <span className={styles.opDotSolid} />
            <span>Concluídas</span>
          </span>
          <span className={styles.opLegendItem}>
            <span className={styles.opDotRing} />
            <span>Planejadas</span>
          </span>
        </div>

        <div ref={area} className={styles.opChartArea}>
          {deHoje ? (
            <>
              <span className={styles.opCalloutPlan} data-lado={lado} style={posicao(topoDasPlanejadas)}>
                {contar(deHoje.planejadas, "planejada", "planejadas")}
              </span>
              <span className={styles.opCalloutDone} data-lado={lado} style={posicao(topoDasConcluidas)}>
                {contar(deHoje.concluidas, "concluída", "concluídas")}
              </span>
            </>
          ) : null}

          <svg width="100%" height="100%" viewBox={`0 0 ${largura} ${altura}`} fill="none" role="img" aria-label={descricao}>
            <defs>
              <linearGradient id="dashOpArea" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#00af88" stopOpacity="0.2" />
                <stop offset="100%" stopColor="#00af88" stopOpacity="0" />
              </linearGradient>
            </defs>
            {marcas.map((marca) => (
              <g key={marca}>
                <text x="12" y={y(marca) + 4} fill="#596e6e" fontSize="11">{marca}</text>
                <line x1="36" y1={y(marca)} x2={largura} y2={y(marca)} stroke="rgba(0,51,51,0.06)" strokeWidth="1" />
              </g>
            ))}
            {deHoje ? <line className={styles.animGuideRise} x1={x(indice)} y1="13" x2={x(indice)} y2={altura - 4} stroke="#afc2c2" strokeWidth="1.5" /> : null}
            <path className={styles.animAreaFade} d={`${concluidas} L ${x(semana.length - 1)} ${altura} L ${x(0)} ${altura} Z`} fill="url(#dashOpArea)" />
            <path className={styles.animAreaFade} style={{ animationDelay: "140ms" }} d={planejadas} stroke="#7fb8ae" strokeWidth="2" strokeDasharray="5 5" fill="none" />
            <path className={styles.animLineDraw} pathLength={1} d={concluidas} stroke="#00af88" strokeWidth="2.5" fill="none" />
            {deHoje ? (
              <>
                <circle className={styles.animDotPop} style={{ animationDelay: "460ms" }} cx={x(indice)} cy={y(deHoje.planejadas)} r="4.5" fill="#ffffff" stroke="#7fb8ae" strokeWidth="2" />
                <circle className={styles.animDotPop} style={{ animationDelay: "520ms" }} cx={x(indice)} cy={y(deHoje.concluidas)} r="5" fill="#00af88" stroke="#ffffff" strokeWidth="2" />
              </>
            ) : null}
          </svg>
        </div>

        <div className={styles.opXAxis}>
          {semana.map((d) => (
            <span key={d.dia} className={d.dia === hoje ? styles.opXAxisActive : undefined}>
              {diaDaSemana(d.dia)}
            </span>
          ))}
        </div>
      </div>
    </HeroVisualBox>
  );
}

function Progresso({ chave, percentual, esquerda, direita }: { chave: string; percentual: number | null; esquerda: string; direita: string }) {
  return (
    <div className={styles.progressGroup}>
      <div className={styles.progressTrack} aria-hidden="true">
        <div key={chave} className={styles.progressFill} style={{ width: `${Math.min(100, percentual ?? 0)}%` }} />
      </div>
      <div className={styles.progressMeta}>
        <span className={styles.progressMetaLeft}>{esquerda}</span>
        <span className={styles.progressMetaRight}>{direita}</span>
      </div>
    </div>
  );
}

function MiniCartao({ icone, rotulo, valor, nota }: { icone: React.ReactNode; rotulo: string; valor: string | null; nota: string }) {
  return (
    <div className={styles.miniCard}>
      <span className={styles.miniIcon} aria-hidden="true">{icone}</span>
      <span className={styles.miniLabel}>{rotulo}</span>
      <p className={styles.miniValue}>{valor ?? "—"}</p>
      {valor === null ? <span className={styles.miniNote}>{nota}</span> : null}
    </div>
  );
}

function Destaque({ rotulo, valor }: { rotulo: string; valor: string | null }) {
  return (
    <div className={styles.heroMetricGroup}>
      <p className={styles.heroMetricLabel}>{rotulo}</p>
      <p className={styles.heroMetricValue}>{valor ?? "—"}</p>
    </div>
  );
}

function ResumoFinanceiro({ bloco }: { bloco: Dashboard["faturamento"] }) {
  const d = bloco.estado === "ok" ? bloco.dados : null;
  const aviso = bloco.estado === "ok" ? "" : avisoDoBloco(bloco.estado, "ao Financeiro");
  const meta = d && d.meta !== null ? (Number(d.realizado) / Number(d.meta)) * 100 : null;
  const semClasse = aviso || "Faltam categorias classificadas";
  return (
    <>
      <Destaque rotulo="Faturamento líquido" valor={d ? reais(d.realizado) : null} />
      <Progresso chave="fin" percentual={meta} esquerda={d ? (meta === null ? "Sem meta definida" : `${porcento(meta)} da meta do mês`) : aviso} direita={d ? `Projeção ${reais(d.projecao)}` : ""} />
      <div className={styles.miniRow}>
        <MiniCartao icone={<Activity size={18} strokeWidth={1.8} />} rotulo="EBITDA" valor={d && d.ebitda !== null ? porcento(d.ebitda) : null} nota={semClasse} />
        <MiniCartao icone={<CreditCard size={18} strokeWidth={1.8} />} rotulo="Margem líquida" valor={d && d.margemLiquida !== null ? porcento(d.margemLiquida) : null} nota={semClasse} />
      </div>
    </>
  );
}

function ResumoComercial({ bloco }: { bloco: Dashboard["comercial"] }) {
  const d = bloco.estado === "ok" ? bloco.dados : null;
  const aviso = bloco.estado === "ok" ? "" : avisoDoBloco(bloco.estado, "ao CRM");
  const meta = d?.percentualDaMetaDoTrimestre ?? null;
  return (
    <>
      <Destaque rotulo="Vendas fechadas no mês" valor={d ? reais(d.vendasNoMes) : null} />
      <Progresso chave="com" percentual={meta} esquerda={d ? (meta === null ? "Sem meta definida" : `${porcento(meta)} da meta do trimestre`) : aviso} direita={d ? `Pipeline ${reais(d.pipelineAberto)}` : ""} />
      <div className={styles.miniRow}>
        <MiniCartao icone={<Target size={18} strokeWidth={1.8} />} rotulo="Conversão" valor={d && d.conversaoNoMes !== null ? porcento(d.conversaoNoMes) : null} nota={aviso || "Nenhum negócio fechado neste mês"} />
        <MiniCartao icone={<CreditCard size={18} strokeWidth={1.8} />} rotulo="Ticket médio" valor={d && d.ticketMedio !== null ? reais(d.ticketMedio) : null} nota={aviso || "Sem vendas neste mês"} />
      </div>
    </>
  );
}

function ResumoDaOperacao({ bloco }: { bloco: Dashboard["operacao"] }) {
  const d = bloco.estado === "ok" ? bloco.dados : null;
  const aviso = bloco.estado === "ok" ? "" : avisoDoBloco(bloco.estado, "à Engenharia");
  const semOrdens = aviso || "Sem O.S. concluídas neste mês";
  return (
    <>
      <Destaque rotulo="Ordens concluídas no mês" valor={d ? d.concluidasNoMes.toLocaleString("pt-BR") : null} />
      <Progresso chave="op" percentual={d?.percentualNoPrazo ?? null} esquerda={d && d.percentualNoPrazo !== null ? `${porcento(d.percentualNoPrazo)} entregues no prazo` : semOrdens} direita={d ? contar(d.equipesEmCampo, "equipe em campo", "equipes em campo") : ""} />
      <div className={styles.miniRow}>
        <MiniCartao icone={<Clock size={18} strokeWidth={1.8} />} rotulo="SLA médio" valor={d && d.slaMedioEmDias !== null ? emDias(d.slaMedioEmDias) : null} nota={semOrdens} />
        <MiniCartao icone={<RotateCcw size={18} strokeWidth={1.8} />} rotulo="Retrabalho" valor={d && d.percentualDeRetrabalho !== null ? porcento(d.percentualDeRetrabalho) : null} nota={semOrdens} />
      </div>
    </>
  );
}

function buildNotchedCardPath(w: number, h: number, nw: number, nh: number, r = 22, ri = 24): string {
  const safeR = Math.min(r, h / 2, (w - nw) / 2);
  const safeRi = Math.min(ri, nh - safeR, nw - safeR);
  return [
    `M ${safeR} 0`,
    `H ${w - nw - safeR}`,
    `A ${safeR} ${safeR} 0 0 1 ${w - nw} ${safeR}`,
    `V ${nh - safeRi}`,
    `A ${safeRi} ${safeRi} 0 0 0 ${w - nw + safeRi} ${nh}`,
    `H ${w - safeR}`,
    `A ${safeR} ${safeR} 0 0 1 ${w} ${nh + safeR}`,
    `V ${h - safeR}`,
    `A ${safeR} ${safeR} 0 0 1 ${w - safeR} ${h}`,
    `H ${safeR}`,
    `A ${safeR} ${safeR} 0 0 1 0 ${h - safeR}`,
    `V ${safeR}`,
    `A ${safeR} ${safeR} 0 0 1 ${safeR} 0`,
    "Z",
  ].join(" ");
}

function ContasDoMes({ bloco, verHref }: { bloco: Dashboard["contas"]; verHref: string | null }) {
  const d = bloco.estado === "ok" ? bloco.dados : null;
  const receber = Number(d?.aReceber?.valor ?? 0);
  const pagar = Number(d?.aPagar?.valor ?? 0);
  return (
    <article className={`${styles.cardLight} dashboard-bento-card`} aria-label="Contas do mês">
      <div className={styles.cardHeader}>
        <h2 className={styles.cardTitle}>Contas do mês</h2>
        {verHref ? <Link href={verHref} className={styles.cardLink}>Ver financeiro</Link> : null}
      </div>
      {d ? (
        <>
          <div>
            <p className={styles.kpiNum}>{d.saldoProjetado === null ? "—" : reais(d.saldoProjetado)}</p>
            <p className={styles.kpiSub}>{d.saldoProjetado === null ? "Saldo exige acesso a pagar e a receber" : `saldo projetado até ${diaEMes(d.ate)}`}</p>
          </div>
          <div className={styles.splitBar} aria-hidden="true">
            {receber > 0 ? <span className={styles.splitBarGreen} style={{ flex: receber }} /> : null}
            {pagar > 0 || receber === 0 ? <span className={styles.splitBarGray} style={{ flex: pagar || 1 }} /> : null}
          </div>
          <div className={styles.accountsList}>
            <div className={styles.accountRow}>
              <span className={styles.dotGreen} aria-hidden="true" />
              <div className={styles.accountText}>
                <span className={styles.accountLabel}>A receber</span>
                <span className={styles.accountCount}>{d.aReceber ? contar(d.aReceber.quantidade, "lançamento", "lançamentos") : "Sem acesso a contas a receber"}</span>
              </div>
              <span className={styles.accountAmount}>{d.aReceber ? reais(d.aReceber.valor) : "—"}</span>
            </div>
            <div className={styles.accountRow}>
              <span className={styles.dotGray} aria-hidden="true" />
              <div className={styles.accountText}>
                <span className={styles.accountLabel}>A pagar</span>
                <span className={styles.accountCount}>{d.aPagar ? `${d.aPagar.paraAprovar} para aprovar` : "Sem acesso a contas a pagar"}</span>
              </div>
              <span className={styles.accountAmount}>{d.aPagar ? reais(d.aPagar.valor) : "—"}</span>
            </div>
          </div>
          <div className={styles.alertPillRed}>
            <CircleAlert size={16} strokeWidth={2} aria-hidden="true" />
            <span className={styles.alertPillRedStrong}>{reais(d.vencidos.valor)} vencidos</span>
            <span className={styles.alertPillRedCount}>{contar(d.vencidos.quantidade, "lançamento", "lançamentos")}</span>
          </div>
        </>
      ) : (
        <p className={styles.cardNotice}>{avisoDoBloco(bloco.estado as "sem_acesso" | "erro", "ao Financeiro")}</p>
      )}
    </article>
  );
}

const DEPARTAMENTOS = {
  financeiro: { nome: "Financeiro", Icone: CreditCard, tarefas: "/financeiro/tarefas" },
  "engenharia-obras": { nome: "Engenharia e Obras", Icone: HardHat, tarefas: "/engenharia/tarefas" },
  "energia-opm": { nome: "Energia e OPM", Icone: Zap, tarefas: null },
} as const;

function TarefasAtrasadas({ bloco, podeAbrir }: { bloco: Dashboard["tarefas"]; podeAbrir: (rota: string) => boolean }) {
  const d = bloco.estado === "ok" ? bloco.dados : null;
  const total = d?.departamentos.reduce((t, a) => t + a.atrasadas, 0) ?? 0;
  const areas = d?.departamentos.filter((a) => a.atrasadas > 0).length ?? 0;
  const rota = d?.departamentos.map((a) => DEPARTAMENTOS[a.departamento].tarefas).find((r) => r !== null && podeAbrir(r)) ?? null;
  return (
    <article className={`${styles.cardDark} dashboard-bento-card`} aria-label="Tarefas atrasadas">
      <div className={styles.cardHeader}>
        <h2 className={styles.cardTitle}>Tarefas atrasadas</h2>
        {rota ? <Link href={rota} className={styles.cardLink}>Ver tarefas</Link> : null}
      </div>
      {d ? (
        <>
          <div className={styles.inlineTotal}>
            <p className={styles.kpiNum}>{total}</p>
            <span className={styles.kpiSub}>{total === 0 ? "nenhuma atrasada" : `atrasadas em ${contar(areas, "departamento", "departamentos")}`}</span>
          </div>
          <div className={styles.deptBox}>
            {d.departamentos.map(({ departamento, atrasadas }) => {
              const { nome, Icone } = DEPARTAMENTOS[departamento];
              return (
                <div className={styles.deptRow} key={departamento}>
                  <Icone size={16} strokeWidth={1.8} aria-hidden="true" />
                  <span className={styles.deptName}>{nome}</span>
                  <span className={styles.deptCount}>{atrasadas}</span>
                </div>
              );
            })}
          </div>
          <div className={styles.darkFooter}>
            <div className={styles.darkFooterRow}>
              <span>Concluídas hoje</span>
              <span className={styles.darkFooterVal}>{d.totalDeHoje === 0 ? "Sem tarefas para hoje" : `${d.concluidasHoje} de ${d.totalDeHoje}`}</span>
            </div>
            <div className={styles.darkProgressTrack} aria-hidden="true">
              <div className={styles.darkProgressFill} style={{ width: `${d.totalDeHoje === 0 ? 0 : (d.concluidasHoje / d.totalDeHoje) * 100}%` }} />
            </div>
          </div>
        </>
      ) : (
        <p className={styles.cardNotice}>{avisoDoBloco(bloco.estado as "sem_acesso" | "erro", "às Tarefas")}</p>
      )}
    </article>
  );
}

function OrdensDeServico({ bloco, verHref }: { bloco: Dashboard["ordens"]; verHref: string | null }) {
  const d = bloco.estado === "ok" ? bloco.dados : null;
  return (
    <article className={`${styles.cardLight} dashboard-bento-card`} aria-label="Ordens de serviço">
      <div className={styles.osHeader}>
        <span className={styles.osBadgeIcon} aria-hidden="true">
          <HardHat size={18} strokeWidth={1.8} />
        </span>
        <div className={styles.osHeaderText}>
          <h2 className={styles.cardTitle}>Ordens de serviço</h2>
          <span className={styles.kpiSub}>Engenharia e Obras</span>
        </div>
        {verHref ? (
          <Link href={verHref} className={`${styles.accentArrowBtn} ${styles.accentArrowBtnSm}`} aria-label="Abrir ordens de serviço">
            <ArrowUpRight size={16} strokeWidth={2} aria-hidden="true" />
          </Link>
        ) : null}
      </div>
      {d ? (
        <div className={styles.osBottom}>
          <div className={styles.inlineMetric}>
            <p className={styles.kpiNum}>{d.emAberto}</p>
            <span className={styles.kpiSub}>em aberto</span>
          </div>
          <div className={styles.badgesRow}>
            <span className={d.atrasadas > 0 ? styles.pillRed : styles.pillAccent}>{contar(d.atrasadas, "atrasada", "atrasadas")}</span>
            <span className={styles.pillAccent}>
              <span className={styles.dotAccent} aria-hidden="true" />
              <span>{d.emCampoHoje} em campo</span>
            </span>
          </div>
        </div>
      ) : (
        <p className={styles.cardNotice}>{avisoDoBloco(bloco.estado as "sem_acesso" | "erro", "à Engenharia")}</p>
      )}
    </article>
  );
}

function Compras({ bloco, verHref }: { bloco: Dashboard["compras"]; verHref: string | null }) {
  const d = bloco.estado === "ok" ? bloco.dados : null;
  return (
    <article className={`${styles.comprasCard} dashboard-bento-card`} aria-label="Compras">
      <div>
        <h2 className={styles.cardTitle}>Compras</h2>
        <p className={styles.kpiSub}>Suprimentos</p>
      </div>
      {d ? (
        <>
          <div className={styles.inlineMetric}>
            <p className={styles.kpiNum}>{d.pedidos}</p>
            <span className={styles.kpiSub}>{d.pedidos === 1 ? "pedido" : "pedidos"} · {reais(d.valor)}</span>
          </div>
          <div className={styles.comprasFooter}>
            <span className={d.vencidos > 0 ? styles.pillRed : styles.pillAccent}>{contar(d.vencidos, "vencido", "vencidos")}</span>
            {verHref ? <Link href={verHref} className={styles.cardLink}>Ver compras</Link> : null}
          </div>
        </>
      ) : (
        <p className={styles.cardNotice}>{avisoDoBloco(bloco.estado as "sem_acesso" | "erro", "a Compras")}</p>
      )}
      <img src="/brand/dashboard-compras-3d.png" alt="" aria-hidden="true" className={styles.comprasArt} />
    </article>
  );
}

function Decisoes({ bloco, podeAbrir }: { bloco: Dashboard["decisoes"]; podeAbrir: (rota: string) => boolean }) {
  const d = bloco.estado === "ok" ? bloco.dados : null;
  const total = d ? (d.faturas ?? 0) + (d.compras ?? 0) : 0;
  const titulo = bloco.estado === "ok" ? (total === 0 ? "Nenhuma decisão aguarda" : contar(total, "decisão aguarda", "decisões aguardam")) : "Decisões";
  const areas = d ? [d.faturas === null ? null : "faturas", d.compras === null ? null : "compras"].filter(Boolean).join(" e ") : "";
  const sub = bloco.estado === "ok" ? areas : avisoDoBloco(bloco.estado, "às decisões");
  const destino = !d ? null : d.faturas !== null && (d.faturas > 0 || !d.compras) ? "/financeiro/lancamentos?situacao=pagar" : "/suprimentos/compras";
  const href = destino && podeAbrir(destino.split("?")[0]!) ? destino : null;
  const conteudo = (
    <>
      <span className={styles.decisionsIcon} aria-hidden="true">
        <CircleCheck size={18} strokeWidth={1.9} />
      </span>
      <span className={styles.decisionsText}>
        <strong className={styles.decisionsTitle}>{titulo}</strong>
        <span className={styles.decisionsSub}>{sub}</span>
      </span>
    </>
  );
  return (
    <div className={styles.decisionsPocket}>
      {href ? (
        <Link href={href} className={styles.decisionsCard}>
          {conteudo}
          <span className={styles.accentArrowBtn} aria-hidden="true">
            <ArrowUpRight size={18} strokeWidth={2} />
          </span>
        </Link>
      ) : (
        <div className={styles.decisionsCard}>{conteudo}</div>
      )}
    </div>
  );
}

type Pessoa = Pick<SessionUser, "name" | "acesso">;

function DashboardContent({ dashboard, usuario }: { dashboard: Dashboard; usuario: Pessoa }) {
  const [activeTab, setActiveTab] = useState<AbaDoDashboard>("financeiro");
  const raiz = useRef<HTMLDivElement>(null);
  const heroCardRef = useRef<HTMLDivElement>(null);
  const heroSize = useElementSize(heroCardRef);

  const hasNotch = heroSize.w >= 820;
  const heroBgPath = hasNotch
    ? buildNotchedCardPath(heroSize.w, heroSize.h, 314, 70, 22, 24)
    : `M 22 0 H ${heroSize.w - 22} A 22 22 0 0 1 ${heroSize.w} 22 V ${heroSize.h - 22} A 22 22 0 0 1 ${heroSize.w - 22} ${heroSize.h} H 22 A 22 22 0 0 1 0 ${heroSize.h - 22} V 22 A 22 22 0 0 1 22 0 Z`;

  useEntrada(raiz, (passos) => {
    const t = COREOGRAFIA.dashboard;
    passos.titulos(".dashboard-cabecalho .plg-titulo", t.titulo);
    passos.kpis(".dashboard-bento-card", t.kpis);
  });

  const primeiroNome = usuario.name?.trim().split(/\s+/)[0] || "Plugga";
  // A hora é a de quem lê (o fuso vem do cookie, igual no servidor e no navegador).
  const hora = Number(relogioNoFuso(new Date(), fusoAtual()).slice(11, 13));
  const podeAbrir = (rota: string) => podeAbrirPagina(usuario.acesso, rota);
  const ver = (rota: string) => (podeAbrir(rota) ? rota : null);

  function handleExport() {
    const csv = csvDe(linhasDaExportacao(dashboard, activeTab));
    const blob = new Blob([`\uFEFF${csv}`], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `dashboard-${activeTab}-${dashboard.hoje}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  }

  return (
    <div
      ref={raiz}
      data-plg-raiz=""
      data-plg-aguarda=""
      className={`${styles.dashboard} dashboard-root`}
    >
      {/* Cabeçalho da página */}
      <header className={`${styles.headerRow} dashboard-cabecalho`}>
        <div className={styles.titleBlock}>
          <h1 className={styles.greeting} suppressHydrationWarning>
            <Mascara>{`${saudacao(hora)}, ${primeiroNome}`}</Mascara>
          </h1>
          <p className={styles.subtitle}>{subtitulo(dashboard)}</p>
        </div>

        <div className={styles.headerActions}>
          <button type="button" className={styles.secondaryBtn} onClick={handleExport}>
            <Download size={16} strokeWidth={1.8} aria-hidden="true" />
            <span>Exportar</span>
          </button>
          {ver("/comercial/pipelines") && permissoesNoCrm(usuario.acesso).criar ? (
            <Link href="/comercial/pipelines" className={styles.primaryBtn}>
              <Plus size={16} strokeWidth={2.2} aria-hidden="true" />
              <span>Nova proposta</span>
            </Link>
          ) : null}
        </div>
      </header>

      {/* Hero Bento Card + decisões */}
      <section className={`${styles.heroWrap} dashboard-bento-card`} aria-label="Resumo do mês">
        <Decisoes bloco={dashboard.decisoes} podeAbrir={podeAbrir} />

        <div ref={heroCardRef} className={styles.heroCard}>
          <svg
            className={styles.heroNotchBg}
            viewBox={`0 0 ${heroSize.w} ${heroSize.h}`}
            fill="none"
            aria-hidden="true"
          >
            <path
              d={heroBgPath}
              fill="rgba(255, 255, 255, 0.84)"
              stroke="rgba(255, 255, 255, 0.96)"
              strokeWidth="1.5"
            />
          </svg>
          <div className={styles.heroSummary}>
            <div className={styles.tabsRow} role="tablist" aria-label="Visões do resumo">
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === "financeiro"}
                className={`${styles.tabBtn}${activeTab === "financeiro" ? ` ${styles.tabBtnActive}` : ""}`}
                onClick={() => setActiveTab("financeiro")}
              >
                <CreditCard size={14} strokeWidth={1.8} aria-hidden="true" />
                <span>Financeiro</span>
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === "comercial"}
                className={`${styles.tabBtn}${activeTab === "comercial" ? ` ${styles.tabBtnActive}` : ""}`}
                onClick={() => setActiveTab("comercial")}
              >
                <Target size={14} strokeWidth={1.8} aria-hidden="true" />
                <span>Comercial</span>
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === "operacao"}
                className={`${styles.tabBtn}${activeTab === "operacao" ? ` ${styles.tabBtnActive}` : ""}`}
                onClick={() => setActiveTab("operacao")}
              >
                <HardHat size={14} strokeWidth={1.8} aria-hidden="true" />
                <span>Operação</span>
              </button>
            </div>

            {activeTab === "financeiro" ? (
              <ResumoFinanceiro bloco={dashboard.faturamento} />
            ) : activeTab === "comercial" ? (
              <ResumoComercial bloco={dashboard.comercial} />
            ) : (
              <ResumoDaOperacao bloco={dashboard.operacao} />
            )}
          </div>

          {activeTab === "financeiro" ? (
            <FinancialGrowthChart hasNotch={hasNotch} bloco={dashboard.faturamento} />
          ) : activeTab === "comercial" ? (
            <CommercialFunnelChart hasNotch={hasNotch} bloco={dashboard.comercial} />
          ) : (
            <OperationsLineChart hasNotch={hasNotch} bloco={dashboard.operacao} hoje={dashboard.hoje} />
          )}
        </div>
      </section>

      {/* Grid Bento inferior — 3 colunas */}
      <section className={styles.bentoGrid} aria-label="Indicadores operacionais e financeiros">
        <ContasDoMes bloco={dashboard.contas} verHref={ver("/financeiro/visao-geral")} />
        <TarefasAtrasadas bloco={dashboard.tarefas} podeAbrir={podeAbrir} />
        <div className={styles.stackedCol}>
          <OrdensDeServico bloco={dashboard.ordens} verHref={ver("/engenharia/ordens-de-servico")} />
          <Compras bloco={dashboard.compras} verHref={ver("/suprimentos/compras")} />
        </div>
      </section>
    </div>
  );
}

export function DashboardView({ dashboard, usuario }: { dashboard: Dashboard; usuario: Pessoa }) {
  return (
    <Suspense fallback={<div style={{ padding: "20px", color: "#003333" }}>Carregando dashboard…</div>}>
      <DashboardContent dashboard={dashboard} usuario={usuario} />
    </Suspense>
  );
}
