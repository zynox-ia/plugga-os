"use client";

import { Check, CreditCard, FileText } from "lucide-react";
import { useState, type FormEvent } from "react";

import { tamanhoDoArquivo, urlDoArquivo } from "../../../lib/compras";
import { problemaDoAnexo } from "../../../lib/ficha-do-lancamento";
import { boletoAtual, mensagemDaFalha, subtituloDoFormulario, TEXTO_DO_ARQUIVO } from "../../../lib/lancamentos-receita";
import { estilosDoModal as m, ModalPadrao } from "../../clientes/base/modal-padrao";
import { enviarAnexo, executarAcao, type PropsDaEtapaDaReceita } from "./acoes-da-receita";
import { AreaDeArquivo } from "./area-de-arquivo";
import { FaixaDoLancamento } from "./faixa-do-lancamento";
import estilos from "./janelas-da-receita.module.css";

/**
 * Anexar boleto (Figma 02K): o PDF (ou imagem) do boleto gerado no banco. "Salvar boleto" anexa o arquivo (tipo boleto) e, em seguida,
 * registra o boleto na cobrança (a API exige um boleto atual já anexado). Se o lançamento já tem boleto, ele aparece e dá para só confirmar
 * ou trocar por outro.
 */
export function AnexarBoleto({ lancamento: l, aoVoltar, aoConcluir, aoConflito }: PropsDaEtapaDaReceita) {
  const atual = boletoAtual(l);
  const [arquivo, setArquivo] = useState<File | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [falha, setFalha] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);

  async function salvar(evento: FormEvent<HTMLFormElement>) {
    evento.preventDefault();
    if (enviando) return;
    const problema = arquivo ? problemaDoAnexo(arquivo) : atual ? null : "anexe o PDF do boleto.";
    setErro(problema); setFalha(null);
    if (problema) return;
    setEnviando(true);
    let lancamento = l;
    if (arquivo) {
      const anexado = await enviarAnexo(l.id, "boleto", arquivo);
      if (!anexado.ok) { setEnviando(false); setErro(mensagemDaFalha(anexado.erro)); return; }
      lancamento = anexado.dados;
    }
    const r = await executarAcao(lancamento.id, { acao: "registrar_boleto" });
    setEnviando(false);
    if (r.ok) { aoConcluir(r.dados); return; }
    setFalha(mensagemDaFalha(r.erro));
    if (r.erro.codigo === "CONFLITO_ESTADO") aoConflito();
  }

  return <ModalPadrao titulo="Anexar boleto" subtitulo={subtituloDoFormulario(l)} icone={CreditCard} larguraDoModal={608} larguraNoMobile={358} aoFechar={aoVoltar} saidaAnimada={false}
    onSubmit={salvar} rodapeCheioNoMobile
    rodape={<>
      <button type="button" className={m.texto} onClick={aoVoltar}>Cancelar</button>
      <button type="submit" className={m.primario} disabled={enviando}><Check size={16} strokeWidth={1.4} absoluteStrokeWidth aria-hidden="true" />{enviando ? "Salvando…" : "Salvar boleto"}</button>
    </>}>
    <div className={estilos.conteudo}>
      {falha ? <div className={`${m.aviso} ${m.avisoErro}`} role="alert"><span>{falha}</span></div> : null}
      <FaixaDoLancamento lancamento={l} />
      {atual ? <div className={estilos.atual}>
        <a href={urlDoArquivo(atual.url)} target="_blank" rel="noopener noreferrer" aria-label={`Abrir o boleto ${atual.nomePadronizado ?? atual.nome}`}>
          <span className={estilos.arquivoIcone} aria-hidden="true"><FileText size={16} strokeWidth={1.3} absoluteStrokeWidth /></span>
          <span className={estilos.arquivoTexto}><strong>{atual.nomePadronizado ?? atual.nome}</strong><small>Boleto já anexado · {tamanhoDoArquivo(atual.tamanhoBytes)}</small></span>
        </a>
      </div> : null}
      <AreaDeArquivo variante="grande" arquivo={arquivo} aoEscolher={(f) => { setArquivo(f); setErro(null); }}
        titulo={atual ? "Arraste o novo boleto ou clique para trocar" : "Arraste o boleto ou clique para escolher"} tituloNoCelular={atual ? "Arraste ou escolha o novo boleto" : "Arraste ou escolha o boleto"}
        apoio={TEXTO_DO_ARQUIVO.boleto} aceita="application/pdf,image/jpeg,image/png" rotulo="Arquivo do boleto" erro={erro ?? undefined} desabilitado={enviando} />
    </div>
  </ModalPadrao>;
}
