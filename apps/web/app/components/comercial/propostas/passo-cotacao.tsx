"use client";

import { Calendar, Check, Clock, Mail, Plus, Truck, ArrowUpRight } from "lucide-react";
import { useState } from "react";

import { diaLegivel, formatarReais } from "../../../lib/propostas";
import { custoDosMateriais, itensACotar } from "../../../lib/propostas-rascunho";
import { totalDaCotacao } from "../../../lib/propostas-solar";
import { ModalCotacao } from "./modal-cotacao";
import styles from "./passo-cotacao.module.css";
import type { PropsDoPasso } from "./tipos-do-assistente";

const ICONE = { size: 14, strokeWidth: 1.3, absoluteStrokeWidth: true } as const;

/**
 * 5. Cotação (Figma 07E · Cotação, 324:305810): os itens a cotar, as cotações dos fornecedores (a do kit, que vem do dimensionamento, e as dos itens
 * sem preço, que se registram ou se solicitam) e o resumo de custo. A escolhida de cada grupo vale para o preço.
 */
export function PassoCotacao({ r, mudar, entradas, resultado, hoje }: PropsDoPasso) {
  const [modal, setModal] = useState<"registrar" | "solicitar" | null>(null);
  const aCotar = itensACotar(r.materiais);
  const kit = entradas.kit;
  const doKit = entradas.cotacoes.map((c) => ({ c, total: totalDaCotacao(kit, c) }));
  const escolhidaAvulsa = r.cotacoesAvulsas.find((c) => c.id === r.cotacaoAvulsaId && c.estado === "registrada");
  const comPreco = resultado.custoDoKit + custoDosMateriais(r.materiais);
  const daCotacao = aCotar.length ? escolhidaAvulsa?.total ?? 0 : 0;

  function nova(dados: { fornecedor: string; total: number | null; prazoDias: number | null }, estado: "registrada" | "aguardando") {
    const id = `cotacao-${Date.now().toString(36)}`;
    mudar({ cotacoesAvulsas: [...r.cotacoesAvulsas, { id, estado, ...dados, em: hoje }], ...(estado === "registrada" ? { cotacaoAvulsaId: id } : {}) });
    setModal(null);
  }

  return <div className={styles.passo}>
    <div className={styles.cabecalho}>
      <div className={styles.titulos}>
        <h4>Cotação dos itens</h4>
        <p>{aCotar.length === 0 ? "Nenhum item sem preço" : `${aCotar.length} ${aCotar.length === 1 ? "item sem preço" : "itens sem preço"}`}</p>
      </div>
      <button type="button" className={styles.acao} onClick={() => setModal("registrar")}><Plus size={16} strokeWidth={1.4} absoluteStrokeWidth aria-hidden="true" />Registrar cotação</button>
      <button type="button" className={styles.acao} onClick={() => setModal("solicitar")}><ArrowUpRight size={16} strokeWidth={1.4} absoluteStrokeWidth aria-hidden="true" />Solicitar cotação</button>
    </div>

    {aCotar.length ? <div className={styles.itens} role="table" aria-label="Itens a cotar">
      <div className={styles.titulosDaLista} role="row"><span role="columnheader">Itens a cotar</span></div>
      {aCotar.map((m) => <div key={m.id} className={styles.item} role="row">
        <span className={styles.nome} role="cell"><strong>{m.descricao}</strong><small>{m.detalhe || "Sem preço"}</small></span>
        <span className={styles.qtd} role="cell">{m.quantidade.toLocaleString("pt-BR")} {m.unidade || "un."}</span>
        <span role="cell"><span className={styles.selo} data-tom="acotar">A cotar</span></span>
      </div>)}
    </div> : null}

    <h4 className={styles.secao}>Cotações dos fornecedores</h4>
    <div className={styles.cotacoes} data-campo="cotacao">
      {doKit.map(({ c, total }) => {
        const escolhida = c.id === entradas.cotacaoVencedoraId;
        return <article key={c.id} className={styles.cartao} data-escolhida={escolhida || undefined} aria-label={`Cotação do kit: ${c.fornecedor}`}>
          <header><span className={styles.selo} data-tom={escolhida ? "escolhida" : "registrada"}>{escolhida ? "Escolhida" : "Registrada"}</span><h5>{c.fornecedor}</h5></header>
          <strong className={styles.preco}>{formatarReais(total)}</strong>
          <ul className={styles.detalhes}>
            <li><Clock {...ICONE} aria-hidden="true" />Entrega em {c.prazoDias} dias</li>
            <li><Truck {...ICONE} aria-hidden="true" />Frete {formatarReais(c.frete)}</li>
            <li><Calendar {...ICONE} aria-hidden="true" />Kit completo do dimensionamento</li>
          </ul>
          {escolhida ? <span className={styles.escolhida}><Check size={16} strokeWidth={1.3} absoluteStrokeWidth aria-hidden="true" />Cotação escolhida</span>
            : <button type="button" className={styles.escolher} onClick={() => mudar({ cotacaoId: c.id })}>Escolher</button>}
        </article>;
      })}
      {r.cotacoesAvulsas.map((c) => {
        const escolhida = c.id === r.cotacaoAvulsaId && c.estado === "registrada";
        return <article key={c.id} className={styles.cartao} data-escolhida={escolhida || undefined} aria-label={`Cotação dos itens a cotar: ${c.fornecedor}`}>
          <header><span className={styles.selo} data-tom={escolhida ? "escolhida" : c.estado === "registrada" ? "registrada" : "acotar"}>{escolhida ? "Escolhida" : c.estado === "registrada" ? "Registrada" : "Aguardando resposta"}</span><h5>{c.fornecedor}</h5></header>
          <strong className={styles.preco} data-vazio={c.total === null || undefined}>{c.total === null ? "—" : formatarReais(c.total)}</strong>
          <ul className={styles.detalhes}>
            {c.estado === "registrada"
              ? <>{c.prazoDias ? <li><Clock {...ICONE} aria-hidden="true" />Entrega em {c.prazoDias} dias</li> : null}<li><Calendar {...ICONE} aria-hidden="true" />Registrada em {diaLegivel(c.em)}</li><li><Truck {...ICONE} aria-hidden="true" />Itens a cotar da proposta</li></>
              : <><li><Mail {...ICONE} aria-hidden="true" />Pedido registrado em {diaLegivel(c.em)}</li><li><Clock {...ICONE} aria-hidden="true" />Sem resposta ainda</li></>}
          </ul>
          {c.estado === "aguardando"
            ? <button type="button" className={styles.reenviar} onClick={() => mudar({ cotacoesAvulsas: r.cotacoesAvulsas.map((x) => (x.id === c.id ? { ...x, em: hoje } : x)) })}>Reenviar pedido</button>
            : escolhida ? <span className={styles.escolhida}><Check size={16} strokeWidth={1.3} absoluteStrokeWidth aria-hidden="true" />Cotação escolhida</span>
              : <button type="button" className={styles.escolher} onClick={() => mudar({ cotacaoAvulsaId: c.id })}>Escolher</button>}
        </article>;
      })}
    </div>

    <ul className={styles.resumo} aria-label="Resumo do custo">
      <li><span>Materiais com preço</span><strong>{formatarReais(comPreco)}</strong></li>
      <li><span>Cotação escolhida</span><strong>{formatarReais(daCotacao)}</strong></li>
      <li data-destaque><span>Custo total</span><strong>{formatarReais(comPreco + daCotacao)}</strong></li>
    </ul>
    {modal ? <ModalCotacao modo={modal} itens={aCotar.length} aoFechar={() => setModal(null)} aoConfirmar={(d) => nova(d, modal === "registrar" ? "registrada" : "aguardando")} /> : null}
  </div>;
}
