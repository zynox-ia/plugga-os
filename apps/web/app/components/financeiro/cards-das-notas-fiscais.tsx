"use client";

import { ArrowUpRight, FileText, Link2, Unlink } from "lucide-react";
import type { CSSProperties } from "react";

import { valorEmReais } from "../../lib/compras";
import type { NotaFiscal } from "../../lib/notas-fiscais";
import estilosClientes from "../clientes/tela-clientes.module.css";
import { EmpresaComPonto } from "../suprimentos/empresa";
import { Button } from "../ui";
import estilosLancamentos from "./lancamentos.module.css";
import styles from "./notas-fiscais.module.css";

const diaLegivel = (dia: string) => dia.split("-").reverse().join("/");

/**
 * A visão em Cards das Notas fiscais (PLU-361, protótipo): a mesma grade e o mesmo
 * card de Lançamentos (3, 4, 2 e 1 colunas). Ícone da nota e, no canto, o número com
 * a empresa ("NF-e nº 1287", com algarismos tabulares); o cliente (entradas) ou fornecedor (saídas) como título, em até duas linhas; a emissão; o
 * valor em destaque; e o rodapé com o lançamento vinculado e o botão "Ver nota", que
 * abre a ficha (o arquivo só aparece na Lista). O card inteiro também abre a ficha, como a linha da lista.
 */
export function CardsDasNotasFiscais({ notas, destaque, aoAbrir }: { notas: readonly NotaFiscal[]; destaque: string | null; aoAbrir: (id: string) => void }) {
  return <div className={estilosLancamentos.areaCards}><div className={estilosLancamentos.grade}>
    {notas.map((nota, indice) => <CardDaNota key={nota.id} nota={nota} indice={indice} destacada={destaque === nota.id} aoAbrir={aoAbrir} />)}
  </div></div>;
}

function CardDaNota({ nota, indice, destacada, aoAbrir }: { nota: NotaFiscal; indice: number; destacada: boolean; aoAbrir: (id: string) => void }) {
  const valor = valorEmReais(nota.valor) ?? "R$ 0,00";
  return <article data-nota={nota.id} data-selected={destacada || undefined} aria-label={`Nota nº ${nota.numero}: ${nota.contraparte.nome}, ${valor}`}
    className={`${estilosClientes.card} ${estilosLancamentos.card} ${estilosLancamentos.entra} ${styles.cardDaNota} ${nota.tipo === "entrada" ? styles.cardEntrada : styles.cardSaida}`} style={{ "--i": indice } as CSSProperties}
    onClick={(e) => { if (!(e.target as HTMLElement).closest("button, a")) aoAbrir(nota.id); }}>
    <div className={estilosLancamentos.topo}>
      <span className={`${estilosLancamentos.caixa} ${styles.iconeDaNota}`} aria-hidden="true"><FileText size={20} /></span>
      <div className={estilosLancamentos.canto}>
        <span className={styles.numeroDaNota}>NF-e nº {nota.numero}</span><span aria-hidden="true">·</span><EmpresaComPonto empresa={nota.empresa} curto />
      </div>
    </div>
    <div className={estilosLancamentos.quem}>
      <h3><button type="button" className={styles.tituloDoCard} title={nota.contraparte.nome} onClick={() => aoAbrir(nota.id)}>{nota.contraparte.nome}</button></h3>
      <p>Emitida em {diaLegivel(nota.emitidaEm)}</p>
    </div>
    <div className={estilosLancamentos.valor}><strong>{valor}</strong></div>
    <footer className={estilosLancamentos.rodape}>
      {nota.lancamento
        ? <span className={styles.vinculo}><Link2 size={14} aria-hidden="true" /><span>Vinculada a <span className={styles.semQuebra}>{nota.lancamento.codigo}</span> <span className={styles.semQuebra}>· {nota.lancamento.situacao}</span></span></span>
        : <span className={styles.vinculo}><Unlink size={14} aria-hidden="true" /><span>Sem vínculo</span></span>}
      <Button variant="secondary" size="sm" icon={<ArrowUpRight size={14} />} aria-label={`Ver nota nº ${nota.numero}`} onClick={() => aoAbrir(nota.id)}>Ver nota</Button>
    </footer>
  </article>;
}
