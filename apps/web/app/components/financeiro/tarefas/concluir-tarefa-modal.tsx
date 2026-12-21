"use client";

import type { OcorrenciaDeTarefa } from "@plugga/shared";
import { Check, CircleCheck, MessageSquare, Upload, X } from "lucide-react";
import { useId, useRef, useState, type DragEvent, type FormEvent } from "react";

import { problemasDoConcluir } from "../../../lib/tarefas";
import { mensagemDeErro } from "../../../lib/tarefas-do-financeiro";
import { CampoDeTexto, estilosDoModal as m } from "../../clientes/base/modal-padrao";
import { concluirOcorrencia, problemaDaEvidencia } from "../../tarefas/envios";
import { JanelaDeTarefa } from "./janela-de-tarefa";
import estilos from "./concluir-tarefa-modal.module.css";

type Erros = { resultado?: string | undefined; evidencia?: string | undefined };

/** A área de soltar a evidência (PDF, JPG ou PNG até 25 MB); escolhido, mostra o nome e deixa tirar. */
function AreaDaEvidencia({ arquivo, obrigatoria, erro, desabilitada, aoEscolher }: { arquivo: File | null; obrigatoria: boolean; erro?: string | undefined; desabilitada: boolean; aoEscolher: (f: File | null) => void }) {
  const entrada = useRef<HTMLInputElement>(null);
  const [sobre, setSobre] = useState(false);
  const idDoErro = useId();
  const soltar = (e: DragEvent) => { e.preventDefault(); setSobre(false); const f = e.dataTransfer.files[0]; if (!desabilitada && f) aoEscolher(f); };
  return <div className={estilos.evidencia}>
    <span className={estilos.rotulo}>Evidência</span>
    <input ref={entrada} type="file" hidden accept="application/pdf,image/jpeg,image/png" aria-label={obrigatoria ? "Evidência (obrigatória)" : "Evidência"}
      onChange={(e) => { const f = e.target.files?.[0]; if (f) aoEscolher(f); e.target.value = ""; }} />
    <div className={estilos.area} data-sobre={sobre ? "true" : undefined} data-erro={erro ? "true" : undefined}
      onDragOver={(e) => { e.preventDefault(); e.dataTransfer.dropEffect = "copy"; }} onDragEnter={(e) => { e.preventDefault(); setSobre(true); }}
      onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setSobre(false); }} onDrop={soltar}>
      <button type="button" className={estilos.areaBotao} disabled={desabilitada} onClick={() => entrada.current?.click()} aria-describedby={erro ? idDoErro : undefined}>
        <span className={estilos.areaIcone} aria-hidden="true"><Upload size={16} strokeWidth={1.3} absoluteStrokeWidth /></span>
        <span className={estilos.areaTexto}>
          <strong><span className={estilos.soDesktop}>{arquivo ? arquivo.name : "Arraste o arquivo ou clique para escolher"}</span><span className={estilos.soCelular}>{arquivo ? arquivo.name : "Escolha o arquivo"}</span></strong>
          <small>{arquivo ? "Clique para trocar o arquivo" : "PDF, JPG ou PNG até 25 MB"}</small>
        </span>
        {obrigatoria && !arquivo ? <span className={estilos.etiqueta}>Obrigatória</span> : null}
      </button>
      {arquivo ? <button type="button" className={estilos.areaTirar} aria-label="Tirar a evidência" disabled={desabilitada} onClick={() => aoEscolher(null)}><X size={16} strokeWidth={1.3} absoluteStrokeWidth aria-hidden="true" /></button> : null}
    </div>
    {erro ? <span id={idDoErro} className={m.erro} role="alert">{erro}</span> : null}
  </div>;
}

/**
 * Concluir tarefa (Figma 01J, desktop 395:330042 e celular 395:332118): o checklist (já com o progresso salvo), o resultado, se a
 * tarefa pede, e a evidência. Só confere o que a tarefa exige; a API confere de novo.
 */
