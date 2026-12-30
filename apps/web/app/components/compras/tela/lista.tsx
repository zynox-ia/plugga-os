"use client";

import { etapasDeCompra, type PedidoDeCompraResumo, type QuadroDeComprasResposta } from "@plugga/shared";
import { Activity, ArrowDown, ArrowUp, ArrowUpDown, Check, ChevronLeft, ChevronRight, CircleAlert, CircleCheck, Ellipsis, Eye, List, Minus, ShoppingCart, SquareCheck, type LucideIcon } from "lucide-react";
import type { CSSProperties, MouseEvent } from "react";

import { numeroDoPedido, type SituacaoDaLista } from "../../../lib/compras";
import { andamentoDasCompras, estaAtrasado, nomeDoDestino, pagina as cortar, ROTULO_DA_COLUNA, ROTULO_DA_ETAPA_NA_TRILHA, textoDosItens, type ColunaOrdenavel, type Ordem } from "../../../lib/compras-tela";
import { MenuDeAcoes, type ItemDoMenu } from "../../clientes/base/menu-de-acoes";
import { dinheiro } from "./formato";
import estilos from "./lista.module.css";
import { Empresa, ICONE, ICONE_DA_ETAPA, IconeDoPedido, Prazo, Tracos } from "./pecas";

const ABAS: readonly { valor: SituacaoDaLista; rotulo: string; icone: LucideIcon }[] = [
  { valor: "em_andamento", rotulo: "Em andamento", icone: Activity },
  { valor: "atrasado", rotulo: "Atrasados", icone: CircleAlert },
  { valor: "concluido", rotulo: "Concluídos", icone: CircleCheck },
  { valor: "todos", rotulo: "Todos", icone: List },
];

/** O cartão "Comprando agora" (Figma 01C): o valor em aberto e, por etapa, quantos pedidos ou quanto. */
export function Andamento({ colunas }: { colunas: QuadroDeComprasResposta["colunas"] }) {
  const resumo = andamentoDasCompras(colunas);
  const passos = etapasDeCompra.map((etapa) => {
    const c = colunas.find((x) => x.etapa === etapa);
    const quantidade = c?.quantidade ?? 0;
    const total = Number(c?.valorTotal ?? 0);
    return { etapa, quantidade, texto: total > 0 ? dinheiro(total) : `${quantidade} ${quantidade === 1 ? "pedido" : "pedidos"}` };
  });
  return <section className={estilos.andamento} aria-label="Andamento das compras">
    <div className={estilos.total}>
      <p>Comprando agora</p>
      <strong>{dinheiro(resumo.total)}</strong>
      <small>{resumo.pedidos} {resumo.pedidos === 1 ? "pedido em andamento" : "pedidos em andamento"}</small>
    </div>
    <ol className={estilos.passos}>
      {passos.map((p) => {
        const Icone = ICONE_DA_ETAPA[p.etapa];
        return <li key={p.etapa} data-etapa={p.etapa} data-vazio={p.quantidade === 0 ? "true" : undefined}>
          <span className={estilos.circulo} aria-hidden="true"><Icone size={18} {...ICONE} /></span>
          <strong>{ROTULO_DA_ETAPA_NA_TRILHA[p.etapa]}</strong>
          <small>{p.texto}</small>
        </li>;
      })}
    </ol>
    <dl className={estilos.passosNoCelular}>
      {passos.map((p) => <div key={p.etapa}><dt>{ROTULO_DA_COLUNA[p.etapa]}</dt><dd>{p.texto}</dd></div>)}
    </dl>
  </section>;
}

export type SelecaoDaLista = { ativa: boolean; marcados: ReadonlySet<string>; alternar: (id: string) => void; marcarTodos: (ids: string[], marcar: boolean) => void };

