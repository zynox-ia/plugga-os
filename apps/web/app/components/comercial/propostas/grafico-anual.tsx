import styles from "./grafico-anual.module.css";

const ALTURA_DA_MAIOR = 78;

/** "Economia anual projetada · R$ mil" (Figma 07M, 326:310988): dez colunas com o valor em cima e o ano embaixo; a maior em verde escuro. */
export function GraficoAnual({ valoresEmMil }: { valoresEmMil: readonly number[] }) {
  const maximo = Math.max(1, ...valoresEmMil);
  const pico = valoresEmMil.indexOf(Math.max(...valoresEmMil));
  return <figure className={styles.grafico} aria-label="Economia anual projetada, em mil reais">
    <figcaption>Economia anual projetada · R$ mil</figcaption>
    <ol>
      {valoresEmMil.map((v, i) => <li key={i} title={`${i + 1}º ano: R$ ${v.toLocaleString("pt-BR")} mil`}>
        <span className={styles.valor}>{Math.round(v)}</span>
        <span className={styles.barra} data-pico={i === pico || undefined} style={{ height: Math.max(2, (v / maximo) * ALTURA_DA_MAIOR) }} />
        <small>{i + 1}º</small>
      </li>)}
    </ol>
  </figure>;
}
