"use client";

import type { ClientListItem } from "@plugga/shared";
import { ArrowDown, ArrowUp, ArrowUpDown, Eye, Users } from "lucide-react";
import { useMemo, useRef } from "react";

import { ROTULO_PAPEL } from "../../lib/clientes";
import { AvatarDoCliente, documentoETelefone, localDoCliente, ResponsavelDoCliente, SeloDeSituacao } from "./dados-do-cliente";
import { MenuDoCliente } from "./menu-do-cliente";
import { PaginacaoDeClientes } from "./paginacao-clientes";
import { ResumoDeClientes, type SituacaoFiltrada } from "./resumo-de-clientes";
import { BarraEmLote, type AcaoEmLote } from "./barra-em-lote";
import styles from "./tela-de-clientes.module.css";

export type OrdemDaLista = { campo: "nome" | "contato" | "responsavel" | "situacao"; direcao: "asc" | "desc" };

const COLUNAS = [
  { campo: "nome", rotulo: "Cliente", alinhar: "inicio" },
  { campo: "contato", rotulo: "Contato principal", alinhar: "centro" },
  { campo: "responsavel", rotulo: "Responsável", alinhar: "centro" },
  { campo: "situacao", rotulo: "Situação", alinhar: "centro" },
] as const;

export function contatoPrincipalDoCliente(cliente: ClientListItem): { nome: string; detalhe: string | null } {
  const local = localDoCliente(cliente);
  if (cliente.personType === "pf") return { nome: cliente.name, detalhe: ["Titular", local].filter(Boolean).join(" · ") };
  const papel = cliente.primaryContactRole ? ROTULO_PAPEL[cliente.primaryContactRole] : null;
  return { nome: cliente.primaryContactName ?? "—", detalhe: [papel, local].filter(Boolean).join(" · ") || null };
}

export function ordenarClientes(itens: readonly ClientListItem[], ordem: OrdemDaLista): ClientListItem[] {
  const valor = (cliente: ClientListItem) => ordem.campo === "nome" ? cliente.name
    : ordem.campo === "contato" ? contatoPrincipalDoCliente(cliente).nome
    : ordem.campo === "responsavel" ? cliente.owner?.name ?? ""
    : cliente.active ? "Ativo" : "Inativo";
  return [...itens].sort((a, b) => valor(a).localeCompare(valor(b), "pt-BR", { numeric: true, sensitivity: "base" }) * (ordem.direcao === "asc" ? 1 : -1));
}

