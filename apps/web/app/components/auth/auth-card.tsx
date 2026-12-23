"use client";

import { useRef, type ReactNode } from "react";

import { COREOGRAFIA, useEntrada } from "../../lib/movimento";
import { Mascara } from "../entrada";
import { AcessoVitrine } from "./acesso-vitrine";
import styles from "./acesso.module.css";

export function AuthCard({
  title,
  description,
  icon,
  children,
  footer,
  variant = "split",
}: {
  title?: string;
  description?: string;
  icon?: ReactNode;
  children: ReactNode;
  footer?: ReactNode;
  variant?: "split" | "single";
}) {
  // Entrada (PLU-325): a marca salta, o título sobe da máscara, os campos e os
  // botões em camadas; na vitrine, o título e os cartões de vidro saltando.
  const raiz = useRef<HTMLDivElement>(null);
  useEntrada(raiz, (passos) => {
    const t = COREOGRAFIA.acesso;
    passos.pilulas(".auth-brand-header", t.marca);
    passos.titulos(".auth-panel-left .plg-titulo", t.titulo);
    passos.campos(
      ".auth-pill-field, .auth-field, .auth-panel-left .ui-field, .auth-reset-hint, .auth-hint",
      t.campos,
    );
    passos.itens(
      ".auth-form-fields .auth-pill-options, .auth-pill-submit, .auth-submit, .auth-form-fields > .ui-button, .auth-panel-left [role=status]",
      t.acoes,
    );
    passos.itens(
      ".auth-legal-notice, .auth-card-footer, .auth-panel-left > .auth-pill-options",
      t.rodape,
    );
    passos.titulos(".auth-panel-right .plg-titulo", t.vitrineTitulo);
    passos.kpis(".auth-glass-card", t.vitrine);
    passos.itens(".auth-hero-footer", t.vitrineRodape);
  });

  const isSingle = variant === "single";

  return (
    <div ref={raiz} className={`${styles.root} auth-root`} data-plg-raiz="" data-plg-aguarda="">
      <div className={styles.bgLayer} aria-hidden="true">
        <img src="/brand/acesso-fundo.png" alt="" className={styles.bgImage} />
      </div>

      <main className={styles.main}>
        {!isSingle ? (
          <div className={styles.mobileHero}>
            <img src="/brand/logo-branco.svg" alt="Plugga" className={styles.mobileBrandLogo} />
            <p className={styles.mobileHeroTitle}>
              <span className={styles.mobileHeroLineMuted}>Gestão operacional.</span>
              <span className={styles.mobileHeroLineBright}>Inteligente. Unificada.</span>
            </p>
          </div>
        ) : null}

        <div className={`${styles.frame}${isSingle ? ` ${styles.frameSingle}` : ""}`}>
          <div
            className={`${styles.panelLeft}${isSingle ? ` ${styles.panelSingle}` : ""} auth-panel-left`}
          >
            {!isSingle ? (
              <div className={`${styles.brandHeader} auth-brand-header`}>
                <img src="/brand/icone-verde.svg" alt="Plugga" className={styles.brandSymbol} />
              </div>
            ) : icon ? (
              <div className={`${styles.iconBadge} auth-brand-header`} aria-hidden="true">
                {icon}
              </div>
            ) : null}

            {title || description ? (
              <div
                className={`${styles.headerGroup}${isSingle ? ` ${styles.headerGroupCentered}` : ""}`}
              >
                {title ? (
                  <h1 className={`${styles.title} auth-form-title`}>
                    <Mascara>{title}</Mascara>
                  </h1>
                ) : null}
                {description ? (
                  <p className={`${styles.subtitle} auth-form-subtitle`}>
                    <Mascara>{description}</Mascara>
                  </p>
                ) : null}
              </div>
            ) : null}

            {children}

            {footer ? (
              <div className={`${styles.backLink} auth-card-footer`}>{footer}</div>
            ) : null}
          </div>

          {!isSingle ? <AcessoVitrine /> : null}
        </div>
      </main>

      <footer className={styles.pageFooter}>
        {isSingle ? (
          <div className={styles.mobileBottomLogo}>
            <img src="/brand/logo-branco.svg" alt="Plugga" className={styles.mobileBrandLogo} />
          </div>
        ) : null}
        <p className={styles.footerCopy}>© 2026 Plugga · Waze Energia</p>
        <nav className={styles.footerLinks} aria-label="Links legais">
          <a href="/termos" className={styles.footerLink}>
            Termos de uso
          </a>
          <a href="/privacidade" className={styles.footerLink}>
            Política de privacidade
          </a>
        </nav>
      </footer>
    </div>
  );
}
