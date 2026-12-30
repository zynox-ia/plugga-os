"use client";

import { etapasDeCompra, rotulosDaEtapaDeCompra, type AcaoDoPedido, type ArquivoDeCompra, type CompanyKey, type OpcoesDeCompraResposta, type PedidoDeCompra } from "@plugga/shared";
import {
  ArrowRight, Banknote, Building2, CalendarDays, Check, CircleCheck, Clock, Download, Ellipsis, Eye, FileText, FolderOpen, Hash, History, LayoutDashboard, MessageSquare, Package, Paperclip, Pencil, Plus,
  ReceiptText, Trophy, User, UserRound, Users, Wallet, X, XCircle, type LucideIcon,
} from "lucide-react";
import Link from "next/link";
import { useEffect, useId, useState, type KeyboardEvent } from "react";

import { dataEmManaus, diaCurto, hojeEmManaus, numeroDoPedido, quantidadeLegivel, ROTULO_DA_EMPRESA, urlDoArquivo } from "../../../lib/compras";
import { diasDasEtapas, nomeDoDestino, prazoDaJanela, proximoPasso, ROTULO_DA_COLUNA, ROTULO_DA_ETAPA_NA_TRILHA, type PassoDaFicha } from "../../../lib/compras-tela";
import { ROTULO_DA_FORMA } from "../../../lib/ficha-do-lancamento";
import { comparacaoComOrcado, destaquesDasCotacoes, diaDoIso, etapasPuladas, tituloDoConcluido, vinculoDaContaAPagar } from "../../../lib/ficha-do-pedido";
import { useSessionUser } from "../../../lib/use-session-user";
import { ModalPadrao, estilosDoModal as m } from "../../clientes/base/modal-padrao";
import { MenuDeAcoes, type ItemDoMenu } from "../../clientes/base/menu-de-acoes";
import { FecharModal, Modal } from "../../modal";
import { PdfPreview } from "../../ui/pdf-preview";
import { executarAcao } from "./acoes";
import { dinheiro } from "./formato";
import estilos from "./janela-detalhes.module.css";
import { RestanteDaCompra } from "./janelas-da-etapa";
import { JanelaAberta, type TipoDeJanela } from "./janela-aberta";
import { ICONE, ICONE_DA_ETAPA } from "./pecas";

export type AbaDaFicha = "geral" | "cotacoes";

const DESTINO_ICONE = { obra: FolderOpen, cliente: Users, estoque: Package, interno: Building2 } as const;

