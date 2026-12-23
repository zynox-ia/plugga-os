"use client";

import { rotulosDosFormatosDaPagina, type FormatoDaPagina, type RelatorioCompleto as DadosDoCompleto } from "@plugga/shared";
import { ArrowLeft, ChevronLeft, ChevronRight, Download, Presentation, X } from "lucide-react";
import { useRouter } from "next/navigation";
import { createPortal } from "react-dom";
import { useCallback, useEffect, useId, useRef, useState, type ReactNode } from "react";

import { baixarRelatorio, lerRelatorioCompleto } from "./api-do-relatorio";
import { folhaDepoisDaTecla, folhaNaVista, periodoCurto, TAMANHO_DA_FOLHA } from "./dados-do-relatorio";
import { Folha, nomeDaFolha, type ContextoDaFolha } from "./paginas-do-relatorio";
import { ICONE } from "./pecas-dos-detalhes";
import estilos from "./relatorio-completo.module.css";

/** Folhas mostradas na tela do celular antes do "Mais N páginas" (Figma 07O-m: as 5 do resumo e a 1ª de lançamentos). */
const FOLHAS_NO_CELULAR = 6;
const LARGURA_DO_CELULAR = 768;

type Leitura = { tipo: "lendo" } | { tipo: "erro"; mensagem: string } | { tipo: "pronto"; dados: DadosDoCompleto };

/**
 * A folha reduzida: desenhada no tamanho de papel (1123 × 794 ou 794 × 1123) e reduzida com `transform` até caber no espaço
 * (`caber`: dentro da largura e da altura) ou até a largura (`largura`: a altura acompanha). É o desenho do PDF, não outro.
 */
