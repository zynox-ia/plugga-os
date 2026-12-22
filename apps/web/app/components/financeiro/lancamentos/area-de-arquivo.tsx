"use client";

import { FileText, Upload, X } from "lucide-react";
import { useId, useRef, useState, type DragEvent } from "react";

import { tamanhoDoArquivo } from "../../../lib/compras";
import { estilosDoModal as m } from "../../clientes/base/modal-padrao";
import estilos from "./area-de-arquivo.module.css";

/**
 * A área de arrastar ou clicar para escolher um arquivo das janelas de Lançamentos (Figma 02J, 02K, 02N e, na despesa, 02G).
 * `compacta` é a faixa de uma linha com o ícone ao lado (nota, comprovante); `grande` é a área centralizada (boleto).
 * Escolhido o arquivo, a área mostra o nome e o tamanho, e deixa trocar (clicando) ou tirar. A conferência de tipo e tamanho é de quem usa.
 */
export function AreaDeArquivo({ arquivo, atual, aoEscolher, titulo, tituloNoCelular, apoio, aceita, rotulo, variante = "compacta", erro, desabilitado = false }: {
  arquivo: File | null;
  /** Um arquivo que já está anexado (o comprovante do pagamento): sem arquivo novo, a área mostra o nome e o apoio dele e deixa trocar. */
  atual?: { titulo: string; apoio: string } | undefined;
  aoEscolher: (arquivo: File | null) => void;
  /** "Arraste a nota ou clique para escolher". */
  titulo: string;
  /** Quando o celular tem um texto mais curto ("Arraste ou escolha a nota"). */
  tituloNoCelular?: string;
  /** "Opcional · PDF até 25 MB ou XML até 2 MB". */
  apoio: string;
  /** O `accept` do seletor de arquivos. */
  aceita: string;
  /** O nome do seletor para quem usa leitor de tela ("Arquivo da nota"). */
  rotulo: string;
  variante?: "compacta" | "grande";
  erro?: string | undefined;
  desabilitado?: boolean;
}) {
  const entrada = useRef<HTMLInputElement>(null);
  const [sobre, setSobre] = useState(false);
  const idDoErro = useId();
  const soltar = (e: DragEvent) => {
    e.preventDefault();
    setSobre(false);
    const f = e.dataTransfer.files[0];
    if (f && !desabilitado) aoEscolher(f);
  };
  return <div className={estilos.raiz}>
    <input ref={entrada} type="file" hidden accept={aceita} aria-label={rotulo} disabled={desabilitado}
      onChange={(e) => { const f = e.target.files?.[0]; if (f) aoEscolher(f); e.target.value = ""; }} />
    <div className={`${estilos.area} ${variante === "grande" ? estilos.grande : ""}`} data-sobre={sobre ? "true" : undefined} data-erro={erro ? "true" : undefined}
      onDragOver={(e) => { e.preventDefault(); e.dataTransfer.dropEffect = "copy"; }} onDragEnter={(e) => { e.preventDefault(); setSobre(true); }}
      onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setSobre(false); }} onDrop={soltar}>
      <button type="button" className={estilos.botao} disabled={desabilitado} onClick={() => entrada.current?.click()} aria-describedby={erro ? idDoErro : undefined}>
        <span className={estilos.icone} aria-hidden="true">
          {arquivo && variante === "grande"
            ? <FileText size={24} strokeWidth={1.3} absoluteStrokeWidth />
            : <Upload size={variante === "grande" ? 24 : 18} strokeWidth={variante === "grande" ? 1.3 : 1.5} absoluteStrokeWidth />}
        </span>
        <span className={estilos.texto}>
          <strong>{arquivo ? arquivo.name : atual ? atual.titulo : tituloNoCelular
            ? <><span className={estilos.soDesktop}>{titulo}</span><span className={estilos.soCelular}>{tituloNoCelular}</span></>
            : titulo}</strong>
          <small>{arquivo ? `${tamanhoDoArquivo(arquivo.size)} · clique para trocar o arquivo` : atual ? atual.apoio : apoio}</small>
        </span>
      </button>
      {arquivo ? <button type="button" className={estilos.tirar} disabled={desabilitado} aria-label="Tirar o arquivo" onClick={() => aoEscolher(null)}><X size={16} strokeWidth={1.3} absoluteStrokeWidth aria-hidden="true" /></button> : null}
    </div>
    {erro ? <span id={idDoErro} className={m.erro} role="alert">{erro}</span> : null}
  </div>;
}