/** A ficha do pedido (Figma 01F e 01G): cabeçalho, Visão geral e Cotações; as ações abrem as janelas por cima. */
export function JanelaDetalhes({ pedido: inicial, opcoes, abaInicial = "geral", podeCadastrarFornecedor, aoFechar, aoAtualizar }: {
  pedido: PedidoDeCompra;
  opcoes: OpcoesDeCompraResposta;
  abaInicial?: AbaDaFicha;
  podeCadastrarFornecedor: boolean;
  aoFechar: () => void;
  aoAtualizar: () => void;
}) {
  const id = useId();
  const [pedido, setPedido] = useState(inicial);
  const [aba, setAba] = useState<AbaDaFicha>(abaInicial);
  const [janela, setJanela] = useState<TipoDeJanela | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const [dialogo, setDialogo] = useState<HTMLElement | null>(null);
  const { usuario } = useSessionUser();
  const hoje = hojeEmManaus();

  // O servidor recarrega a ficha depois de cada ação (router.refresh); a versão mais nova vence.
  useEffect(() => { setPedido((atual) => (inicial.updatedAt > atual.updatedAt ? inicial : atual)); }, [inicial]);

  const mudou = (novo: PedidoDeCompra, mensagem: string | null) => { setPedido(novo); setJanela(null); setErro(null); setAviso(mensagem); aoAtualizar(); };

  async function agir(acao: AcaoDoPedido, depois?: TipoDeJanela) {
    setOcupado(true); setErro(null); setAviso(null);
    const r = await executarAcao(pedido, acao);
    setOcupado(false);
    if (r.ok) { setPedido(r.pedido); setAviso(depois ? null : r.aviso); aoAtualizar(); if (depois) setJanela(depois); return; }
    setErro(r.erro);
    if (r.atualizado) { setPedido(r.atualizado); aoAtualizar(); }
  }

  function passo(p: PassoDaFicha) {
    if (p === "iniciar") void agir({ acao: "iniciar_analise" }, "analise_estoque");
    else if (p === "analise") setJanela("analise_estoque");
    else if (p === "comparar") setAba("cotacoes");
    else if (p === "enviar") void agir({ acao: "enviar_para_aprovacao" });
    else setJanela(p);
  }

  const conta = vinculoDaContaAPagar(pedido.contaAPagar, usuario?.acesso);
  const semValor = pedido.valorOrcado == null && pedido.valorFaturado == null && pedido.cotacoes.length === 0;
  const pode = (a: PedidoDeCompra["acoesPermitidas"][number]) => pedido.acoesPermitidas.includes(a);
  const menu: ItemDoMenu[] = [
    ...(pedido.podeEditar ? [{ rotulo: "Mudar responsável", icone: UserRound, aoEscolher: () => setJanela("responsavel") }] : []),
    ...(pedido.podeRegistrarCotacao ? [{ rotulo: "Adicionar cotação", icone: Plus, aoEscolher: () => setJanela("cotacao") }] : []),
    { rotulo: "Ver histórico", icone: History, aoEscolher: () => setJanela("historico") },
    ...(conta?.href ? [{ rotulo: "Ver a conta no Financeiro", icone: Wallet, aoEscolher: () => { window.location.assign(conta.href!); } }] : []),
    ...(pode("cancelar") ? [{ rotulo: pedido.recebimentos?.length ? "Cancelar restante" : "Cancelar pedido", icone: X, perigo: true, divisorAntes: true, aoEscolher: () => setJanela("cancelar") }] : []),
  ];

  const DestinoIcone = DESTINO_ICONE[pedido.destino.tipo];
  const abas: { id: AbaDaFicha; titulo: string; icone: LucideIcon }[] = [
    { id: "geral", titulo: "Visão geral", icone: LayoutDashboard },
    { id: "cotacoes", titulo: "Cotações", icone: Banknote },
  ];
  function navegar(e: KeyboardEvent<HTMLDivElement>) {
    if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(e.key)) return;
    e.preventDefault();
    const outra: AbaDaFicha = e.key === "Home" ? "geral" : e.key === "End" ? "cotacoes" : aba === "geral" ? "cotacoes" : "geral";
    setAba(outra);
    e.currentTarget.querySelector<HTMLButtonElement>(`[data-aba="${outra}"]`)?.focus();
  }

  const classeDoDialogo = aba === "geral" && semValor ? `${estilos.dialogo} ${estilos.dialogoCompacto}` : estilos.dialogo;
  return <Modal rotulo={`Pedido ${numeroDoPedido(pedido.numero)}`} aoFechar={aoFechar} largura="larga" className={classeDoDialogo}>
    <div className={estilos.janela} ref={(el) => setDialogo(el?.closest("dialog") ?? null)}>
      <div className={estilos.alca} aria-hidden="true" />
      <header className={estilos.cabecalho}>
        <span className={estilos.iconeDoPedido} aria-hidden="true"><Package size={24} {...ICONE} /></span>
        <div className={estilos.identidade}>
          <h2>{pedido.titulo}</h2>
          <ul>
            <li><Hash size={14} {...ICONE} />{numeroDoPedido(pedido.numero)}</li>
            <li><Building2 size={14} {...ICONE} />{ROTULO_DA_EMPRESA[pedido.empresa as CompanyKey]}</li>
            <li><DestinoIcone size={14} {...ICONE} />{nomeDoDestino(pedido.destino)}</li>
            <li><User size={14} {...ICONE} />{pedido.responsavel?.nome.split(" ")[0] ?? "Sem responsável"}</li>
          </ul>
        </div>
        <div className={estilos.controles}>
          {pedido.podeEditar ? <button type="button" className={estilos.editar} disabled={ocupado} onClick={() => setJanela("editar")} aria-label="Editar pedido"><Pencil size={16} {...ICONE} /><span>Editar</span></button> : null}
          <MenuDeAcoes rotulo={`Ações de ${numeroDoPedido(pedido.numero)}`} itens={menu} container={dialogo}
            gatilho={<button type="button" className={estilos.botaoDoTopo} aria-label={`Mais ações de ${numeroDoPedido(pedido.numero)}`}><Ellipsis size={18} {...ICONE} /></button>} />
          <FecharModal>{(fechar) => <button type="button" className={estilos.botaoDoTopo} onClick={fechar} aria-label="Fechar"><X size={18} {...ICONE} /></button>}</FecharModal>
        </div>
      </header>
      <div className={estilos.abas} role="tablist" aria-label="Seções do pedido" onKeyDown={navegar}>
        {abas.map((a) => <button key={a.id} type="button" role="tab" data-aba={a.id} id={`${id}-${a.id}`} aria-controls={`${id}-painel`} aria-selected={aba === a.id} tabIndex={aba === a.id ? 0 : -1} onClick={() => setAba(a.id)}>
          <a.icone size={16} {...ICONE} />{a.titulo}
        </button>)}
      </div>
      <div key={aba} className={estilos.corpo} id={`${id}-painel`} role="tabpanel" aria-labelledby={`${id}-${aba}`} aria-busy={ocupado} tabIndex={0}>
        {erro ? <div role="alert" className={`${m.aviso} ${m.avisoErro}`}>{erro}</div> : null}
        {aviso ? <div role="status" className={m.aviso}><CircleCheck size={16} {...ICONE} />{aviso}</div> : null}
        {aba === "geral"
          ? <VisaoGeral pedido={pedido} hoje={hoje} ocupado={ocupado} aoPasso={passo} conta={conta} semValor={semValor} />
          : <Cotacoes pedido={pedido} ocupado={ocupado} aoNova={() => setJanela("cotacao")} aoEscolher={(cotacaoId) => void agir({ acao: "selecionar_cotacao", cotacaoId })} aoEnviar={() => void agir({ acao: "enviar_para_aprovacao" })} />}
      </div>
    </div>
    {janela ? <JanelaAberta tipo={janela} pedido={pedido} opcoes={opcoes} podeCadastrarFornecedor={podeCadastrarFornecedor}
      aoFechar={() => setJanela(null)} aoMudar={mudou} aoRecarregar={(p) => { setPedido(p); aoAtualizar(); }} aoFornecedorNovo={aoAtualizar} /> : null}
  </Modal>;
}

