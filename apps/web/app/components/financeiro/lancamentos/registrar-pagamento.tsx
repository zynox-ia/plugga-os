"use client";

import * as PopoverPrimitive from "@radix-ui/react-popover";
import type { ContaCorrente, FormaDoLancamento, Lancamento, OpcoesDoFinanceiro, TipoDeAnexo } from "@plugga/shared";
import { Calendar, Check, CircleCheck, CreditCard, Info, Upload, X, ChevronDown } from "lucide-react";
import { useId, useRef, useState, type DragEvent } from "react";

import { hojeEmManaus, ROTULO_DA_EMPRESA, tamanhoDoArquivo, valorEmReais } from "../../../lib/compras";
import { problemaDoAnexo, ROTULO_DA_FORMA } from "../../../lib/ficha-do-lancamento";
import { cartoesDeBanco, contasParaPagar, formasParaPagar, mensagemDaFalhaDoPagamento, nomeDoAnexo, situacaoDoPagamento, tituloDaDespesa, vencimentoNoApoio } from "../../../lib/janelas-do-lancamento";
import { bancoDaConta } from "../../../lib/logo-do-banco";
import { CampoDeSelecao, estilosDoModal as m, ModalPadrao } from "../../clientes/base/modal-padrao";
import { CampoDeData } from "../../ui/campo-de-data";
import { LogoDaConta } from "./logo-do-banco";
import estilos from "./registrar-pagamento.module.css";

const nomeCurtoDaEmpresa = (empresa: ContaCorrente["empresa"]) => (empresa === "waze" ? "Waze" : ROTULO_DA_EMPRESA[empresa]);

/** O que o pagamento mostra e usa do lançamento. */
type DoLancamento = Pick<Lancamento, "id" | "codigo" | "empresa" | "favorecido" | "descricao" | "valor" | "vencimento" | "prazo" | "forma" | "contaCorrente" | "comprovanteAtual">;

/**
 * Registrar pagamento (Figma 02G, desktop 378:309337 e celular 378:310033): a conta, o dia (padrão hoje em Manaus, nunca futuro), a forma, o banco
 * (cartões das contas correntes da empresa) e o comprovante, que é obrigatório. O botão só liga com o comprovante; o texto abaixo diz o que falta.
 * Grava em dois passos: o comprovante (anexo do tipo comprovante) e, em seguida, a ação `registrar_pagamento`. Se o segundo falhar, o arquivo
 * já está no lançamento e a janela diz isso (e não pede o arquivo de novo).
 * `aoAnexar` e `aoExecutar` gravam pela página que cuida do lançamento e devolvem o problema em texto, ou nulo.
 */
