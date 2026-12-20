import { ROTULO_DO_MES } from "../../../lib/propostas-solar";
import styles from "./grafico-mensal.module.css";

/** O maior passo de grade "bonito" (…, 0,5 / 1 / 2 / 5 / 10…) que ainda dá três intervalos até o maior valor. */
function passoDaGrade(maximo: number): number {
  const bruto = maximo / 3;
  if (!(bruto > 0)) return 1;
  const potencia = 10 ** Math.floor(Math.log10(bruto));
  return [5, 2, 1].map((m) => m * potencia).find((p) => p <= bruto) ?? potencia;
}

const casas = (n: number) => n.toLocaleString("pt-BR", { maximumFractionDigits: 1 });
const ALTURA_DA_GRADE = 95;

/**
 * "Geração mensal estimada" (Figma 07E, 326:310272): doze colunas em MWh sobre uma grade, com o mês de maior geração em verde
 * escuro. A escala vai até o último traço da grade que cabe no maior valor, como no desenho.
 */
export function GraficoMensal({ valoresKwh }: { valoresKwh: readonly number[] }) {
  const mwh = valoresKwh.map((v) => v / 1000);
  const maximo = Math.max(0, ...mwh);
  const passo = passoDaGrade(maximo);
  const ultimo = Math.max(passo, Math.floor(maximo / passo) * passo);
  const tracos = Array.from({ length: Math.round(ultimo / passo) + 1 }, (_, i) => i * passo);
  const porUnidade = ALTURA_DA_GRADE / ultimo;
  const pico = mwh.indexOf(maximo);
  return <figure className={styles.grafico} aria-label="Geração mensal estimada, em MWh">
    <figcaption><strong>Geração mensal estimada</strong><span>MWh</span></figcaption>
    <div className={styles.area}>
      {tracos.map((t) => <span key={t} className={styles.traco} style={{ bottom: t * porUnidade }}><i>{casas(t)}</i></span>)}
      <ol className={styles.barras}>
        {mwh.map((v, i) => <li key={ROTULO_DO_MES[i]} title={`${ROTULO_DO_MES[i]}: ${v.toLocaleString("pt-BR", { maximumFractionDigits: 2 })} MWh`}>
          <span className={styles.barra} data-pico={i === pico || undefined} style={{ height: Math.max(0, v * porUnidade) }} />
          <small>{ROTULO_DO_MES[i]![0]!.toUpperCase() + ROTULO_DO_MES[i]!.slice(1)}</small>
        </li>)}
      </ol>
    </div>
  </figure>;
}
