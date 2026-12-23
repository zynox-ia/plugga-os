"use client";

import type { ContaCorrente, FormaDoLancamento, Lancamento, OpcoesDoFinanceiro, TipoDeAnexo } from "@plugga/shared";
import { Calendar, Check, CircleCheck, CreditCard, Info } from "lucide-react";
import { useId, useState } from "react";

import type { BaixaDoComprovante } from "../../../lib/anexo-do-lancamento";
import { hojeEmManaus, ROTULO_DA_EMPRESA, tamanhoDoArquivo, valorEmReais } from "../../../lib/compras";
import { problemaDoAnexo, ROTULO_DA_FORMA } from "../../../lib/ficha-do-lancamento";
import { contasParaPagar, formasParaPagar, mensagemDaFalhaDoPagamento, nomeDoAnexo, situacaoDoPagamento, tituloDaDespesa, vencimentoNoApoio } from "../../../lib/janelas-do-lancamento";
import { CampoDeSelecao, estilosDoModal as m, ModalPadrao } from "../../clientes/base/modal-padrao";
import { CampoDeData } from "../../ui/campo-de-data";
import { AreaDeArquivo } from "./area-de-arquivo";
import { CartoesDeBanco } from "./cartoes-de-banco";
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
  aoAnexar: (tipo: TipoDeAnexo, arquivo: File, baixa?: BaixaDoComprovante) => Promise<string | null>;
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
      const falha = await aoAnexar("comprovante", arquivo, { paraBaixa: "pagamento" });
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
            <CampoDeData id={`${id}-data`} rotulo="Pago em" valor={pagoEm} max={hoje} entregaForaDoLimite aoMudar={(dia) => setPagoEm(dia)} semCaixa classeDaEntrada={m.entrada} mostrarErro={false} desabilitado={enviando} />
          </div>
          {mostra("pagoEm") ? <span className={m.erro} role="alert">{mostra("pagoEm")}</span> : null}
        </div>
        <CampoDeSelecao id={`${id}-forma`} rotulo="Forma de pagamento" icone={CreditCard} opcoes={formas.map((f) => ({ value: f, label: ROTULO_DA_FORMA[f], icone: CreditCard }))} valor={forma} placeholder="Selecione"
          erro={mostra("forma")} desabilitado={enviando} aoMudar={(v) => setForma(v as FormaDoLancamento)} />
      </div>

      <div className={m.campo}>
        {contas.length === 0 ? <p className={estilos.semContas}>{semOpcoes ? "As contas correntes não carregaram." : `Nenhuma conta corrente ativa para ${ROTULO_DA_EMPRESA[l.empresa]}. Cadastre uma nas Configurações do Financeiro.`}</p>
          : <CartoesDeBanco contas={contas} empresa={nomeCurtoDaEmpresa(l.empresa)} selecionada={contaId} aoEscolher={setContaId} desabilitado={enviando} />}
        {mostra("contaCorrenteId") ? <span className={m.erro} role="alert">{mostra("contaCorrenteId")}</span> : null}
      </div>

      <div className={estilos.comprovante}>
        <AreaDeArquivo arquivo={arquivo} atual={l.comprovanteAtual ? { titulo: nomeDoAnexo(l.comprovanteAtual), apoio: `Comprovante já anexado · ${tamanhoDoArquivo(l.comprovanteAtual.tamanhoBytes)} · clique para trocar` } : undefined}
          aoEscolher={(f) => { setArquivo(f); setErroDoArquivo(f ? null : erroDoArquivo); setErro(null); }} titulo="Arraste o comprovante ou clique para escolher" tituloNoCelular="Arraste ou escolha o comprovante"
          apoio="Obrigatório · PDF, JPG ou PNG até 25 MB" aceita="application/pdf,image/jpeg,image/png" rotulo="Comprovante (obrigatório)" erro={erroDoArquivo ?? mostra("comprovante") ?? undefined} desabilitado={enviando} />
      </div>

      {situacao.ajuda && !semOpcoes ? <p id={`${id}-ajuda`} className={estilos.ajuda} role="status"><Info size={14} strokeWidth={1.3} absoluteStrokeWidth aria-hidden="true" />{situacao.ajuda}</p> : null}
    </div>
  </ModalPadrao>;
}
