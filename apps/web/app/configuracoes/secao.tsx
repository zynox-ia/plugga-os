import type { LucideIcon } from "lucide-react";
import type { ReactNode } from "react";

import estilos from "./casca.module.css";

/** Cartão de vidro com ícone, título e descrição: a base de todas as abas de Configurações (Figma 268:353083). */
export function SecaoDeConfiguracao({ icone: Icone, titulo, descricao, children }: { icone: LucideIcon; titulo: string; descricao: string; children: ReactNode }) {
  return (
    <section className={`${estilos.secao} plg-cartao`} aria-label={titulo}>
      <div className={estilos.secaoTopo}>
        <span className={estilos.secaoIcone} aria-hidden="true"><Icone size={16} strokeWidth={1.3} absoluteStrokeWidth /></span>
        <div className={estilos.secaoTitulos}><h2>{titulo}</h2><p>{descricao}</p></div>
      </div>
      {children}
    </section>
  );
}
