import { ChevronLeft, ChevronRight } from "lucide-react";
import styles from "./lista-de-negocios.module.css";

export function PaginacaoDosNegocios({ pagina, totalItens, itensPorPagina, aoMudarPagina }: {
  pagina: number;
  totalItens: number;
  itensPorPagina: number;
  aoMudarPagina: (pagina: number) => void;
}) {
  const totalPaginas = Math.max(1, Math.ceil(totalItens / itensPorPagina));
  const inicio = (pagina - 1) * itensPorPagina + 1;
  const fim = Math.min(pagina * itensPorPagina, totalItens);
  return (
    <nav className={`lista-paginacao ${styles.paginacao}`} aria-label="Paginação da lista de negócios">
      <span className={`lista-paginacao-info ${styles.paginacaoInfo}`} role="status">Mostrando {inicio}–{fim} de {totalItens}</span>
      <div className={`lista-paginacao-controles ${styles.paginacaoControles}`}>
        <button type="button" className={styles.paginacaoBotao} disabled={pagina <= 1} onClick={() => aoMudarPagina(pagina - 1)} aria-label="Página anterior">
          <ChevronLeft size={16} strokeWidth={1.3} absoluteStrokeWidth aria-hidden="true" />
        </button>
        <span className={styles.paginacaoPosicao} aria-current="page">{pagina} de {totalPaginas}</span>
        <button type="button" className={styles.paginacaoBotao} disabled={pagina >= totalPaginas} onClick={() => aoMudarPagina(pagina + 1)} aria-label="Próxima página">
          <ChevronRight size={16} strokeWidth={1.3} absoluteStrokeWidth aria-hidden="true" />
        </button>
      </div>
    </nav>
  );
}
