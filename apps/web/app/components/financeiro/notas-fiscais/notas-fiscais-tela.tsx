"use client";

import type { CompanyKey, ListaDasNotas, NotaFiscal } from "@plugga/shared";
import { Trigger as TriggerDoSelect } from "@radix-ui/react-select";
import { ArrowUpRight, Calendar, ChevronDown, Download, FileText, LayoutGrid, List, Paperclip, Plus, Search, SquareCheckBig, X, type LucideIcon } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState, useSyncExternalStore, useTransition, type ChangeEvent, type FormEvent, type KeyboardEvent } from "react";

import { valorEmReais } from "../../../lib/compras";
import { formatoPeloConteudo, lerInicioDoArquivo, notaDaApi, problemaDoArquivo } from "../../../lib/notas-fiscais";
import { enderecoDoArquivoDaNota } from "../../../lib/notas-fiscais-api";
import { anexarArquivoNaNota, baixarArquivosDasNotas, salvarArquivo } from "../../../lib/notas-fiscais-arquivos";
import {
  avisoDoDownload,
  comFiltros,
  comOrdem,
  comVisao,
  COOKIE_DA_TELA,
  foraDoZip,
  fraseDoMes,
  hrefDaTela,
  lados,
  LARGURA_DO_CELULAR,
  mesEfetivo,
  opcoesDeMes,
  resumoDoLado,
  ROTULO_DA_SITUACAO,
  ROTULO_DO_LADO,
  semFiltros,
  temFiltroNaTela,
  tituloDaLista,
  totalDePaginas,
  type FiltrosDaTela,
  type FormatoDoLote,
  type LadoDasNotas,
  type TelaDoNavegador,
} from "../../../lib/notas-fiscais-tela";
import { Select, SelectContent, SelectItem } from "../../ui/shadcn/select";
import { AdicionarNotaJanela } from "./adicionar-nota-janela";
import { BarraDoLoteDasNotas } from "./barra-do-lote-das-notas";
import { CancelarNotaPopup } from "./cancelar-nota-popup";
import { CardsDeNotas } from "./cards-de-notas";
import { DetalhesDaNotaJanela } from "./detalhes-da-nota-janela";
import { ExcluirNotaPopup } from "./excluir-nota-popup";
import estilos from "./notas-fiscais-tela.module.css";
import { ICONE, type AcoesDaNota } from "./pecas-das-notas";
import { TabelaDeNotas } from "./tabela-de-notas";
import { VincularLancamentoJanela } from "./vincular-lancamento-janela";

const ICONE_DA_SITUACAO: Record<keyof typeof ROTULO_DA_SITUACAO, LucideIcon> = { todas: List, sem_lancamento: FileText, sem_arquivo: Paperclip, canceladas: X };
const SITUACOES = Object.keys(ROTULO_DA_SITUACAO) as (keyof typeof ROTULO_DA_SITUACAO)[];
const ICONE_DO_LADO: Record<LadoDasNotas, LucideIcon> = { entrada: ArrowUpRight, saida: Download };
const EMPRESAS = [
  { valor: "todas", rotulo: "Todas as empresas", complemento: "Plugga e Waze" },
  { valor: "plugga", rotulo: "Plugga", complemento: "" },
  { valor: "waze", rotulo: "Waze", complemento: "" },
] as const;

type Aviso = { texto: string; tom: "ok" | "erro" | "alerta" };

const assinarCelular = (aviso: () => void) => {
  const consulta = window.matchMedia(`(max-width: ${LARGURA_DO_CELULAR}px)`);
  consulta.addEventListener("change", aviso);
  return () => consulta.removeEventListener("change", aviso);
};
const ehCelular = () => window.matchMedia(`(max-width: ${LARGURA_DO_CELULAR}px)`).matches;

/**
 * Notas fiscais (Figma 05A a 05C): as notas emitidas (para clientes) e recebidas (de fornecedores) das duas empresas, em Lista ou em Cards, com busca,
 * empresa, mês e situação, seleção com download em lote, paginação e as janelas de cada nota. A lista vem do servidor e tudo vai no endereço:
 * o mesmo link abre a mesma tela.
 */
