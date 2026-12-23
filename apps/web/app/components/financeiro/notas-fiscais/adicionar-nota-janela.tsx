"use client";

import { dadosDaNfe, podeLerOXml, sequenciaDeLeituras, type CompanyKey } from "@plugga/shared";
import { ArrowUpRight, Banknote, Building2, Calendar, Check, Download, FileText, Hash, Info, MessageSquare, Pencil, Plus } from "lucide-react";
import { useCallback, useEffect, useId, useMemo, useRef, useState, type FormEvent } from "react";

import { hojeEmManaus, tamanhoDoArquivo, valorEmReais } from "../../../lib/compras";
import { MODELOS_DA_NOTA } from "../../../lib/lancamentos-receita";
import {
  avisoDoValor,
  corpoDaCorrecao,
  corpoDoRegistro,
  errosDoFormularioDaApi,
  formatoPeloConteudo,
  lancamentoParaNotaDaApi,
  lerInicioDoArquivo,
  localDaContraparte,
  ofertaDaBusca,
  ORDEM_DOS_CAMPOS,
  ROTULO_DA_EMPRESA_NA_NOTA,
  validarCampos,
  type CampoDaNota,
  type CamposDaNota,
  type ContraparteDaNota,
  type LancamentoParaNota,
  type NotaFiscal,
  type TipoDaNota,
} from "../../../lib/notas-fiscais";
import { camposDaNota, MOTIVO_DO_CANCELAMENTO_MAX, problemaDoMotivo } from "../../../lib/notas-fiscais-acoes";
import { corrigirNota, opcoesDasNotas, registrarNota } from "../../../lib/notas-fiscais-api";
import {
  avisoDaNotaAdicionada,
  avisoDaNotaCorrigida,
  rotuloDoLancamentoNoCampo,
  SUBTITULO_DE_ADICIONAR,
  subtituloDaEdicao,
  TEXTO_DO_ARQUIVO_DA_NOTA,
  valorDoCampo,
  valorNoCampo,
} from "../../../lib/notas-fiscais-janelas";
import { aplicarPreenchimento, preencherComANfe } from "../../../lib/notas-fiscais-xml";
import { CampoDeSelecao, CampoDeTexto, estilosDoModal as m, ModalPadrao } from "../../clientes/base/modal-padrao";
import { CampoDeData } from "../../ui/campo-de-data";
import { AreaDeArquivo } from "../lancamentos/area-de-arquivo";
import { CampoDeValor } from "../lancamentos/campo-de-valor";
import estilos from "./adicionar-nota-janela.module.css";
import { CampoDeContraparte } from "./campo-de-contraparte";

const SEM_VINCULO = "__sem";
const ESPERA_DA_BUSCA_MS = 250;
type Tocado = CampoDaNota | "tipo" | "modelo";
type ErrosDaJanela = Partial<Record<CampoDaNota | "motivo", string>>;

const TIPOS = [
  { valor: "entrada", titulo: "Emitida", apoio: "Para um cliente", Icone: ArrowUpRight },
  { valor: "saida", titulo: "Recebida", apoio: "De um fornecedor", Icone: Download },
] as const;

const EMPRESAS = (["plugga", "waze"] as const).map((v) => ({ value: v, label: ROTULO_DA_EMPRESA_NA_NOTA[v], icone: Building2 }));
const MODELOS = MODELOS_DA_NOTA.map((o) => ({ value: o.valor, label: o.rotulo, icone: FileText }));

/**
 * Adicionar nota (Figma 05D) e, com `nota`, Editar nota: o registro de uma nota já emitida ou recebida. O arquivo vem logo abaixo do tipo: soltar o
 * XML de uma NF-e preenche os campos vazios (`lib/notas-fiscais-xml.ts`), no navegador; o PDF só é anexado. O cliente ou fornecedor e os lançamentos
 * vêm da API (a busca do cliente é no servidor). Salvar manda a nota e o arquivo numa requisição só; o que a API recusar volta no campo certo.
 * Na edição, a API exige o motivo da correção e guarda o antes e o depois no histórico: o campo fica no fim da janela.
 * Ao gravar, chama `aoConcluido` com o aviso que a página mostra e fecha.
 */
