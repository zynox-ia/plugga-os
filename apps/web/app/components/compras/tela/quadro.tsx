"use client";

import { etapasDeCompra, type EtapaDeCompra, type PedidoDeCompraResumo, type QuadroDeComprasResposta } from "@plugga/shared";
import { Banknote, Check, CreditCard, Eye, Ellipsis, MapPin, Package, Trophy, User, type LucideIcon } from "lucide-react";
import { useCallback, useEffect, useRef, useState, type MouseEvent, type RefObject } from "react";

import { diaCurto, hojeEmManaus, numeroDoPedido, quantidadeLegivel } from "../../../lib/compras";
import { acaoDoCartao, estaAtrasado, nomeDoDestino, ROTULO_DA_COLUNA, textoDosItens, type AcaoDoCartao, type JanelaDaEtapa } from "../../../lib/compras-tela";
import { MenuDeAcoes, type ItemDoMenu } from "../../clientes/base/menu-de-acoes";
import { dinheiro } from "./formato";
import { Empresa, ICONE, ICONE_DA_ETAPA, IconeDoPedido, Prazo } from "./pecas";
import estilos from "./quadro.module.css";

type Coluna = QuadroDeComprasResposta["colunas"][number];

export type SelecaoDoQuadro = { ativa: boolean; marcados: ReadonlySet<string>; alternar: (id: string) => void };
export type AcoesDoCartaoNaTela = {
  abrir: (id: string) => void;
  agir: (pedido: PedidoDeCompraResumo, acao: AcaoDoCartao) => void;
  menu: (pedido: PedidoDeCompraResumo) => ItemDoMenu[];
};

const ICONE_DA_ACAO: Record<JanelaDaEtapa, LucideIcon> = {
  analise_estoque: Package,
  analise_compra: Banknote,
  comparar: Eye,
  cotacao: Banknote,
  aprovar: Check,
  pagamento: CreditCard,
  retirada: MapPin,
};

/** O quadro das 7 etapas (Figma 01A; no celular, uma etapa por vez com o seletor de ícones). */
export function Quadro({ colunas, colunasRef, etapa, aoEscolherEtapa, selecao, acoes, ocupado }: {
  colunas: Coluna[];
  colunasRef: RefObject<HTMLDivElement | null>;
  /** A etapa mostrada no celular. */
  etapa: EtapaDeCompra;
  aoEscolherEtapa: (etapa: EtapaDeCompra) => void;
  selecao: SelecaoDoQuadro;
  acoes: AcoesDoCartaoNaTela;
  /** Pedido cuja ação está em andamento. */
  ocupado: string | null;
}) {
  return <>
    <div className={estilos.etapasNoCelular} role="tablist" aria-label="Etapa mostrada">
      {etapasDeCompra.map((e) => {
        const Icone = ICONE_DA_ETAPA[e];
        const coluna = colunas.find((c) => c.etapa === e);
        return <button key={e} type="button" role="tab" aria-selected={etapa === e} aria-label={`${ROTULO_DA_COLUNA[e]}, ${coluna?.quantidade ?? 0}`} onClick={() => aoEscolherEtapa(e)}>
          <Icone size={16} {...ICONE} /><span>{e === "analise_estoque" ? "Estoque" : ROTULO_DA_COLUNA[e]}</span>
        </button>;
      })}
    </div>
    <div className={estilos.quadro} ref={colunasRef}>
      <div className={estilos.colunas}>
        {colunas.map((coluna) => {
          const Icone = ICONE_DA_ETAPA[coluna.etapa];
          return <section key={coluna.etapa} className={estilos.coluna} data-etapa={coluna.etapa} data-ativa={etapa === coluna.etapa ? "true" : undefined} aria-label={ROTULO_DA_COLUNA[coluna.etapa]}>
            <header className={estilos.topo}>
              <Icone size={16} {...ICONE} />
              <h2>{ROTULO_DA_COLUNA[coluna.etapa]}</h2>
              <span aria-label={`${coluna.quantidade} ${coluna.quantidade === 1 ? "pedido" : "pedidos"}`}>{coluna.quantidade}</span>
            </header>
            <ul className={estilos.cartoes}>
              {coluna.pedidos.map((p) => <li key={p.id}><CartaoDoPedido pedido={p} selecao={selecao} acoes={acoes} ocupado={ocupado === p.id} /></li>)}
              {coluna.pedidos.length === 0 ? <li className={estilos.semPedidos}>Nenhum pedido</li> : null}
            </ul>
          </section>;
        })}
      </div>
    </div>
  </>;
}

