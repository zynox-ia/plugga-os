"use client";

import { alcancaTela, type Activity, type PipelinePerson } from "@plugga/shared";
import { CalendarClock, CircleCheck, Clock, List, ListChecks, Mail, Plus, Search, TriangleAlert } from "lucide-react";
import { useEffect, useMemo, useState, useSyncExternalStore } from "react";

import {
  agruparPorMes, contarPorEstado, estaEncerrada, clientesSemNome, FILTROS_INICIAIS, filtrarAtividades, ordenarAgenda, ordenarPorPrazo, paginar, rotuloDosMeses,
  type FiltrosDaAgenda, type SegmentoDaAgenda, type VisaoDaAgenda,
} from "./agenda-de-atividades";
import estilos from "./atividades.module.css";
import { CalendarioDeAtividades } from "./calendario-de-atividades";
import { CancelarAtividadePopup } from "./cancelar-atividade-popup";
import { DesempenhoDaEquipe } from "./desempenho-da-equipe";
import { NegociosParadosPopup } from "./negocios-parados-popup";
import { NovaTarefaDaAgenda } from "./nova-tarefa-da-agenda";
import { ConcluirAtividadePopup } from "./concluir-atividade-popup";
import { DetalhesDaAtividadeModal } from "./detalhes-da-atividade-modal";
import { EditarAtividadeModal } from "./editar-atividade-modal";
import { FiltrosDeAtividadesModal } from "./filtros-de-atividades-modal";
import { ReagendarAtividadeModal } from "./reagendar-atividade-modal";
import { ListaDeAtividades, PaginacaoDaAgenda, type ContextoDaLista } from "./lista-de-atividades";
import { SeletorDeResponsavel, type OpcaoDeResponsavel } from "./seletor-de-responsavel";
import { useAgendaDeAtividades } from "./use-agenda-de-atividades";
import { useNegociosParados } from "./use-negocios-parados";
import { useNomesDeClientes } from "./use-nomes-de-clientes";
import { EntradaDeTela } from "../entrada";
import { permissoesNasAtividades, responsaveisDaAtividade } from "../../lib/negocios";
import { useSessionUser } from "../../lib/use-session-user";

export type NegocioDaAgenda = { id: string; titulo: string; pipelineId: string; etapa: string; responsavel: string; criadoEm: string; aberto: boolean };

type TipoDeDialogo = "detalhes" | "editar" | "reagendar" | "concluir" | "cancelar";

const POR_PAGINA_NO_DESKTOP = 6;
const POR_PAGINA_NO_MOBILE = 4;
const CONSULTA_DO_MOBILE = "(max-width: 820px)";

function useTelaPequena(): boolean {
  return useSyncExternalStore(
    (aviso) => { const lista = window.matchMedia(CONSULTA_DO_MOBILE); lista.addEventListener("change", aviso); return () => lista.removeEventListener("change", aviso); },
    () => window.matchMedia(CONSULTA_DO_MOBILE).matches,
    () => false,
  );
}

type Segmento = { valor: SegmentoDaAgenda; rotulo: string; desktop: typeof List; mobile: typeof List };
/** O Figma desenha ícones diferentes no desktop e no mobile (ex.: Pendentes é envelope no desktop e relógio no mobile). */
const SEGMENTOS_DA_AGENDA: Segmento[] = [
  { valor: "todas", rotulo: "Todas", desktop: ListChecks, mobile: List },
  { valor: "pendentes", rotulo: "Pendentes", desktop: Mail, mobile: Clock },
  { valor: "atrasadas", rotulo: "Atrasadas", desktop: CircleCheck, mobile: CircleCheck },
];
const SEGMENTOS_DO_CALENDARIO: Segmento[] = [
  { valor: "proximas", rotulo: "Próximas", desktop: CircleCheck, mobile: CircleCheck },
  { valor: "pendentes", rotulo: "Pendentes", desktop: Mail, mobile: Clock },
  { valor: "atrasadas", rotulo: "Atrasadas", desktop: CircleCheck, mobile: CircleCheck },
];

/**
 * Atividades (Figma 10A–10J): tarefas, ligações, reuniões e visitas de todos os
 * negócios. A API devolve só os ids do alvo e do responsável; os nomes vêm
 * dos negócios, clientes e pessoas lidos no servidor. Busca, filtros e páginas
 * rodam no cliente sobre a lista inteira carregada.
 */