function Trilha({ pedido }: { pedido: PedidoDeCompra }) {
  const dias = diasDasEtapas(pedido);
  const puladas = etapasPuladas(pedido);
  const atual = etapasDeCompra.indexOf(pedido.etapa);
  const cancelado = pedido.situacao === "cancelado";
  return <section className={`${estilos.cartao} ${estilos.andamento}`} aria-label="Andamento do pedido">
    <div className={estilos.resumoDaTrilha}>
      <strong>{cancelado ? "Cancelado" : ROTULO_DA_COLUNA[pedido.etapa]}</strong>
      <span>etapa {atual + 1} de {etapasDeCompra.length}</span>
    </div>
    <ol className={estilos.trilha}>
      {etapasDeCompra.map((etapa, i) => {
        const pulada = puladas.has(etapa);
        const aqui = etapa === pedido.etapa && pedido.situacao !== "concluido";
        const pendente = etapa === "pagamento" && pedido.pagamentoPendente;
        const feita = !pendente && !pulada && (i < atual || pedido.situacao === "concluido");
        const cancelada = (pendente && pedido.contaAPagar?.cancelado) || (cancelado && aqui);
        const Icone = cancelada ? X : feita && !aqui ? Check : ICONE_DA_ETAPA[etapa];
        const estado = cancelada ? "cancelada" : aqui ? "atual" : feita ? "feita" : pulada ? "pulada" : "futura";
        return <li key={etapa} data-estado={estado} aria-current={aqui ? "step" : undefined}>
          <i aria-hidden="true"><Icone size={18} {...ICONE} /></i>
          <strong>{ROTULO_DA_ETAPA_NA_TRILHA[etapa]}</strong>
          <small>{aqui ? (cancelado ? "cancelado" : "agora") : pendente ? pedido.contaAPagar?.cancelado ? "cancelada" : "pendente" : pulada ? "pulada" : dias[etapa] ?? ""}</small>
        </li>;
      })}
    </ol>
  </section>;
}

