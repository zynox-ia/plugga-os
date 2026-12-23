"use client";

import { type BulkDealsAction, type Deal, type Pipeline, type PipelinePerson } from "@plugga/shared";
import * as Select from "@radix-ui/react-select";
import { Archive, ArrowDown, ArrowUp, ArrowUpDown, Check, ChevronDown, ChevronLeft, ChevronRight, CircleDot, CircleX, Download, Eye, Filter, History, List, SolarPanel, SquareCheck, Trophy, User, X } from "lucide-react";
import { useEffect, useId, useMemo, useRef, useState, type CSSProperties, type MouseEvent } from "react";

import { formatarBRL } from "../../lib/format";
import { COREOGRAFIA, useEntrada } from "../../lib/movimento";
import { diasNaEtapa, podeAtribuirLead } from "../../lib/negocios";
import { ehRetorno, processoSolarAtivo } from "../../lib/processo-solar";
import { acoesDoLote, csvNegocios, filtrarNegociosLista, ordenarNegociosLista, valorPonderadoDoNegocio, type AcaoEmLote, type CampoOrdenacaoLista, type SituacaoLista } from "../../lib/negocios/lista-de-negocios";
import { useSessionUser } from "../../lib/use-session-user";
import { listarNegociosArquivados } from "../../lib/negocios-arquivo";
import { AlterarResponsavelEmLote } from "./alterar-responsavel-em-lote";
import { ArquivarNegocios } from "./arquivar-negocios";
import { MenuDoNegocio } from "./cartao-de-negocio";
import { DuplicarNegocio } from "./duplicar-negocio";
import { EditarEtiquetasEmLote } from "./editar-etiquetas-em-lote";
import { RestaurarNegocio } from "./restaurar-negocio";
import { RetornarEtapaModal } from "./retornar-etapa-solar";
import type { AcoesDoNegocio } from "./quadro-do-pipeline";
import styles from "./lista-de-negocios.module.css";

const COLUNAS: { campo: CampoOrdenacaoLista; rotulo: string }[] = [
  { campo: "negocio", rotulo: "Negócio" },
  { campo: "etapa", rotulo: "Etapa" },
  { campo: "valor", rotulo: "Valor" },
  { campo: "responsavel", rotulo: "Responsável" },
  { campo: "contato", rotulo: "Na etapa há" },
];

const SITUACOES = [["open", "Em aberto", CircleDot], ["won", "Ganhos", Trophy], ["lost", "Perdidos", CircleX], ["all", "Todos", List], ["archived", "Arquivados", Archive]] as const;

const ITENS_POR_PAGINA = 6;

type Lote = { tipo: AcaoEmLote; valor: string };
type Arquivados = { estado: "carregando" | "ok" | "erro"; negocios: Deal[]; erro?: string };

/** Ações da barra que abrem um pop-up próprio e não pedem destino na barra. */
const ABRE_POPUP: Lote["tipo"][] = ["owner", "tag", "archive", "duplicate", "restore"];
/** Duplicar e Restaurar valem para um negócio por vez. */
const UM_POR_VEZ: Lote["tipo"][] = ["duplicate", "restore"];

/** Rótulos da barra de lote: o primeiro é o do desenho (01C); os demais seguem os títulos dos pop-ups do Figma. */
const ROTULO_DA_ACAO: Record<Lote["tipo"], string> = {
  stage: "Mover de etapa",
  owner: "Alterar responsável",
  tag: "Editar etiquetas",
  archive: "Arquivar negócios",
  restore: "Restaurar negócio",
  duplicate: "Duplicar negócio",
};

const formatoInteiro = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL", minimumFractionDigits: 0, maximumFractionDigits: 0 });
const formatoCompacto = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL", notation: "compact", compactDisplay: "short", maximumFractionDigits: 1 });

/** `R$ 32.000`: centavos só quando existem, para não arredondar o dado. */
function moeda(valor: string | number | null | undefined): string {
  const numero = valor === null || valor === undefined || valor === "" ? NaN : Number(valor);
  if (!Number.isFinite(numero)) return formatarBRL(valor);
  return Number.isInteger(numero) ? formatoInteiro.format(numero) : formatarBRL(numero);
}

