"use client";

import { LIMITE_DO_ARQUIVO_DA_IMPORTACAO, type CategoriasImportadas, type CompanyKey, type ConferenciaDaImportacao, type LinhaDaImportacao } from "@plugga/shared";
import { ArrowRight, Check, Download, FileText, Upload } from "lucide-react";
import { useRef, useState, type DragEvent, type FormEvent } from "react";

import { lerErro } from "../../../lib/clientes";
import { ROTULO_DA_EMPRESA } from "../../../lib/compras";
import { estilosDoModal as m, ModalPadrao } from "../../clientes/base/modal-padrao";
import estilos from "./configuracoes.module.css";
import { CartoesDeEmpresa, Icone } from "./pecas";
import { fraseDaRecusa } from "../../../lib/recusa-da-api";

const PRIMEIRAS = 5;
const ORDEM: Record<LinhaDaImportacao["situacao"], number> = { erro: 0, nova: 1, existe: 2 };
const SELO = { erro: "Corrigir", nova: "Nova", existe: "Já existe" } as const;

async function enviarPlanilha<T>(caminho: string, empresa: CompanyKey, arquivo: File): Promise<{ ok: true; dados: T } | { ok: false; mensagem: string }> {
  const formulario = new FormData();
  formulario.set("empresa", empresa);
  formulario.set("arquivo", arquivo);
  try {
    const resposta = await fetch(caminho, { method: "POST", body: formulario });
    const dados: unknown = await resposta.json().catch(() => null);
    if (resposta.ok) return { ok: true, dados: dados as T };
    if (resposta.status === 413) return { ok: false, mensagem: "A planilha passa de 5 MB." };
    return { ok: false, mensagem: fraseDaRecusa(lerErro(dados, "Não foi possível importar. Tente de novo.")) };
  } catch {
    return { ok: false, mensagem: "Sem conexão com o servidor. Tente de novo." };
  }
}

