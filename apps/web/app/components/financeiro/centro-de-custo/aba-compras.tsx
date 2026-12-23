"use client";

import { etapasDeCompra, type CompraDoProjeto } from "@plugga/shared";
import { Banknote, CircleCheck, ClipboardList, FileText, MapPin, Package, ShieldCheck, type LucideIcon } from "lucide-react";
import { Fragment } from "react";

import type { ItemDoMenu } from "../../clientes/base/menu-de-acoes";
import estilos from "./aba-compras.module.css";
import { contagemDePedidos, etapasDasCompras, paraCentavos, reais, ROTULO_CURTO_DA_ETAPA_DA_COMPRA, subtituloDoPedido, tracosDaEtapa } from "./detalhes-do-projeto";
import { AcoesDaLinha, CartaoDaLista, IconeDaLinha, ListaVazia, TextoDaLinha } from "./pecas-da-lista";
import pecas from "./pecas-da-lista.module.css";

const ICONE = { strokeWidth: 1.3, absoluteStrokeWidth: true, "aria-hidden": true } as const;
const ICONE_DA_ETAPA: Readonly<Record<(typeof etapasDeCompra)[number], LucideIcon>> = {
  pedido_gerado: ClipboardList,
  analise_estoque: Package,
  cotacoes: FileText,
  aprovacao_compra: ShieldCheck,
  pagamento: Banknote,
  retirada: MapPin,
  concluido: CircleCheck,
};

export type LinhaDeCompra = { compra: CompraDoProjeto; itens: ItemDoMenu[]; aoVer: () => void };

/**
 * Compras (Figma 06I): o total dos pedidos e as 7 etapas ligadas por uma linha, cada uma com o valor que está nela (a etapa com pedidos
 * ganha borda e a Concluída, cheia); embaixo, a lista de pedidos com a barra de 7 traços da etapa em que cada um está.
 */
export function AbaCompras({ compras, linhas, container }: { compras: readonly CompraDoProjeto[]; linhas: readonly LinhaDeCompra[]; container: HTMLElement | null }) {
  const { etapas, total, pedidos } = etapasDasCompras(compras);
  return <div className={estilos.aba}>
    <section className={estilos.faixa} aria-label="Compras do projeto">
      <div className={estilos.total}>
        <span>Compras do projeto</span>
        <strong>{reais(total)}</strong>
        <small>{contagemDePedidos(pedidos)}</small>
      </div>
      <ol className={estilos.etapas} aria-label="Pedidos por etapa">
        {etapas.map((e, i) => {
          const Icone = ICONE_DA_ETAPA[e.etapa];
          const com = e.pedidos > 0;
          return <Fragment key={e.etapa}>
            {i > 0 ? <li className={estilos.ligacao} aria-hidden="true" /> : null}
            <li className={estilos.etapa} data-com-pedidos={com ? "true" : undefined} data-concluida={e.etapa === "concluido" && com ? "true" : undefined}>
              <span className={estilos.quadrado}><Icone size={21} {...ICONE} /></span>
              <span className={estilos.legenda}>
                <b>{e.rotulo}</b>
                {com ? <small>{e.valor > 0 ? reais(e.valor) : contagemDePedidos(e.pedidos)}</small> : null}
              </span>
              <span className="sr-only">{com ? `${contagemDePedidos(e.pedidos)}, ${e.valor > 0 ? reais(e.valor) : "sem valor"}` : "nenhum pedido"}</span>
            </li>
          </Fragment>;
        })}
      </ol>
    </section>
    <CartaoDaLista titulo="Pedidos de compra" rotulo="Pedidos de compra do projeto">
      {linhas.length === 0
        ? <ListaVazia titulo="Nenhum pedido de compra" texto="Os pedidos de compra gerados para este projeto aparecem aqui, com a etapa em que cada um está." />
        : <>
          <div className={`${pecas.cabecalho} ${estilos.cabecalho}`}>
            <span>Pedido</span>
            <span className={pecas.centro}>Etapa</span>
            <span className={pecas.direita}>Valor</span>
            <span className={pecas.centro}>Ações</span>
          </div>
          {linhas.map(({ compra: c, itens, aoVer }) => <div key={c.id} className={`${pecas.linha} ${estilos.linha}`}>
            <span className={`${pecas.primeira} ${estilos.nome}`}>
              <IconeDaLinha icone={ClipboardList} tom="entrada" />
              <TextoDaLinha titulo={c.titulo} apoio={subtituloDoPedido(c)} apoioNoCelular={`${c.codigo} · ${ROTULO_CURTO_DA_ETAPA_DA_COMPRA[c.etapa]}`} />
            </span>
            <span className={estilos.etapaDoPedido}>
              <b>{ROTULO_CURTO_DA_ETAPA_DA_COMPRA[c.etapa]}</b>
              <span className={estilos.tracos} role="img" aria-label={`Etapa ${tracosDaEtapa(c.etapa)} de ${etapasDeCompra.length}`}>
                {etapasDeCompra.map((e, i) => <i key={e} data-cheio={i < tracosDaEtapa(c.etapa) ? "true" : undefined} />)}
              </span>
            </span>
            <span className={`${pecas.valor} ${pecas.direita} ${estilos.valor}`}>{c.valor === null ? "—" : reais(paraCentavos(c.valor))}</span>
            <span className={`${pecas.celula} ${estilos.acoes}`}><AcoesDaLinha nome={c.titulo} rotuloDoVer="Ver pedido" aoVer={aoVer} itens={itens} container={container} /></span>
            <span className={estilos.barraDoCelular} aria-hidden="true">{etapasDeCompra.map((e, i) => <i key={e} data-cheio={i < tracosDaEtapa(c.etapa) ? "true" : undefined} />)}</span>
          </div>)}
        </>}
    </CartaoDaLista>
  </div>;
}
