"use client";

import type { CompanyKey, ListPipelinesResponse, Pipeline, PipelineField } from "@plugga/shared";
import { Archive, ArrowRightLeft, Check, ChevronDown, CircleAlert, Cog, Layers, Plus, Search, Undo2, X } from "lucide-react";
import { useEffect, useState, type CSSProperties } from "react";

import { enviar, type ErroDoFormulario } from "../../lib/clientes";
import { EMPRESAS_POR_ID } from "../../lib/organizacao";
import { conferirCamposAntesDeSalvar, fundoDaCor, mesclarPipelineAtual, mesmoConteudo, paraCriacao, paraEdicao, rascunhoDe, rascunhoNovo, type Rascunho } from "../../lib/pipelines";
import { Modal } from "../modal";
import { Button } from "../ui/button";
import { PopupDeConfirmacao } from "../ui/popup-de-confirmacao";
import { EditorDePipeline } from "./editor-de-pipeline";
import estilosCampos from "./campos-do-pipeline.module.css";
import estilos from "./configurar-pipelines.module.css";
import "./configuracao-visual.css";

const plural = (n: number, um: string, varios: string) => `${n} ${n === 1 ? um : varios}`;

/**
 * Modal "Configurar pipelines" (PLU-269): à esquerda, os pipelines que a pessoa
 * configura; à direita, o pipeline escolhido em edição. Tudo é salvo de uma vez
 * pelo rodapé, e a API recusa se outra pessoa salvou antes.
 */
