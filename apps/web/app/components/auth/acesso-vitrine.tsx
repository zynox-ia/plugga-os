"use client";

import { useEffect, useState } from "react";
import { Check } from "lucide-react";

import { Mascara } from "../entrada";
import styles from "./acesso.module.css";

const TYPING_PHRASES = [
  "Inteligente. Unificada.",
  "Automação em tempo real.",
  "Eficiência Energética.",
  "Gestão de Frotas & Mob.",
  "IA ativa na operação.",
];

const CHART_BARS = [
  { month: "Jan", height: 17, alpha: 0.1, metric: "+11,40 %" },
  { month: "Fev", height: 24, alpha: 0.13, metric: "+15,20 %" },
  { month: "Mar", height: 20, alpha: 0.15, metric: "+13,80 %" },
  { month: "Abr", height: 29, alpha: 0.17, metric: "+18,65 %" },
  { month: "Mai", height: 26, alpha: 0.2, metric: "+17,10 %" },
  { month: "Jun", height: 34, alpha: 0.22, metric: "+21,90 %" },
  { month: "Jul", height: 31, alpha: 0.25, metric: "+20,45 %" },
  { month: "Ago", height: 40, alpha: 0.28, metric: "+25,30 %" },
  { month: "Set", height: 37, alpha: 0.3, metric: "+24,15 %" },
  { month: "Out", height: 47, alpha: 0.32, metric: "+29,60 %" },
  { month: "Nov", height: 44, alpha: 0.35, metric: "+28,40 %" },
  { month: "Dez", height: 56, alpha: 0.4, metric: "+34,85 %" },
];

const DEFAULT_ACTIVE_INDEX = CHART_BARS.length - 1;

export function AcessoVitrine() {
  const [phraseIndex, setPhraseIndex] = useState(0);
  const [displayText, setDisplayText] = useState(TYPING_PHRASES[0] ?? "");
  const [isDeleting, setIsDeleting] = useState(false);
  const [activeBarIndex, setActiveBarIndex] = useState(DEFAULT_ACTIVE_INDEX);

  useEffect(() => {
    const reduced =
      typeof window !== "undefined" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (reduced) return;

    const currentPhrase = TYPING_PHRASES[phraseIndex] ?? "";

    if (!isDeleting && displayText === currentPhrase) {
      const pause = setTimeout(() => setIsDeleting(true), 2400);
      return () => clearTimeout(pause);
    }

    if (isDeleting && displayText === "") {
      const pause = setTimeout(() => {
        setIsDeleting(false);
        setPhraseIndex((prev) => (prev + 1) % TYPING_PHRASES.length);
      }, 400);
      return () => clearTimeout(pause);
    }

    const speed = isDeleting ? 40 : 75;
    const timer = setTimeout(() => {
      setDisplayText((prev) =>
        isDeleting
          ? currentPhrase.slice(0, prev.length - 1)
          : currentPhrase.slice(0, prev.length + 1),
      );
    }, speed);

    return () => clearTimeout(timer);
  }, [displayText, isDeleting, phraseIndex]);

  useEffect(() => {
    const reduced =
      typeof window !== "undefined" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (reduced) return;

    const delay = activeBarIndex === DEFAULT_ACTIVE_INDEX ? 2600 : 1400;
    const timer = setTimeout(() => {
      setActiveBarIndex((prev) => (prev + 1) % CHART_BARS.length);
    }, delay);

    return () => clearTimeout(timer);
  }, [activeBarIndex]);

  const activeBar = CHART_BARS[activeBarIndex] ?? CHART_BARS[DEFAULT_ACTIVE_INDEX]!;
  // Cada barra tem 16px de largura + 8px de gap = 24px de passo;
  // centralizamos o rótulo do mês bem acima do topo da barra ativa.
  const tagCenterX = activeBarIndex * 24 + 8;
  const tagBottomPx = activeBar.height + 6;

  return (
    <aside className={`${styles.vitrine} auth-panel-right`} aria-label="Destaques da plataforma Plugga">
      <div className={styles.vitrineLogoWrap}>
        <img src="/brand/logo-branco.svg" alt="Plugga" className={styles.vitrineLogo} />
      </div>

      <h2 className={styles.vitrineTitle}>
        <Mascara>
          <span className={styles.vitrineLineMuted}>Gestão operacional.</span>
          <br />
          <span className={styles.vitrineLineTyped}>
            <span>{displayText}</span>
            <span className={styles.vitrineCursor} aria-hidden="true" />
          </span>
        </Mascara>
      </h2>

      <div className={styles.vitrineStage} aria-hidden="true">
        <div className={styles.vitrineRing1} />
        <div className={styles.vitrineRing2} />
        <div className={styles.vitrineRing3} />
        <div className={styles.vitrineHalo} />

        <div className={styles.vitrineChip}>
          <span className={styles.vitrineChipBadge}>
            <Check size={11} strokeWidth={2.8} />
          </span>
          <span>Eficiência Energética OPM</span>
        </div>

        <div className={styles.vitrineBackCard1} />
        <div className={styles.vitrineBackCard2} />

        <div className={`${styles.vitrineMainCard} auth-glass-card`}>
          <div className={styles.vitrineCardTop}>
            <span className={styles.vitrineCardLabel}>Eficiência operacional</span>
            <span className={styles.vitrineStatusPill}>
              <span className={styles.vitrineStatusDot} />
              <span>Sistema ativo</span>
            </span>
          </div>

          <p className={styles.vitrineMetric}>{activeBar.metric}</p>

          <div className={styles.vitrineChart}>
            <span
              className={styles.vitrineMonthTag}
              style={{
                transform: `translate(${tagCenterX}px, -${tagBottomPx}px) translateX(-50%)`,
              }}
            >
              {activeBar.month}
            </span>
            {CHART_BARS.map((bar, index) => {
              const isActive = index === activeBarIndex;
              return (
                <div
                  key={bar.month}
                  className={`${styles.vitrineBar}${isActive ? ` ${styles.vitrineBarActive}` : ""}`}
                  style={{
                    height: `${bar.height}px`,
                    animationDelay: `${index * 160}ms`,
                    ...(isActive
                      ? {}
                      : {
                          background: `linear-gradient(180deg, rgba(19, 236, 185, ${bar.alpha}) 0%, rgba(19, 236, 185, 0.04) 100%)`,
                        }),
                  }}
                />
              );
            })}
          </div>

          <div className={styles.vitrineRows}>
            <div className={styles.vitrineRow}>
              <span>Telemetria IA</span>
              <span className={styles.vitrineToggle}>
                <span className={styles.vitrineToggleKnob} />
              </span>
            </div>
            <div className={styles.vitrineRow}>
              <span>Automação em tempo real</span>
              <span className={styles.vitrineToggle}>
                <span className={styles.vitrineToggleKnob} />
              </span>
            </div>
          </div>
        </div>

        <div className={styles.vitrineToast}>
          <span className={styles.vitrineToastIcon}>
            <Check size={14} strokeWidth={2.6} />
          </span>
          <div className={styles.vitrineToastText}>
            <span className={styles.vitrineToastTitle}>Inteligência Artificial ativa</span>
            <span className={styles.vitrineToastSub}>Energia OPM · Pluggamob · CRM</span>
          </div>
        </div>
      </div>
    </aside>
  );
}