export function NotasFiscaisTela({ hoje, filtros, lista, erro, tela, tamanho }: {
  hoje: string;
  filtros: FiltrosDaTela;
  lista: ListaDasNotas | null;
  /** A mensagem da leitura que falhou; `lista` vem nula. */
  erro: string | null;
  /** O tamanho de tela que o servidor usou para paginar. */
  tela: TelaDoNavegador;
  tamanho: number;
}) {
  const router = useRouter();
  const [carregando, iniciar] = useTransition();
  const celular = useSyncExternalStore(assinarCelular, ehCelular, () => false);
  const [busca, setBusca] = useState(filtros.busca ?? "");
  const [selecionando, setSelecionando] = useState(false);
  const [selecionadas, setSelecionadas] = useState<string[]>([]);
  const [baixando, setBaixando] = useState(false);
  const [anexando, setAnexando] = useState(false);
  const [aviso, setAviso] = useState<Aviso | null>(null);
  const [adicionando, setAdicionando] = useState(false);
  const [aberta, setAberta] = useState<string | null>(null);
  const [editando, setEditando] = useState<ReturnType<typeof notaDaApi> | null>(null);
  const [vinculando, setVinculando] = useState<ReturnType<typeof notaDaApi> | null>(null);
  const [cancelando, setCancelando] = useState<ReturnType<typeof notaDaApi> | null>(null);
  const [excluindo, setExcluindo] = useState<ReturnType<typeof notaDaApi> | null>(null);
  const seletorDeArquivo = useRef<HTMLInputElement>(null);
  const alvoDoArquivo = useRef<NotaFiscal | null>(null);
  const telaDoServidor = useRef(tela);
  telaDoServidor.current = tela;

  const ir = (novos: FiltrosDaTela) => iniciar(() => router.push(hrefDaTela(novos), { scroll: false }));
  const recarregar = () => router.refresh();

  useEffect(() => { if (!aviso) return; const t = setTimeout(() => setAviso(null), 7000); return () => clearTimeout(t); }, [aviso]);
  useEffect(() => setBusca(filtros.busca ?? ""), [filtros.busca]);

  // O servidor pagina pelo tamanho da tela que ele supôs; se a largura de verdade é outra, a escolha vai num cookie e a página é lida de novo.
  useEffect(() => {
    const atual: TelaDoNavegador = celular ? "celular" : "desktop";
    if (atual === telaDoServidor.current) return;
    telaDoServidor.current = atual;
    document.cookie = `${COOKIE_DA_TELA}=${atual}; path=/; max-age=31536000; samesite=lax`;
    router.refresh();
  }, [celular, router]);

  // A busca espera a pessoa parar de digitar; Enter busca na hora.
  useEffect(() => {
    if (busca.trim() === (filtros.busca ?? "")) return;
    const t = setTimeout(() => ir(comFiltros(filtros, { busca: busca.trim() || undefined })), 450);
    return () => clearTimeout(t);
  }, [busca]);
  const buscar = (e: FormEvent) => { e.preventDefault(); ir(comFiltros(filtros, { busca: busca.trim() || undefined })); };

  const notas = lista?.itens ?? [];
  const total = lista?.total ?? 0;
  const paginas = totalDePaginas(total, tamanho);
  // A seleção é só do que está na tela: outra página, filtro ou releitura tira o que saiu.
  const idsDaPagina = useMemo(() => notas.map((n) => n.id).join(","), [notas]);
  useEffect(() => { setSelecionadas((s) => s.filter((id) => idsDaPagina.split(",").includes(id))); }, [idsDaPagina]);
  const marcadas = notas.filter((n) => selecionadas.includes(n.id));

  const mes = mesEfetivo(filtros, hoje);
  const empresaAtual = EMPRESAS.find((e) => e.valor === (filtros.empresa ?? "todas"))!;
  const filtrado = temFiltroNaTela(filtros);
  const rotulos = ROTULO_DO_LADO[filtros.lado];
  const resumo = (lado: LadoDasNotas) => (lado === "entrada" ? lista?.resumo.entradas : lista?.resumo.saidas) ?? null;
  const ladosVisiveis = lados.filter((l) => !lista || resumo(l) !== null);
  const noLista = filtros.visao === "lista";
  // Na lista inteira (sem busca nem situação), o que passa das válidas do cartão são as canceladas.
  const canceladasNaLista = filtros.situacao === "todas" && !filtros.busca && resumo(filtros.lado) ? total - resumo(filtros.lado)!.quantidade : 0;

  function alternar(id: string) { setSelecionadas((s) => (s.includes(id) ? s.filter((x) => x !== id) : [...s, id])); }
  function alternarPagina() { setSelecionadas((s) => (notas.every((n) => s.includes(n.id)) ? s.filter((id) => !idsDaPagina.split(",").includes(id)) : [...new Set([...s, ...notas.map((n) => n.id)])])); }
  function sairDaSelecao() { setSelecionando(false); setSelecionadas([]); }

  function concluir(mensagem: string) {
    setAdicionando(false); setAberta(null); setEditando(null); setVinculando(null); setCancelando(null); setExcluindo(null);
    setAviso({ texto: mensagem, tom: "ok" });
    recarregar();
  }

  async function baixarZip(formato: FormatoDoLote) {
    setBaixando(true);
    const r = await baixarArquivosDasNotas(selecionadas, formato);
    setBaixando(false);
    if (!r.ok) { setAviso({ texto: r.mensagem, tom: "erro" }); return; }
    salvarArquivo(r.blob, r.nome);
    const fora = foraDoZip(marcadas, formato);
    setAviso({ texto: avisoDoDownload(marcadas.length, fora, formato), tom: fora > 0 ? "alerta" : "ok" });
  }

  function baixarDaNota(nota: NotaFiscal) {
    const link = document.createElement("a");
    link.href = enderecoDoArquivoDaNota(nota.id);
    link.target = "_blank";
    link.rel = "noopener";
    document.body.append(link); link.click(); link.remove();
  }

  function anexar(nota: NotaFiscal) { alvoDoArquivo.current = nota; seletorDeArquivo.current?.click(); }
  async function arquivoEscolhido(e: ChangeEvent<HTMLInputElement>) {
    const arquivo = e.target.files?.[0];
    e.target.value = "";
    const nota = alvoDoArquivo.current;
    if (!arquivo || !nota) return;
    const problema = problemaDoArquivo({ tamanho: arquivo.size, formato: formatoPeloConteudo(await lerInicioDoArquivo(arquivo)) });
    if (problema) { setAviso({ texto: problema, tom: "erro" }); return; }
    setAnexando(true);
    const r = await anexarArquivoNaNota(nota.id, arquivo);
    setAnexando(false);
    if (!r.ok) { setAviso({ texto: r.erro.porCampo.arquivo ?? r.erro.mensagem, tom: "erro" }); return; }
    setAviso({ texto: `Arquivo anexado à nota nº ${nota.numero}.`, tom: "ok" });
    recarregar();
  }

  const acoes: AcoesDaNota = {
    aoVer: (n) => setAberta(n.id),
    aoBaixar: baixarDaNota,
    aoVincular: (n) => setVinculando(notaDaApi(n)),
    aoEditar: (n) => setEditando(notaDaApi(n)),
    aoCancelar: (n) => setCancelando(notaDaApi(n)),
    aoExcluir: (n) => setExcluindo(notaDaApi(n)),
  };

  function escolherLado(lado: LadoDasNotas) { if (lado !== filtros.lado) ir(comFiltros(filtros, { lado })); }
  function navegarLados(e: KeyboardEvent) {
    if (!["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"].includes(e.key) || ladosVisiveis.length < 2) return;
    e.preventDefault();
    const proximo = filtros.lado === "entrada" ? "saida" : "entrada";
    escolherLado(proximo);
    document.getElementById(`notas-lado-${proximo}`)?.focus();
  }

  const opcoesDoMes = opcoesDeMes(hoje, mes);
  const vazio = notas.length === 0 && !erro ? <div className={estilos.vazio} role="status">
    <strong>{filtrado ? "Nenhuma nota com esses filtros" : `Nenhuma nota ${rotulos.singular} ${fraseDoMes(mes, hoje)}`}</strong>
    <p>{filtrado ? "Experimente outra busca, outra situação ou outra empresa." : filtros.lado === "entrada"
      ? "Aqui ficam as notas que a Plugga e a Waze emitem para os clientes. Adicione a primeira com o PDF ou o XML, ou veja outro mês."
      : "Aqui ficam as notas que os fornecedores emitem para a Plugga e a Waze. Adicione a primeira com o PDF ou o XML, ou veja outro mês."}</p>
    {filtrado ? <button type="button" onClick={() => ir(semFiltros(filtros))}>Limpar filtros</button> : null}
  </div> : null;
  const falha = erro ? <div className={estilos.erro} role="alert">
    <strong>Não foi possível carregar as notas fiscais</strong>
    <p>{erro}</p>
    <button type="button" onClick={recarregar}>Tentar de novo</button>
  </div> : null;

  const cabecalhoDaLista = <div className={estilos.cabecalhoDaLista}>
    <div className={estilos.total}><h2>{lista ? tituloDaLista(filtros.lado, total, canceladasNaLista) : rotulos.nome}</h2><span>{fraseDoMes(mes, hoje)}</span></div>
    <div className={estilos.direita}>
      <div className={estilos.abas} role="tablist" aria-label="Situação das notas">
        {SITUACOES.map((s) => { const Icone = ICONE_DA_SITUACAO[s]; return <button key={s} type="button" role="tab" aria-selected={filtros.situacao === s} aria-label={ROTULO_DA_SITUACAO[s]} title={ROTULO_DA_SITUACAO[s]}
          onClick={() => ir(comFiltros(filtros, { situacao: s }))}><Icone size={15} {...ICONE} /><span>{ROTULO_DA_SITUACAO[s]}</span></button>; })}
      </div>
      <button type="button" className={`${estilos.botaoDeIcone} ${estilos.botaoDaSelecao}`} aria-pressed={selecionando} aria-label={selecionando ? "Sair da seleção" : "Selecionar notas"} title="Selecionar várias"
        onClick={() => (selecionando ? sairDaSelecao() : setSelecionando(true))}><SquareCheckBig size={18} {...ICONE} /></button>
    </div>
  </div>;

  const corpo = falha ?? vazio ?? (noLista
    ? <TabelaDeNotas notas={notas} total={total} pagina={filtros.pagina} paginas={paginas} tamanho={tamanho} filtros={filtros} selecionando={selecionando} selecionadas={selecionadas} acoes={acoes}
      aoAlternar={alternar} aoAlternarPagina={alternarPagina} aoOrdenar={(c) => ir(comOrdem(filtros, c))} aoAnexar={anexar} aoMudarPagina={(p) => ir({ ...filtros, pagina: p })} />
    : <CardsDeNotas notas={notas} total={total} pagina={filtros.pagina} paginas={paginas} tamanho={tamanho} selecionando={selecionando} selecionadas={selecionadas} acoes={acoes}
      aoAlternar={alternar} aoAnexar={anexar} aoMudarPagina={(p) => ir({ ...filtros, pagina: p })} />);

  return <div className={estilos.pagina} aria-busy={carregando || anexando || undefined}>
    <header className={estilos.cabecalho}>
      <div className={estilos.titulos}>
        <h1>Notas fiscais</h1>
        <p><span className={estilos.soDesktop}>Emitidas para clientes e recebidas de fornecedores.</span><span className={estilos.soCelular}>Notas das duas empresas.</span></p>
      </div>
      <div className={estilos.acoes}>
        <form className={estilos.busca} role="search" aria-label="Buscar notas fiscais" onSubmit={buscar}>
          <Search size={18} {...ICONE} />
          <input type="search" maxLength={100} value={busca} onChange={(e) => setBusca(e.target.value)} placeholder={celular ? "Buscar…" : `Buscar número ou ${rotulos.contraparte}…`} aria-label={`Buscar por número ou ${rotulos.contraparte}`} />
        </form>
        <button type="button" className={estilos.primario} onClick={() => setAdicionando(true)}><Plus size={16} strokeWidth={1.4} absoluteStrokeWidth aria-hidden="true" />Adicionar nota</button>
      </div>
    </header>

    <div className={estilos.visoesEFiltros}>
      <div className={estilos.seletor} role="tablist" aria-label="Visão das notas">
        <button type="button" role="tab" aria-selected={noLista} onClick={() => ir(comVisao(filtros, "lista"))}><List size={15} {...ICONE} />Lista</button>
        <button type="button" role="tab" aria-selected={!noLista} onClick={() => ir(comVisao(filtros, "cards"))}><LayoutGrid size={15} {...ICONE} />Cards</button>
      </div>
      <div className={estilos.filtros}>
        <Select value={filtros.empresa ?? "todas"} onValueChange={(v) => ir(comFiltros(filtros, { empresa: v === "todas" ? undefined : (v as CompanyKey) }))}>
          <TriggerDoSelect className={`${estilos.gatilho} ${estilos.empresaDoFiltro}`} aria-label="Empresa">
            <i className={estilos.ponto} aria-hidden="true" /><strong>{empresaAtual.rotulo}</strong>{empresaAtual.complemento ? <small>· {empresaAtual.complemento}</small> : null}
            <ChevronDown size={16} {...ICONE} />
          </TriggerDoSelect>
          <SelectContent align="end">{EMPRESAS.map((e) => <SelectItem key={e.valor} value={e.valor}>{e.rotulo}{e.complemento ? ` · ${e.complemento}` : ""}</SelectItem>)}</SelectContent>
        </Select>
        <Select value={mes} onValueChange={(v) => ir(comFiltros(filtros, { mes: v === hoje.slice(0, 7) ? undefined : v }))}>
          <TriggerDoSelect className={`${estilos.gatilho} ${estilos.mesDoFiltro}`} aria-label="Mês de emissão">
            <Calendar size={16} {...ICONE} /><strong>{opcoesDoMes.find((o) => o.valor === mes)?.rotulo}</strong><ChevronDown size={16} {...ICONE} />
          </TriggerDoSelect>
          <SelectContent align="end">{opcoesDoMes.map((o) => <SelectItem key={o.valor} value={o.valor}>{o.rotulo}</SelectItem>)}</SelectContent>
        </Select>
      </div>
    </div>

    <div className={estilos.lados} role="radiogroup" aria-label="Notas emitidas ou recebidas" data-um={ladosVisiveis.length < 2 ? "true" : undefined} onKeyDown={navegarLados}>
      {ladosVisiveis.map((lado) => {
        const r = resumo(lado);
        const Icone = ICONE_DO_LADO[lado];
        const ativo = filtros.lado === lado;
        return <button key={lado} type="button" role="radio" id={`notas-lado-${lado}`} aria-checked={ativo} tabIndex={ativo ? 0 : -1} className={estilos.lado} data-lado={lado} onClick={() => escolherLado(lado)}>
          <span className={estilos.ladoTopo}>
            <span className={estilos.ladoIcone} aria-hidden="true"><Icone size={16} {...ICONE} /></span>
            <span className={estilos.ladoTexto}><span className={estilos.ladoNome}>{ROTULO_DO_LADO[lado].nome}</span><span className={estilos.ladoPara}>{ROTULO_DO_LADO[lado].para}</span></span>
            <span className={estilos.radio} aria-hidden="true" />
          </span>
          <span className={estilos.ladoTotal} data-apertado={r !== null && r !== undefined && (valorEmReais(r.total) ?? "").length + resumoDoLado(r).length > 57 ? "true" : undefined}><strong>{r ? valorEmReais(r.total) : "—"}</strong><small>{r ? resumoDoLado(r) : "Sem leitura"}</small></span>
        </button>;
      })}
    </div>

    {aviso ? <p className={`${estilos.aviso} ${aviso.tom === "erro" ? estilos.avisoErro : aviso.tom === "alerta" ? estilos.avisoAlerta : ""}`} role={aviso.tom === "erro" ? "alert" : "status"}>{aviso.texto}</p> : null}
    {anexando ? <p className={estilos.aviso} role="status">Anexando o arquivo…</p> : null}

    <section className={noLista ? estilos.cartao : estilos.semCartao} aria-label="Lista de notas fiscais">
      {cabecalhoDaLista}
      <div className={estilos.conteudo}>
        {carregando ? <span className={estilos.barraDeCarga} aria-hidden="true" /> : null}
        {corpo}
      </div>
    </section>

    {selecionando && selecionadas.length > 0 ? <BarraDoLoteDasNotas marcadas={marcadas} baixando={baixando} aoLimpar={sairDaSelecao} aoAplicar={(f) => void baixarZip(f)} /> : null}
    <input ref={seletorDeArquivo} type="file" accept=".pdf,.xml,application/pdf,text/xml,application/xml" hidden onChange={(e) => void arquivoEscolhido(e)} aria-label="Escolher o arquivo da nota" tabIndex={-1} />

    {adicionando ? <AdicionarNotaJanela ladoInicial={filtros.lado} empresaInicial={filtros.empresa} aoFechar={() => setAdicionando(false)} aoConcluido={concluir} /> : null}
    {editando ? <AdicionarNotaJanela key={editando.id} ladoInicial={editando.tipo} nota={editando} aoFechar={() => setEditando(null)} aoConcluido={concluir} /> : null}
    {aberta ? <DetalhesDaNotaJanela key={aberta} notaId={aberta} aoFechar={() => setAberta(null)}
      aoEditar={(n) => { setAberta(null); setEditando(n); }} aoCancelar={(n) => { setAberta(null); setCancelando(n); }} aoVincular={(n) => { setAberta(null); setVinculando(n); }} /> : null}
    {vinculando ? <VincularLancamentoJanela nota={vinculando} aoFechar={() => setVinculando(null)} aoConcluido={concluir} /> : null}
    {cancelando ? <CancelarNotaPopup nota={cancelando} aoFechar={() => setCancelando(null)} aoConcluido={concluir} /> : null}
    {excluindo ? <ExcluirNotaPopup nota={excluindo} aoFechar={() => setExcluindo(null)} aoConcluido={concluir} /> : null}
  </div>;
}
