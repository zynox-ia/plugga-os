"use client";

import type { AnexoDoLancamento, Lancamento, TipoDeAnexo } from "@plugga/shared";
import { Download, FileText, Paperclip, Upload } from "lucide-react";
import { useEffect, useRef, useState, type DragEvent } from "react";

import { urlDoArquivo } from "../../../lib/compras";
import { problemaDoAnexo } from "../../../lib/ficha-do-lancamento";
import { anexoInicial, anexoNovo, arquivosAtuais, metaDoAnexo, nomeDoAnexo, ordenarAnexos, podeSubstituirAnexo, subtituloDosAnexos } from "../../../lib/janelas-do-lancamento";
import { estilosDoModal as m, ModalPadrao } from "../../clientes/base/modal-padrao";
import { PreviaDoDocumento } from "../../clientes/ficha/documentos-previa";
import estilos from "./anexos-do-lancamento-janela.module.css";

const TIPOS_COM_PREVIA = ["application/pdf", "image/jpeg", "image/png"];

/**
 * Anexos do lançamento (Figma 02E, desktop 378:312443 e celular 378:306305): a prévia real do arquivo escolhido à esquerda (a primeira página
 * do PDF ou a imagem), a lista de arquivos à direita (os atuais primeiro, depois as versões substituídas), "Adicionar arquivo" (um documento
 * novo), "Substituir" (novo arquivo do mesmo tipo do escolhido: o anterior vira versão anterior, nada se apaga) e "Baixar".
 * `aoEnviar` grava (pela página que cuida do lançamento) e devolve o problema em texto, ou nulo; o lançamento atualizado volta em `lancamento`.
 */
