"use client";

import { Download, Eye, Sun } from "lucide-react";
import type { CSSProperties } from "react";

import { formatarReais, ROTULO_DA_ETAPA_DO_LEAD, type Proposta } from "../../../lib/propostas";
import estilosClientes from "../../clientes/tela-clientes.module.css";
import estilosLancamentos from "../../financeiro/lancamentos.module.css";
import { EmpresaComPonto } from "../../suprimentos/empresa";
import { Button } from "../../ui";
import { baixarPdfDaProposta } from "./baixar-pdf";
import { potenciaLegivel, quandoDaAcao, SeloDoEstado } from "./partes";
import styles from "./propostas.module.css";

export type ResumoDaLinha = { potenciaKwp: number; valor: number };

/**
 * A visão em Cards das Propostas: a mesma grade e o mesmo card de Lançamentos e Notas
 * fiscais (3, 4, 2 e 1 colunas). O ícone e, no canto, o código com a empresa; o projeto
 * como título e o cliente com a cidade; o valor em destaque com a potência; e o rodapé com
 * o estado, a próxima ação (sem data) e dois botões de ícone: o olho, que abre a ficha, e o download,
 * que imprime a folha da versão vigente sem abrir a ficha. O card inteiro também abre a ficha.
 */
export function CardsDasPropostas({ propostas, resumos, hoje, destaque, aoAbrir }: {
  propostas: readonly Proposta[]; resumos: ReadonlyMap<string, ResumoDaLinha>; hoje: string; destaque: string | null; aoAbrir: (id: string) => void;
}) {
  return <div className={estilosLancamentos.areaCards}><div className={estilosLancamentos.grade}>
    {propostas.map((p, indice) => {
      const { potenciaKwp, valor } = resumos.get(p.id)!;
      const acao = quandoDaAcao(p, hoje);
      return <article key={p.id} data-proposta={p.id} data-selected={destaque === p.id || undefined} aria-label={`${p.projeto}, ${p.lead.nome}: ${formatarReais(valor)}`}
        className={`${estilosClientes.card} ${estilosLancamentos.card} ${estilosLancamentos.entra} ${styles.card}`} style={{ "--i": indice } as CSSProperties}
        onClick={(e) => { if (!(e.target as HTMLElement).closest("button, a")) aoAbrir(p.id); }}>
        <div className={estilosLancamentos.topo}>
          <span className={estilosLancamentos.caixa} aria-hidden="true"><Sun size={20} /></span>
          <div className={estilosLancamentos.canto}><span>{p.codigo}</span><span aria-hidden="true">·</span><EmpresaComPonto empresa={p.empresa} curto /></div>
        </div>
        <div className={estilosLancamentos.quem}>
          <h3><button type="button" className={styles.tituloDoCard} title={p.projeto} onClick={() => aoAbrir(p.id)}>{p.projeto}</button></h3>
          <p>{p.lead.nome} · {p.cidade}</p>
          <p><span className="sr-only">Etapa do lead no pipeline: </span>{ROTULO_DA_ETAPA_DO_LEAD[p.lead.etapa]}</p>
        </div>
        <div className={estilosLancamentos.valor}><strong>{formatarReais(valor, true)}</strong><small>{potenciaLegivel(potenciaKwp)} · v{p.vigente}</small></div>
        <footer className={estilosLancamentos.rodape}>
          <SeloDoEstado estado={p.estado} />
          {acao
            ? <span className={`${styles.acaoDoCard} ${acao.atrasada ? styles.atrasada : ""}`} title={`${p.proximaAcao!.descricao}${acao.atrasada ? " (atrasada)" : ""}`}>{p.proximaAcao!.descricao}{acao.atrasada ? <span className="sr-only"> (atrasada)</span> : null}</span>
            : <span className={`${styles.acaoDoCard} ${styles.semNada}`}>Sem próxima ação</span>}
          <span className={styles.botoesDoCard}>
            <Button variant="secondary" size="sm" iconOnly icon={<Eye size={14} />} aria-label={`Abrir a proposta ${p.codigo}`} onClick={() => aoAbrir(p.id)} />
            <Button variant="secondary" size="sm" iconOnly icon={<Download size={14} />} aria-label={`Baixar PDF da proposta ${p.codigo}`} title="Baixar PDF" onClick={() => baixarPdfDaProposta(p)} />
          </span>
        </footer>
      </article>;
    })}
  </div></div>;
}