function VisaoGeral({ pedido, hoje, ocupado, aoPasso, conta, semValor }: {
  pedido: PedidoDeCompra; hoje: string; ocupado: boolean; aoPasso: (p: PassoDaFicha) => void;
  conta: ReturnType<typeof vinculoDaContaAPagar>;
  semValor: boolean;
}) {
  const passo = proximoPasso(pedido);
  const prazo = prazoDaJanela(pedido, hoje);
  const cancelado = pedido.marcos.cancelado;
  const recebimento = pedido.marcos.recebimentoConfirmado;
  const comprovante = pedido.pagamento?.comprovante ?? pedido.comprovantePendente;
  return <>
    <Trilha pedido={pedido} />
    <div className={estilos.passoEValor} data-sem-valor={semValor || undefined}>
      {passo ? <section className={estilos.passo} aria-label="Próximo passo">
        <div className={estilos.passoTopo}>
          <p>Próximo passo</p>
          {prazo ? <span data-tom={prazo.tom}><Clock size={12} {...ICONE} />{prazo.texto}</span> : null}
        </div>
        <div><h3>{passo.titulo}</h3><p>{passo.texto}</p></div>
        {passo.acao ? <button type="button" className={`${m.primario} ${estilos.acaoDoPasso}`} disabled={ocupado} onClick={() => aoPasso(passo.acao!.passo)}>
          {passo.acao.passo === "comparar" ? <Eye size={16} {...ICONE} /> : passo.acao.passo === "cotacao" ? <Plus size={16} {...ICONE} /> : <ArrowRight size={16} {...ICONE} />}{passo.acao.rotulo}
        </button> : null}
      </section> : pedido.situacao === "cancelado" && cancelado ? <section className={`${estilos.passo} ${estilos.passoCancelado}`} aria-label="Pedido cancelado">
        <div className={estilos.passoTopo}><p><XCircle size={16} {...ICONE} />Pedido cancelado</p></div>
        <div>
          <h3>Parou em {rotulosDaEtapaDeCompra[pedido.etapa]}</h3>
          <p>Cancelado{cancelado.por ? ` por ${cancelado.por.nome}` : ""} em {dataEmManaus(cancelado.em)}.</p>
          <p><strong>Motivo:</strong> {cancelado.motivo}</p>
        </div>
      </section> : <section className={`${estilos.passo} ${estilos.passoConcluido}`} aria-label="Pedido concluído">
        <CircleCheck size={20} {...ICONE} />
        <div><h3>{tituloDoConcluido(pedido.origemAtendimento)}</h3><p>Em {diaCurto(diaDoIso(recebimento?.em ?? pedido.updatedAt))}</p></div>
      </section>}
      {!semValor && <Valor pedido={pedido} />}
    </div>
    <div className={estilos.itensEDados}>
      <section className={estilos.cartao} aria-label="Itens do pedido">
        <h3>{pedido.itens.length} {pedido.itens.length === 1 ? "item" : "itens"}</h3>
        <ul className={estilos.itens}>
          {pedido.itens.map((i) => <li key={i.id}>
            <Package size={16} {...ICONE} />
            <span title={i.itemDeEstoque ? `Estoque: ${i.itemDeEstoque.codigo} · ${i.itemDeEstoque.nome}` : i.descricao}>{i.descricao}</span>
            <strong className={i.quantidadeReservada != null ? estilos.divisao : undefined}>{i.quantidadeReservada != null
              ? [Number(i.quantidadeReservada) > 0 && `${quantidadeLegivel(i.quantidadeReservada, i.unidade)} do estoque`, Number(i.quantidadeComprar) > 0 && `${quantidadeLegivel(i.quantidadeComprar!, i.unidade)} de compra`].filter(Boolean).join(" · ")
              : quantidadeLegivel(i.quantidade, i.unidade)}</strong>
          </li>)}
        </ul>
      </section>
      <section className={`${estilos.cartao} ${estilos.dadosDoPedido}`} aria-label="Dados do pedido">
        <h3>Dados do pedido</h3>
        <dl className={estilos.dados}>
          <Dado icone={CalendarDays} rotulo="Entrega desejada">{diaCurto(pedido.prazoEntregaDesejado)} {pedido.prazoEntregaDesejado.slice(0, 4)}</Dado>
          <Dado icone={User} rotulo="Pedido por">{pedido.solicitante.nome}</Dado>
          {semValor && <Dado icone={Banknote} rotulo="Valor orçado">Não informado</Dado>}
          {pedido.descricao?.trim() ? <Dado icone={MessageSquare} rotulo="Observação">{pedido.descricao}</Dado> : null}
          {pedido.pagamentoPendente && !pedido.contaAPagar?.cancelado && <Dado icone={Wallet} rotulo="Pagamento">Pendente no Financeiro</Dado>}
          {pedido.pagoEm && <Dado icone={Wallet} rotulo="Pago em">{diaCurto(pedido.pagoEm)} {pedido.pagoEm.slice(0, 4)}</Dado>}
          {pedido.semComprovanteFinanceiro && <Dado icone={Paperclip} rotulo="Comprovante">Pendente no Financeiro</Dado>}
          {pedido.pagamento && <>
            <Dado icone={Wallet} rotulo={pedido.pagamentoPendente ? "Registro de Compras" : "Forma de pagamento"}>{ROTULO_DA_FORMA[pedido.pagamento.forma]}</Dado>
            <Dado icone={User} rotulo="Registrado em">{dataEmManaus(pedido.pagamento.registrado.em)}{pedido.pagamento.registrado.por && ` · ${pedido.pagamento.registrado.por.nome}`}</Dado>
          </>}
          {comprovante ? <Dado icone={Paperclip} rotulo="Comprovante"><a href={urlDoArquivo(comprovante.url)} target="_blank" rel="noopener noreferrer">{comprovante.nome}</a></Dado> : null}
          {recebimento ? <Dado icone={CircleCheck} rotulo="Recebido em">{diaCurto(recebimento.recebidoEm)}</Dado> : null}
          {conta ? <Dado icone={ReceiptText} rotulo="Conta a pagar">{conta.href ? <Link href={conta.href}>{conta.codigo}</Link> : conta.codigo} · {conta.situacao}</Dado> : null}
        </dl>
      </section>
      {!!pedido.recebimentos?.length && <section className={`${estilos.cartao} ${estilos.entregas}`} aria-label="Entregas do pedido">
        <h3>{cancelado ? "Recebido antes do cancelamento" : "Entregas"}</h3>
        <dl className={estilos.dados}>
          {pedido.recebimentos.map((r) => {
            const n = pedido.notas?.findIndex((nota) => nota.id === r.notaId) ?? -1;
            return <Dado key={r.id} icone={Package} rotulo={`${diaCurto(r.recebidoEm)} · ${r.registrado.por?.nome ?? "Recebimento"}`}>
              {r.linhas.map((l) => {
                const item = pedido.itens.find((i) => i.id === l.itemDoPedidoId);
                return <div key={l.itemDoPedidoId}>{item?.descricao} · {quantidadeLegivel(l.quantidade, item?.unidade ?? null)}
                  {Number(l.daReserva) > 0 && ` · ${quantidadeLegivel(l.daReserva!, item?.unidade ?? null)} da reserva`}
                  {Number(l.aproveitada) > 0 && ` · ${quantidadeLegivel(l.aproveitada, item?.unidade ?? null)} de entrada anterior`}
                  {Number(l.entrada) > 0 && ` · ${quantidadeLegivel(l.entrada, item?.unidade ?? null)} para o estoque`}
                </div>;
              })}
              {n >= 0 && <div>Nota {n + 1}</div>}
              {r.divergente && <div>Diferença confirmada entre o total das notas e o valor pago.</div>}
              {r.observacao}
            </Dado>;
          })}
          {pedido.notas?.map((n, i) => <Dado key={n.id} icone={ReceiptText} rotulo={`Nota ${i + 1}`}>
            {dinheiro(n.valor)} {n.arquivo && <a href={urlDoArquivo(n.arquivo.url)} download={n.arquivo.nome}>{n.arquivo.nome}</a>}
          </Dado>)}
          {!!pedido.notas?.length && !recebimento && <Dado icone={Banknote} rotulo="Total parcial das notas">
            {dinheiro(pedido.notas.reduce((s, n) => s + Math.round(Number(n.valor) * 100), 0) / 100)}
          </Dado>}
        </dl>
      </section>}
    </div>
  </>;
}

