"use client";

import { Building2, Filter, LayoutGrid, List, UserRound, Users } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from "react";

import type { ClientDetail, ClientDuplicateCandidate, ClientListItem, ClientOwner } from "@plugga/shared";

import { enviar, hrefDaFicha } from "../lib/clientes";
import { ClienteForm } from "./cliente-form";
import { FichaCliente } from "./ficha-cliente";
import { Modal } from "./modal";
import { Button, IconPlus, IconSearch } from "./ui";
import { FiltroDeClientes } from "./clientes/filtro-de-clientes";
import { CardsDeClientes } from "./clientes/visualizacoes-clientes";
import { ListaDeClientes } from "./clientes/lista-clientes";
import styles from "./clientes/tela-clientes.module.css";
import estilosPipelines from "./pipelines/tela-pipelines.module.css";
import { COREOGRAFIA, entradaPadrao, useEntrada } from "../lib/movimento";
import { Mascara, PainelDeEntrada } from "./entrada";

type Filtros = { q?: string; active?: string };

/**
 * O que entra em cada aba. Cards: os cartões (e o vazio). Lista: como a lista de
 * negócios, o topo da tabela e as linhas em cascata, sem mexer no cartão.
 */
const ALVOS_DA_ABA = {
  cards: { cartoes: "article, :scope > [role=status]" },
  lista: { cartoes: "", itens: ".card-heading, tbody > tr, .lista-negocios-vazia" },
} as const;

/**
 * Clientes (PLU-268): cadastro único, PF ou PJ, das duas empresas. A lista
 * mostra CPF e telefone mascarados; a ficha abre em modal com endereço próprio.
 */
