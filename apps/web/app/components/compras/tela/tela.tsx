"use client";

import { Trigger } from "@radix-ui/react-select";
import type { OpcoesDeCompraResposta, PedidoDeCompra, PedidoDeCompraResumo, QuadroDeComprasResposta } from "@plugga/shared";
import { Banknote, Check, ChevronDown, CreditCard, Eye, History, MapPin, Package, Pencil, Plus, RotateCw, Search, ShoppingCart, SquareCheck, SquareKanban, List, Undo2, User, UserRound, X } from "lucide-react";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useMemo, useRef, useState, useTransition, type FormEvent } from "react";

import { enviar } from "../../../lib/clientes";
import { COR_DA_EMPRESA, hrefDeCompras, periodosDeCompra, ROTULO_DA_EMPRESA, ROTULO_DO_PERIODO, situacoesDaLista, textosDaBusca, type FiltrosDeCompras, type SituacaoDaLista } from "../../../lib/compras";
import { casaComBusca, estaAtrasado, ordenarPedidos, pedidosDaAba, proximaOrdem, textoDoLote, type AcaoDoCartao, type Ordem, type ResultadoDoLote } from "../../../lib/compras-tela";
import type { FalhaDaFicha } from "../../../lib/ficha-do-pedido";
import { useFichaDoEndereco } from "../../../lib/use-ficha-do-endereco";
import { type ItemDoMenu } from "../../clientes/base/menu-de-acoes";
import { FiltroDePeriodo, type EscolhaDePeriodo } from "../../filtro-de-periodo";
import { BarraRolagemMinimalista } from "../../pipelines/quadro-do-pipeline";
import { Select, SelectContent, SelectItem, SelectValue } from "../../ui/shadcn/select";
import { buscarPedido, caminhoDoPedido, executarAcao } from "./acoes";
import { BarraDoLote } from "./barra-do-lote";
import { JanelaAberta, type TipoDeJanela } from "./janela-aberta";
import { JanelaDetalhes, type AbaDaFicha } from "./janela-detalhes";
import { JanelaDoPedido } from "./janela-do-pedido";
import { Andamento, Lista } from "./lista";
import { ICONE } from "./pecas";
import { Quadro, useEtapaNoCelular } from "./quadro";
import estilos from "./tela.module.css";

type Coluna = QuadroDeComprasResposta["colunas"][number];
export type ListaDaTela = { itens: PedidoDeCompraResumo[]; total: number };
export type ListasDaTela = { emAndamento: ListaDaTela; concluidos: ListaDaTela; todos: ListaDaTela };

/**
 * Compras (Figma 01A a 01O): o quadro das 7 etapas e a lista de todos os pedidos.
 * Filtros, visão e a ficha aberta ficam no endereço; as ações abrem janelas por cima.
 */
