"use client";

import type { CompanyKey, Lancamento, OpcoesDoFinanceiro } from "@plugga/shared";
import { Trigger as TriggerDoSelect } from "@radix-ui/react-select";
import { Activity, ChevronDown, CircleCheck, Clock, FolderKanban, LayoutGrid, List, Plus, Search, SquareCheckBig, Users, type LucideIcon } from "lucide-react";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useMemo, useRef, useState, useSyncExternalStore, useTransition, type FormEvent } from "react";

import type { AcoesDoCentroDeCusto, ListaDeProjetos, Projeto } from "../../../lib/centro-de-custo";
import { baixarResumoDosProjetos, salvarArquivo } from "../../../lib/centro-de-custo-arquivos";
import { hrefDosLancamentos } from "../../../lib/financeiro";
import {
  avisoDaExportacao,
  clienteAberto,
  clientesDoCentro,
  COOKIE_DA_TELA_DO_CENTRO,
  comFiltros,
  comOrdem,
  comVisao,
  EMPRESAS_DO_FILTRO,
  fatiaDaPagina,
  hrefDaTela,
  LARGURA_DO_CELULAR,
  lerFiltrosDaTela,
  lerProjetoAberto,
  ordenarProjetos,
  paginaValida,
  projetosDaSelecao,
  projetosEmTexto,
  resumoDoTopo,
  ROTULO_DA_SITUACAO_DO_CENTRO,
  ROTULO_DA_VISAO,
  semFiltros,
  situacoesDaTela,
  somaDoResultado,
  subtituloDaPagina,
  tamanhoDaPagina,
  temFiltroNaTela,
  totalDePaginas,
  visoesDoCentro,
  type ClienteDoCentro,
  type FiltrosDaTela,
  type FormatoDoResumo,
  type OrdemDosClientes,
  type TelaDoNavegador,
  type VisaoDoCentro,
} from "../../../lib/centro-de-custo-tela";
import { Select, SelectContent, SelectItem } from "../../ui/shadcn/select";
import { NovoLancamento } from "../novo-lancamento/novo-lancamento";
import { BarraDoLoteDoCentro } from "./barra-do-lote-do-centro";
import { CardsDosProjetos } from "./cards-dos-projetos";
import estilos from "./centro-de-custo-tela.module.css";
import { DetalhesDoProjetoJanela } from "./detalhes-do-projeto-janela";
import { ListaDosProjetos } from "./lista-dos-projetos";
import { ICONE } from "./pecas-do-centro";
import { PorCliente } from "./por-cliente";
import { ResumoDosProjetos } from "./resumo-dos-projetos";

const ICONE_DA_VISAO: Record<VisaoDoCentro, LucideIcon> = { cards: LayoutGrid, lista: List, clientes: Users };
const ICONE_DA_SITUACAO: Record<(typeof situacoesDaTela)[number], LucideIcon> = { todos: List, em_andamento: Activity, concluido: CircleCheck, nao_iniciado: Clock };

type Aviso = { texto: string; tom: "ok" | "erro" | "alerta" };

const assinarCelular = (aviso: () => void) => {
  const consulta = window.matchMedia(`(max-width: ${LARGURA_DO_CELULAR}px)`);
  consulta.addEventListener("change", aviso);
  return () => consulta.removeEventListener("change", aviso);
};
const ehCelular = () => window.matchMedia(`(max-width: ${LARGURA_DO_CELULAR}px)`).matches;

/**
 * Centro de custo (Figma 06A a 06D): o que entrou e saiu de cada projeto, em Cards, em Lista ou Por cliente, com busca, empresa e situação,
 * seleção com exportação do resumo, paginação e a janela de detalhes do projeto. A lista vem do servidor, já filtrada por empresa, situação e
 * busca; a visão, a ordem, a página e o cliente aberto são da tela. Tudo vai no endereço: o mesmo link abre a mesma tela.
 */