const Dado = ({ icone: Icone, rotulo, children }: { icone: LucideIcon; rotulo: string; children: React.ReactNode }) =>
  <div><dt><Icone size={16} {...ICONE} />{rotulo}</dt><dd>{children}</dd></div>;

/** O valor que importa agora: o faturado, a cotação escolhida, a menor cotação ou o orçado. */
function Valor({ pedido }: { pedido: PedidoDeCompra }) {
  const escolhida = pedido.cotacoes.find((c) => c.id === pedido.cotacaoSelecionadaId);
  const menor = [...pedido.cotacoes].sort((a, b) => Number(a.valorTotal) - Number(b.valorTotal))[0];
  const [rotulo, valor] = pedido.valorFaturado ? ["Valor faturado", pedido.valorFaturado]
    : escolhida ? ["Cotação escolhida", escolhida.valorTotal]
      : menor ? ["Menor cotação", menor.valorTotal]
        : ["Valor orçado", pedido.valorOrcado];
  const compara = !pedido.escopoCompra && rotulo !== "Valor orçado" ? comparacaoComOrcado(pedido.valorOrcado, valor) : null;
  const orcado = Number(pedido.valorOrcado ?? 0);
  return <section className={`${estilos.cartao} ${estilos.valor}`} aria-label={rotulo!}>
    <div><p>{rotulo}</p><strong>{dinheiro(valor)}</strong></div>
    {compara && orcado > 0 ? <p className={estilos.legenda}>
      <span>Orçado: {dinheiro(pedido.valorOrcado)}</span>
      {Number(valor) === orcado ? <strong data-tom="ok">No orçado</strong> : <strong data-tom={compara.abaixo ? "ok" : "acima"}>{compara.diferenca} {compara.abaixo ? "abaixo" : "acima"}</strong>}
    </p> : null}
  </section>;
}