/** `R$ 726 mil` / `R$ 1,8 mi` para a soma do cabeçalho. */
function moedaCompacta(valor: number): string {
  return formatoCompacto.format(valor);
}

function CaixaDeSelecao({ rotulo, marcada, indeterminada = false, descricao, aoMudar }: {
  rotulo: string;
  marcada: boolean;
  indeterminada?: boolean;
  descricao?: string;
  aoMudar: () => void;
}) {
  const ref = useRef<HTMLInputElement>(null);
  const idDescricao = `${useId()}-descricao`;
  useEffect(() => {
    if (ref.current) ref.current.indeterminate = indeterminada;
  }, [indeterminada]);
  return (
    <span className={styles.areaDaCaixa}>
      <input ref={ref} type="checkbox" className={styles.caixaEntrada} aria-label={rotulo} aria-describedby={descricao ? idDescricao : undefined} checked={marcada} onChange={aoMudar} />
      <span className={styles.caixa} aria-hidden="true" />
      {descricao ? <span id={idDescricao} className={styles.somenteLeitor}>{descricao}</span> : null}
    </span>
  );
}

function SeletorDoLote({ rotulo, valor, aoMudar, opcoes, placeholder, comPonto = false }: {
  rotulo: string;
  valor: string;
  aoMudar: (valor: string) => void;
  opcoes: { id: string; nome: string }[];
  placeholder?: string;
  comPonto?: boolean;
}) {
  return (
    <Select.Root value={valor} onValueChange={aoMudar}>
      <Select.Trigger className={styles.seletor} aria-label={rotulo}>
        {comPonto && valor ? <span className={styles.seletorPonto} aria-hidden="true" /> : null}
        <span className={styles.seletorValor}><Select.Value placeholder={placeholder} /></span>
        <Select.Icon asChild><ChevronDown size={16} strokeWidth={1.3} absoluteStrokeWidth aria-hidden="true" /></Select.Icon>
      </Select.Trigger>
      <Select.Portal>
        <Select.Content className={styles.seletorPopover} position="popper" side="top" align="start" sideOffset={6} collisionPadding={8}>
          <Select.Viewport className={styles.seletorLista}>
            {opcoes.map((o) => (
              <Select.Item key={o.id} value={o.id} className={styles.seletorOpcao}>
                <Select.ItemText>{o.nome}</Select.ItemText>
                <Select.ItemIndicator className={styles.seletorMarca}><Check size={16} strokeWidth={1.3} absoluteStrokeWidth aria-hidden="true" /></Select.ItemIndicator>
              </Select.Item>
            ))}
          </Select.Viewport>
        </Select.Content>
      </Select.Portal>
    </Select.Root>
  );
}

function PaginacaoDosNegocios({ pagina, totalItens, itensPorPagina, aoMudarPagina }: {
  pagina: number;
  totalItens: number;
  itensPorPagina: number;
  aoMudarPagina: (pagina: number) => void;
}) {
  const totalPaginas = Math.max(1, Math.ceil(totalItens / itensPorPagina));
  const inicio = (pagina - 1) * itensPorPagina + 1;
  const fim = Math.min(pagina * itensPorPagina, totalItens);
  return (
    <nav className={`lista-paginacao ${styles.paginacao}`} aria-label="Paginação da lista de negócios">
      <span className={`lista-paginacao-info ${styles.paginacaoInfo}`} role="status">Mostrando {inicio}–{fim} de {totalItens}</span>
      <div className={`lista-paginacao-controles ${styles.paginacaoControles}`}>
        <button type="button" className={styles.paginacaoBotao} disabled={pagina <= 1} onClick={() => aoMudarPagina(pagina - 1)} aria-label="Página anterior">
          <ChevronLeft size={16} strokeWidth={1.3} absoluteStrokeWidth aria-hidden="true" />
        </button>
        <span className={styles.paginacaoPosicao} aria-current="page">{pagina} de {totalPaginas}</span>
        <button type="button" className={styles.paginacaoBotao} disabled={pagina >= totalPaginas} onClick={() => aoMudarPagina(pagina + 1)} aria-label="Próxima página">
          <ChevronRight size={16} strokeWidth={1.3} absoluteStrokeWidth aria-hidden="true" />
        </button>
      </div>
    </nav>
  );
}

