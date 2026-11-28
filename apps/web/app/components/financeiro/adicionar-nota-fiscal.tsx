"use client";

import { dadosDaNfe, podeLerOXml, sequenciaDeLeituras, type CompanyKey, type NotaFiscalDetalhada } from "@plugga/shared";
import { ArrowDownLeft, ArrowUpRight, Building2, Check, FileCode2, FileText, Info, Link2, Pencil, Plus, Truck, UploadIcon, UserRound, XIcon } from "lucide-react";
import { useCallback, useEffect, useId, useMemo, useRef, useState, type DragEvent, type FormEvent } from "react";

import { tamanhoDoArquivo, valorEmReais } from "../../lib/compras";
import {
  avisoDoValor,
  corpoDaCorrecao,
  corpoDoRegistro,
  errosDoFormularioDaApi,
  formatoPeloConteudo,
  lerInicioDoArquivo,
  lancamentoParaNotaDaApi,
  ofertaDaBusca,
  ORDEM_DOS_CAMPOS,
  ROTULO_DA_EMPRESA_NA_NOTA,
  validarCampos,
  type CamposDaNota,
  type CampoDaNota,
  type ContraparteDaNota,
  type LancamentoParaNota,
  type NotaFiscal,
  type TipoDaNota,
} from "../../lib/notas-fiscais";
import { camposDaNota, MOTIVO_DO_CANCELAMENTO_MAX, problemaDoMotivo } from "../../lib/notas-fiscais-acoes";
import { corrigirNota, opcoesDasNotas, registrarNota } from "../../lib/notas-fiscais-api";
import { aplicarPreenchimento, preencherComANfe } from "../../lib/notas-fiscais-xml";
import { PontoDaEmpresa } from "../suprimentos/empresa";
import { CampoDeMenu } from "../suprimentos/menu-com-busca";
import { Alert, Button, CurrencyField, DatePicker, Dialog, TextareaField, TextField } from "../ui";
import styles from "./notas-fiscais.module.css";
import { SeletorEmCartoes, type OpcaoEmCartao } from "./seletor-em-cartoes";

const SEM_VINCULO = "__sem";
const ESPERA_DA_BUSCA_MS = 250;
const TIPOS: readonly OpcaoEmCartao<TipoDaNota>[] = [
  { value: "entrada", titulo: "Entrada", descricao: "Emitida pela empresa para um cliente", icone: <ArrowDownLeft size={16} /> },
  { value: "saida", titulo: "Saída", descricao: "Recebida de um fornecedor", icone: <ArrowUpRight size={16} />, cor: "vermelha" },
];
type Tocado = CampoDaNota | "tipo";

/**
 * "Adicionar nota fiscal" e "Editar nota fiscal" (PLU-361): o registro de uma nota já emitida. O arquivo vem primeiro:
 * soltar o XML de uma NF-e preenche os campos vazios (lib/notas-fiscais-xml.ts), no navegador; o PDF só é anexado.
 * O cliente ou fornecedor e os lançamentos vêm da API (a busca do cliente é no servidor: o cadastro é grande demais para
 * um menu inteiro). Salvar manda a nota e o arquivo numa requisição só; o que a API recusar volta no campo certo.
 * Na edição, a API pede o motivo da correção e guarda o antes e o depois no histórico.
 */