export function ClientesView({
  itens,
  filtros,
  responsaveis,
  ficha,
  fichaNaoEncontrada,
}: {
  itens: ClientListItem[];
  filtros: Filtros;
  responsaveis: ClientOwner[];
  ficha: ClientDetail | null;
  fichaNaoEncontrada: boolean;
}) {
  const router = useRouter();
  const [q, setQ] = useState(filtros.q ?? "");
  const [active, setActive] = useState(filtros.active ?? "");
  const [tipo, setTipo] = useState("todos");
  const [visao, setVisao] = useState<"cards" | "lista">("cards");
  const [pagina, setPagina] = useState(1);
  const abasRef = useRef<HTMLDivElement>(null);
  const filtroSituacaoRef = useRef<HTMLDivElement>(null);
  const [criando, setCriando] = useState(false);
  const [avisos, setAvisos] = useState<ClientDuplicateCandidate[]>([]);
  const [clientes, setClientes] = useState(itens);
  const [erroSituacao, setErroSituacao] = useState<string | null>(null);
  const pendentesRef = useRef(new Set<string>());
  const [pendentes, setPendentes] = useState<ReadonlySet<string>>(new Set());
  // Entrada (PLU-325): título em máscara, busca e abas; o conteúdo da aba entra
  // pelo próprio painel. Só na montagem: buscar, filtrar e paginar não re-animam.
  const raiz = useRef<HTMLDivElement>(null);
  useEntrada(raiz, (passos) => entradaPadrao(passos, COREOGRAFIA.tela), { rota: "/clientes" });

  useEffect(() => { setQ(filtros.q ?? ""); setActive(filtros.active ?? ""); }, [filtros.q, filtros.active]);
  useEffect(() => setClientes(itens), [itens]);

  const visiveis = clientes.filter((item) => (tipo === "todos" || item.personType === tipo)
    && (!filtros.active || item.active === (filtros.active === "true")));
  const temFiltros = Boolean(q || active || tipo !== "todos");

  function buscar(evento: FormEvent) {
    evento.preventDefault();
    setPagina(1);
    router.push(hrefDaFicha(null, { q: q.trim() || undefined, active: active || undefined }));
  }

  function limpar() {
    setQ("");
    setActive("");
    setTipo("todos");
    setPagina(1);
    router.push("/clientes");
  }

  function abrir(id: string) {
    setAvisos([]);
    router.push(hrefDaFicha(id, filtros), { scroll: false });
  }

  function fecharFicha() {
    setAvisos([]);
    router.push(hrefDaFicha(null, filtros), { scroll: false });
  }

  async function mudarSituacao(cliente: ClientListItem) {
    if (pendentesRef.current.has(cliente.id)) return;
    pendentesRef.current.add(cliente.id);
    setPendentes(new Set(pendentesRef.current));
    setErroSituacao(null);
    const resposta = await enviar<ClientDetail>(`/api/clientes/${cliente.id}/${cliente.active ? "inactivate" : "activate"}`, "POST", {});
    if (resposta.ok) {
      if (filtros.active && resposta.dados.active !== (filtros.active === "true")) {
        filtroSituacaoRef.current?.querySelector<HTMLButtonElement>('[role="combobox"]')?.focus();
      }
      setClientes((atuais) => atuais.map((item) => item.id === cliente.id ? { ...item, active: resposta.dados.active, updatedAt: resposta.dados.updatedAt } : item));
      router.refresh();
    } else {
      setErroSituacao(`Não foi possível alterar a situação de ${cliente.name}: ${resposta.erro.mensagem}`);
    }
    pendentesRef.current.delete(cliente.id);
    setPendentes(new Set(pendentesRef.current));
  }

  function navegarAbas(evento: KeyboardEvent) {
    if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(evento.key)) return;
    evento.preventDefault();
    const proxima = evento.key === "Home" ? "cards" : evento.key === "End" ? "lista" : visao === "cards" ? "lista" : "cards";
    setVisao(proxima);
    abasRef.current?.querySelector<HTMLButtonElement>(`#clientes-visao-${proxima}`)?.focus();
  }

  return (
    <div ref={raiz} className={styles.pagina} data-plg-raiz="" data-plg-aguarda="">
        <header className={estilosPipelines.cabecalho}>
          <div className={estilosPipelines.tituloGrupo}>
            <h1 className={estilosPipelines.titulo}><Mascara>Clientes</Mascara></h1>
            <h2 className={estilosPipelines.subtitulo}><Mascara>Gerencie seus clientes e relacionamentos comerciais.</Mascara></h2>
          </div>
          <div className={estilosPipelines.acoes}>
            <form className="equipe-busca plg-item-topo" onSubmit={buscar} role="search" aria-label="Buscar clientes">
              <button type="submit" className={styles.botaoBusca} aria-label="Buscar clientes"><IconSearch className="equipe-busca-icon" /></button>
              <input id="clientes-busca" className="equipe-busca-input" aria-label="Buscar cliente" type="search" maxLength={150} value={q} onChange={(e) => { setQ(e.target.value); setPagina(1); }} placeholder="Buscar cliente, documento ou contato…" />
            </form>
            <Button className="plg-item-topo" icon={<IconPlus />} onClick={() => setCriando(true)} aria-label="+ Novo cliente">
              Novo cliente
            </Button>
          </div>
        </header>

        <div className={`${estilosPipelines.navegacao} ${styles.navegacao} plg-item-topo`}>
          <div ref={abasRef} className={`${estilosPipelines.visoes} ${styles.abas}`} role="tablist" aria-label="Visualização de clientes" onKeyDown={navegarAbas}>
            <button type="button" id="clientes-visao-cards" className="ui-tab" role="tab" aria-selected={visao === "cards"} aria-controls="clientes-cards" tabIndex={visao === "cards" ? 0 : -1} onClick={() => setVisao("cards")}><LayoutGrid size={15} aria-hidden="true" />Cards</button>
            <button type="button" id="clientes-visao-lista" className="ui-tab" role="tab" aria-selected={visao === "lista"} aria-controls="clientes-lista" tabIndex={visao === "lista" ? 0 : -1} onClick={() => setVisao("lista")}><List size={15} aria-hidden="true" />Lista</button>
          </div>
          <div className={`${estilosPipelines.navegacaoDireita} ${styles.filtros}`} role="group" aria-label="Filtros de clientes">
          <div ref={filtroSituacaoRef} className={styles.filtroSituacao}>
            <FiltroDeClientes label="Situação" value={active || "todos"} onChange={(valor) => { const situacao = valor === "todos" ? "" : valor; setActive(situacao); setPagina(1); router.push(hrefDaFicha(null, { q: q.trim() || undefined, active: situacao || undefined }), { scroll: false }); }} options={[{ value: "todos", label: "Todos", icon: <Filter /> }, { value: "true", label: "Ativos", icon: <UserRound /> }, { value: "false", label: "Inativos", icon: <UserRound /> }]} />
          </div>
          <div className={styles.filtroTipo}>
            <FiltroDeClientes label="Tipo de pessoa" value={tipo} onChange={(valor) => { setTipo(valor); setPagina(1); }} options={[{ value: "todos", label: "Todos os clientes", icon: <Users /> }, { value: "pj", label: "Pessoa Jurídica", icon: <Building2 /> }, { value: "pf", label: "Pessoa Física", icon: <UserRound /> }]} />
          </div>
          {temFiltros ? <Button variant="secondary" size="sm" onClick={limpar}>Limpar</Button> : null}
          </div>
        </div>

        {erroSituacao ? <p className="aviso aviso--erro" role="alert">{erroSituacao}</p> : null}

        {fichaNaoEncontrada ? (
          <p className="aviso aviso--alerta" role="status">
            Cliente não encontrado. O link pode estar errado ou você não tem acesso a ele.
          </p>
        ) : null}

        {(["cards", "lista"] as const).map((aba) => <section key={aba} id={`clientes-${aba}`} className={styles.conteudo} role="tabpanel" aria-labelledby={`clientes-visao-${aba}`} hidden={visao !== aba} tabIndex={0}>
          {visao === aba ? <PainelDeEntrada key={aba} alvos={ALVOS_DA_ABA[aba]}>{visiveis.length === 0 && aba === "cards" ? <div className={styles.vazio} role="status"><Users size={26} aria-hidden="true" /><h3>{temFiltros ? "Nenhum cliente encontrado para a busca." : "Nenhum cliente cadastrado ainda."}</h3><p>{temFiltros ? "Experimente outro nome ou ajuste os filtros." : "Cadastre o primeiro cliente para começar."}</p>{temFiltros ? <Button variant="secondary" size="sm" onClick={limpar}>Limpar filtros</Button> : null}</div> : aba === "cards" ? <CardsDeClientes itens={visiveis} filtros={filtros} aoAbrir={abrir} aoMudarSituacao={mudarSituacao} pendentes={pendentes} /> : <ListaDeClientes itens={visiveis} filtros={filtros} aoAbrir={abrir} aoMudarSituacao={mudarSituacao} pendentes={pendentes} pagina={pagina} aoMudarPagina={setPagina} filtrado={temFiltros} aoLimparFiltros={limpar} />}</PainelDeEntrada> : null}
        </section>)}

      {criando ? (
        <ClienteForm
          modo="criar"
          responsaveis={responsaveis}
          aoCancelar={() => setCriando(false)}
          aoCriar={(resposta) => {
            setCriando(false);
            setAvisos(resposta.duplicateCandidates);
            router.push(hrefDaFicha(resposta.client.id, filtros), { scroll: false });
            router.refresh();
          }}
        />
      ) : null}

      {ficha ? (
        <Modal key={ficha.id} rotulo={`Ficha de ${ficha.name}`} largura="larga" aoFechar={fecharFicha}>
          <FichaCliente cliente={ficha} responsaveis={responsaveis} avisos={avisos} aoFechar={fecharFicha} />
        </Modal>
      ) : null}
    </div>
  );
}
