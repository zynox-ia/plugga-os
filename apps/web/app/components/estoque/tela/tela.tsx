"use client";

import type { ItemDeEstoque, ItemDeEstoqueNaLista, ListarMovimentacoesResposta, Movimentacao } from "@plugga/shared";
import { Trigger } from "@radix-ui/react-select";
import { Archive, ArrowDownUp, ChevronDown, ChevronLeft, ChevronRight, CircleAlert, CircleCheck, History, LayoutGrid, List, Package, Plus, Search, SquareCheck, X } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState, useTransition, type FormEvent, type KeyboardEvent } from "react";

import { enviar } from "../../../lib/clientes";
import { COR_DA_EMPRESA, hrefDeCompras, numeroDoPedido, ROTULO_DA_EMPRESA } from "../../../lib/compras";
import { hrefDeEstoque, type FiltrosDeEstoque, type TipoRegistravel, type VisaoDoEstoque } from "../../../lib/estoque";
import type { AcessoDoEstoque } from "../../../lib/estoque-acesso";
import { ORDEM_DO_ESTOQUE, ordenarItens, paraRepor, POR_PAGINA, precisaRepor, proximaOrdemDoEstoque, type ModoDeReposicao, type OrdemDoEstoque } from "../../../lib/estoque-tela";
import { paginar } from "../../../lib/fornecedores-tela";
import { useFichaDoEndereco } from "../../../lib/use-ficha-do-endereco";
import { PopupPadrao } from "../../clientes/base/popup-padrao";
import { ICONE } from "../../compras/tela/pecas";
import { Select, SelectContent, SelectItem, SelectValue } from "../../ui/shadcn/select";
import { ItemForm } from "../item-form";
import { DetalheDaMovimentacao, MovimentacoesDoEstoque } from "../movimentacoes-do-estoque";
import { RegistrarMovimentacao } from "../registrar-movimentacao";
import { BarraDeSelecao } from "./barra-de-selecao";
import { Cards } from "./cards";
import { JanelaDetalhes } from "./janela-detalhes";
import { Lista } from "./lista";
import { PedirCompra } from "./pedir-compra";
import type { AcoesDoItem } from "./pecas";
import { ResumoDoEstoque } from "./resumo";
import estilos from "./tela.module.css";

const VISOES: { id: VisaoDoEstoque; rotulo: string; icone: typeof List }[] = [
  { id: "cards", rotulo: "Cards", icone: LayoutGrid },
  { id: "lista", rotulo: "Lista", icone: List },
  { id: "movimentacoes", rotulo: "Movimentações", icone: History },
];

const SITUACOES: { valor: "todos" | "normal" | "abaixo_do_minimo" | "zerado"; rotulo: string; icone: typeof List }[] = [
  { valor: "todos", rotulo: "Todos", icone: List },
  { valor: "normal", rotulo: "Normal", icone: CircleCheck },
  { valor: "abaixo_do_minimo", rotulo: "Baixo", icone: CircleAlert },
  { valor: "zerado", rotulo: "Zerado", icone: Archive },
];

/**
 * Estoque (Figma 03A a 03N): os materiais da Plugga e da Waze em cards ou
 * lista, e as movimentações. Busca, empresa e situação vão para o endereço (a
 * API filtra); os detalhes abrem por cima, com endereço próprio.
 */