export function TelaDeCompras({ filtros, colunas, listas, opcoes, ficha: fichaDoServidor, falhaDaFicha, podeCriar, podeCadastrarFornecedor }: {
  filtros: FiltrosDeCompras;
  /** As colunas do quadro; na lista alimentam o "Comprando agora". */
  colunas: Coluna[];
  /** Só na lista. */
  listas: ListasDaTela | null;
  opcoes: OpcoesDeCompraResposta;
  ficha: PedidoDeCompra | null;
  falhaDaFicha: FalhaDaFicha | null;
  /** Só quem opera Compras cria e muda pedidos; o Financeiro abre a tela para aprovar e pagar. */
  podeCriar: boolean;
  podeCadastrarFornecedor: boolean;
}) {
  const router = useRouter();
  const situacaoNaUrl = useSearchParams().get("situacao");
  const [carregando, iniciar] = useTransition();
  const [busca, setBusca] = useState(filtros.busca ?? "");
  const [selecionando, setSelecionando] = useState(false);
  const [marcados, setMarcados] = useState<ReadonlySet<string>>(() => new Set());
  const [aplicando, setAplicando] = useState(false);
  const [ordem, setOrdem] = useState<Ordem>(null);
  const [paginaAtual, setPaginaAtual] = useState(1);
  const [janela, setJanela] = useState<{ tipo: TipoDeJanela; pedido: PedidoDeCompra } | null>(null);
  const [novo, setNovo] = useState<{ modelo?: PedidoDeCompra } | null>(null);
  const [abaDaFicha, setAbaDaFicha] = useState<AbaDaFicha>("geral");
  const [ocupado, setOcupado] = useState<string | null>(null);
  const [aviso, setAviso] = useState<{ tom: "ok" | "erro"; texto: string } | null>(null);
  const colunasRef = useRef<HTMLDivElement>(null);
  const quadro = filtros.visao === "quadro";
  const situacao = situacoesDaLista.find((s) => s === situacaoNaUrl) ?? "em_andamento";
  const filtrosAtuais = { ...filtros, situacao };

  const hrefAtual = hrefDeCompras(filtrosAtuais);
  const [ficha, fecharFicha] = useFichaDoEndereco("pedido", fichaDoServidor, hrefAtual);
  const ir = (parcial: Partial<FiltrosDeCompras>, pedido: string | null = null, substituir = false) => iniciar(() => {
    const href = hrefDeCompras({ ...filtrosAtuais, ...parcial }, pedido);
    if (substituir) router.replace(href, { scroll: false }); else router.push(href, { scroll: false });
  });
  const atualizar = () => iniciar(() => router.refresh());

  useEffect(() => setBusca(filtros.busca ?? ""), [filtros.busca]);
  // Na lista a busca vai para a API: espera a pessoa parar de digitar.
  useEffect(() => {
    if (quadro || busca.trim() === (filtros.busca ?? "")) return;
    const espera = setTimeout(() => ir({ busca: busca.trim() || undefined }, null, true), 400);
    return () => clearTimeout(espera);
  }, [busca, quadro, situacao]);
  // Outra aba ou outros filtros começam na primeira página.
  useEffect(() => setPaginaAtual(1), [situacao, filtros.busca, filtros.empresa, filtros.responsavel, filtros.periodo, filtros.intervalo?.de, filtros.intervalo?.ate]);
  useEffect(() => { setSelecionando(false); setMarcados(new Set()); }, [filtros.visao]);

  // No quadro a busca filtra enquanto se digita.
  const colunasVisiveis = quadro ? colunas.map((c) => {
    const visiveis = c.pedidos.filter((p) => casaComBusca(p, busca));
    return visiveis.length === c.pedidos.length ? c : { ...c, pedidos: visiveis, quantidade: visiveis.length, valorTotal: String(visiveis.reduce((s, p) => s + Number(p.valor ?? 0), 0)) };
  }) : colunas;
  const [etapa, escolherEtapa] = useEtapaNoCelular(colunasVisiveis);

  const daAba = useMemo(() => listas ? pedidosDaAba(situacao, { emAndamento: listas.emAndamento.itens, concluidos: listas.concluidos.itens, todos: listas.todos.itens }) : [], [listas, situacao]);
  const ordenados = useMemo(() => ordenarPedidos(daAba, ordem), [daAba, ordem]);
  const listaDaAba = listas ? (situacao === "concluido" ? listas.concluidos : situacao === "todos" ? listas.todos : listas.emAndamento) : null;
  const totalDaAba = situacao === "atrasado" ? daAba.length : listaDaAba?.total ?? 0;
  const atrasados = listas ? listas.emAndamento.itens.filter(estaAtrasado).length : 0;
  const filtrado = Boolean(filtros.busca || filtros.empresa || filtros.responsavel || filtros.periodo || filtros.intervalo);
  const semPedidos = quadro && !filtrado && !busca.trim() && colunas.every((c) => c.quantidade === 0);

  function limpar() {
    setBusca("");
    iniciar(() => router.push(hrefDeCompras({ visao: filtros.visao, situacao }), { scroll: false }));
  }

  function mudarAba(aba: SituacaoDaLista) {
    if (aba === situacao) return;
    setPaginaAtual(1);
    // O servidor já carregou os pedidos das quatro abas.
    window.history.pushState(null, "", hrefDeCompras({ ...filtrosAtuais, situacao: aba }));
  }

  function alternar(id: string) {
    setMarcados((m) => { const n = new Set(m); if (!n.delete(id)) n.add(id); return n; });
  }
  const marcarTodos = (ids: string[], marcar: boolean) => setMarcados((m) => { const n = new Set(m); ids.forEach((id) => (marcar ? n.add(id) : n.delete(id))); return n; });
  function alternarSelecao() { setSelecionando((s) => !s); setMarcados(new Set()); setAviso(null); }

  const abrir = (id: string, aba: AbaDaFicha = "geral") => { setAbaDaFicha(aba); setAviso(null); ir({}, id); };

  /** Lê o pedido inteiro e abre a janela; "Conferir estoque" começa a análise antes. */
  async function abrirJanela(id: string, tipo: TipoDeJanela | "modelo", iniciarAnalise = false) {
    setOcupado(id); setAviso(null);
    const r = await buscarPedido(id);
    if (!r.ok) { setOcupado(null); setAviso({ tom: "erro", texto: r.erro.mensagem }); return; }
    let pedido = r.dados;
    if (iniciarAnalise && pedido.etapa === "pedido_gerado") {
      const acao = await executarAcao(pedido, { acao: "iniciar_analise" });
      if (!acao.ok) { setOcupado(null); setAviso({ tom: "erro", texto: acao.erro }); atualizar(); return; }
      pedido = acao.pedido;
      atualizar();
    }
    setOcupado(null);
    if (tipo === "modelo") setNovo({ modelo: pedido }); else setJanela({ tipo, pedido });
  }

  function agir(p: PedidoDeCompraResumo, acao: AcaoDoCartao) {
    if (acao.janela === "comparar") abrir(p.id, "cotacoes");
    else void abrirJanela(p.id, acao.janela, acao.iniciarAnalise);
  }

  /** As ações do "⋯" (Figma 01O), conforme a etapa e o que a pessoa pode. */
  function menu(p: PedidoDeCompraResumo): ItemDoMenu[] {
    const c = p.cartao;
    const pode = (a: NonNullable<typeof c>["acoesPermitidas"][number]) => c?.acoesPermitidas.includes(a) ?? false;
    const aberto = p.situacao === "em_andamento";
    const item = (rotulo: string, icone: ItemDoMenu["icone"], aoEscolher: () => void): ItemDoMenu => ({ rotulo, icone, aoEscolher });
    const itens: ItemDoMenu[] = [item("Ver detalhes", Eye, () => abrir(p.id))];
    if (aberto) {
      if (p.etapa === "pedido_gerado" && pode("iniciar_analise")) itens.push(item("Conferir estoque", Package, () => void abrirJanela(p.id, "analise_estoque", true)));
      if (p.etapa === "analise_estoque" && pode("decidir_estoque")) itens.push(item("Analisar estoque", Package, () => void abrirJanela(p.id, "analise_estoque")));
      if (c?.podeRegistrarCotacao) itens.push(item("Adicionar cotação", Banknote, () => void abrirJanela(p.id, "cotacao")));
      if (pode("aprovar")) itens.push(item("Aprovar compra", Check, () => void abrirJanela(p.id, "aprovar")));
      if (pode("revisar")) itens.push(item("Devolver para cotação", Undo2, () => void abrirJanela(p.id, "devolver")));
      if (pode("seguir_para_retirada")) itens.push(item("Seguir para Retirada", CreditCard, () => void abrirJanela(p.id, "pagamento")));
      if (pode("registrar_pagamento")) itens.push(item("Registrar pagamento", CreditCard, () => void abrirJanela(p.id, "pagamento")));
      if (pode("confirmar_recebimento")) itens.push(item("Confirmar retirada", MapPin, () => void abrirJanela(p.id, "retirada")));
      if (c?.podeEditar && !pode("aprovar") && !pode("revisar")) itens.push(
        item("Editar", Pencil, () => void abrirJanela(p.id, "editar")),
        item("Mudar responsável", UserRound, () => void abrirJanela(p.id, "responsavel")),
      );
    } else if (podeCriar) itens.push(item("Comprar de novo", RotateCw, () => void abrirJanela(p.id, "modelo")));
    itens.push(item("Ver histórico", History, () => void abrirJanela(p.id, "historico")));
    if (pode("cancelar")) itens.push({ ...item(c?.entregas ? "Cancelar restante" : "Cancelar pedido", X, () => void abrirJanela(p.id, "cancelar")), perigo: true, divisorAntes: true });
    return itens;
  }

  /** Um PATCH por pedido: quem falhar continua selecionado e a mensagem diz quais mudaram. */
  async function mudarResponsavelEmLote(responsavelId: string) {
    const numeros = new Map([...colunas.flatMap((c) => c.pedidos), ...(listas ? [...listas.emAndamento.itens, ...listas.concluidos.itens, ...listas.todos.itens] : [])].map((p) => [p.id, p.numero]));
    setAplicando(true); setAviso(null);
    const resultado: ResultadoDoLote = { trocados: [], falharam: [] };
    for (const id of marcados) {
      const r = await enviar<PedidoDeCompra>(caminhoDoPedido(id), "PATCH", { responsavelId });
      if (r.ok) resultado.trocados.push(id);
      else resultado.falharam.push({ id, numero: numeros.get(id) ?? 0, erro: r.erro.porCampo.responsavelId ?? r.erro.mensagem });
    }
    setAplicando(false);
    setMarcados(new Set(resultado.falharam.map((f) => f.id)));
    if (!resultado.falharam.length) setSelecionando(false);
    setAviso({ tom: resultado.falharam.length ? "erro" : "ok", texto: textoDoLote(resultado, numeros) });
    atualizar();
  }

  const concluirJanela = (mensagem: string | null) => { setJanela(null); setAviso(mensagem ? { tom: "ok", texto: mensagem } : null); atualizar(); };
  const mudarPeriodo = (e: EscolhaDePeriodo) => ir({ periodo: (e.atalho || undefined) as FiltrosDeCompras["periodo"], intervalo: e.intervalo ?? undefined });
  const botaoDaSelecao = podeCriar ? <button type="button" className={estilos.botaoDeIcone} aria-pressed={selecionando} aria-label="Selecionar pedidos" title="Selecionar pedidos" onClick={alternarSelecao}><SquareCheck size={18} {...ICONE} /></button> : null;

  return <div className={estilos.pagina} aria-busy={carregando}>
    <header className={estilos.cabecalho}>
      <div className={estilos.titulos}>
        <h1>Compras</h1>
        <p>Do pedido até o material chegar.</p>
      </div>
      <div className={estilos.acoes}>
        <form className={estilos.busca} role="search" aria-label="Buscar pedidos" onClick={(e) => e.currentTarget.querySelector("input")?.focus()} onSubmit={(e: FormEvent) => { e.preventDefault(); ir({ busca: busca.trim() || undefined }, null, true); }}>
          <Search size={18} {...ICONE} />
          <input type="search" maxLength={150} aria-label={textosDaBusca(filtros.visao).rotulo} placeholder={textosDaBusca(filtros.visao).dica} value={busca} onChange={(e) => setBusca(e.target.value)} />
        </form>
        {podeCriar ? <button type="button" className={estilos.primario} onClick={() => setNovo({})}><Plus size={16} {...ICONE} />Novo pedido</button> : null}
      </div>
    </header>

    <div className={estilos.visoesEFiltros}>
      <div className={estilos.seletor} role="tablist" aria-label="Visualização dos pedidos">
        {([["quadro", "Quadro", SquareKanban], ["lista", "Lista", List]] as const).map(([valor, rotulo, Icone]) => <button key={valor} type="button" role="tab" aria-selected={filtros.visao === valor} onClick={() => ir({ visao: valor })}>
          <Icone size={16} {...ICONE} /><span>{rotulo}</span>
        </button>)}
      </div>
      {quadro ? <BarraRolagemMinimalista containerRef={colunasRef} className={estilos.rolagem} /> : null}
      <div className={estilos.filtros} role="group" aria-label="Filtros de pedidos">
        <Select value={filtros.empresa ?? "todas"} onValueChange={(v) => ir({ empresa: v === "todas" ? undefined : (v as FiltrosDeCompras["empresa"]) })}>
          <Trigger className={`${estilos.gatilho} ${estilos.filtroDaEmpresa}`} aria-label="Empresa">
            <i className={estilos.ponto} aria-hidden="true" style={filtros.empresa ? { background: COR_DA_EMPRESA[filtros.empresa] } : undefined} />
            <span><SelectValue /></span>
            <ChevronDown size={16} {...ICONE} />
          </Trigger>
          <SelectContent className={estilos.menu} align="end" aria-label="Empresa">
            <SelectItem value="todas" textValue="Todas as empresas" icone={<i className={estilos.ponto} aria-hidden="true" />}>Todas as empresas</SelectItem>
            {(["plugga", "waze"] as const).map((e) => <SelectItem key={e} value={e} textValue={ROTULO_DA_EMPRESA[e]} icone={<i className={estilos.ponto} style={{ background: COR_DA_EMPRESA[e] }} aria-hidden="true" />}>{ROTULO_DA_EMPRESA[e]}</SelectItem>)}
          </SelectContent>
        </Select>
        {quadro ? botaoDaSelecao : <>
          <Select value={filtros.responsavel ?? "todos"} onValueChange={(v) => ir({ responsavel: v === "todos" ? undefined : v })}>
            <Trigger className={estilos.gatilho} aria-label="Responsável">
              <User size={16} {...ICONE} />
              <span><SelectValue>{filtros.responsavel ? undefined : "Responsável"}</SelectValue></span>
              <ChevronDown size={16} {...ICONE} />
            </Trigger>
            <SelectContent className={estilos.menu} align="end" aria-label="Responsável">
              <SelectItem value="todos" textValue="Todos os responsáveis" icone={<User size={16} {...ICONE} />}>Todos os responsáveis</SelectItem>
              {opcoes.pessoas.map((p) => <SelectItem key={p.id} value={p.id} textValue={p.nome} icone={<User size={16} {...ICONE} />}>{p.nome}</SelectItem>)}
            </SelectContent>
          </Select>
          <div className={estilos.periodo}>
            <FiltroDePeriodo classeDoPainel={estilos.menuPeriodo} temaDoIntervalo="suprimentos" rotuloDoTodos="Qualquer período" atalhos={periodosDeCompra.map((p) => ({ value: p, label: ROTULO_DO_PERIODO[p] }))}
              atalho={filtros.periodo ?? ""} intervalo={filtros.intervalo ?? null} aoMudar={mudarPeriodo} />
          </div>
        </>}
      </div>
    </div>

    {falhaDaFicha ? <p className={`${estilos.aviso} ${falhaDaFicha.tipo === "consulta" ? estilos.avisoErro : estilos.avisoAlerta}`} role={falhaDaFicha.tipo === "consulta" ? "alert" : "status"}>
      {falhaDaFicha.texto}
      {falhaDaFicha.tipo === "consulta" ? <button type="button" onClick={atualizar}>Tentar de novo</button> : null}
    </p> : null}
    {aviso ? <p className={`${estilos.aviso} ${aviso.tom === "erro" ? estilos.avisoErro : ""}`} role={aviso.tom === "erro" ? "alert" : "status"}>
      {aviso.texto}<button type="button" aria-label="Fechar aviso" onClick={() => setAviso(null)}><X size={14} {...ICONE} /></button>
    </p> : null}

    <div className={estilos.conteudo}>
      {quadro ? <>
        {semPedidos ? <div className={estilos.vazio} role="status">
          <span aria-hidden="true"><ShoppingCart size={20} {...ICONE} /></span>
          <strong>Nenhum pedido de compra ainda</strong>
          <p>Quando alguém pedir material ou serviço, o pedido entra em “Pedido gerado” e segue pelas etapas daqui.</p>
        </div> : <Quadro colunas={colunasVisiveis} colunasRef={colunasRef} etapa={etapa} aoEscolherEtapa={escolherEtapa} ocupado={ocupado}
          selecao={{ ativa: selecionando, marcados, alternar }} acoes={{ abrir: (id) => abrir(id), agir, menu }} />}
      </> : <>
        <Andamento colunas={colunas} />
        <Lista pedidos={ordenados} total={totalDaAba} atrasados={atrasados} aba={situacao} aoMudarAba={mudarAba}
          ordem={ordem} aoOrdenar={(c) => { setOrdem((o) => proximaOrdem(o, c)); setPaginaAtual(1); }} paginaAtual={paginaAtual} aoMudarPagina={setPaginaAtual}
          selecao={{ ativa: selecionando, marcados, alternar, marcarTodos }} aoSelecionar={alternarSelecao} podeSelecionar={podeCriar}
          filtrado={filtrado} aoLimpar={limpar} abrir={(id) => abrir(id)} menu={menu} limiteAtingido={Boolean(listaDaAba && listaDaAba.total > listaDaAba.itens.length)} />
      </>}
    </div>

    {selecionando && marcados.size > 0 ? <BarraDoLote quantos={marcados.size} pessoas={opcoes.pessoas} aplicando={aplicando} aoAplicar={(id) => void mudarResponsavelEmLote(id)} aoLimpar={() => setMarcados(new Set())} /> : null}

    {ficha ? <JanelaDetalhes key={ficha.id} pedido={ficha} opcoes={opcoes} abaInicial={abaDaFicha} podeCadastrarFornecedor={podeCadastrarFornecedor} aoFechar={fecharFicha} aoAtualizar={atualizar} /> : null}
    {janela ? <JanelaAberta key={`${janela.tipo}-${janela.pedido.id}`} tipo={janela.tipo} pedido={janela.pedido} opcoes={opcoes} podeCadastrarFornecedor={podeCadastrarFornecedor}
      aoFechar={() => setJanela(null)} aoMudar={(_, mensagem) => concluirJanela(mensagem)} aoRecarregar={(p) => { setJanela((j) => (j ? { ...j, pedido: p } : j)); atualizar(); }} aoFornecedorNovo={atualizar} /> : null}
    {novo && podeCriar ? <JanelaDoPedido opcoes={opcoes} modelo={novo.modelo} aoFechar={() => setNovo(null)} aoSalvar={(p) => { setNovo(null); setAbaDaFicha("geral"); ir({}, p.id); atualizar(); }} /> : null}
  </div>;
}