function Escalada({ formato, modo, children }: { formato: FormatoDaPagina; modo: "caber" | "largura"; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const [caixa, setCaixa] = useState({ largura: 0, altura: 0 });
  useEffect(() => {
    const elemento = ref.current;
    if (!elemento) return;
    const medir = (largura: number, altura: number) => setCaixa((atual) => (atual.largura === largura && atual.altura === altura ? atual : { largura, altura }));
    medir(elemento.clientWidth, elemento.clientHeight);
    const observador = new ResizeObserver(([entrada]) => { if (entrada) medir(entrada.contentRect.width, entrada.contentRect.height); });
    observador.observe(elemento);
    return () => observador.disconnect();
  }, []);
  const folha = TAMANHO_DA_FOLHA[formato];
  const escala = modo === "caber" ? Math.min(caixa.largura / folha.largura, caixa.altura / folha.altura) : caixa.largura / folha.largura;
  const valida = Number.isFinite(escala) && escala > 0;
  return <div ref={ref} className={modo === "caber" ? estilos.caber : estilos.largura} {...(modo === "largura" && valida ? { style: { height: folha.altura * escala } } : {})}>
    {valida ? <div className={estilos.moldura} style={{ width: folha.largura * escala, height: folha.altura * escala }}>
      <div className={estilos.folhaEscalada} style={{ width: folha.largura, height: folha.altura, transform: `scale(${escala})` }}>{children}</div>
    </div> : null}
  </div>;
}

/**
 * O relatório completo para folhear (Figma 07O a 07Q): a tela cheia com as folhas do relatório, as mesmas do PDF, desenhadas dos dados que a
 * API entrega (`GET /salvos/:id/completo`). No computador: a faixa de miniaturas à esquerda e a folha grande ao centro, o formato da página
 * (Apresentação ou A4), "1 de N" com setas, "Apresentar" (a folha em tela cheia, setas do teclado) e "Baixar PDF". No celular as folhas
 * ficam empilhadas. Teclado: setas, PageUp/PageDown, Home e End trocam de folha; Esc sai do "Apresentar".
 */
export function RelatorioCompleto({ relatorioId, formatoInicial = "apresentacao" }: { relatorioId: string; formatoInicial?: FormatoDaPagina }) {
  const router = useRouter();
  const id = useId();
  const [formato, setFormato] = useState<FormatoDaPagina>(formatoInicial);
  const [leitura, setLeitura] = useState<Leitura>({ tipo: "lendo" });
  const [tentativa, setTentativa] = useState(0);
  const [atual, setAtual] = useState(0);
  const [apresentando, setApresentando] = useState(false);
  const [baixando, setBaixando] = useState(false);
  const [aviso, setAviso] = useState<{ texto: string; tom: "ok" | "erro" } | null>(null);
  const [movel, setMovel] = useState<boolean | null>(null);
  const raiz = useRef<HTMLDivElement>(null);
  const miniaturas = useRef<(HTMLButtonElement | null)[]>([]);
  const empilhadas = useRef<(HTMLDivElement | null)[]>([]);
  const areaDasFolhas = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const consulta = window.matchMedia(`(max-width: ${LARGURA_DO_CELULAR}px)`);
    const ler = () => setMovel(consulta.matches);
    ler();
    consulta.addEventListener("change", ler);
    return () => consulta.removeEventListener("change", ler);
  }, []);

  useEffect(() => {
    const controle = new AbortController();
    setLeitura((anterior) => (anterior.tipo === "pronto" ? anterior : { tipo: "lendo" }));
    lerRelatorioCompleto(relatorioId, formato, controle.signal)
      .then((lido) => setLeitura(lido.ok ? { tipo: "pronto", dados: lido.dados } : { tipo: "erro", mensagem: lido.mensagem }))
      .catch((erro: unknown) => { if (!(erro instanceof DOMException && erro.name === "AbortError")) setLeitura({ tipo: "erro", mensagem: "Sem conexão com o servidor. Tente de novo." }); });
    return () => controle.abort();
  }, [relatorioId, formato, tentativa]);

  const dados = leitura.tipo === "pronto" ? leitura.dados : null;
  const total = dados?.paginas.length ?? 0;
  const capa = dados?.paginas[0]?.tipo === "capa" ? dados.paginas[0] : null;
  const indice = Math.min(atual, Math.max(0, total - 1));

  const ir = useCallback((destino: number) => {
    const novo = Math.min(Math.max(0, destino), Math.max(0, total - 1));
    setAtual(novo);
    empilhadas.current[novo]?.scrollIntoView({ block: "start", behavior: "smooth" });
  }, [total]);

  // Teclado: setas, PageUp/PageDown, Home e End trocam de folha; Esc sai do "Apresentar".
  useEffect(() => {
    function aoTeclar(evento: KeyboardEvent) {
      if (evento.defaultPrevented || evento.ctrlKey || evento.metaKey || evento.altKey) return;
      const alvo = evento.target;
      if (alvo instanceof HTMLElement && (alvo.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(alvo.tagName))) return;
      if (evento.key === "Escape" && apresentando) { evento.preventDefault(); setApresentando(false); return; }
      const destino = folhaDepoisDaTecla(evento.key, indice, total);
      if (destino === null) return;
      evento.preventDefault();
      ir(destino);
    }
    document.addEventListener("keydown", aoTeclar);
    return () => document.removeEventListener("keydown", aoTeclar);
  }, [apresentando, indice, total, ir]);

  // A miniatura da folha atual fica à vista na faixa.
  useEffect(() => { miniaturas.current[indice]?.scrollIntoView({ block: "nearest" }); }, [indice]);

  // "Apresentar": a folha em tela cheia, também no modo de tela cheia do navegador quando ele permite.
  useEffect(() => {
    if (!apresentando) return;
    void document.documentElement.requestFullscreen?.().catch(() => { /* sem tela cheia do navegador, a folha cobre a janela */ });
    const aoMudar = () => { if (!document.fullscreenElement) setApresentando(false); };
    document.addEventListener("fullscreenchange", aoMudar);
    return () => {
      document.removeEventListener("fullscreenchange", aoMudar);
      if (document.fullscreenElement) void document.exitFullscreen().catch(() => { /* já saiu */ });
    };
  }, [apresentando]);

  // No celular, o "1 de N" acompanha a rolagem das folhas empilhadas.
  useEffect(() => {
    const area = areaDasFolhas.current;
    if (!movel || !dados || !area) return;
    function ler() {
      if (!area) return;
      const caixas = empilhadas.current.flatMap((el) => { if (!el?.isConnected) return []; const c = el.getBoundingClientRect(); return [{ topo: c.top, base: c.bottom }]; });
      const noFim = area.scrollTop > 0 && area.scrollTop + area.clientHeight >= area.scrollHeight - 2;
      setAtual(folhaNaVista(caixas, area.getBoundingClientRect().top, noFim));
    }
    area.addEventListener("scroll", ler, { passive: true });
    return () => area.removeEventListener("scroll", ler);
  }, [movel, dados]);

  useEffect(() => { if (!aviso) return; const t = setTimeout(() => setAviso(null), 8000); return () => clearTimeout(t); }, [aviso]);

  function voltar() {
    if (window.history.length > 1) router.back();
    else router.push("/financeiro/relatorios");
  }

  async function baixar() {
    if (baixando || !dados) return;
    setBaixando(true);
    const problema = await baixarRelatorio({ relatorio: { id: relatorioId, nome: dados.nome }, formato: "pdf", pagina: formato });
    setBaixando(false);
    setAviso(problema ? { texto: problema, tom: "erro" } : { texto: "PDF gerado.", tom: "ok" });
  }

  const contexto = (n: number): ContextoDaFolha => ({ nome: dados?.nome ?? "", empresas: capa?.empresas ?? "", numero: n + 1, total, formato });
  const subtitulo = capa ? `${periodoCurto(capa.periodo.de, capa.periodo.ate)} · ${capa.empresas}` : "";
  const rotuloDeFormato = (f: FormatoDaPagina) => (f === "a4" ? "A4" : rotulosDosFormatosDaPagina[f]);

  const seletor = <div className={estilos.formatos} role="radiogroup" aria-label="Formato da página">
    {(["apresentacao", "a4"] as const).map((f) => <button key={f} type="button" role="radio" aria-checked={formato === f} className={estilos.formato} data-marcado={formato === f ? "true" : undefined}
      disabled={leitura.tipo === "lendo" && f === formato} onClick={() => { setFormato(f); setAtual(0); }}>
      <i data-folha={f} aria-hidden="true" />{rotuloDeFormato(f)}
    </button>)}
  </div>;

  // A tela cobre a janela inteira: sai do conteúdo da página (que pode ter `transform`) e vai para o <body>.
  if (movel === null) return null;
  return createPortal(<div ref={raiz} className={estilos.tela} role="region" aria-label={dados ? `Relatório completo: ${dados.nome}` : "Relatório completo"} data-movel={movel ? "true" : undefined}>
    <header className={estilos.barra}>
      <button type="button" className={estilos.voltar} aria-label="Voltar" onClick={voltar}><ArrowLeft size={20} {...ICONE} /></button>
      <div className={estilos.nome}><h1 title={dados?.nome}>{dados?.nome ?? "Relatório completo"}</h1><p>{subtitulo}</p></div>
      {movel ? <span className={estilos.contagemNoCelular} aria-live="polite">{total ? `${indice + 1} de ${total}` : ""}</span> : <>
        {seletor}
        <div className={estilos.paginacao}>
          <button type="button" aria-label="Folha anterior" disabled={indice <= 0} onClick={() => ir(indice - 1)}><ChevronLeft size={16} {...ICONE} /></button>
          <span aria-live="polite">{total ? `${indice + 1} de ${total}` : "—"}</span>
          <button type="button" aria-label="Próxima folha" disabled={indice >= total - 1} onClick={() => ir(indice + 1)}><ChevronRight size={16} {...ICONE} /></button>
        </div>
        <button type="button" className={estilos.apresentar} disabled={!dados} onClick={() => setApresentando(true)}><Presentation size={16} {...ICONE} />Apresentar</button>
        <button type="button" className={estilos.baixar} disabled={!dados || baixando} onClick={() => void baixar()}><Download size={16} {...ICONE} />{baixando ? "Gerando…" : "Baixar PDF"}</button>
      </>}
    </header>
    {aviso ? <p className={estilos.aviso} data-tom={aviso.tom} role={aviso.tom === "erro" ? "alert" : "status"}>{aviso.texto}<button type="button" aria-label="Dispensar aviso" onClick={() => setAviso(null)}><X size={14} {...ICONE} /></button></p> : null}

    {leitura.tipo === "lendo" ? <div className={estilos.espera} role="status" aria-label="Montando o relatório"><div /></div> : null}
    {leitura.tipo === "erro" ? <div className={estilos.erro} role="alert"><strong>Não deu para montar o relatório</strong><p>{leitura.mensagem}</p><button type="button" onClick={() => setTentativa((n) => n + 1)}>Tentar de novo</button></div> : null}

    {dados && movel === false ? <div className={estilos.corpo}>
      <nav className={estilos.trilho} aria-label="Folhas do relatório">
        {dados.paginas.map((p, i) => <button key={i} ref={(el) => { miniaturas.current[i] = el; }} type="button" className={estilos.miniatura} data-formato={formato}
          aria-current={i === indice ? "page" : undefined} aria-label={`Folha ${i + 1} de ${total}: ${nomeDaFolha(p)}`} onClick={() => ir(i)}>
          <span className={estilos.numero}>{i + 1}</span>
          <span className={estilos.recorte} aria-hidden="true"><Escalada formato={formato} modo="largura"><Folha pagina={p} contexto={contexto(i)} /></Escalada></span>
        </button>)}
      </nav>
      <main className={estilos.palco} id={`${id}-palco`} aria-label={`Folha ${indice + 1} de ${total}`}>
        <Escalada formato={formato} modo="caber"><Folha pagina={dados.paginas[indice]!} contexto={contexto(indice)} /></Escalada>
      </main>
    </div> : null}

    {dados && movel ? <div ref={areaDasFolhas} className={estilos.empilhadas}>
      {dados.paginas.slice(0, FOLHAS_NO_CELULAR).map((p, i) => <div key={i} ref={(el) => { empilhadas.current[i] = el; }} data-indice={i} className={estilos.empilhada} aria-label={`Folha ${i + 1} de ${total}: ${nomeDaFolha(p)}`}>
        <Escalada formato={formato} modo="largura"><Folha pagina={p} contexto={contexto(i)} /></Escalada>
      </div>)}
      {total > FOLHAS_NO_CELULAR ? <p className={estilos.mais}>Mais {total - FOLHAS_NO_CELULAR} {total - FOLHAS_NO_CELULAR === 1 ? "página" : "páginas"} de lançamentos no PDF</p> : null}
      <div className={estilos.baixarFlutuante}><button type="button" className={estilos.baixar} disabled={baixando} onClick={() => void baixar()}><Download size={18} {...ICONE} />{baixando ? "Gerando…" : "Baixar PDF"}</button></div>
    </div> : null}

    {apresentando && dados ? <div className={estilos.apresentacao} role="dialog" aria-modal="true" aria-label="Apresentação do relatório">
      <button type="button" className={estilos.sair} onClick={() => setApresentando(false)}><X size={16} {...ICONE} />Sair</button>
      <div className={estilos.palcoDaApresentacao}><Escalada formato={formato} modo="caber"><Folha pagina={dados.paginas[indice]!} contexto={contexto(indice)} /></Escalada></div>
      <div className={estilos.controlesDaApresentacao}>
        <button type="button" aria-label="Folha anterior" disabled={indice <= 0} onClick={() => ir(indice - 1)}><ChevronLeft size={18} {...ICONE} /></button>
        <span>{indice + 1} de {total}</span>
        <button type="button" aria-label="Próxima folha" disabled={indice >= total - 1} onClick={() => ir(indice + 1)}><ChevronRight size={18} {...ICONE} /></button>
      </div>
    </div> : null}
  </div>, document.body);
}
