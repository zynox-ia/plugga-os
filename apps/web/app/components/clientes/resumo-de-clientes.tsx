import { SquareCheck } from "lucide-react";

import styles from "./tela-de-clientes.module.css";

export type SituacaoFiltrada = "todos" | "true" | "false";

const SEGMENTOS: ReadonlyArray<{ valor: SituacaoFiltrada; rotulo: string }> = [
  { valor: "todos", rotulo: "Todos" },
  { valor: "true", rotulo: "Ativos" },
  { valor: "false", rotulo: "Inativos" },
];

/** "48 clientes · 42 ativos · 6 inativos", segmento de situação e botão de selecionar (Figma "Cabeçalho da lista"). */
export function ResumoDeClientes({ total, ativos, inativos, situacao, aoMudarSituacao, selecionando, aoAlternarSelecao }: {
  total: number; ativos: number; inativos: number; situacao: SituacaoFiltrada; aoMudarSituacao: (situacao: SituacaoFiltrada) => void; selecionando: boolean; aoAlternarSelecao: () => void;
}) {
  return <>
    <div className={styles.total}>
      <h2 className={styles.totalNumero} data-total-clientes>{total === 1 ? "1 cliente" : `${total} clientes`}</h2>
      <span className={styles.totalSoma}>{ativos === 1 ? "1 ativo" : `${ativos} ativos`} · {inativos === 1 ? "1 inativo" : `${inativos} inativos`}</span>
    </div>
    <div className={styles.controles}>
      <div className={styles.segmento} role="group" aria-label="Situação do cliente">
        {SEGMENTOS.map((segmento) => <button key={segmento.valor} type="button" className={styles.opcaoDeVisao} aria-pressed={situacao === segmento.valor} onClick={() => aoMudarSituacao(segmento.valor)}>{segmento.rotulo}</button>)}
      </div>
      <button type="button" className={styles.botaoDeIcone} aria-label={selecionando ? "Cancelar seleção" : "Selecionar clientes"} title={selecionando ? "Cancelar seleção" : "Selecionar clientes"} aria-pressed={selecionando} onClick={aoAlternarSelecao}>
        <SquareCheck size={18} strokeWidth={1.5} absoluteStrokeWidth aria-hidden="true" />
      </button>
    </div>
  </>;
}
