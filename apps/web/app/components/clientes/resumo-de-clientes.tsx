import { CircleCheck, CircleX, List, SquareCheck, type LucideIcon } from "lucide-react";

import styles from "./tela-de-clientes.module.css";

export type SituacaoFiltrada = "todos" | "true" | "false";

const SEGMENTOS: ReadonlyArray<{ valor: SituacaoFiltrada; rotulo: string; icone: LucideIcon }> = [
  { valor: "todos", rotulo: "Todos", icone: List },
  { valor: "true", rotulo: "Ativos", icone: CircleCheck },
  { valor: "false", rotulo: "Inativos", icone: CircleX },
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
        {SEGMENTOS.map(({ valor, rotulo, icone: Icone }) => <button key={valor} type="button" className={styles.opcaoDeVisao} aria-pressed={situacao === valor} onClick={() => aoMudarSituacao(valor)}><Icone size={15} strokeWidth={1.3} absoluteStrokeWidth aria-hidden="true" />{rotulo}</button>)}
      </div>
      <button type="button" className={styles.botaoDeIcone} aria-label={selecionando ? "Cancelar seleção" : "Selecionar clientes"} title={selecionando ? "Cancelar seleção" : "Selecionar clientes"} aria-pressed={selecionando} onClick={aoAlternarSelecao}>
        <SquareCheck size={18} strokeWidth={1.5} absoluteStrokeWidth aria-hidden="true" />
      </button>
    </div>
  </>;
}
