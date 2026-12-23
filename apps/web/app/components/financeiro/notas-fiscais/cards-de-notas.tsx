"use client";

import type { NotaFiscal } from "@plugga/shared";
import { FileText } from "lucide-react";
import type { CSSProperties, MouseEvent } from "react";

import { valorEmReais } from "../../../lib/compras";
import { diaDaEmissaoComAno } from "../../../lib/notas-fiscais-tela";
import estilos from "./cards-de-notas.module.css";
import { ArquivoDaNota, CaixaDeSelecao, CodigoDeBarras, ICONE, LancamentoDaNota, MenuDaNota, RodapeDaLista, ROTULO_DO_MODELO, type AcoesDaNota } from "./pecas-das-notas";

/** A visão em Cards (Figma 05B): um papel por nota, com o picote entre quem emitiu e o valor. A página é a mesma da Lista, com 6 por vez (3 no celular). */
export function CardsDeNotas({ notas, total, pagina, paginas, tamanho, selecionando, selecionadas, acoes, aoAlternar, aoAnexar, aoMudarPagina }: {
  notas: readonly NotaFiscal[];
  total: number;
  pagina: number;
  paginas: number;
  tamanho: number;
  selecionando: boolean;
  selecionadas: readonly string[];
  acoes: AcoesDaNota;
  aoAlternar: (id: string) => void;
  aoAnexar: (nota: NotaFiscal) => void;
  aoMudarPagina: (pagina: number) => void;
}) {
  return <div className={estilos.conjunto}>
    <div className={estilos.grade} role="list" aria-label="Notas fiscais">
      {notas.map((n, i) => {
        const marcada = selecionadas.includes(n.id);
        const abrir = (e: MouseEvent) => { if ((e.target as HTMLElement).closest("button, a, label, input")) return; if (selecionando) aoAlternar(n.id); else acoes.aoVer(n); };
        return <div key={n.id} role="listitem" className={estilos.carta} data-nota={n.id} data-lado={n.tipo} data-selecionada={marcada ? "true" : undefined} data-cancelada={n.estado === "cancelada" ? "true" : undefined} style={{ "--i": i } as CSSProperties}>
          <article className={estilos.papel} onClick={abrir} aria-label={`Nota nº ${n.numero}: ${n.contraparte.nome}, ${valorEmReais(n.valor)}`}>
            <div className={estilos.numero}>
              {selecionando ? <CaixaDeSelecao marcada={marcada} rotulo={`Selecionar a nota nº ${n.numero}`} aoMudar={() => aoAlternar(n.id)} /> : null}
              <span className={estilos.icone} aria-hidden="true"><FileText size={20} {...ICONE} /></span>
              <span className={estilos.numeroTexto}><span className={estilos.modelo}>{ROTULO_DO_MODELO[n.modelo]}</span><span className={estilos.numeroGrande}>Nº {n.numero}</span></span>
              <span className={estilos.empresa} data-empresa={n.empresa}><i aria-hidden="true" />{n.empresa === "plugga" ? "Plugga" : "Waze"}</span>
              <MenuDaNota nota={n} acoes={acoes} classe={estilos.menu} />
            </div>
            <div className={estilos.cliente}>
              <button type="button" className={estilos.abrir} title={n.contraparte.nome} onClick={() => (selecionando ? aoAlternar(n.id) : acoes.aoVer(n))}>{n.contraparte.nome}</button>
              <span className={estilos.emitidaEm}>Emitida em {diaDaEmissaoComAno(n.emitidaEm)}</span>
            </div>
            <span className={estilos.picote} aria-hidden="true" />
            <div className={estilos.valor}><strong>{valorEmReais(n.valor)}</strong><CodigoDeBarras semente={n.id} /></div>
            <div className={estilos.rodape}>
              <LancamentoDaNota nota={n} aoVincular={acoes.aoVincular} separador />
              <ArquivoDaNota nota={n} aoAnexar={aoAnexar} />
            </div>
          </article>
        </div>;
      })}
    </div>
    <RodapeDaLista solto pagina={pagina} paginas={paginas} mostradas={notas.length} total={total} tamanho={tamanho} aoMudarPagina={aoMudarPagina} />
  </div>;
}
