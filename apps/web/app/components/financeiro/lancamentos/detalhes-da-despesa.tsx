"use client";

import type { AcaoDoLancamento, Lancamento, TipoDeAnexo } from "@plugga/shared";
import { ArrowUp, Check, CreditCard, Flag, FolderOpen, MessageSquare, Paperclip, Pencil, Tag, Undo2, User, X } from "lucide-react";
import { useEffect, useState } from "react";

import { enviar } from "../../../lib/clientes";
import { dataEmManaus, valorEmReais } from "../../../lib/compras";
import { ROTULO_DA_FORMA } from "../../../lib/ficha-do-lancamento";
import { acaoDaRecusa, pedeMotivoNoBotaoVermelho, arquivosAtuais, bancoDoLancamento, botoesDaDespesa, faixaDoVencimento, seloDaDespesa, subtitulosDaDespesa, tituloDaDespesa } from "../../../lib/janelas-do-lancamento";
import { logoDaConta } from "../../../lib/logo-do-banco";
import { estilosDoModal as m } from "../../clientes/base/modal-padrao";
import { FaixaDaJanela, JanelaDeTarefa, LinhaDeDados, ListaDeDados } from "../tarefas/janela-de-tarefa";
import type { BaixaDoComprovante } from "../../../lib/anexo-do-lancamento";
import { enviarAnexo } from "../anexos-do-lancamento";
import { AnexosDoLancamentoJanela } from "./anexos-do-lancamento-janela";
import { AprovarDespesa } from "./aprovar-despesa";
import estilos from "./detalhes-da-despesa.module.css";
import { EditarLancamento } from "./editar-lancamento";
import { LogoDaConta } from "./logo-do-banco";
import { CancelarDespesaAprovada, RecusarDespesa } from "./recusar-despesa";
import { RegistrarPagamento } from "./registrar-pagamento";
import type { PropsDaJanelaDoLancamento } from "./tipos";
import { fraseDaRecusa } from "../../../lib/recusa-da-api";

type Janela = null | "anexos" | "aprovar" | "recusar" | "pagamento" | "editar" | "corrigir";

const AVISO_DA_ACAO: Partial<Record<AcaoDoLancamento["acao"], string>> = {
  aprovar: "Despesa aprovada: a conta está liberada para pagamento.",
  cancelar: "Despesa cancelada.",
  recusar: "Despesa recusada.",
  corrigir_valor: "Valor corrigido; o motivo ficou na linha do tempo.",
  registrar_pagamento: "Pagamento registrado com o comprovante.",
};

/**
 * Detalhes da despesa (Figma 02D, desktop 378:304007 e celular 378:304703): o resumo de uma conta a pagar, sem abas e sem histórico.
 * Os botões seguem o que a API permite a esta pessoa agora (`acoesPermitidas` e `podeEditar`); cada um abre a janela do Figma:
 * Aprovar (02F), Recusar (02H), Registrar pagamento (02G), os Anexos pelo clipe (02E) e o Editar (a janela do Novo lançamento já preenchida).
 */