export function CentroDeCustoTela({ lista, tela, acoes, opcoes, usuario, gerente }: {
  lista: ListaDeProjetos;
  /** O tamanho de tela que o servidor supôs (cookie, dica do navegador e User-Agent). */
  tela: TelaDoNavegador;
  /** O que a pessoa pode criar: Contas a receber cria receita; Contas a pagar, despesa. Sem nenhuma, não há "Novo lançamento". */
  acoes: AcoesDoCentroDeCusto;
  /** As categorias, contas e fornecedores do Novo lançamento; nulas se a leitura falhou. */
  opcoes: OpcoesDoFinanceiro | null;
  usuario: { id: string; nome: string };
  gerente: boolean;
}) {
  const router = useRouter();
  const parametros = useSearchParams();
  const [carregando, iniciar] = useTransition();
  const celular = useSyncExternalStore(assinarCelular, ehCelular, () => tela === "celular");
  const filtros = useMemo(() => lerFiltrosDaTela(Object.fromEntries(parametros)), [parametros]);
  const projetoAberto = lerProjetoAberto(parametros);

  const [busca, setBusca] = useState(filtros.busca ?? "");
  const [selecionando, setSelecionando] = useState(false);
  const [marcados, setMarcados] = useState<string[]>([]);
  const [exportando, setExportando] = useState(false);
  const [aviso, setAviso] = useState<Aviso | null>(null);
  const [criando, setCriando] = useState(false);
  const telaDoServidor = useRef(tela);

  /** Recorte que o servidor aplica (empresa, situação e busca): navega. O resto (visão, ordem, página, cliente) só troca o endereço. */
  const irAoServidor = (novos: FiltrosDaTela) => iniciar(() => router.push(hrefDaTela(novos), { scroll: false }));
  const irNaTela = (novos: FiltrosDaTela) => window.history.pushState(null, "", hrefDaTela(novos));
  const recarregar = () => router.refresh();

  useEffect(() => { if (!aviso) return; const t = setTimeout(() => setAviso(null), 7000); return () => clearTimeout(t); }, [aviso]);
  useEffect(() => setBusca(filtros.busca ?? ""), [filtros.busca]);

  // O servidor escolhe o tamanho da página pelo que supõe da tela; a largura de verdade vai num cookie para a próxima leitura acertar.
  useEffect(() => {
    const atual: TelaDoNavegador = celular ? "celular" : "desktop";
    if (atual === telaDoServidor.current) return;
    telaDoServidor.current = atual;
    document.cookie = `${COOKIE_DA_TELA_DO_CENTRO}=${atual}; path=/; max-age=31536000; samesite=lax`;
  }, [celular]);

  // A busca espera a pessoa parar de digitar; Enter busca na hora.
  useEffect(() => {
    if (busca.trim() === (filtros.busca ?? "")) return;
    const t = setTimeout(() => irAoServidor(comFiltros(filtros, { busca: busca.trim() || undefined })), 450);
    return () => clearTimeout(t);
  }, [busca]);
  const buscar = (e: FormEvent) => { e.preventDefault(); irAoServidor(comFiltros(filtros, { busca: busca.trim() || undefined })); };

  const projetos = lista.projetos;
  const ordenados = useMemo(() => ordenarProjetos(projetos, filtros.ordenar, filtros.direcao), [projetos, filtros.ordenar, filtros.direcao]);
  const resumo = useMemo(() => resumoDoTopo(lista), [lista]);
  const clientes = useMemo(() => clientesDoCentro(projetos, filtros.ordemDosClientes), [projetos, filtros.ordemDosClientes]);
  const aberto = clienteAberto(clientes, filtros.cliente, !celular);

  const tamanho = tamanhoDaPagina(filtros.visao, celular ? "celular" : "desktop");
  const paginas = totalDePaginas(projetos.length, tamanho);
  const pagina = paginaValida(filtros.pagina, projetos.length, tamanho);
  const daPagina = fatiaDaPagina(ordenados, pagina, tamanho);

  // A seleção é só do que existe na tela: a releitura (outro filtro, outra busca) tira o que saiu. Trocar de visão recomeça a seleção.
  const idsDaSelecao = filtros.visao === "clientes" ? clientes.map((c) => c.id) : projetos.map((p) => p.id);
  const chaveDosIds = idsDaSelecao.join(",");
  useEffect(() => { setMarcados((m) => m.filter((id) => idsDaSelecao.includes(id))); }, [chaveDosIds]);
  useEffect(() => { setSelecionando(false); setMarcados([]); }, [filtros.visao]);
  const projetosMarcados = projetosDaSelecao(filtros.visao, marcados, projetos);

  function alternar(id: string) { setMarcados((m) => (m.includes(id) ? m.filter((x) => x !== id) : [...m, id])); }
  function alternarPagina() {
    const ids = daPagina.map((p) => p.id);
    setMarcados((m) => (ids.every((id) => m.includes(id)) ? m.filter((id) => !ids.includes(id)) : [...new Set([...m, ...ids])]));
  }
  function sairDaSelecao() { setSelecionando(false); setMarcados([]); }

  async function exportar(deQuem: readonly Projeto[], formato: FormatoDoResumo) {
    if (deQuem.length === 0) return;
    setExportando(true);
    const r = await baixarResumoDosProjetos(deQuem.map((p) => p.id), formato);
    setExportando(false);
    if (!r.ok) { setAviso({ texto: r.mensagem, tom: "erro" }); return; }
    salvarArquivo(r.blob, r.nome);
    setAviso({ texto: avisoDaExportacao(deQuem.length, formato), tom: "ok" });
  }

  const abrirProjeto = (p: Projeto) => window.history.pushState(null, "", hrefDaTela(filtros, { projetoId: p.id }));
  const fecharProjeto = () => window.history.pushState(null, "", hrefDaTela(filtros));
  const verProjeto = abrirProjeto;
  const exportarUm = (p: Projeto, formato: FormatoDoResumo) => void exportar([p], formato);

  const filtrado = temFiltroNaTela(filtros);
  const empresaAtual = EMPRESAS_DO_FILTRO.find((e) => e.valor === (filtros.empresa ?? "todas")) ?? EMPRESAS_DO_FILTRO[0];
  const podeCriar = (acoes.entrada || acoes.saida) && opcoes !== null;
  const falhaDasOpcoes = (acoes.entrada || acoes.saida) && opcoes === null;
  const noClientes = filtros.visao === "clientes";

  const botaoDaSelecao = <button type="button" className={`${estilos.botaoDeIcone} ${estilos.botaoDaSelecao}`} aria-pressed={selecionando} aria-label={selecionando ? "Sair da seleção" : noClientes ? "Selecionar clientes" : "Selecionar projetos"} title="Selecionar vários"
    onClick={() => (selecionando ? sairDaSelecao() : setSelecionando(true))}><SquareCheckBig size={18} {...ICONE} /></button>;

  const vazio = projetos.length === 0 ? <div className={estilos.vazio} role="status">
    <span className={estilos.vazioIcone} aria-hidden="true"><FolderKanban size={22} {...ICONE} /></span>
    <strong>{filtrado ? "Nenhum projeto com esses filtros" : "Nenhum projeto ainda"}</strong>
    <p>{filtrado ? "Experimente outra busca, outra situação ou outra empresa." : "Cada projeto cadastrado tem o seu centro de custo, que aparece aqui com o que for vinculado a ele."}</p>
    {filtrado ? <button type="button" onClick={() => { setBusca(""); irAoServidor(semFiltros(filtros)); }}>Limpar filtros</button> : null}
  </div> : null;

  const cabecalhoDaLista = <div className={estilos.cabecalhoDaLista}>
    <div className={estilos.total}><h2>{projetosEmTexto(lista.total)}</h2></div>
    <div className={estilos.direita}>
      <div className={estilos.abas} role="tablist" aria-label="Situação dos projetos">
        {situacoesDaTela.map((s) => { const Icone = ICONE_DA_SITUACAO[s]; const ativa = (filtros.situacao ?? "todos") === s; return <button key={s} type="button" role="tab" aria-selected={ativa} aria-label={ROTULO_DA_SITUACAO_DO_CENTRO[s]} title={ROTULO_DA_SITUACAO_DO_CENTRO[s]}
          onClick={() => irAoServidor(comFiltros(filtros, { situacao: s === "todos" ? undefined : s }))}><Icone size={15} {...ICONE} /><span>{ROTULO_DA_SITUACAO_DO_CENTRO[s]}</span></button>; })}
      </div>
      {botaoDaSelecao}
    </div>
  </div>;

  const mudarPagina = (p: number) => irNaTela({ ...filtros, pagina: p });

  let corpo;
  if (noClientes) corpo = vazio ?? <section className={estilos.semCartao} aria-label="Clientes e projetos">
    <div className={estilos.conteudo}>
      {carregando ? <span className={estilos.barraDeCarga} aria-hidden="true" /> : null}
      <PorCliente clientes={clientes} aberto={aberto} celular={celular} selecionando={selecionando} marcados={marcados} ordem={filtros.ordemDosClientes} botaoDaSelecao={botaoDaSelecao}
        acoes={{ aoVer: verProjeto, aoExportarCliente: (c: ClienteDoCentro, f: FormatoDoResumo) => void exportar(c.projetos, f) }}
        aoMudarOrdem={(o: OrdemDosClientes) => irNaTela(comFiltros(filtros, { ordemDosClientes: o }))}
        aoAbrir={(id) => window.history.replaceState(null, "", hrefDaTela(comFiltros(filtros, { cliente: id })))} aoAlternar={alternar} />
    </div>
  </section>;
  else corpo = <section className={filtros.visao === "lista" ? estilos.cartao : estilos.semCartao} aria-label={filtros.visao === "lista" ? "Lista de projetos" : "Cards dos projetos"}>
    {cabecalhoDaLista}
    {vazio ?? <div className={estilos.conteudo}>
      {carregando ? <span className={estilos.barraDeCarga} aria-hidden="true" /> : null}
      {filtros.visao === "lista"
        ? <ListaDosProjetos projetos={daPagina} total={projetos.length} pagina={pagina} paginas={paginas} tamanho={tamanho} filtros={filtros} selecionando={selecionando} marcados={marcados}
          acoes={{ aoVer: verProjeto, aoExportar: exportarUm }} aoAlternar={alternar} aoAlternarPagina={alternarPagina} aoOrdenar={(c) => irNaTela(comOrdem(filtros, c))} aoMudarPagina={mudarPagina} />
        : <CardsDosProjetos projetos={daPagina} total={projetos.length} pagina={pagina} paginas={paginas} tamanho={tamanho} selecionando={selecionando} marcados={marcados}
          acoes={{ aoVer: verProjeto, aoExportar: exportarUm }} aoAlternar={alternar} aoMudarPagina={mudarPagina} />}
    </div>}
  </section>;

  return <div className={estilos.pagina} aria-busy={carregando || exportando || undefined}>
    <header className={estilos.cabecalho}>
      <div className={estilos.titulos}>
        <h1>Centro de custo</h1>
        <p>{subtituloDaPagina}</p>
      </div>
      <div className={estilos.acoes}>
        <form className={estilos.busca} role="search" aria-label="Buscar projetos" onSubmit={buscar}>
          <Search size={18} {...ICONE} />
          <input type="search" maxLength={120} value={busca} onChange={(e) => setBusca(e.target.value)} placeholder={celular ? "Buscar…" : "Buscar projeto ou cliente…"} aria-label="Buscar projeto, cliente ou código" />
        </form>
        {podeCriar ? <button type="button" className={estilos.primario} onClick={() => setCriando(true)}><Plus size={16} strokeWidth={1.4} absoluteStrokeWidth aria-hidden="true" />Novo lançamento</button> : null}
      </div>
    </header>

    <div className={estilos.visoesEFiltros}>
      <div className={estilos.seletor} role="tablist" aria-label="Visão dos projetos">
        {visoesDoCentro.map((v) => { const Icone = ICONE_DA_VISAO[v]; return <button key={v} type="button" role="tab" aria-selected={filtros.visao === v} aria-label={ROTULO_DA_VISAO[v]} title={ROTULO_DA_VISAO[v]}
          onClick={() => irNaTela(comVisao(filtros, v))}><Icone size={15} {...ICONE} /><span>{ROTULO_DA_VISAO[v]}</span></button>; })}
      </div>
      <div className={estilos.filtros}>
        <Select value={filtros.empresa ?? "todas"} onValueChange={(v) => irAoServidor(comFiltros(filtros, { empresa: v === "todas" ? undefined : (v as CompanyKey) }))}>
          <TriggerDoSelect className={`${estilos.gatilho} ${estilos.empresaDoFiltro}`} aria-label="Empresa">
            <i className={estilos.ponto} aria-hidden="true" /><strong>{empresaAtual.rotulo}</strong>{empresaAtual.complemento ? <small>· {empresaAtual.complemento}</small> : null}
            <ChevronDown size={16} {...ICONE} />
          </TriggerDoSelect>
          <SelectContent align="end">{EMPRESAS_DO_FILTRO.map((e) => <SelectItem key={e.valor} value={e.valor}>{e.rotulo}{e.complemento ? ` · ${e.complemento}` : ""}</SelectItem>)}</SelectContent>
        </Select>
      </div>
    </div>

    {noClientes ? null : <ResumoDosProjetos resumo={resumo} />}

    {aviso ? <p className={`${estilos.aviso} ${aviso.tom === "erro" ? estilos.avisoErro : aviso.tom === "alerta" ? estilos.avisoAlerta : ""}`} role={aviso.tom === "erro" ? "alert" : "status"}>{aviso.texto}</p> : null}
    {falhaDasOpcoes ? <p className={`${estilos.aviso} ${estilos.avisoAlerta}`} role="status">Não foi possível carregar as categorias e as contas: o Novo lançamento fica desligado até recarregar a página.</p> : null}
    {exportando ? <p className={estilos.aviso} role="status">Preparando o arquivo…</p> : null}

    {corpo}

    {selecionando && marcados.length > 0 ? <BarraDoLoteDoCentro quantos={marcados.length} soma={somaDoResultado(projetosMarcados)} exportando={exportando} aoLimpar={sairDaSelecao} aoAplicar={(f) => void exportar(projetosMarcados, f)} /> : null}

    {projetoAberto ? <DetalhesDoProjetoJanela key={projetoAberto.projetoId} projetoId={projetoAberto.projetoId} {...(projetoAberto.aba ? { abaInicial: projetoAberto.aba } : {})} aoFechar={fecharProjeto} aoMudou={recarregar} /> : null}
    {criando && opcoes ? <NovoLancamento opcoes={opcoes} usuario={usuario} permissao={{ gerente, recebe: acoes.entrada }} podeDespesa={acoes.saida} podeReceita={acoes.entrada} aoCancelar={() => setCriando(false)}
      aoCriar={(criado: Lancamento) => { setCriando(false); setAviso({ texto: `${criado.codigo} criado.`, tom: "ok" }); recarregar(); }}
      aoAbrirExistente={(id) => { setCriando(false); router.push(hrefDosLancamentos({}, id)); }} /> : null}
  </div>;
}