export function AtividadesView({ negocios, clientes, clientesInativos = [], pessoas, responsaveisDeClientes = pessoas, visaoInicial, abrirInicial = null }: {
  negocios: Record<string, NegocioDaAgenda>;
  clientes: Record<string, string>;
  clientesInativos?: string[];
  pessoas: PipelinePerson[];
  /** Quem a API aceita nas tarefas de cliente (acesso a Clientes, não a Pipelines). */
  responsaveisDeClientes?: PipelinePerson[];
  visaoInicial: VisaoDaAgenda;
  /** Os modais 10C e 10I não têm ponto de entrada no Figma: abrem por ?filtros=1 e ?parados=1 até o desenho definir. */
  abrirInicial?: "filtros" | "parados" | null;
}) {
  const controle = useAgendaDeAtividades();
  const { usuario } = useSessionUser();
  const podeEditar = (atividade: Activity) => permissoesNasAtividades(usuario?.acesso, atividade.target.kind).editar;
  const [filtros, setFiltros] = useState<FiltrosDaAgenda>({ ...FILTROS_INICIAIS, segmento: visaoInicial === "calendario" ? "proximas" : "todas" });
  const [pagina, setPagina] = useState(1);
  const [agora, setAgora] = useState(() => new Date());
  const [dialogo, setDialogo] = useState<{ tipo: TipoDeDialogo; id: string } | null>(null);
  const [filtrando, setFiltrando] = useState(abrirInicial === "filtros");
  const [criando, setCriando] = useState(false);
  const [vendoParados, setVendoParados] = useState(abrirInicial === "parados");
  const pequena = useTelaPequena();
  const calendario = visaoInicial === "calendario";
  const podeCriarEm = { deal: permissoesNasAtividades(usuario?.acesso, "deal").criar, client: permissoesNasAtividades(usuario?.acesso, "client").criar };

  useEffect(() => { const relogio = setInterval(() => setAgora(new Date()), 60_000); return () => clearInterval(relogio); }, []);

  const nomeDaPessoa = useMemo(() => {
    const nomes = new Map(pessoas.map((pessoa) => [pessoa.id, pessoa.name]));
    return (id: string) => nomes.get(id) ?? "Pessoa indisponível";
  }, [pessoas]);
  const nomesDeClientes = useNomesDeClientes(clientesSemNome(controle.atividades, clientes), clientes, alcancaTela(usuario?.acesso, "crm.clientes"));
  const nomeDoAlvo = useMemo(() => (atividade: Activity) => (
    atividade.target.kind === "deal" ? negocios[atividade.target.dealId]?.titulo ?? "Negócio indisponível" : nomesDeClientes[atividade.target.clientId] ?? "Cliente indisponível"
  ), [negocios, nomesDeClientes]);

  const contextoDoFiltro = useMemo(() => ({ agora, nomeDoAlvo }), [agora, nomeDoAlvo]);
  const doEscopo = useMemo(() => (calendario ? controle.atividades.filter((atividade) => !estaEncerrada(atividade)) : controle.atividades), [calendario, controle.atividades]);
  const visiveis = useMemo(() => {
    const filtradas = filtrarAtividades(controle.atividades, filtros, contextoDoFiltro);
    return calendario ? ordenarPorPrazo(filtradas) : ordenarAgenda(filtradas);
  }, [controle.atividades, filtros, contextoDoFiltro, calendario]);

  const contagem = contarPorEstado(visiveis, agora);
  const parados = useNegociosParados(vendoParados, controle.escopo, nomeDaPessoa);
  const porPagina = pequena ? POR_PAGINA_NO_MOBILE : POR_PAGINA_NO_DESKTOP;
  const fatia = paginar(visiveis, pagina, porPagina);
  const opcoesDeResponsavel: OpcaoDeResponsavel[] = useMemo(() => {
    const quantidades = new Map<string, number>();
    for (const atividade of doEscopo) quantidades.set(atividade.currentRound.ownerId, (quantidades.get(atividade.currentRound.ownerId) ?? 0) + 1);
    return [...quantidades.entries()].map(([id, quantidade]) => ({ id, nome: nomeDaPessoa(id), quantidade })).sort((a, b) => a.nome.localeCompare(b.nome, "pt-BR"));
  }, [doEscopo, nomeDaPessoa]);

  function alterarFiltros(parcial: Partial<FiltrosDaAgenda>) { setFiltros((atuais) => ({ ...atuais, ...parcial })); setPagina(1); }

  const contexto: ContextoDaLista = {
    agora, nomeDoAlvo, nomeDaPessoa,
    acoes: {
      aoVer: (atividade) => abrir("detalhes", atividade), aoEditar: (atividade) => abrir("editar", atividade),
      aoReagendar: (atividade) => abrir("reagendar", atividade), aoConcluir: (atividade) => abrir("concluir", atividade),
      podeEditar,
    },
  };
  // A atividade aberta no modal vem sempre da lista atual: depois de salvar, o modal já mostra a nova versão.
  const aberta = dialogo ? controle.atividades.find((atividade) => atividade.id === dialogo.id) ?? null : null;
  const hrefDoNegocio = (atividade: Activity) => {
    if (atividade.target.kind !== "deal") return null;
    const negocio = negocios[atividade.target.dealId];
    return negocio ? `/comercial/pipelines?pipeline=${negocio.pipelineId}&lead=${negocio.id}` : null;
  };
  const nomeOpcional = (id: string | null) => (id ? nomeDaPessoa(id) : "alguém");
  const pessoasDoModal = pessoas;
  function abrir(tipo: TipoDeDialogo, atividade: Activity) { controle.limparErro(); setDialogo({ tipo, id: atividade.id }); }
  const fecharDialogo = () => { controle.limparErro(); setDialogo(null); };

  const segmentos = calendario ? SEGMENTOS_DO_CALENDARIO : SEGMENTOS_DA_AGENDA;
  const total = calendario ? `${visiveis.length} ${visiveis.length === 1 ? "próxima" : "próximas"}` : `${visiveis.length} ${visiveis.length === 1 ? "atividade" : "atividades"}`;
  const soma = calendario ? rotuloDosMeses(agruparPorMes(visiveis)) : `${contagem.pendentes} ${contagem.pendentes === 1 ? "pendente" : "pendentes"} · ${contagem.atrasadas} ${contagem.atrasadas === 1 ? "atrasada" : "atrasadas"}`;

  return (
    <EntradaDeTela className={estilos.pagina} coreografia="tela">
      <header className={estilos.cabecalho}>
        <div className={estilos.tituloDoGrupo}>
          <h1 className={estilos.titulo}>Atividades</h1>
          <p className={estilos.subtitulo}>Tarefas e visitas de todos os negócios.</p>
        </div>
        <div className={estilos.acoesDoCabecalho}>
          <label className={estilos.busca}>
            <Search size={18} strokeWidth={1.3} absoluteStrokeWidth aria-hidden="true" />
            <input type="search" aria-label="Buscar atividade ou negócio" placeholder={pequena ? "Buscar atividade…" : "Buscar atividade ou negócio…"} value={filtros.busca} onChange={(evento) => alterarFiltros({ busca: evento.target.value })} />
          </label>
          {podeCriarEm.deal || podeCriarEm.client ? <button type="button" className={estilos.novaTarefa} onClick={() => { controle.limparErro(); setCriando(true); }}><Plus size={16} strokeWidth={1.4} absoluteStrokeWidth aria-hidden="true" />Nova tarefa</button> : null}
        </div>
      </header>

      <div className={estilos.navegacao}>
        <div className={estilos.resumo}>
          <span className={estilos.total} role="status">{total}</span>
          {soma ? <span className={estilos.soma}>{soma}</span> : null}
        </div>
        <div className={estilos.direita}>
          <div className={estilos.segmentos} role="group" aria-label="Situação das atividades">
            {segmentos.map(({ valor, rotulo, desktop: IconeDoDesktop, mobile: IconeDoMobile }) => (
              <button key={valor} type="button" className={estilos.segmento} aria-pressed={filtros.segmento === valor} onClick={() => alterarFiltros({ segmento: valor })}>
                <IconeDoDesktop className={estilos.soDesktop} size={15} strokeWidth={1.3} absoluteStrokeWidth aria-hidden="true" />
                <IconeDoMobile className={estilos.soMobile} size={15} strokeWidth={1.3} absoluteStrokeWidth aria-hidden="true" />{rotulo}
              </button>
            ))}
          </div>
          <SeletorDeResponsavel opcoes={opcoesDeResponsavel} total={doEscopo.length} valor={filtros.responsavelId} aoEscolher={(responsavelId) => alterarFiltros({ responsavelId })} />
        </div>
      </div>

      {controle.carregando ? (
        <div className={estilos.aviso} role="status"><CalendarClock size={26} strokeWidth={1.3} absoluteStrokeWidth aria-hidden="true" /><h2>Carregando atividades…</h2></div>
      ) : controle.erroDeCarga ? (
        <div className={estilos.aviso} role="alert">
          <TriangleAlert size={26} strokeWidth={1.3} absoluteStrokeWidth aria-hidden="true" />
          <h2>Não foi possível carregar as atividades</h2><p>{controle.erroDeCarga}</p>
          <button type="button" className={estilos.tentarDeNovo} onClick={controle.recarregar}>Tentar de novo</button>
        </div>
      ) : visiveis.length === 0 ? (
        <div className={estilos.aviso}>
          <CalendarClock size={26} strokeWidth={1.3} absoluteStrokeWidth aria-hidden="true" />
          <h2>{controle.atividades.length === 0 ? "Nenhuma atividade ainda" : "Nenhuma atividade encontrada"}</h2>
          <p>{controle.atividades.length === 0 ? "As atividades agendadas nos negócios aparecem aqui." : "Ajuste a busca ou os filtros para ver outras atividades."}</p>
        </div>
      ) : calendario ? (
        <CalendarioDeAtividades atividades={visiveis} contexto={contexto} />
      ) : (
        <>
          <ListaDeAtividades atividades={fatia.itens} contexto={contexto} />
          <PaginacaoDaAgenda primeiro={fatia.primeiro} ultimo={fatia.ultimo} total={visiveis.length} pagina={fatia.pagina} totalDePaginas={fatia.totalDePaginas} aoMudar={setPagina} />
        </>
      )}

      {!calendario && !controle.carregando && !controle.erroDeCarga ? <DesempenhoDaEquipe atividades={doEscopo} agora={agora} nomeDaPessoa={nomeDaPessoa} /> : null}

      {criando ? <NovaTarefaDaAgenda negocios={negocios} clientes={clientes} clientesInativos={clientesInativos} pode={podeCriarEm} pessoas={{ deal: responsaveisDaAtividade(usuario?.acesso, "deal", pessoas, usuario?.id), client: responsaveisDaAtividade(usuario?.acesso, "client", responsaveisDeClientes, usuario?.id) }}
        ownerId={[...pessoas, ...responsaveisDeClientes].some((pessoa) => pessoa.id === usuario?.id) ? usuario!.id : ""} salvando={controle.salvando} erro={controle.erro}
        aoCriar={async (dados) => (await controle.criar(dados)) !== null} aoFechar={() => { controle.limparErro(); setCriando(false); }} /> : null}
      {filtrando ? <FiltrosDeAtividadesModal filtros={filtros} responsaveis={opcoesDeResponsavel} aoAplicar={alterarFiltros} aoFechar={() => setFiltrando(false)} /> : null}
      {aberta && dialogo?.tipo === "detalhes" ? (
        <DetalhesDaAtividadeModal atividade={aberta} podeEditar={podeEditar(aberta)} agora={agora} nomeDoAlvo={nomeDoAlvo(aberta)} hrefDoNegocio={hrefDoNegocio(aberta)} nomeDaPessoa={nomeOpcional}
          carregarHistorico={controle.historico} aoReagendar={() => abrir("reagendar", aberta)} aoConcluir={() => abrir("concluir", aberta)} aoCancelar={() => abrir("cancelar", aberta)} aoFechar={fecharDialogo} />
      ) : null}
      {aberta && dialogo?.tipo === "cancelar" ? (
        <CancelarAtividadePopup atividade={aberta} nomeDoAlvo={nomeDoAlvo(aberta)} nomeDoResponsavel={nomeDaPessoa(aberta.currentRound.ownerId)} agora={agora} salvando={controle.salvando} erro={controle.erro}
          aoCancelar={async () => (await controle.cancelar(aberta)) !== null} aoVoltar={fecharDialogo} />
      ) : null}
      {vendoParados ? <NegociosParadosPopup podeCriar={permissoesNasAtividades(usuario?.acesso, "deal").criar} negocios={parados.negocios} carregando={parados.carregando} erroDeCarga={parados.erro} salvando={controle.salvando} erro={controle.erro}
        aoCriar={async (dados) => (await controle.criarEmLote(dados)) !== null} aoVoltar={() => { controle.limparErro(); setVendoParados(false); }} /> : null}
      {aberta && dialogo?.tipo === "editar" ? (
        <EditarAtividadeModal atividade={aberta} nomeDoAlvo={nomeDoAlvo(aberta)} pessoas={pessoasDoModal} nomeDe={nomeDaPessoa} salvando={controle.salvando} erro={controle.erro}
          aoSalvar={async (dados) => (await controle.atualizar(aberta, dados)) !== null} aoFechar={fecharDialogo} />
      ) : null}
      {aberta && dialogo?.tipo === "reagendar" ? (
        <ReagendarAtividadeModal atividade={aberta} pessoas={pessoasDoModal} nomeDe={nomeDaPessoa} salvando={controle.salvando} erro={controle.erro}
          aoSalvar={async (dados) => (await controle.atualizar(aberta, dados)) !== null} aoFechar={fecharDialogo} />
      ) : null}
      {aberta && dialogo?.tipo === "concluir" ? (
        <ConcluirAtividadePopup atividade={aberta} nomeDoAlvo={nomeDoAlvo(aberta)} nomeDoResponsavel={nomeDaPessoa(aberta.currentRound.ownerId)} salvando={controle.salvando} erro={controle.erro}
          aoConcluir={async () => (await controle.concluir(aberta)) !== null} aoVoltar={fecharDialogo} />
      ) : null}
    </EntradaDeTela>
  );
}
