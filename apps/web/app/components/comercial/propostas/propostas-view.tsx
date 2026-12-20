"use client";

import type { CompanyKey } from "@plugga/shared";
import { ChevronDown, ChevronLeft, ChevronRight, CircleCheck, ClipboardList, List, MailCheck, Plus, Search, SlidersHorizontal } from "lucide-react";
import { useEffect, useMemo, useState, type ReactNode } from "react";

import {
  filtrarPropostas,
  formatarReais,
  marcarComoEnviada,
  novaVersao,
  resumoDaProposta,
  ROTULO_DO_ESTADO,
  temFiltroNasPropostas,
  type CidadeDaProposta,
  type EstadoDaProposta,
  type FiltrosDasPropostas,
  type LeadParaProposta,
  type Proposta,
} from "../../../lib/propostas";
import type { CotacaoDeFornecedor, EntradasDaProposta } from "../../../lib/propostas-solar";
import { PopupDeConfirmacao } from "../../ui/popup-de-confirmacao";
import { CardsDasPropostas, type ResumoDaLinha } from "./cards-das-propostas";
import { FichaDaProposta } from "./ficha-da-proposta";
import { ModalDeFiltrosDasPropostas } from "./filtros-das-propostas";
import { MenuSuspenso } from "./menu-suspenso";
import { NovaProposta, type Editor } from "./nova-proposta";
import type { ItemDeEstoqueDaProposta } from "./tipos-do-assistente";
import styles from "./lista-de-propostas.module.css";

export type ExemplosDasPropostas = { propostas: Proposta[]; leads: LeadParaProposta[]; cidades: CidadeDaProposta[]; cotacoes: CotacaoDeFornecedor[]; estoque: ItemDeEstoqueDaProposta[] };

const ICONE = { strokeWidth: 1.3, absoluteStrokeWidth: true } as const;
type Situacao = "todas" | "enviada" | "aceita";
const SITUACOES: readonly { id: Situacao; rotulo: string; icone: ReactNode }[] = [
  { id: "todas", rotulo: "Todas", icone: <List size={15} {...ICONE} aria-hidden="true" /> },
  { id: "enviada", rotulo: "Enviadas", icone: <MailCheck size={15} {...ICONE} aria-hidden="true" /> },
  { id: "aceita", rotulo: "Aceitas", icone: <CircleCheck size={15} {...ICONE} aria-hidden="true" /> },
];
const EMPRESAS: readonly { value: string; label: string }[] = [{ value: "", label: "Todas as empresas" }, { value: "plugga", label: "Plugga" }, { value: "waze", label: "Waze Energia" }];

/** Quantas propostas cabem numa página: duas fileiras de três no desktop e três no celular (Figma 06B). */
const POR_PAGINA = { desktop: 6, mobile: 3 } as const;
function useCelular() {
  const [celular, setCelular] = useState(false);
  useEffect(() => {
    const consulta = window.matchMedia("(max-width: 767px)");
    const ler = () => setCelular(consulta.matches);
    ler();
    consulta.addEventListener("change", ler);
    return () => consulta.removeEventListener("change", ler);
  }, []);
  return celular;
}

/**
 * Propostas de energia solar (PLU-315), PROTÓTIPO com dados de exemplo (Figma 06B · Cards): o cabeçalho com a busca, o resumo, o segmento
 * Todas/Enviadas/Aceitas, o filtro de empresa, os cards paginados, os estados vazios, a exclusão e os filtros (08L). Tudo em memória:
 * nada vai à API, e recarregar volta aos exemplos.
 */
