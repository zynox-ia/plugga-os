"use client";

import type { CompanyKey, ListaDasNotas, NotaFiscalDetalhada, OpcoesDoFinanceiro, ResumoDoLadoDasNotas } from "@plugga/shared";
import type { LucideIcon } from "lucide-react";
import { ArrowDownLeft, ArrowUpRight, Building2, FileCode2, FileText, Filter, LayoutGrid, Link2, List, Paperclip, ReceiptText, TriangleAlert } from "lucide-react";
import { useSearchParams } from "next/navigation";
import { useEffect, useRef, useState, type CSSProperties, type FormEvent, type KeyboardEvent } from "react";

import { valorEmReais } from "../../lib/compras";
import {
  consultaDasNotas,
  depoisDaLeitura,
  depoisDaMaisNotas,
  localDaContraparte,
  notaApareceNosFiltros,
  notaDaApi,
  periodosDasNotas,
  enfileirarGravacao,
  estadoDoEnderecoDasNotas,
  quantasNotas,
  reconhecerGravacao,
  visoesDasNotas,
  ROTULO_DO_PERIODO_DAS_NOTAS,
  ROTULO_DO_TIPO_DA_NOTA,
  temFiltroNasNotas,
  tiposDaNota,
  type FiltrosDasNotas,
  type LeituraDasNotas,
  type VisaoDasNotas,
  type NotaFiscal,
  type PeriodoDasNotas,
  type TipoDaNota,
} from "../../lib/notas-fiscais";
import { listarNotas } from "../../lib/notas-fiscais-api";
import { escreverIntervaloNaUrl, type IntervaloLivre } from "../../lib/periodo-livre";
import estilosClientes from "../clientes/tela-clientes.module.css";
import estilosLista from "../pipelines/lista-de-negocios.module.css";
import estilosPipelines from "../pipelines/tela-pipelines.module.css";
import { ShellCard, ShellTable } from "../plugga-shell";
import { EmpresaComPonto, PontoDaEmpresa } from "../suprimentos/empresa";
import { FiltroComBusca } from "../suprimentos/menu-com-busca";
import { FiltroDePeriodo, type EscolhaDePeriodo } from "../filtro-de-periodo";
import { CardsDasNotasFiscais } from "./cards-das-notas-fiscais";
import { Button, IconPlus, IconSearch, Skeleton } from "../ui";
import { proximaNotaAposExcluir } from "../../lib/notas-fiscais-acoes";
import { AcoesDaNotaFiscal } from "./acoes-da-nota-fiscal";
import { AdicionarNotaFiscal } from "./adicionar-nota-fiscal";
import { CancelarNotaFiscal, ExcluirNotaFiscal } from "./confirmar-da-nota-fiscal";
import { EngrenagemDoFinanceiro } from "./engrenagem-do-financeiro";
import { FichaDaNotaFiscal } from "./ficha-da-nota-fiscal";
import estilosLancamentos from "./lancamentos.module.css";
import styles from "./notas-fiscais.module.css";

const LADO: Record<TipoDaNota, { icone: typeof ArrowDownLeft; descricao: string }> = {
  entrada: { icone: ArrowDownLeft, descricao: "Emitidas para clientes" },
  saida: { icone: ArrowUpRight, descricao: "Recebidas de fornecedores" },
};

const VISOES: Record<VisaoDasNotas, { rotulo: string; icone: LucideIcon }> = { cards: { rotulo: "Cards", icone: LayoutGrid }, lista: { rotulo: "Lista", icone: List } };
const diaLegivel = (dia: string) => dia.split("-").reverse().join("/");

const SEM_RESUMO: ResumoDoLadoDasNotas = { quantidade: 0, total: "0.00", semLancamento: 0, semArquivo: 0 };

/**
 * Notas fiscais (PLU-361): o seletor Entradas / Saídas com o resumo de cada lado, a lista do lado escolhido com filtros
 * de empresa, período (atalhos ou De e Até) e busca, a ficha com o histórico, "Adicionar nota fiscal" e as ações
 * de editar, cancelar e excluir. Tudo vem da API: a primeira lista chega do servidor, e cada mudança de lado ou filtro
 * pede de novo (com os estados de carregando, erro e vazio). O que cada pessoa pode fazer com uma nota é da API (`nota.pode`).
 */