export function DetalhesDaDespesa({ lancamento: inicial, opcoes, gerente, aoFechar, aoAtualizar }: PropsDaJanelaDoLancamento) {
  const [l, setL] = useState<Lancamento>(inicial);
  const [janela, setJanela] = useState<Janela>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);

  // O servidor recarrega o lançamento depois de cada ação (a página dá refresh): a versão mais nova vence.
  useEffect(() => { setL((atual) => (inicial.updatedAt > atual.updatedAt ? inicial : atual)); }, [inicial]);

  function atualizado(novo: Lancamento, mensagem: string | null) {
    setL(novo); setErro(null); setAviso(mensagem); aoAtualizar();
  }

  async function recarregar(): Promise<boolean> {
    const r = await enviar<Lancamento>(`/api/financeiro/lancamentos/${l.id}`, "GET");
    if (!r.ok) return false;
    setL(r.dados);
    return r.dados.etapa !== l.etapa || r.dados.cancelado !== l.cancelado;
  }

  /** Uma ação do lançamento. Devolve o problema em texto (a janela que a pediu o mostra) ou nulo quando deu certo. */
  async function executar(acao: AcaoDoLancamento): Promise<string | null> {
    const r = await enviar<Lancamento>(`/api/financeiro/lancamentos/${l.id}/acoes`, "POST", acao);
    if (r.ok) { atualizado(r.dados, AVISO_DA_ACAO[acao.acao] ?? null); return null; }
    const motivo = Object.values(r.erro.porCampo)[0] ?? r.erro.mensagem;
    if (r.erro.codigo === "CONFLITO_ESTADO") {
      // Alguém mexeu no lançamento com a janela aberta: ela se atualiza e diz.
      const mudou = await recarregar();
      return mudou ? `${motivo} O lançamento mudou enquanto a janela estava aberta: ela foi atualizada.` : motivo;
    }
    return fraseDaRecusa(r.erro);
  }

  /** Anexa e mantém tudo aberto; o lançamento novo vem na resposta. */
  async function anexar(tipo: TipoDeAnexo, arquivo: File, baixa?: BaixaDoComprovante): Promise<string | null> {
    const r = await enviarAnexo(l.id, tipo, arquivo, baixa);
    if (!r.ok) {
      if (r.erro.codigo === "CONFLITO_ESTADO") await recarregar();
      return Object.values(r.erro.porCampo)[0] ?? r.erro.mensagem;
    }
    const substituiu = l.arquivos.some((a) => a.tipo === tipo && tipo !== "documento" && !a.substituido);
    atualizado(r.dados, tipo === "comprovante" ? "Comprovante anexado." : substituiu ? "Arquivo substituído: o anterior ficou como versão anterior." : "Arquivo anexado.");
    return null;
  }

  const botoes = botoesDaDespesa(l, opcoes !== null);
  const selo = seloDaDespesa(l);
  const faixa = faixaDoVencimento(l);
  const subtitulos = subtitulosDaDespesa(l);
  const pagamento = bancoDoLancamento(l, opcoes);
  const cancelamento = l.marcos.cancelado;
  const anexos = arquivosAtuais(l.arquivos);
  const temAcao = botoes.recusar !== null || botoes.editar || botoes.aprovar || botoes.pagar || botoes.corrigirValor;

  return <>
    <JanelaDeTarefa titulo={tituloDaDespesa(l)} subtitulo={subtitulos.desktop} subtituloNoCelular={subtitulos.celular} icone={ArrowUp} iconeEmPerigo largura={640} variante="detalhes"
      selo={{ rotulo: selo.rotulo, tom: selo.tom }} aoFechar={aoFechar}
      corpo={<>
        {erro ? <div className={`${m.aviso} ${m.avisoErro}`} role="alert"><span>{erro}</span></div> : null}
        <p className="sr-only" role="status">{aviso}</p>
        <FaixaDaJanela rotulo="Valor" destaque={valorEmReais(l.valor)}
          lado={<><strong>{faixa.destaque}</strong><small><span className={estilos.pontoDoCelular} aria-hidden="true">· </span>{faixa.apoio}</small></>} />
        <ListaDeDados>
          <LinhaDeDados icone={Tag} rotulo="Categoria">{l.categoria ? l.categoria.nome : <span className={estilos.vazio}>Sem categoria</span>}</LinhaDeDados>
          {l.projeto ? <LinhaDeDados icone={FolderOpen} rotulo="Centro de custo">{l.projeto.nome}</LinhaDeDados> : null}
          <LinhaDeDados icone={CreditCard} rotulo="Pagamento">
            {l.forma || pagamento
              ? <span className={estilos.pagamento}>
                {l.forma ? <span>{ROTULO_DA_FORMA[l.forma]}</span> : null}
                {pagamento ? <><LogoDaConta conta={pagamento.conta} tamanho={20} /><span className={estilos.banco} data-com-logo={logoDaConta(pagamento.conta) ? "true" : undefined}>{pagamento.nome}</span></> : null}
              </span>
              : <span className={estilos.vazio}>Não informado</span>}
          </LinhaDeDados>
          <LinhaDeDados icone={User} rotulo="Responsável">{l.responsavel ? l.responsavel.nome : <span className={estilos.vazio}>Sem responsável</span>}</LinhaDeDados>
          {l.observacao ? <LinhaDeDados icone={MessageSquare} rotulo="Observação" normal>{l.observacao}</LinhaDeDados> : null}
          {l.linhaDoTempo.filter((evento) => evento.tipo === "pagamento_estornado" || (evento.tipo === "pago" && !l.marcos.pago)).map((evento, i) =>
            <LinhaDeDados key={`${evento.em}-${i}`} icone={evento.tipo === "pago" ? CreditCard : Undo2} rotulo={evento.tipo === "pago" ? "Pagamento anterior" : "Estorno"} normal>
              <span className={estilos.motivo}>{evento.resumo}{evento.texto && ` · ${evento.texto}`}
                <small>{evento.por ? `Por ${evento.por.nome} · ` : ""}{dataEmManaus(evento.em)}</small>
              </span>
            </LinhaDeDados>)}
          {cancelamento ? <LinhaDeDados icone={Flag} rotulo="Motivo">
            <span className={estilos.motivo}>{cancelamento.motivo}<small>{cancelamento.por ? `Por ${cancelamento.por.nome} · ` : ""}{dataEmManaus(cancelamento.em)}</small></span>
          </LinhaDeDados> : null}
        </ListaDeDados>
      </>}
      rodape={<div className={estilos.rodape}>
        <button type="button" className={estilos.clipe} onClick={() => { setErro(null); setJanela("anexos"); }} aria-label={`Anexos: ${anexos}`}>
          <Paperclip size={18} strokeWidth={1.5} absoluteStrokeWidth aria-hidden="true" />{anexos > 0 ? <span>{anexos}</span> : null}
        </button>
        {temAcao ? <div className={estilos.acoes}>
          {botoes.recusar ? <button type="button" className={estilos.recusar} aria-label={botoes.recusar.rotulo} onClick={() => { setErro(null); setJanela("recusar"); }}>
            <span className={estilos.recusarTexto}>{botoes.recusar.rotulo}</span><X className={estilos.recusarIcone} size={18} strokeWidth={1.5} absoluteStrokeWidth aria-hidden="true" />
          </button> : null}
          {botoes.corrigirValor ? <button type="button" className={`${m.secundario} ${estilos.secundario}`} onClick={() => { setErro(null); setJanela("corrigir"); }}>
            <Pencil size={16} strokeWidth={1.4} absoluteStrokeWidth aria-hidden="true" />Editar
          </button> : null}
          {botoes.editar ? <button type="button" className={`${m.secundario} ${estilos.secundario}`} onClick={() => { setErro(null); setJanela("editar"); }}>
            <Pencil size={16} strokeWidth={1.4} absoluteStrokeWidth aria-hidden="true" />Editar
          </button> : null}
          {botoes.aprovar ? <button type="button" className={`${m.primario} ${estilos.principal}`} onClick={() => { setErro(null); setJanela("aprovar"); }}>
            <Check size={16} strokeWidth={1.4} absoluteStrokeWidth aria-hidden="true" />Aprovar
          </button> : null}
          {botoes.pagar ? <button type="button" className={`${m.primario} ${estilos.principal}`} onClick={() => { setErro(null); setJanela("pagamento"); }}>
            <Check size={16} strokeWidth={1.4} absoluteStrokeWidth aria-hidden="true" />Registrar pagamento
          </button> : null}
        </div> : <button type="button" className={`${m.secundario} ${estilos.fechar}`} onClick={aoFechar}>Fechar</button>}
      </div>} />

    {janela === "anexos" ? <AnexosDoLancamentoJanela lancamento={l} titulo={tituloDaDespesa(l)} aoEnviar={anexar} aoFechar={() => setJanela(null)} /> : null}
    {janela === "aprovar" ? <AprovarDespesa lancamento={l} aoAprovar={async () => { const falha = await executar({ acao: "aprovar" }); if (!falha) setJanela(null); return falha; }} aoVoltar={() => setJanela(null)} /> : null}
    {janela === "recusar" && !pedeMotivoNoBotaoVermelho(l.etapa) ? <CancelarDespesaAprovada dePedido={l.origem.tipo === "pedido_de_compra"}
      aoCancelar={async (acao) => { const falha = await executar(acao); if (!falha) setJanela(null); return falha; }} aoVoltar={() => setJanela(null)} /> : null}
    {janela === "recusar" && pedeMotivoNoBotaoVermelho(l.etapa) ? <RecusarDespesa motivosJaUsados={opcoes?.motivosDeRecusa ?? []}
      aoRecusar={async (motivo) => { const falha = await executar(acaoDaRecusa(motivo)); if (!falha) setJanela(null); return falha; }} aoVoltar={() => setJanela(null)} /> : null}
    {janela === "pagamento" ? <RegistrarPagamento lancamento={l} opcoes={opcoes} aoAnexar={anexar} aoExecutar={executar} aoPago={() => setJanela(null)} aoCancelar={() => setJanela(null)} /> : null}
    {(janela === "editar" || janela === "corrigir") && opcoes ? <EditarLancamento lancamento={l} opcoes={opcoes} gerente={gerente} somenteValor={janela === "corrigir"} aoGravouParte={(novo) => atualizado(novo, null)} aoCancelar={() => setJanela(null)}
      aoSalvo={(novo) => { setJanela(null); atualizado(novo, janela === "corrigir" ? AVISO_DA_ACAO.corrigir_valor ?? null : "Despesa atualizada."); }} /> : null}
  </>;
}