export function AdicionarNotaJanela({ ladoInicial = "entrada", empresaInicial, nota: emEdicao, aoFechar, aoConcluido }: {
  ladoInicial?: TipoDaNota;
  empresaInicial?: CompanyKey;
  /** Modo edição: a nota aberta; a janela vira "Editar nota", já preenchida. */
  nota?: NotaFiscal;
  aoFechar: () => void;
  aoConcluido: (mensagem: string) => void;
}) {
  const id = useId();
  const hoje = useMemo(() => hojeEmManaus(), []);
  const [campos, setCampos] = useState<CamposDaNota>(() => (emEdicao
    ? { ...camposDaNota(emEdicao), modelo: emEdicao.modelo }
    : { tipo: ladoInicial, empresa: empresaInicial ?? "", numero: "", emitidaEm: hoje, valor: "", contraparteId: "", lancamento: "", arquivo: null }));
  const [arquivoNovo, setArquivoNovo] = useState<File | null>(null);
  const [motivo, setMotivo] = useState("");
  const [erros, setErros] = useState<ErrosDaJanela>({});
  const [tentou, setTentou] = useState(false);
  const [lidoDoXml, setLidoDoXml] = useState(false);
  const [enviando, setEnviando] = useState(false);
  const [recusa, setRecusa] = useState<string | null>(null);
  // O que veio da API: cada cliente ou fornecedor já visto (para o nome do escolhido), os que o menu oferece agora e os lançamentos.
  const [conhecidas, setConhecidas] = useState<ReadonlyMap<string, ContraparteDaNota>>(() => new Map(emEdicao ? [[emEdicao.contraparte.id, { ...emEdicao.contraparte }]] : []));
  const [oferecidas, setOferecidas] = useState<readonly string[]>([]);
  const [lancamentosDaApi, setLancamentosDaApi] = useState<readonly LancamentoParaNota[]>([]);
  const [opcoesComFalha, setOpcoesComFalha] = useState(false);
  const [buscaComFalha, setBuscaComFalha] = useState(false);
  // A busca do cliente ou fornecedor no servidor está pendente: o menu não deixa escolher na lista da busca anterior.
  const [buscandoContraparte, setBuscandoContraparte] = useState(false);
  // O que a pessoa mexeu: o XML não sobrescreve. Na edição, o que a nota já tem conta como mexido.
  const tocados = useRef(new Set<Tocado>(emEdicao ? ["tipo", "empresa", "emitidaEm", "modelo"] : []));
  const camposAtuais = useRef(campos);
  camposAtuais.current = campos;
  const conhecidasAtuais = useRef(conhecidas);
  conhecidasAtuais.current = conhecidas;
  const conteudo = useRef<HTMLDivElement>(null);
  const leituras = useRef(sequenciaDeLeituras());
  const focar = useRef(false);
  const espera = useRef<ReturnType<typeof setTimeout> | null>(null);
  const buscas = useRef(0);
  const mudar = (parcial: Partial<CamposDaNota>) => setCampos((atuais) => ({ ...atuais, ...parcial }));
  const digitar = (campo: Tocado, parcial: Partial<CamposDaNota>) => { tocados.current.add(campo); mudar(parcial); };
  const aprender = useCallback((lista: readonly ContraparteDaNota[]) => {
    setConhecidas((atuais) => {
      const novas = new Map(atuais);
      for (const c of lista) novas.set(c.id, { id: c.id, nome: c.nome, papel: c.papel, ...(c.cidade ? { cidade: c.cidade } : {}), ...(c.uf ? { uf: c.uf } : {}) });
      return novas;
    });
  }, []);

  // Os lançamentos (e o cliente ou fornecedor deles) acompanham o tipo, a empresa e o cliente ou fornecedor escolhidos.
  useEffect(() => {
    const aborto = new AbortController();
    void opcoesDasNotas({ tipo: campos.tipo, ...(campos.empresa ? { empresa: campos.empresa } : {}), ...(campos.contraparteId ? { contraparteId: campos.contraparteId } : {}) }, aborto.signal).then((r) => {
      if (aborto.signal.aborted) return;
      setOpcoesComFalha(!r.ok);
      setBuscaComFalha(false);
      // As referenciadas (dos lançamentos) só dão o nome; o que o menu oferece é o resultado da busca. Falhou: nada de oferta antiga.
      const oferta = ofertaDaBusca(r);
      aprender(oferta.conhecidas);
      setOferecidas(oferta.ids);
      setLancamentosDaApi(r.ok ? r.dados.lancamentos.map(lancamentoParaNotaDaApi) : []);
    });
    return () => aborto.abort();
  }, [campos.tipo, campos.empresa, campos.contraparteId, aprender]);
  useEffect(() => () => { if (espera.current) clearTimeout(espera.current); }, []);

  // Na edição, o lançamento da própria nota não conta como "já tem nota" e entra na lista mesmo se a API não o ofereceu.
  const lancamentos = useMemo(() => {
    const lista = lancamentosDaApi.map((l) => (emEdicao?.lancamento?.id === l.id ? { ...l, notaNumero: null } : l));
    const proprio = emEdicao?.lancamento;
    if (proprio && !lista.some((l) => l.id === proprio.id)) {
      lista.unshift({ ...proprio, empresa: emEdicao.empresa, contraparteId: emEdicao.contraparte.id, notaNumero: null });
    }
    return lista;
  }, [lancamentosDaApi, emEdicao]);
  const escolhido = campos.lancamento ? lancamentos.find((l) => l.id === campos.lancamento) ?? null : null;
  const original = emEdicao ?? null;
  const validar = (c: CamposDaNota) => validarCampos(c, { hoje, lancamento: escolhido });
  const motivoAgora = original ? problemaDoMotivo(motivo, "correção") : null;
  // Depois da primeira tentativa, os erros acompanham a digitação.
  const errosAgora: ErrosDaJanela = { ...validar(campos), ...(motivoAgora ? { motivo: motivoAgora } : {}) };
  const chaveDosErros = JSON.stringify(errosAgora);
  useEffect(() => { if (tentou) setErros(JSON.parse(chaveDosErros) as ErrosDaJanela); }, [chaveDosErros, tentou]);
  useEffect(() => {
    if (!focar.current) return;
    focar.current = false;
    const primeiro = [...ORDEM_DOS_CAMPOS, "motivo" as const].find((c) => erros[c]);
    const alvo = primeiro ? conteudo.current?.querySelector<HTMLElement>(`[data-campo="${primeiro}"] :is(input:not([hidden]), textarea, button)`) : null;
    alvo?.focus(); alvo?.scrollIntoView({ block: "center" });
  }, [erros]);

  const entrada = campos.tipo === "entrada";
  const papel = entrada ? "cliente" : "fornecedor";
  const idsDoMenu = new Set([...oferecidas, ...(campos.contraparteId ? [campos.contraparteId] : [])]);
  const opcoesDeContraparte = [...idsDoMenu].flatMap((idDaOpcao) => { const c = conhecidas.get(idDaOpcao); return c && c.papel === papel ? [c] : []; })
    .sort((a, b) => a.nome.localeCompare(b.nome, "pt-BR")).map((c) => ({ id: c.id, nome: c.nome, detalhe: localDaContraparte(c) || undefined }));
  const opcoesDeLancamento = [
    { value: SEM_VINCULO, label: "Sem vínculo", icone: Banknote },
    ...lancamentos.filter((l) => !l.notaNumero).map((l) => ({ value: l.id, label: rotuloDoLancamentoNoCampo(l), icone: Banknote })),
  ];
  const modeloAgora = campos.modelo ?? (entrada ? "nfse" : "nfe");

  function trocarTipo(tipo: TipoDaNota) {
    if (tipo === campos.tipo) return;
    setOferecidas([]);
    setLancamentosDaApi([]);
    digitar("tipo", { tipo, contraparteId: "", lancamento: "" });
  }
  function escolherLancamento(idDoLancamento: string) {
    tocados.current.add("lancamento");
    if (idDoLancamento === SEM_VINCULO) { mudar({ lancamento: "" }); return; }
    const l = lancamentos.find((x) => x.id === idDoLancamento);
    // Escolher o lançamento completa o cliente (ou fornecedor) e o valor, se ainda vazios.
    mudar({ lancamento: idDoLancamento, ...(l?.contraparteId && !campos.contraparteId && conhecidas.has(l.contraparteId) ? { contraparteId: l.contraparteId } : {}), ...(l && !campos.valor ? { valor: l.valor } : {}) });
  }
  const ultimaBusca = useRef("");
  /** A busca do cliente ou fornecedor é no servidor; espera a pessoa parar de digitar e descarta a resposta de uma busca que já passou. */
  function buscarContraparte(texto: string) {
    ultimaBusca.current = texto;
    if (espera.current) clearTimeout(espera.current);
    const busca = ++buscas.current;
    // O cadastro de clientes só é buscado com 2 letras ou mais: antes disso não há o que esperar do servidor.
    if (camposAtuais.current.tipo === "entrada" && texto.trim().length < 2) { setBuscandoContraparte(false); setBuscaComFalha(false); setOferecidas([]); return; }
    setBuscandoContraparte(true);
    espera.current = setTimeout(() => {
      void opcoesDasNotas({ tipo: camposAtuais.current.tipo, ...(texto.trim() ? { busca: texto.trim() } : {}) }).then((r) => {
        // Só a última busca vale; ela termina (com resposta ou com falha) e libera a escolha.
        if (busca !== buscas.current) return;
        setBuscandoContraparte(false);
        // Falhou: a oferta antiga era de outro termo, então fica vazia e a falha é avisada.
        const oferta = ofertaDaBusca(r);
        setBuscaComFalha(oferta.falhou);
        aprender(oferta.conhecidas);
        setOferecidas(oferta.ids);
      });
    }, ESPERA_DA_BUSCA_MS);
  }

  /**
   * Anexa o arquivo na hora; sendo XML de até 2 MB, lê e preenche o que ainda está vazio. PDF, XML grande demais ou que não é NF-e só anexa
   * (o tamanho acima de 25 MB é recusado ao salvar, sem ler o conteúdo). Só a leitura mais recente vale: trocar de arquivo descarta a anterior,
   * em TODOS os retornos (o texto lido, o cliente ou fornecedor achado, a falha da busca).
   *
   * O preenchimento entra duas vezes: já com o que o XML diz e, se o cliente ou fornecedor dele existe no cadastro, de novo quando a busca
   * responde. Cada vez ele é calculado e APLICADO sobre o formulário de agora (`aplicarPreenchimento`): só os campos que ele preencheu, sem
   * apagar o que a pessoa digitou no meio da espera.
   */
  async function anexar(arquivo: File | null) {
    const leitura = leituras.current.nova();
    const inicio = arquivo ? await lerInicioDoArquivo(arquivo) : null;
    if (!leituras.current.vale(leitura)) return;
    const meta: CamposDaNota["arquivo"] = arquivo ? { nome: arquivo.name, tamanho: arquivo.size, formato: formatoPeloConteudo(inicio!) } : null;
    setLidoDoXml(false);
    setRecusa(null);
    setArquivoNovo(arquivo);
    // Sem arquivo novo na edição, volta o arquivo que a nota já tinha; o modelo, a série e a chave são do arquivo anterior e saem com ele.
    setCampos((atuais) => {
      const novos = { ...atuais, arquivo: meta ?? (original ? original.arquivo : null) };
      delete novos.serie;
      delete novos.chaveDeAcesso;
      if (!tocados.current.has("modelo")) delete novos.modelo;
      return novos;
    });
    if (!arquivo || !meta || meta.formato !== "xml" || !podeLerOXml(meta.tamanho)) return;
    const texto = await arquivo.text();
    if (!leituras.current.vale(leitura)) return;
    const dados = dadosDaNfe(texto);
    if (!dados) return;
    /** Calcula sobre o formulário de agora e aplica; devolve o que ficou (nulo se a leitura já foi superada). */
    const aplicar = (extras: readonly ContraparteDaNota[]): CamposDaNota | null => {
      if (!leituras.current.vale(leitura)) return null;
      const atuais = camposAtuais.current;
      const feito = preencherComANfe(atuais, dados, { contrapartes: [...conhecidasAtuais.current.values(), ...extras], tocados: tocados.current as ReadonlySet<CampoDaNota | "tipo"> });
      const depois = aplicarPreenchimento(atuais, feito, tocados.current as ReadonlySet<CampoDaNota | "tipo">);
      if (depois.tipo !== atuais.tipo) { setOferecidas([]); setLancamentosDaApi([]); }
      setCampos((agora) => aplicarPreenchimento(agora, feito, tocados.current as ReadonlySet<CampoDaNota | "tipo">));
      if (feito.preenchidos.length > 0) setLidoDoXml(true);
      return depois;
    };
    const depois = aplicar([]);
    if (!depois) return;
    // O cliente ou fornecedor do XML só entra se existir no cadastro, com o nome exatamente igual: a API o procura pelo nome.
    const nome = depois.tipo === "entrada" ? dados.destinatario : dados.emitente;
    if (!nome || depois.contraparteId || tocados.current.has("contraparteId")) return;
    const achados = await opcoesDasNotas({ tipo: depois.tipo, busca: nome });
    if (!leituras.current.vale(leitura) || !achados.ok) return;
    aprender(achados.dados.contrapartes);
    const doXml = achados.dados.contrapartes.find((c) => c.nome === nome && c.papel === (depois.tipo === "entrada" ? "cliente" : "fornecedor"));
    if (doXml) aplicar([doXml]);
  }

  async function salvar(evento: FormEvent) {
    evento.preventDefault();
    if (enviando) return;
    setTentou(true);
    setRecusa(null);
    if (Object.keys(errosAgora).length > 0) { focar.current = true; setErros(errosAgora); return; }
    const arquivo = arquivoNovo;
    if (original) {
      const corpo = corpoDaCorrecao(original, campos, motivo, Boolean(arquivo));
      if (!corpo) { setRecusa("Altere algum dado ou troque o arquivo para salvar."); return; }
      setEnviando(true);
      const r = await corrigirNota(original.id, corpo, arquivo);
      if (r.ok) { aoConcluido(avisoDaNotaCorrigida(r.dados)); aoFechar(); return; }
      recusar(r.erro);
      return;
    }
    setEnviando(true);
    const r = await registrarNota(corpoDoRegistro(campos), arquivo);
    if (r.ok) { aoConcluido(avisoDaNotaAdicionada(r.dados)); aoFechar(); return; }
    recusar(r.erro);
  }
  /** A API recusou: o que ela aponta por campo vai para o campo; o resto vira o aviso do formulário. */
  function recusar(erro: { mensagem: string; porCampo: Record<string, string> }) {
    setEnviando(false);
    const { campos: porCampo, geral } = errosDoFormularioDaApi(erro.porCampo);
    const motivoDaApi = erro.porCampo.motivo;
    if (Object.keys(porCampo).length > 0 || motivoDaApi) {
      focar.current = true;
      setErros({ ...errosAgora, ...porCampo, ...(motivoDaApi ? { motivo: motivoDaApi } : {}) });
    }
    setRecusa(geral ?? (Object.keys(porCampo).length > 0 ? null : erro.mensagem));
  }

  const quantosErros = Object.keys(erros).length;
  const valorDiferente = avisoDoValor(campos.valor, escolhido);
  const arquivoAtual = !arquivoNovo && original?.arquivo
    ? { titulo: original.arquivo.nome, apoio: `${original.arquivo.formato === "xml" ? "XML" : "PDF"} · ${tamanhoDoArquivo(original.arquivo.tamanho)} · clique para trocar o arquivo` }
    : undefined;

  return <ModalPadrao titulo={original ? "Editar nota" : "Adicionar nota"} subtitulo={original ? subtituloDaEdicao(original) : SUBTITULO_DE_ADICIONAR} icone={original ? Pencil : FileText}
    larguraDoModal={608} larguraNoMobile={358} aoFechar={aoFechar} saidaAnimada={false} onSubmit={(e) => void salvar(e)} rodapeCheioNoMobile
    rodape={<>
      <button type="button" className={m.texto} onClick={aoFechar}>Cancelar</button>
      <button type="submit" className={m.primario} disabled={enviando}>
        {original ? <Check size={16} strokeWidth={1.4} absoluteStrokeWidth aria-hidden="true" /> : <Plus size={16} strokeWidth={1.4} absoluteStrokeWidth aria-hidden="true" />}
        {original ? (enviando ? "Salvando…" : "Salvar") : <>{enviando ? "Adicionando…" : <><span className={estilos.soDesktop}>Adicionar nota</span><span className={estilos.soCelular}>Adicionar</span></>}</>}
      </button>
    </>}>
    <div ref={conteudo} className={estilos.conteudo}>
      {tentou && quantosErros ? <div className={`${m.aviso} ${m.avisoErro}`} role="alert"><span>{quantosErros === 1 ? "Confira o campo destacado." : `Confira os ${quantosErros} campos destacados.`}</span></div> : null}
      {recusa ? <div className={`${m.aviso} ${m.avisoErro}`} role="alert"><span>{recusa}</span></div> : null}
      {opcoesComFalha ? <div className={m.aviso} role="status"><Info size={16} strokeWidth={1.3} absoluteStrokeWidth aria-hidden="true" /><span>Não foi possível carregar os lançamentos e os clientes.</span></div> : null}
      {buscaComFalha ? <div className={m.aviso} role="status"><Info size={16} strokeWidth={1.3} absoluteStrokeWidth aria-hidden="true" /><span>Não foi possível buscar {entrada ? "o cliente" : "o fornecedor"}.</span><button type="button" className={m.texto} onClick={() => buscarContraparte(ultimaBusca.current)}>Tentar de novo</button></div> : null}

      {original ? null : <div className={estilos.tipos} role="radiogroup" aria-label="Tipo da nota">
        {TIPOS.map(({ valor, titulo, apoio, Icone }) => <button key={valor} type="button" role="radio" aria-checked={campos.tipo === valor} className={estilos.tipo} onClick={() => trocarTipo(valor)}>
          <span className={estilos.tipoIcone} aria-hidden="true"><Icone size={18} strokeWidth={1.3} absoluteStrokeWidth /></span>
          <span className={estilos.tipoTexto}><strong>{titulo}</strong><small>{apoio}</small></span>
          <span className={estilos.radio} aria-hidden="true"><i /></span>
        </button>)}
      </div>}

      <div data-campo="arquivo">
        <AreaDeArquivo arquivo={arquivoNovo} atual={arquivoAtual} aoEscolher={(f) => void anexar(f)} titulo={TEXTO_DO_ARQUIVO_DA_NOTA.titulo} tituloNoCelular={TEXTO_DO_ARQUIVO_DA_NOTA.tituloNoCelular}
          apoio={TEXTO_DO_ARQUIVO_DA_NOTA.apoio} aceita=".pdf,.xml,application/pdf,application/xml,text/xml" rotulo="Arquivo da nota (opcional)" erro={erros.arquivo} desabilitado={enviando} />
      </div>
      {lidoDoXml ? <p className={estilos.lidoDoXml} role="status"><Info size={14} strokeWidth={1.3} absoluteStrokeWidth aria-hidden="true" />Dados lidos do XML; confira antes de salvar.</p> : null}

      <div className={estilos.duplas}>
        <div data-campo="empresa"><CampoDeSelecao id={`${id}-empresa`} rotulo="Empresa" icone={Building2} opcoes={EMPRESAS} valor={campos.empresa} placeholder="Selecione a empresa" erro={erros.empresa ?? null}
          desabilitado={Boolean(original) || enviando} aoMudar={(v) => { if (v !== campos.empresa) digitar("empresa", { empresa: v as CompanyKey, lancamento: "" }); }} /></div>
        <div data-campo="contraparteId"><CampoDeContraparte id={`${id}-contraparte`} papel={papel} valor={campos.contraparteId} nomeDoValor={conhecidas.get(campos.contraparteId)?.nome ?? ""} opcoes={opcoesDeContraparte}
          buscando={buscandoContraparte} minimoDaBusca={entrada ? 2 : 0} erro={erros.contraparteId} desabilitado={enviando} aoBuscar={buscarContraparte}
          aoEscolher={(v) => { if (v !== campos.contraparteId) digitar("contraparteId", { contraparteId: v, lancamento: "" }); }} /></div>
      </div>

      <div data-campo="lancamento"><CampoDeSelecao id={`${id}-lancamento`} rotulo="Lançamento" icone={Banknote} opcoes={opcoesDeLancamento} valor={campos.empresa ? campos.lancamento || SEM_VINCULO : ""}
        placeholder="Escolha a empresa primeiro" erro={erros.lancamento ?? null} desabilitado={!campos.empresa || enviando} aoMudar={escolherLancamento} /></div>

      <div className={estilos.duplas}>
        <div data-campo="numero"><CampoDeTexto id={`${id}-numero`} rotulo="Número da nota" icone={Hash} inputMode="numeric" maxLength={14} autoComplete="off" placeholder="Ex.: 1287" disabled={enviando}
          value={campos.numero} erro={erros.numero ?? null} onChange={(e) => digitar("numero", { numero: e.target.value })} /></div>
        <CampoDeSelecao id={`${id}-modelo`} rotulo="Modelo" icone={FileText} opcoes={MODELOS} valor={modeloAgora} desabilitado={enviando}
          aoMudar={(v) => digitar("modelo", { modelo: v as NonNullable<CamposDaNota["modelo"]> })} />
      </div>

      <div className={estilos.duplas}>
        <div data-campo="emitidaEm" className={m.campo}>
          <label htmlFor={`${id}-emitida`}>Emitida em</label>
          <div className={m.caixa} data-erro={erros.emitidaEm ? "true" : undefined}>
            <span className={m.caixaIcone} aria-hidden="true"><Calendar size={20} strokeWidth={1.3} absoluteStrokeWidth /></span>
            <CampoDeData id={`${id}-emitida`} rotulo="Emitida em" valor={campos.emitidaEm} max={hoje} entregaForaDoLimite desabilitado={enviando} aoMudar={(dia) => digitar("emitidaEm", { emitidaEm: dia })} semCaixa classeDaEntrada={m.entrada} mostrarErro={false} />
          </div>
          {erros.emitidaEm ? <span className={m.erro} role="alert">{erros.emitidaEm}</span> : null}
        </div>
        <div data-campo="valor" className={estilos.valor}>
          <CampoDeValor id={`${id}-valor`} rotulo="Valor da nota" valor={valorNoCampo(campos.valor)} erro={erros.valor} desabilitado={enviando} aoMudar={(texto) => digitar("valor", { valor: valorDoCampo(texto) })} />
          {valorDiferente && escolhido ? <p className={estilos.dica} role="status">Difere do lançamento ({valorEmReais(escolhido.valor)}). Pode salvar assim.</p> : null}
        </div>
      </div>

      {original ? <div data-campo="motivo"><CampoDeTexto id={`${id}-motivo`} rotulo="Motivo da correção" icone={MessageSquare} maxLength={MOTIVO_DO_CANCELAMENTO_MAX} autoComplete="off" placeholder="Ex.: valor digitado errado" disabled={enviando}
        value={motivo} erro={erros.motivo ?? null} onChange={(e) => setMotivo(e.target.value)} /></div> : null}
    </div>
  </ModalPadrao>;
}
