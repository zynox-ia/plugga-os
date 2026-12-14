"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";

import { COREOGRAFIA, useEntrada } from "../../lib/movimento";
import { Mascara } from "../entrada";
import { SplineBackground } from "../spline-background";

const TYPING_PHRASES = [
  "Inteligente. Unificada.",
  "Automação em Tempo Real.",
  "Eficiência Energética OPM.",
  "Gestão de Frotas & Mob.",
  "Inteligência Artificial Ativa.",
];

export function AuthCard({
  title,
  description,
  children,
  footer,
  variant = "split",
}: {
  title?: string;
  description?: string;
  children: ReactNode;
  footer?: ReactNode;
  variant?: "split" | "single";
}) {
  const [phraseIndex, setPhraseIndex] = useState(0);
  const [displayText, setDisplayText] = useState("");
  const [isDeleting, setIsDeleting] = useState(false);
  // Entrada (PLU-325): a marca salta, o título sobe da máscara, os campos e os
  // botões em camadas; na vitrine, o título e os cartões de vidro saltando.
  const raiz = useRef<HTMLDivElement>(null);
  useEntrada(raiz, (passos) => {
    const t = COREOGRAFIA.acesso;
    passos.pilulas(".auth-brand-header", t.marca);
    passos.titulos(".auth-panel-left .plg-titulo", t.titulo);
    passos.campos(".auth-pill-field, .auth-field, .auth-panel-left .ui-field, .auth-reset-hint, .auth-hint", t.campos);
    passos.itens(".auth-form-fields .auth-pill-options, .auth-pill-submit, .auth-submit, .auth-form-fields > .ui-button, .auth-panel-left [role=status]", t.acoes);
    passos.itens(".auth-legal-notice, .auth-card-footer, .auth-panel-left > .auth-pill-options", t.rodape);
    passos.titulos(".auth-panel-right .plg-titulo", t.vitrineTitulo);
    passos.kpis(".auth-glass-card", t.vitrine);
    passos.itens(".auth-hero-footer", t.vitrineRodape);
  });

  useEffect(() => {
    const currentPhrase = TYPING_PHRASES[phraseIndex] ?? "";

    if (!isDeleting && displayText === currentPhrase) {
      const pauseTimeout = setTimeout(() => {
        setIsDeleting(true);
      }, 1500);
      return () => clearTimeout(pauseTimeout);
    }

    if (isDeleting && displayText === "") {
      const pauseTimeout = setTimeout(() => {
        setIsDeleting(false);
        setPhraseIndex((prev) => (prev + 1) % TYPING_PHRASES.length);
      }, 400);
      return () => clearTimeout(pauseTimeout);
    }

    const speed = isDeleting ? 45 : 85;
    const timeout = setTimeout(() => {
      setDisplayText((prev) =>
        isDeleting
          ? currentPhrase.slice(0, prev.length - 1)
          : currentPhrase.slice(0, prev.length + 1)
      );
    }, speed);

    return () => clearTimeout(timeout);
  }, [displayText, isDeleting, phraseIndex]);

  return (
    <div ref={raiz} className="auth-root" data-plg-raiz="" data-plg-aguarda="">
      <SplineBackground />

      <div className={`auth-frame${variant === "single" ? " auth-frame--single" : ""}`}>
        {/* Left Form Panel */}
        <div className="auth-panel-left">
          <div className="auth-brand-header">
            <img src="/brand/icone-azul.svg" alt="Plugga" className="auth-brand-logo" />
          </div>
          {title ? <h1 className="auth-form-title"><Mascara>{title}</Mascara></h1> : null}
          {description ? <p className="auth-form-subtitle"><Mascara>{description}</Mascara></p> : null}
          {children}
          {footer ? <div className={variant === "single" ? "auth-card-footer" : "auth-pill-options"}>{footer}</div> : null}
        </div>

        {variant === "split" ? (
          <div className="auth-panel-right">
          <div className="auth-hero-content">
            <h2 className="auth-hero-title">
              <Mascara>
                Gestão Operacional. <br />
                <span className="auth-hero-highlight">
                  {displayText}
                  <span className="auth-typing-cursor">|</span>
                </span>
              </Mascara>
            </h2>

            {/* Floating Glassmorphic UI Card Showcase (Centered) */}
            <div className="auth-glass-showcase">
              {/* Card 1: Main Balance / Status */}
              <div className="auth-glass-card auth-glass-card--main">
                <div className="auth-glass-card-header">
                  <span className="auth-glass-badge">plugga-os • Sistema Ativo</span>
                  <div className="auth-glass-status-dot" />
                </div>
                <div className="auth-glass-card-body">
                  <span className="auth-glass-label">Eficiência Operacional</span>
                  <div className="auth-glass-val">+34.85%</div>
                </div>

                {/* Vertical Bar Micro Chart */}
                <div className="auth-glass-chart">
                  <div className="auth-glass-bar" style={{ height: "45%" }} />
                  <div className="auth-glass-bar" style={{ height: "65%" }} />
                  <div className="auth-glass-bar" style={{ height: "40%" }} />
                  <div className="auth-glass-bar" style={{ height: "85%" }} />
                  <div className="auth-glass-bar auth-glass-bar--active" style={{ height: "100%" }} />
                  <div className="auth-glass-bar" style={{ height: "70%" }} />
                  <div className="auth-glass-bar" style={{ height: "90%" }} />
                </div>
              </div>

              {/* Floating Widget 2 */}
              <div className="auth-glass-card auth-glass-card--floating">
                <div className="auth-glass-user-icon">
                  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                    <polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2" />
                  </svg>
                </div>
                <div className="auth-glass-user-info">
                  <strong>Unidade Consumidora OPM</strong>
                  <span>Operação Ativa • Telemetria IA</span>
                </div>
                <div className="auth-glass-arrow">›</div>
              </div>
            </div>

            {/* Footer module badges */}
            <div className="auth-hero-footer">
              <span>Energia OPM</span>
              <span>•</span>
              <span>Pluggamob</span>
              <span>•</span>
              <span>CRM</span>
              <span>•</span>
              <span>Agentes IA</span>
            </div>
          </div>
          </div>
        ) : null}
      </div>
    </div>
  );
}
