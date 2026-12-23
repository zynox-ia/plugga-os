"use client";

import { alcancaTela, type BulkDealsAction, type ClientDuplicateCandidate, type ConvertLeadResponse, type PipelinePerson, type CompanyKey, type Deal, type DealTransitionOrigin, type ListDealsResponse, type ListPipelinesResponse, type Pipeline } from "@plugga/shared";
import { Plus, Search, SlidersHorizontal } from "lucide-react";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";

import { enviar } from "../lib/clientes";
import { converterLead } from "../lib/conversao-lead";
import { FILTROS_DO_FUNIL_INICIAIS, filtrosDoFunilAtivos, type FiltrosDoFunil } from "../lib/filtros-do-funil";
import { hrefDaVisao, negocioConvertido, permissoesNasAtividades, permissoesNoCrm, podeAtribuirLead, type Visao } from "../lib/negocios";
import { COREOGRAFIA, useEntrada } from "../lib/movimento";
import { useSessionUser } from "../lib/use-session-user";
import { Alert, Button, Dialog, IconPlus, IconSettings } from "./ui";
import { ConfiguracaoDePipelines } from "./pipelines/configuracao-de-pipelines";
import { FiltrosDoFunilModal } from "./pipelines/filtros-do-pipeline";
import { moverCartao } from "./pipelines/arrasto-kanban";
import { GanhoDoNegocio, PerdaDoNegocio } from "./pipelines/encerrar-negocio";
import { RetornarEtapaSolar } from "./pipelines/retornar-etapa-solar";
import { ehRetorno } from "../lib/processo-solar";
import { Icone } from "./pipelines/icones";
import { EscolhaDeClienteNaConversao, SucessoDaConversao } from "./pipelines/modal-conversao-lead";
import { AlterarResponsavelEmLote } from "./pipelines/alterar-responsavel-em-lote";
import { ArquivarNegocios } from "./pipelines/arquivar-negocios";
import { DuplicarNegocio } from "./pipelines/duplicar-negocio";
import { MoverEtapaDoNegocio } from "./pipelines/mover-etapa";
import { EditarLeadModal, NovoNegocio } from "./pipelines/novo-negocio";
import { ReabrirNegocio } from "./pipelines/reabrir-negocio";
import { RegistrarContatoDoNegocio } from "./pipelines/registrar-contato";
import { NavegacaoPipelines } from "./pipelines/navegacao-pipelines";
import { BarraRolagemMinimalista, QuadroDoPipeline, type AcoesDoNegocio } from "./pipelines/quadro-do-pipeline";
import { TransferirNegocio } from "./pipelines/transferir-negocio";
import { DetalhesDoLeadModal } from "./pipelines/detalhes-do-lead-modal";
import { PrevisaoDoPipeline } from "./pipelines/previsao-do-pipeline";
import estilos from "./pipelines/pagina-pipelines.module.css";

type Encerramento = { tipo: "ganho" | "perda" | "transferencia"; negocio: Deal; origem?: DealTransitionOrigin };
type Conversao =
  | { tipo: "convite" | "enviando"; negocio: Deal; origem: DealTransitionOrigin }
  | { tipo: "erro"; negocio: Deal; origem: DealTransitionOrigin; mensagem: string }
  | { tipo: "escolha"; negocio: Deal; origem: DealTransitionOrigin; candidatos: ClientDuplicateCandidate[]; enviando: boolean; erro: string | null }
  | { tipo: "sucesso"; resultado: ConvertLeadResponse };

/** No celular a busca tem o texto curto do Figma (191:26766); no desktop, o completo. */
const CELULAR = "(max-width: 640px)";
function useCelular() {
  return useSyncExternalStore(
    (aviso) => {
      const consulta = window.matchMedia(CELULAR);
      consulta.addEventListener("change", aviso);
      return () => consulta.removeEventListener("change", aviso);
    },
    () => window.matchMedia(CELULAR).matches,
    () => false,
  );
}

/**
 * Pipelines de venda: seletor de múltiplos funis e visões Kanban e Lista.
 * A configuração abre num modal pelo botão desta tela (PLU-269).
 * As ações mudam a tela na hora e confirmam na API;
 * se a API recusar, o negócio volta para onde estava.
 */