export function ListaDeClientes({
  itens, pagina, porPagina, aoMudarPagina, ordem, aoMudarOrdem, aoAbrir, aoMudarSituacao, pendentes, podeEditar, podeCriar, resumo, situacao, aoMudarSituacaoFiltrada,
  selecionando, aoAlternarSelecao, selecionados, aoMudarSelecionados, aoAplicarEmLote, aoExportar, filtrado, aoLimparFiltros,
}: {
  itens: ClientListItem[];
  pagina: number;
  porPagina: number;
  aoMudarPagina: (pagina: number) => void;
  ordem: OrdemDaLista;
  aoMudarOrdem: (ordem: OrdemDaLista) => void;
  aoAbrir: (id: string) => void;
  aoMudarSituacao: (cliente: ClientListItem) => void;
  podeEditar: boolean;
  podeCriar: boolean;
  pendentes: ReadonlySet<string>;
  resumo: { total: number; ativos: number; inativos: number };
  situacao: SituacaoFiltrada;
  aoMudarSituacaoFiltrada: (situacao: SituacaoFiltrada) => void;
  selecionando: boolean;
  aoAlternarSelecao: () => void;
  selecionados: ReadonlySet<string>;
  aoMudarSelecionados: (selecionados: ReadonlySet<string>) => void;
  aoAplicarEmLote: (acao: AcaoEmLote, clientes: ClientListItem[]) => void;
  aoExportar: (clientes: ClientListItem[]) => void;
  filtrado: boolean;
  aoLimparFiltros: () => void;
}) {
  const raiz = useRef<HTMLDivElement>(null);
  const ordenados = useMemo(() => ordenarClientes(itens, ordem), [itens, ordem]);
  const paginas = Math.max(1, Math.ceil(itens.length / porPagina));
  const paginaAtual = Math.min(pagina, paginas);
  const linhas = ordenados.slice((paginaAtual - 1) * porPagina, paginaAtual * porPagina);
  const marcados = itens.filter((item) => selecionados.has(item.id));
  const todos = linhas.length > 0 && linhas.every((item) => selecionados.has(item.id));
  const alguns = linhas.some((item) => selecionados.has(item.id));

  function alternar(id: string) {
    const novos = new Set(selecionados);
    if (novos.has(id)) novos.delete(id); else novos.add(id);
    aoMudarSelecionados(novos);
  }

  function alternarTodos() {
    const novos = new Set(selecionados);
    for (const item of linhas) { if (todos) novos.delete(item.id); else novos.add(item.id); }
    aoMudarSelecionados(novos);
  }

  function ordenarPor(campo: OrdemDaLista["campo"]) {
    aoMudarOrdem({ campo, direcao: ordem.campo === campo && ordem.direcao === "asc" ? "desc" : "asc" });
    aoMudarPagina(1);
  }

  return <div ref={raiz} className={styles.cartaoDaLista} role="region" aria-label="Lista de clientes">
    <div className={`${styles.resumo} ${styles.cabecalhoDaLista}`}>
      <ResumoDeClientes {...resumo} situacao={situacao} aoMudarSituacao={aoMudarSituacaoFiltrada} selecionando={selecionando} aoAlternarSelecao={aoAlternarSelecao} />
    </div>

    {itens.length === 0 ? <div className={styles.vazio} role="status">
      <span className={styles.vazioIcone} aria-hidden="true"><Users size={22} strokeWidth={1.3} absoluteStrokeWidth /></span>
      <h3>{filtrado ? "Nenhum cliente encontrado para a busca." : "Nenhum cliente cadastrado ainda."}</h3>
      <p>{filtrado ? "Não encontramos clientes com os filtros ou o termo de busca atuais." : podeCriar ? "Cadastre o primeiro cliente para começar." : "Os clientes cadastrados aparecem aqui."}</p>
      {filtrado ? <button type="button" className={styles.botaoSecundario} onClick={aoLimparFiltros}>Limpar filtros</button> : null}
    </div> : <>
      <div className={styles.rolagem} role="region" aria-label="Clientes cadastrados" tabIndex={0}>
        <table className={styles.tabela} role="table" aria-label="Clientes cadastrados" data-selecionando={selecionando}>
          <caption>Clientes cadastrados</caption>
          <thead role="rowgroup"><tr role="row">
            {selecionando ? <th scope="col" role="columnheader" data-coluna="marcar"><label className={styles.selecionarTodos}><input type="checkbox" className={styles.caixa} aria-label="Selecionar todos os clientes visíveis" checked={todos}
              ref={(campo) => { if (campo) campo.indeterminate = alguns && !todos; }} onChange={alternarTodos} /><span className={styles.soNoCelular} aria-hidden="true">Selecionar todos</span></label></th> : null}
            {COLUNAS.map((coluna) => {
              const ativa = ordem.campo === coluna.campo;
              const Seta = ativa ? ordem.direcao === "desc" ? ArrowDown : ArrowUp : ArrowUpDown;
              return <th key={coluna.rotulo} scope="col" role="columnheader" data-alinhar={coluna.alinhar} aria-sort={ativa ? ordem.direcao === "asc" ? "ascending" : "descending" : undefined}>
                <button type="button" className={styles.ordenar} data-ativa={ativa} onClick={() => ordenarPor(coluna.campo)}>
                  <span>{coluna.rotulo}</span><Seta size={12} strokeWidth={1.3} absoluteStrokeWidth aria-hidden="true" />
                </button>
              </th>;
            })}
            <th scope="col" role="columnheader">Ações</th>
          </tr></thead>
          <tbody role="rowgroup">{linhas.map((item) => {
            const contato = contatoPrincipalDoCliente(item);
            const marcada = selecionados.has(item.id);
            return <tr key={item.id} role="row" data-marcada={marcada} onClick={(evento) => { if (!(evento.target as HTMLElement).closest("input, label, button, select, a, [role='menuitem']")) aoAbrir(item.id); }}>
              {selecionando ? <td role="cell" data-coluna="marcar"><input type="checkbox" className={styles.caixa} aria-label={`Selecionar ${item.name}`} checked={marcada} onChange={() => alternar(item.id)} /></td> : null}
              <td role="cell" data-coluna="cliente" data-alinhar="inicio"><div className={styles.clienteCelula}>
                <AvatarDoCliente tipo={item.personType} />
                <div className={styles.clienteTexto}>
                  <button type="button" className={styles.nomeDoCliente} title={item.name} onClick={() => aoAbrir(item.id)}>{item.name}</button>
                  <span className={styles.detalhe}>{documentoETelefone(item)}</span>
                </div>
              </div></td>
              <td role="cell" data-coluna="contato"><div className={styles.contatoCelula}>
                <span className={styles.contatoNome} title={contato.nome}>{contato.nome}</span>
                {contato.detalhe ? <span className={styles.detalhe}>{contato.detalhe}</span> : null}
              </div></td>
              <td role="cell" data-coluna="responsavel"><ResponsavelDoCliente cliente={item} /></td>
              <td role="cell" data-coluna="situacao"><SeloDeSituacao ativo={item.active} /></td>
              <td role="cell" data-coluna="acoes"><div className={styles.acoesDaLinha}>
                <button type="button" className={styles.botaoVer} aria-label={`Ver ficha de ${item.name}`} title="Ver ficha" onClick={() => aoAbrir(item.id)}><Eye size={16} strokeWidth={1.3} absoluteStrokeWidth aria-hidden="true" /></button>
                <MenuDoCliente podeEditar={podeEditar} cliente={item} salvando={pendentes.has(item.id)} aoAbrir={() => aoAbrir(item.id)} aoMudarSituacao={() => aoMudarSituacao(item)} />
              </div></td>
            </tr>;
          })}</tbody>
        </table>
      </div>
      <PaginacaoDeClientes pagina={paginaAtual} total={itens.length} porPagina={porPagina} aoMudar={aoMudarPagina} />
    </>}

    {marcados.length > 0 ? <BarraEmLote podeEditar={podeEditar} quantidade={marcados.length} ocupado={marcados.some((cliente) => pendentes.has(cliente.id))}
      aoAplicar={(acao) => aoAplicarEmLote(acao, marcados)} aoExportar={() => aoExportar(marcados)}
      aoLimpar={() => { aoMudarSelecionados(new Set()); raiz.current?.querySelector<HTMLButtonElement>('button[aria-label$="seleção"], button[aria-label="Selecionar clientes"]')?.focus(); }} /> : null}
  </div>;
}