export function ConcluirTarefaModal({ ocorrencia: o, aoCancelar, aoConcluida }: {
  ocorrencia: OcorrenciaDeTarefa;
  aoCancelar: () => void;
  aoConcluida: (o: OcorrenciaDeTarefa) => void;
}) {
  const id = useId();
  const [marcados, setMarcados] = useState<number[]>(() => o.checklistFeito.filter((i) => i < o.instrucoes.length));
  const [resultado, setResultado] = useState("");
  const [evidencia, setEvidencia] = useState<File | null>(null);
  const [erros, setErros] = useState<Erros>({});
  const [falha, setFalha] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);

  const alternar = (i: number, marcado: boolean) => setMarcados((xs) => (marcado ? [...xs, i].sort((a, b) => a - b) : xs.filter((x) => x !== i)));

  async function concluir(evento: FormEvent) {
    evento.preventDefault();
    if (enviando) return;
    const problemas: Erros = { ...problemasDoConcluir(o, resultado, evidencia !== null) };
    const doArquivo = evidencia ? problemaDaEvidencia(evidencia) : null;
    if (doArquivo) problemas.evidencia = doArquivo;
    setErros(problemas); setFalha(null);
    if (problemas.resultado || problemas.evidencia) return;
    setEnviando(true);
    const r = await concluirOcorrencia("financeiro", o.id, { resultado, checklist: marcados, evidencia });
    setEnviando(false);
    if (r.ok) { aoConcluida(r.dados); return; }
    const porCampo = Object.values(r.erro.porCampo).filter(Boolean).join(" ");
    setFalha(porCampo ? `${r.erro.mensagem} ${porCampo}` : r.erro.mensagem);
  }

  return <JanelaDeTarefa titulo="Concluir tarefa" subtitulo={o.titulo} icone={CircleCheck} largura={560} variante="formulario" saidaAnimada={false} aoFechar={aoCancelar} onSubmit={concluir}
    corpo={<>
      {falha ? <div className={`${m.aviso} ${m.avisoErro}`} role="alert"><span>{falha}</span></div> : null}
      {o.instrucoes.length ? <div role="group" aria-labelledby={`${id}-checklist`} className={estilos.grupo}>
        <span id={`${id}-checklist`} className={estilos.rotulo}>Checklist</span>
        <div className={estilos.itens}>{o.instrucoes.map((item, i) => <label key={i} className={estilos.item}>
          <input type="checkbox" checked={marcados.includes(i)} disabled={enviando} onChange={(e) => alternar(i, e.target.checked)} />
          <span className={estilos.marca} aria-hidden="true"><Check size={10} strokeWidth={1.3} absoluteStrokeWidth /></span>
          <span className={estilos.texto}>{item.texto}</span>
        </label>)}</div>
      </div> : null}
      {o.exigeResultado ? <CampoDeTexto id={`${id}-resultado`} rotulo="Resultado" icone={MessageSquare} value={resultado} maxLength={2000} autoComplete="off" disabled={enviando}
        placeholder="O que foi feito ou encontrado" erro={mensagemDeErro(erros.resultado)}
        onChange={(e) => { setResultado(e.target.value); setErros((x) => ({ ...x, resultado: undefined })); }} /> : null}
      <AreaDaEvidencia arquivo={evidencia} obrigatoria={o.exigeEvidencia} erro={mensagemDeErro(erros.evidencia)} desabilitada={enviando}
        aoEscolher={(f) => { setEvidencia(f); setErros((x) => ({ ...x, evidencia: undefined })); }} />
    </>}
    rodape={<>
      <button type="button" className={m.texto} disabled={enviando} onClick={aoCancelar}>Cancelar</button>
      <button type="submit" className={`${m.primario} ${estilos.principal}`} disabled={enviando}><Check size={16} strokeWidth={1.4} absoluteStrokeWidth aria-hidden="true" />{enviando ? "Concluindo…" : "Concluir tarefa"}</button>
    </>} />;
}
