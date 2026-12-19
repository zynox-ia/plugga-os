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

import type { HealthCheck } from "../lib/api";
import { COREOGRAFIA, useEntrada } from "../lib/movimento";
import { useSessionUser } from "../lib/use-session-user";
import { Mascara } from "./entrada";
import styles from "./dashboard-figma.module.css";

type HeroTab = "financeiro" | "comercial" | "operacao";

const FUNNEL_ITEMS = [
  { label: "Leads", count: 420, width: "86%", bg: "rgba(0, 124, 95, 0.38)" },
  { label: "Qualificados", count: 186, width: "54%", bg: "rgba(0, 124, 95, 0.31)" },
  { label: "Propostas", count: 74, width: "33%", bg: "rgba(0, 124, 95, 0.25)" },
  { label: "Fechados", count: 23, width: "18%", bg: "#00af88" },
];

const WEEK_DAYS = [
  { label: "Seg", active: false },
  { label: "Ter", active: false },
  { label: "Qua", active: false },
  { label: "Qui", active: true },
  { label: "Sex", active: false },
  { label: "Sáb", active: false },
];

const TAB_EXPORTS: Record<HeroTab, string[][]> = {
  financeiro: [
    ["Indicador", "Valor"],
    ["Faturamento líquido", "R$ 1,52 mi"],
    ["Meta do mês", "72%"],
    ["Projeção", "R$ 2,1 mi"],
    ["EBITDA", "27,1%"],
    ["Margem líquida", "21,4%"],
  ],
  comercial: [
    ["Indicador", "Valor"],
    ["Vendas fechadas no mês", "R$ 980 mil"],
    ["Meta do mês", "64%"],
    ["Pipeline", "R$ 3,4 mi"],
    ["Conversão", "23%"],
    ["Ticket médio", "R$ 42 mil"],
  ],
  operacao: [
    ["Indicador", "Valor"],
    ["Ordens concluídas no mês", "312"],
    ["Entregues no prazo", "81%"],
    ["Equipes em campo", "6"],
    ["SLA médio", "2,4 dias"],
    ["Retrabalho", "3,1%"],
  ],
};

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
    <div ref={ref} className={styles.heroVisual}>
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
            <pattern id="dashVisualGrid" width="46" height="46" patternUnits="userSpaceOnUse">
              <path
                d="M 46 0 L 0 0 0 46"
                fill="none"
                stroke="rgba(202, 220, 219, 0.52)"
                strokeWidth="1"
              />
            </pattern>
          ) : null}
        </defs>
        <path d={panelPath} fill="url(#dashVisualBgGrad)" />
        {showGrid ? <path d={panelPath} fill="url(#dashVisualGrid)" /> : null}
      </svg>
      {children}
    </div>
  );
}

function FinancialGrowthChart({ hasNotch }: { hasNotch: boolean }) {
  return (
    <HeroVisualBox hasNotch={hasNotch} showGrid>
      <div className={styles.chartTagDashed}>
        <span className={styles.chartTagSolidMuted}>Projeção</span>
        <span className={styles.chartTagDashedValue}>R$ 2,1 mi</span>
      </div>
      <div className={styles.chartTagSolid}>
        <span className={styles.chartTagSolidMuted}>Abr</span>
        <span className={styles.chartTagSolidValue}>R$ 1,52 mi</span>
      </div>
      <svg
        className={styles.chartSvg}
        viewBox="0 0 640 256"
        fill="none"
        preserveAspectRatio="xMidYMax meet"
        aria-label="Curva de faturamento líquido e projeção até abril"
      >
        <defs>
          <linearGradient id="dashFinArea" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#00af88" stopOpacity="0.24" />
            <stop offset="100%" stopColor="#00af88" stopOpacity="0.01" />
          </linearGradient>
        </defs>
        <path
          className={styles.animAreaFade}
          d="M 28 238 L 108 202 L 188 214 L 268 164 L 348 138 L 428 96 L 428 256 L 28 256 Z"
          fill="url(#dashFinArea)"
        />
        <path
          className={styles.animLineDraw}
          pathLength={1}
          d="M 28 238 L 108 202 L 188 214 L 268 164 L 348 138 L 428 96"
          stroke="#007c5f"
          strokeWidth="3"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <path
          className={styles.animLineDrawDelayed}
          d="M 428 96 L 522 38"
          stroke="#007c5f"
          strokeWidth="3"
          strokeDasharray="6 7"
          strokeLinecap="round"
        />
        <circle className={styles.animDotPop} style={{ animationDelay: "120ms" }} cx="28" cy="238" r="5" fill="#ffffff" stroke="#007c5f" strokeWidth="2.5" />
        <circle className={styles.animDotPop} style={{ animationDelay: "200ms" }} cx="108" cy="202" r="5" fill="#ffffff" stroke="#007c5f" strokeWidth="2.5" />
        <circle className={styles.animDotPop} style={{ animationDelay: "280ms" }} cx="188" cy="214" r="5" fill="#ffffff" stroke="#007c5f" strokeWidth="2.5" />
        <circle className={styles.animDotPop} style={{ animationDelay: "360ms" }} cx="268" cy="164" r="5" fill="#ffffff" stroke="#007c5f" strokeWidth="2.5" />
        <circle className={styles.animDotPop} style={{ animationDelay: "440ms" }} cx="348" cy="138" r="5" fill="#ffffff" stroke="#007c5f" strokeWidth="2.5" />
        <circle className={styles.animDotPop} style={{ animationDelay: "520ms" }} cx="428" cy="96" r="6" fill="#00af88" stroke="#007c5f" strokeWidth="2.5" />
        <circle
          className={styles.animDotPop}
          style={{ animationDelay: "660ms" }}
          cx="522"
          cy="38"
          r="7"
          fill="#ffffff"
          stroke="#007c5f"
          strokeWidth="2.5"
          strokeDasharray="3 3"
        />
      </svg>
    </HeroVisualBox>
  );
}