export function NotasFiscaisView({ hoje, ladoInicial, intervaloInicial, visaoInicial = "lista", opcoes, inicial }: {
  hoje: string;
  ladoInicial: TipoDaNota;
  /** O período personalizado do endereço (?de=…&ate=…), já validado. */
  intervaloInicial?: IntervaloLivre | null;
  /** A visão do endereço (?visao=cards|lista), já validada; a Lista é a padrão. */
  visaoInicial?: VisaoDasNotas;
  opcoes: OpcoesDoFinanceiro | null;
  /** A primeira lista, lida no servidor com o lado e o período do endereço; `erro` quando a leitura falhou. */
  inicial: { lista: ListaDasNotas | null; erro: string | null };
}) {
  const filtrosIniciais: FiltrosDasNotas = intervaloInicial ? { intervalo: intervaloInicial } : {};
  // A lista, as notas e o erro andam juntos: uma leitura que falha sob um filtro novo tira a lista anterior (lib/notas-fiscais: depoisDaLeitura).
  const [leitura, setLeitura] = useState<LeituraDasNotas>(() => ({ chave: JSON.stringify([ladoInicial, filtrosIniciais, 0]), lista: inicial.lista, notas: inicial.lista?.itens.map(notaDaApi) ?? [], erro: inicial.erro }));
  const { lista, notas, erro: erroDaLista } = leitura;
  const setNotas = (muda: (atuais: NotaFiscal[]) => NotaFiscal[]) => setLeitura((a) => ({ ...a, notas: muda(a.notas) }));
  const [carregando, setCarregando] = useState(false);
  const [carregandoMais, setCarregandoMais] = useState(false);
  const [versao, setVersao] = useState(0);
  const [lado, setLado] = useState<TipoDaNota>(ladoInicial);
  const [filtros, setFiltros] = useState<FiltrosDasNotas>(filtrosIniciais);
  const [visao, setVisao] = useState<VisaoDasNotas>(visaoInicial);
  const [busca, setBusca] = useState("");
  const [aberta, setAberta] = useState<string | null>(null);
  const [editando, setEditando] = useState<string | null>(null);
  const [cancelando, setCancelando] = useState<string | null>(null);
  const [excluindo, setExcluindo] = useState<string | null>(null);
  const [adicionando, setAdicionando] = useState(false);
  const [aviso, setAviso] = useState<string | null>(null);
  const [destaque, setDestaque] = useState<string | null>(null);
  // O endereço manda também depois da primeira vez: uma navegação suave para outros parâmetros
  // (?lado, ?visao, ?de, ?ate) atualiza a tela sem remontá-la. As gravações da própria tela
  // (history.replaceState) voltam pelo mesmo caminho e são reconhecidas em `gravadas`.
  const enderecoAtual = useSearchParams();
  const chaveDoEndereco = enderecoAtual.toString();
  const gravadas = useRef<string[]>([]);
  useEffect(() => {
    const { propria, fila } = reconhecerGravacao(gravadas.current, chaveDoEndereco, new URL(window.location.href).searchParams.toString());
    gravadas.current = fila;
    if (propria) return;
    const doEndereco = estadoDoEnderecoDasNotas(new URLSearchParams(chaveDoEndereco));
    setLado(doEndereco.lado);
    setVisao(doEndereco.visao);
    setFiltros((atuais) => {
      const mesmo = atuais.intervalo?.de === doEndereco.intervalo?.de && atuais.intervalo?.ate === doEndereco.intervalo?.ate;
      if (mesmo) return atuais;
      const resto: FiltrosDasNotas = { ...atuais };
      delete resto.intervalo;
      return doEndereco.intervalo ? { ...resto, intervalo: doEndereco.intervalo } : resto;
    });
  }, [chaveDoEndereco]);
  const seletorRef = useRef<HTMLDivElement>(null);
  const visoesRef = useRef<HTMLDivElement>(null);
  const listaRef = useRef<HTMLElement>(null);
  // A lista que a tela já tem vale para esta chave (lado, filtros e versão); mudou a chave, pede de novo.
  const chave = JSON.stringify([lado, filtros, versao]);
  // A chave que a tela quer AGORA: a resposta de qualquer leitura ou "Ver mais" de outra chave é descartada (lib: depoisDaLeitura).
  const chaveVigente = useRef(chave);
  chaveVigente.current = chave;
  const maisEmVoo = useRef<AbortController | null>(null);
  const dadosDa = useRef<string | null>(inicial.lista || inicial.erro ? JSON.stringify([ladoInicial, filtrosIniciais, 0]) : null);
  // Depois de salvar, cancelar ou excluir, a lista se atualiza por baixo, sem trocar pelo "carregando".
  const silencioso = useRef(false);
  const recarregar = (emSilencio = true) => { silencioso.current = emSilencio; setVersao((v) => v + 1); };
  useEffect(() => {
    if (dadosDa.current === chave) return;
    const aborto = new AbortController();
    const calado = silencioso.current;
    silencioso.current = false;
    // Uma leitura nova (outro filtro ou a releitura por baixo) deixa para trás o "Ver mais" que estava em voo.
    maisEmVoo.current?.abort();
    maisEmVoo.current = null;
    setCarregandoMais(false);
    if (!calado) { setCarregando(true); setLeitura((a) => ({ ...a, chave, erro: null })); }
    void listarNotas(consultaDasNotas(lado, filtros, hoje), aborto.signal).then((r) => {
      if (aborto.signal.aborted) return;
      setCarregando(false);
      if (r.ok) dadosDa.current = chave;
      setLeitura((a) => depoisDaLeitura(a, r.ok ? { ok: true, chave, lista: r.dados, notas: r.dados.itens.map(notaDaApi) } : { ok: false, chave, mensagem: r.erro.mensagem }, calado, chaveVigente.current));
    });
    return () => aborto.abort();
  }, [chave, hoje]);
  /** "Ver mais": as próximas notas do mesmo recorte, depois das que a tela já mostra. */
  async function verMais() {
    if (carregandoMais) return;
    const doPedido = chave;
    const aborto = new AbortController();
    maisEmVoo.current = aborto;
    setCarregandoMais(true);
    const r = await listarNotas(consultaDasNotas(lado, filtros, hoje, notas.length), aborto.signal);
    // Trocou o filtro (ou releu) no meio: o efeito já abortou este pedido e limpou o "carregando"; a resposta que ficou para trás não vale.
    if (aborto.signal.aborted) return;
    maisEmVoo.current = null;
    setCarregandoMais(false);
    // Falhou: a lista de agora segue como está (é do mesmo filtro) e o botão continua ali para tentar de novo.
    if (!r.ok) return;
    setLeitura((a) => depoisDaMaisNotas(a, { chave: doPedido, lista: r.dados, novas: r.dados.itens.map(notaDaApi) }, chaveVigente.current));
  }
  useEffect(() => { if (!aviso) return; const t = setTimeout(() => setAviso(null), 6000); return () => clearTimeout(t); }, [aviso]);
  useEffect(() => { if (!destaque) return; const t = setTimeout(() => setDestaque(null), 4000); return () => clearTimeout(t); }, [destaque]);

  const doLado = notas;
  const filtrado = temFiltroNasNotas(filtros);
  const resumoDe = (tipo: TipoDaNota): ResumoDoLadoDasNotas | null => (lista ? (tipo === "entrada" ? lista.resumo.entradas : lista.resumo.saidas) ?? SEM_RESUMO : null);
  const rotulos = ROTULO_DO_TIPO_DA_NOTA[lado];

  function escolherLado(tipo: TipoDaNota) {
    setLado(tipo);
    // O lado vai no endereço (?lado=saidas), sem recarregar: dá para mandar o link.
    const url = new URL(window.location.href);
    if (tipo === "saida") url.searchParams.set("lado", "saidas"); else url.searchParams.delete("lado");
    gravar(url);
  }
  /** Grava o endereço sem recarregar e anota a chave, para o efeito acima não tratá-la como navegação de fora. */
  function gravar(url: URL) {
    gravadas.current = enfileirarGravacao(gravadas.current, new URL(window.location.href).searchParams.toString(), url.searchParams.toString());
    window.history.replaceState(null, "", url);
  }
  function escolherVisao(nova: VisaoDasNotas) {
    setVisao(nova);
    // A visão vai no endereço (?visao=cards); a Lista, que é a padrão, não precisa dele.
    const url = new URL(window.location.href);
    if (nova === "cards") url.searchParams.set("visao", "cards"); else url.searchParams.delete("visao");
    gravar(url);
  }
  function navegarVisoes(evento: KeyboardEvent) {
    if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(evento.key)) return;
    evento.preventDefault();
    const i = visoesDasNotas.indexOf(visao);
    const proxima = visoesDasNotas[evento.key === "Home" ? 0 : evento.key === "End" ? visoesDasNotas.length - 1 : (i + (evento.key === "ArrowRight" ? 1 : visoesDasNotas.length - 1)) % visoesDasNotas.length]!;
    escolherVisao(proxima);
    visoesRef.current?.querySelector<HTMLButtonElement>(`#notas-visao-${proxima}`)?.focus();
  }
  function navegarLados(evento: KeyboardEvent) {
    if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(evento.key)) return;
    evento.preventDefault();
    const proximo = evento.key === "Home" ? "entrada" : evento.key === "End" ? "saida" : lado === "entrada" ? "saida" : "entrada";
    escolherLado(proximo);
    seletorRef.current?.querySelector<HTMLButtonElement>(`#notas-lado-${proximo}`)?.focus();
  }
  const mudarFiltros = (parcial: Partial<FiltrosDasNotas>) => setFiltros((atuais) => {
    const novos = { ...atuais, ...parcial };
    for (const chave of Object.keys(novos) as (keyof FiltrosDasNotas)[]) if (!novos[chave]) delete novos[chave];
    return novos;
  });
  function buscar(evento: FormEvent) { evento.preventDefault(); mudarFiltros({ busca: busca.trim() || undefined }); }
  // O período personalizado vai no endereço (?de=…&ate=…), como o lado: dá para mandar o link.
  function gravarIntervalo(intervalo: IntervaloLivre | null) {
    const url = new URL(window.location.href);
    escreverIntervaloNaUrl(url, intervalo);
    gravar(url);
  }
  const mudarPeriodo = (escolha: EscolhaDePeriodo) => { mudarFiltros({ periodo: (escolha.atalho || undefined) as PeriodoDasNotas | undefined, intervalo: escolha.intervalo ?? undefined }); gravarIntervalo(escolha.intervalo); };
  const limpar = () => { setBusca(""); setFiltros({}); gravarIntervalo(null); };

  /** Adicionar: a nota nova tem de aparecer, então o lado dela entra e os filtros que a esconderiam saem; a lista se atualiza. */
  function adicionada(detalhada: NotaFiscalDetalhada) {
    const nota = notaDaApi(detalhada);
    setAdicionando(false);
    const mudaDeLado = nota.tipo !== lado;
    const esconde = !notaApareceNosFiltros(nota, filtros, hoje);
    if (mudaDeLado) escolherLado(nota.tipo);
    if (esconde) limpar();
    if (!mudaDeLado && !esconde) recarregar();
    setDestaque(nota.id);
    setAviso("Nota fiscal adicionada.");
  }

  /** Editar: a nota atualizada volta para o mesmo lugar da lista, destacada; o filtro que a esconderia sai. */
  function editada(detalhada: NotaFiscalDetalhada) {
    const nota = notaDaApi(detalhada);
    setNotas((atuais) => atuais.map((n) => (n.id === nota.id ? nota : n)));
    setEditando(null);
    if (!notaApareceNosFiltros(nota, filtros, hoje)) limpar(); else recarregar();
    setDestaque(nota.id);
    setAviso("Nota fiscal atualizada.");
  }
  /** Cancelar: a nota fica na lista, cancelada (sai dos totais e do vínculo). */
  function cancelada(detalhada: NotaFiscalDetalhada) {
    const nota = notaDaApi(detalhada);
    setNotas((atuais) => atuais.map((n) => (n.id === nota.id ? nota : n)));
    setCancelando(null);
    setAviso("Nota fiscal cancelada.");
    recarregar();
  }
  /** Excluir: o foco vai para a nota seguinte (ou a anterior); sem nenhuma, para o primeiro botão da área (o do estado vazio). */
  function excluida(id: string) {
    const proxima = proximaNotaAposExcluir(doLado.map((n) => n.id), id);
    setNotas((atuais) => atuais.filter((n) => n.id !== id));
    setExcluindo(null);
    if (aberta === id) setAberta(null);
    setAviso("Nota fiscal excluída.");
    recarregar();
    requestAnimationFrame(() => requestAnimationFrame(() => {
      const alvo = (proxima ? listaRef.current?.querySelector<HTMLElement>(`[data-nota="${proxima}"] button`) : null) ?? listaRef.current?.querySelector<HTMLElement>("button");
      alvo?.focus();
    }));
  }
  // A nota que acabou de ser salva vai para o meio da tela quando a lista a traz.
  const rolou = useRef<string | null>(null);
  useEffect(() => {
    if (!destaque || rolou.current === destaque || !notas.some((n) => n.id === destaque)) return;
    rolou.current = destaque;
    requestAnimationFrame(() => listaRef.current?.querySelector(`[data-nota="${destaque}"]`)?.scrollIntoView({ block: "center", behavior: "smooth" }));
  }, [destaque, notas]);

  const empresas = [{ value: "", label: "Todas as empresas", icon: <Building2 /> }, { value: "plugga", label: "Plugga", icon: <PontoDaEmpresa empresa="plugga" /> }, { value: "waze", label: "Waze Energia", icon: <PontoDaEmpresa empresa="waze" /> }];
  const atalhosDePeriodo = periodosDasNotas.map((p) => ({ value: p, label: ROTULO_DO_PERIODO_DAS_NOTAS[p] }));
  const notaAberta = aberta ? notas.find((n) => n.id === aberta) ?? null : null;
  const notaEmEdicao = editando ? notas.find((n) => n.id === editando) ?? null : null;
  const notaEmCancelamento = cancelando ? notas.find((n) => n.id === cancelando) ?? null : null;
  const notaEmExclusao = excluindo ? notas.find((n) => n.id === excluindo) ?? null : null;

  const carregandoLista = carregando ? <div className="lista-negocios-vazia" aria-busy="true"><Skeleton label="Carregando as notas fiscais" /></div> : null;
  const comFalha = !carregando && erroDaLista && notas.length === 0 ? <div className="lista-negocios-vazia" role="alert">
    <div className="lista-negocios-vazia-icone" aria-hidden="true"><TriangleAlert size={22} /></div>
    <h3 className="lista-negocios-vazia-titulo">Não foi possível carregar as notas fiscais</h3>
    <p className="lista-negocios-vazia-desc">{erroDaLista}</p>
    <Button variant="secondary" size="sm" onClick={() => recarregar(false)}>Tentar de novo</Button>
  </div> : null;
  const vazio = carregandoLista ?? comFalha ?? (doLado.length === 0 ? <div className="lista-negocios-vazia" role="status">
    <div className="lista-negocios-vazia-icone" aria-hidden="true">{filtrado ? <Filter size={22} /> : <ReceiptText size={22} />}</div>
    <h3 className="lista-negocios-vazia-titulo">{filtrado ? `Nenhuma ${rotulos.singular} com esses filtros` : `Nenhuma ${rotulos.singular} ainda`}</h3>
    <p className="lista-negocios-vazia-desc">{filtrado
      ? "Experimente outra busca, outro período ou outra empresa."
      : lado === "entrada"
        ? "Aqui ficam as notas que a Plugga e a Waze Energia emitem para os clientes. Registre a primeira com o PDF ou o XML."
        : "Aqui ficam as notas que os fornecedores emitem para a Plugga e a Waze Energia. Registre a primeira com o PDF ou o XML."}</p>
    {filtrado ? <Button variant="secondary" size="sm" onClick={limpar}>Limpar filtros</Button> : null}
  </div> : null);

  return <div className={`${estilosClientes.pagina} ${styles.pagina}`}>
    <header className={`${estilosPipelines.cabecalho} ${styles.cabecalho}`}>
      <div className={estilosPipelines.tituloGrupo}>
        <h1 className={estilosPipelines.titulo}>Notas fiscais</h1>
        <h2 className={`${estilosPipelines.subtitulo} ${styles.subtitulo}`}>
          {filtros.empresa ? `Notas de entrada e de saída da ${filtros.empresa === "plugga" ? "Plugga" : "Waze Energia"}.` : "Notas de entrada e de saída das duas empresas."}
        </h2>
      </div>
      <div className={`${estilosPipelines.acoes} ${styles.acoes}`}>
        <Button className={styles.adicionar} icon={<IconPlus />} onClick={() => setAdicionando(true)}>Adicionar nota fiscal</Button>
        {opcoes ? <EngrenagemDoFinanceiro opcoes={opcoes} /> : null}
      </div>
    </header>

    <div ref={seletorRef} className={styles.seletor} role="tablist" aria-label="Notas de entrada ou de saída" onKeyDown={navegarLados}>
      {tiposDaNota.map((tipo) => {
        const { icone: Icone, descricao } = LADO[tipo];
        const deste = resumoDe(tipo);
        return <button key={tipo} type="button" role="tab" id={`notas-lado-${tipo}`} aria-selected={lado === tipo} aria-controls="notas-lista"
          tabIndex={lado === tipo ? 0 : -1} className={`${styles.lado} ${tipo === "entrada" ? styles.ladoEntrada : styles.ladoSaida}`} onClick={() => escolherLado(tipo)}>
          <span className={styles.ladoIcone} aria-hidden="true"><Icone size={18} /></span>
          <span className={styles.ladoTexto}>
            <span className={styles.ladoNome}>{ROTULO_DO_TIPO_DA_NOTA[tipo].lado}</span>
            <span className={styles.ladoDescricao}>{descricao}</span>
          </span>
          <span className={styles.ladoNumeros}>
            <span className={styles.ladoTotal}>{deste ? valorEmReais(deste.total) : "—"}</span>
            <span className={styles.ladoQuantidade}>{deste ? quantasNotas(deste.quantidade) : "Sem leitura"}</span>
          </span>
        </button>;
      })}
    </div>

    <div className={styles.barra} role="group" aria-label="Visualização, busca e filtros das notas">
      <div className={styles.ladoEsquerdo}>
      <div ref={visoesRef} className={`${estilosPipelines.visoes} ${estilosClientes.abas} ${estilosLancamentos.abas} ${styles.abas}`} role="tablist" aria-label="Visualização das notas" onKeyDown={navegarVisoes}>
        {visoesDasNotas.map((id) => {
          const { rotulo, icone: Icone } = VISOES[id];
          return <button key={id} type="button" id={`notas-visao-${id}`} className="ui-tab" role="tab" aria-selected={visao === id} aria-controls="notas-lista"
            tabIndex={visao === id ? 0 : -1} onClick={() => escolherVisao(id)}><Icone size={15} aria-hidden="true" />{rotulo}</button>;
        })}
      </div>
      <form className={`equipe-busca ${styles.busca}`} onSubmit={buscar} role="search" aria-label="Buscar notas fiscais">
        <button type="submit" className={estilosClientes.botaoBusca} aria-label="Buscar"><IconSearch className="equipe-busca-icon" /></button>
        <input className="equipe-busca-input" type="search" maxLength={120} aria-label={`Buscar por número ou ${rotulos.contraparte.toLowerCase()}`} value={busca}
          onChange={(e) => { setBusca(e.target.value); if (!e.target.value) mudarFiltros({ busca: undefined }); }}
          placeholder={`Buscar número ou ${rotulos.contraparte.toLowerCase()}…`} />
      </form>
      </div>
      {/* Filtros minimalistas: o visual vem do CSS local (.filtros), sem mudar o FiltroComBusca compartilhado. */}
      <div className={styles.filtros}>
        <FiltroComBusca label="Empresa" icon={<Building2 />} semFiltro="" value={filtros.empresa ?? ""} options={empresas} classeDoPainel={styles.painelDoFiltro}
          onChange={(v) => mudarFiltros({ empresa: (v || undefined) as CompanyKey | undefined })} />
        <FiltroDePeriodo hoje={hoje} classeDoPainel={styles.painelDoFiltro} atalhos={atalhosDePeriodo} atalho={filtros.periodo ?? ""} intervalo={filtros.intervalo ?? null} aoMudar={mudarPeriodo} />
        {filtrado ? <Button variant="secondary" size="sm" onClick={limpar}>Limpar</Button> : null}
      </div>
    </div>

    {aviso ? <p className="aviso aviso--sucesso" role="status">{aviso}</p> : null}

    <section ref={listaRef} id="notas-lista" role="tabpanel" aria-labelledby={`notas-lado-${lado}`} aria-busy={carregando || undefined} className={visao === "lista" ? styles.conteudoLista : styles.conteudo}>
      {vazio ?? (visao === "cards" ? <CardsDasNotasFiscais notas={doLado} destaque={destaque} aoAbrir={setAberta} aoEditar={setEditando} aoCancelar={setCancelando} aoExcluir={setExcluindo} /> : <div className={`lista-negocios ${estilosLista.lista} ${estilosLancamentos.lista} ${styles.lista}`}>
        <ShellCard className="table-card lista-negocios-card">
          <div className={estilosLista.rolagemTabela} role="region" aria-label={`Notas de ${lado === "entrada" ? "entrada" : "saída"}: ${quantasNotas(doLado.length).toLowerCase()}`}>
            <ShellTable caption={`Notas fiscais de ${lado === "entrada" ? "entrada" : "saída"}`}>
              <thead><tr>
                <th scope="col">Nota</th><th scope="col">{rotulos.contraparte}</th><th scope="col">Valor</th>
                <th scope="col">Lançamento</th><th scope="col">Arquivo</th><th scope="col">Ações</th>
              </tr></thead>
              <tbody>{doLado.map((nota, indice) => <tr key={nota.id} data-nota={nota.id} data-selected={destaque === nota.id || undefined}
                className={estilosLancamentos.entra} style={{ "--i": indice } as CSSProperties}
                onClick={(e) => { if (!(e.target as HTMLElement).closest("button, a")) setAberta(nota.id); }}>
                <td data-l="Nota"><div className={estilosLista.oportunidade}>
                  <span className={`${estilosLista.iconeOportunidade} ${styles.iconeDaNota} ${nota.tipo === "entrada" ? styles.cardEntrada : styles.cardSaida}`} aria-hidden="true"><FileText size={16} /></span>
                  <div className="celula-lead-bloco">
                    <span className={styles.numeroEEmpresa}>
                      <button type="button" className={`lead-nome ${estilosLista.titulo}`} onClick={() => setAberta(nota.id)}>Nº {nota.numero}</button>
                      <span className={`ui-badge ui-tone--neutral ${styles.seloDaEmpresa}`}><EmpresaComPonto empresa={nota.empresa} curto /></span>
                    </span>
                    <span className={`${estilosLista.codigo} ${styles.dataDaNota}`}>Emitida em {diaLegivel(nota.emitidaEm)}{nota.cancelada ? <span className={`ui-badge ui-tone--neutral ${styles.seloCancelada}`}>Cancelada</span> : null}</span>
                  </div>
                </div></td>
                <td data-l={rotulos.contraparte}><div className={styles.quem}>
                  <strong title={nota.contraparte.nome}>{nota.contraparte.nome}</strong>
                  {localDaContraparte(nota.contraparte) ? <span className={styles.contato} title={localDaContraparte(nota.contraparte)}>{localDaContraparte(nota.contraparte)}</span> : null}
                </div></td>
                <td data-l="Valor"><div className={estilosLista.valor}><strong>{valorEmReais(nota.valor)}</strong></div></td>
                <td data-l="Lançamento">{nota.lancamento
                  ? <div className={estilosLista.valor}><strong className={styles.codigo}><Link2 size={13} aria-hidden="true" />{nota.lancamento.codigo}</strong><small>{nota.lancamento.situacao}</small></div>
                  : <span className={styles.semNada}>Sem vínculo</span>}</td>
                <td data-l="Arquivo">{nota.arquivo
                  ? <span className={styles.arquivo} title={nota.arquivo.nome}>{nota.arquivo.formato === "xml" ? <FileCode2 size={14} aria-hidden="true" /> : <Paperclip size={14} aria-hidden="true" />}{nota.arquivo.formato.toUpperCase()}</span>
                  : <span className={styles.semNada}>Sem arquivo</span>}</td>
                <td><div className={estilosLista.acoesLinha}><AcoesDaNotaFiscal nota={nota} aoVer={() => setAberta(nota.id)} aoEditar={() => setEditando(nota.id)} aoCancelar={() => setCancelando(nota.id)} aoExcluir={() => setExcluindo(nota.id)} /></div></td>
              </tr>)}</tbody>
            </ShellTable>
          </div>
          {/* O rodapé da lista, como o da Lista de negócios: fecha o cartão e dá o fim à rolagem da tabela. */}
          <nav className="lista-paginacao" aria-label="Resumo da lista de notas">
            <span className="lista-paginacao-info" role="status">Mostrando <strong>{doLado.length}</strong>{lista && lista.total > doLado.length ? ` de ${lista.total}` : ""} {(lista?.total ?? doLado.length) === 1 ? "nota" : "notas"}{filtrado ? " com os filtros" : ""}</span>
            {lista && lista.total > doLado.length ? <Button variant="secondary" size="sm" loading={carregandoMais} onClick={() => void verMais()}>Ver mais</Button> : null}
          </nav>
        </ShellCard>
      </div>)}
      {!vazio && visao === "cards" && lista && lista.total > doLado.length ? <nav className="lista-paginacao" aria-label="Resumo da lista de notas">
        <span className="lista-paginacao-info" role="status">Mostrando <strong>{doLado.length}</strong> de {lista.total} notas{filtrado ? " com os filtros" : ""}</span>
        <Button variant="secondary" size="sm" loading={carregandoMais} onClick={() => void verMais()}>Ver mais</Button>
      </nav> : null}
    </section>

    {notaAberta ? <FichaDaNotaFiscal nota={notaAberta} aoFechar={() => setAberta(null)} /> : null}
    {notaEmEdicao ? <AdicionarNotaFiscal key={notaEmEdicao.id} hoje={hoje} tipoInicial={lado} empresaInicial="" nota={notaEmEdicao}
      aoCancelar={() => setEditando(null)} aoSalvar={editada} /> : null}
    {notaEmCancelamento ? <CancelarNotaFiscal nota={notaEmCancelamento} aoConfirmar={cancelada} aoVoltar={() => setCancelando(null)} /> : null}
    {notaEmExclusao ? <ExcluirNotaFiscal nota={notaEmExclusao} aoConfirmar={() => excluida(notaEmExclusao.id)} aoVoltar={() => setExcluindo(null)} /> : null}
    {adicionando ? <AdicionarNotaFiscal hoje={hoje} tipoInicial={lado} empresaInicial={filtros.empresa ?? ""}
      aoCancelar={() => setAdicionando(false)} aoSalvar={adicionada} /> : null}
  </div>;
}
