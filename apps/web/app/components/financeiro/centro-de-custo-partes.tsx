import { Check, Sun, Wrench, type LucideIcon } from "lucide-react";

import { barraDoOrcamento, reais, resumoDoProjeto, ROTULO_DA_SITUACAO, type LinhaDeNota, type Projeto, type SituacaoDoProjeto } from "../../lib/prototipo-centro-de-custo";
import styles from "./centro-de-custo.module.css";

/** Partes do Centro de custo (PLU-362) usadas pela lista e pelo detalhe; sem estado, servem ao servidor e ao cliente. */

/**
 * O selo da situação do projeto, só na paleta (pedido do André, nada de verde): não iniciado em neutro, em
 * andamento em azul e concluído em marinho cheio, com o visto.
 */
export function SeloDaSituacao({ situacao, pequeno }: { situacao: SituacaoDoProjeto; pequeno?: boolean }) {
  return <span className={`${styles.selo} ${styles[`selo_${situacao}`]} ${pequeno ? styles.seloPequeno : ""}`}>
    {situacao === "concluido" ? <Check size={pequeno ? 10 : 12} strokeWidth={2.6} aria-hidden="true" /> : <span className={styles.seloPonto} aria-hidden="true" />}
    {ROTULO_DA_SITUACAO[situacao]}
  </span>;
}

/** O ícone do projeto: físico (energia solar, eletroposto) ou serviço. */
export const iconeDoProjeto = (p: Pick<Projeto, "classe">): LucideIcon => (p.classe === "servico" ? Wrench : Sun);

/**
 * A nota pequena sob o número grande de um cartão do resumo: no máximo duas linhas, cada uma curta
 * (`line-clamp: 2` é só a rede de segurança). O `extra` de uma linha some no celular.
 */
export function NotaEmLinhas({ linhas }: { linhas: readonly LinhaDeNota[] }) {
  return <span className={styles.notaEmLinhas}>{linhas.map((l) => <span key={l.base}>{l.base}{l.extra ? <span className={styles.notaExtra}>{l.extra}</span> : null}</span>)}</span>;
}

/** O orçamento consumido: barra e percentual, em perigo quando passa de 100%. */
export function Orcamento({ projeto }: { projeto: Projeto }) {
  const { orcamento } = resumoDoProjeto(projeto);
  if (!orcamento) return <span className={styles.semOrcamento}>Sem orçamento</span>;
  return <span className={styles.orcamento}>
    <strong className={orcamento.estourou ? styles.negativo : undefined}>{orcamento.percentual}%</strong>
    <span className={`${styles.trilho} ${orcamento.estourou ? styles.trilhoEstourado : ""}`} aria-hidden="true"><span style={{ inlineSize: `${Math.min(100, orcamento.percentual)}%` }} /></span>
    <small>{orcamento.estourou ? "acima do orçamento" : `de ${reais(orcamento.valor)}`}</small>
  </span>;
}

/**
 * A barra do orçamento no estilo da barra do Estoque (pedido do André em
 * 27/11/2026): sólido o que já saiu, hachurado o a pagar, o traço no limite do
 * orçamento e a legenda embaixo; marinho perto do limite (sem âmbar), vermelho só quando passa.
 * Só `span`, para caber também dentro da nota de um card de métrica.
 */
export function BarraDoOrcamento({ projeto }: { projeto: Projeto }) {
  const b = barraDoOrcamento(resumoDoProjeto(projeto));
  if (!b) return <span className={styles.semOrcamentoNaLinha}>Sem orçamento</span>;
  return <span className={`${styles.barraOrc} ${styles[`barraOrc_${b.tom}`]}`} role="img" aria-label={b.rotulo}>
    <span className={styles.barraOrcTrilho} aria-hidden="true">
      <span className={styles.barraOrcAPagar} style={{ width: `${b.comprometido}%` }} />
      <span className={styles.barraOrcSaiu} style={{ width: `${b.saiu}%` }} />
      <span className={styles.barraOrcLimite} style={{ left: `${b.limite}%` }} />
    </span>
    <span className={styles.barraOrcLegenda} aria-hidden="true">{b.legenda}</span>
  </span>;
}
