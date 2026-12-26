"use client";

import type { Lancamento, LancamentoResumo, ListarLancamentosResposta, OpcoesDoFinanceiro, QuadroFinanceiro, ResultadoDoLote, ResumoDosLancamentos } from "@plugga/shared";
import { Trigger as TriggerDoSelect } from "@radix-ui/react-select";
import { ArrowDown, ArrowUp, ChartNoAxesCombined, ChevronDown, CircleAlert, CircleCheck, Clock, Download, List, Plus, Search, ShieldCheck, SlidersHorizontal, SquareCheckBig, SquareKanban, type LucideIcon } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState, useTransition, type FormEvent } from "react";

import { enviar, lerErro } from "../../../lib/clientes";
import { valorEmReais } from "../../../lib/compras";
import {
  ABAS_DE_STATUS,
  comFiltros,
  comOrdem,
  fraseDosTotais,
  hrefDaTela,
  ROTULO_DO_STATUS,
  semFiltros,
  temFiltroNaTela,
  totalDaLista,
  quantosFiltrosAvancados,
  TAMANHO_DA_PAGINA_DA_TELA,
  type AcaoDoLote,
  type FiltrosDaTela,
} from "../../../lib/lancamentos-tela";
import { useFichaDoEndereco } from "../../../lib/use-ficha-do-endereco";
import { BarraRolagemMinimalista } from "../../pipelines/quadro-do-pipeline";
import { PopupPadrao } from "../../clientes/base/popup-padrao";
import { Select, SelectContent, SelectItem } from "../../ui/shadcn/select";
import { BaixarComprovantes } from "../baixar-comprovantes";
import { NovoLancamento } from "../novo-lancamento/novo-lancamento";
import { BarraDoLote, type DestinoDoPagamento } from "./barra-do-lote";
import { FiltrosAvancados } from "./filtros-avancados";
import { JanelaDoLancamento } from "./janela-do-lancamento";
import estilos from "./lancamentos-tela.module.css";
import { EstornarPagamento } from "./recusar-despesa";
import { PagarEmLote } from "./pagar-em-lote";
import { QuadroDeLancamentos } from "./quadro-de-lancamentos";
import { TabelaDeLancamentos } from "./tabela-de-lancamentos";
import { fraseDaRecusa } from "../../../lib/recusa-da-api";

const ICONE_DA_ABA: Record<(typeof ABAS_DE_STATUS)[number], LucideIcon> = { aberto: Clock, atraso: CircleAlert, pagos: CircleCheck, todos: List };
const EMPRESAS = [
  { valor: "todas", rotulo: "Todas as empresas", complemento: "Plugga e Waze" },
  { valor: "plugga", rotulo: "Plugga", complemento: "" },
  { valor: "waze", rotulo: "Waze", complemento: "" },
] as const;

/** "2026-12-31" → "31/12". */
const diaEMes = (dia: string) => dia.slice(5, 10).split("-").reverse().join("/");

/**
 * Lançamentos (Figma 02A a 02Q): as saídas e as entradas das duas empresas. Lista paginada com seleção e ações em lote, Quadro, filtros
 * avançados e a janela de cada lançamento. Tudo vai no endereço: o mesmo link abre a mesma tela.
 */
