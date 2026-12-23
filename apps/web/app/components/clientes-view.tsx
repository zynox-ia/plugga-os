"use client";

import { LayoutGrid, List, Plus, Search, ChevronDown } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState, type FormEvent, type KeyboardEvent } from "react";

import { textoDoCsv, type ClientDetail, type ClientDuplicateCandidate, type ClientListItem, type ClientOwnerOption } from "@plugga/shared";

import { enviar, hrefDaFicha } from "../lib/clientes";
import { permissoesNoCrm } from "../lib/negocios";
import { useSessionUser } from "../lib/use-session-user";
import { COREOGRAFIA, entradaPadrao, useEntrada } from "../lib/movimento";
import { useFichaDoEndereco } from "../lib/use-ficha-do-endereco";
import { FichaCliente } from "./ficha-cliente";
import { InativarClientePopup } from "./clientes/ficha/inativar-cliente-popup";
import { Mascara, PainelDeEntrada } from "./entrada";
import { documentoETelefone, localDoCliente } from "./clientes/dados-do-cliente";
import { filtrosAtivos, FiltrosDeClientesModal, SEM_FILTROS, type FiltrosDeClientes } from "./clientes/filtros-de-clientes-modal";
import { contatoPrincipalDoCliente, ListaDeClientes, type OrdemDaLista } from "./clientes/lista-clientes";
import { NovoClienteModal } from "./clientes/novo-cliente-modal";
import type { SituacaoFiltrada } from "./clientes/resumo-de-clientes";
import styles from "./clientes/tela-de-clientes.module.css";
import { CardsDeClientes } from "./clientes/visualizacoes-clientes";

type Filtros = { q?: string; active?: string };

/** O que entra em cada aba: os cartões (e o vazio), ou o cartão da lista inteiro. */
const ALVOS_DA_ABA = {
  cards: { cartoes: "article, :scope > [role=status]" },
  lista: { cartoes: ":scope > div" },
} as const;

const ROTULO_CADASTRO = { todos: "Todos os clientes", pf: "Pessoa física", pj: "Pessoa jurídica" } as const;

/** Linhas por página: 6 no desktop (lista e cards); no mobile, 4 na lista e 3 nos cards (Figma 04A/04B). */
function useTelaPequena(): boolean {
  const [pequena, setPequena] = useState(false);
  useEffect(() => {
    const consulta = window.matchMedia("(max-width: 820px)");
    const atualizar = () => setPequena(consulta.matches);
    atualizar();
    consulta.addEventListener("change", atualizar);
    return () => consulta.removeEventListener("change", atualizar);
  }, []);
  return pequena;
}

/**
 * Clientes (PLU-268): cadastro único, PF ou PJ, das duas empresas. Figma 04A · Lista e 04B · Cards.
 * A busca vai para a API (`?q=`); situação, responsável, cidade e cadastro filtram a lista carregada,
 * para a contagem "42 ativos · 6 inativos" valer para todos os clientes da busca.
 */