function CartaoDoPedido({ pedido, selecao, acoes, ocupado }: { pedido: PedidoDeCompraResumo; selecao: SelecaoDoQuadro; acoes: AcoesDoCartaoNaTela; ocupado: boolean }) {
  const cartao = pedido.cartao;
  const acao = acaoDoCartao(pedido);
  const atrasado = estaAtrasado(pedido);
  const podeMarcar = selecao.ativa && pedido.situacao === "em_andamento";
  const marcado = podeMarcar && selecao.marcados.has(pedido.id);
  const clicar = (e: MouseEvent) => {
    if ((e.target as HTMLElement).closest("button, a, input, label, [role='menu']")) return;
    if (podeMarcar) selecao.alternar(pedido.id); else acoes.abrir(pedido.id);
  };
  const IconeDaAcao = acao ? ICONE_DA_ACAO[acao.janela] : null;
  return <article className={estilos.cartao} data-atrasado={atrasado ? "true" : undefined} data-marcado={marcado ? "true" : undefined} data-pedido={pedido.id} onClick={clicar}>
    <div className={estilos.topoDoCartao}>
      <span className={estilos.codigo}>
        {podeMarcar
          ? <label className={estilos.caixa}><input type="checkbox" checked={marcado} onChange={() => selecao.alternar(pedido.id)} aria-label={`Selecionar ${numeroDoPedido(pedido.numero)}`} /><span aria-hidden="true">{marcado ? <Check size={12} {...ICONE} /> : null}</span></label>
          : <IconeDoPedido categoria={cartao?.categoria} atrasado={atrasado} />}
        <span><strong>{numeroDoPedido(pedido.numero)}</strong><Empresa empresa={pedido.empresa} /></span>
      </span>
      <Prazo pedido={pedido} />
    </div>
    <div className={estilos.nome}>
      <h3><button type="button" onClick={() => (podeMarcar ? selecao.alternar(pedido.id) : acoes.abrir(pedido.id))}>{pedido.titulo}</button></h3>
      <p>{[pedido.etapa === "retirada" && cartao?.entregas ? "Recebido em parte" : textoDosItens(cartao?.itens), nomeDoDestino(pedido.destino)].filter(Boolean).join(" · ")}</p>
    </div>
    <CorpoDoCartao pedido={pedido} />
    {acao && !selecao.ativa ? <button type="button" className={estilos.acao} disabled={ocupado} aria-busy={ocupado} onClick={() => acoes.agir(pedido, acao)}>
      {IconeDaAcao ? <IconeDaAcao size={15} {...ICONE} /> : null}{acao.rotulo}
    </button> : null}
    <footer className={estilos.rodape}>
      <span className={estilos.responsavel}><i aria-hidden="true"><User size={13} {...ICONE} /></i><span>{pedido.responsavel?.nome.split(" ")[0] ?? "Sem responsável"}</span></span>
      <span className={estilos.acoesDoRodape}>
        <button type="button" aria-label={`Ver detalhes de ${numeroDoPedido(pedido.numero)}`} onClick={() => acoes.abrir(pedido.id)}><Eye size={16} {...ICONE} /></button>
        <MenuDeAcoes rotulo={`Ações de ${numeroDoPedido(pedido.numero)}`} itens={acoes.menu(pedido)}
          gatilho={<button type="button" aria-label={`Mais ações de ${numeroDoPedido(pedido.numero)}`}><Ellipsis size={16} {...ICONE} /></button>} />
      </span>
    </footer>
  </article>;
}

/** O que muda por etapa: saldo na análise, comparação nas cotações, valor e fornecedor depois. */
function CorpoDoCartao({ pedido }: { pedido: PedidoDeCompraResumo }) {
  const c = pedido.cartao;
  if (!c) return null;
  if (pedido.etapa === "analise_estoque") return c.cobertura ? <Cobertura cobertura={c.cobertura} total={c.itens.total} /> : null;
  if (pedido.etapa === "cotacoes") return c.cotacoes.length ? <Comparacao cotacoes={c.cotacoes} /> : null;
  if (pedido.etapa === "pedido_gerado" || pedido.valor === null) return null;
  return <div className={estilos.valor}>
    <strong>{dinheiro(pedido.valor)}</strong>
    <p>
      <span>{c.fornecedor ?? (pedido.etapa === "concluido" ? "" : "Sem fornecedor")}</span>
      {pedido.etapa === "pagamento" && c.condicoesPagamento ? <span>{c.condicoesPagamento}</span> : null}
      {c.contaCancelada ? <span>Conta cancelada</span> : c.pagamentoPendente && <span>Pagamento pendente</span>}
      {!c.pagamentoPendente && pedido.etapa === "retirada" && pedido.prazoDaEtapaEm ? <span>Chega em {diaCurto(hojeEmManaus(new Date(pedido.prazoDaEtapaEm)))}</span> : null}
    </p>
  </div>;
}