export function Lista({ pedidos, total, atrasados, aba, aoMudarAba, ordem, aoOrdenar, paginaAtual, aoMudarPagina, selecao, aoSelecionar, podeSelecionar, filtrado, aoLimpar, abrir, menu, limiteAtingido }: {
  /** Todos os pedidos da aba, já ordenados. */
  pedidos: PedidoDeCompraResumo[];
  total: number;
  /** Quantos dos pedidos em andamento estão com o prazo da etapa vencido. */
  atrasados: number;
  aba: SituacaoDaLista;
  aoMudarAba: (aba: SituacaoDaLista) => void;
  ordem: Ordem;
  aoOrdenar: (coluna: ColunaOrdenavel) => void;
  paginaAtual: number;
  aoMudarPagina: (pagina: number) => void;
  selecao: SelecaoDaLista;
  aoSelecionar: () => void;
  podeSelecionar: boolean;
  filtrado: boolean;
  aoLimpar: () => void;
  abrir: (id: string) => void;
  menu: (pedido: PedidoDeCompraResumo) => ItemDoMenu[];
  /** A API traz os mais novos até um teto: quando há mais, a tela avisa. */
  limiteAtingido: boolean;
}) {
  const p = cortar(pedidos, paginaAtual);
  const idsDaPagina = p.itens.filter((x) => x.situacao === "em_andamento").map((x) => x.id);
  const todos = idsDaPagina.length > 0 && idsDaPagina.every((id) => selecao.marcados.has(id));
  const alguns = idsDaPagina.some((id) => selecao.marcados.has(id));
  return <section className={estilos.cartao} aria-label="Pedidos" data-selecionando={selecao.ativa ? "true" : undefined}>
    <header className={estilos.cabecalhoDaLista}>
      <div className={estilos.titulo}>
        <h2>{total} {total === 1 ? "pedido" : "pedidos"}</h2>
        {atrasados > 0 ? <small>{atrasados} {atrasados === 1 ? "atrasado" : "atrasados"}</small> : null}
      </div>
      <div className={estilos.direita}>
        <div className={estilos.abas} role="tablist" aria-label="Situação dos pedidos">
          {ABAS.map((a) => <button key={a.valor} type="button" role="tab" aria-selected={aba === a.valor} aria-label={a.rotulo} onClick={() => aoMudarAba(a.valor)}>
            <a.icone size={16} {...ICONE} /><span>{a.rotulo}</span>
          </button>)}
        </div>
        {podeSelecionar ? <button type="button" className={estilos.botaoDaSelecao} aria-pressed={selecao.ativa} aria-label="Selecionar pedidos" title="Selecionar pedidos" onClick={aoSelecionar}><SquareCheck size={18} {...ICONE} /></button> : null}
      </div>
    </header>

    {pedidos.length === 0 ? <div key={aba} className={estilos.vazio} role="status">
      <span aria-hidden="true"><ShoppingCart size={20} {...ICONE} /></span>
      <strong>{filtrado ? "Nenhum pedido com estes filtros" : aba === "atrasado" ? "Nenhum pedido atrasado" : aba === "concluido" ? "Nenhum pedido concluído" : "Nenhum pedido de compra"}</strong>
      <p>{filtrado ? "Mude a busca ou os filtros." : "Os pedidos aparecem aqui conforme são criados e avançam."}</p>
      {filtrado ? <button type="button" onClick={aoLimpar}>Limpar filtros</button> : null}
    </div> : <div role="table" aria-label="Pedidos de compra" className={estilos.tabela}>
      <div role="row" className={estilos.colunas}>
        {selecao.ativa ? <div role="columnheader">{idsDaPagina.length > 0 ? <Caixa marcada={todos} parcial={alguns} rotulo="Selecionar todos os pedidos da página" aoMudar={() => selecao.marcarTodos(idsDaPagina, !todos)} /> : null}</div> : null}
        <div role="columnheader"><Ordenar coluna="pedido" rotulo="Pedido" ordem={ordem} aoOrdenar={aoOrdenar} /></div>
        <div role="columnheader" className={estilos.destino}>Destino</div>
        <div role="columnheader"><Ordenar coluna="etapa" rotulo="Etapa" ordem={ordem} aoOrdenar={aoOrdenar} /></div>
        <div role="columnheader" className={estilos.centro}><Ordenar coluna="prazo" rotulo="Prazo" ordem={ordem} aoOrdenar={aoOrdenar} /></div>
        <div role="columnheader" className={estilos.responsavel}>Responsável</div>
        <div role="columnheader" className={estilos.centro}><Ordenar coluna="valor" rotulo="Valor" ordem={ordem} aoOrdenar={aoOrdenar} /></div>
        <div role="columnheader" className={estilos.centro}>Ações</div>
      </div>
      {selecao.ativa && idsDaPagina.length > 0 ? <label className={estilos.selecionarTodos}><Caixa marcada={todos} parcial={alguns} rotulo="Selecionar todos os pedidos da página (celular)" aoMudar={() => selecao.marcarTodos(idsDaPagina, !todos)} /><span>Selecionar todos</span></label> : null}
      {p.itens.map((pedido, i) => {
        const podeMarcar = selecao.ativa && pedido.situacao === "em_andamento";
        const marcado = podeMarcar && selecao.marcados.has(pedido.id);
        const cancelado = pedido.situacao === "cancelado";
        const clicar = (e: MouseEvent) => {
          if ((e.target as HTMLElement).closest("button, a, label, input")) return;
          if (podeMarcar) selecao.alternar(pedido.id); else abrir(pedido.id);
        };
        return <div key={`${aba}-${pedido.id}`} role="row" className={estilos.linha} data-pedido={pedido.id} data-marcado={marcado ? "true" : undefined} data-cancelado={cancelado ? "true" : undefined} style={{ "--i": i } as CSSProperties} onClick={clicar}>
          {selecao.ativa ? <div role="cell" className={estilos.celulaDeSelecao}>{podeMarcar ? <Caixa marcada={marcado} rotulo={`Selecionar ${numeroDoPedido(pedido.numero)}`} aoMudar={() => selecao.alternar(pedido.id)} /> : null}</div> : null}
          <div role="cell" className={estilos.pedido}>
            <IconeDoPedido categoria={pedido.cartao?.categoria} atrasado={estaAtrasado(pedido)} tamanho={36} />
            <span>
              <button type="button" title={pedido.titulo} onClick={() => (podeMarcar ? selecao.alternar(pedido.id) : abrir(pedido.id))}>{pedido.titulo}</button>
              <small className={estilos.codigo}>{[numeroDoPedido(pedido.numero), pedido.cartao?.contaCancelada ? "Conta cancelada" : pedido.cartao?.pagamentoPendente ? "Pagamento pendente" : pedido.etapa === "retirada" && pedido.cartao?.entregas ? "Recebido em parte" : textoDosItens(pedido.cartao?.itens)].filter(Boolean).join(" · ")}</small>
              <small className={estilos.destinoNoCelular}>{nomeDoDestino(pedido.destino)}</small>
            </span>
          </div>
          <div role="cell" className={estilos.destino}><span>{nomeDoDestino(pedido.destino)}</span><Empresa empresa={pedido.empresa} /></div>
          <div role="cell" className={estilos.etapa}><span>{cancelado ? "Cancelado" : ROTULO_DA_COLUNA[pedido.etapa]}</span><Tracos etapa={pedido.etapa} cancelado={cancelado} /></div>
          <div role="cell" className={`${estilos.centro} ${estilos.prazo}`}><Prazo pedido={pedido} /></div>
          <div role="cell" className={estilos.responsavel} aria-label={pedido.responsavel ? undefined : "Sem responsável"}>{pedido.responsavel?.nome ?? "–"}</div>
          <div role="cell" className={`${estilos.centro} ${estilos.valor}`} data-vazio={pedido.valor === null ? "true" : undefined}>{dinheiro(pedido.valor)}</div>
          <div role="cell" className={estilos.acoes}>
            <button type="button" aria-label={`Ver detalhes de ${numeroDoPedido(pedido.numero)}`} onClick={() => abrir(pedido.id)}><Eye size={16} {...ICONE} /></button>
            <MenuDeAcoes rotulo={`Ações de ${numeroDoPedido(pedido.numero)}`} itens={menu(pedido)} gatilho={<button type="button" aria-label={`Mais ações de ${numeroDoPedido(pedido.numero)}`}><Ellipsis size={16} {...ICONE} /></button>} />
          </div>
        </div>;
      })}
    </div>}

    {pedidos.length > 0 ? <nav className={estilos.rodape} aria-label="Páginas dos pedidos">
      <span>Mostrando {p.de}–{p.ate} de {pedidos.length}{limiteAtingido ? " (os mais novos)" : ""}</span>
      <span className={estilos.paginas}>
        <button type="button" aria-label="Página anterior" disabled={p.pagina <= 1} onClick={() => aoMudarPagina(p.pagina - 1)}><ChevronLeft size={16} {...ICONE} /></button>
        <strong>{p.pagina} de {p.paginas}</strong>
        <button type="button" aria-label="Próxima página" disabled={p.pagina >= p.paginas} onClick={() => aoMudarPagina(p.pagina + 1)}><ChevronRight size={16} {...ICONE} /></button>
      </span>
    </nav> : null}
  </section>;
}

