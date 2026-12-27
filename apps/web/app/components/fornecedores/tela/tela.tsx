"use client";

import { categoriasDeFornecedor, type DadosDePagamentoRevelados, type Fornecedor, type FornecedorNaLista, type ResumoDoAnoDosFornecedores } from "@plugga/shared";
import { Trigger } from "@radix-ui/react-select";
import { Archive, ChevronDown, ChevronLeft, ChevronRight, CircleCheck, LayoutGrid, List, ListFilter, Plus, Search, Truck, X } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState, useTransition, type FormEvent, type KeyboardEvent } from "react";

import { enviar } from "../../../lib/clientes";
import { hrefDeFornecedores, nomeDoFornecedor, type FiltrosDeFornecedores, type SituacaoDoFornecedor } from "../../../lib/fornecedores";
import { ordenarFornecedores, ORDEM_INICIAL, paginar, POR_PAGINA, proximaOrdemDeFornecedores, type OrdemDeFornecedores } from "../../../lib/fornecedores-tela";
import { useFichaDoEndereco } from "../../../lib/use-ficha-do-endereco";
import { PopupPadrao } from "../../clientes/base/popup-padrao";
import { ICONE, ICONE_DA_CATEGORIA } from "../../compras/tela/pecas";
import { Select, SelectContent, SelectItem, SelectValue } from "../../ui/shadcn/select";
import { FornecedorForm } from "../fornecedor-form";
import { Cards } from "./cards";
import { JanelaDetalhes, type DadosDaFicha } from "./janela-detalhes";
import { Lista } from "./lista";
import { rotuloDaCategoria } from "./pecas";
import { ResumoDoAno } from "./resumo";
import estilos from "./tela.module.css";

const SITUACOES: { valor: SituacaoDoFornecedor; rotulo: string; icone: typeof List }[] = [
  { valor: "todos", rotulo: "Todos", icone: List },
  { valor: "ativos", rotulo: "Ativos", icone: CircleCheck },
  { valor: "inativos", rotulo: "Inativos", icone: Archive },
];

/**
 * Fornecedores (Figma 02A a 02L): o cadastro único da Plugga e da Waze, em
 * cards ou lista. Busca, situação e categoria vão para o endereço (a API
 * filtra); os detalhes abrem por cima, com endereço próprio. Não há exclusão:
 * fornecedor sai de uso por inativação.
 */