export function PropostasView({ hoje, exemplos }: {
  hoje: string;
  /** Os dados de exemplo chegam do servidor por props: o módulo deles nunca entra num bundle de cliente. */
  exemplos: ExemplosDasPropostas;
}) {
  const [propostas, setPropostas] = useState<Proposta[]>(exemplos.propostas);
  const [filtros, setFiltros] = useState<FiltrosDasPropostas>({});
  const [pagina, setPagina] = useState(1);
  const [aberta, setAberta] = useState<string | null>(null);
  const [editor, setEditor] = useState<Editor | null>(null);
  const [excluindo, setExcluindo] = useState<Proposta | null>(null);
  const [filtrando, setFiltrando] = useState(false);
  const [aviso, setAviso] = useState<string | null>(null);
  const [destaque, setDestaque] = useState<string | null>(null);
  const celular = useCelular();
  const porPagina = celular ? POR_PAGINA.mobile : POR_PAGINA.desktop;
  useEffect(() => { if (!aviso) return; const t = setTimeout(() => setAviso(null), 6000); return () => clearTimeout(t); }, [aviso]);
  useEffect(() => { if (!destaque) return; const t = setTimeout(() => setDestaque(null), 4000); return () => clearTimeout(t); }, [destaque]);

  // A etapa de cada lead acompanha o estado da proposta dele: criar, enviar ou aceitar mexe no pipeline.
  const leads = useMemo(() => exemplos.leads.map((l) => ({ ...l, etapa: propostas.find((p) => p.lead.id === l.id)?.lead.etapa ?? l.etapa })), [exemplos.leads, propostas]);
  const resumos = useMemo(() => new Map<string, ResumoDaLinha>(propostas.map((p) => [p.id, resumoDaProposta(p)])), [propostas]);
  const responsaveis = useMemo(() => [...new Set(propostas.map((p) => p.responsavel))].sort((a, b) => a.localeCompare(b, "pt-BR")), [propostas]);
  const filtradas = useMemo(() => filtrarPropostas(propostas, filtros, hoje), [propostas, filtros, hoje]);
  // As contagens do segmento ignoram o próprio estado, para "Todas 24 · Enviadas 8 · Aceitas 5" valer para os outros filtros.
  const semEstado = useMemo(() => { const resto = { ...filtros }; delete resto.estado; return filtrarPropostas(propostas, resto, hoje); }, [propostas, filtros, hoje]);
  const enviadas = semEstado.filter((p) => p.estado === "enviada").length;
  const aceitas = semEstado.filter((p) => p.estado === "aceita").length;
  const contagens: Record<Situacao, number> = { todas: semEstado.length, enviada: enviadas, aceita: aceitas };
  const filtrado = temFiltroNasPropostas(filtros);
  const propostaAberta = aberta ? propostas.find((p) => p.id === aberta) ?? null : null;
  const totalDePaginas = Math.max(1, Math.ceil(filtradas.length / porPagina));
  const paginaAtual = Math.min(pagina, totalDePaginas);
  const daPagina = filtradas.slice((paginaAtual - 1) * porPagina, paginaAtual * porPagina);
  const situacao: Situacao | null = !filtros.estado ? "todas" : filtros.estado === "enviada" || filtros.estado === "aceita" ? filtros.estado : null;

  const mudarFiltros = (parcial: Partial<FiltrosDasPropostas>) => { setPagina(1); setFiltros((atuais) => {
    const novos = { ...atuais, ...parcial };
    for (const chave of Object.keys(novos) as (keyof FiltrosDasPropostas)[]) if (!novos[chave]) delete novos[chave];
    return novos;
  }); };
  const limpar = () => { setPagina(1); setFiltros({}); };
  const escolherSituacao = (id: string) => mudarFiltros({ estado: id === "todas" ? undefined : (id as EstadoDaProposta) });

  function atualizar(id: string, f: (p: Proposta) => Proposta) { setPropostas((atuais) => atuais.map((p) => (p.id === id ? f(p) : p))); }
  function salvar(proposta: Proposta) {
    setPropostas((atuais) => [proposta, ...atuais]);
    // O assistente segue aberto mostrando "Rascunho salvo"; ele mesmo se fecha em "Ver propostas".
    // A proposta nova tem de aparecer: os filtros que a esconderiam saem.
    if (filtrarPropostas([proposta], filtros, hoje).length === 0) limpar();
    setPagina(1);
    setDestaque(proposta.id);
  }
  function salvarVersao(id: string, entradas: EntradasDaProposta, validadeDias: number, nota: string) {
    atualizar(id, (p) => novaVersao(p, { entradas, validadeDias, em: hoje, por: "Você", nota }));
    setEditor(null);
    setAberta(id);
    setAviso("Nova versão criada e marcada como vigente.");
  }
  const enviar = (id: string) => { atualizar(id, (p) => marcarComoEnviada(p, { em: hoje, por: "Você" })); setAviso("Proposta marcada como enviada."); };
  function excluir() {
    if (!excluindo) return;
    setPropostas((atuais) => atuais.filter((p) => p.id !== excluindo.id));
    if (aberta === excluindo.id) setAberta(null);
    setAviso(`Proposta ${excluindo.codigo} excluída.`);
    setExcluindo(null);
  }

  const empresaAtual = EMPRESAS.find((e) => e.value === (filtros.empresa ?? ""))!;
  const outrosFiltros = Boolean(filtros.responsavel || filtros.periodo || (filtros.estado && filtros.estado !== "enviada" && filtros.estado !== "aceita"));
  const total = String(filtradas.length).padStart(2, "0");
  const nEnviadas = filtradas.filter((p) => p.estado === "enviada").length;
  const nAceitas = filtradas.filter((p) => p.estado === "aceita").length;
  const resumoDoTotal = filtradas.length === 0 && filtrado ? "Sem resultados para os filtros" : `${nEnviadas} ${nEnviadas === 1 ? "enviada" : "enviadas"} · ${nAceitas} ${nAceitas === 1 ? "aceita" : "aceitas"}`;

  return <div className={styles.pagina}>
    <header className={styles.cabecalho}>
      <div className={styles.tituloGrupo}>
        <h1 className={styles.titulo}>Propostas</h1>
        <h2 className={styles.subtitulo}>Acompanhe cada versão e negociação.</h2>
      </div>
      <div className={styles.acoesDoCabecalho}>
        <form className={styles.busca} role="search" aria-label="Buscar propostas" onSubmit={(e) => e.preventDefault()}>
          <Search size={18} {...ICONE} aria-hidden="true" />
          <input type="search" maxLength={120} aria-label="Buscar proposta, cliente ou código" placeholder="Buscar proposta, cliente ou código…" value={filtros.busca ?? ""}
            onChange={(e) => mudarFiltros({ busca: e.target.value || undefined })} />
        </form>
        <button type="button" className={styles.novo} onClick={() => setEditor({ modo: "nova" })}><Plus size={16} strokeWidth={1.4} absoluteStrokeWidth aria-hidden="true" />Nova proposta</button>
      </div>
    </header>

    <div className={styles.navegacao}>
      <div className={styles.resumo}>
        <span className={styles.total}>{total} {filtradas.length === 1 ? "proposta" : "propostas"}</span>
        <span className={styles.soma}>{resumoDoTotal}</span>
      </div>
      <div className={styles.filtros} role="group" aria-label="Filtros das propostas">
        <div className={styles.segmento} role="tablist" aria-label="Situação das propostas">
          {SITUACOES.map((s) => <button key={s.id} type="button" role="tab" className={styles.segmentoOpcao} aria-selected={situacao === s.id} aria-controls="propostas-lista" onClick={() => escolherSituacao(s.id)}>{s.icone}{s.rotulo}</button>)}
        </div>
        <MenuSuspenso className={styles.estadoMobile} rotulo="Situação das propostas" valor={situacao} aoEscolher={escolherSituacao}
          opcoes={SITUACOES.map((s) => ({ value: s.id, label: s.rotulo, icone: s.icone, contagem: contagens[s.id] }))}
          gatilho={(props) => <button {...props} className={`${styles.gatilho} ${styles.gatilhoDoEstado}`} aria-label={`Situação: ${situacao ? SITUACOES.find((s) => s.id === situacao)!.rotulo : ROTULO_DO_ESTADO[filtros.estado!]}`}>
            <span className={styles.estadoIcone} aria-hidden="true"><List size={16} {...ICONE} /></span>
            <span className={styles.gatilhoRotulo}>{situacao ? SITUACOES.find((s) => s.id === situacao)!.rotulo : ROTULO_DO_ESTADO[filtros.estado!]}</span>
            <ChevronDown className={styles.seta} size={16} {...ICONE} aria-hidden="true" />
          </button>} />
        <MenuSuspenso className={styles.empresa} rotulo="Empresa" valor={empresaAtual.value} aoEscolher={(v) => mudarFiltros({ empresa: (v || undefined) as CompanyKey | undefined })} opcoes={EMPRESAS}
          gatilho={(props) => <button {...props} className={styles.gatilho} aria-label={`Empresa: ${empresaAtual.label}`}>
            <span className={styles.ponto} aria-hidden="true" />
            <span className={styles.gatilhoRotulo}>Empresa</span>
            <span className={styles.gatilhoComplemento} data-todas={!filtros.empresa || undefined}>· {empresaAtual.label}</span>
            <ChevronDown className={styles.seta} size={16} {...ICONE} aria-hidden="true" />
          </button>} />
        {/* O gatilho do modal de filtros (08L) não está no Figma: botão de ícone 40×40 no estilo vidro, aprovado pelo coordenador. */}
        <button type="button" className={styles.botaoDeFiltros} data-ativo={outrosFiltros || undefined} aria-label="Filtros de propostas" title="Filtros" onClick={() => setFiltrando(true)}><SlidersHorizontal size={18} {...ICONE} aria-hidden="true" /></button>
      </div>
    </div>

    {aviso ? <p className={styles.aviso} role="status">{aviso}</p> : null}

    <section id="propostas-lista" role="tabpanel" aria-label="Propostas" style={{ display: "contents" }}>
      {filtradas.length === 0
        ? <div className={styles.vazio} role="status">
          <span className={styles.vazioIcone} aria-hidden="true">{filtrado ? <Search size={26} {...ICONE} /> : <ClipboardList size={26} {...ICONE} />}</span>
          <div className={styles.vazioTexto}>
            <h3 className={styles.vazioTitulo}>{filtrado ? "Nenhum resultado" : "Nenhuma proposta"}</h3>
            <p className={styles.vazioDescricao}>{filtrado ? "Tente outro nome ou remova os filtros." : "Crie a primeira proposta para um negócio."}</p>
          </div>
          {filtrado
            ? <button type="button" className={styles.limpar} onClick={limpar}><SlidersHorizontal size={16} {...ICONE} aria-hidden="true" />Limpar filtros</button>
            : <button type="button" className={styles.novo} onClick={() => setEditor({ modo: "nova" })}><Plus size={16} strokeWidth={1.4} absoluteStrokeWidth aria-hidden="true" />Nova proposta</button>}
        </div>
        : <>
          <CardsDasPropostas propostas={daPagina} resumos={resumos} destaque={destaque} aoAbrir={setAberta}
            aoEditar={(id) => setEditor({ modo: "versao", id })} aoExcluir={(id) => setExcluindo(propostas.find((p) => p.id === id) ?? null)} />
          <nav className={styles.paginacao} aria-label="Paginação das propostas">
            <span className={styles.paginacaoTexto}>Mostrando {(paginaAtual - 1) * porPagina + 1}–{(paginaAtual - 1) * porPagina + daPagina.length} de {filtradas.length}</span>
            <span className={styles.paginas}>
              <button type="button" className={styles.passo} aria-label="Página anterior" disabled={paginaAtual <= 1} onClick={() => setPagina(paginaAtual - 1)}><ChevronLeft size={16} {...ICONE} aria-hidden="true" /></button>
              <span className={styles.paginaAtual}>{paginaAtual} de {totalDePaginas}</span>
              <button type="button" className={styles.passo} aria-label="Próxima página" disabled={paginaAtual >= totalDePaginas} onClick={() => setPagina(paginaAtual + 1)}><ChevronRight size={16} {...ICONE} aria-hidden="true" /></button>
            </span>
          </nav>
        </>}
    </section>

    {propostaAberta ? <FichaDaProposta proposta={propostaAberta} hoje={hoje} aoFechar={() => setAberta(null)} aoEnviar={() => enviar(propostaAberta.id)}
      aoCriarVersao={() => { setEditor({ modo: "versao", id: propostaAberta.id }); }} /> : null}
    {editor ? <NovaProposta editor={editor} hoje={hoje} propostas={propostas} leads={leads} cidades={exemplos.cidades} cotacoes={exemplos.cotacoes} estoque={exemplos.estoque}
      aoCancelar={() => setEditor(null)} aoCriar={salvar} aoCriarVersao={salvarVersao} /> : null}
    {excluindo ? <PopupDeConfirmacao titulo={`Excluir ${excluindo.codigo}?`} mensagem="A proposta e suas versões serão removidas. Essa ação não pode ser desfeita."
      item={`${excluindo.projeto} · ${excluindo.codigo} · v${excluindo.vigente}`} detalheDoItem={`${formatarReais(resumos.get(excluindo.id)!.valor, true)} · ${ROTULO_DO_ESTADO[excluindo.estado]}`}
      rotuloDaAcao="Excluir" rotuloDoVoltar="Cancelar" aoConfirmar={excluir} aoVoltar={() => setExcluindo(null)} /> : null}
    {filtrando ? <ModalDeFiltrosDasPropostas filtros={filtros} responsaveis={responsaveis} aoFechar={() => setFiltrando(false)}
      aoAplicar={(novos) => { setPagina(1); setFiltros(novos); setFiltrando(false); }} /> : null}
  </div>;
}
