"use client";

import { rotulosDaSituacaoDoSaldo, type ItemDeEstoqueNaLista } from "@plugga/shared";
import { Archive, ArrowDownUp, CircleCheck, ClipboardList, Eye, FolderOpen, Pencil } from "lucide-react";

import { nivelDoItem } from "../../../lib/estoque";
import { precisaRepor, textoDoMinimo } from "../../../lib/estoque-tela";
import type { ItemDoMenu } from "../../clientes/base/menu-de-acoes";
import { ICONE, ICONE_DA_CATEGORIA } from "../../compras/tela/pecas";
import estilos from "./pecas.module.css";

export function MarcaDoItem({ categoria, apagada }: { categoria: ItemDeEstoqueNaLista["categoria"]; apagada?: boolean }) {
  const Icone = ICONE_DA_CATEGORIA[categoria];
  return <span className={estilos.marca} data-apagada={apagada ? "true" : undefined} aria-hidden="true"><Icone size={20} {...ICONE} /></span>;
}

export function Situacao({ item, curta }: { item: Pick<ItemDeEstoqueNaLista, "ativo" | "saldo">; curta?: boolean }) {
  const situacao = item.ativo ? item.saldo.situacao : "inativo";
  const texto = situacao === "inativo" ? "Inativo" : curta && situacao === "abaixo_do_minimo" ? "Baixo" : rotulosDaSituacaoDoSaldo[situacao];
  return <span className={estilos.situacao} data-situacao={situacao}>{texto}</span>;
}

/** A barra de nível: o saldo, o reservado hachurado no fim dele e o traço do mínimo. */
export function Nivel({ item }: { item: ItemDeEstoqueNaLista }) {
  const n = nivelDoItem(Number(item.saldo.emEstoque), Number(item.saldo.reservado), Number(item.estoqueMinimo));
  return <span className={estilos.nivel} data-situacao={item.saldo.situacao} role="img" aria-label={textoDoMinimo(item)}>
    <span className={estilos.trilho}>
      <i style={{ width: `${n.saldo}%` }} />
      {n.reserva > 0 ? <i className={estilos.reserva} style={{ left: `${n.reservaInicio}%`, width: `${n.reserva}%` }} /> : null}
    </span>
    {n.minimo === null ? null : <b style={{ left: `${n.minimo}%` }} />}
  </span>;
}

/** O modo de seleção (Figma 03D). */
export type Escolha = { marcados: ReadonlySet<string>; marcar: (ids: string[], marcado: boolean) => void };

export function Marcador({ marcado, parcial, rotulo, aoMudar }: { marcado: boolean; parcial?: boolean; rotulo: string; aoMudar: (marcado: boolean) => void }) {
  return <input type="checkbox" className={estilos.marcador} aria-label={rotulo} checked={marcado} ref={(el) => { if (el) el.indeterminate = Boolean(parcial) && !marcado; }} onChange={(e) => aoMudar(e.target.checked)} />;
}

export type AcoesDoItem = {
  aoVer: (item: ItemDeEstoqueNaLista) => void;
  aoMovimentar: (item: ItemDeEstoqueNaLista) => void;
  aoEditar: (item: ItemDeEstoqueNaLista) => void;
  aoMudarSituacao: (item: ItemDeEstoqueNaLista) => void;
  /** Ausente quando a pessoa não cria pedidos de compra. */
  aoPedir?: (item: ItemDeEstoqueNaLista) => void;
};

/** Menu "⋯" do card e da linha (Figma 03M). */
export function itensDoMenuDoItem(item: ItemDeEstoqueNaLista, acoes: AcoesDoItem): ItemDoMenu[] {
  const ver = { rotulo: "Ver detalhes", icone: Eye, aoEscolher: () => acoes.aoVer(item) };
  if (!item.ativo) return [ver, { rotulo: "Reativar item", icone: CircleCheck, aoEscolher: () => acoes.aoMudarSituacao(item) }];
  const reservado = Number(item.saldo.reservado) > 0;
  return [
    ver,
    ...(precisaRepor(item) && acoes.aoPedir ? [{ rotulo: "Pedir compra", icone: ClipboardList, aoEscolher: () => acoes.aoPedir!(item) }] : []),
    { rotulo: "Movimentar", icone: ArrowDownUp, aoEscolher: () => acoes.aoMovimentar(item) },
    ...(reservado ? [{ rotulo: "Ver a reserva", icone: FolderOpen, aoEscolher: () => acoes.aoVer(item) }] : []),
    { rotulo: "Editar", icone: Pencil, aoEscolher: () => acoes.aoEditar(item) },
    reservado
      ? { rotulo: "Inativar item", detalhe: "Tem material reservado", icone: Archive, desabilitado: true, divisorAntes: true, aoEscolher: () => {} }
      : { rotulo: "Inativar item", icone: Archive, perigo: true, divisorAntes: true, aoEscolher: () => acoes.aoMudarSituacao(item) },
  ];
}
