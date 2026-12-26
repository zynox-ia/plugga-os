"use client";

import { rotulosDoTipoDeMovimentacao, type Movimentacao } from "@plugga/shared";
import { ArrowRight, CalendarDays, Clock3, History, Package, UserRound, X } from "lucide-react";
import Link from "next/link";
import { Fragment } from "react";

import { COR_DA_EMPRESA, numeroDoPedido, ROTULO_DA_EMPRESA, valorEmReais } from "../../../lib/compras";
import { deltaDaMovimentacao, diaPorExtenso, qtd, qtdComSinal } from "../../../lib/estoque";
import { hrefDoPedido, partesDaOrigem, type AcessoDoEstoque, type ParteDaOrigem } from "../../../lib/estoque-acesso";
import { horaDaPessoa } from "../../../lib/fuso";
import { ICONE } from "../../compras/tela/pecas";
import { FecharModal, Modal } from "../../modal";
import estilos from "./detalhe-da-movimentacao.module.css";
import base from "./janela-detalhes.module.css";
import { iconeDaMovimentacao } from "./movimentacoes";

/** Link só no trecho que a pessoa alcança; os outros são texto. */
const Vinculos = ({ partes }: { partes: ParteDaOrigem[] }) => <>{partes.map((p, i) => <Fragment key={i}>{i ? " · " : null}{p.href ? <Link className={estilos.link} href={p.href}>{p.texto}</Link> : p.texto}</Fragment>)}</>;
const semReserva = (m: Movimentacao) => m.tipo !== "reserva" && m.tipo !== "liberacao";

/** Detalhe da movimentação, na moldura dos detalhes do item. Movimentação não se edita; corrige-se com um ajuste. */
export function DetalheDaMovimentacao({ m, acesso, aoFechar, aoVerItem }: { m: Movimentacao; acesso: AcessoDoEstoque; aoFechar: () => void; aoVerItem: (id: string) => void }) {
  const tipo = rotulosDoTipoDeMovimentacao[m.tipo];
  const titulo = `${tipo} · ${m.item.nome}`;
  const Icone = iconeDaMovimentacao(m);
  const depois = Number(m.saldoDepois);
  const antes = depois - deltaDaMovimentacao(m);
  const rotuloDoTexto = m.tipo === "entrada" ? "Origem" : m.tipo === "ajuste" ? "Motivo" : "Destino";
  const texto = m.tipo === "ajuste" ? m.observacao ?? m.origemOuDestino : <Vinculos partes={partesDaOrigem(m, acesso)} />;
  const pedidoHref = m.pedido ? hrefDoPedido(m.pedido.id, acesso) : null;

  return <Modal rotulo={titulo} aoFechar={aoFechar} largura="media" className={`${base.dialogo} ${estilos.dialogo}`}>
    <div className={base.janela}>
      <header className={base.cabecalho}>
        <span className={base.marca} aria-hidden="true"><Icone size={24} {...ICONE} /></span>
        <div className={base.identidade}>
          <h2 className={estilos.titulo}>{titulo}</h2>
          <ul>
            <li><CalendarDays size={14} {...ICONE} />{diaPorExtenso(m.data)}</li>
            <li><Clock3 size={14} {...ICONE} />{horaDaPessoa(m.registradaEm)}</li>
            {m.registradaPor ? <li><UserRound size={14} {...ICONE} />{m.registradaPor.nome}</li> : null}
          </ul>
        </div>
        <div className={base.controles}>
          <button type="button" className={base.movimentar} onClick={() => aoVerItem(m.item.id)} aria-label="Ver item"><Package size={16} {...ICONE} /><span>Ver item</span></button>
          <FecharModal>{(fechar) => <button type="button" className={base.botaoDoTopo} onClick={fechar} aria-label="Fechar"><X size={18} {...ICONE} /></button>}</FecharModal>
        </div>
      </header>

      <div className={`${base.corpo} ${estilos.corpo}`}>
        <section className={`${base.cartao} ${estilos.destaque}`} data-tipo={m.tipo} aria-label="Variação">
          <p><span>{semReserva(m) ? "Variação no saldo" : m.tipo === "reserva" ? "Quantidade reservada" : "Reserva liberada"}</span><strong>{qtdComSinal(m)}</strong></p>
          {semReserva(m)
            ? <dl><div><dt>Antes</dt><dd>{qtd(antes, m.item.unidade)}</dd></div><ArrowRight size={16} aria-hidden="true" /><div><dt>Depois</dt><dd>{qtd(depois, m.item.unidade)}</dd></div></dl>
            : <small>{m.tipo === "reserva" ? "Separado para o pedido; o saldo não muda até a retirada." : "A quantidade voltou a ficar disponível."}</small>}
        </section>
        <section className={base.cartao} aria-label="Dados da movimentação">
          <dl className={estilos.dados}>
            <div><dt>Item</dt><dd><button type="button" className={estilos.link} onClick={() => aoVerItem(m.item.id)}>{m.item.nome}</button><small>{m.item.codigo}</small></dd></div>
            <div><dt>Empresa</dt><dd><span className={estilos.empresa}><i style={{ background: COR_DA_EMPRESA[m.item.empresa] }} aria-hidden="true" />{ROTULO_DA_EMPRESA[m.item.empresa]}</span></dd></div>
            <div><dt>{rotuloDoTexto}</dt><dd><span>{texto}</span></dd></div>
            <div><dt>Pedido de compra</dt><dd>{m.pedido ? <span><Vinculos partes={[{ texto: numeroDoPedido(m.pedido.numero), href: pedidoHref }]} /></span> : "—"}</dd></div>
            {m.custoUnitario ? <div><dt>Custo unitário</dt><dd>{valorEmReais(m.custoUnitario)}</dd></div> : null}
            {m.valor && semReserva(m) ? <div><dt>Valor</dt><dd>{valorEmReais(m.valor)}</dd></div> : null}
            {m.observacao && m.tipo !== "ajuste" ? <div><dt>Observação</dt><dd>{m.observacao}</dd></div> : null}
            <div><dt>Registrado por</dt><dd>{m.registradaPor?.nome ?? "Sistema"}</dd></div>
          </dl>
        </section>
        <p className={estilos.nota}><History size={14} {...ICONE} />Movimentação registrada não se edita: para corrigir, registre um ajuste de saldo.</p>
      </div>
    </div>
  </Modal>;
}
