"use client";

import { FileText } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import estilos from "./documentos-modais.module.css";

/** Prévia do documento no painel do modal: primeira página do PDF num canvas, imagem inteira ou, nos demais formatos, só o ícone. */
export function PreviaDoDocumento({ url, mime, nome, podeVisualizar }: { url: string; mime: string; nome: string; podeVisualizar: boolean }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const area = useRef<HTMLDivElement>(null);
  const [estado, setEstado] = useState<"carregando" | "pronta" | "erro">("carregando");

  useEffect(() => {
    if (!podeVisualizar || mime !== "application/pdf") return;
    const controle = new AbortController();
    let tarefa: { destroy: () => Promise<void> } | undefined;
    setEstado("carregando");
    void (async () => {
      try {
        const biblioteca = await import("pdfjs-dist");
        if (controle.signal.aborted) return;
        biblioteca.GlobalWorkerOptions.workerSrc = new URL("pdfjs-dist/build/pdf.worker.min.mjs", import.meta.url).toString();
        const resposta = await fetch(url, { signal: controle.signal });
        if (!resposta.ok) throw new Error("preview");
        const carregamento = biblioteca.getDocument({ data: new Uint8Array(await resposta.arrayBuffer()), isEvalSupported: false });
        tarefa = carregamento;
        const documento = await carregamento.promise;
        const pagina = await documento.getPage(1);
        const elemento = canvas.current;
        const caixa = area.current;
        if (controle.signal.aborted || !elemento || !caixa) return;
        const base = pagina.getViewport({ scale: 1 });
        const escala = Math.min(caixa.clientWidth / base.width, caixa.clientHeight / base.height);
        const viewport = pagina.getViewport({ scale: escala });
        const retina = window.devicePixelRatio || 1;
        elemento.width = viewport.width * retina;
        elemento.height = viewport.height * retina;
        elemento.style.width = `${viewport.width}px`;
        elemento.style.height = `${viewport.height}px`;
        const contexto = elemento.getContext("2d");
        if (!contexto) throw new Error("canvas");
        await pagina.render({ canvasContext: contexto, viewport, transform: retina === 1 ? undefined : [retina, 0, 0, retina, 0, 0] }).promise;
        if (!controle.signal.aborted) setEstado("pronta");
      } catch {
        if (!controle.signal.aborted) setEstado("erro");
      }
    })();
    return () => { controle.abort(); void tarefa?.destroy(); };
  }, [url, mime, podeVisualizar]);

  if (!podeVisualizar) return <div className={estilos.previa}><div className={estilos.semPrevia}><FileText size={28} strokeWidth={1.3} absoluteStrokeWidth aria-hidden="true" /><p>Prévia indisponível para este formato. Baixe o arquivo para abrir.</p></div></div>;
  if (mime !== "application/pdf") {
    return <div className={estilos.previa}><div className={estilos.paginaDaPrevia}>{estado === "erro"
      ? <div className={estilos.semPrevia} role="alert"><FileText size={28} strokeWidth={1.3} absoluteStrokeWidth aria-hidden="true" /><p>Não foi possível exibir a imagem.</p></div>
      : <img src={url} alt={nome} className={estilos.imagemDaPrevia} onError={() => setEstado("erro")} />}</div></div>;
  }
  return <div className={estilos.previa}><div ref={area} className={estilos.paginaDaPrevia} data-estado={estado}>
    {estado === "erro" ? <div className={estilos.semPrevia} role="alert"><FileText size={28} strokeWidth={1.3} absoluteStrokeWidth aria-hidden="true" /><p>Não foi possível exibir o PDF. Baixe o arquivo para abrir.</p></div> : <canvas ref={canvas} aria-label={`Prévia de ${nome}`} />}
  </div></div>;
}