function CommercialFunnelChart({ hasNotch }: { hasNotch: boolean }) {
  return (
    <HeroVisualBox hasNotch={hasNotch}>
      <div className={styles.funnelWrap} aria-label="Funil comercial do mês">
        {FUNNEL_ITEMS.map((item, idx) => (
          <div className={styles.funnelRow} key={item.label}>
            <span className={styles.funnelLabel}>{item.label}</span>
            <div className={styles.funnelBarTrack}>
              <div
                className={styles.funnelBar}
                style={{
                  width: item.width,
                  backgroundColor: item.bg,
                  animationDelay: `${idx * 90}ms`,
                }}
              />
              <span
                className={styles.funnelCount}
                style={{ animationDelay: `${idx * 90 + 180}ms` }}
              >
                {item.count}
              </span>
            </div>
          </div>
        ))}
        <p className={styles.funnelFootnote}>Conversão de lead para venda: 5,5%</p>
      </div>
    </HeroVisualBox>
  );
}

function OperationsLineChart({ hasNotch }: { hasNotch: boolean }) {
  return (
    <HeroVisualBox hasNotch={hasNotch}>
      <div className={styles.opChartWrap} aria-label="Ordens concluídas versus planejadas na semana">
        <div className={styles.opLegend}>
          <span className={styles.opLegendItem}>
            <span className={styles.opDotSolid} />
            <span>Concluídas</span>
          </span>
          <span className={styles.opLegendItem}>
            <span className={styles.opDotRing} />
            <span>Planejadas</span>
          </span>
        </div>

        <div className={styles.opChartArea}>
          <span className={styles.opCalloutPlan}>64 planejadas</span>
          <span className={styles.opCalloutDone}>58 concluídas</span>

          <svg
            width="100%"
            height="100%"
            viewBox="0 0 600 186"
            fill="none"
            preserveAspectRatio="none"
          >
            <defs>
              <linearGradient id="dashOpArea" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#00af88" stopOpacity="0.2" />
                <stop offset="100%" stopColor="#00af88" stopOpacity="0" />
              </linearGradient>
            </defs>
            <text x="12" y="42" fill="#596e6e" fontSize="11">60</text>
            <text x="12" y="88" fill="#596e6e" fontSize="11">40</text>
            <text x="12" y="134" fill="#596e6e" fontSize="11">20</text>

            <line x1="36" y1="38" x2="600" y2="38" stroke="rgba(0,51,51,0.06)" strokeWidth="1" />
            <line x1="36" y1="84" x2="600" y2="84" stroke="rgba(0,51,51,0.06)" strokeWidth="1" />
            <line x1="36" y1="130" x2="600" y2="130" stroke="rgba(0,51,51,0.06)" strokeWidth="1" />

            <line className={styles.animGuideRise} x1="358" y1="12" x2="358" y2="182" stroke="#afc2c2" strokeWidth="1.5" />

            <path
              className={styles.animAreaFade}
              d="M 36 74 C 96 56, 134 36, 194 58 C 254 80, 300 62, 358 50 C 418 40, 470 50, 520 96 C 555 128, 578 144, 600 156 L 600 186 L 36 186 Z"
              fill="url(#dashOpArea)"
            />
            <path
              className={styles.animAreaFade}
              style={{ animationDelay: "140ms" }}
              d="M 36 60 C 96 42, 134 28, 194 46 C 254 64, 300 48, 358 34 C 418 24, 470 38, 520 82 C 555 112, 578 132, 600 146"
              stroke="#7fb8ae"
              strokeWidth="2"
              strokeDasharray="5 5"
              fill="none"
            />
            <path
              className={styles.animLineDraw}
              pathLength={1}
              d="M 36 74 C 96 56, 134 36, 194 58 C 254 80, 300 62, 358 50 C 418 40, 470 50, 520 96 C 555 128, 578 144, 600 156"
              stroke="#00af88"
              strokeWidth="2.5"
              fill="none"
            />
            <circle className={styles.animDotPop} style={{ animationDelay: "460ms" }} cx="358" cy="34" r="4.5" fill="#ffffff" stroke="#7fb8ae" strokeWidth="2" />
            <circle className={styles.animDotPop} style={{ animationDelay: "520ms" }} cx="358" cy="50" r="5" fill="#00af88" stroke="#ffffff" strokeWidth="2" />
          </svg>
        </div>

        <div className={styles.opXAxis}>
          {WEEK_DAYS.map((day) => (
            <span key={day.label} className={day.active ? styles.opXAxisActive : undefined}>
              {day.label}
            </span>
          ))}
        </div>
      </div>
    </HeroVisualBox>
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

function DashboardContent({ health: _health }: { health: HealthCheck | null }) {
  void _health;
  const [activeTab, setActiveTab] = useState<HeroTab>("financeiro");
  const { usuario } = useSessionUser();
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

  const primeiroNome = usuario?.name?.trim().split(/\s+/)[0] || "Plugga";

  function handleExport() {
    const rows = TAB_EXPORTS[activeTab];
    const csv = rows.map((row) => row.map((cell) => `"${cell}"`).join(";")).join("\n");
    const blob = new Blob([`\uFEFF${csv}`], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `dashboard-${activeTab}.csv`;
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
          <h1 className={styles.greeting}>
            <Mascara>{`Bom dia, ${primeiroNome}`}</Mascara>
          </h1>
          <p className={styles.subtitle}>
            Abril de 2026 · R$ 1,52 mi faturados · 72% da meta
          </p>
        </div>

        <div className={styles.headerActions}>
          <button type="button" className={styles.secondaryBtn} onClick={handleExport}>
            <Download size={16} strokeWidth={1.8} aria-hidden="true" />
            <span>Exportar</span>
          </button>
          <Link href="/comercial/pipelines" className={styles.primaryBtn}>
            <Plus size={16} strokeWidth={2.2} aria-hidden="true" />
            <span>Nova proposta</span>
          </Link>
        </div>
      </header>

      {/* Hero Bento Card + "19 decisões aguardam" */}
      <section className={`${styles.heroWrap} dashboard-bento-card`} aria-label="Resumo do mês">
        <div className={styles.decisionsPocket}>
          <Link href="/financeiro/lancamentos" className={styles.decisionsCard}>
            <span className={styles.decisionsIcon} aria-hidden="true">
              <CircleCheck size={18} strokeWidth={1.9} />
            </span>
            <span className={styles.decisionsText}>
              <strong className={styles.decisionsTitle}>19 decisões aguardam</strong>
              <span className={styles.decisionsSub}>faturas, propostas e compras</span>
            </span>
            <span className={styles.accentArrowBtn} aria-hidden="true">
              <ArrowUpRight size={18} strokeWidth={2} />
            </span>
          </Link>
        </div>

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
              <>
                <div className={styles.heroMetricGroup}>
                  <p className={styles.heroMetricLabel}>Faturamento líquido</p>
                  <p className={styles.heroMetricValue}>R$ 1,52 mi</p>
                </div>
                <div className={styles.progressGroup}>
                  <div className={styles.progressTrack} aria-hidden="true">
                    <div key="fin-prog" className={styles.progressFill} style={{ width: "72%" }} />
                  </div>
                  <div className={styles.progressMeta}>
                    <span className={styles.progressMetaLeft}>72% da meta do mês</span>
                    <span className={styles.progressMetaRight}>Projeção R$ 2,1 mi</span>
                  </div>
                </div>
                <div className={styles.miniRow}>
                  <div className={styles.miniCard}>
                    <span className={styles.miniIcon} aria-hidden="true">
                      <Activity size={18} strokeWidth={1.8} />
                    </span>
                    <span className={styles.miniLabel}>EBITDA</span>
                    <p className={styles.miniValue}>27,1%</p>
                  </div>
                  <div className={styles.miniCard}>
                    <span className={styles.miniIcon} aria-hidden="true">
                      <CreditCard size={18} strokeWidth={1.8} />
                    </span>
                    <span className={styles.miniLabel}>Margem líquida</span>
                    <p className={styles.miniValue}>21,4%</p>
                  </div>
                </div>
              </>
            ) : activeTab === "comercial" ? (
              <>
                <div className={styles.heroMetricGroup}>
                  <p className={styles.heroMetricLabel}>Vendas fechadas no mês</p>
                  <p className={styles.heroMetricValue}>R$ 980 mil</p>
                </div>
                <div className={styles.progressGroup}>
                  <div className={styles.progressTrack} aria-hidden="true">
                    <div key="com-prog" className={styles.progressFill} style={{ width: "64%" }} />
                  </div>
                  <div className={styles.progressMeta}>
                    <span className={styles.progressMetaLeft}>64% da meta do mês</span>
                    <span className={styles.progressMetaRight}>Pipeline R$ 3,4 mi</span>
                  </div>
                </div>
                <div className={styles.miniRow}>
                  <div className={styles.miniCard}>
                    <span className={styles.miniIcon} aria-hidden="true">
                      <Target size={18} strokeWidth={1.8} />
                    </span>
                    <span className={styles.miniLabel}>Conversão</span>
                    <p className={styles.miniValue}>23%</p>
                  </div>
                  <div className={styles.miniCard}>
                    <span className={styles.miniIcon} aria-hidden="true">
                      <CreditCard size={18} strokeWidth={1.8} />
                    </span>
                    <span className={styles.miniLabel}>Ticket médio</span>
                    <p className={styles.miniValue}>R$ 42 mil</p>
                  </div>
                </div>
              </>
            ) : (
              <>
                <div className={styles.heroMetricGroup}>
                  <p className={styles.heroMetricLabel}>Ordens concluídas no mês</p>
                  <p className={styles.heroMetricValue}>312</p>
                </div>
                <div className={styles.progressGroup}>
                  <div className={styles.progressTrack} aria-hidden="true">
                    <div key="op-prog" className={styles.progressFill} style={{ width: "81%" }} />
                  </div>
                  <div className={styles.progressMeta}>
                    <span className={styles.progressMetaLeft}>81% entregues no prazo</span>
                    <span className={styles.progressMetaRight}>6 equipes em campo</span>
                  </div>
                </div>
                <div className={styles.miniRow}>
                  <div className={styles.miniCard}>
                    <span className={styles.miniIcon} aria-hidden="true">
                      <Clock size={18} strokeWidth={1.8} />
                    </span>
                    <span className={styles.miniLabel}>SLA médio</span>
                    <p className={styles.miniValue}>2,4 dias</p>
                  </div>
                  <div className={styles.miniCard}>
                    <span className={styles.miniIcon} aria-hidden="true">
                      <RotateCcw size={18} strokeWidth={1.8} />
                    </span>
                    <span className={styles.miniLabel}>Retrabalho</span>
                    <p className={styles.miniValue}>3,1%</p>
                  </div>
                </div>
              </>
            )}
          </div>

          {activeTab === "financeiro" ? (
            <FinancialGrowthChart hasNotch={hasNotch} />
          ) : activeTab === "comercial" ? (
            <CommercialFunnelChart hasNotch={hasNotch} />
          ) : (
            <OperationsLineChart hasNotch={hasNotch} />
          )}
        </div>
      </section>

      {/* Grid Bento inferior — 3 colunas */}
      <section className={styles.bentoGrid} aria-label="Indicadores operacionais e financeiros">
        {/* Coluna 1: Contas do mês */}
        <article className={`${styles.cardLight} dashboard-bento-card`}>
          <div className={styles.cardHeader}>
            <h2 className={styles.cardTitle}>Contas do mês</h2>
          </div>

          <div>
            <p className={styles.kpiNum}>R$ 412 mil</p>
            <p className={styles.kpiSub}>saldo projetado até 30 de abril</p>
          </div>

          <div className={styles.splitBar} aria-hidden="true">
            <span className={styles.splitBarGreen} />
            <span className={styles.splitBarGray} />
          </div>

          <div className={styles.accountsList}>
            <div className={styles.accountRow}>
              <span className={styles.dotGreen} aria-hidden="true" />
              <div className={styles.accountText}>
                <span className={styles.accountLabel}>A receber</span>
                <span className={styles.accountCount}>42 lançamentos</span>
              </div>
              <span className={styles.accountAmount}>R$ 1,18 mi</span>
            </div>
            <div className={styles.accountRow}>
              <span className={styles.dotGray} aria-hidden="true" />
              <div className={styles.accountText}>
                <span className={styles.accountLabel}>A pagar</span>
                <span className={styles.accountCount}>5 para aprovar</span>
              </div>
              <span className={styles.accountAmount}>R$ 768 mil</span>
            </div>
          </div>

          <div className={styles.alertPillRed}>
            <CircleAlert size={16} strokeWidth={2} aria-hidden="true" />
            <span className={styles.alertPillRedStrong}>R$ 64,2 mil vencidos</span>
            <span className={styles.alertPillRedCount}>9 lançamentos</span>
          </div>
        </article>

        {/* Coluna 2: Tarefas atrasadas */}
        <article className={`${styles.cardDark} dashboard-bento-card`}>
          <div className={styles.cardHeader}>
            <h2 className={styles.cardTitle}>Tarefas atrasadas</h2>
          </div>

          <div className={styles.inlineTotal}>
            <p className={styles.kpiNum}>14</p>
            <span className={styles.kpiSub}>atrasadas em 3 departamentos</span>
          </div>

          <div className={styles.deptBox}>
            <div className={styles.deptRow}>
              <CreditCard size={16} strokeWidth={1.8} aria-hidden="true" />
              <span className={styles.deptName}>Financeiro</span>
              <span className={styles.deptCount}>6</span>
            </div>
            <div className={styles.deptRow}>
              <HardHat size={16} strokeWidth={1.8} aria-hidden="true" />
              <span className={styles.deptName}>Engenharia e Obras</span>
              <span className={styles.deptCount}>5</span>
            </div>
            <div className={styles.deptRow}>
              <Zap size={16} strokeWidth={1.8} aria-hidden="true" />
              <span className={styles.deptName}>Energia e OPM</span>
              <span className={styles.deptCount}>3</span>
            </div>
          </div>

          <div className={styles.darkFooter}>
            <div className={styles.darkFooterRow}>
              <span>Concluídas hoje</span>
              <span className={styles.darkFooterVal}>18 de 26</span>
            </div>
            <div className={styles.darkProgressTrack} aria-hidden="true">
              <div className={styles.darkProgressFill} style={{ width: "69%" }} />
            </div>
          </div>
        </article>

        {/* Coluna 3: Ordens de serviço + Compras */}
        <div className={styles.stackedCol}>
          <article className={`${styles.cardLight} dashboard-bento-card`}>
            <div className={styles.osHeader}>
              <span className={styles.osBadgeIcon} aria-hidden="true">
                <HardHat size={18} strokeWidth={1.8} />
              </span>
              <div className={styles.osHeaderText}>
                <h2 className={styles.cardTitle}>Ordens de serviço</h2>
                <span className={styles.kpiSub}>Engenharia e Obras</span>
              </div>
              <Link
                href="/engenharia/ordens-de-servico"
                className={`${styles.accentArrowBtn} ${styles.accentArrowBtnSm}`}
                aria-label="Abrir ordens de serviço"
              >
                <ArrowUpRight size={16} strokeWidth={2} aria-hidden="true" />
              </Link>
            </div>

            <div className={styles.osBottom}>
              <div className={styles.inlineMetric}>
                <p className={styles.kpiNum}>37</p>
                <span className={styles.kpiSub}>em aberto</span>
              </div>
              <div className={styles.badgesRow}>
                <span className={styles.pillRed}>4 atrasadas</span>
                <span className={styles.pillAccent}>
                  <span className={styles.dotAccent} aria-hidden="true" />
                  <span>6 em campo</span>
                </span>
              </div>
            </div>
          </article>

          <article className={`${styles.comprasCard} dashboard-bento-card`}>
            <div>
              <h2 className={styles.cardTitle}>Compras</h2>
              <p className={styles.kpiSub}>Suprimentos</p>
            </div>

            <div className={styles.inlineMetric}>
              <p className={styles.kpiNum}>11</p>
              <span className={styles.kpiSub}>pedidos · R$ 48,6 mil</span>
            </div>

            <div className={styles.comprasFooter}>
              <span className={styles.pillRed}>3 vencidos</span>
            </div>

            <img
              src="/brand/dashboard-compras-3d.png"
              alt=""
              aria-hidden="true"
              className={styles.comprasArt}
            />
          </article>
        </div>
      </section>
    </div>
  );
}

export function DashboardView({ health }: { health: HealthCheck | null }) {
  return (
    <Suspense fallback={<div style={{ padding: "20px", color: "#003333" }}>Carregando dashboard…</div>}>
      <DashboardContent health={health} />
    </Suspense>
  );
}
