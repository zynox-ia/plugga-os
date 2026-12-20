"use client";

import { CampoDeTexto } from "./campos";
import { GraficoAnual } from "./grafico-anual";
import styles from "./passos.module.css";
import { ResumoDaProposta } from "./resumo-da-proposta";
import type { PropsDoPasso } from "./tipos-do-assistente";

/** 7. Resultado (Figma 07M, 245:78055): investimento, economia e retorno, a economia dos dez primeiros anos e o resumo do que foi escolhido. */
export function PassoResultado({ leads, r, entradas, resultado, tentou, nota, aoMudarNota, versao }: PropsDoPasso & { nota: string; aoMudarNota: (nota: string) => void; versao: boolean }) {
  const projeto = leads.find((l) => l.id === r.leadId)?.projeto ?? "Projeto";
  return <div className={styles.passo}>
    <ResumoDaProposta projeto={projeto} entradas={entradas} resultado={resultado} />
    <GraficoAnual valoresEmMil={resultado.anos.slice(0, 10).map((a) => a.economia / 100_000)} />
    {versao ? <CampoDeTexto variante="plano" rotulo="O que mudou nesta versão" maxLength={200} placeholder="Ex.: cliente pediu mais geração" value={nota} onChange={(e) => aoMudarNota(e.target.value)} /> : null}
    {tentou && resultado.preco.erro ? <p className={styles.alerta} role="alert">{resultado.preco.erro}</p> : null}
    <div className={styles.estimativa}>
      <strong>Próxima etapa</strong>
      <span>Salve o rascunho para revisar o PDF antes de registrar o envio.</span>
    </div>
  </div>;
}