export function ConfiguracaoDePipelines({
  pipelines,
  canCreateIn,
  inicialId,
  comecarNovo = false,
  aoFechar,
}: {
  pipelines: Pipeline[];
  canCreateIn: CompanyKey[];
  inicialId: string | null;
  comecarNovo?: boolean;
  aoFechar: () => void;
}) {
  const [lista, setLista] = useState(() => pipelines.filter((p) => p.canConfigure));
  const [original, setOriginal] = useState<Rascunho | null>(() => {
    if (comecarNovo) return null;
    const inicial = lista.find((p) => p.id === inicialId && p.archivedAt === null) ?? lista.find((p) => p.archivedAt === null);
    return inicial ? rascunhoDe(inicial) : null;
  });
  const [rascunho, setRascunho] = useState<Rascunho | null>(() => (comecarNovo && canCreateIn[0] ? rascunhoNovo(canCreateIn[0]) : original));
  const [erro, setErro] = useState<ErroDoFormulario | null>(null);
  const [salvo, setSalvo] = useState(false);
  const [busca, setBusca] = useState("");
  const [verArquivados, setVerArquivados] = useState(false);
  const [enviando, setEnviando] = useState(false);
  const [confirmandoRemocoes, setConfirmandoRemocoes] = useState<PipelineField[] | null>(null);
  const [descarte, setDescarte] = useState<((descartar: boolean) => void) | null>(null);
  const [trocaDeEmpresa, setTrocaDeEmpresa] = useState<CompanyKey | null>(null);

  // O <dialog> foca o primeiro campo ao abrir (a busca), que aparece com a borda de foco; o Figma abre em repouso.
  // O foco inicial vai para a aba ativa: sem anel no clique, e o teclado começa pelas seções do pipeline.
  useEffect(() => {
    document.querySelector<HTMLElement>('[role="tab"][aria-selected="true"]')?.focus({ preventScroll: true });
  }, []);

  const atual = rascunho?.id ? (lista.find((p) => p.id === rascunho.id) ?? null) : null;
  const sujo = rascunho !== null && (original === null || !mesmoConteudo(rascunho, original));
  const corresponde = (p: Pipeline) => p.name.toLocaleLowerCase("pt-BR").includes(busca.trim().toLocaleLowerCase("pt-BR"));
  const ativos = lista.filter((p) => p.archivedAt === null && corresponde(p));
  const arquivados = lista.filter((p) => p.archivedAt !== null && corresponde(p));

  /** Sem alterações pendentes segue direto; com elas, pergunta pelo pop-up de descarte (Plugga DS). */
  const podeSair = () => (sujo ? new Promise<boolean>((resolver) => setDescarte(() => resolver)) : Promise.resolve(true));
  const responderDescarte = (descartar: boolean) => {
    descarte?.(descartar);
    setDescarte(null);
  };

  async function abrir(proximo: Rascunho) {
    if (enviando || !(await podeSair())) return;
    if (proximo.id) {
      setEnviando(true);
      setErro(null);
      const resposta = await enviar<ListPipelinesResponse>(`/api/pipelines?pipelineId=${encodeURIComponent(proximo.id)}`, "GET");
      setEnviando(false);
      if (!resposta.ok) return setErro(resposta.erro);
      const atual = resposta.dados.pipelines.find((pipeline) => pipeline.id === proximo.id && pipeline.canConfigure);
      if (!atual) return setErro({ mensagem: "Você não pode mais configurar este pipeline. Suas alterações foram preservadas.", porCampo: {} });
      setLista((lista) => mesclarPipelineAtual(lista, atual));
      proximo = rascunhoDe(atual);
    }
    setOriginal(proximo.id ? proximo : null);
    setRascunho(proximo);
    setErro(null);
    setSalvo(false);
  }

  function gravado(pipeline: Pipeline) {
    setLista((anteriores) => (anteriores.some((p) => p.id === pipeline.id) ? anteriores.map((p) => (p.id === pipeline.id ? pipeline : p)) : [...anteriores, pipeline]));
    const novo = rascunhoDe(pipeline);
    setOriginal(novo);
    setRascunho(novo);
  }

  async function salvar(remocoesConfirmadas: string[] = []) {
    if (!rascunho || enviando) return;
    setEnviando(true);
    setErro(null);
    setSalvo(false);
    setConfirmandoRemocoes(null);
    let paraSalvar = { ...rascunho, confirmedFieldRemovals: [...new Set([...(rascunho.confirmedFieldRemovals ?? []), ...remocoesConfirmadas])] };
    if (rascunho.id && original) {
      const leitura = await enviar<ListPipelinesResponse>(`/api/pipelines?pipelineId=${encodeURIComponent(rascunho.id)}`, "GET");
      if (!leitura.ok) {
        setEnviando(false);
        return setErro(leitura.erro);
      }
      const atual = leitura.dados.pipelines.find((p) => p.id === rascunho.id && p.canConfigure);
      if (!atual) {
        setEnviando(false);
        return setErro({ mensagem: "Você não pode mais configurar este pipeline. Suas alterações foram preservadas.", porCampo: {} });
      }
      const conferido = conferirCamposAntesDeSalvar(original, paraSalvar, atual);
      if (conferido.conflito) {
        setEnviando(false);
        return setErro({ mensagem: "Outra pessoa alterou este pipeline. Suas alterações foram preservadas; reabra a configuração para ver a versão atual.", porCampo: {} });
      }
      paraSalvar = conferido.rascunho;
      setLista((lista) => mesclarPipelineAtual(lista, atual));
      setOriginal(conferido.original);
      setRascunho(paraSalvar);
      if (conferido.removidos.length) {
        setConfirmandoRemocoes(conferido.removidos);
        setEnviando(false);
        return;
      }
    }
    const resposta =
      paraSalvar.id && paraSalvar.updatedAt
        ? await enviar<Pipeline>(`/api/pipelines/${paraSalvar.id}`, "PUT", paraEdicao(paraSalvar, paraSalvar.updatedAt))
        : await enviar<Pipeline>("/api/pipelines", "POST", paraCriacao(paraSalvar));
    setEnviando(false);
    if (!resposta.ok) return setErro(resposta.erro);
    gravado(resposta.dados);
    setSalvo(true);
  }

  async function mudarSituacao(acao: "arquivar" | "reativar") {
    if (!rascunho?.id || !(await podeSair())) return;
    setEnviando(true);
    setErro(null);
    setSalvo(false);
    const resposta = await enviar<Pipeline>(`/api/pipelines/${rascunho.id}/${acao}`, "POST");
    setEnviando(false);
    if (!resposta.ok) return setErro(resposta.erro);
    gravado(resposta.dados);
  }


  const iconeDaCor = (cor: string): CSSProperties => {
    // Figma 02A (271:377681): o ícone leva a cor a 22% com borda a 45%; o degradê aparece inteiro.
    if (cor.toUpperCase() === "#00CC9C") return { background: fundoDaCor(cor), borderColor: "#0b7a5773" };
    return { background: `color-mix(in srgb, ${cor} 22%, transparent)`, borderColor: `color-mix(in srgb, ${cor} 45%, transparent)` };
  };

  const item = (p: Pipeline) => (
    <li key={p.id}>
      <button
        type="button"
        className={estilos.item}
        disabled={enviando}
        aria-current={rascunho?.id === p.id ? "true" : undefined}
        onClick={() => abrir(rascunhoDe(p))}
      >
        <span className={estilos.itemIcone} style={iconeDaCor(p.color)} aria-hidden="true"><Layers size={18} strokeWidth={1.3} absoluteStrokeWidth /></span>
        <span className={estilos.itemTexto}>
          <span className={estilos.itemNome}>{p.name}</span>
          <span className={estilos.itemMeta}>{EMPRESAS_POR_ID[p.companyId].nome} · {plural(p.stages.length, "etapa", "etapas")}</span>
          <span className={estilos.itemEtapas} aria-hidden="true">{p.stages.map((etapa) => <i key={etapa.id} style={{ background: etapa.color }} />)}</span>
        </span>
      </button>
    </li>
  );

  const alterarRascunho = (parcial: Partial<Rascunho>) => {
    setRascunho((anterior) => (anterior ? { ...anterior, ...parcial } : anterior));
    setSalvo(false);
  };

  /** Com negócios, trocar a empresa migra os negócios: pede confirmação. Voltar à empresa gravada desfaz a confirmação. */
  const pedirTrocaDeEmpresa = (empresa: CompanyKey) => {
    if (!rascunho || empresa === rascunho.companyId) return;
    const gravada = atual?.companyId;
    if (!atual || atual.dealCount === 0 || empresa === gravada) return alterarRascunho({ companyId: empresa, confirmedCompanyChange: false });
    setTrocaDeEmpresa(empresa);
  };

  const fechar = async () => {
    if (enviando || descarte) return;
    if (await podeSair()) aoFechar();
  };
  const nomeDaEmpresa = rascunho ? EMPRESAS_POR_ID[rascunho.companyId].nome : "";
  const negocios = plural(atual?.dealCount ?? 0, "negócio", "negócios");

  return (<>
    <Modal rotulo="Configurar pipelines" largura="larga" className={estilos.dialogo} saidaAnimada={false} aoFechar={() => { void fechar(); }}>
      <nav className={estilos.coluna} aria-label="Pipelines que você configura">
        <div className={estilos.colunaTopo}>
          <strong>Pipelines</strong>
          <span>{plural(lista.filter((p) => !p.archivedAt).length, "pipeline ativo", "pipelines ativos")}</span>
        </div>
        <label className={estilos.busca}>
          <Search size={16} strokeWidth={1.3} absoluteStrokeWidth aria-hidden="true" />
          <input aria-label="Buscar pipeline" placeholder="Buscar pipeline" value={busca} onChange={(e) => setBusca(e.target.value)} />
        </label>
        <div className={estilos.lista}>
          {rascunho && !rascunho.id ? (
            <div className={estilos.item} aria-current="true">
              <span className={estilos.itemIcone} style={iconeDaCor(rascunho.color)} aria-hidden="true"><Layers size={18} strokeWidth={1.3} absoluteStrokeWidth /></span>
              <span className={estilos.itemTexto}>
                <span className={estilos.itemNome}>{rascunho.name || "Pipeline novo"}</span>
                <span className={estilos.itemMeta}>Ainda não salvo</span>
              </span>
            </div>
          ) : null}
          {ativos.length > 0 ? <ul>{ativos.map(item)}</ul> : <p className={estilos.listaVazia}>{busca ? "Nenhum pipeline encontrado." : "Nenhum pipeline ativo."}</p>}
          {verArquivados && arquivados.length > 0 ? (
            <section className={estilos.arquivadosLista} aria-label="Pipelines arquivados">
              <h4>Arquivados</h4>
              <ul>{arquivados.map(item)}</ul>
            </section>
          ) : null}
        </div>
        {arquivados.length > 0 ? (
          <button type="button" className={estilos.arquivados} aria-expanded={verArquivados} onClick={() => setVerArquivados((v) => !v)}>
            <Archive size={16} strokeWidth={1.3} absoluteStrokeWidth aria-hidden="true" />
            <span>Arquivados</span>
            <span className={estilos.arquivadosTotal}>{arquivados.length}</span>
            <ChevronDown size={16} strokeWidth={1.3} absoluteStrokeWidth aria-hidden="true" className={estilos.arquivadosSeta} />
          </button>
        ) : null}
        {canCreateIn.length > 0 ? (
          <button type="button" className={estilos.novo} disabled={enviando} onClick={() => abrir(rascunhoNovo(canCreateIn[0]!))}>
            <Plus size={16} strokeWidth={1.4} absoluteStrokeWidth aria-hidden="true" />
            Novo pipeline
          </button>
        ) : null}
      </nav>

      <div className={estilos.painel}>
        <header className={estilos.identidade}>
          <div className={estilos.hero}>
            <span className={estilos.heroIcone} style={{ background: rascunho ? fundoDaCor(rascunho.color) : undefined }} aria-hidden="true">
              <Layers size={28} strokeWidth={1.3} absoluteStrokeWidth />
            </span>
            <div className={estilos.heroTexto}>
              <div className={estilos.heroNome}>
                <h2>{rascunho?.name || "Novo pipeline"}</h2>
                <ChevronDown size={18} strokeWidth={1.5} absoluteStrokeWidth aria-hidden="true" className={estilos.heroSeta} />
                <select className={estilos.seletorMobile} aria-label="Trocar pipeline" value={rascunho?.id ?? ""} disabled={enviando} onChange={(e) => {
                  const selecionado = lista.find((pipeline) => pipeline.id === e.target.value);
                  if (selecionado) void abrir(rascunhoDe(selecionado));
                  else if (canCreateIn[0]) void abrir(rascunhoNovo(canCreateIn[0]));
                }}>
                  <option value="" disabled={!canCreateIn.length}>Novo pipeline</option>
                  {lista.map((pipeline) => <option value={pipeline.id} key={pipeline.id}>{pipeline.name}{pipeline.archivedAt ? " (arquivado)" : ""}</option>)}
                </select>
              </div>
              {rascunho ? (
                <div className={estilos.heroMeta}>
                  <span className={estilos.selo}>{nomeDaEmpresa}</span>
                  <span className={estilos.heroMetaMobile}>{nomeDaEmpresa} · </span>
                  <span>{negocios}</span>
                </div>
              ) : <div className={estilos.heroMeta}><span>Configurar pipelines</span></div>}
            </div>
          </div>
          <button type="button" className={estilos.fechar} aria-label="Fechar diálogo" disabled={enviando} onClick={() => { void fechar(); }}>
            <X size={18} strokeWidth={1.3} absoluteStrokeWidth aria-hidden="true" />
          </button>
        </header>

        {rascunho ? (
          <div className={estilos.editor} inert={enviando}>
            <EditorDePipeline
              key={rascunho.id ?? "novo"}
              rascunho={rascunho}
              aoAlterar={alterarRascunho}
              aoPedirTrocaDeEmpresa={pedirTrocaDeEmpresa}
              empresasPermitidas={rascunho.id === null ? canCreateIn : canCreateIn.includes(rascunho.companyId) ? canCreateIn : [rascunho.companyId]}
              negociosPorEtapa={Object.fromEntries((atual?.stages ?? []).map((e) => [e.id, e.dealCount]))}
              usoDasEtiquetas={Object.fromEntries((atual?.tags ?? []).map((t) => [t.id, t.dealCount ?? 0]))}
              erros={erro?.porCampo ?? {}}
              processoSolar={rascunho.id ? { alteracoesPendentes: sujo, aoAtivado: async () => {
                const resposta = await enviar<ListPipelinesResponse>(`/api/pipelines?pipelineId=${encodeURIComponent(rascunho.id!)}`, "GET");
                const atualizado = resposta.ok ? resposta.dados.pipelines.find((pipeline) => pipeline.id === rascunho.id) : null;
                if (!atualizado) throw new Error("Processo ativado. Reabra a configuração para ver as etapas atualizadas.");
                gravado(atualizado);
                setSalvo(true);
              } } : undefined}
            />
          </div>
        ) : (
          <div className={estilos.vazio}>
            <Cog size={28} strokeWidth={1.3} absoluteStrokeWidth aria-hidden="true" />
            <p>{canCreateIn.length > 0 ? "Escolha um pipeline à esquerda ou crie um novo." : "Escolha um pipeline à esquerda."}</p>
          </div>
        )}

        {rascunho ? (
          <footer className={estilos.rodape}>
            <div className={estilos.rodapeEsquerda}>
              {atual ? (
                <button type="button" className={estilos.arquivar} disabled={enviando} onClick={() => mudarSituacao(atual.archivedAt ? "reativar" : "arquivar")}>
                  <Archive size={16} strokeWidth={1.3} absoluteStrokeWidth aria-hidden="true" />
                  <span className={estilos.arquivarRotulo}>{atual.archivedAt ? "Reativar" : "Arquivar"}</span>
                </button>
              ) : null}
              {atual?.archivedAt ? <span className={estilos.seloArquivado}>Arquivado</span> : null}
              {erro ? (
                <p className={estilos.avisoErro} role="alert"><CircleAlert size={16} strokeWidth={1.3} absoluteStrokeWidth aria-hidden="true" /> {erro.mensagem}</p>
              ) : salvo ? (
                <p className={estilos.avisoSucesso} role="status"><Check size={16} strokeWidth={1.4} absoluteStrokeWidth aria-hidden="true" /> Alterações salvas.</p>
              ) : sujo ? (
                <span className={estilos.pendente}><span className={estilos.rotuloLongo}>Alterações não salvas</span><span className={estilos.rotuloCurto} aria-hidden="true">Não salvo</span></span>
              ) : null}
            </div>
            <div className={`${estilos.acoes} config-rodape-acoes`}>
              <button type="button" className={estilos.descartar} disabled={!sujo || enviando} onClick={() => setRascunho(original)}>Descartar</button>
              <button type="button" className={estilos.salvar} disabled={!sujo || enviando} aria-busy={enviando || undefined} onClick={() => { void salvar(); }}>
                <Check size={16} strokeWidth={1.4} absoluteStrokeWidth aria-hidden="true" />
                {rascunho.id ? <span>Salvar<span className={estilos.rotuloLongo}> alterações</span></span> : "Criar pipeline"}
              </button>
            </div>
          </footer>
        ) : null}
      </div>
    </Modal>
    {trocaDeEmpresa && atual ? (
      <PopupDeConfirmacao
        titulo="Trocar a empresa do pipeline?"
        mensagem={`${atual.dealCount === 1 ? "O negócio deste pipeline passa" : `Os ${atual.dealCount} negócios deste pipeline passam`} da ${EMPRESAS_POR_ID[atual.companyId].nome} para a ${EMPRESAS_POR_ID[trocaDeEmpresa].nome} ao salvar.`}
        item={rascunho?.name || atual.name}
        detalheDoItem={`${plural(atual.dealCount, "negócio", "negócios")} · ${EMPRESAS_POR_ID[atual.companyId].nome} → ${EMPRESAS_POR_ID[trocaDeEmpresa].nome}`}
        tom="aviso"
        icone={ArrowRightLeft}
        rotuloDaAcao="Trocar empresa"
        aoConfirmar={() => {
          alterarRascunho({ companyId: trocaDeEmpresa, confirmedCompanyChange: true });
          setTrocaDeEmpresa(null);
        }}
        aoVoltar={() => setTrocaDeEmpresa(null)}
      />
    ) : null}
    {descarte ? (
      <PopupDeConfirmacao
        titulo="Descartar alterações?"
        mensagem="O que você mudou neste pipeline ainda não foi salvo e será perdido. Isso não pode ser desfeito."
        item={rascunho?.name || "Pipeline novo"}
        detalheDoItem={rascunho ? `${EMPRESAS_POR_ID[rascunho.companyId].nome} · alterações não salvas` : undefined}
        tom="perigo"
        icone={Undo2}
        rotuloDaAcao="Descartar"
        aoConfirmar={() => responderDescarte(true)}
        aoVoltar={() => responderDescarte(false)}
      />
    ) : null}
    {confirmandoRemocoes ? (
      <Modal rotulo="Excluir campos preenchidos?" aoFechar={() => setConfirmandoRemocoes(null)}>
        <div className={estilosCampos.confirmacao}>
          <h2>Excluir campos preenchidos?</h2>
          <p>Confira as contagens atuais. Ao salvar, os valores destes campos serão removidos. O histórico anterior será preservado.</p>
          <ul>{confirmandoRemocoes.map((campo) => <li key={campo.id}>“{campo.name}”: {plural(campo.valueCount, "negócio", "negócios")}</li>)}</ul>
          <div className={estilosCampos.acoes}>
            <Button variant="secondary" autoFocus onClick={() => setConfirmandoRemocoes(null)}>Continuar editando</Button>
            <Button variant="danger" onClick={() => { void salvar(confirmandoRemocoes.map((campo) => campo.id)); }}>Excluir campos e salvar</Button>
          </div>
        </div>
      </Modal>
    ) : null}
  </>);
}
