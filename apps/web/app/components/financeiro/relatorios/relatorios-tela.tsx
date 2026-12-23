"use client";

import type { CompanyKey, RelatorioSalvo, RelatorioSalvoComResumo } from "@plugga/shared";
import { Trigger as TriggerDoSelect } from "@radix-ui/react-select";
import { ChevronDown, FileText, LayoutGrid, List, Plus, Search, SquareCheckBig } from "lucide-react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useMemo, useRef, useState, useSyncExternalStore, useTransition, type FormEvent } from "react";

import { salvarArquivo } from "../../../lib/centro-de-custo-arquivos";
import { baixarRelatorios } from "../../../lib/relatorios-arquivos";
import { nomeDaCopia } from "../../../lib/relatorios-novo";
import {
  avisoDaExportacao, cardDoItem, COOKIE_DA_TELA_DOS_RELATORIOS, comFiltros, comOrdem, comVisao, fatiaDaPagina, hrefDaTela, LARGURA_DO_CELULAR, lerFiltrosDaTela, lerRelatorioAberto,
  ordenarCards, paginaValida, recortarItens, relatoriosEmTexto, ROTA_DOS_MODELOS, ROTULO_DA_VISAO, semFiltros, subtituloDaPagina, tamanhoDaPagina, temFiltroNaTela, totalDePaginas,
  visoesDosRelatorios, type FiltrosDaTela, type FormatoDoLote, type TelaDoNavegador, type VisaoDosRelatorios,
} from "../../../lib/relatorios-tela";
import { EMPRESAS_DO_FILTRO } from "../../../lib/centro-de-custo-tela";
import { podeMexerNoRelatorio } from "../../../lib/relatorios";
import { Select, SelectContent, SelectItem } from "../../ui/shadcn/select";
import { BarraDoLoteDosRelatorios } from "./barra-do-lote-dos-relatorios";
import { CardsDosRelatorios } from "./cards-dos-relatorios";
import { DetalhesDoRelatorioJanela } from "./detalhes/detalhes-do-relatorio-janela";
import { ExcluirRelatorioPopup } from "./detalhes/excluir-relatorio-popup";
import { ExportarRelatorioJanela } from "./detalhes/exportar-relatorio-janela";
import { ListaDosRelatorios } from "./lista-dos-relatorios";
import { gravarSalvo } from "./novo/gravar-salvo";
import { NovoRelatorioJanela } from "./novo/novo-relatorio-janela";
import { ICONE, type AcoesDoRelatorio } from "./pecas-dos-relatorios";
import estilos from "./relatorios-tela.module.css";
import { fraseDaRecusa } from "../../../lib/recusa-da-api";

const ICONE_DA_VISAO: Record<VisaoDosRelatorios, typeof LayoutGrid> = { cards: LayoutGrid, lista: List };

type Aviso = { texto: string; tom: "ok" | "erro" | "alerta" };

const assinarCelular = (aviso: () => void) => {
  const consulta = window.matchMedia(`(max-width: ${LARGURA_DO_CELULAR}px)`);
  consulta.addEventListener("change", aviso);
  return () => consulta.removeEventListener("change", aviso);
};
const ehCelular = () => window.matchMedia(`(max-width: ${LARGURA_DO_CELULAR}px)`).matches;

/**
 * Relatórios do Financeiro (Figma 07A a 07C): os relatórios da equipe em Cards ou em Lista, com a miniatura própria de cada modelo, busca, empresa,
 * seleção com exportação em lote, paginação e as janelas (detalhes, novo, editar, exportar, excluir). A lista vem do servidor, já com o resumo de cada
 * relatório; a visão, a busca, a empresa, a ordem, a página e o relatório aberto vão no endereço: o mesmo link abre a mesma tela.
 */
