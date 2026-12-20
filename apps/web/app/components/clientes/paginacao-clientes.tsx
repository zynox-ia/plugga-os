import { ChevronLeft, ChevronRight } from "lucide-react";

import styles from "./tela-de-clientes.module.css";

/** Rodapé da lista e dos cards (Figma "Paginação"): "Mostrando 1–6 de 48" e "‹ 1 de 8 ›". */
export function PaginacaoDeClientes({ pagina, total, porPagina, aoMudar, className = "" }: { pagina: number; total: number; porPagina: number; aoMudar: (pagina: number) => void; className?: string }) {
  const paginas = Math.max(1, Math.ceil(total / porPagina));
  const de = total === 0 ? 0 : (pagina - 1) * porPagina + 1;
  const ate = Math.min(pagina * porPagina, total);
  return <nav className={`${styles.paginacao} ${className}`} aria-label="Paginação da lista de clientes">
    <span className={styles.paginacaoTexto} role="status">Mostrando {de}–{ate} de {total}</span>
    <div className={styles.paginas}>
      <button type="button" className={styles.paginaSeta} aria-label="Página anterior" disabled={pagina <= 1} onClick={() => aoMudar(pagina - 1)}><ChevronLeft size={16} strokeWidth={1.3} absoluteStrokeWidth aria-hidden="true" /></button>
      <span className={styles.paginasTexto} aria-current="page">{pagina} de {paginas}</span>
      <button type="button" className={styles.paginaSeta} aria-label="Próxima página" disabled={pagina >= paginas} onClick={() => aoMudar(pagina + 1)}><ChevronRight size={16} strokeWidth={1.3} absoluteStrokeWidth aria-hidden="true" /></button>
    </div>
  </nav>;
}
