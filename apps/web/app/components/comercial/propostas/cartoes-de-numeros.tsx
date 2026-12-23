"use client";

import styles from "./cartoes-de-numeros.module.css";

/** Os três cartões de números do topo dos passos (Figma 07B, 07E, 07J, 07M): o primeiro, em verde escuro, é o destaque. */
export function CartoesDeNumeros({ itens, rotulo }: { rotulo: string; itens: readonly { rotulo: string; valor: string }[] }) {
  return <ul className={styles.numeros} aria-label={rotulo}>
    {itens.map((item, i) => <li key={item.rotulo} data-destaque={i === 0 || undefined}><span>{item.rotulo}</span><strong>{item.valor}</strong></li>)}
  </ul>;
}
