import type { ReactNode } from "react";
import { EntradaDeTela } from "./entrada";
import { SplineBackground } from "./spline-background";

/** Entrada enxuta (PLU-325): o cartão de vidro abre e o texto desce em camadas, com teto. */
const ALVOS_DO_TEXTO = { cartoes: ".legal-page", itens: ".legal-header, .legal-page > :is(h1, h2, p, ul, ol)" };

export function PublicLegalLayout({ children }: { children: ReactNode }) {
  return (
    <EntradaDeTela className="auth-root legal-root" alvos={ALVOS_DO_TEXTO}>
      <SplineBackground />

      <main className="legal-page legal-page--glass">
        <header className="legal-header">
          <a className="legal-brand" href="/login" aria-label="Voltar ao login do plugga-os">
            <img src="/brand/icone-verde.svg" alt="plugga-os" />
          </a>
          <a className="legal-back" href="/login">Voltar ao login</a>
        </header>
        {children}
      </main>
    </EntradaDeTela>
  );
}
