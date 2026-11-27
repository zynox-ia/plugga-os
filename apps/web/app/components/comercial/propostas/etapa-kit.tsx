"use client";

import { Check, RotateCcw, Truck } from "lucide-react";

import { formatarReais } from "../../../lib/propostas";
import { cotacaoMaisBarata, totalDaCotacao, type EntradasDaProposta, type ResultadoDaProposta } from "../../../lib/propostas-solar";
import { Badge, Button } from "../../ui";
import visao from "../../pipelines/resumo-do-lead.module.css";
import { CampoNumerico } from "./campo-numerico";
import type { PropsDaEtapa } from "./etapa-cliente";
import styles from "./nova-proposta.module.css";

type Item = { chave: "modulos" | "inversores" | "estruturas" | "protecoes"; descricao: string; unitario: number };

/** 4. Kit e cotação: a composição com quantidades editáveis, e as cotações lado a lado, com a vencedora marcada. */
export function EtapaKit({ r, mudar, entradas, resultado, erroDoKit }: PropsDaEtapa & { entradas: EntradasDaProposta; resultado: ResultadoDaProposta }) {
  const { kit, cotacoes } = entradas;
  const vencedora = cotacoes.find((c) => c.id === entradas.cotacaoVencedoraId);
  const maisBarata = cotacaoMaisBarata(kit, cotacoes);
  const itens: Item[] = [
    { chave: "modulos", descricao: `Módulos de ${entradas.premissas.potenciaDoModuloWp} Wp`, unitario: vencedora?.modulo ?? 0 },
    { chave: "inversores", descricao: `Inversor de ${kit.inversorKw} kW`, unitario: Math.round((vencedora?.inversorPorKw ?? 0) * kit.inversorKw) },
    { chave: "estruturas", descricao: "Estrutura de fixação", unitario: vencedora?.estrutura ?? 0 },
    { chave: "protecoes", descricao: "Cabos e proteção", unitario: vencedora?.protecao ?? 0 },
  ];
  const editar = (chave: Item["chave"], quantidade: number) => {
    const n = Math.round(quantidade);
    if (chave === "modulos") mudar({ modulos: n });
    else { const ajustes = { ...r.ajustes }; ajustes[chave] = n; mudar({ ajustes }); }
  };
  const ajustado = Object.keys(r.ajustes).length > 0;
  return <div className={visao.resumo}>
    <section className={visao.secao} aria-labelledby="etapa-composicao">
      <h3 id="etapa-composicao">Composição do kit{vencedora ? ` · cotação de ${vencedora.fornecedor}` : ""}</h3>
      <table className={styles.tabela}>
        <caption className="sr-only">Itens do kit com quantidade, valor unitário e total</caption>
        <thead><tr><th scope="col">Item</th><th scope="col">Quantidade</th><th scope="col">Unitário</th><th scope="col">Total</th></tr></thead>
        <tbody>
          {itens.map((item) => <tr key={item.chave}>
            <th scope="row" data-l="Item">{item.descricao}</th>
            <td data-l="Quantidade" data-campo={item.chave}><CampoNumerico semRotulo label={`Quantidade: ${item.descricao}`} max={100_000} valor={kit[item.chave]} aoMudar={(q) => editar(item.chave, q)} className={styles.quantidade}
              {...(item.chave === "inversores" && erroDoKit?.campo === "inversores" ? { erro: erroDoKit.mensagem } : {})} /></td>
            <td data-l="Unitário">{formatarReais(item.unitario)}</td>
            <td data-l="Total">{formatarReais(item.unitario * kit[item.chave])}</td>
          </tr>)}
          <tr><th scope="row" data-l="Item"><Truck size={13} aria-hidden="true" /> Frete</th><td data-l="Quantidade">—</td><td data-l="Unitário">{formatarReais(resultado.linhasDoKit.length ? vencedora?.frete ?? 0 : 0)}</td><td data-l="Total">{formatarReais(resultado.linhasDoKit.length ? vencedora?.frete ?? 0 : 0)}</td></tr>
        </tbody>
        <tfoot><tr><th scope="row" colSpan={3}>Custo do kit</th><td data-l="Custo do kit"><strong>{formatarReais(resultado.custoDoKit)}</strong></td></tr></tfoot>
      </table>
      {ajustado ? <div className={styles.acoesDaSecao}><Button variant="secondary" size="sm" icon={<RotateCcw size={14} />} onClick={() => mudar({ ajustes: {} })}>Voltar à sugestão</Button></div> : null}
    </section>

    <section className={visao.secao} aria-labelledby="etapa-cotacoes">
      <h3 id="etapa-cotacoes">Fornecedor e cotação vencedora</h3>
      <fieldset className={styles.cotacoes} data-campo="cotacao">
        <legend className="sr-only">Cotação vencedora</legend>
        {cotacoes.map((c) => {
          const total = totalDaCotacao(kit, c);
          return <label key={c.id} className={styles.cotacao}>
            <input className="sr-only" type="radio" name="cotacao-vencedora" value={c.id} checked={entradas.cotacaoVencedoraId === c.id} onChange={() => mudar({ cotacaoId: c.id })} />
            <span className={styles.marca} aria-hidden="true"><Check size={14} /></span>
            <span className={styles.cotacaoTexto}>
              <strong>{c.fornecedor}</strong>
              <small>Entrega em {c.prazoDias} dias · frete {formatarReais(c.frete)}</small>
            </span>
            <span className={styles.cotacaoTotal}>
              <strong>{formatarReais(total, true)}</strong>
              {maisBarata === c.id ? <Badge tone="info">Menor preço</Badge> : null}
            </span>
          </label>;
        })}
      </fieldset>
    </section>
  </div>;
}
