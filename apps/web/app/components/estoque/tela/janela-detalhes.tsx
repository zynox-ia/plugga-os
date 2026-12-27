"use client";

import { rotulosDaCategoriaDeItemDeEstoque, rotulosDoTipoDeMovimentacao, type ItemDeEstoque, type ListarMovimentacoesResposta, type Movimentacao, type TipoDeMovimentacao } from "@plugga/shared";
import { ArrowDown, ArrowDownUp, ArrowUp, ArrowUpRight, Building2, Ellipsis, FolderOpen, Hash, Lock, Pencil, SlidersHorizontal, Tag, Undo2, X, type LucideIcon } from "lucide-react";
import Link from "next/link";
import { useState } from "react";

import { enviar } from "../../../lib/clientes";
import { diaCurto, hojeEmManaus, numeroDoPedido, ROTULO_DA_EMPRESA } from "../../../lib/compras";
import { primeiroNome, qtd, qtdComSinal, qtdOuTraco } from "../../../lib/estoque";
import { hrefDoPedido, type AcessoDoEstoque } from "../../../lib/estoque-acesso";
import { juntarHistorico } from "../../../lib/estoque-tela";
import { MenuDeAcoes } from "../../clientes/base/menu-de-acoes";
import { dinheiro } from "../../compras/tela/formato";
import { ICONE, ICONE_DA_CATEGORIA } from "../../compras/tela/pecas";
import { GraficoDeColunas } from "../../graficos/grafico-de-colunas";
import { FecharModal, Modal } from "../../modal";
import estilos from "./janela-detalhes.module.css";
import { itensDoMenuDoItem, Nivel, Situacao, type AcoesDoItem } from "./pecas";

const ICONE_DO_MOVIMENTO: Record<TipoDeMovimentacao, LucideIcon> = { entrada: ArrowDown, saida: ArrowUp, ajuste: SlidersHorizontal, reserva: Lock, liberacao: Undo2 };
/** Só estas entram no "⋯": o resto já tem botão no cabeçalho ou é a própria janela. */
const NO_MENU = ["Pedir compra", "Inativar item", "Reativar item"];
/** A API devolve no máximo 500 por consulta e, sem data inicial, só 30 dias. */
const DESDE_O_INICIO = "2000-01-01";

type Historico = { movimentacoes: Movimentacao[]; total: number; acabou: boolean };