export function LancamentosTela({ hoje, filtros, lista, quadro, resumo, alcance, ficha: fichaDoServidor, falhaDaFicha, opcoes, usuario, gerente }: {
  hoje: string;
  filtros: FiltrosDaTela;
  lista: ListarLancamentosResposta | null;
  quadro: QuadroFinanceiro | null;
  resumo: ResumoDosLancamentos;
  alcance: ListarLancamentosResposta["alcance"];
  ficha: Lancamento | null;
  falhaDaFicha: "nao_encontrada" | "indisponivel" | null;
  opcoes: OpcoesDoFinanceiro | null;
  usuario: { id: string; nome: string };
  gerente: boolean;
}) {
  const router = useRouter();
  const [carregando, iniciar] = useTransition();
  const [busca, setBusca] = useState(filtros.busca ?? "");
  const [novo, setNovo] = useState(false);
  const [avancados, setAvancados] = useState(false);
  const [baixando, setBaixando] = useState(false);
  const [selecionando, setSelecionando] = useState(false);
  const [selecionadas, setSelecionadas] = useState<string[]>([]);
  const [aplicando, setAplicando] = useState(false);
  const [pagando, setPagando] = useState<{ itens: LancamentoResumo[]; dia: DestinoDoPagamento } | null>(null);
  const [estornando, setEstornando] = useState<LancamentoResumo | null>(null);
  const [aprovando, setAprovando] = useState<LancamentoResumo[] | null>(null);
  const [aviso, setAviso] = useState<{ texto: string; tom: "ok" | "erro" | "alerta" } | null>(null);
  const colunasRef = useRef<HTMLDivElement>(null);
  const noQuadro = filtros.visao === "quadro";

  useEffect(() => { if (!aviso) return; const t = setTimeout(() => setAviso(null), 7000); return () => clearTimeout(t); }, [aviso]);
  useEffect(() => setBusca(filtros.busca ?? ""), [filtros.busca]);
  // A página ou o filtro mudou: a seleção é só do que está na tela.
  const idsDaPagina = useMemo(() => (lista?.itens ?? []).map((l) => l.id).join(","), [lista]);
  useEffect(() => { setSelecionadas((s) => s.filter((id) => idsDaPagina.split(",").includes(id))); }, [idsDaPagina]);
  useEffect(() => { if (noQuadro) { setSelecionando(false); setSelecionadas([]); } }, [noQuadro]);

  const ir = (novos: FiltrosDaTela, lancamento: string | null = null) => iniciar(() => router.push(hrefDaTela(novos, lancamento), { scroll: false }));
  const abrir = (id: string) => ir(filtros, id);
  const [ficha, fecharFicha] = useFichaDoEndereco("lancamento", fichaDoServidor, hrefDaTela(filtros));
  const recarregar = () => router.refresh();

  // A busca espera a pessoa parar de digitar; Enter busca na hora.
  useEffect(() => {
    if (busca.trim() === (filtros.busca ?? "")) return;
    const t = setTimeout(() => ir(comFiltros(filtros, { busca: busca.trim() || undefined }) as FiltrosDaTela), 450);
    return () => clearTimeout(t);
  }, [busca]);
  const buscar = (e: FormEvent) => { e.preventDefault(); ir(comFiltros(filtros, { busca: busca.trim() || undefined })); };

  const itens = lista?.itens ?? [];
  const total = lista?.total ?? 0;
  const paginas = lista?.paginas ?? 1;
  const tamanho = lista?.tamanho ?? TAMANHO_DA_PAGINA_DA_TELA;
  const marcados = itens.filter((l) => selecionadas.includes(l.id));
  const empresaAtual = EMPRESAS.find((e) => e.valor === (filtros.empresa ?? "todas"))!;
  const filtrado = temFiltroNaTela(filtros);
  const ate = diaEMes(resumo.ate);
  const nAvancados = quantosFiltrosAvancados(filtros);
  const atrasados = (resumo.vencidos.quantidadeAReceber ?? 0) + (resumo.vencidos.quantidadeAPagar ?? 0);
  const podeCriar = opcoes !== null && (alcance.saidas || alcance.entradas);
  const quadroVazio = quadro?.colunas.every((c) => c.quantidade === 0) ?? true;
  const semNada = noQuadro ? quadroVazio : itens.length === 0;

  function alternar(id: string) { setSelecionadas((s) => (s.includes(id) ? s.filter((x) => x !== id) : [...s, id])); }
  function alternarPagina() { setSelecionadas((s) => (itens.every((l) => s.includes(l.id)) ? s.filter((id) => !idsDaPagina.split(",").includes(id)) : [...new Set([...s, ...itens.map((l) => l.id)])])); }
  function sairDaSelecao() { setSelecionando(false); setSelecionadas([]); }

  async function lote(corpo: Record<string, unknown>, sucesso: (r: ResultadoDoLote) => string) {
    setAplicando(true);
    const r = await enviar<ResultadoDoLote>("/api/financeiro/lancamentos/lote", "POST", corpo);
    setAplicando(false);
    if (!r.ok) { setAviso({ texto: fraseDaRecusa(r.erro), tom: "erro" }); return null; }
    const falhas = r.dados.resultados.filter((x) => !x.ok);
    setAviso(falhas.length === 0 ? { texto: sucesso(r.dados), tom: "ok" }
      : { texto: `${r.dados.passaram} passaram e ${r.dados.falharam} não: ${falhas.slice(0, 3).map((x) => `${x.codigo} (${"erro" in x ? x.erro : ""})`).join("; ")}.`, tom: "alerta" });
    if (r.dados.passaram > 0) { setSelecionadas(falhas.map((x) => x.id)); recarregar(); }
    return r.dados;
  }

  async function baixarComprovantes() {
    setAplicando(true);
    try {
      const resposta = await fetch(`/api/financeiro/comprovantes.zip?${new URLSearchParams({ ids: selecionadas.join(",") })}`);
      if (!resposta.ok) { setAviso({ texto: fraseDaRecusa(lerErro(await resposta.json().catch(() => null), "Não foi possível montar o .zip. Tente de novo.")), tom: "erro" }); return; }
      const nome = /filename\*?=(?:UTF-8'')?"?([^";]+)"?/i.exec(resposta.headers.get("content-disposition") ?? "")?.[1];
      const url = URL.createObjectURL(await resposta.blob());
      const link = document.createElement("a");
      link.href = url; link.download = nome ? decodeURIComponent(nome) : "comprovantes.zip";
      document.body.append(link); link.click(); link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch {
      setAviso({ texto: "Sem conexão com o servidor. Tente de novo.", tom: "erro" });
    } finally {
      setAplicando(false);
    }
  }

  function aplicar(acao: AcaoDoLote, destino: string) {
    if (acao === "pagar") { setPagando({ itens: marcados.filter((l) => l.tipo === "saida" && l.etapa === "aprovada" && !l.cancelado), dia: destino === "ontem" ? "ontem" : "hoje" }); return; }
    if (acao === "aprovar") { setAprovando(marcados.filter((l) => l.tipo === "saida" && l.etapa === "aberta" && !l.cancelado)); return; }
    if (acao === "comprovantes") { void baixarComprovantes(); return; }
    const pessoa = opcoes?.responsaveis?.find((p) => p.id === destino);
    void lote({ acao: "mudar_responsavel", ids: selecionadas, responsavelId: destino }, (r) => `${r.passaram} ${r.passaram === 1 ? "lançamento passou" : "lançamentos passaram"} para ${pessoa?.nome.split(" ")[0] ?? "a pessoa escolhida"}.`);
  }

  const metricas = [
    resumo.aReceber ? { chave: "receber", rotulo: "A receber", ate, valor: valorEmReais(resumo.aReceber.valor), nota: `${resumo.aReceber.quantidade} ${resumo.aReceber.quantidade === 1 ? "cobrança" : "cobranças"}`, icone: ArrowDown, tom: "ok" } : null,
    resumo.aPagar ? { chave: "pagar", rotulo: "A pagar", ate, valor: valorEmReais(resumo.aPagar.valor), nota: `${resumo.aPagar.quantidade} ${resumo.aPagar.quantidade === 1 ? "conta" : "contas"}`, icone: ArrowUp, tom: "neutro" } : null,
    resumo.saldoProjetado ? { chave: "saldo", rotulo: "Saldo projetado", valor: valorEmReais(resumo.saldoProjetado.valor), nota: `em ${ate}`, icone: ChartNoAxesCombined, tom: "ok" } : null,
    { chave: "atraso", rotulo: "Em atraso", valor: valorEmReais(resumo.vencidos.valor), nota: atrasados > 0 ? `${atrasados} ${atrasados === 1 ? "lançamento" : "lançamentos"}` : "nada vencido", icone: CircleAlert, tom: "perigo" },
  ].filter((m): m is NonNullable<typeof m> => m !== null);

  const vazio = semNada ? <div className={estilos.vazio} role="status">
    <strong>{filtrado ? "Nenhum lançamento com esses filtros" : "Nenhum lançamento em aberto"}</strong>
    <p>{filtrado ? "Experimente outra busca ou limpe os filtros." : "As saídas nascem dos pedidos de compra aprovados ou de uma conta avulsa; as entradas, das cobranças de cada cliente."}</p>
    {filtrado ? <button type="button" onClick={() => ir(semFiltros(filtros))}>Limpar filtros</button> : null}
  </div> : null;

  return <div className={estilos.pagina} aria-busy={carregando || undefined}>
    <header className={estilos.cabecalho}>
      <div className={estilos.titulos}><h1>Lançamentos</h1><p>Entradas e saídas das duas empresas.</p></div>
      <div className={estilos.acoes}>
        <form className={estilos.busca} role="search" aria-label="Buscar lançamentos" onSubmit={buscar}>
          <Search size={18} strokeWidth={1.3} absoluteStrokeWidth aria-hidden="true" />
          <input type="search" maxLength={120} value={busca} onChange={(e) => setBusca(e.target.value)} placeholder="Buscar cliente ou fornecedor…" aria-label="Buscar cliente, fornecedor ou código" />
        </form>
        {podeCriar ? <button type="button" className={estilos.primario} onClick={() => setNovo(true)}><Plus size={16} strokeWidth={1.4} absoluteStrokeWidth aria-hidden="true" />Novo lançamento</button> : null}
      </div>
    </header>

    <div className={estilos.visoesEFiltros}>
      <div className={estilos.seletor} role="tablist" aria-label="Visão dos lançamentos">
        <button type="button" role="tab" aria-selected={!noQuadro} onClick={() => ir({ ...filtros, visao: "lista", pagina: 1 })}><List size={15} strokeWidth={1.3} absoluteStrokeWidth aria-hidden="true" />Lista</button>
        <button type="button" role="tab" aria-selected={noQuadro} onClick={() => ir({ ...filtros, visao: "quadro", pagina: 1 })}><SquareKanban size={15} strokeWidth={1.3} absoluteStrokeWidth aria-hidden="true" />Quadro</button>
      </div>
      {noQuadro ? <BarraRolagemMinimalista containerRef={colunasRef} className={estilos.rolagemDoQuadro} /> : null}
      <div className={estilos.filtros}>
        <Select value={filtros.empresa ?? "todas"} onValueChange={(v) => ir(comFiltros(filtros, { empresa: v === "todas" ? undefined : (v as "plugga" | "waze") }))}>
          <TriggerDoSelect className={`${estilos.gatilho} ${estilos.empresaDoFiltro}`} aria-label="Empresa">
            <i className={estilos.ponto} aria-hidden="true" /><strong>{empresaAtual.rotulo}</strong>{empresaAtual.complemento ? <small>· {empresaAtual.complemento}</small> : null}
            <ChevronDown size={16} strokeWidth={1.3} absoluteStrokeWidth aria-hidden="true" />
          </TriggerDoSelect>
          <SelectContent align="end">{EMPRESAS.map((e) => <SelectItem key={e.valor} value={e.valor}>{e.rotulo}{e.complemento ? ` · ${e.complemento}` : ""}</SelectItem>)}</SelectContent>
        </Select>
        <button type="button" className={estilos.botaoDeIcone} data-ativo={nAvancados > 0 ? "true" : undefined} aria-label={nAvancados ? `Filtros avançados, ${nAvancados} ligados` : "Filtros avançados"} title="Filtros avançados" onClick={() => setAvancados(true)}>
          <SlidersHorizontal size={18} strokeWidth={1.3} absoluteStrokeWidth aria-hidden="true" />{nAvancados > 0 ? <span className={estilos.contagem}>{nAvancados}</span> : null}
        </button>
        <button type="button" className={`${estilos.botaoDeIcone} ${estilos.soDesktop}`} aria-label="Baixar comprovantes do período (.zip)" title="Baixar comprovantes do período (.zip)" onClick={() => setBaixando(true)}><Download size={18} strokeWidth={1.3} absoluteStrokeWidth aria-hidden="true" /></button>
      </div>
    </div>

    {metricas.length && !noQuadro ? <div className={estilos.resumo} role="group" aria-label={`Resumo do caixa${filtros.empresa ? ` da ${filtros.empresa === "plugga" ? "Plugga" : "Waze"}` : ""}`}>
      {metricas.map((m) => <div key={m.chave} className={estilos.metrica}>
        <span className={estilos.iconeDaMetrica} data-tom={m.tom}><m.icone size={16} strokeWidth={1.3} absoluteStrokeWidth aria-hidden="true" /></span>
        <span className={estilos.textoDaMetrica}><small>{m.rotulo}{"ate" in m && m.ate ? <span className={estilos.ateNoRotulo}> até {m.ate}</span> : null}</small><strong data-tom={m.tom === "perigo" ? "perigo" : undefined}>{m.valor}</strong><small>{m.nota}</small></span>
      </div>)}
    </div> : null}

    {aviso ? <p className={`${estilos.aviso} ${aviso.tom === "erro" ? estilos.avisoErro : aviso.tom === "alerta" ? estilos.avisoAlerta : ""}`} role={aviso.tom === "erro" ? "alert" : "status"}>{aviso.texto}</p> : null}
    {falhaDaFicha === "nao_encontrada" ? <p className={`${estilos.aviso} ${estilos.avisoAlerta}`} role="status">Lançamento não encontrado. O link pode estar errado ou ele não é de um tipo que você alcança.</p> : null}
    {falhaDaFicha === "indisponivel" ? <p className={`${estilos.aviso} ${estilos.avisoErro}`} role="alert">Não foi possível abrir o lançamento agora. Tente de novo em instantes.</p> : null}
    {opcoes === null && (alcance.saidas || alcance.entradas) ? <p className={`${estilos.aviso} ${estilos.avisoAlerta}`} role="status">Não foi possível carregar as categorias e as contas: criar, editar e os filtros por categoria e banco ficam desligados até recarregar a página.</p> : null}

    {noQuadro
      ? (vazio ?? <QuadroDeLancamentos colunas={quadro?.colunas ?? []} colunasRef={colunasRef} aoAbrir={abrir} />)
      : <section className={estilos.cartao} aria-label="Lista de lançamentos">
        <div className={estilos.cabecalhoDoCartao}>
          <div className={estilos.total}><h2>{totalDaLista(filtros.status, total)}</h2>{lista?.totais ? <span>{fraseDosTotais(lista.totais)}</span> : null}</div>
          <div className={estilos.situacao}>
            <div className={estilos.abas} role="tablist" aria-label="Status dos lançamentos">
              {ABAS_DE_STATUS.map((s) => { const Icone = ICONE_DA_ABA[s]; return <button key={s} type="button" role="tab" aria-selected={filtros.status === s && !filtros.situacao} aria-label={ROTULO_DO_STATUS[s]} title={ROTULO_DO_STATUS[s]}
                onClick={() => ir(comFiltros(filtros, { status: s }))}><Icone size={15} strokeWidth={1.3} absoluteStrokeWidth aria-hidden="true" /><span>{ROTULO_DO_STATUS[s]}</span></button>; })}
            </div>
            {alcance.saidas || alcance.entradas ? <button type="button" className={estilos.botaoDeIcone} aria-pressed={selecionando} aria-label={selecionando ? "Sair da seleção" : "Selecionar lançamentos"} title="Selecionar vários"
              onClick={() => (selecionando ? sairDaSelecao() : setSelecionando(true))}><SquareCheckBig size={18} strokeWidth={1.3} absoluteStrokeWidth aria-hidden="true" /></button> : null}
          </div>
        </div>
        {vazio ?? <TabelaDeLancamentos itens={itens} total={total} pagina={lista?.pagina ?? filtros.pagina} paginas={paginas} tamanho={tamanho} filtros={filtros} selecionando={selecionando} selecionadas={selecionadas}
          aoAlternar={alternar} aoAlternarPagina={alternarPagina} aoOrdenar={(o) => ir(comOrdem(filtros, o))} aoAbrir={abrir} aoEstornar={setEstornando}
          aoSelecionarLinha={(id) => { setSelecionando(true); alternar(id); }} aoMudarPagina={(p) => ir({ ...filtros, pagina: p })} />}
      </section>}

    {selecionando && !noQuadro && selecionadas.length > 0 ? <BarraDoLote selecionadas={marcados} gerente={gerente} pessoas={opcoes?.responsaveis ?? []} aplicando={aplicando} aoLimpar={sairDaSelecao} aoAplicar={aplicar} /> : null}

    {ficha ? <JanelaDoLancamento key={ficha.id} lancamento={ficha} opcoes={opcoes} gerente={gerente} aoFechar={fecharFicha} aoAtualizar={recarregar} /> : null}
    {novo && opcoes ? <NovoLancamento opcoes={opcoes} usuario={usuario} permissao={{ gerente, recebe: alcance.entradas }} podeDespesa={alcance.saidas} podeReceita={alcance.entradas} aoCancelar={() => setNovo(false)}
      aoCriar={(l) => { setNovo(false); setAviso({ texto: `${l.codigo} criado.`, tom: "ok" }); ir(filtros, l.id); recarregar(); }}
      aoAbrirExistente={(id) => { setNovo(false); ir(filtros, id); }} /> : null}
    {avancados ? <FiltrosAvancados filtros={filtros} opcoes={opcoes} alcance={alcance} aoFechar={() => setAvancados(false)} aoAplicar={(novos) => { setAvancados(false); ir(novos); }} /> : null}
    {baixando ? <BaixarComprovantes empresaInicial={filtros.empresa ?? null} alcance={alcance} aoFechar={() => setBaixando(false)} /> : null}
    {pagando ? <PagarEmLote itens={pagando.itens} dia={pagando.dia} hoje={hoje} aoFechar={() => setPagando(null)} aoAbrirLancamento={(id) => { setPagando(null); abrir(id); }}
      aoConcluir={(texto) => { setPagando(null); setSelecionadas([]); setAviso({ texto, tom: "ok" }); recarregar(); }} /> : null}
    {estornando?.pagamentoVisto ? <EstornarPagamento pagamentoVisto={estornando.pagamentoVisto} codigo={estornando.codigo}
      aoVoltar={() => setEstornando(null)} aoEstornar={async (acao) => {
        const r = await enviar<Lancamento>(`/api/financeiro/lancamentos/${estornando.id}/acoes`, "POST", acao);
        if (!r.ok) {
          if (r.erro.codigo === "CONFLITO_ESTADO") recarregar();
          return Object.values(r.erro.porCampo)[0] ?? r.erro.mensagem;
        }
        setEstornando(null);
        setAviso({ texto: `Pagamento de ${estornando.codigo} estornado.`, tom: "ok" });
        recarregar();
        return null;
      }} /> : null}
    {aprovando ? <PopupPadrao titulo={aprovando.length === 1 ? "Aprovar esta despesa?" : `Aprovar ${aprovando.length} despesas?`} mensagem={aprovando.length === 1 ? "A conta fica liberada para pagamento." : "As contas ficam liberadas para pagamento."} tom="sucesso" icone={CircleCheck} iconeDaAcao={ShieldCheck}
      rotuloDaAcao={aplicando ? "Aprovando…" : "Aprovar"} acaoDesabilitada={aplicando} aoVoltar={() => { if (!aplicando) setAprovando(null); }}
      aoConfirmar={() => { const ids = aprovando.map((l) => l.id); void lote({ acao: "aprovar", ids }, (r) => `${r.passaram} ${r.passaram === 1 ? "despesa aprovada" : "despesas aprovadas"}.`).then(() => setAprovando(null)); }} /> : null}
  </div>;
}

