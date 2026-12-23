"use client";

import type { MaterialDoProjeto } from "@plugga/shared";
import { ArrowUpRight, Package } from "lucide-react";

import type { ItemDoMenu } from "../../clientes/base/menu-de-acoes";
import { ROTA_ESTOQUE } from "../../../lib/estoque";
import estilos from "./aba-material.module.css";
import { custoDaUnidade, diaLegivel, fatiasDoMaterial, materialDaLista, paraCentavos, quantidadeLegivel, reais, ROTULO_DA_SITUACAO_DO_ESTOQUE } from "./detalhes-do-projeto";
import { FUNDO_DA_LEGENDA, MeioCirculoDoMaterial } from "./meio-circulo-do-material";
import { AcoesDaLinha, CartaoDaLista, ListaVazia, Selo, TextoDaLinha } from "./pecas-da-lista";
import pecas from "./pecas-da-lista.module.css";

export type LinhaDeMaterial = { material: MaterialDoProjeto; itens: ItemDoMenu[]; aoVer: () => void };

/**
 * Material (Figma 06H): o meio círculo com o custo do estoque por item, a legenda (nome, valor e %) e a tabela "Itens retirados" (quanto o projeto
 * usa, quando e por quem saiu por último, o saldo e a situação do estoque agora). Uma linha por item, líquida: o que voltou por devolução ao estoque já
 * está descontado da quantidade e do valor, e o item devolvido por inteiro não aparece. "Abrir estoque" leva ao Estoque, em outra aba.
 */
export function AbaMaterial({ material, linhas, container, podeAbrirEstoque }: { material: readonly MaterialDoProjeto[]; linhas: readonly LinhaDeMaterial[]; container: HTMLElement | null; podeAbrirEstoque: boolean }) {
  const { fatias, total, itens } = fatiasDoMaterial(material);
  const ordem = materialDaLista(material).map((m) => m.id);
  const ordenadas = [...linhas].sort((a, b) => ordem.indexOf(a.material.id) - ordem.indexOf(b.material.id));

  return <div className={estilos.aba}>
    {material.length === 0 ? null : <section className={estilos.resumo} aria-label="Material do estoque">
      <MeioCirculoDoMaterial fatias={fatias} total={total} itens={itens} />
      <ul className={estilos.itens}>
        {fatias.map((f, i) => <li key={f.chave}>
          <span className={estilos.cor} style={{ background: FUNDO_DA_LEGENDA[Math.min(i, FUNDO_DA_LEGENDA.length - 1)] }} aria-hidden="true" />
          <span className={estilos.textoDoItem}>
            <span className={estilos.rotuloDoItem}>{f.nome}</span>
            <span className={estilos.valorDoItem}><strong>{reais(f.valor)}</strong><small>{f.percentual}%</small></span>
          </span>
        </li>)}
      </ul>
    </section>}
    <CartaoDaLista titulo="Itens retirados" rotulo="Itens retirados do estoque"
      acao={podeAbrirEstoque ? <a className={estilos.abrir} href={ROTA_ESTOQUE} target="_blank" rel="noreferrer">Abrir estoque<ArrowUpRight size={14} strokeWidth={1.3} absoluteStrokeWidth aria-hidden="true" /></a> : undefined}>
      {ordenadas.length === 0
        ? <ListaVazia titulo="Nenhum material retirado" texto="O que sair do estoque para este projeto aparece aqui, com o custo do dia da saída. O que voltar ao estoque por devolução é descontado." />
        : <>
          <div className={`${pecas.cabecalho} ${estilos.cabecalho}`}>
            <span>Item</span>
            <span className={pecas.centro}>Usado</span>
            <span className={pecas.centro}>Retirado</span>
            <span className={pecas.centro}>Disponível</span>
            <span className={pecas.centro}>Situação do estoque</span>
            <span className={pecas.direita}>Valor</span>
            <span className={pecas.centro}>Ações</span>
          </div>
          {ordenadas.map(({ material: m, itens: menu, aoVer }) => {
            const situacao = ROTULO_DA_SITUACAO_DO_ESTOQUE[m.situacaoDoEstoque];
            const usado = quantidadeLegivel(m.quantidade, m.unidade);
            return <div key={m.id} className={`${pecas.linha} ${estilos.linha}`}>
              <span className={`${pecas.primeira} ${estilos.nomeDaLinha}`}>
                <span className={pecas.icone} aria-hidden="true"><Package size={16} strokeWidth={1.3} absoluteStrokeWidth /></span>
                <TextoDaLinha titulo={m.nome} apoio={m.categoria ? `${m.item} · ${m.categoria}` : m.item} apoioNoCelular={`${m.item} · ${usado}`} />
              </span>
              <span className={`${estilos.dado} ${estilos.usado}`}><b>{usado}</b><small>{custoDaUnidade(m.custoUnitario)}</small></span>
              <span className={`${estilos.dado} ${estilos.retirado}`}><b>{diaLegivel(m.data)}</b><small>{m.registradaPor ?? "—"}</small></span>
              <span className={`${estilos.disponivel}`}><span className={pecas.soCelular}>Disponível </span>{quantidadeLegivel(m.disponivel, m.unidade)}</span>
              <span className={`${pecas.celula} ${estilos.situacao}`}><Selo tom={situacao.tom} rotulo={situacao.rotulo} /></span>
              <span className={`${pecas.valor} ${pecas.direita} ${estilos.valorDaLinha}`}>{reais(paraCentavos(m.valor))}</span>
              <span className={`${pecas.celula} ${estilos.acoes}`}><AcoesDaLinha nome={m.nome} rotuloDoVer="Ver item" aoVer={aoVer} itens={menu} container={container} /></span>
            </div>;
          })}
        </>}
    </CartaoDaLista>
  </div>;
}