export function AnexosDoLancamentoJanela({ lancamento, titulo, aoEnviar, aoFechar }: {
  lancamento: Pick<Lancamento, "id" | "arquivos" | "cancelado">;
  /** O nome do lançamento no subtítulo ("Cabos e conectores"). */
  titulo: string;
  aoEnviar: (tipo: TipoDeAnexo, arquivo: File) => Promise<string | null>;
  aoFechar: () => void;
}) {
  const arquivos = ordenarAnexos(lancamento.arquivos);
  const [selecionado, setSelecionado] = useState<string | null>(() => anexoInicial(lancamento.arquivos));
  const [enviando, setEnviando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const [sobre, setSobre] = useState(false);
  const entradaDeNovo = useRef<HTMLInputElement>(null);
  const entradaDeSubstituto = useRef<HTMLInputElement>(null);
  const anteriores = useRef<readonly AnexoDoLancamento[]>(lancamento.arquivos);

  // Chegou um anexo novo (o enviado agora): ele abre na prévia. Se o escolhido sumiu da lista, volta ao primeiro.
  useEffect(() => {
    const novo = anexoNovo(anteriores.current, lancamento.arquivos);
    anteriores.current = lancamento.arquivos;
    if (novo) setSelecionado(novo);
    else setSelecionado((atual) => (atual && lancamento.arquivos.some((a) => a.id === atual) ? atual : anexoInicial(lancamento.arquivos)));
  }, [lancamento.arquivos]);

  const escolhido = arquivos.find((a) => a.id === selecionado) ?? null;
  const podeAnexar = !lancamento.cancelado;
  const podeSubstituir = escolhido ? podeSubstituirAnexo(escolhido, lancamento.cancelado) : false;

  async function enviar(tipo: TipoDeAnexo, arquivo: File | undefined) {
    if (!arquivo || enviando) return;
    const problema = problemaDoAnexo(arquivo);
    if (problema) { setErro(`${problema.charAt(0).toLocaleUpperCase("pt-BR")}${problema.slice(1)}`); return; }
    setEnviando(true); setErro(null);
    const falha = await aoEnviar(tipo, arquivo);
    setEnviando(false);
    if (falha) setErro(falha);
  }

  const soltar = (e: DragEvent) => { e.preventDefault(); setSobre(false); if (podeAnexar) void enviar("documento", e.dataTransfer.files[0]); };

  return <ModalPadrao titulo="Anexos" subtitulo={subtituloDosAnexos(titulo, arquivosAtuais(lancamento.arquivos))} icone={Paperclip} larguraDoModal={720} larguraNoMobile={358} aoFechar={aoFechar} saidaAnimada={false}
    rodape={<div className={estilos.rodape}>
      <button type="button" className={m.secundario} disabled={!podeSubstituir || enviando} onClick={() => entradaDeSubstituto.current?.click()}
        title={escolhido && !podeSubstituir ? (lancamento.cancelado ? "Lançamento cancelado" : escolhido.substituido ? "Esta é uma versão anterior" : "Este tipo de anexo não se substitui: adicione um arquivo novo") : undefined}>
        <Upload size={16} strokeWidth={1.4} absoluteStrokeWidth aria-hidden="true" />Substituir
      </button>
      {escolhido
        ? <a className={`${m.primario} ${estilos.baixar}`} href={urlDoArquivo(escolhido.url)} download={escolhido.nome} target="_blank" rel="noopener noreferrer"><Download size={16} strokeWidth={1.4} absoluteStrokeWidth aria-hidden="true" />Baixar</a>
        : <button type="button" className={m.primario} disabled><Download size={16} strokeWidth={1.4} absoluteStrokeWidth aria-hidden="true" />Baixar</button>}
    </div>}>
    <div className={estilos.conteudo}>
      <div className={estilos.previa} aria-live="polite">
        {escolhido
          ? <PreviaDoDocumento key={escolhido.id} url={urlDoArquivo(escolhido.url)} mime={escolhido.mime} nome={escolhido.nome} podeVisualizar={TIPOS_COM_PREVIA.includes(escolhido.mime)} />
          : <div className={estilos.semArquivo}><FileText size={28} strokeWidth={1.3} absoluteStrokeWidth aria-hidden="true" /><p>Nenhum arquivo ainda. Adicione o boleto, o orçamento ou o comprovante.</p></div>}
      </div>

      <div className={estilos.arquivos}>
        {arquivos.length ? <ul className={estilos.lista} aria-label="Arquivos do lançamento">
          {arquivos.map((a) => <li key={a.id}>
            <button type="button" className={estilos.arquivo} aria-pressed={a.id === selecionado} data-versao={a.substituido ? "anterior" : undefined} onClick={() => { setSelecionado(a.id); setErro(null); }}>
              <span className={estilos.icone} aria-hidden="true"><FileText size={16} strokeWidth={1.3} absoluteStrokeWidth /></span>
              <span className={estilos.texto}><strong>{nomeDoAnexo(a)}</strong><small>{metaDoAnexo(a)}</small></span>
            </button>
          </li>)}
        </ul> : null}

        {podeAnexar ? <>
          <input ref={entradaDeNovo} type="file" hidden accept="application/pdf,image/jpeg,image/png" aria-label="Adicionar arquivo" onChange={(e) => { void enviar("documento", e.target.files?.[0]); e.target.value = ""; }} />
          <button type="button" className={estilos.adicionar} data-sobre={sobre ? "true" : undefined} disabled={enviando} onClick={() => entradaDeNovo.current?.click()}
            onDragOver={(e) => { e.preventDefault(); e.dataTransfer.dropEffect = "copy"; }} onDragEnter={(e) => { e.preventDefault(); setSobre(true); }}
            onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setSobre(false); }} onDrop={soltar}>
            <span className={estilos.icone} aria-hidden="true"><Upload size={16} strokeWidth={1.3} absoluteStrokeWidth /></span>
            <span className={estilos.texto}><strong>{enviando ? "Enviando…" : "Adicionar arquivo"}</strong><small>PDF, JPG ou PNG até 25 MB</small></span>
          </button>
          <input ref={entradaDeSubstituto} type="file" hidden accept="application/pdf,image/jpeg,image/png" aria-label="Arquivo que substitui o escolhido"
            onChange={(e) => { if (escolhido) void enviar(escolhido.tipo, e.target.files?.[0]); e.target.value = ""; }} />
        </> : null}
        {erro ? <p className={`${m.erro} ${estilos.erro}`} role="alert">{erro}</p> : null}
      </div>
    </div>
  </ModalPadrao>;
}