export function AdicionarNotaFiscal({ hoje, tipoInicial, empresaInicial, nota: emEdicao, aoCancelar, aoSalvar }: {
  hoje: string;
  tipoInicial: TipoDaNota;
  empresaInicial: CompanyKey | "";
  /** Em modo edição, a nota aberta: o modal vira "Editar nota fiscal", já preenchido; sem ela, é o cadastro. */
  nota?: NotaFiscal | null;
  aoCancelar: () => void;
  aoSalvar: (nota: NotaFiscalDetalhada) => void;
}) {
  const [campos, setCampos] = useState<CamposDaNota>(() => (emEdicao ? camposDaNota(emEdicao) : { tipo: tipoInicial, empresa: empresaInicial, numero: "", emitidaEm: hoje, valor: "", contraparteId: "", lancamento: "", arquivo: null }));
  const [arquivoNovo, setArquivoNovo] = useState<File | null>(null);
  const [motivo, setMotivo] = useState("");
  const [erros, setErros] = useState<Partial<Record<CampoDaNota | "motivo", string>>>({});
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
  const tocados = useRef(new Set<Tocado>(emEdicao ? ["tipo", "empresa", "emitidaEm"] : []));
  const camposAtuais = useRef(campos);
  camposAtuais.current = campos;
  const conhecidasAtuais = useRef(conhecidas);
  conhecidasAtuais.current = conhecidas;
  const formRef = useRef<HTMLFormElement>(null);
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

  // Na edição, o lançamento da própria nota não conta como "já tem nota".
  const lancamentos = useMemo(() => lancamentosDaApi.map((l) => (emEdicao?.lancamento?.id === l.id ? { ...l, notaNumero: null } : l)), [lancamentosDaApi, emEdicao]);
  const escolhido = campos.lancamento ? lancamentos.find((l) => l.id === campos.lancamento) ?? null : null;
  const original = emEdicao ?? null;
  const validar = (c: CamposDaNota) => validarCampos(c, { hoje, lancamento: escolhido });
  const motivoAgora = original ? problemaDoMotivo(motivo, "correção") : null;
  // Depois da primeira tentativa, os erros acompanham a digitação.
  const errosAgora: Partial<Record<CampoDaNota | "motivo", string>> = { ...validar(campos), ...(motivoAgora ? { motivo: motivoAgora } : {}) };
  const chaveDosErros = JSON.stringify(errosAgora);
  useEffect(() => { if (tentou) setErros(JSON.parse(chaveDosErros) as typeof errosAgora); }, [chaveDosErros, tentou]);
  useEffect(() => {
    if (!focar.current) return;
    focar.current = false;
    const primeiro = [...ORDEM_DOS_CAMPOS, "motivo" as const].find((c) => erros[c]);
    const alvo = primeiro ? formRef.current?.querySelector<HTMLElement>(`[data-campo="${primeiro}"] :is(input:not([hidden]), textarea, button, [tabindex])`) : null;
    alvo?.focus(); alvo?.scrollIntoView({ block: "center" });
  }, [erros]);

  const entrada = campos.tipo === "entrada";
  const papel = entrada ? "cliente" : "fornecedor";
  const idsDoMenu = new Set([...oferecidas, ...(campos.contraparteId ? [campos.contraparteId] : [])]);
  const opcoesDeContraparte = [...idsDoMenu].flatMap((id) => { const c = conhecidas.get(id); return c && c.papel === papel ? [c] : []; })
    .sort((a, b) => a.nome.localeCompare(b.nome, "pt-BR")).map((c) => ({ value: c.id, label: c.nome, icon: entrada ? <UserRound /> : <Truck /> }));
  const opcoesDeLancamento = [
    { value: SEM_VINCULO, label: "Sem vínculo", icon: <Link2 /> },
    ...lancamentos.map((l) => ({
      value: l.id, label: `${l.codigo} · ${l.descricao}`, icon: <Link2 />, aside: valorEmReais(l.valor) ?? undefined,
      description: l.notaNumero ? `Já tem a nota nº ${l.notaNumero}` : `${(l.contraparteId && conhecidas.get(l.contraparteId)?.nome) || ""} · ${l.situacao}`,
      ...(l.notaNumero ? { disabled: true } : {}),
    })),
  ];
  const empresas = (["plugga", "waze"] as const).map((v) => ({ value: v, label: ROTULO_DA_EMPRESA_NA_NOTA[v], icon: <PontoDaEmpresa empresa={v} /> }));

  function trocarTipo(tipo: TipoDaNota) {
    if (tipo === campos.tipo) return;
    setOferecidas([]);
    setLancamentosDaApi([]);
    digitar("tipo", { tipo, contraparteId: "", lancamento: "" });
  }
  function escolherLancamento(id: string) {
    tocados.current.add("lancamento");
    if (id === SEM_VINCULO) { mudar({ lancamento: "" }); return; }
    const l = lancamentos.find((x) => x.id === id);
    // Escolher o lançamento completa o cliente (ou fornecedor) e o valor, se ainda vazios.
    mudar({ lancamento: id, ...(l?.contraparteId && !campos.contraparteId && conhecidas.has(l.contraparteId) ? { contraparteId: l.contraparteId } : {}), ...(l && !campos.valor ? { valor: l.valor } : {}) });
  }
  /** A busca do cliente ou fornecedor é no servidor; espera a pessoa parar de digitar e descarta a resposta de uma busca que já passou. */
  function buscarContraparte(texto: string) {
    if (espera.current) clearTimeout(espera.current);
    const busca = ++buscas.current;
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
   * Anexa o arquivo na hora; sendo XML de até 2 MB, lê e preenche o que ainda está vazio. PDF,
   * XML grande demais ou que não é NF-e só anexa (o tamanho acima de 25 MB é recusado ao salvar,
   * sem ler o conteúdo). Só a leitura mais recente vale: trocar de arquivo descarta a anterior,
   * em TODOS os retornos (o texto lido, o cliente ou fornecedor achado, a falha da busca).
   *
   * O preenchimento entra duas vezes: já com o que o XML diz e, se o cliente ou fornecedor dele existe no cadastro, de novo quando a
   * busca responde. Cada vez ele é calculado e APLICADO sobre o formulário de agora (`aplicarPreenchimento`): só os campos que ele
   * preencheu, sem apagar o que a pessoa digitou no meio da espera.
   */
  async function anexar(arquivo: CamposDaNota["arquivo"], conteudo: File | null, leitura: number) {
    setLidoDoXml(false);
    setRecusa(null);
    setArquivoNovo(arquivo ? conteudo : null);
    // Sem arquivo novo na edição, volta o arquivo que a nota já tinha; o modelo, a série e a chave são do arquivo anterior e saem com ele.
    setCampos((atuais) => {
      const novos = { ...atuais, arquivo: arquivo ?? (original ? original.arquivo : null) };
      delete novos.modelo;
      delete novos.serie;
      delete novos.chaveDeAcesso;
      return novos;
    });
    if (!arquivo || !conteudo || arquivo.formato !== "xml" || !podeLerOXml(arquivo.tamanho)) return;
    const texto = await conteudo.text();
    if (!leituras.current.vale(leitura)) return;
    const dados = dadosDaNfe(texto);
    if (!dados) return;
    /** Calcula sobre o formulário de agora e aplica; devolve o que ficou (nulo se a leitura já foi superada). */
    const aplicar = (extras: readonly ContraparteDaNota[]): CamposDaNota | null => {
      if (!leituras.current.vale(leitura)) return null;
      const atuais = camposAtuais.current;
      const feito = preencherComANfe(atuais, dados, { contrapartes: [...conhecidasAtuais.current.values(), ...extras], tocados: tocados.current });
      const depois = aplicarPreenchimento(atuais, feito, tocados.current);
      if (depois.tipo !== atuais.tipo) { setOferecidas([]); setLancamentosDaApi([]); }
      setCampos((agora) => aplicarPreenchimento(agora, feito, tocados.current));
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
      if (r.ok) { aoSalvar(r.dados); return; }
      recusar(r.erro);
      return;
    }
    setEnviando(true);
    const r = await registrarNota(corpoDoRegistro(campos), arquivo);
    if (r.ok) { aoSalvar(r.dados); return; }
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
  return <Dialog title={original ? "Editar nota fiscal" : "Adicionar nota fiscal"} icon={original ? <Pencil size={20} /> : <FileText size={20} />} onClose={aoCancelar}
    description={original ? `Altere os dados da nota nº ${original.numero}. O que já está preenchido fica como está.` : "Registro manual de uma nota já emitida, com o PDF ou o XML."}
    footer={<Button type="submit" form="form-nota-fiscal" loading={enviando} icon={original ? <Check size={16} /> : <Plus size={16} />}>{original ? "Salvar alterações" : "Adicionar nota"}</Button>}>
    <form ref={formRef} id="form-nota-fiscal" className="ui-dialog-form" onSubmit={(e) => void salvar(e)} noValidate>
      {tentou && quantosErros ? <Alert tone="danger" title={quantosErros === 1 ? "Confira o campo destacado." : `Confira os ${quantosErros} campos destacados.`} /> : null}
      {recusa ? <Alert tone="danger" title={recusa} /> : null}
      {opcoesComFalha ? <Alert tone="warning" title="Não foi possível carregar os lançamentos e os clientes." /> : null}
      {buscaComFalha ? <Alert tone="warning" title={`Não foi possível buscar ${entrada ? "o cliente" : "o fornecedor"}. Tente de novo.`} /> : null}

      <section className="ui-dialog-section">
        {original ? null : <SeletorEmCartoes legenda="Tipo da nota" nome="tipo-da-nota" valor={campos.tipo} aoMudar={trocarTipo} opcoes={TIPOS} />}
        <div data-campo="arquivo"><ArquivoDaNotaCampo valor={campos.arquivo} erro={erros.arquivo} trocavel={Boolean(original?.arquivo) && !arquivoNovo} iniciar={() => leituras.current.nova()} vale={(n) => leituras.current.vale(n)}
          aoMudar={(arquivo, conteudo, leitura) => void anexar(arquivo, conteudo, leitura)} /></div>
        {lidoDoXml ? <p className={styles.lidoDoXml} role="status"><Info size={14} aria-hidden="true" />Dados lidos do XML; confira antes de salvar.</p> : null}

        <div className="ui-dialog-grid">
          <div data-campo="empresa">
            <CampoDeMenu label="Empresa" required options={empresas} value={campos.empresa || undefined} icon={<Building2 />} placeholder="Selecione a empresa" error={erros.empresa}
              disabled={Boolean(original)} onChange={(v) => { if (v !== campos.empresa) digitar("empresa", { empresa: v as CompanyKey, lancamento: "" }); }} />
          </div>
          <div data-campo="lancamento"><CampoDeMenu label="Lançamento vinculado" options={opcoesDeLancamento} value={campos.empresa ? campos.lancamento || SEM_VINCULO : undefined} icon={<Link2 />} placeholder="Escolha a empresa primeiro"
            disabled={!campos.empresa} error={erros.lancamento} sempreComBusca dicaDaBusca="Buscar código ou descrição…"
            onChange={escolherLancamento} /></div>
        </div>
        <div className="ui-dialog-grid">
          <div data-campo="contraparteId"><CampoDeMenu label={entrada ? "Cliente" : "Fornecedor"} required options={opcoesDeContraparte} value={campos.contraparteId || undefined}
            icon={entrada ? <UserRound /> : <Truck />} placeholder={entrada ? "Selecione o cliente" : "Selecione o fornecedor"} sempreComBusca
            dicaDaBusca={entrada ? "Digite o nome do cliente…" : "Buscar fornecedor…"} error={erros.contraparteId} aoBuscar={buscarContraparte} buscando={buscandoContraparte}
            onChange={(v) => { if (v !== campos.contraparteId) digitar("contraparteId", { contraparteId: v, lancamento: "" }); }} /></div>
          <div data-campo="numero"><TextField label="Número" required inputMode="numeric" maxLength={14} placeholder="Ex.: 1287" value={campos.numero}
            onChange={(e) => digitar("numero", { numero: e.target.value })} error={erros.numero} /></div>
          <div data-campo="emitidaEm" className={styles.semAjuda}><DatePicker label="Data de emissão" required max={hoje} value={campos.emitidaEm} onChange={(v) => digitar("emitidaEm", { emitidaEm: v })} error={erros.emitidaEm} hint="" /></div>
          <div data-campo="valor"><CurrencyField label="Valor" required mascaraDeCentavos value={campos.valor} onValueChange={(v) => digitar("valor", { valor: v })} error={erros.valor}
            hint={avisoDoValor(campos.valor, escolhido) ? `Difere do lançamento (${valorEmReais(escolhido!.valor)}). Pode salvar assim.` : undefined} /></div>
        </div>
        {original ? <div data-campo="motivo"><TextareaField label="Motivo da correção" required maxLength={MOTIVO_DO_CANCELAMENTO_MAX} value={motivo} error={erros.motivo}
          onChange={(e) => setMotivo(e.target.value)} placeholder="Ex.: valor digitado errado" /></div> : null}
      </section>
    </form>
  </Dialog>;
}

/** Um arquivo só, PDF ou XML: o formato sai dos primeiros bytes, não do nome. */
function ArquivoDaNotaCampo({ valor, erro, trocavel, iniciar, vale, aoMudar }: {
  valor: CamposDaNota["arquivo"]; erro: string | undefined;
  /** Na edição, o arquivo que a nota já tem não se remove: troca-se por outro. */
  trocavel: boolean;
  /** Abre uma leitura nova (a anterior fica obsoleta); `vale` diz se ela ainda é a mais recente. */
  iniciar: () => number; vale: (leitura: number) => boolean;
  aoMudar: (arquivo: CamposDaNota["arquivo"], conteudo: File | null, leitura: number) => void;
}) {
  const id = useId();
  const input = useRef<HTMLInputElement>(null);
  const [arrastando, setArrastando] = useState(false);
  async function escolher(arquivo: File | undefined) {
    if (!arquivo) return;
    const leitura = iniciar();
    const inicio = await lerInicioDoArquivo(arquivo);
    if (!vale(leitura)) return;
    aoMudar({ nome: arquivo.name, tamanho: arquivo.size, formato: formatoPeloConteudo(inicio) }, arquivo, leitura);
  }
  const soltar = (e: DragEvent) => { e.preventDefault(); setArrastando(false); void escolher(e.dataTransfer.files[0]); };
  return <div className="ui-field">
    <label htmlFor={id}>Arquivo da nota</label>
    <input ref={input} id={id} hidden type="file" accept=".pdf,.xml,application/pdf,application/xml,text/xml"
      onChange={(e) => { void escolher(e.target.files?.[0]); e.target.value = ""; }} />
    {valor ? <ul className={`ui-file-list ${styles.arquivoEscolhido}`}>
      <li data-invalido={Boolean(erro) || undefined}>
        {valor.formato === "xml" ? <FileCode2 size={18} aria-hidden="true" /> : <FileText size={18} aria-hidden="true" />}
        <span><strong>{valor.nome}</strong><small>{valor.formato ? (valor.formato === "xml" ? "XML" : "PDF") : "Formato não reconhecido"} · {tamanhoDoArquivo(valor.tamanho)}</small></span>
        {trocavel
          ? <Button size="sm" variant="secondary" icon={<UploadIcon />} onClick={() => input.current?.click()}>Trocar</Button>
          : <Button icon={<XIcon />} iconOnly size="sm" variant="secondary" aria-label={`Remover ${valor.nome}`} onClick={() => aoMudar(null, null, iniciar())} />}
      </li>
    </ul> : <div className={`ui-file-dropzone ${styles.soltar}`} data-dragging={arrastando || undefined}
      onDragOver={(e) => { e.preventDefault(); e.dataTransfer.dropEffect = "copy"; }}
      onDragEnter={(e) => { e.preventDefault(); setArrastando(true); }}
      onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setArrastando(false); }}
      onDrop={soltar}>
      <UploadIcon size={22} aria-hidden="true" />
      <p>Arraste o PDF (DANFE) ou o XML da nota</p>
      <Button variant="secondary" size="sm" icon={<UploadIcon />} onClick={() => input.current?.click()} aria-describedby={erro ? `${id}-ajuda` : undefined}>Selecionar arquivo</Button>
    </div>}
    {erro ? <p id={`${id}-ajuda`} className="ui-field-error" role="alert">Erro: {erro}</p> : null}
  </div>;
}