function Cotacoes({ pedido, ocupado, aoNova, aoEscolher, aoEnviar }: { pedido: PedidoDeCompra; ocupado: boolean; aoNova: () => void; aoEscolher: (id: string) => void; aoEnviar: () => void }) {
  const [anexo, setAnexo] = useState<ArquivoDeCompra | null>(null);
  const podeEscolher = pedido.acoesPermitidas.includes("selecionar_cotacao");
  const podeEnviar = pedido.acoesPermitidas.includes("enviar_para_aprovacao");
  const { menorTotal, menorPrazo } = destaquesDasCotacoes(pedido.cotacoes);
  const total = pedido.cotacoes.length;
  const vazio = pedido.origemAtendimento === "estoque" ? "Atendido pelo estoque, sem cotações."
    : pedido.etapa === "pedido_gerado" || pedido.etapa === "analise_estoque" ? "As cotações começam depois da análise de estoque." : "Nenhuma cotação registrada.";
  return <>
    <RestanteDaCompra pedido={pedido} />
    <div className={estilos.topoDasCotacoes}>
      <div><h3>{total} {total === 1 ? "cotação" : "cotações"}</h3><p>{pedido.valorOrcado ? `Orçado: ${dinheiro(pedido.valorOrcado)}` : "Sem valor orçado"}</p></div>
      {pedido.podeRegistrarCotacao || podeEnviar ? <div className={estilos.acoesDoTopoDasCotacoes} role="group" aria-label="Ações das cotações">
        {pedido.podeRegistrarCotacao ? <button type="button" className={m.secundario} disabled={ocupado} onClick={aoNova}><Plus size={16} {...ICONE} />Adicionar cotação</button> : null}
        {podeEnviar ? <button type="button" className={m.primario} disabled={ocupado || !pedido.cotacaoSelecionadaId} title={pedido.cotacaoSelecionadaId ? undefined : "Escolha uma cotação antes"} onClick={aoEnviar}><ArrowRight size={16} {...ICONE} />Enviar para aprovação</button> : null}
      </div> : null}
    </div>
    {total === 0 ? <div className={estilos.vazio} role="status"><span aria-hidden="true"><Banknote size={20} {...ICONE} /></span><strong>{vazio}</strong></div> : <ul className={estilos.cotacoes}>
      {pedido.cotacoes.map((c) => {
        const escolhida = c.id === pedido.cotacaoSelecionadaId;
        const compara = pedido.escopoCompra ? null : comparacaoComOrcado(pedido.valorOrcado, c.valorTotal);
        const temMenorPreco = menorTotal.has(c.id);
        const temMenorPrazo = menorPrazo.has(c.id);
        return <li key={c.id} className={estilos.cotacao} data-escolhida={escolhida ? "true" : undefined} aria-label={`Cotação de ${c.fornecedor.nome}${escolhida ? ", escolhida" : ""}`}>
          {temMenorPreco || temMenorPrazo ? <div className={estilos.selosTopo}>
            {temMenorPreco ? <span className={estilos.selo} data-tom="ok"><Trophy size={12} {...ICONE} />Menor preço</span> : null}
            {temMenorPrazo ? <span className={estilos.selo}><Clock size={12} {...ICONE} />Mais rápida</span> : null}
          </div> : null}
          <div className={estilos.fornecedor}><i aria-hidden="true"><Building2 size={18} {...ICONE} /></i><div><h4 title={c.fornecedor.nome}>{c.fornecedor.nome}</h4>{!c.fornecedor.ativo ? <small>Fornecedor inativo</small> : null}</div></div>
          <strong className={estilos.total}>{dinheiro(c.valorTotal)}</strong>
          <div className={estilos.selos}>
            {compara && Number(c.valorTotal) !== Number(pedido.valorOrcado) ? <span className={estilos.selo} data-tom={compara.abaixo ? "ok" : "acima"}>{compara.diferenca} {compara.abaixo ? "abaixo" : "acima"} do orçado</span> : null}
          </div>
          <dl>
            <div><dt>Material</dt><dd>{dinheiro(c.valor)}</dd></div>
            <div><dt>Frete</dt><dd>{c.valorFrete && Number(c.valorFrete) > 0 ? dinheiro(c.valorFrete) : "Grátis"}</dd></div>
            <div><dt>Entrega</dt><dd>{c.prazoEntregaDias ? `${c.prazoEntregaDias} dias úteis` : "Não informada"}</dd></div>
            <div><dt>Pagamento</dt><dd title={c.condicoesPagamento ?? undefined}>{c.condicoesPagamento ?? "Não informado"}</dd></div>
          </dl>
          <div className={estilos.acoesDaCotacao}>
            <button type="button" className={estilos.anexoDaCotacao} aria-label={`Ver anexo ${c.arquivo.nome}`} title={c.arquivo.nome} onClick={() => setAnexo(c.arquivo)}>
              <Paperclip size={16} {...ICONE} /> Ver anexo
            </button>
            {escolhida ? <span className={estilos.escolhida}><Check size={16} {...ICONE} />Escolhida</span>
              : podeEscolher ? <button type="button" className={m.secundario} disabled={ocupado} onClick={() => aoEscolher(c.id)}>Escolher</button> : null}
          </div>
        </li>;
      })}
    </ul>}
    {anexo ? <JanelaDoAnexoDaCotacao arquivo={anexo} aoFechar={() => setAnexo(null)} /> : null}
  </>;
}