export function TelaDeFornecedores({ itens, somasDoAno, contagem, filtros, ficha: fichaDoServidor, fichaNaoEncontrada, podeAbrirCompras, ano }: {
  itens: FornecedorNaLista[];
  /** O comprado no ano, do cadastro inteiro (só o modo Cards mostra). */
  somasDoAno: ResumoDoAnoDosFornecedores;
  contagem: { ativos: number; inativos: number };
  filtros: FiltrosDeFornecedores;
  ficha: DadosDaFicha | null;
  fichaNaoEncontrada: boolean;
  /** Quem abre Compras vê o atalho do pedido no histórico. */
  podeAbrirCompras: boolean;
  /** Ano corrente em Manaus, o mesmo das contas da API. */
  ano: string;
}) {
  const router = useRouter();
  const [carregando, iniciar] = useTransition();
  const [busca, setBusca] = useState(filtros.busca ?? "");
  const [visao, setVisao] = useState<"cards" | "lista">("cards");
  const [ordem, setOrdem] = useState<OrdemDeFornecedores>(ORDEM_INICIAL);
  const [pagina, setPagina] = useState(1);
  const [criando, setCriando] = useState(false);
  /** Ao editar, o cadastro completo e os dados de pagamento revelados pela API (auditado). */
  const [editando, setEditando] = useState<{ fornecedor: Fornecedor; pagamento: DadosDePagamentoRevelados } | null>(null);
  const [confirmando, setConfirmando] = useState<{ id: string; nome: string } | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const [lista, setLista] = useState(itens);

  const [ficha, fecharFicha] = useFichaDoEndereco("fornecedor", fichaDoServidor, hrefDeFornecedores(filtros));
  const ir = (parcial: Partial<FiltrosDeFornecedores>, fornecedor: string | null = null, substituir = false) => iniciar(() => {
    const href = hrefDeFornecedores({ ...filtros, ...parcial }, fornecedor);
    if (substituir) router.replace(href, { scroll: false }); else router.push(href, { scroll: false });
  });
  const atualizar = () => iniciar(() => router.refresh());

  useEffect(() => setBusca(filtros.busca ?? ""), [filtros.busca]);
  useEffect(() => setLista(itens), [itens]);
  // A busca vai para a API: espera a pessoa parar de digitar.
  useEffect(() => {
    if (busca.trim() === (filtros.busca ?? "")) return;
    const espera = setTimeout(() => ir({ busca: busca.trim() || undefined }, null, true), 400);
    return () => clearTimeout(espera);
  }, [busca]);
  useEffect(() => setPagina(1), [filtros.busca, filtros.situacao, filtros.categoria, visao]);

  const ordenados = useMemo(() => ordenarFornecedores(lista, visao === "lista" ? ordem : ORDEM_INICIAL), [lista, ordem, visao]);
  const paginados = paginar(ordenados, pagina, POR_PAGINA[visao]);
  const filtrado = Boolean(filtros.busca || filtros.situacao !== "todos" || filtros.categoria);
  const total = contagem.ativos + contagem.inativos;

  const abrir = (id: string) => { setErro(null); ir({}, id); };

  /** A edição precisa do cadastro completo e dos dados de pagamento (a API registra o pedido). */
  async function editar(id: string) {
    if (ocupado) return;
    setOcupado(true); setErro(null);
    const cadastro = ficha?.fornecedor.id === id ? { ok: true as const, dados: ficha.fornecedor } : await enviar<Fornecedor>(`/api/suprimentos/fornecedores/${id}`, "GET");
    if (!cadastro.ok) { setOcupado(false); setErro(`Não foi possível abrir o cadastro: ${cadastro.erro.mensagem}`); return; }
    const pagamento = await enviar<DadosDePagamentoRevelados>(`/api/suprimentos/fornecedores/${id}/dados-de-pagamento/revelar`, "POST", { motivo: "editar" });
    setOcupado(false);
    if (!pagamento.ok) { setErro(`Não foi possível abrir os dados de pagamento: ${pagamento.erro.mensagem}`); return; }
    setEditando({ fornecedor: cadastro.dados, pagamento: pagamento.dados });
  }

  async function mudarSituacao(id: string, ativar: boolean, nome: string) {
    setConfirmando(null); setOcupado(true); setErro(null);
    const r = await enviar<Fornecedor>(`/api/suprimentos/fornecedores/${id}/${ativar ? "reativar" : "inativar"}`, "POST", {});
    setOcupado(false);
    if (!r.ok) { setErro(`Não foi possível ${ativar ? "reativar" : "inativar"} ${nome}: ${r.erro.mensagem}`); return; }
    setLista((atuais) => atuais.map((f) => (f.id === id ? { ...f, ativo: r.dados.ativo, updatedAt: r.dados.updatedAt } : f)));
    atualizar();
  }

  /** Inativar pede confirmação (Figma 02J); reativar é direto. */
  function alternar(f: { id: string; ativo: boolean; nome: string; nomeFantasia: string | null }) {
    const nome = nomeDoFornecedor(f);
    if (f.ativo) setConfirmando({ id: f.id, nome });
    else void mudarSituacao(f.id, true, nome);
  }

  function navegarVisoes(e: KeyboardEvent<HTMLDivElement>) {
    if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(e.key)) return;
    e.preventDefault();
    const outra = e.key === "Home" ? "cards" : e.key === "End" ? "lista" : visao === "cards" ? "lista" : "cards";
    setVisao(outra);
    e.currentTarget.querySelector<HTMLButtonElement>(`[data-visao="${outra}"]`)?.focus();
  }

  const IconeDaCategoriaEscolhida = filtros.categoria ? ICONE_DA_CATEGORIA[filtros.categoria] : null;
  const colecao = { itens: paginados.visiveis, ano, aoAbrir: abrir, aoEditar: (f: FornecedorNaLista) => void editar(f.id), aoMudarSituacao: alternar };

  const cabecalhoDaSecao = <div className={estilos.secao}>
    <div className={estilos.contagem} role="status">
      <h2>{total === 1 ? "1 fornecedor" : `${total} fornecedores`}</h2>
      <span>{contagem.ativos === 1 ? "1 ativo" : `${contagem.ativos} ativos`}</span>
    </div>
    <div className={estilos.seletor} role="group" aria-label="Situação">
      {SITUACOES.map((s) => <button key={s.valor} type="button" aria-pressed={filtros.situacao === s.valor} onClick={() => ir({ situacao: s.valor })}>
        <s.icone size={15} {...ICONE} />{s.rotulo}
      </button>)}
    </div>
  </div>;

  const paginacao = lista.length ? <div className={estilos.paginacao}>
    <span>{paginados.texto}</span>
    <div>
      <button type="button" aria-label="Página anterior" disabled={paginados.atual === 1} onClick={() => setPagina(paginados.atual - 1)}><ChevronLeft size={16} {...ICONE} /></button>
      <span aria-live="polite">{paginados.atual} de {paginados.paginas}</span>
      <button type="button" aria-label="Próxima página" disabled={paginados.atual === paginados.paginas} onClick={() => setPagina(paginados.atual + 1)}><ChevronRight size={16} {...ICONE} /></button>
    </div>
  </div> : null;

  const vazio = lista.length ? null : <div className={estilos.vazio} role="status">
    <span aria-hidden="true"><Truck size={20} {...ICONE} /></span>
    <strong>{filtrado ? "Nenhum fornecedor encontrado" : "Nenhum fornecedor cadastrado ainda"}</strong>
    <p>{filtrado ? "Experimente outro nome, CNPJ ou mude os filtros." : "O que for cadastrado aqui aparece nas cotações de Compras."}</p>
  </div>;

  return <div className={estilos.pagina} aria-busy={carregando || ocupado}>
    <header className={estilos.cabecalho}>
      <div className={estilos.titulos}>
        <h1>Fornecedores</h1>
        <p>Quem fornece para a Plugga e a Waze.</p>
      </div>
      <div className={estilos.acoes}>
        <form className={estilos.busca} role="search" aria-label="Buscar fornecedores" onClick={(e) => e.currentTarget.querySelector("input")?.focus()} onSubmit={(e: FormEvent) => { e.preventDefault(); ir({ busca: busca.trim() || undefined }, null, true); }}>
          <Search size={18} {...ICONE} />
          <input type="search" maxLength={150} aria-label="Buscar fornecedor por nome ou CNPJ/CPF" placeholder="Buscar fornecedor ou CNPJ…" value={busca} onChange={(e) => setBusca(e.target.value)} />
        </form>
        <button type="button" className={estilos.primario} onClick={() => setCriando(true)}><Plus size={16} {...ICONE} />Novo fornecedor</button>
      </div>
    </header>

    <div className={estilos.visoesEFiltros}>
      <div className={`${estilos.seletor} ${estilos.visoes}`} role="tablist" aria-label="Visualização de fornecedores" onKeyDown={navegarVisoes}>
        {([["cards", "Cards", LayoutGrid], ["lista", "Lista", List]] as const).map(([valor, rotulo, Icone]) => <button key={valor} type="button" role="tab" data-visao={valor} aria-label={rotulo} aria-selected={visao === valor} tabIndex={visao === valor ? 0 : -1} onClick={() => setVisao(valor)}>
          <Icone size={16} {...ICONE} /><span>{rotulo}</span>
        </button>)}
      </div>
      <Select value={filtros.categoria ?? "todas"} onValueChange={(v) => ir({ categoria: v === "todas" ? undefined : (v as FiltrosDeFornecedores["categoria"]) })}>
        <Trigger className={estilos.gatilho} aria-label="Categoria">
          {IconeDaCategoriaEscolhida ? <IconeDaCategoriaEscolhida size={16} {...ICONE} /> : <i className={estilos.ponto} aria-hidden="true" />}
          <span><SelectValue /></span>
          <ChevronDown size={16} {...ICONE} />
        </Trigger>
        <SelectContent className={estilos.menu} align="end" aria-label="Categoria">
          <SelectItem value="todas" textValue="Todas as categorias" icone={<ListFilter size={16} {...ICONE} />}>Todas as categorias</SelectItem>
          {categoriasDeFornecedor.map((c) => {
            const Icone = ICONE_DA_CATEGORIA[c];
            return <SelectItem key={c} value={c} textValue={rotuloDaCategoria(c)} icone={<Icone size={16} {...ICONE} />}>{rotuloDaCategoria(c)}</SelectItem>;
          })}
        </SelectContent>
      </Select>
    </div>

    {fichaNaoEncontrada ? <p className={`${estilos.aviso} ${estilos.avisoAlerta}`} role="status">Fornecedor não encontrado. O link pode estar errado.</p> : null}
    {erro && !ficha ? <p className={`${estilos.aviso} ${estilos.avisoErro}`} role="alert">{erro}<button type="button" aria-label="Fechar aviso" onClick={() => setErro(null)}><X size={14} {...ICONE} /></button></p> : null}

    <div className={estilos.conteudo}>
      {visao === "cards" && (filtrado || lista.length) ? <ResumoDoAno somas={somasDoAno} ano={ano} aoAbrir={abrir} /> : null}
      {visao === "cards" ? <>
        {cabecalhoDaSecao}
        {vazio ?? <>
          <Cards {...colecao} />
          {paginacao}
        </>}
      </> : <section className={estilos.quadroDaLista} aria-label="Lista de fornecedores">
        {cabecalhoDaSecao}
        {vazio ?? <>
          <Lista {...colecao} ordem={ordem} aoOrdenar={(c) => { setOrdem((o) => proximaOrdemDeFornecedores(o, c)); setPagina(1); }} />
          {paginacao}
        </>}
      </section>}
    </div>

    {ficha ? <JanelaDetalhes key={ficha.fornecedor.id} dados={ficha} ano={ano} podeAbrirCompras={podeAbrirCompras} ocupado={ocupado} erro={erro}
      aoFechar={() => { setErro(null); setEditando(null); fecharFicha(); }}
      aoEditar={() => void editar(ficha.fornecedor.id)}
      aoMudarSituacao={() => alternar(ficha.fornecedor)} /> : null}

    {criando ? <FornecedorForm aoCancelar={() => setCriando(false)} aoSalvar={(f) => { setCriando(false); ir({}, f.id); atualizar(); }} /> : null}
    {editando ? <FornecedorForm key={`editar-${editando.fornecedor.id}`} fornecedor={editando.fornecedor} pagamento={editando.pagamento}
      aoCancelar={() => setEditando(null)} aoSalvar={() => { setEditando(null); atualizar(); }} /> : null}

    {confirmando ? <PopupPadrao titulo="Inativar este fornecedor?" mensagem={`${confirmando.nome} sai das novas cotações. O histórico continua, e dá para reativar depois.`}
      tom="perigo" icone={Archive} iconeDaAcao={Archive} rotuloDaAcao="Inativar" mensagemCompacta
      aoConfirmar={() => void mudarSituacao(confirmando.id, false, confirmando.nome)} aoVoltar={() => setConfirmando(null)} /> : null}
  </div>;
}