export function ClientesView({
  itens,
  filtros,
  responsaveis,
  ficha: fichaDoServidor,
  fichaNaoEncontrada,
}: {
  itens: ClientListItem[];
  filtros: Filtros;
  responsaveis: ClientOwnerOption[];
  ficha: ClientDetail | null;
  fichaNaoEncontrada: boolean;
}) {
  const router = useRouter();
  const { usuario } = useSessionUser();
  const pode = permissoesNoCrm(usuario?.acesso, "crm.clientes");
  const [q, setQ] = useState(filtros.q ?? "");
  const [filtro, setFiltro] = useState<FiltrosDeClientes>({ ...SEM_FILTROS, situacao: filtros.active === "true" || filtros.active === "false" ? filtros.active : "todos" });
  const [filtrando, setFiltrando] = useState(false);
  const [visao, setVisao] = useState<"cards" | "lista">("cards");
  const [pagina, setPagina] = useState(1);
  const [ordem, setOrdem] = useState<OrdemDaLista>({ campo: "nome", direcao: "asc" });
  const [selecionando, setSelecionando] = useState(false);
  const [selecionados, setSelecionados] = useState<ReadonlySet<string>>(new Set());
  const [criando, setCriando] = useState(false);
  const [avisos, setAvisos] = useState<ClientDuplicateCandidate[]>([]);
  const [clientes, setClientes] = useState(itens);
  const [erroSituacao, setErroSituacao] = useState<string | null>(null);
  const [inativando, setInativando] = useState<{ clientes: ClientListItem[]; rotulo: string } | null>(null);
  const abasRef = useRef<HTMLDivElement>(null);
  const pendentesRef = useRef(new Set<string>());
  const [pendentes, setPendentes] = useState<ReadonlySet<string>>(new Set());
  const telaPequena = useTelaPequena();
  const porPagina = telaPequena ? (visao === "cards" ? 3 : 4) : 6;
  const raiz = useRef<HTMLDivElement>(null);
  useEntrada(raiz, (passos) => entradaPadrao(passos, COREOGRAFIA.tela), { rota: "/clientes" });

  useEffect(() => { setQ(filtros.q ?? ""); }, [filtros.q]);
  useEffect(() => setClientes(itens), [itens]);

  const cidades = useMemo(() => [...new Set(clientes.map((cliente) => cliente.city).filter((cidade): cidade is string => Boolean(cidade)))].sort((a, b) => a.localeCompare(b, "pt-BR")), [clientes]);
  const foraDaSituacao = useMemo(() => clientes.filter((cliente) => (filtro.cadastro === "todos" || cliente.personType === filtro.cadastro)
    && (filtro.responsavel === "todos" || cliente.owner?.id === filtro.responsavel)
    && (filtro.cidade === "todas" || cliente.city === filtro.cidade)), [clientes, filtro.cadastro, filtro.responsavel, filtro.cidade]);
  const visiveis = useMemo(() => foraDaSituacao.filter((cliente) => filtro.situacao === "todos" || cliente.active === (filtro.situacao === "true")), [foraDaSituacao, filtro.situacao]);
  const resumo = { total: visiveis.length, ativos: foraDaSituacao.filter((cliente) => cliente.active).length, inativos: foraDaSituacao.filter((cliente) => !cliente.active).length };
  const filtrado = Boolean(q.trim()) || filtrosAtivos(filtro) > 0;
  const outrosFiltros = filtrosAtivos({ ...filtro, cadastro: "todos" });

  function buscar(evento: FormEvent) {
    evento.preventDefault();
    setPagina(1);
    router.push(hrefDaFicha(null, { q: q.trim() || undefined, active: filtro.situacao === "todos" ? undefined : filtro.situacao }));
  }

  function limpar() {
    setQ("");
    setFiltro(SEM_FILTROS);
    setPagina(1);
    router.push("/clientes");
  }

  function aplicarFiltros(novos: FiltrosDeClientes) {
    setFiltro(novos);
    setFiltrando(false);
    setPagina(1);
  }

  function mudarSituacaoFiltrada(situacao: SituacaoFiltrada) {
    setFiltro((atual) => ({ ...atual, situacao }));
    setPagina(1);
  }

  function abrir(id: string) {
    setAvisos([]);
    router.push(hrefDaFicha(id, filtros), { scroll: false });
  }

  const [ficha, fechar] = useFichaDoEndereco("cliente", fichaDoServidor, hrefDaFicha(null, filtros));
  function fecharFicha() {
    setAvisos([]);
    fechar();
  }

  async function alterarSituacao(cliente: ClientListItem, ativar: boolean, motivo?: string): Promise<boolean> {
    if (pendentesRef.current.has(cliente.id)) return false;
    pendentesRef.current.add(cliente.id);
    setPendentes(new Set(pendentesRef.current));
    const resposta = await enviar<ClientDetail>(`/api/clientes/${cliente.id}/${ativar ? "activate" : "inactivate"}`, "POST", motivo ? { reason: motivo } : {});
    if (resposta.ok) {
      setClientes((atuais) => atuais.map((item) => item.id === cliente.id ? { ...item, active: resposta.dados.active, updatedAt: resposta.dados.updatedAt } : item));
    } else {
      setErroSituacao(`Não foi possível alterar a situação de ${cliente.name}: ${resposta.erro.mensagem}`);
    }
    pendentesRef.current.delete(cliente.id);
    setPendentes(new Set(pendentesRef.current));
    return resposta.ok;
  }

  /** Ativar é direto; inativar passa pelo pop-up de confirmação com o motivo (Figma 05A · Inativar cliente). */
  async function mudarSituacao(cliente: ClientListItem) {
    setErroSituacao(null);
    if (cliente.active) return setInativando({ clientes: [cliente], rotulo: cliente.name });
    if (await alterarSituacao(cliente, true)) router.refresh();
  }

  async function aplicarEmLote(acao: "inativar" | "ativar", marcados: ClientListItem[]) {
    setErroSituacao(null);
    const alvo = marcados.filter((cliente) => cliente.active === (acao === "inativar"));
    if (acao === "inativar" && alvo.length > 0) return setInativando({ clientes: alvo, rotulo: alvo.length === 1 ? alvo[0]!.name : `${alvo.length} clientes` });
    for (const cliente of alvo) await alterarSituacao(cliente, true);
    setSelecionados(new Set());
    router.refresh();
  }

  async function confirmarInativacao(motivo: string) {
    if (!inativando) return;
    const { clientes: alvo } = inativando;
    setInativando(null);
    for (const cliente of alvo) await alterarSituacao(cliente, false, motivo);
    setSelecionados(new Set());
    router.refresh();
  }

  function exportar(marcados: ClientListItem[]) {
    const linhas = [
      ["Cliente", "Tipo", "Documento e telefone", "E-mail", "Contato principal", "Cidade/UF", "Responsável", "Situação"],
      ...marcados.map((cliente) => [
        cliente.name, cliente.personType === "pj" ? "Pessoa jurídica" : "Pessoa física", documentoETelefone(cliente), cliente.email ?? "",
        contatoPrincipalDoCliente(cliente).nome, localDoCliente(cliente) ?? "", cliente.owner?.name ?? "", cliente.active ? "Ativo" : "Inativo",
      ]),
    ];
    const blob = new Blob([textoDoCsv(linhas)], { type: "text/csv;charset=utf-8" });
    const endereco = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = endereco;
    link.download = "clientes.csv";
    link.click();
    URL.revokeObjectURL(endereco);
  }

  function alternarSelecao() {
    setSelecionando((atual) => !atual);
    setSelecionados(new Set());
  }

  function selecionarPelosCards() {
    setVisao("lista");
    setSelecionando(true);
    setSelecionados(new Set());
  }

  function navegarAbas(evento: KeyboardEvent) {
    if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(evento.key)) return;
    evento.preventDefault();
    const proxima = evento.key === "Home" ? "cards" : evento.key === "End" ? "lista" : visao === "cards" ? "lista" : "cards";
    trocarVisao(proxima);
    abasRef.current?.querySelector<HTMLButtonElement>(`#clientes-visao-${proxima}`)?.focus();
  }

  function trocarVisao(nova: "cards" | "lista") {
    setVisao(nova);
    setPagina(1);
  }

  return (
    <div ref={raiz} className={styles.pagina} data-plg-raiz="" data-plg-aguarda="">
      <header className={styles.cabecalho}>
        <div className={styles.titulos}>
          <h1 className={styles.titulo}><Mascara>Clientes</Mascara></h1>
          <p className={styles.descricao}><Mascara>Consulte clientes, contatos e responsáveis.</Mascara></p>
        </div>
        <div className={styles.acoes}>
          <form className={`${styles.busca} plg-item-topo`} onSubmit={buscar} role="search" aria-label="Buscar clientes">
            <button type="submit" aria-label="Buscar clientes"><Search size={18} strokeWidth={1.3} absoluteStrokeWidth aria-hidden="true" /></button>
            <input id="clientes-busca" aria-label="Buscar cliente" type="search" maxLength={150} value={q} onChange={(evento) => { setQ(evento.target.value); setPagina(1); }} placeholder={telaPequena ? "Buscar cliente…" : "Buscar cliente, documento ou contato…"} />
          </form>
          {pode.criar ? <button type="button" className={`${styles.botaoPrimario} plg-item-topo`} onClick={() => setCriando(true)} aria-label="+ Novo cliente"><Plus size={16} strokeWidth={1.4} absoluteStrokeWidth aria-hidden="true" />Novo cliente</button> : null}
        </div>
      </header>

      <div className={`${styles.navegacao} plg-item-topo`}>
        <div ref={abasRef} className={styles.visoes} role="tablist" aria-label="Visualização de clientes" onKeyDown={navegarAbas}>
          <button type="button" id="clientes-visao-cards" className={styles.opcaoDeVisao} role="tab" aria-selected={visao === "cards"} aria-controls="clientes-cards" tabIndex={visao === "cards" ? 0 : -1} onClick={() => trocarVisao("cards")}><LayoutGrid size={15} strokeWidth={1.3} absoluteStrokeWidth aria-hidden="true" />Cards</button>
          <button type="button" id="clientes-visao-lista" className={styles.opcaoDeVisao} role="tab" aria-selected={visao === "lista"} aria-controls="clientes-lista" tabIndex={visao === "lista" ? 0 : -1} onClick={() => trocarVisao("lista")}><List size={15} strokeWidth={1.3} absoluteStrokeWidth aria-hidden="true" />Lista</button>
        </div>
        <button type="button" className={styles.chipDeFiltro} aria-haspopup="dialog" aria-label={`Filtros de clientes: ${ROTULO_CADASTRO[filtro.cadastro]}${outrosFiltros ? `, mais ${outrosFiltros} filtro${outrosFiltros > 1 ? "s" : ""}` : ""}`} onClick={() => setFiltrando(true)}>
          <i aria-hidden="true" />Tipo de pessoa<span>· {ROTULO_CADASTRO[filtro.cadastro]}{outrosFiltros ? ` +${outrosFiltros}` : ""}</span>
          <ChevronDown size={16} strokeWidth={1.3} absoluteStrokeWidth aria-hidden="true" />
        </button>
      </div>

      {erroSituacao ? <p className={styles.avisoDeErro} role="alert">{erroSituacao}</p> : null}
      {fichaNaoEncontrada ? <p className={styles.avisoDeErro} role="status">Cliente não encontrado. O link pode estar errado ou você não tem acesso a ele.</p> : null}

      {(["cards", "lista"] as const).map((aba) => <section key={aba} id={`clientes-${aba}`} className={styles.painel} role="tabpanel" aria-labelledby={`clientes-visao-${aba}`} hidden={visao !== aba}>
        {visao === aba ? <PainelDeEntrada key={aba} alvos={ALVOS_DA_ABA[aba]}>
          {aba === "cards" ? <CardsDeClientes itens={visiveis} pagina={pagina} porPagina={porPagina} aoMudarPagina={setPagina} ordem={ordem} aoAbrir={abrir} resumo={resumo} situacao={filtro.situacao} aoMudarSituacaoFiltrada={mudarSituacaoFiltrada}
            aoSelecionar={selecionarPelosCards} podeCriar={pode.criar} filtrado={filtrado} aoLimparFiltros={limpar} />
            : <ListaDeClientes itens={visiveis} pagina={pagina} porPagina={porPagina} aoMudarPagina={setPagina} ordem={ordem} aoMudarOrdem={setOrdem} aoAbrir={abrir} aoMudarSituacao={mudarSituacao} pendentes={pendentes} podeEditar={pode.editar} podeCriar={pode.criar}
              resumo={resumo} situacao={filtro.situacao} aoMudarSituacaoFiltrada={mudarSituacaoFiltrada} selecionando={selecionando} aoAlternarSelecao={alternarSelecao} selecionados={selecionados} aoMudarSelecionados={setSelecionados}
              aoAplicarEmLote={aplicarEmLote} aoExportar={exportar} filtrado={filtrado} aoLimparFiltros={limpar} />}
        </PainelDeEntrada> : null}
      </section>)}

      {inativando ? <InativarClientePopup nome={inativando.rotulo} ocupado={false} aoConfirmar={confirmarInativacao} aoVoltar={() => setInativando(null)} /> : null}

      {filtrando ? <FiltrosDeClientesModal filtros={filtro} responsaveis={responsaveis} cidades={cidades} aoAplicar={aplicarFiltros} aoFechar={() => setFiltrando(false)} /> : null}

      {criando ? (
        <NovoClienteModal
          responsaveis={responsaveis}
          aoCancelar={() => setCriando(false)}
          aoVerCadastro={(id) => { setCriando(false); abrir(id); }}
          aoCriar={(resposta) => {
            setCriando(false);
            setAvisos(resposta.duplicateCandidates);
            router.push(hrefDaFicha(resposta.client.id, filtros), { scroll: false });
            router.refresh();
          }}
        />
      ) : null}

      {ficha ? <FichaCliente key={ficha.id} cliente={ficha} responsaveis={responsaveis} avisos={avisos} aoFechar={fecharFicha} /> : null}
    </div>
  );
}