export function PipelinesView({
  pipelines,
  canCreateIn,
  selecionadoId,
  visao,
  negocios: doServidor,
  responsaveis,
}: {
  pipelines: Pipeline[];
  canCreateIn: CompanyKey[];
  selecionadoId: string | null;
  visao: Visao;
  negocios: Deal[];
  responsaveis: PipelinePerson[];
}) {
  const router = useRouter();
  const parametros = useSearchParams();
  const leadSelecionadoId = parametros.get("lead");
  const colunasRef = useRef<HTMLDivElement>(null);
  const raiz = useRef<HTMLDivElement>(null);
  useEntrada(raiz, (passos) => {
    passos.titulos(".plg-titulo", COREOGRAFIA.pipelines.titulo);
    passos.itens(".plg-item", COREOGRAFIA.pipelines.acoes);
    passos.cartoes(".plg-cartao", COREOGRAFIA.pipelines.vazio);
  }, { rota: "/comercial/pipelines" });
  const prioridadesPendentes = useRef(new Set<string>());
  const movimentoPendente = useRef(false);
  const conversaoPendente = useRef(false);
  const { usuario } = useSessionUser();
  const podeVerClientes = alcancaTela(usuario?.acesso, "crm.clientes");
  const podeAtribuir = podeAtribuirLead(usuario?.acesso);
  const pode = permissoesNoCrm(usuario?.acesso);
  const atividades = permissoesNasAtividades(usuario?.acesso, "deal");
  const celular = useCelular();
  const [busca, setBusca] = useState("");
  const [filtrando, setFiltrando] = useState(false);
  const [filtrosAplicados, setFiltrosAplicados] = useState<{ pipelineId: string | null; filtros: FiltrosDoFunil }>({ pipelineId: null, filtros: FILTROS_DO_FUNIL_INICIAIS });
  const [configurando, setConfigurando] = useState<{ tipo: "editar" | "novo"; dados: ListPipelinesResponse } | null>(null);
  const [carregandoConfiguracao, setCarregandoConfiguracao] = useState(false);
  const [negocios, setNegocios] = useState(doServidor);
  const [criando, setCriando] = useState<{ etapaId?: string } | null>(null);
  const [editandoLead, setEditandoLead] = useState<{ negocio: Deal; sobreFicha: boolean } | null>(null);
  const [revisaoDaFicha, setRevisaoDaFicha] = useState(0);
  const [encerrando, setEncerrando] = useState<Encerramento | null>(null);
  const [retornando, setRetornando] = useState<{ negocio: Deal; etapaId: string; origem: DealTransitionOrigin } | null>(null);
  const [acaoDoMenu, setAcaoDoMenu] = useState<{ tipo: "mover" | "contato" | "reabrir" | "arquivar" | "duplicar" | "responsavel"; negocio: Deal } | null>(null);
  const [convertendo, setConvertendo] = useState<Conversao | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);

  useEffect(() => setNegocios(doServidor), [doServidor]);
  useEffect(() => {
    if (!aviso) return;
    const prazo = setTimeout(() => setAviso(null), 6000);
    return () => clearTimeout(prazo);
  }, [aviso]);

  const ativos = pipelines.filter((p) => p.archivedAt === null);
  const selecionado = ativos.find((p) => p.id === selecionadoId) ?? null;
  // Os filtros do funil valem só para o pipeline em que foram aplicados.
  const filtrosDoFunil = filtrosAplicados.pipelineId === selecionado?.id ? filtrosAplicados.filtros : FILTROS_DO_FUNIL_INICIAIS;
  const podeConfigurar = canCreateIn.length > 0 || pipelines.some((p) => p.canConfigure);

  async function abrirConfiguracao(tipo: "editar" | "novo") {
    if (carregandoConfiguracao) return;
    setCarregandoConfiguracao(true);
    const resposta = await enviar<ListPipelinesResponse>("/api/pipelines", "GET");
    setCarregandoConfiguracao(false);
    if (!resposta.ok) return setAviso(resposta.erro.mensagem);
    if (resposta.dados.canCreateIn.length === 0 && !resposta.dados.pipelines.some((pipeline) => pipeline.canConfigure)) {
      return setAviso("Você não pode mais configurar este pipeline.");
    }
    setConfigurando({ tipo, dados: resposta.dados });
  }

  /** Troca os negócios atualizados na lista; quem foi para outro pipeline sai do quadro. */
  function aplicar(atualizados: Deal[]) {
    setNegocios((atuais) => {
      const porId = new Map(atualizados.map((n) => [n.id, n]));
      const novos = atualizados.filter((n) => !atuais.some((a) => a.id === n.id));
      return [...novos, ...atuais.map((n) => porId.get(n.id) ?? n)].filter((n) => n.pipelineId === selecionado?.id);
    });
  }

  function confirmado(atualizados: Deal[]) {
    aplicar(atualizados);
    router.refresh();
  }

  function abrirDetalhes(id: string | null) {
    const url = new URL(window.location.href);
    if (id) url.searchParams.set("lead", id);
    else url.searchParams.delete("lead");
    window.history.replaceState(null, "", `${url.pathname}${url.search}${url.hash}`);
  }

  function abrirNoPipelineDoLead(pipelineId: string): boolean {
    if (!leadSelecionadoId || !ativos.some((p) => p.id === pipelineId)) return false;
    router.replace(`${hrefDaVisao(pipelineId, visao)}&lead=${encodeURIComponent(leadSelecionadoId)}`);
    return true;
  }

  function fecharConversao() {
    const id = convertendo?.tipo === "sucesso" ? convertendo.resultado.lead.id : convertendo?.negocio.id;
    setConvertendo(null);
    requestAnimationFrame(() => {
      const alvo = document.querySelector<HTMLElement>(`[data-cartao-id="${id}"] button[aria-label^="Ver lead"]`)
        ?? document.querySelector<HTMLElement>('input[aria-label="Buscar negócios"]');
      alvo?.focus({ preventScroll: true });
    });
  }

  async function converter(negocio: Deal, destino?: string, origem: DealTransitionOrigin = "quadro") {
    if (conversaoPendente.current) return;
    conversaoPendente.current = true;
    const escolha = convertendo?.tipo === "escolha" && convertendo.negocio.id === negocio.id ? convertendo : null;
    const origemDaAcao = escolha?.origem ?? origem;
    setConvertendo(escolha ? { ...escolha, enviando: true, erro: null } : { tipo: "enviando", negocio, origem: origemDaAcao });
    const resposta = await converterLead(negocio, destino, podeVerClientes, origemDaAcao);
    conversaoPendente.current = false;
    if (resposta.ok) {
      confirmado([resposta.dados.lead]);
      setConvertendo({ tipo: "sucesso", resultado: resposta.dados });
    } else if (podeVerClientes && resposta.erro.candidatos?.length) {
      setConvertendo({ tipo: "escolha", negocio, origem: origemDaAcao, candidatos: resposta.erro.candidatos, enviando: false, erro: destino ? resposta.erro.mensagem : null });
    } else if (escolha) {
      setConvertendo({ ...escolha, enviando: false, erro: resposta.erro.mensagem });
    } else {
      setConvertendo({ tipo: "erro", negocio, origem: origemDaAcao, mensagem: resposta.erro.mensagem });
    }
  }

  const acoes: AcoesDoNegocio = {
    pode,
    abrirDetalhes: (negocio) => abrirDetalhes(negocio.id),
    editarLead: pode.editar ? (negocio, opcoes) => setEditandoLead({ negocio, sobreFicha: !!opcoes?.sobreFicha }) : undefined,
    atualizar: (negocio) => aplicar([negocio]),
    async definirPrioridade(negocio, prioridade) {
      if (!pode.editar || prioridadesPendentes.current.has(negocio.id)) return null;
      if (negocio.priority === prioridade) return negocio;
      prioridadesPendentes.current.add(negocio.id);
      setNegocios((atuais) => atuais.map((n) => n.id === negocio.id ? { ...n, priority: prioridade } : n));
      const resposta = await enviar<Deal>(`/api/leads/${negocio.id}/prioridade`, "PATCH", { priority: prioridade });
      if (resposta.ok) confirmado([resposta.dados]);
      else {
        setNegocios((atuais) => atuais.map((n) => n.id === negocio.id ? { ...n, priority: negocio.priority } : n));
        setAviso(resposta.erro.mensagem);
      }
      prioridadesPendentes.current.delete(negocio.id);
      return resposta.ok ? resposta.dados : null;
    },
    async moverEtapa(negocio, etapaId, antesDeId, origem = "quadro", aoRecusar) {
      if (!pode.editar || movimentoPendente.current) return null;
      // Voltar de etapa pede o motivo (Retornar etapa, Figma 245:119415); o arrasto volta sozinho.
      if (selecionado && ehRetorno(selecionado, negocio, etapaId)) { setRetornando({ negocio, etapaId, origem }); return negocio; }
      const mudouEtapa = negocio.stageId !== etapaId;
      if (!mudouEtapa && antesDeId === undefined) return negocio;
      movimentoPendente.current = true;
      const etapaDestino = selecionado?.stages.find((e) => e.id === etapaId);
      const indiceOriginal = negocios.findIndex((n) => n.id === negocio.id);
      const seguinteOriginal = negocios.slice(indiceOriginal + 1).find((n) => n.stageId === negocio.stageId && n.status === "open")?.id ?? null;
      setNegocios((atuais) => moverCartao(atuais, negocio.id, etapaId, antesDeId, new Date().toISOString()));
      const resposta = await enviar<Deal>(`/api/leads/${negocio.id}/etapa`, "POST", { stageId: etapaId, beforeDealId: antesDeId, version: negocio.version, origin: origem });
      movimentoPendente.current = false;
      if (resposta.ok) {
        confirmado([resposta.dados]);
        if (mudouEtapa && etapaDestino?.asksClientConversion && !negocioConvertido(resposta.dados)) {
          if (leadSelecionadoId === negocio.id) abrirDetalhes(null);
          setConvertendo((atual) => atual ?? { tipo: "convite", negocio: resposta.dados, origem });
        }
        return resposta.dados;
      }
      setNegocios((atuais) => moverCartao(atuais, negocio.id, negocio.stageId, seguinteOriginal, negocio.stageEnteredAt));
      if (aoRecusar) aoRecusar(resposta.erro.mensagem);
      else setAviso(resposta.erro.mensagem);
      return null;
    },
    ganhar: (negocio, origem = "quadro") => setEncerrando({ tipo: "ganho", negocio, origem }),
    perder: (negocio, origem = "quadro") => setEncerrando({ tipo: "perda", negocio, origem }),
    transferir: (negocio) => setEncerrando({ tipo: "transferencia", negocio }),
    converter: pode.editar ? (negocio, origem = "quadro") => { void converter(negocio, undefined, origem); } : undefined,
    convertendoId: convertendo?.tipo === "enviando" || (convertendo?.tipo === "escolha" && convertendo.enviando) ? convertendo.negocio.id : null,
    novoNaEtapa: (etapaId) => setCriando({ etapaId }),
    escolherEtapa: pode.editar ? (negocio) => setAcaoDoMenu({ tipo: "mover", negocio }) : undefined,
    registrarContato: atividades.criar && atividades.editar ? (negocio) => setAcaoDoMenu({ tipo: "contato", negocio }) : undefined,
    reabrir: pode.editar ? (negocio) => setAcaoDoMenu({ tipo: "reabrir", negocio }) : undefined,
    arquivar: pode.excluir ? (negocio) => setAcaoDoMenu({ tipo: "arquivar", negocio }) : undefined,
    duplicar: pode.criar ? (negocio) => setAcaoDoMenu({ tipo: "duplicar", negocio }) : undefined,
    alterarResponsavel: pode.editar ? (negocio) => setAcaoDoMenu({ tipo: "responsavel", negocio }) : undefined,
    async emLote(ids: string[], action: BulkDealsAction) {
      const versions: Record<string, number> = {};
      for (const id of ids) {
        const version = negocios.find((negocio) => negocio.id === id)?.version;
        if (version !== undefined) versions[id] = version;
      }
      const resposta = await enviar<ListDealsResponse>("/api/leads/lote", "POST", { dealIds: ids, action, ...(ids.every((id) => versions[id] !== undefined) ? { versions } : {}) });
      if (resposta.ok) {
        confirmado(resposta.dados.deals);
        return true;
      }
      setAviso(resposta.erro.mensagem);
      return false;
    },
  };

  const concluir = (negocio: Deal) => {
    setEncerrando(null);
    setRevisaoDaFicha((valor) => valor + 1);
    confirmado([negocio]);
  };

  return (
    <div ref={raiz} className={`pagina-pipelines ${estilos.pagina}`} data-plg-raiz="" data-plg-aguarda="">
      <header className={estilos.cabecalho}>
        <div className={estilos.tituloGrupo}>
          <h1 className={estilos.titulo}><span className="plg-mascara"><span className="plg-titulo">Pipelines</span></span></h1>
          <h2 className={estilos.subtitulo}><span className="plg-mascara"><span className="plg-titulo">Gerencie seus funis de vendas e oportunidades comerciais.</span></span></h2>
        </div>
        {selecionado ? (
          <div className={estilos.acoes}>
            <label className={`${estilos.busca} plg-item`}>
              <Search size={18} strokeWidth={1.3} absoluteStrokeWidth aria-hidden="true" />
              <input
                type="search"
                className={estilos.buscaCampo}
                placeholder={celular ? "Buscar negócio…" : "Buscar negócio, cliente ou contato…"}
                aria-label="Buscar negócios"
                value={busca}
                onChange={(e) => setBusca(e.target.value)}
              />
            </label>
            {/* Botão fora do Figma (o desenho só traz o modal 245:100428): vidro 40 × 40 ao lado da busca. */}
            {visao !== "previsao" ? (
              <button
                type="button"
                className={`${estilos.filtrar} plg-item`}
                aria-label="Filtros do funil"
                aria-haspopup="dialog"
                data-ativo={filtrosDoFunilAtivos(filtrosDoFunil) > 0}
                onClick={() => setFiltrando(true)}
              >
                <SlidersHorizontal size={18} strokeWidth={1.3} absoluteStrokeWidth aria-hidden="true" />
              </button>
            ) : null}
            {pode.criar ? (
              <button
                type="button"
                className={`${estilos.novoLead} plg-item`}
                aria-label="Novo lead"
                onClick={() => setCriando({})}
              >
                <Plus size={16} strokeWidth={1.4} absoluteStrokeWidth aria-hidden="true" />
                <span>Novo lead</span>
              </button>
            ) : null}
          </div>
        ) : null}
      </header>

      {convertendo?.tipo === "enviando" ? <span className="sr-only" role="status">Convertendo lead em cliente…</span> : null}
      {convertendo?.tipo === "convite" ? (
        <Dialog title="Deseja converter em cliente?" size="estreita" onClose={() => setConvertendo(null)} cancelText="Agora não"
          footer={<Button onClick={() => { void converter(convertendo.negocio, undefined, convertendo.origem); }}>Converter em cliente</Button>}>
          <p>{convertendo.negocio.lead.name}</p>
        </Dialog>
      ) : null}
      {convertendo?.tipo === "erro" ? (
        <Alert tone="danger" title="Não foi possível converter">
          <p>{convertendo.mensagem}</p>
          <div className="ui-dialog-actions">
            <Button variant="secondary" onClick={() => { abrirDetalhes(convertendo.negocio.id); setConvertendo(null); }}>Abrir dados do lead</Button>
            <Button variant="secondary" onClick={() => setConvertendo(null)}>Fechar</Button>
          </div>
        </Alert>
      ) : null}

      {selecionado ? (
        <>
          <NavegacaoPipelines
            pipelines={ativos}
            selecionado={selecionado}
            visao={visao}
            podeConfigurar={podeConfigurar}
            carregandoConfiguracao={carregandoConfiguracao}
            aoConfigurar={() => { void abrirConfiguracao("editar"); }}
            rolagem={visao === "kanban" ? <BarraRolagemMinimalista key={`${selecionado.id}-${selecionado.stages.length}`} containerRef={colunasRef} className={estilos.rolagem} /> : null}
          />
          {aviso ? (
            <p className="aviso aviso--erro aviso-flutuante" role="alert">
              {aviso}
            </p>
          ) : null}
          {visao === "previsao" ? (
            <PrevisaoDoPipeline key={selecionado.id} pipeline={selecionado} negocios={negocios} busca={busca} />
          ) : (
            <QuadroDoPipeline
              key={selecionado.id}
              pipeline={selecionado}
              responsaveis={responsaveis}
              negocios={negocios}
              busca={busca}
              visao={visao}
              usuarioId={usuario?.id ?? null}
              acoes={acoes}
              colunasRef={colunasRef}
              pipelines={ativos}
              filtrosDoFunil={filtrosDoFunil}
            />
          )}
        </>
      ) : (
        <section className="pipelines-vazio plg-cartao">
          <span className="pipelines-vazio-icone" aria-hidden="true">
            <Icone nome="etapas" tamanho={28} />
          </span>
          <h2>{podeConfigurar ? "Crie o primeiro pipeline" : "Nenhum pipeline para você ainda"}</h2>
          <p>
            {podeConfigurar
              ? "Organize seu processo de venda: escolha a empresa, as etapas e quem trabalha nele."
              : "Ainda não há pipelines ativos. Peça ao gerente do CRM para configurar um."}
          </p>
          {canCreateIn.length > 0 ? (
            <Button variant="primary" icon={<IconPlus />} loading={carregandoConfiguracao} onClick={() => { void abrirConfiguracao("novo"); }}>
              Criar pipeline
            </Button>
          ) : podeConfigurar ? (
            <Button variant="secondary" icon={<IconSettings />} loading={carregandoConfiguracao} onClick={() => { void abrirConfiguracao("editar"); }}>
              Configurar pipelines
            </Button>
          ) : null}
          {aviso ? <p className="aviso aviso--erro" role="alert">{aviso}</p> : null}
        </section>
      )}

      {configurando ? (
        <ConfiguracaoDePipelines
          pipelines={configurando.dados.pipelines}
          canCreateIn={configurando.dados.canCreateIn}
          inicialId={selecionado?.id ?? null}
          comecarNovo={configurando.tipo === "novo"}
          aoFechar={() => {
            setConfigurando(null);
            router.refresh();
          }}
        />
      ) : null}

      {filtrando && selecionado ? (
        <FiltrosDoFunilModal
          pipeline={selecionado}
          negocios={negocios}
          responsaveis={responsaveis}
          usuarioId={usuario?.id ?? null}
          filtros={filtrosDoFunil}
          aoAplicar={(filtros) => setFiltrosAplicados({ pipelineId: selecionado.id, filtros })}
          aoFechar={() => setFiltrando(false)}
        />
      ) : null}

      {criando && selecionado ? (
        <NovoNegocio
          pipelines={ativos}
          pipelineInicial={selecionado}
          etapaInicialId={criando.etapaId ?? null}
          usuarioId={usuario?.id ?? null}
          podeAtribuir={podeAtribuir}
          responsaveis={responsaveis}
          aoAbrirExistente={(existente) => { setCriando(null); abrirDetalhes(existente.id); }}
          aoCriar={(negocio) => {
            setCriando(null);
            if (negocio.pipelineId === selecionado.id) confirmado([negocio]);
            else router.push(hrefDaVisao(negocio.pipelineId, visao));
          }}
          aoFechar={() => setCriando(null)}
        />
      ) : null}

      {editandoLead && selecionado ? (
        <EditarLeadModal
          negocio={editandoLead.negocio}
          sobreFicha={editandoLead.sobreFicha}
          pipelines={ativos}
          pipelineInicial={selecionado}
          usuarioId={usuario?.id ?? null}
          podeAtribuir={podeAtribuir}
          responsaveis={responsaveis}
          aoAtualizar={(negocio) => {
            if (editandoLead.sobreFicha) setRevisaoDaFicha((valor) => valor + 1);
            setEditandoLead(null);
            if (negocio.pipelineId === selecionado.id) confirmado([negocio]);
            else router.push(hrefDaVisao(negocio.pipelineId, visao));
          }}
          aoFechar={() => setEditandoLead(null)}
        />
      ) : null}

      {acaoDoMenu?.tipo === "mover" && selecionado ? (
        <MoverEtapaDoNegocio
          negocio={acaoDoMenu.negocio}
          pipeline={selecionado}
          aoMover={(etapaId, aoRecusar) => acoes.moverEtapa(acaoDoMenu.negocio, etapaId, undefined, "quadro", aoRecusar)}
          aoFechar={() => setAcaoDoMenu(null)}
        />
      ) : null}
      {acaoDoMenu?.tipo === "contato" && selecionado ? (
        <RegistrarContatoDoNegocio negocio={acaoDoMenu.negocio} pipeline={selecionado} aoConcluir={concluir} aoFechar={() => setAcaoDoMenu(null)} />
      ) : null}
      {acaoDoMenu?.tipo === "reabrir" && selecionado ? (
        <ReabrirNegocio negocio={acaoDoMenu.negocio} pipeline={selecionado} responsaveis={responsaveis} podeAtribuir={podeAtribuir} aoConcluir={concluir} aoFechar={() => setAcaoDoMenu(null)} />
      ) : null}

      {acaoDoMenu?.tipo === "arquivar" && selecionado ? (
        <ArquivarNegocios negocios={[acaoDoMenu.negocio]} pipeline={selecionado} aoConcluir={(arquivados) => { setAcaoDoMenu(null); confirmado(arquivados); }} aoFechar={() => setAcaoDoMenu(null)} />
      ) : null}
      {acaoDoMenu?.tipo === "duplicar" && selecionado ? (
        <DuplicarNegocio negocio={acaoDoMenu.negocio} pipeline={selecionado} pipelines={ativos} responsaveis={responsaveis} aoConcluir={(novo) => { setAcaoDoMenu(null); if (novo.pipelineId === selecionado.id) confirmado([novo]); else router.push(hrefDaVisao(novo.pipelineId, visao)); }} aoFechar={() => setAcaoDoMenu(null)} />
      ) : null}
      {acaoDoMenu?.tipo === "responsavel" ? (
        <AlterarResponsavelEmLote
          negocios={[acaoDoMenu.negocio]}
          responsaveis={responsaveis}
          responsavelInicial={acaoDoMenu.negocio.owner.id}
          aoConfirmar={async (responsavelId) => {
            const ok = await acoes.emLote([acaoDoMenu.negocio.id], { type: "owner", ownerId: responsavelId });
            if (ok) setAcaoDoMenu(null);
            return ok;
          }}
          aoVoltar={() => setAcaoDoMenu(null)}
        />
      ) : null}

      {retornando && selecionado ? (
        <RetornarEtapaSolar pipeline={selecionado} negocio={retornando.negocio} etapaDestinoId={retornando.etapaId} origem={retornando.origem} aoConcluir={(negocio) => { setRetornando(null); confirmado([negocio]); setRevisaoDaFicha((valor) => valor + 1); }} aoFechar={() => setRetornando(null)} />
      ) : null}
      {encerrando?.tipo === "ganho" && selecionado ? (
        <GanhoDoNegocio pipeline={selecionado} negocio={encerrando.negocio} origem={encerrando.origem} aoConcluir={concluir} aoFechar={() => setEncerrando(null)} />
      ) : null}
      {encerrando?.tipo === "perda" && selecionado ? (
        <PerdaDoNegocio pipeline={selecionado} negocio={encerrando.negocio} origem={encerrando.origem} aoConcluir={concluir} aoFechar={() => setEncerrando(null)} />
      ) : null}
      {encerrando?.tipo === "transferencia" && selecionado ? (
        <TransferirNegocio podeAtribuir={podeAtribuir} responsaveis={responsaveis} pipelines={ativos} origem={selecionado} negocio={encerrando.negocio} aoConcluir={concluir} aoFechar={() => setEncerrando(null)} />
      ) : null}

      {convertendo?.tipo === "sucesso" ? (
        <SucessoDaConversao clienteNome={podeVerClientes ? convertendo.resultado.client?.name ?? null : null}
          aoFechar={fecharConversao}
        />
      ) : null}
      {podeVerClientes && convertendo?.tipo === "escolha" ? (
        <EscolhaDeClienteNaConversao candidatos={convertendo.candidatos} enviando={convertendo.enviando} erro={convertendo.erro}
          aoEscolher={(destino) => { void converter(convertendo.negocio, destino, convertendo.origem); }}
          aoFechar={() => { if (!conversaoPendente.current) fecharConversao(); }}
        />
      ) : null}
      {leadSelecionadoId && selecionado ? <DetalhesDoLeadModal podeAtribuir={podeAtribuir} key={leadSelecionadoId} revisaoExterna={revisaoDaFicha} negocioId={leadSelecionadoId} pipeline={selecionado} responsaveis={responsaveis} acoes={acoes} aoAcharOutroPipeline={abrirNoPipelineDoLead} aoFechar={() => abrirDetalhes(null)} /> : null}
    </div>
  );
}