/** Os detalhes do item (Figma 03G). */
export function JanelaDetalhes({ item, acesso, acoes, aoFechar, aoEditar, aoMovimentar }: {
  item: ItemDeEstoque;
  acesso: AcessoDoEstoque;
  acoes: AcoesDoItem;
  aoFechar: () => void;
  aoEditar: () => void;
  aoMovimentar: () => void;
}) {
  const s = item.saldo;
  const [dialogo, setDialogo] = useState<HTMLElement | null>(null);
  const [historico, setHistorico] = useState<Historico | null>(null);
  const [buscando, setBuscando] = useState(false);
  const [falha, setFalha] = useState<string | null>(null);
  const Categoria = ICONE_DA_CATEGORIA[item.categoria];
  const reservado = Number(s.reservado);
  const movimentacoes = historico?.movimentacoes ?? item.ultimasMovimentacoes.slice(0, 5);
  // A lista da ficha traz no máximo 10; com menos que isso, não há o que buscar além delas.
  const temMais = historico ? !historico.acabou && historico.movimentacoes.length < historico.total : item.ultimasMovimentacoes.length > 5;

  /** O histórico inteiro, do mais recente para o mais antigo, em páginas de até 500. */
  async function carregar() {
    setBuscando(true); setFalha(null);
    const maisAntiga = historico?.movimentacoes.at(-1)?.data;
    const busca = new URLSearchParams({ itemId: item.id, de: DESDE_O_INICIO, ...(maisAntiga ? { ate: maisAntiga } : {}) });
    const r = await enviar<ListarMovimentacoesResposta>(`/api/suprimentos/estoque/movimentacoes?${busca}`, "GET");
    setBuscando(false);
    if (!r.ok) { setFalha(`Não foi possível carregar o histórico: ${r.erro.mensagem}`); return; }
    const recebidas = r.dados.dias.flatMap((d) => d.movimentacoes);
    const juntas = juntarHistorico(historico?.movimentacoes ?? [], recebidas);
    setHistorico({ movimentacoes: juntas, total: historico?.total ?? r.dados.total, acabou: juntas.length === (historico?.movimentacoes.length ?? 0) });
  }

  const semanas = item.ultimas8Semanas.map((semana, k, todas) => ({
    rotulo: diaCurto(semana.inicio),
    rotuloCurto: diaCurto(semana.inicio).split(" ")[0],
    valores: { entradas: Number(semana.entradas), saidas: Number(semana.saidas) },
    atual: k === todas.length - 1,
  }));

  return <Modal rotulo={`Item ${item.nome}`} aoFechar={aoFechar} largura="larga" className={estilos.dialogo}>
    <div className={estilos.janela} ref={(el) => setDialogo(el?.closest("dialog") ?? null)}>
      <header className={estilos.cabecalho}>
        <span className={estilos.marca} aria-hidden="true"><Categoria size={24} {...ICONE} /></span>
        <div className={estilos.identidade}>
          <p className={estilos.codigoNoTopo}>{item.codigo} · {ROTULO_DA_EMPRESA[item.empresa]}</p>
          <h2>{item.nome}</h2>
          <ul>
            <li className={estilos.soNoComputador}><Hash size={14} {...ICONE} />{item.codigo}</li>
            <li><Tag size={14} {...ICONE} />{rotulosDaCategoriaDeItemDeEstoque[item.categoria]}</li>
            <li className={estilos.soNoComputador}><Building2 size={14} {...ICONE} />{ROTULO_DA_EMPRESA[item.empresa]}</li>
          </ul>
        </div>
        <div className={estilos.controles}>
          <button type="button" className={estilos.editar} onClick={aoEditar} aria-label="Editar item"><Pencil size={16} {...ICONE} /><span>Editar</span></button>
          {item.ativo ? <button type="button" className={estilos.movimentar} onClick={aoMovimentar} aria-label="Movimentar"><ArrowDownUp size={16} {...ICONE} /><span>Movimentar</span></button> : null}
          <MenuDeAcoes rotulo={`Ações de ${item.nome}`} container={dialogo}
            itens={itensDoMenuDoItem(item, acoes).filter((i) => NO_MENU.includes(i.rotulo)).map((i) => ({ ...i, divisorAntes: false }))}
            gatilho={<button type="button" className={estilos.botaoDoTopo} aria-label={`Mais ações de ${item.nome}`}><Ellipsis size={18} {...ICONE} /></button>} />
          <FecharModal>{(fechar) => <button type="button" className={estilos.botaoDoTopo} onClick={fechar} aria-label="Fechar"><X size={18} {...ICONE} /></button>}</FecharModal>
        </div>
      </header>

      <div className={estilos.corpo}>
        <section className={`${estilos.cartao} ${estilos.saldo}`} aria-label="Saldo do item">
          <div className={estilos.disponivel}>
            <p><span>Disponível</span><strong>{qtd(s.disponivel, item.unidade)}</strong></p>
            <Situacao item={item} />
          </div>
          <Nivel item={item} />
          <dl>
            <div><dt>Em estoque</dt><dd>{qtd(s.emEstoque, item.unidade)}</dd></div>
            <div><dt>Reservado</dt><dd>{qtdOuTraco(s.reservado, item.unidade)}</dd></div>
            <div><dt>Mínimo</dt><dd>{qtdOuTraco(item.estoqueMinimo, item.unidade)}</dd></div>
            <div><dt>Custo médio</dt><dd>{s.custoMedio === null ? "—" : dinheiro(Number(s.custoMedio))}</dd></div>
            <div className={estilos.valor}><dt>Valor<span> em estoque</span></dt><dd>{s.custoMedio === null ? "—" : dinheiro(Number(s.valor))}</dd></div>
          </dl>
          {item.observacoes ? <p className={estilos.observacao}>{item.observacoes}</p> : null}
        </section>

        <section className={`${estilos.cartao} ${estilos.reservas}`} aria-label="Reservas">
          <header><h3>Reservado para</h3><b>{qtdOuTraco(s.reservado, item.unidade)}</b></header>
          {item.reservas.length ? <ul>{item.reservas.map((r) => {
            const href = hrefDoPedido(r.pedido.id, acesso);
            return <li key={r.id}>
              <span aria-hidden="true"><FolderOpen size={17} {...ICONE} /></span>
              <p><strong>{r.destino}</strong><small>{numeroDoPedido(r.pedido.numero)} · desde {diaCurto(hojeEmManaus(new Date(r.reservadaEm)))}{item.reservas.length > 1 ? ` · ${qtd(r.quantidade, item.unidade)}` : ""}</small></p>
              {href ? <Link href={href} aria-label="Abrir pedido"><ArrowUpRight size={16} {...ICONE} /></Link> : null}
            </li>;
          })}</ul> : <p className={estilos.nada}>Nenhuma reserva</p>}
          {reservado > 0 ? <p className={estilos.nota}><Lock size={14} {...ICONE} />Fica separado até a retirada.</p> : null}
        </section>

        <section className={`${estilos.cartao} ${estilos.grafico}`} aria-label="Entradas e saídas">
          <h3>Entradas e saídas em 8 semanas</h3>
          <GraficoDeColunas titulo={`Entradas e saídas de ${item.nome} nas últimas 8 semanas, por semana`} pontos={semanas}
            series={[{ chave: "entradas", rotulo: "Entradas", cor: "#007c5f" }, { chave: "saidas", rotulo: "Saídas", cor: "#99cccc" }]}
            formatarValor={(v) => qtd(v, item.unidade)} formatarEixo={(v) => v.toLocaleString("pt-BR", { maximumFractionDigits: 2 })}
            rotuloDoPonto={(p) => `Semana de ${p.rotulo}${p.atual ? " (esta semana)" : ""}`}
            saldo={{ rotulo: "Saldo da semana", formatar: (v) => `${v > 0 ? "+" : v < 0 ? "−" : ""}${qtd(Math.abs(v), item.unidade)}` }}
            vazio={{ titulo: "Sem entradas nem saídas em 8 semanas", texto: "" }} />
        </section>

        <section className={`${estilos.cartao} ${estilos.movimentacoes}`} aria-label="Movimentações">
          <header>
            <h3>{historico ? "Movimentações" : "Últimas movimentações"}</h3>
            {!historico && temMais ? <button type="button" disabled={buscando} onClick={() => void carregar()}>{buscando ? "Carregando…" : "Ver todas"}</button> : null}
          </header>
          {falha ? <p role="alert" className={estilos.falha}>{falha}</p> : null}
          {movimentacoes.length ? <ul>{movimentacoes.map((m) => {
            const Icone = ICONE_DO_MOVIMENTO[m.tipo];
            return <li key={m.id} data-tipo={m.tipo}>
              <span role="img" aria-label={rotulosDoTipoDeMovimentacao[m.tipo]}><Icone size={16} {...ICONE} /></span>
              <p><strong>{m.origemOuDestino}</strong><small>{diaCurto(m.data)}{m.data.slice(0, 4) === hojeEmManaus().slice(0, 4) ? "" : ` ${m.data.slice(0, 4)}`} · {primeiroNome(m.registradaPor?.nome)}</small>{m.observacao ? <small>{m.observacao}</small> : null}</p>
              <b>{qtdComSinal(m)}</b>
            </li>;
          })}</ul> : <p className={estilos.nada}>Nenhuma movimentação</p>}
          {historico && temMais ? <button type="button" className={estilos.mais} disabled={buscando} onClick={() => void carregar()}>{buscando ? "Carregando…" : `Ver mais (${historico.total - historico.movimentacoes.length})`}</button> : null}
        </section>
      </div>
      <span className="sr-only" role="status">{historico ? `${historico.movimentacoes.length} de ${historico.total} movimentações` : ""}</span>
    </div>
  </Modal>;
}