export function RegistrarPagamento({ lancamento: l, opcoes, aoAnexar, aoExecutar, aoPago, aoCancelar }: {
  lancamento: DoLancamento;
  opcoes: OpcoesDoFinanceiro | null;
  aoAnexar: (tipo: TipoDeAnexo, arquivo: File) => Promise<string | null>;
  aoExecutar: (acao: NonNullable<ReturnType<typeof situacaoDoPagamento>["corpo"]>) => Promise<string | null>;
  aoPago: () => void;
  aoCancelar: () => void;
}) {
  const id = useId();
  const hoje = hojeEmManaus();
  const contas = contasParaPagar(opcoes, l);
  const formas = formasParaPagar(opcoes);
  const [pagoEm, setPagoEm] = useState(hoje);
  const [forma, setForma] = useState<FormaDoLancamento | "">(l.forma && formas.includes(l.forma) ? l.forma : "");
  const [contaId, setContaId] = useState(() => (l.contaCorrente && contas.some((c) => c.id === l.contaCorrente!.id) ? l.contaCorrente.id : contas.length === 1 ? contas[0]!.id : ""));
  const [arquivo, setArquivo] = useState<File | null>(null);
  const [enviando, setEnviando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const [erroDoArquivo, setErroDoArquivo] = useState<string | null>(null);
  const [tentou, setTentou] = useState(false);

  const situacao = situacaoDoPagamento({ forma, contaCorrenteId: contaId, pagoEm, temComprovante: arquivo !== null || l.comprovanteAtual !== null }, hoje);
  const cartoes = cartoesDeBanco(contas, contaId);

  async function registrar() {
    if (enviando) return;
    setTentou(true); setErro(null);
    const { corpo } = situacao;
    if (!corpo) return;
    const problema = arquivo ? problemaDoAnexo(arquivo) : null;
    if (problema) { setErroDoArquivo(`${problema.charAt(0).toLocaleUpperCase("pt-BR")}${problema.slice(1)}`); return; }
    setEnviando(true);
    let anexou = false;
    if (arquivo) {
      const falha = await aoAnexar("comprovante", arquivo);
      if (falha) { setEnviando(false); setErro(falha); return; }
      anexou = true;
      setArquivo(null);
    }
    const falha = await aoExecutar(corpo);
    setEnviando(false);
    if (falha) { setErro(mensagemDaFalhaDoPagamento(anexou, falha)); return; }
    aoPago();
  }

  const mostra = (campo: string) => (tentou ? situacao.porCampo[campo] ?? null : null);
  const semOpcoes = opcoes === null;

  return <ModalPadrao titulo="Registrar pagamento" subtitulo={`${l.codigo} · Despesa da ${ROTULO_DA_EMPRESA[l.empresa]}`} icone={CircleCheck} larguraDoModal={608} larguraNoMobile={358} aoFechar={aoCancelar} saidaAnimada={false}
    onSubmit={(e) => { e.preventDefault(); void registrar(); }}
    rodape={<>
      <button type="button" className={m.texto} onClick={aoCancelar} disabled={enviando}>Cancelar</button>
      <button type="submit" className={m.primario} disabled={!situacao.podeEnviar || enviando || semOpcoes} aria-describedby={situacao.ajuda ? `${id}-ajuda` : undefined}>
        <Check size={16} strokeWidth={1.4} absoluteStrokeWidth aria-hidden="true" />
        <span className={estilos.soDesktop}>{enviando ? "Registrando…" : "Registrar pagamento"}</span><span className={estilos.soCelular}>{enviando ? "Registrando…" : "Registrar"}</span>
      </button>
    </>}>
    <div className={estilos.conteudo}>
      {semOpcoes ? <div className={`${m.aviso} ${m.avisoErro}`} role="alert"><span>Não foi possível ler as contas correntes. Recarregue a página para registrar o pagamento.</span></div> : null}
      {erro ? <div className={`${m.aviso} ${m.avisoErro}`} role="alert"><span>{erro}</span></div> : null}

      <div className={estilos.conta}>
        <div className={estilos.contaTexto}><strong>{tituloDaDespesa(l)}</strong><span>{l.favorecido.nome} · {vencimentoNoApoio(l)}</span></div>
        <p className={estilos.contaValor}><span className="sr-only">Valor: </span>{valorEmReais(l.valor)}</p>
      </div>

      <div className={estilos.dataEForma}>
        <div className={m.campo}>
          <label htmlFor={`${id}-data`}>Pago em</label>
          <div className={m.caixa} data-erro={mostra("pagoEm") ? "true" : undefined}>
            <span className={m.caixaIcone} aria-hidden="true"><Calendar size={20} strokeWidth={1.3} absoluteStrokeWidth /></span>
            <CampoDeData id={`${id}-data`} rotulo="Pago em" valor={pagoEm} max={hoje} aoMudar={(dia) => setPagoEm(dia)} semCaixa classeDaEntrada={m.entrada} mostrarErro={false} desabilitado={enviando} />
          </div>
          {mostra("pagoEm") ? <span className={m.erro} role="alert">{mostra("pagoEm")}</span> : null}
        </div>
        <CampoDeSelecao id={`${id}-forma`} rotulo="Forma de pagamento" icone={CreditCard} opcoes={formas.map((f) => ({ value: f, label: ROTULO_DA_FORMA[f], icone: CreditCard }))} valor={forma} placeholder="Selecione"
          erro={mostra("forma")} desabilitado={enviando} aoMudar={(v) => setForma(v as FormaDoLancamento)} />
      </div>

      <div className={m.campo}>
        <span className={m.rotulo} id={`${id}-banco`}>Banco</span>
        {contas.length === 0 ? <p className={estilos.semContas}>{semOpcoes ? "As contas correntes não carregaram." : `Nenhuma conta corrente ativa para ${ROTULO_DA_EMPRESA[l.empresa]}. Cadastre uma nas Configurações do Financeiro.`}</p>
          : <div className={estilos.contas} role="radiogroup" aria-labelledby={`${id}-banco`}>
            {cartoes.visiveis.map((c) => <button key={c.id} type="button" role="radio" aria-checked={c.id === contaId} className={estilos.cartao} title={c.nome} disabled={enviando} onClick={() => setContaId(c.id)}>
              <LogoDaConta conta={c} /><span className={estilos.cartaoTexto}><strong>{c.nome}</strong><small>{nomeCurtoDaEmpresa(c.empresa)}</small></span>
            </button>)}
            {cartoes.outras.length ? <OutrasContas contas={cartoes.outras} aoEscolher={setContaId} desabilitado={enviando} /> : null}
          </div>}
        {mostra("contaCorrenteId") ? <span className={m.erro} role="alert">{mostra("contaCorrenteId")}</span> : null}
      </div>

      <AreaDoComprovante arquivo={arquivo} atual={l.comprovanteAtual} aoEscolher={(f) => { setArquivo(f); setErroDoArquivo(f ? null : erroDoArquivo); setErro(null); }} erro={erroDoArquivo ?? mostra("comprovante")} desabilitado={enviando} />

      {situacao.ajuda && !semOpcoes ? <p id={`${id}-ajuda`} className={estilos.ajuda} role="status"><Info size={14} strokeWidth={1.3} absoluteStrokeWidth aria-hidden="true" />{situacao.ajuda}</p> : null}
    </div>
  </ModalPadrao>;
}

/** O cartão "Outro · ver contas": as demais contas da empresa, numa lista. */
function OutrasContas({ contas, aoEscolher, desabilitado }: { contas: readonly ContaCorrente[]; aoEscolher: (id: string) => void; desabilitado: boolean }) {
  const [aberto, setAberto] = useState(false);
  const [dialogo, setDialogo] = useState<HTMLElement | null>(null);
  return <div ref={(el) => setDialogo(el?.closest("dialog") ?? null)} className={estilos.outro}>
    <PopoverPrimitive.Root open={aberto} onOpenChange={setAberto}>
      <PopoverPrimitive.Trigger asChild>
        <button type="button" className={estilos.cartao} aria-haspopup="listbox" disabled={desabilitado}>
          <LogoDaConta conta={{ nome: "" }} />
          <span className={estilos.cartaoTexto}><strong>Outro</strong><small>ver contas</small></span>
          <ChevronDown size={14} strokeWidth={1.3} absoluteStrokeWidth className={estilos.seta} aria-hidden="true" />
        </button>
      </PopoverPrimitive.Trigger>
      <PopoverPrimitive.Portal container={dialogo}>
        <PopoverPrimitive.Content className={estilos.painel} align="end" sideOffset={6} collisionPadding={8} aria-label="Outras contas correntes">
          <ul>{contas.map((c) => <li key={c.id}><button type="button" onClick={() => { aoEscolher(c.id); setAberto(false); }}>
            <LogoDaConta conta={c} /><span className={estilos.cartaoTexto}><strong>{c.nome}</strong><small>{bancoDaConta(c)} · {nomeCurtoDaEmpresa(c.empresa)}</small></span>
          </button></li>)}</ul>
        </PopoverPrimitive.Content>
      </PopoverPrimitive.Portal>
    </PopoverPrimitive.Root>
  </div>;
}

/** A área do comprovante (PDF, JPG ou PNG até 25 MB): arrastar ou clicar; com um comprovante já anexado, mostra o nome e deixa trocar. */
function AreaDoComprovante({ arquivo, atual, aoEscolher, erro, desabilitado }: {
  arquivo: File | null; atual: Lancamento["comprovanteAtual"]; aoEscolher: (f: File | null) => void; erro: string | null; desabilitado: boolean;
}) {
  const entrada = useRef<HTMLInputElement>(null);
  const [sobre, setSobre] = useState(false);
  const idDoErro = useId();
  const soltar = (e: DragEvent) => { e.preventDefault(); setSobre(false); const f = e.dataTransfer.files[0]; if (f && !desabilitado) aoEscolher(f); };
  const titulo = arquivo ? arquivo.name : atual ? nomeDoAnexo(atual) : null;
  const detalhe = arquivo ? `${tamanhoDoArquivo(arquivo.size)} · clique para trocar o arquivo` : atual ? `Comprovante já anexado · ${tamanhoDoArquivo(atual.tamanhoBytes)} · clique para trocar` : "Obrigatório · PDF, JPG ou PNG até 25 MB";
  return <div className={estilos.comprovante}>
    <input ref={entrada} type="file" hidden accept="application/pdf,image/jpeg,image/png" aria-label="Comprovante (obrigatório)" onChange={(e) => { const f = e.target.files?.[0]; if (f) aoEscolher(f); e.target.value = ""; }} />
    <div className={estilos.area} data-sobre={sobre ? "true" : undefined} data-erro={erro ? "true" : undefined}
      onDragOver={(e) => { e.preventDefault(); e.dataTransfer.dropEffect = "copy"; }} onDragEnter={(e) => { e.preventDefault(); setSobre(true); }}
      onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setSobre(false); }} onDrop={soltar}>
      <button type="button" className={estilos.areaBotao} disabled={desabilitado} onClick={() => entrada.current?.click()} aria-describedby={erro ? idDoErro : undefined}>
        <span className={estilos.areaIcone} aria-hidden="true"><Upload size={18} strokeWidth={1.5} absoluteStrokeWidth /></span>
        <span className={estilos.areaTexto}>
          <strong>{titulo ?? <><span className={estilos.soDesktop}>Arraste o comprovante ou clique para escolher</span><span className={estilos.soCelular}>Arraste ou escolha o comprovante</span></>}</strong>
          <small>{detalhe}</small>
        </span>
      </button>
      {arquivo ? <button type="button" className={estilos.areaTirar} aria-label="Tirar o comprovante escolhido" disabled={desabilitado} onClick={() => aoEscolher(null)}><X size={16} strokeWidth={1.3} absoluteStrokeWidth aria-hidden="true" /></button> : null}
    </div>
    {erro ? <span id={idDoErro} className={m.erro} role="alert">{erro}</span> : null}
  </div>;
}