export function ListaDeNegocios({
  pipeline,
  negocios,
  todosOsNegocios,
  filtrar,
  acoes,
  responsaveis,
  pipelines,
}: {
  /** Todos os do quadro, sem busca nem filtros: diz quem já foi restaurado. */
  todosOsNegocios: Deal[];
  /** Busca e filtros do funil, para os arquivados lidos aqui. */
  filtrar: (lista: readonly Deal[]) => Deal[];
  responsaveis: PipelinePerson[];
  /** Todos os pipelines (destinos de Duplicar e Restaurar); sem eles só o atual. */
  pipelines?: Pipeline[];
  pipeline: Pipeline;
  negocios: Deal[];
  acoes: AcoesDoNegocio;
}) {
  const { usuario } = useSessionUser();
  const podeAtribuir = podeAtribuirLead(usuario?.acesso);
  const [ordem, setOrdem] = useState<{ campo: CampoOrdenacaoLista; direcao: "asc" | "desc" }>({ campo: "etapa", direcao: "asc" });
  const [situacao, setSituacao] = useState<SituacaoLista>("open");
  const [selecionados, setSelecionados] = useState<Set<string>>(new Set());
  const [selecionando, setSelecionando] = useState(false);
  const botaoSelecao = useRef<HTMLSpanElement>(null);
  const [lote, setLote] = useState<Lote>({ tipo: "stage", valor: "" });
  const [aplicando, setAplicando] = useState(false);
  const [pagina, setPagina] = useState(1);
  const [alterandoResponsavel, setAlterandoResponsavel] = useState(false);
  const [pedindoMotivo, setPedindoMotivo] = useState(false);
  const [editandoEtiquetas, setEditandoEtiquetas] = useState(false);
  const [popupDoLote, setPopupDoLote] = useState<"archive" | "duplicate" | null>(null);
  const [restaurando, setRestaurando] = useState<Deal | null>(null);
  const [arquivados, setArquivados] = useState<Arquivados>({ estado: "carregando", negocios: [] });
  const verArquivados = situacao === "archived";
  const raiz = useRef<HTMLDivElement>(null);
  // Os arquivados não vêm no quadro: são lidos a cada vez que a pessoa os escolhe.
  useEffect(() => {
    if (!verArquivados) return;
    let vale = true;
    setArquivados({ estado: "carregando", negocios: [] });
    void listarNegociosArquivados(pipeline.id).then((resposta) => {
      if (!vale) return;
      setArquivados(resposta.ok ? { estado: "ok", negocios: resposta.dados.deals } : { estado: "erro", negocios: [], erro: resposta.erro.mensagem });
    });
    return () => { vale = false; };
  }, [verArquivados, pipeline.id]);
  const fonte = useMemo(() => {
    if (!verArquivados) return negocios;
    const restaurados = new Set(todosOsNegocios.filter((n) => !n.archivedAt).map((n) => n.id));
    return filtrar(arquivados.negocios.filter((n) => !restaurados.has(n.id)));
  }, [verArquivados, negocios, todosOsNegocios, arquivados.negocios, filtrar]);
  // Entrada (PLU-325): topo da tabela, linhas em cascata (com teto) e as
  // etapas saltando no fim. Só na montagem: filtrar, ordenar e paginar não re-animam.
  useEntrada(raiz, (passos) => {
    passos.itens("[data-lista-cabecalho]", COREOGRAFIA.lista.cabecalho);
    passos.itens("tbody > tr", COREOGRAFIA.lista.linhas);
    passos.pilulas("tbody .etapa-pill", COREOGRAFIA.lista.pilulas);
  });

  const filtrados = useMemo(() => filtrarNegociosLista(fonte, { busca: "", responsavel: "", situacao, emRisco: false }, pipeline), [fonte, situacao, pipeline]);
  const linhas = useMemo(() => ordenarNegociosLista(filtrados, ordem, pipeline), [filtrados, ordem, pipeline]);
  const visiveis = useMemo(() => new Set(linhas.map((n) => n.id)), [linhas]);
  const marcados = useMemo(() => [...selecionados].filter((id) => visiveis.has(id)), [selecionados, visiveis]);

  const totalItens = linhas.length;
  const totalPaginas = Math.max(1, Math.ceil(totalItens / ITENS_POR_PAGINA));
  const paginaAtual = Math.min(pagina, totalPaginas);
  const inicioIndice = (paginaAtual - 1) * ITENS_POR_PAGINA;
  const fimIndice = Math.min(inicioIndice + ITENS_POR_PAGINA, totalItens);
  const linhasPaginadas = useMemo(() => linhas.slice(inicioIndice, fimIndice), [linhas, inicioIndice, fimIndice]);
  const todos = linhasPaginadas.length > 0 && linhasPaginadas.every((n) => selecionados.has(n.id));
  const alguns = linhasPaginadas.some((n) => selecionados.has(n.id));
  const selecionadosNaPagina = linhasPaginadas.filter((n) => selecionados.has(n.id)).length;
  const valorTotal = linhas.reduce((total, negocio) => total + (negocio.value ? Number(negocio.value) : 0), 0);

  const exportar = () => {
    const blob = new Blob([csvNegocios(linhas, pipeline)], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = "negocios.csv";
    link.click();
    URL.revokeObjectURL(url);
  };

  const alternar = (id: string) =>
    setSelecionados((atual) => {
      const novo = new Set(atual);
      if (novo.has(id)) novo.delete(id);
      else novo.add(id);
      return novo;
    });

  const alternarTodos = () => {
    setSelecionados((atual) => {
      const novo = new Set(atual);
      for (const n of linhasPaginadas) {
        if (todos) novo.delete(n.id);
        else novo.add(n.id);
      }
      return novo;
    });
  };

  const opcoesDoLote = pipeline.stages.map((e) => ({ id: e.id, nome: e.name }));

  const tiposDeAcao = acoesDoLote(acoes.pode, { arquivados: verArquivados, podeAtribuir, temEtiquetas: pipeline.tags.length > 0 })
    .map((tipo) => ({ id: tipo, nome: ROTULO_DA_ACAO[tipo] }));

  // A ação guardada pode não caber no nível da pessoa: vale a primeira que couber.
  const acaoDoLote = tiposDeAcao.some((item) => item.id === lote.tipo) ? lote.tipo : tiposDeAcao[0]?.id;
  if (acaoDoLote && acaoDoLote !== lote.tipo) setLote({ tipo: acaoDoLote, valor: "" });

  async function aplicarLote() {
    // Trocar responsável abre o pop-up "Alterar responsável" (Figma 245:101421), que pede o novo responsável.
    if (lote.tipo === "owner") {
      if (podeAtribuir) setAlterandoResponsavel(true);
      return;
    }
    // Editar etiquetas abre o pop-up "Editar etiquetas em lote" (Figma 245:101572).
    if (lote.tipo === "tag") {
      setEditandoEtiquetas(true);
      return;
    }
    // Arquivar, Duplicar e Restaurar também abrem o pop-up (Figma 245:101715, 245:101985 e 245:101852).
    if (lote.tipo === "restore") {
      if (marcados.length === 1) setRestaurando(fonte.find((n) => n.id === marcados[0]) ?? null);
      return;
    }
    if (lote.tipo === "archive" || lote.tipo === "duplicate") {
      if (!UM_POR_VEZ.includes(lote.tipo) || marcados.length === 1) setPopupDoLote(lote.tipo);
      return;
    }
    if (!lote.valor || marcados.length === 0) return;
    // Voltar de etapa exige o motivo (a API recusa sem `note`): pede uma vez para o conjunto todo.
    if (negocios.some((n) => marcados.includes(n.id) && ehRetorno(pipeline, n, lote.valor))) {
      setPedindoMotivo(true);
      return;
    }
    const acao: BulkDealsAction = { type: "stage", stageId: lote.valor };
    setAplicando(true);
    const ok = await acoes.emLote(marcados, acao);
    setAplicando(false);
    if (ok) {
      setSelecionados(new Set());
      setLote((atual) => ({ ...atual, valor: "" }));
    }
  }

  const tirarDaSelecao = (ids: string[]) => setSelecionados((atual) => new Set([...atual].filter((id) => !ids.includes(id))));

  const limparSelecao = () => {
    setSelecionados(new Set());
    botaoSelecao.current?.querySelector("button")?.focus();
  };

  const aoClicarLinha = (n: Deal, e: MouseEvent<HTMLTableRowElement>) => {
    const alvo = e.target as HTMLElement;
    if (alvo.closest("input, label, button, select, a, [role='menuitem']")) return;
    acoes.abrirDetalhes(n);
  };

  return (
    <div ref={raiz} className={`lista-negocios ${styles.lista}`} data-plg-raiz="">
      <article className={styles.cartao}>
        <div className={styles.cabecalho} data-lista-cabecalho="">
          <div className={styles.topo}>
            <div className={styles.total}>
              <h2>{totalItens} {totalItens === 1 ? "negócio" : "negócios"}</h2>
              <span className={styles.soma}>{moedaCompacta(valorTotal)} no total</span>
            </div>
            <div className={styles.acoesDaLista}>
              <button type="button" className={styles.botaoIcone} aria-label="Exportar CSV" title="Exportar CSV" onClick={exportar}>
                <Download size={18} strokeWidth={1.5} absoluteStrokeWidth aria-hidden="true" />
              </button>
              {totalItens > 0 && tiposDeAcao.length > 0 ? (
                <span ref={botaoSelecao} className={styles.contem}>
                  <button
                    type="button"
                    className={styles.botaoIcone}
                    aria-label={selecionando ? "Cancelar seleção" : "Selecionar negócios"}
                    title={selecionando ? "Cancelar seleção" : "Selecionar negócios"}
                    aria-pressed={selecionando}
                    onClick={() => { setSelecionando(!selecionando); setSelecionados(new Set()); }}
                  >
                    <SquareCheck size={18} strokeWidth={1.5} absoluteStrokeWidth aria-hidden="true" />
                  </button>
                </span>
              ) : null}
            </div>
          </div>
          <div className={styles.segmentado} role="group" aria-label="Situação">
            {SITUACOES.map(([valor, rotulo, Icone]) => (
              <button key={valor} type="button" aria-pressed={situacao === valor} onClick={() => { setSituacao(valor); setPagina(1); setSelecionados(new Set()); if (valor === "archived") setArquivados({ estado: "carregando", negocios: [] }); }}><Icone size={15} strokeWidth={1.3} absoluteStrokeWidth aria-hidden="true" />{rotulo}</button>
            ))}
          </div>
          {/* No celular o cabeçalho da tabela some (cartões): o "selecionar todos" vem para cima dos cartões. */}
          {selecionando && totalItens > 0 ? (
            <label className={styles.selecionarTodosCelular}>
              <CaixaDeSelecao
                rotulo="Selecionar todos os leads visíveis"
                descricao={`${selecionadosNaPagina} de ${linhasPaginadas.length} nesta página`}
                marcada={todos}
                indeterminada={alguns && !todos}
                aoMudar={alternarTodos}
              />
              <span aria-hidden="true">Selecionar todos</span>
            </label>
          ) : null}
        </div>

        {totalItens === 0 ? (
          <div className={styles.vazio} role={verArquivados && arquivados.estado === "erro" ? "alert" : "status"}>
            <div className={styles.vazioIcone} aria-hidden="true"><Filter size={22} strokeWidth={1.3} absoluteStrokeWidth /></div>
            <h3>{verArquivados && arquivados.estado !== "ok" ? (arquivados.estado === "erro" ? "Não foi possível carregar os arquivados" : "Carregando arquivados…") : "Nenhum lead encontrado"}</h3>
            {verArquivados && arquivados.estado === "carregando" ? null : <p>{verArquivados && arquivados.erro ? arquivados.erro : "Não encontramos oportunidades com os filtros ou termo de busca atuais."}</p>}
          </div>
        ) : (
          <>
            <div className={styles.rolagemTabela} role="region" aria-label="Oportunidades do pipeline" tabIndex={0}>
              <table className={styles.tabela}>
                <caption className={styles.somenteLeitor}>{`Lista de negócios do pipeline ${pipeline.name}`}</caption>
                <colgroup>
                  <col />
                  <col className={styles.colEtapa} />
                  <col className={styles.colValor} />
                  <col className={styles.colResponsavel} />
                  <col className={styles.colDias} />
                  <col className={styles.colAcoes} />
                </colgroup>
                <thead>
                  <tr>
                    {COLUNAS.map((c) => {
                      const ativa = ordem.campo === c.campo;
                      return (
                        <th
                          key={c.rotulo}
                          scope="col"
                          aria-sort={ativa ? (ordem.direcao === "asc" ? "ascending" : "descending") : undefined}
                        >
                          <div className={styles.cabecalhoColuna}>
                            {c.campo === "negocio" && selecionando ? (
                              <CaixaDeSelecao
                                rotulo="Selecionar todos os leads visíveis"
                                marcada={todos}
                                indeterminada={alguns && !todos}
                                aoMudar={alternarTodos}
                              />
                            ) : null}
                            <button
                              type="button"
                              className={`ordenar ${styles.ordenar}`}
                              onClick={() => setOrdem((atual) => ({ campo: c.campo, direcao: atual.campo === c.campo && atual.direcao === "asc" ? "desc" : "asc" }))}
                            >
                              <span>{c.rotulo}</span>
                              {ativa ? (
                                ordem.direcao === "asc"
                                  ? <ArrowUp size={12} strokeWidth={1.3} absoluteStrokeWidth className={styles.ordenarAtivo} aria-hidden="true" />
                                  : <ArrowDown size={12} strokeWidth={1.3} absoluteStrokeWidth className={styles.ordenarAtivo} aria-hidden="true" />
                              ) : (
                                <ArrowUpDown size={12} strokeWidth={1.3} absoluteStrokeWidth aria-hidden="true" />
                              )}
                            </button>
                          </div>
                        </th>
                      );
                    })}
                    <th scope="col"><div className={styles.cabecalhoColuna}><span className={styles.rotuloAcoes}>Ações</span></div></th>
                  </tr>
                </thead>
                <tbody>
                  {linhasPaginadas.map((n) => {
                    const etapa = pipeline.stages.find((e) => e.id === n.stageId);
                    const dias = diasNaEtapa(n);
                    const estaMarcado = selecionados.has(n.id);

                    return (
                      <tr
                        key={n.id}
                        className={estaMarcado ? "linha-marcada" : undefined}
                        data-selected={estaMarcado}
                        data-selecionando={selecionando || undefined}
                        onClick={(e) => aoClicarLinha(n, e)}
                        tabIndex={0}
                        onKeyDown={(evento) => { if (evento.target === evento.currentTarget && evento.key === "Enter") acoes.abrirDetalhes(n); }}
                      >
                        <td data-l="Negócio" className={styles.celulaNegocio}>
                          <div className={styles.negocio}>
                            {selecionando ? (
                              <CaixaDeSelecao rotulo={`Selecionar ${n.lead.name}`} marcada={estaMarcado} aoMudar={() => alternar(n.id)} />
                            ) : null}
                            <span className={styles.iconeNegocio} aria-hidden="true"><SolarPanel size={16} strokeWidth={1.3} absoluteStrokeWidth /></span>
                            <div className={styles.textoNegocio}>
                              <button type="button" className={`lead-nome ${styles.titulo}`} title={n.title} onClick={() => acoes.abrirDetalhes(n)}>{n.title}</button>
                              <span className={styles.codigo} title={`PLU-${String(n.number).padStart(4, "0")} · ${n.lead.mainInterest || n.lead.companyName || n.lead.name}`}>PLU-{String(n.number).padStart(4, "0")} · {n.lead.mainInterest || n.lead.companyName || n.lead.name}</span>
                            </div>
                          </div>
                        </td>
                        <td data-l="Etapa" className={styles.celulaEtapa}>
                          <span className={`etapa-pill ${styles.selo}`} style={{ "--cor-etapa": etapa?.color ?? "#00af88" } as CSSProperties}>
                            <span className={styles.seloPonto} aria-hidden="true" />
                            <span>{etapa?.name ?? "Sem etapa"}</span>
                          </span>
                        </td>
                        <td data-l="Valor" className={styles.celulaValor}>
                          <div className={styles.valor}>
                            <strong>{moeda(n.value)}</strong>
                            <small>{moeda(valorPonderadoDoNegocio(n, pipeline))} ponderado</small>
                          </div>
                        </td>
                        <td data-l="Responsável" className={styles.celulaResponsavel}>
                          <div className={styles.responsavel} title={n.owner.name}>
                            <span className={styles.avatar} aria-hidden="true"><User size={12} strokeWidth={1.3} absoluteStrokeWidth /></span>
                            <span className={styles.nomeResponsavel}>{n.owner.name.split(/\s+/)[0]}</span>
                          </div>
                        </td>
                        <td data-l="Na etapa há" className={styles.celulaDias}><span className={styles.dias}>{dias === 0 ? "hoje" : dias === 1 ? "1 dia" : `${dias} dias`}</span></td>
                        <td className={styles.celulaAcoes}>
                          <div className={styles.acoesLinha}>
                            <button
                              type="button"
                              className={styles.verDetalhes}
                              aria-label={`Ver detalhes de ${n.title}`}
                              title="Ver detalhes"
                              onClick={() => acoes.abrirDetalhes(n)}
                            >
                              <Eye size={16} strokeWidth={1.3} absoluteStrokeWidth aria-hidden="true" />
                            </button>
                            {!n.archivedAt ? <MenuDoNegocio negocio={n} pipeline={pipeline} acoes={acoes} aoVerLead={() => acoes.abrirDetalhes(n)} />
                              : acoes.pode.editar ? (
                                <button type="button" className={styles.verDetalhes} aria-label={`Restaurar ${n.title}`} title="Restaurar negócio" onClick={() => setRestaurando(n)}>
                                  <History size={16} strokeWidth={1.3} absoluteStrokeWidth aria-hidden="true" />
                                </button>
                              ) : null}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            <PaginacaoDosNegocios pagina={paginaAtual} totalItens={totalItens} itensPorPagina={ITENS_POR_PAGINA} aoMudarPagina={setPagina} />
          </>
        )}
      </article>

      {/* Barra de lote sobre as linhas quando há itens selecionados (CRM / 01C · Seleção ativa) */}
      {marcados.length > 0 ? (
        <div className={`barra-lote ${styles.barraLote}`} role="region" aria-label="Ações em lote">
          <div className={styles.barraTopo}>
            <div className={styles.contagem} role="status">
              <SquareCheck size={18} strokeWidth={1.3} absoluteStrokeWidth aria-hidden="true" />
              <span>{marcados.length === 1 ? "1 negócio selecionado" : `${marcados.length} negócios selecionados`}</span>
            </div>
            <button type="button" className={`${styles.limpar} ${styles.limparCelular}`} aria-label="Limpar seleção" onClick={limparSelecao}>
              <X size={16} strokeWidth={1.4} absoluteStrokeWidth aria-hidden="true" />
              <span aria-hidden="true">Limpar</span>
            </button>
          </div>
          <div className={styles.barraAcao}>
            <SeletorDoLote rotulo="Ação em lote" valor={lote.tipo} aoMudar={(tipo) => setLote({ tipo: tipo as Lote["tipo"], valor: "" })} opcoes={tiposDeAcao} />
          </div>
          <div className={styles.barraDestino}>
            {ABRE_POPUP.includes(lote.tipo) ? null : (
              <SeletorDoLote rotulo="Destino da ação" valor={lote.valor} aoMudar={(valor) => setLote((atual) => ({ ...atual, valor }))} opcoes={opcoesDoLote} placeholder="Escolha…" comPonto />
            )}
            <button
              type="button"
              className={styles.aplicar}
              disabled={aplicando || (lote.tipo === "owner" ? !podeAtribuir : UM_POR_VEZ.includes(lote.tipo) ? marcados.length !== 1 : ABRE_POPUP.includes(lote.tipo) ? false : !lote.valor)}
              onClick={aplicarLote}
            >
              <Check size={16} strokeWidth={1.4} absoluteStrokeWidth aria-hidden="true" />
              <span>{aplicando ? "Aplicando…" : "Aplicar"}</span>
            </button>
          </div>
          <button type="button" className={`${styles.limpar} ${styles.limparDesktop}`} onClick={limparSelecao}>
            <X size={16} strokeWidth={1.4} absoluteStrokeWidth aria-hidden="true" />
            <span>Limpar seleção</span>
          </button>
        </div>
      ) : null}

      {alterandoResponsavel && marcados.length > 0 ? (
        <AlterarResponsavelEmLote
          negocios={negocios.filter((n) => marcados.includes(n.id))}
          responsaveis={responsaveis}
          aoConfirmar={async (ownerId) => {
            const ok = await acoes.emLote(marcados, { type: "owner", ownerId });
            if (ok) setSelecionados(new Set());
            return ok;
          }}
          aoVoltar={() => setAlterandoResponsavel(false)}
        />
      ) : null}

      {popupDoLote === "archive" && marcados.length > 0 ? (
        <ArquivarNegocios
          negocios={negocios.filter((n) => marcados.includes(n.id))}
          pipeline={pipeline}
          aoConcluir={(arquivados) => { arquivados.forEach((n) => acoes.atualizar(n)); tirarDaSelecao(arquivados.map((n) => n.id)); }}
          aoFechar={() => setPopupDoLote(null)}
        />
      ) : null}

      {popupDoLote === "duplicate" && marcados.length === 1 ? (
        <DuplicarNegocio
          negocio={negocios.find((n) => n.id === marcados[0])!}
          pipeline={pipeline}
          pipelines={pipelines ?? [pipeline]}
          responsaveis={responsaveis}
          aoConcluir={(novo) => { acoes.atualizar(novo); setSelecionados(new Set()); }}
          aoFechar={() => setPopupDoLote(null)}
        />
      ) : null}

      {restaurando ? (
        <RestaurarNegocio
          negocio={restaurando}
          pipeline={pipeline}
          pipelines={pipelines ?? [pipeline]}
          aoConcluir={(restaurado) => { acoes.atualizar(restaurado); tirarDaSelecao([restaurado.id]); }}
          aoFechar={() => setRestaurando(null)}
        />
      ) : null}

      {pedindoMotivo && marcados.length > 0 ? (
        <RetornarEtapaModal
          etapas={pipeline.stages.filter((etapa) => etapa.id === lote.valor).map((etapa) => ({ id: etapa.id, name: etapa.name }))}
          etapaDestinoId={lote.valor}
          comProcesso={processoSolarAtivo(pipeline)}
          aoConfirmar={async (etapaId, motivo) => {
            const ok = await acoes.emLote(marcados, { type: "stage", stageId: etapaId, note: motivo });
            if (!ok) return "Não foi possível retornar a etapa. Tente de novo.";
            setSelecionados(new Set());
            setLote((atual) => ({ ...atual, valor: "" }));
            setPedindoMotivo(false);
            return null;
          }}
          aoFechar={() => setPedindoMotivo(false)}
        />
      ) : null}

      {editandoEtiquetas && marcados.length > 0 ? (
        <EditarEtiquetasEmLote
          negocios={negocios.filter((n) => marcados.includes(n.id))}
          etiquetas={pipeline.tags}
          aoAplicar={async (adicionar, remover) => {
            // A API de lote trata uma etiqueta por chamada: `tag` adiciona e `untag` tira só de quem a tem.
            for (const tagId of adicionar) {
              if (!(await acoes.emLote(marcados, { type: "tag", tagId }))) return false;
            }
            for (const tagId of remover) {
              if (!(await acoes.emLote(marcados, { type: "untag", tagId }))) return false;
            }
            setSelecionados(new Set());
            return true;
          }}
          aoVoltar={() => setEditandoEtiquetas(false)}
        />
      ) : null}
    </div>
  );
}