function JanelaDoAnexoDaCotacao({ arquivo, aoFechar }: { arquivo: ArquivoDeCompra; aoFechar: () => void }) {
  const [erroDaImagem, setErroDaImagem] = useState(false);
  const url = urlDoArquivo(arquivo.url);
  const pdf = arquivo.tipo === "application/pdf" || (arquivo.tipo === "application/octet-stream" && /\.pdf$/i.test(arquivo.nome));
  const imagem = arquivo.tipo === "image/jpeg" || arquivo.tipo === "image/png";

  return <ModalPadrao titulo="Anexo da cotação" subtitulo={arquivo.nome} icone={FileText} larguraDoModal={760} aoFechar={aoFechar}
    rodape={<a className={m.secundario} href={url} download={arquivo.nome}><Download size={16} {...ICONE} />Baixar anexo</a>}>
    {pdf ? <PdfPreview url={url} nome={arquivo.nome} />
      : imagem && !erroDaImagem ? <img className={estilos.imagemDaCotacao} src={url} alt={arquivo.nome} onError={() => setErroDaImagem(true)} />
        : erroDaImagem ? <p role="alert">Não foi possível visualizar a imagem. Baixe o anexo para abri-lo.</p>
          : <p>Este formato está disponível para download.</p>}
  </ModalPadrao>;
}