export function RelatoriosTela({ itens, totalNoServidor, tela, usuarioId, gerencia, erro }: {
  /** Os relatórios (o teto da API) com o resumo; vazio quando a leitura falhou (`erro`). */
  itens: readonly RelatorioSalvoComResumo[];
  /** Quantos relatórios existem; passa de `itens` quando a API cortou a lista no teto. */
  totalNoServidor: number;
  /** O tamanho de tela que o servidor supôs (cookie, dica do navegador e User-Agent). */
  tela: TelaDoNavegador;
  usuarioId: string;
  gerencia: boolean;
  /** A falha de leitura da lista: a tela mostra o estado de erro com "Tentar de novo", nunca uma lista vazia. */
  erro: string | null;
}) {
  const router = useRouter();
  const parametros = useSearchParams();
  const [carregando, iniciar] = useTransition();
  const celular = useSyncExternalStore(assinarCelular, ehCelular, () => tela === "celular");
  const filtros = useMemo(() => lerFiltrosDaTela(Object.fromEntries(parametros)), [parametros]);
  const abertoId = lerRelatorioAberto(parametros);

  const [busca, setBusca] = useState(filtros.busca ?? "");
  const [buscaAberta, setBuscaAberta] = useState(false);
  const [selecionando, setSelecionando] = useState(false);
  const [marcados, setMarcados] = useState<string[]>([]);
  const [exportando, setExportando] = useState(false);
  const [aviso, setAviso] = useState<Aviso | null>(null);
  const [criando, setCriando] = useState(false);
  const [editando, setEditando] = useState<RelatorioSalvo | null>(null);
  const [exportandoUm, setExportandoUm] = useState<RelatorioSalvo | null>(null);
  const [excluindo, setExcluindo] = useState<RelatorioSalvo | null>(null);
  const telaDoServidor = useRef(tela);
  const campoDaBusca = useRef<HTMLInputElement>(null);

  /** Só a visão, a busca, a empresa, a ordem e a página: tudo é da tela (a lista inteira já veio), então só o endereço muda. */
  const irNaTela = (novos: FiltrosDaTela, aberto?: string) => window.history.pushState(null, "", hrefDaTela(novos, aberto ?? abertoId ?? undefined));
  const recarregar = () => iniciar(() => router.refresh());

  useEffect(() => { if (!aviso) return; const t = setTimeout(() => setAviso(null), 7000); return () => clearTimeout(t); }, [aviso]);
  useEffect(() => setBusca(filtros.busca ?? ""), [filtros.busca]);
  useEffect(() => { if (buscaAberta) campoDaBusca.current?.focus(); }, [buscaAberta]);

  // O servidor escolhe o tamanho da página pelo que supõe da tela; a largura de verdade vai num cookie para a próxima leitura acertar.
  useEffect(() => {
    const atual: TelaDoNavegador = celular ? "celular" : "desktop";
    if (atual === telaDoServidor.current) return;
    telaDoServidor.current = atual;
    document.cookie = `${COOKIE_DA_TELA_DOS_RELATORIOS}=${atual}; path=/; max-age=31536000; samesite=lax`;
  }, [celular]);

  // A busca espera a pessoa parar de digitar; Enter busca na hora.
  useEffect(() => {
    if (busca.trim() === (filtros.busca ?? "")) return;
    const t = setTimeout(() => irNaTela(comFiltros(filtros, { busca: busca.trim() || undefined })), 350);
    return () => clearTimeout(t);
  }, [busca]);
  const buscar = (e: FormEvent) => { e.preventDefault(); irNaTela(comFiltros(filtros, { busca: busca.trim() || undefined })); };

  const recortados = useMemo(() => recortarItens(itens, filtros), [itens, filtros]);
  const ordenados = useMemo(() => ordenarCards(recortados.map(cardDoItem), filtros.visao === "lista" ? filtros.ordenar : undefined, filtros.direcao), [recortados, filtros.ordenar, filtros.direcao, filtros.visao]);
  const porId = useMemo(() => new Map(itens.map(({ relatorio }) => [relatorio.id, relatorio])), [itens]);

  const tamanho = tamanhoDaPagina(filtros.visao, celular ? "celular" : "desktop");
  const paginas = totalDePaginas(ordenados.length, tamanho);
  const pagina = paginaValida(filtros.pagina, ordenados.length, tamanho);
  const daPagina = fatiaDaPagina(ordenados, pagina, tamanho);

  // A seleção é só do que existe na tela: outro filtro ou outra busca tira o que saiu. Trocar de visão recomeça a seleção.
  const idsDaTela = ordenados.map((c) => c.id);
  const chaveDosIds = idsDaTela.join(",");
  useEffect(() => { setMarcados((m) => m.filter((id) => idsDaTela.includes(id))); }, [chaveDosIds]);
  useEffect(() => { setSelecionando(false); setMarcados([]); }, [filtros.visao]);

  const alternar = (id: string) => setMarcados((m) => (m.includes(id) ? m.filter((x) => x !== id) : [...m, id]));
  const alternarPagina = () => {
    const ids = daPagina.map((c) => c.id);
    setMarcados((m) => (ids.every((id) => m.includes(id)) ? m.filter((id) => !ids.includes(id)) : [...new Set([...m, ...ids])]));
  };
  const sairDaSelecao = () => { setSelecionando(false); setMarcados([]); };

  async function exportarMarcados(formato: FormatoDoLote) {
    const escolhidos = ordenados.filter((c) => marcados.includes(c.id)).map((c) => ({ id: c.id, nome: c.nome }));
    if (!escolhidos.length) return;
    setExportando(true);
    const r = await baixarRelatorios(escolhidos, formato);
    setExportando(false);
    if (!r.ok) { setAviso({ texto: r.mensagem, tom: "erro" }); return; }
    salvarArquivo(r.blob, r.nome);
    setAviso({ texto: avisoDaExportacao(r.baixados, r.falhas, formato), tom: r.falhas ? "alerta" : "ok" });
  }

  async function duplicar(id: string) {
    const origem = porId.get(id);
    if (!origem) return;
    const r = await gravarSalvo({ especie: "relatorio", nome: nomeDaCopia(origem.nome), modelo: origem.modelo, filtros: origem.filtros, periodo: origem.periodo });
    if (!r.ok) { setAviso({ texto: fraseDaRecusa(r.erro), tom: "erro" }); return; }
    setAviso({ texto: `Relatório duplicado: ${r.relatorio.nome}.`, tom: "ok" });
    recarregar();
  }

  const abrirRelatorio = (id: string) => irNaTela(filtros, id);
  const fecharRelatorio = () => window.history.pushState(null, "", hrefDaTela(filtros));

  const acoes: AcoesDoRelatorio = {
    aoVer: abrirRelatorio,
    aoEditar: (id) => { const r = porId.get(id); if (r) setEditando(r); },
    aoDuplicar: (id) => void duplicar(id),
    aoExportar: (id) => { const r = porId.get(id); if (r) setExportandoUm(r); },
    aoExcluir: (id) => { const r = porId.get(id); if (r) setExcluindo(r); },
    podeMexer: (id) => { const r = porId.get(id); return r ? podeMexerNoRelatorio(r, { usuarioId, gerencia }) : false; },
  };

  const filtrado = temFiltroNaTela(filtros);
  const empresaAtual = EMPRESAS_DO_FILTRO.find((e) => e.valor === (filtros.empresa ?? "todas")) ?? EMPRESAS_DO_FILTRO[0];
  const noMeioDaLista = totalNoServidor > itens.length;

  const botaoDaSelecao = <button type="button" className={`${estilos.botaoDeIcone} ${estilos.botaoDaSelecao}`} aria-pressed={selecionando} aria-label={selecionando ? "Sair da seleção" : "Selecionar relatórios"} title="Selecionar vários"
    onClick={() => (selecionando ? sairDaSelecao() : setSelecionando(true))}><SquareCheckBig size={18} {...ICONE} /></button>;

  const vazio = ordenados.length === 0 ? <div className={estilos.vazio} role="status">
    <span className={estilos.vazioIcone} aria-hidden="true"><FileText size={22} {...ICONE} /></span>
    <strong>{filtrado ? "Nenhum relatório com esses filtros" : "Nenhum relatório ainda"}</strong>
    <p>{filtrado ? "Experimente outra busca ou outra empresa." : "Os relatórios que a equipe gerar aparecem aqui, cada um com o gráfico do seu tipo."}</p>
    {filtrado ? <button type="button" onClick={() => { setBusca(""); irNaTela(semFiltros(filtros)); }}>Limpar filtros</button>
      : <button type="button" onClick={() => setCriando(true)}>Novo relatório</button>}
  </div> : null;

  const cabecalhoDaLista = <div className={estilos.cabecalhoDaLista}>
    <div className={estilos.total}><h2>{relatoriosEmTexto(ordenados.length)}</h2></div>
    {ordenados.length ? botaoDaSelecao : null}
  </div>;

  const comErro = erro !== null;
  const corpo = comErro
    ? <div className={estilos.vazio} role="alert">
      <span className={`${estilos.vazioIcone} ${estilos.vazioIconeDeErro}`} aria-hidden="true"><FileText size={22} {...ICONE} /></span>
      <strong>Não foi possível carregar os relatórios</strong>
      <p>{erro}</p>
      <button type="button" onClick={recarregar}>Tentar de novo</button>
    </div>
    : <section className={filtros.visao === "lista" ? estilos.cartao : estilos.semCartao} aria-label={filtros.visao === "lista" ? "Lista de relatórios" : "Cards dos relatórios"}>
      {cabecalhoDaLista}
      {vazio ?? <div className={estilos.conteudo}>
        {carregando ? <span className={estilos.barraDeCarga} aria-hidden="true" /> : null}
        {filtros.visao === "lista"
          ? <ListaDosRelatorios cards={daPagina} total={ordenados.length} pagina={pagina} paginas={paginas} tamanho={tamanho} filtros={filtros} selecionando={selecionando} marcados={marcados} acoes={acoes}
            aoAlternar={alternar} aoAlternarPagina={alternarPagina} aoOrdenar={(c) => irNaTela(comOrdem(filtros, c))} aoMudarPagina={(p) => irNaTela({ ...filtros, pagina: p })} />
          : <CardsDosRelatorios cards={daPagina} total={ordenados.length} pagina={pagina} paginas={paginas} tamanho={tamanho} selecionando={selecionando} marcados={marcados} acoes={acoes}
            aoAlternar={alternar} aoMudarPagina={(p) => irNaTela({ ...filtros, pagina: p })} />}
      </div>}
    </section>;

  return <div className={estilos.pagina} aria-busy={carregando || exportando || undefined}>
    <header className={estilos.cabecalho}>
      <div className={estilos.titulos}>
        <h1>Relatórios</h1>
        <p>{subtituloDaPagina}</p>
      </div>
      <div className={estilos.acoes}>
        <form className={estilos.busca} role="search" aria-label="Buscar relatórios" onSubmit={buscar}>
          <Search size={18} {...ICONE} />
          <input type="search" maxLength={120} value={busca} onChange={(e) => setBusca(e.target.value)} placeholder="Buscar relatório…" aria-label="Buscar relatório pelo nome, tipo ou autor" />
        </form>
        <button type="button" className={estilos.botaoDaBuscaNoCelular} aria-label="Buscar relatórios" aria-expanded={buscaAberta} onClick={() => setBuscaAberta((a) => !a)}><Search size={18} {...ICONE} /></button>
        <Link className={estilos.secundario} href={ROTA_DOS_MODELOS}><FileText size={18} {...ICONE} />Modelos</Link>
        <button type="button" className={estilos.primario} onClick={() => setCriando(true)}><Plus size={16} strokeWidth={1.4} absoluteStrokeWidth aria-hidden="true" />Novo relatório</button>
      </div>
      {buscaAberta ? <form className={`${estilos.busca} ${estilos.buscaDoCelular}`} role="search" aria-label="Buscar relatórios" onSubmit={buscar}>
        <Search size={18} {...ICONE} />
        <input ref={campoDaBusca} type="search" maxLength={120} value={busca} onChange={(e) => setBusca(e.target.value)} placeholder="Buscar relatório…" aria-label="Buscar relatório pelo nome, tipo ou autor" />
      </form> : null}
    </header>

    <div className={estilos.visoesEFiltros}>
      <div className={estilos.seletor} role="tablist" aria-label="Visão dos relatórios">
        {visoesDosRelatorios.map((v) => { const Icone = ICONE_DA_VISAO[v]; return <button key={v} type="button" role="tab" aria-selected={filtros.visao === v} aria-label={ROTULO_DA_VISAO[v]} title={ROTULO_DA_VISAO[v]}
          onClick={() => irNaTela(comVisao(filtros, v))}><Icone size={15} {...ICONE} /><span>{ROTULO_DA_VISAO[v]}</span></button>; })}
      </div>
      <div className={estilos.filtros}>
        <Select value={filtros.empresa ?? "todas"} onValueChange={(v) => irNaTela(comFiltros(filtros, { empresa: v === "todas" ? undefined : (v as CompanyKey) }))}>
          <TriggerDoSelect className={`${estilos.gatilho} ${estilos.empresaDoFiltro}`} aria-label="Empresa">
            <i className={estilos.ponto} aria-hidden="true" /><strong>{empresaAtual.rotulo}</strong>{empresaAtual.complemento ? <small>· {empresaAtual.complemento}</small> : null}
            <ChevronDown size={16} {...ICONE} />
          </TriggerDoSelect>
          <SelectContent align="end">{EMPRESAS_DO_FILTRO.map((e) => <SelectItem key={e.valor} value={e.valor}>{e.rotulo}{e.complemento ? ` · ${e.complemento}` : ""}</SelectItem>)}</SelectContent>
        </Select>
      </div>
    </div>

    {aviso ? <p className={`${estilos.aviso} ${aviso.tom === "erro" ? estilos.avisoErro : aviso.tom === "alerta" ? estilos.avisoAlerta : ""}`} role={aviso.tom === "erro" ? "alert" : "status"}>{aviso.texto}</p> : null}
    {noMeioDaLista && !comErro ? <p className={`${estilos.aviso} ${estilos.avisoAlerta}`} role="status">A tela mostra os {itens.length} relatórios mais recentes de {totalNoServidor}.</p> : null}
    {exportando ? <p className={estilos.aviso} role="status">Preparando o arquivo…</p> : null}

    {corpo}

    {selecionando && marcados.length > 0 ? <BarraDoLoteDosRelatorios quantos={marcados.length} exportando={exportando} aoLimpar={sairDaSelecao} aoAplicar={(f) => void exportarMarcados(f)} /> : null}

    {abertoId ? <DetalhesDoRelatorioJanela key={abertoId} relatorioId={abertoId} aoFechar={fecharRelatorio} aoMudou={recarregar} /> : null}
    {criando ? <NovoRelatorioJanela aoFechar={() => setCriando(false)}
      aoConcluido={(mensagem, id) => { setAviso({ texto: mensagem, tom: "ok" }); recarregar(); if (id) abrirRelatorio(id); }} /> : null}
    {editando ? <NovoRelatorioJanela relatorio={editando} aoFechar={() => setEditando(null)}
      aoConcluido={(mensagem) => { setAviso({ texto: mensagem, tom: "ok" }); recarregar(); }} /> : null}
    {exportandoUm ? <ExportarRelatorioJanela relatorio={exportandoUm} aoFechar={() => setExportandoUm(null)} /> : null}
    {excluindo ? <ExcluirRelatorioPopup relatorio={excluindo} aoFechar={() => setExcluindo(null)}
      aoConcluido={(mensagem) => { setAviso({ texto: mensagem, tom: "ok" }); setMarcados((m) => m.filter((id) => id !== excluindo.id)); recarregar(); }} /> : null}
  </div>;
}