function Caixa({ marcada, parcial, rotulo, aoMudar }: { marcada: boolean; parcial?: boolean; rotulo: string; aoMudar: () => void }) {
  return <span className={estilos.caixa}>
    <input type="checkbox" checked={marcada} aria-label={rotulo} onChange={aoMudar} />
    <span data-marcada={marcada || parcial ? "true" : undefined} aria-hidden="true">{marcada ? <Check size={11} {...ICONE} /> : parcial ? <Minus size={11} {...ICONE} /> : null}</span>
  </span>;
}

function Ordenar({ coluna, rotulo, ordem, aoOrdenar }: { coluna: ColunaOrdenavel; rotulo: string; ordem: Ordem; aoOrdenar: (c: ColunaOrdenavel) => void }) {
  const ativa = ordem?.coluna === coluna;
  const Seta = !ativa ? ArrowUpDown : ordem.direcao === "asc" ? ArrowUp : ArrowDown;
  const proxima = !ativa ? "crescente" : ordem.direcao === "asc" ? "decrescente" : "a ordem de sempre";
  return <button type="button" className={estilos.ordenar} data-ativa={ativa ? "true" : undefined} aria-label={`${rotulo}: ordenar, próximo clique ${proxima}`} onClick={() => aoOrdenar(coluna)}>
    <span>{rotulo}</span><Seta size={12} {...ICONE} />
  </button>;
}