export function TelaDeEstoque({ filtros, itens, ativos, inativos, movimentacoes, ficha: fichaDoServidor, fichaNaoEncontrada, hoje, acesso }: {
  filtros: FiltrosDeEstoque;
  /** Os itens ativos com os filtros do endereço. */
  itens: ItemDeEstoqueNaLista[];
  /** Todos os ativos, sem filtro: o resumo e os menus de item. */
  ativos: ItemDeEstoqueNaLista[];
  /** Inativos que a busca achou: aparecem na lista e ficam fora dos totais. */
  inativos: ItemDeEstoqueNaLista[];
  movimentacoes: ListarMovimentacoesResposta | null;
  ficha: ItemDeEstoque | null;
  fichaNaoEncontrada: boolean;
  hoje: string;
  acesso: AcessoDoEstoque;
}) {
  const router = useRouter();
  const [carregando, iniciar] = useTransition();
  const [busca, setBusca] = useState(filtros.busca ?? "");
  const [ordem, setOrdem] = useState<OrdemDoEstoque>(ORDEM_DO_ESTOQUE);
  const [pagina, setPagina] = useState(1);
  const [registrando, setRegistrando] = useState<{ item: ItemDeEstoqueNaLista | null; tipo: TipoRegistravel } | null>(null);
  const [criando, setCriando] = useState(false);
  const [editando, setEditando] = useState<ItemDeEstoque | null>(null);
  const [repondo, setRepondo] = useState<{ itens: ItemDeEstoqueNaLista[]; modo: ModoDeReposicao } | null>(null);
  /** Nulo fora do modo de seleção. */
  const [selecao, setSelecao] = useState<Set<string> | null>(null);
  const [confirmando, setConfirmando] = useState<ItemDeEstoqueNaLista | null>(null);
  const [detalhe, setDetalhe] = useState<Movimentacao | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const [aviso, setAviso] = useState<string | null>(null);
  const [erro, setErro] = useState<string | null>(null);

  const [ficha, fecharFicha] = useFichaDoEndereco("item", fichaDoServidor, hrefDeEstoque(filtros));
  const ir = (parcial: Partial<FiltrosDeEstoque>, item: string | null = null, substituir = false) => iniciar(() => {
    const href = hrefDeEstoque({ ...filtros, ...parcial }, item);
    if (substituir) router.replace(href, { scroll: false }); else router.push(href, { scroll: false });
  });
  const atualizar = () => iniciar(() => router.refresh());

  useEffect(() => setBusca(filtros.busca ?? ""), [filtros.busca]);
  // A busca vai para a API: espera a pessoa parar de digitar.
  useEffect(() => {
    if (busca.trim() === (filtros.busca ?? "")) return;
    const espera = setTimeout(() => ir({ busca: busca.trim() || undefined }, null, true), 400);
    return () => clearTimeout(espera);
  }, [busca]);
  useEffect(() => setPagina(1), [filtros.busca, filtros.saldo, filtros.empresa, filtros.categoria, filtros.visao]);
  useEffect(() => { if (!aviso) return; const t = setTimeout(() => setAviso(null), 5000); return () => clearTimeout(t); }, [aviso]);

  const movimentos = filtros.visao === "movimentacoes";
  const visao = filtros.visao === "lista" ? "lista" : "cards";
  const daEmpresa = useMemo(() => (filtros.empresa ? ativos.filter((i) => i.empresa === filtros.empresa) : ativos), [ativos, filtros.empresa]);
  // Inativo não tem saldo "baixo": só aparece sem filtro de situação.
  const listados = useMemo(() => ordenarItens(filtros.saldo ? itens : [...itens, ...inativos], visao === "lista" ? ordem : ORDEM_DO_ESTOQUE), [itens, inativos, filtros.saldo, ordem, visao]);
  const paginados = paginar(listados, pagina, POR_PAGINA[visao]);
  // Filtros que não têm controle na tela: só chegam pelo endereço.
  const filtroDoEndereco = movimentos
    ? Boolean(filtros.itemId || filtros.intervalo || filtros.periodo !== "30")
    : Boolean(filtros.categoria || filtros.saldo === "com_reserva");
  const paraReporNaTela = itens.filter(precisaRepor).length;

  const abrir = (item: { id: string }) => { setDetalhe(null); setErro(null); ir({}, item.id); };

  /** A edição precisa do item completo (observação e se a empresa ainda pode mudar). */
  async function editar(item: ItemDeEstoqueNaLista) {
    if (ficha?.id === item.id) { setEditando(ficha); return; }
    if (ocupado) return;
    setOcupado(true); setErro(null);
    const r = await enviar<ItemDeEstoque>(`/api/suprimentos/estoque/itens/${item.id}`, "GET");
    setOcupado(false);
    if (r.ok) setEditando(r.dados);
    else setErro(`Não foi possível abrir ${item.nome}: ${r.erro.mensagem}`);
  }

  async function mudarSituacao(item: ItemDeEstoqueNaLista, ativar: boolean) {
    setConfirmando(null); setOcupado(true); setErro(null);
    const r = await enviar<ItemDeEstoque>(`/api/suprimentos/estoque/itens/${item.id}/${ativar ? "reativar" : "inativar"}`, "POST", {});
    setOcupado(false);
    if (!r.ok) { setErro(`Não foi possível ${ativar ? "reativar" : "inativar"} ${item.nome}: ${r.erro.mensagem}`); return; }
    setAviso(`${item.nome} ${ativar ? "reativado" : "inativado"}.`);
    atualizar();
  }

  const acoes: AcoesDoItem = {
    aoVer: abrir,
    aoMovimentar: (item) => setRegistrando({ item, tipo: "saida" }),
    aoEditar: (item) => void editar(item),
    /* Inativar pede confirmação (Figma 03L); reativar é direto. */
    aoMudarSituacao: (item) => (item.ativo ? setConfirmando(item) : void mudarSituacao(item, true)),
    aoPedir: acesso.criaPedidos ? (item) => setRepondo({ itens: [item], modo: "junto" }) : undefined,
  };

  const marcados = selecao ? ativos.filter((i) => selecao.has(i.id)) : [];
  const marcar = (ids: string[], marcado: boolean) => setSelecao((atual) => {
    const nova = new Set(atual);
    for (const id of ids) if (marcado) nova.add(id); else nova.delete(id);
    return nova;
  });
  const escolha = selecao ? { marcados: selecao, marcar } : undefined;

  function pedidosCriados(pedidos: { id: string; numero: number }[]) {
    setRepondo(null); setSelecao(null);
    // Um só: abre o pedido, como o "Abrir pedido" do item. Vários: fica aqui e diz quais são.
    if (pedidos.length === 1) { router.push(hrefDeCompras({ visao: "quadro", situacao: "em_andamento" }, pedidos[0]!.id)); return; }
    setAviso(`Pedidos criados: ${pedidos.map((p) => numeroDoPedido(p.numero)).join(", ")}.`);
    atualizar();
  }

  function navegarVisoes(e: KeyboardEvent<HTMLDivElement>) {
    if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(e.key)) return;
    e.preventDefault();
    const i = VISOES.findIndex((v) => v.id === filtros.visao);
    const j = e.key === "Home" ? 0 : e.key === "End" ? VISOES.length - 1 : (i + (e.key === "ArrowRight" ? 1 : VISOES.length - 1)) % VISOES.length;
    ir({ visao: VISOES[j]!.id });
    e.currentTarget.querySelector<HTMLButtonElement>(`[data-visao="${VISOES[j]!.id}"]`)?.focus();
  }

  const limpar = movimentos ? { itemId: undefined, intervalo: undefined, periodo: "30" as const } : { categoria: undefined, saldo: filtros.saldo === "com_reserva" ? undefined : filtros.saldo };
  const limparFiltro = filtroDoEndereco ? <button type="button" className={estilos.limpar} onClick={() => ir(limpar)}><X size={14} {...ICONE} />Limpar filtro</button> : null;

  const cabecalhoDaSecao = <div className={estilos.secao}>
    <div className={estilos.contagem} role="status">
      <h2>{listados.length === 1 ? "1 item" : `${listados.length} itens`}</h2>
      {paraReporNaTela ? <span className={estilos.repor}>{paraReporNaTela} para repor</span> : null}
      {limparFiltro}
    </div>
    <div className={estilos.controles}>
      <div className={estilos.seletor} role="group" aria-label="Situação">
        {SITUACOES.map((s) => <button key={s.valor} type="button" aria-label={s.rotulo} aria-pressed={(filtros.saldo ?? "todos") === s.valor} onClick={() => ir({ saldo: s.valor === "todos" ? undefined : s.valor })}>
          <s.icone size={15} {...ICONE} /><span>{s.rotulo}</span>
        </button>)}
      </div>
      {acesso.criaPedidos ? <button type="button" className={estilos.selecionar} aria-label="Selecionar itens" aria-pressed={selecao !== null} onClick={() => setSelecao((s) => (s ? null : new Set()))}><SquareCheck size={18} {...ICONE} /></button> : null}
    </div>
  </div>;

  const paginacao = listados.length ? <div className={estilos.paginacao}>
    <span>{paginados.texto}</span>
    <div>
      <button type="button" aria-label="Página anterior" disabled={paginados.atual === 1} onClick={() => setPagina(paginados.atual - 1)}><ChevronLeft size={16} {...ICONE} /></button>
      <span aria-live="polite">{paginados.atual} de {paginados.paginas}</span>
      <button type="button" aria-label="Próxima página" disabled={paginados.atual === paginados.paginas} onClick={() => setPagina(paginados.atual + 1)}><ChevronRight size={16} {...ICONE} /></button>
    </div>
  </div> : null;

  const filtrado = Boolean(filtros.busca || filtros.empresa || filtros.saldo || filtros.categoria);
  const vazio = listados.length ? null : <div className={estilos.vazio} role="status">
    <span aria-hidden="true"><Package size={20} {...ICONE} /></span>
    <strong>{filtrado ? "Nenhum item encontrado" : "Nenhum item no estoque ainda"}</strong>
  </div>;

  return <div className={estilos.pagina} aria-busy={carregando || ocupado}>
    <header className={estilos.cabecalho}>
      <div className={estilos.titulos}>
        <h1>Estoque</h1>
        <p>O que tem, o que falta e o que se moveu.</p>
      </div>
      <div className={estilos.acoes}>
        <form className={estilos.busca} role="search" aria-label="Buscar no estoque" onClick={(e) => e.currentTarget.querySelector("input")?.focus()} onSubmit={(e: FormEvent) => { e.preventDefault(); ir({ busca: busca.trim() || undefined }, null, true); }}>
          <Search size={18} {...ICONE} />
          <input type="search" maxLength={150} aria-label="Buscar item ou código" placeholder="Buscar item ou código…" value={busca} onChange={(e) => setBusca(e.target.value)} />
        </form>
        <button type="button" className={estilos.secundario} onClick={() => setCriando(true)}><Plus size={16} {...ICONE} />Novo item</button>
        <button type="button" className={estilos.primario} onClick={() => setRegistrando({ item: null, tipo: "entrada" })}><ArrowDownUp size={16} {...ICONE} />Movimentar</button>
      </div>
    </header>

    <div className={estilos.visoesEFiltros}>
      <div className={`${estilos.seletor} ${estilos.visoes}`} role="tablist" aria-label="Visão do estoque" onKeyDown={navegarVisoes}>
        {VISOES.map((v) => <button key={v.id} type="button" role="tab" data-visao={v.id} aria-label={v.rotulo} aria-selected={filtros.visao === v.id} tabIndex={filtros.visao === v.id ? 0 : -1} onClick={() => ir({ visao: v.id })}>
          <v.icone size={16} {...ICONE} /><span>{v.rotulo}</span>
        </button>)}
      </div>
      <Select value={filtros.empresa ?? "todas"} onValueChange={(v) => ir({ empresa: v === "todas" ? undefined : (v as FiltrosDeEstoque["empresa"]) })}>
        <Trigger className={estilos.gatilho} aria-label="Empresa">
          <i className={estilos.ponto} style={filtros.empresa ? { background: COR_DA_EMPRESA[filtros.empresa] } : undefined} aria-hidden="true" />
          <span><SelectValue /></span>
          <ChevronDown size={16} {...ICONE} />
        </Trigger>
        <SelectContent className={estilos.menu} align="end" aria-label="Empresa">
          <SelectItem value="todas" textValue="Todas as empresas">Todas as empresas</SelectItem>
          {(["plugga", "waze"] as const).map((e) => <SelectItem key={e} value={e} textValue={ROTULO_DA_EMPRESA[e]} icone={<i className={estilos.ponto} style={{ background: COR_DA_EMPRESA[e] }} />}>{ROTULO_DA_EMPRESA[e]}</SelectItem>)}
        </SelectContent>
      </Select>
    </div>

    {aviso ? <p className={`${estilos.aviso} ${estilos.avisoSucesso}`} role="status">{aviso}</p> : null}
    {fichaNaoEncontrada ? <p className={`${estilos.aviso} ${estilos.avisoAlerta}`} role="status">Item não encontrado. O link pode estar errado.</p> : null}
    {erro ? <p className={`${estilos.aviso} ${estilos.avisoErro}`} role="alert">{erro}<button type="button" aria-label="Fechar aviso" onClick={() => setErro(null)}><X size={14} {...ICONE} /></button></p> : null}

    <div id="estoque-conteudo" className={estilos.conteudo}>
      {movimentos ? <>
        {limparFiltro}
        {!movimentacoes || movimentacoes.dias.length === 0
          ? <div className={estilos.vazio} role="status"><span aria-hidden="true"><History size={20} {...ICONE} /></span><strong>Nenhuma movimentação encontrada</strong></div>
          : <MovimentacoesDoEstoque dias={movimentacoes.dias} hoje={hoje} acesso={acesso} aoAbrir={setDetalhe} />}
      </> : visao === "cards" ? <>
        {daEmpresa.length ? <ResumoDoEstoque itens={daEmpresa} aoAbrir={abrir} aoPedir={acesso.criaPedidos ? () => setRepondo({ itens: paraRepor(daEmpresa), modo: "junto" }) : undefined} /> : null}
        {cabecalhoDaSecao}
        {vazio ?? <>
          <Cards itens={paginados.visiveis} acoes={acoes} escolha={escolha} />
          {paginacao}
        </>}
      </> : <section className={estilos.quadroDaLista} aria-label="Lista do estoque">
        {cabecalhoDaSecao}
        {vazio ?? <>
          <Lista itens={paginados.visiveis} acoes={acoes} escolha={escolha} hoje={hoje} ordem={ordem} aoOrdenar={(c) => { setOrdem((o) => proximaOrdemDoEstoque(o, c)); setPagina(1); }} />
          {paginacao}
        </>}
      </section>}
    </div>

    {ficha ? <JanelaDetalhes key={ficha.id} item={ficha} acesso={acesso} acoes={acoes} aoFechar={fecharFicha} aoEditar={() => setEditando(ficha)}
      aoMovimentar={() => setRegistrando({ item: ativos.find((i) => i.id === ficha.id) ?? ficha, tipo: "entrada" })} /> : null}
    {detalhe ? <DetalheDaMovimentacao m={detalhe} acesso={acesso} aoFechar={() => setDetalhe(null)} aoVerItem={(id) => abrir({ id })} /> : null}
    {registrando ? <RegistrarMovimentacao itens={ativos} itemInicial={registrando.item} tipoInicial={registrando.tipo} aoCancelar={() => setRegistrando(null)}
      aoCadastrarItem={() => { setRegistrando(null); setCriando(true); }}
      aoRegistrar={(m) => { setRegistrando(null); setAviso(`${m.tipo === "entrada" ? "Entrada registrada" : m.tipo === "saida" ? "Saída registrada" : "Ajuste registrado"}: ${m.item.nome}.`); atualizar(); }} /> : null}
    {criando ? <ItemForm aoCancelar={() => setCriando(false)} aoSalvar={(item) => { setCriando(false); setAviso(`${item.nome} cadastrado no estoque da ${ROTULO_DA_EMPRESA[item.empresa]}.`); ir({}, item.id); atualizar(); }} /> : null}
    {editando ? <ItemForm key={`editar-${editando.id}`} item={editando} aoCancelar={() => setEditando(null)} aoSalvar={() => { setEditando(null); setAviso("Item atualizado."); atualizar(); }} /> : null}
    {repondo ? <PedirCompra itens={repondo.itens} todos={ativos} modo={repondo.modo} aoFechar={() => setRepondo(null)} aoCriar={pedidosCriados} /> : null}
    {selecao && !movimentos ? <BarraDeSelecao quantos={marcados.length} aoAplicar={(modo) => setRepondo({ itens: marcados, modo })} aoLimpar={() => setSelecao(null)} /> : null}
    {confirmando ? <PopupPadrao titulo="Inativar este item?" mensagem={`${confirmando.nome} sai das listas e dos novos pedidos. O histórico continua, e dá para reativar depois.`}
      tom="perigo" icone={Archive} iconeDaAcao={Archive} rotuloDaAcao="Inativar" mensagemCompacta
      aoConfirmar={() => void mudarSituacao(confirmando, false)} aoVoltar={() => setConfirmando(null)} /> : null}
  </div>;
}
