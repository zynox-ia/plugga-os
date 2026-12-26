"use client";

import type { ItemDeEstoqueNaLista } from "@plugga/shared";
import { ArrowDown, ArrowUp, ArrowUpDown, Ellipsis, Eye } from "lucide-react";

import { COR_DA_EMPRESA } from "../../../lib/compras";
import { qtd } from "../../../lib/estoque";
import { quandoMoveu, type ColunaDoEstoque, type OrdemDoEstoque } from "../../../lib/estoque-tela";
import { MenuDeAcoes } from "../../clientes/base/menu-de-acoes";
import { dinheiro } from "../../compras/tela/formato";
import { ICONE } from "../../compras/tela/pecas";
import estilos from "./lista.module.css";
import { itensDoMenuDoItem, Marcador, MarcaDoItem, Nivel, Situacao, type AcoesDoItem, type Escolha } from "./pecas";

export function Lista({ itens, acoes, escolha, hoje, ordem, aoOrdenar }: {
  itens: ItemDeEstoqueNaLista[];
  acoes: AcoesDoItem;
  escolha?: Escolha;
  hoje: string;
  ordem: OrdemDoEstoque;
  aoOrdenar: (coluna: ColunaDoEstoque) => void;
}) {
  const titulo = (coluna: ColunaDoEstoque, rotulo: string, classe?: string) => {
    const Icone = ordem.coluna !== coluna ? ArrowUpDown : ordem.direcao === "asc" ? ArrowUp : ArrowDown;
    return <span role="columnheader" className={classe} aria-sort={ordem.coluna === coluna ? (ordem.direcao === "asc" ? "ascending" : "descending") : undefined}>
      <button type="button" onClick={() => aoOrdenar(coluna)}>{rotulo}<Icone size={13} {...ICONE} /></button>
    </span>;
  };

  const selecionaveis = itens.filter((i) => i.ativo).map((i) => i.id);
  const marcadosNaPagina = selecionaveis.filter((id) => escolha?.marcados.has(id)).length;

  return <div role="table" aria-label="Itens do estoque" className={estilos.tabela}>
    <div role="row" className={estilos.cabecalho}>
      <span role="presentation" className={escolha ? estilos.comMarcador : estilos.semMarcador}>
        {escolha ? <Marcador rotulo="Selecionar todos" marcado={selecionaveis.length > 0 && marcadosNaPagina === selecionaveis.length} parcial={marcadosNaPagina > 0} aoMudar={(m) => escolha.marcar(selecionaveis, m)} /> : null}
        {titulo("item", "Item")}
      </span>
      {titulo("disponivel", "Disponível")}
      <span role="columnheader" className={estilos.centro}>Reservado</span>
      {titulo("situacao", "Situação", estilos.centro)}
      <span role="columnheader" className={estilos.centro}>Movimentado</span>
      {titulo("valor", "Valor", estilos.direita)}
      <span role="columnheader" className={estilos.centro}>Ações</span>
    </div>
    {itens.map((i) => <div role="row" key={i.id} className={estilos.linha} data-inativo={i.ativo ? undefined : "true"} data-marcado={escolha?.marcados.has(i.id) ? "true" : undefined}
      onClick={(e) => { if (!(e.target as HTMLElement).closest("button, a, input, [role=menu]")) acoes.aoVer(i); }}>
      <span role="cell" className={estilos.colItem}>
        {escolha && i.ativo ? <Marcador marcado={escolha.marcados.has(i.id)} rotulo={`Selecionar ${i.nome}`} aoMudar={(m) => escolha.marcar([i.id], m)} /> : null}
        <MarcaDoItem categoria={i.categoria} apagada={!i.ativo} />
        <span>
          <button type="button" onClick={() => acoes.aoVer(i)}>{i.nome}</button>
          <small>{i.codigo}<i style={{ background: COR_DA_EMPRESA[i.empresa] }} aria-hidden="true" />{i.empresa === "waze" ? "Waze" : "Plugga"}</small>
        </span>
      </span>
      <span role="cell" className={estilos.colDisponivel}>
        <span><strong data-situacao={i.saldo.situacao}>{qtd(i.saldo.disponivel, i.unidade)}</strong>{Number(i.estoqueMinimo) > 0 ? <small>mínimo {qtd(i.estoqueMinimo, "").trim()}</small> : null}</span>
        <Nivel item={i} />
      </span>
      <span role="cell" className={`${estilos.centro} ${estilos.colReservado}`}>{Number(i.saldo.reservado) === 0 ? "0" : qtd(i.saldo.reservado, i.unidade)}</span>
      <span role="cell" className={`${estilos.centro} ${estilos.colSituacao}`}><Situacao item={i} /></span>
      <span role="cell" className={`${estilos.centro} ${estilos.colData}`}>{quandoMoveu(i.ultimaMovimentacaoEm, hoje) ?? "Sem movimento"}</span>
      <span role="cell" className={`${estilos.direita} ${estilos.colValor}`}>{dinheiro(i.saldo.valor)}</span>
      <span role="cell" className={estilos.colAcoes}>
        <button type="button" aria-label={`Ver detalhes de ${i.nome}`} onClick={() => acoes.aoVer(i)}><Eye size={16} {...ICONE} /></button>
        <MenuDeAcoes rotulo={`Ações de ${i.nome}`} itens={itensDoMenuDoItem(i, acoes)}
          gatilho={<button type="button" aria-label={`Mais ações de ${i.nome}`}><Ellipsis size={16} {...ICONE} /></button>} />
      </span>
    </div>)}
  </div>;
}