function Cobertura({ cobertura, total }: { cobertura: NonNullable<NonNullable<PedidoDeCompraResumo["cartao"]>["cobertura"]>; total: number }) {
  const unico = cobertura.unico;
  const disponivel = unico?.disponivel === null || unico?.disponivel === undefined ? null : Number(unico.disponivel);
  const pedido = unico ? Number(unico.pedido) : total;
  const tem = unico ? Math.max(0, disponivel ?? 0) : cobertura.itensAtendidos;
  const parte = pedido > 0 ? Math.min(1, tem / pedido) : 0;
  const unidade = unico?.unidade ?? "un";
  return <div className={estilos.bloco}>
    <p className={estilos.linha}><span>No estoque</span>
      <strong>{unico ? (disponivel === null ? "Fora do estoque" : `${quantidadeLegivel(String(disponivel), null)} de ${quantidadeLegivel(unico.pedido, unidade)}`) : `${cobertura.itensAtendidos} de ${total} itens`}</strong></p>
    <span className={estilos.barra} aria-hidden="true"><i data-tom={cobertura.atendeTudo ? "ok" : "falta"} style={{ width: `${parte * 100}%` }} /></span>
    <p className={estilos.situacao} data-tom={cobertura.atendeTudo ? "ok" : "falta"}>
      {cobertura.atendeTudo ? "Dá para atender pelo estoque"
        : unico && disponivel !== null ? `Faltam ${quantidadeLegivel(String(Math.max(0, pedido - tem)), unidade)}` : "Não atende o pedido todo"}
    </p>
  </div>;
}

function Comparacao({ cotacoes }: { cotacoes: NonNullable<PedidoDeCompraResumo["cartao"]>["cotacoes"] }) {
  const maior = Math.max(...cotacoes.map((c) => Number(c.total)), 1);
  const destaque = cotacoes.find((c) => c.selecionada) ?? cotacoes[0];
  return <ul className={`${estilos.bloco} ${estilos.cotacoes}`} aria-label="Cotações">
    {cotacoes.slice(0, 3).map((c) => {
      const marcada = c === destaque;
      return <li key={`${c.fornecedor}-${c.total}`} data-destaque={marcada ? "true" : undefined}>
        <p className={estilos.linha}>
          <span>{marcada ? <Trophy size={12} {...ICONE} /> : null}<span className={estilos.fornecedor}>{c.fornecedor}</span></span>
          <strong>{dinheiro(c.total)}</strong>
        </p>
        <span className={estilos.barra} aria-hidden="true"><i data-tom={marcada ? "ok" : "leve"} style={{ width: `${(Number(c.total) / maior) * 100}%` }} /></span>
      </li>;
    })}
    {cotacoes.length > 3 ? <li className={estilos.mais}>+ {cotacoes.length - 3} {cotacoes.length - 3 === 1 ? "cotação" : "cotações"}</li> : null}
  </ul>;
}

/** No celular a etapa escolhida vive aqui: começa na primeira com pedido. */
export function useEtapaNoCelular(colunas: Coluna[]): [EtapaDeCompra, (e: EtapaDeCompra) => void] {
  const [etapa, setEtapa] = useState<EtapaDeCompra>(() => colunas.find((c) => c.quantidade > 0)?.etapa ?? "pedido_gerado");
  const escolheu = useRef(false);
  useEffect(() => {
    if (escolheu.current) return;
    const primeira = colunas.find((c) => c.quantidade > 0)?.etapa;
    if (primeira) setEtapa(primeira);
  }, [colunas]);
  const escolher = useCallback((e: EtapaDeCompra) => { escolheu.current = true; setEtapa(e); }, []);
  return [etapa, escolher];
}
