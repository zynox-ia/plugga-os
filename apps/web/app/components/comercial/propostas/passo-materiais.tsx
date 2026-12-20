"use client";

import { Plus, Trash2 } from "lucide-react";
import { useState } from "react";

import { formatarReais } from "../../../lib/propostas";
import { itensACotar, type MaterialAvulso } from "../../../lib/propostas-rascunho";
import { areaDoSistemaM2, formatarDecimal, linhasDoKit, type KitQuantidades } from "../../../lib/propostas-solar";
import { CampoDeNumero } from "./campos";
import { ModalMaterial } from "./modal-material";
import styles from "./passo-materiais.module.css";
import type { PropsDoPasso } from "./tipos-do-assistente";

type Linha = {
  chave: string;
  nome: string;
  detalhe: string;
  /** O selo de origem: tom e texto. */
  selo: { tom: "estoque" | "distribuidor" | "acotar"; texto: string };
  quantidade: number | null;
  unidade: string;
  unitario: number | null;
  total: number | null;
  /** Como editar a quantidade (kit ou avulso); sem isso, a quantidade só se lê. */
  aoMudarQuantidade?: (n: number) => void;
  aoRemover?: () => void;
  campo?: "modulos" | "inversores";
  erro?: string;
};

/** 4. Materiais (Figma 07D, 324:301572): o kit que o dimensionamento pede (com o preço do distribuidor escolhido) e os itens avulsos. */
export function PassoMateriais({ r, mudar, entradas, resultado, erroDoKit, estoque }: PropsDoPasso) {
  const [adicionando, setAdicionando] = useState(false);
  const { kit } = entradas;
  const vencedora = entradas.cotacoes.find((c) => c.id === entradas.cotacaoVencedoraId);
  const distribuidor = vencedora?.fornecedor ?? "Distribuidor";
  const editarKit = (chave: "modulos" | "inversores" | "estruturas" | "protecoes", n: number) => {
    const q = Math.max(0, Math.round(n));
    if (chave === "modulos") mudar({ modulos: q }); else mudar({ ajustes: { ...r.ajustes, [chave]: q } });
  };
  const sub: Record<string, string> = {
    modulos: `${entradas.premissas.potenciaDoModuloWp} Wp cada`, inversor: `${kit.inversorKw} kW cada`, estrutura: "Fixação dos módulos", protecao: "String box, DPS, disjuntores, cabos e conectores", frete: vencedora ? `Entrega em ${vencedora.prazoDias} dias` : "",
  };
  const chaveDoKit: Record<string, keyof KitQuantidades & ("modulos" | "inversores" | "estruturas" | "protecoes")> = { modulos: "modulos", inversor: "inversores", estrutura: "estruturas", protecao: "protecoes" } as never;
  const doKit: Linha[] = (vencedora ? linhasDoKit(kit, vencedora) : []).map((l) => {
    const chave = chaveDoKit[l.categoria];
    return {
      chave: l.categoria, nome: l.categoria === "modulos" ? `Módulo fotovoltaico ${entradas.premissas.potenciaDoModuloWp} Wp` : l.descricao, detalhe: sub[l.categoria] ?? "", selo: { tom: "distribuidor", texto: distribuidor },
      quantidade: l.categoria === "frete" ? null : l.quantidade, unidade: "", unitario: l.unitario, total: l.total,
      ...(chave ? { aoMudarQuantidade: (n: number) => editarKit(chave as never, n) } : {}),
      ...(chave === "estruturas" || chave === "protecoes" ? { aoRemover: () => editarKit(chave as never, 0) } : {}),
      ...(l.categoria === "modulos" ? { campo: "modulos" as const } : l.categoria === "inversor" ? { campo: "inversores" as const } : {}),
      ...(l.categoria === "inversor" && erroDoKit?.campo === "inversores" ? { erro: erroDoKit.mensagem } : {}),
    };
  });
  const avulsas: Linha[] = r.materiais.map((m) => ({
    chave: m.id, nome: m.descricao, detalhe: m.origem === "acotar" ? m.detalhe || "Sem preço" : m.detalhe,
    selo: { tom: m.origem, texto: m.selo }, quantidade: m.quantidade, unidade: m.unidade, unitario: m.unitario, total: m.unitario === null ? null : Math.round(m.quantidade * m.unitario),
    aoMudarQuantidade: (n) => mudar({ materiais: r.materiais.map((x) => (x.id === m.id ? { ...x, quantidade: Math.max(0, n) } : x)) }),
    aoRemover: () => mudar({ materiais: r.materiais.filter((x) => x.id !== m.id) }),
  }));
  const linhas = [...doKit, ...avulsas];
  const itens = linhas.filter((l) => l.quantidade !== null);
  const deDistribuidor = doKit.filter((l) => l.quantidade !== null).length + r.materiais.filter((m) => m.origem === "distribuidor").length;
  const doEstoque = r.materiais.filter((m) => m.origem === "estoque").length;
  const aCotar = itensACotar(r.materiais).length;
  const custoParcial = resultado.custoDoKit + r.materiais.reduce((s, m) => s + (m.unitario === null ? 0 : Math.round(m.quantidade * m.unitario)), 0);
  const partes = [`${itens.length} ${itens.length === 1 ? "item" : "itens"}`, `${doEstoque} do estoque`, `${deDistribuidor} de distribuidor`, `${aCotar} a cotar`];

  return <div className={styles.passo}>
    <div className={styles.cabecalho}>
      <div className={styles.titulos}>
        <h4>Materiais da proposta</h4>
        <p>Sistema de {formatarDecimal(resultado.potenciaKwp, 1)} kWp · {kit.modulos} módulos de {entradas.premissas.potenciaDoModuloWp} Wp · {formatarDecimal(areaDoSistemaM2(kit.modulos), 0)} m²</p>
      </div>
      <button type="button" className={styles.adicionar} onClick={() => setAdicionando(true)}><Plus size={16} strokeWidth={1.4} absoluteStrokeWidth aria-hidden="true" />Adicionar material</button>
    </div>
    <div className={styles.tabela} role="table" aria-label="Materiais da proposta">
      <div className={`${styles.linha} ${styles.titulosDaTabela}`} role="row">
        <span role="columnheader">Material</span><span role="columnheader">Origem</span><span role="columnheader" className={styles.direita}>Qtd.</span>
        <span role="columnheader" className={styles.direita}>Custo unit.</span><span role="columnheader" className={styles.direita}>Total</span><span role="columnheader" aria-label="Ações" />
      </div>
      {linhas.map((l) => <div key={l.chave} className={styles.linha} role="row" {...(l.campo ? { "data-campo": l.campo } : {})}>
        <span className={styles.nome} role="cell"><strong>{l.nome}</strong>{l.detalhe ? <small>{l.detalhe}</small> : null}</span>
        <span role="cell"><span className={styles.selo} data-tom={l.selo.tom} title={l.selo.texto}>{l.selo.texto}</span></span>
        <span className={`${styles.direita} ${styles.qtd}`} role="cell">
          {l.quantidade === null ? "1" : l.aoMudarQuantidade
            ? <CampoDeNumero semRotulo rotulo={`Quantidade: ${l.nome}`} valor={l.quantidade} max={100_000} casas={l.unidade ? 1 : 0} aparar className={styles.campoQtd} {...(l.erro ? { erro: l.erro } : {})} aoMudar={l.aoMudarQuantidade} {...(l.unidade ? { sufixo: l.unidade } : {})} />
            : l.quantidade}
        </span>
        <span className={`${styles.direita} ${l.unitario === null ? styles.vazio : ""}`} role="cell">{l.unitario === null ? "—" : formatarReais(l.unitario)}</span>
        <span className={`${styles.direita} ${styles.total} ${l.total === null ? styles.vazio : ""}`} role="cell">{l.total === null ? "—" : formatarReais(l.total)}</span>
        <span role="cell">{l.aoRemover ? <button type="button" className={styles.remover} aria-label={`Remover ${l.nome}`} onClick={l.aoRemover}><Trash2 size={18} strokeWidth={1.3} absoluteStrokeWidth aria-hidden="true" /></button> : null}</span>
      </div>)}
    </div>
    <div className={styles.resumo}>
      <div><strong>{partes.join(" · ")}</strong><span>Os itens a cotar seguem para a etapa Cotação.</span></div>
      <div className={styles.custo}><span>Custo parcial</span><strong>{formatarReais(custoParcial)}</strong></div>
    </div>
    {adicionando ? <ModalMaterial estoque={estoque} materiais={r.materiais} aoFechar={() => setAdicionando(false)}
      aoAdicionar={(novos: MaterialAvulso[]) => { mudar({ materiais: [...r.materiais, ...novos] }); setAdicionando(false); }} /> : null}
  </div>;
}