/** Importar categorias (Figma 08H e 08I): escolher a planilha, conferir e só então gravar. */
export function ImportarJanela({ empresaInicial, aoFechar, aoImportar }: { empresaInicial: CompanyKey; aoFechar: () => void; aoImportar: (aviso: string) => void }) {
  const [empresa, setEmpresa] = useState<CompanyKey>(empresaInicial);
  const [arquivo, setArquivo] = useState<File | null>(null);
  const [linhas, setLinhas] = useState<LinhaDaImportacao[] | null>(null);
  const [todas, setTodas] = useState(false);
  const [sobre, setSobre] = useState(false);
  const [falha, setFalha] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);
  const entrada = useRef<HTMLInputElement>(null);

  function escolher(novo: File | undefined) {
    if (!novo) return;
    setLinhas(null); setTodas(false);
    const problema = !/\.(xlsx|csv)$/i.test(novo.name) ? "Envie um arquivo XLSX ou CSV." : novo.size > LIMITE_DO_ARQUIVO_DA_IMPORTACAO ? "A planilha passa de 5 MB." : null;
    setFalha(problema);
    setArquivo(problema ? null : novo);
  }
  const soltar = (evento: DragEvent) => { evento.preventDefault(); setSobre(false); escolher(evento.dataTransfer.files[0]); };

  const conta = (s: LinhaDaImportacao["situacao"]) => linhas?.filter((l) => l.situacao === s).length ?? 0;
  const novas = conta("nova");
  const ordenadas = [...(linhas ?? [])].sort((a, b) => ORDEM[a.situacao] - ORDEM[b.situacao] || a.linha - b.linha);
  const visiveis = todas ? ordenadas : ordenadas.slice(0, PRIMEIRAS);

  async function enviarFormulario(evento: FormEvent) {
    evento.preventDefault();
    if (!arquivo || enviando) return;
    setEnviando(true); setFalha(null);
    if (!linhas) {
      const r = await enviarPlanilha<ConferenciaDaImportacao>("/api/financeiro/categorias/importacao/conferencia", empresa, arquivo);
      setEnviando(false);
      if (r.ok) setLinhas(r.dados.linhas); else setFalha(r.mensagem);
      return;
    }
    const r = await enviarPlanilha<CategoriasImportadas>("/api/financeiro/categorias/importacao", empresa, arquivo);
    setEnviando(false);
    if (!r.ok) { setFalha(r.mensagem); return; }
    aoImportar(r.dados.criadas === 1 ? "1 categoria importada." : `${r.dados.criadas} categorias importadas.`);
    aoFechar();
  }

  return <ModalPadrao titulo="Importar categorias" subtitulo={linhas ? `Confira antes de importar para a ${ROTULO_DA_EMPRESA[empresa]}` : "Traga o plano de contas de uma planilha"}
    icone={Upload} aoFechar={aoFechar} saidaAnimada={false} onSubmit={enviarFormulario} rodapeCheioNoMobile className={estilos.janela}
    rodape={linhas ? <>
      <button type="button" className={m.texto} onClick={() => { setLinhas(null); setFalha(null); }}>Voltar</button>
      <button type="submit" className={m.primario} disabled={enviando || novas === 0}><Icone de={Check} traco={1.4} />{enviando ? "Importando…" : `Importar ${novas} ${novas === 1 ? "categoria" : "categorias"}`}</button>
    </> : <>
      <button type="button" className={m.texto} onClick={aoFechar}>Cancelar</button>
      <button type="submit" className={m.primario} disabled={enviando || !arquivo}><Icone de={ArrowRight} traco={1.4} />{enviando ? "Conferindo…" : "Continuar"}</button>
    </>}>
    {falha ? <div className={`${m.aviso} ${m.avisoErro}`} role="alert">{falha}</div> : null}
    <input ref={entrada} type="file" accept=".xlsx,.csv" className="sr-only" tabIndex={-1} aria-label="Planilha" onChange={(e) => { escolher(e.target.files?.[0]); e.target.value = ""; }} />
    {!linhas ? <>
      <CartoesDeEmpresa valor={empresa} aoMudar={setEmpresa} />
      <button type="button" className={estilos.soltar} data-sobre={sobre || undefined} onClick={() => entrada.current?.click()}
        onDragOver={(e) => { e.preventDefault(); setSobre(true); }} onDragLeave={() => setSobre(false)} onDrop={soltar}>
        <span className={estilos.iconeDeArquivo} aria-hidden="true"><Icone de={Upload} tamanho={18} /></span>
        <strong>{arquivo ? arquivo.name : "Arraste a planilha ou clique para escolher"}</strong>
        <small>{arquivo ? `${tamanho(arquivo.size)} · clique para trocar` : "XLSX ou CSV até 5 MB"}</small>
      </button>
      <div className={estilos.faixaDeArquivo}>
        <span className={estilos.iconeDeArquivo} aria-hidden="true"><Icone de={FileText} /></span>
        <span><strong>Modelo da planilha</strong><small>Código, nome, grupo, tipo e natureza</small></span>
        <a className={m.secundario} href="/api/financeiro/categorias/importacao/modelo" download="modelo-de-categorias.xlsx"><Icone de={Download} />Baixar modelo</a>
      </div>
    </> : <>
      <div className={estilos.faixaDeArquivo}>
        <span className={estilos.iconeDeArquivo} aria-hidden="true"><Icone de={FileText} /></span>
        <span><strong>{arquivo?.name}</strong><small>{linhas.length === 1 ? "1 linha" : `${linhas.length} linhas`} · {tamanho(arquivo?.size ?? 0)}</small></span>
        <button type="button" className={estilos.ligacao} onClick={() => entrada.current?.click()}>Trocar</button>
      </div>
      <dl className={estilos.contadores}>
        <div data-tom="nova"><dd>{novas}</dd><dt>{novas === 1 ? "nova" : "novas"}<span> {novas === 1 ? "categoria" : "categorias"}</span></dt></div>
        <div data-tom="existe"><dd>{conta("existe")}</dd><dt>{conta("existe") === 1 ? "já existe" : "já existem"}</dt></div>
        <div data-tom="erro"><dd>{conta("erro")}</dd><dt><span>{conta("erro") === 1 ? "linha " : "linhas "}</span>com erro</dt></div>
      </dl>
      <div className={estilos.conferencia}>
        <ul aria-label="Linhas da planilha">{visiveis.map((l) => <li key={l.linha} data-situacao={l.situacao}>
          <span className={estilos.codigoDaLinha}>{l.codigo || "—"}</span>
          <span className={estilos.textoDaLinha}><strong>{l.nome || `Linha ${l.linha}`}</strong><small>{l.problema ?? `${l.grupo}${l.grupoNovo ? " · grupo novo" : ""}`}</small></span>
          <span className={estilos.selo}><i aria-hidden="true" />{SELO[l.situacao]}</span>
        </li>)}</ul>
        {linhas.length > PRIMEIRAS ? <div className={estilos.rodapeDaLista}>
          <span>Mostrando {visiveis.length} de {linhas.length}</span>
          <button type="button" className={estilos.ligacao} onClick={() => setTodas(!todas)}>{todas ? "Ver menos" : "Ver todas"}</button>
        </div> : null}
      </div>
    </>}
  </ModalPadrao>;
}

const tamanho = (bytes: number) => (bytes >= 1024 * 1024 ? `${(bytes / 1024 / 1024).toFixed(1).replace(".", ",")} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`);
