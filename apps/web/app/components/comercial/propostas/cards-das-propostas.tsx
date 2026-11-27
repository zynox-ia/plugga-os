"use client";

import { Eye, Sun } from "lucide-react";
import type { CSSProperties } from "react";

import { formatarReais, type Proposta } from "../../../lib/propostas";
import estilosClientes from "../../clientes/tela-clientes.module.css";
import estilosLancamentos from "../../financeiro/lancamentos.module.css";
import { EmpresaComPonto } from "../../suprimentos/empresa";
import { Button } from "../../ui";
import { potenciaLegivel, quandoDaAcao, SeloDoEstado } from "./partes";
import styles from "./propostas.module.css";

export type ResumoDaLinha = { potenciaKwp: number; valor: number };

/**
 * A visão em Cards das Propostas: a mesma grade e o mesmo card de Lançamentos e Notas
 * fiscais (3, 4, 2 e 1 colunas). O ícone e, no canto, o código com a empresa; o projeto
 * como título e o cliente com a cidade; o valor em destaque com a potência; e o rodapé com
 * o estado, a próxima ação e o olho que abre a ficha. O card inteiro também abre a ficha.
 */
export function CardsDasPropostas({ propostas, resumos, hoje, destaque, aoAbrir }: {
  propostas: readonly Proposta[]; resumos: ReadonlyMap<string, ResumoDaLinha>; hoje: string; destaque: string | null; aoAbrir: (id: string) => void;
}) {
  return <div className={estilosLancamentos.areaCards}><div className={estilosLancamentos.grade}>
    {propostas.map((p, indice) => {
      const { potenciaKwp, valor } = resumos.get(p.id)!;
      const acao = quandoDaAcao(p, hoje);
      return <article key={p.id} data-proposta={p.id} data-selected={destaque === p.id || undefined} aria-label={`${p.projeto}, ${p.cliente.nome}: ${formatarReais(valor)}`}
        className={`${estilosClientes.card} ${estilosLancamentos.card} ${estilosLancamentos.entra} ${styles.card}`} style={{ "--i": indice } as CSSProperties}
        onClick={(e) => { if (!(e.target as HTMLElement).closest("button, a")) aoAbrir(p.id); }}>
        <div className={estilosLancamentos.topo}>
          <span className={estilosLancamentos.caixa} aria-hidden="true"><Sun size={20} /></span>
          <div className={estilosLancamentos.canto}><span>{p.codigo}</span><span aria-hidden="true">·</span><EmpresaComPonto empresa={p.empresa} curto /></div>
        </div>
        <div className={estilosLancamentos.quem}>
          <h3><button type="button" className={styles.tituloDoCard} title={p.projeto} onClick={() => aoAbrir(p.id)}>{p.projeto}</button></h3>
          <p>{p.cliente.nome} · {p.cidade}</p>
        </div>
        <div className={estilosLancamentos.valor}><strong>{formatarReais(valor, true)}</strong><small>{potenciaLegivel(potenciaKwp)} · v{p.vigente}</small></div>
        <footer className={estilosLancamentos.rodape}>
          <SeloDoEstado estado={p.estado} />
          {acao
            ? <span className={estilosLancamentos.prazo} title={p.proximaAcao!.descricao}><span className={acao.atrasada ? styles.atrasada : undefined}>{acao.texto}</span><small>{p.proximaAcao!.descricao}</small></span>
            : <span className={`${estilosLancamentos.prazo} ${styles.semNada}`}>Sem próxima ação</span>}
          <Button variant="secondary" size="sm" iconOnly icon={<Eye size={14} />} aria-label={`Abrir a proposta ${p.codigo}`} onClick={() => aoAbrir(p.id)} />
        </footer>
      </article>;
    })}
  </div></div>;
}
