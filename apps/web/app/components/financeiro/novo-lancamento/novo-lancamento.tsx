"use client";

import * as PopoverPrimitive from "@radix-ui/react-popover";
import { Trigger } from "@radix-ui/react-select";
import { formasDoLancamento, type ClientesDoFinanceiroResposta, type CompanyKey, type Lancamento, type OpcoesDoFinanceiro } from "@plugga/shared";
import { ArrowDown, ArrowUp, Banknote, Briefcase, Building2, Calendar, Check, ChevronDown, Pencil, CreditCard, FileText, FolderOpen, IdCard, MessageSquare, Plus, Tag, Upload, User, X, Zap } from "lucide-react";
import { useEffect, useId, useRef, useState, type DragEvent, type FormEvent } from "react";

import { cobrancaExistente, competenciasParaEscolher, categoriasDaEntrada, descricaoSugerida } from "../../../lib/cobranca-manual";
import { enviar, lerErro } from "../../../lib/clientes";
import { hojeEmManaus, ROTULO_DA_EMPRESA } from "../../../lib/compras";
import { corpoDaEdicaoDoLancamento, camposParaEdicao, permissoesDaEdicao, valorMudou } from "../../../lib/edicao-do-lancamento";
import { categoriasDaSaida, contasDaEmpresa, motivoDoProjetoEmLeitura, problemaDoAnexo, projetosDaEmpresa, ROTULO_DA_FORMA } from "../../../lib/ficha-do-lancamento";
import {
  competenciaPorExtenso,
  corpoDoNovoLancamento,
  novoLancamentoVazio,
  ROTULO_DO_BOTAO,
  semDependenciasDaEmpresa,
  MOTIVO_DO_PAGO_INDISPONIVEL,
  statusDisponivel,
  STATUS_DO_NOVO_LANCAMENTO,
  SUBTITULO_DO_TIPO,
  type CamposDoNovoLancamento,
  type PermissaoDoNovoLancamento,
  type StatusDoNovoLancamento,
  type TipoDoNovoLancamento,
} from "../../../lib/novo-lancamento";
import { CampoDeSelecao, CampoDeTexto, estilosDoModal as m, ModalPadrao } from "../../clientes/base/modal-padrao";
import { CampoDeData } from "../../ui/campo-de-data";
import { maskCurrencyTyping } from "../../ui/currency-value";
import { Select, SelectContent, SelectItem } from "../../ui/shadcn/select";
import styles from "./novo-lancamento.module.css";

type Cliente = ClientesDoFinanceiroResposta["itens"][number];
const SEM_CENTRO = "sem-centro";

const SELO: Record<StatusDoNovoLancamento, string> = { pendente: styles.seloPendente!, pago: styles.seloPago! };

function Selo({ status }: { status: StatusDoNovoLancamento }) {
  const rotulo = STATUS_DO_NOVO_LANCAMENTO.find((s) => s.value === status)!.label;
  return <span className={`${styles.selo} ${SELO[status]}`}><i aria-hidden="true" />{rotulo}</span>;
}

/** O container dos menus: eles abrem dentro do `<dialog>`, senão ficam atrás dele. */
function useDialogo() {
  const [dialogo, setDialogo] = useState<HTMLElement | null>(null);
  return [dialogo, (elemento: HTMLElement | null) => setDialogo(elemento?.closest("dialog") ?? null)] as const;
}

/** Cliente: busca no cadastro do CRM (2+ letras); escolhido, o nome fica no campo e digitar de novo troca. */
function CampoDeCliente({ id, cliente, aoEscolher, erro }: { id: string; cliente: Cliente | null; aoEscolher: (c: Cliente | null) => void; erro?: string | undefined }) {
  const [busca, setBusca] = useState("");
  const [achados, setAchados] = useState<Cliente[] | null>(null);
  const [aberto, setAberto] = useState(false);
  const [dialogo, ref] = useDialogo();
  useEffect(() => {
    if (cliente || busca.trim().length < 2) { setAchados(null); return; }
    const controle = new AbortController();
    const espera = setTimeout(async () => {
      const r = await enviar<ClientesDoFinanceiroResposta>(`/api/financeiro/clientes?${new URLSearchParams({ busca: busca.trim() })}`, "GET", undefined, controle.signal);
      if (r.ok) setAchados(r.dados.itens);
    }, 250);
    return () => { clearTimeout(espera); controle.abort(); };
  }, [busca, cliente]);
  const mostra = aberto && !cliente && achados !== null;
  return <div ref={ref} className={m.campo}>
    <label htmlFor={id}>Cliente</label>
    <PopoverPrimitive.Root open={mostra}>
      <PopoverPrimitive.Anchor asChild>
        <div className={m.caixa} data-erro={erro ? "true" : undefined}>
          <span className={m.caixaIcone} aria-hidden="true"><IdCard size={20} strokeWidth={1.3} absoluteStrokeWidth /></span>
          <input id={id} className={m.entrada} type="text" autoComplete="off" role="combobox" aria-expanded={mostra} aria-autocomplete="list" placeholder="Buscar cliente"
            value={cliente ? cliente.nome : busca} aria-invalid={erro ? true : undefined}
            onFocus={() => setAberto(true)} onBlur={() => setAberto(false)}
            onChange={(e) => { if (cliente) aoEscolher(null); setBusca(e.target.value); setAberto(true); }} />
          {cliente ? <button type="button" className={styles.limpar} aria-label="Trocar o cliente" onClick={() => { aoEscolher(null); setBusca(""); }}><X size={14} strokeWidth={1.3} absoluteStrokeWidth aria-hidden="true" /></button> : null}
        </div>
      </PopoverPrimitive.Anchor>
      <PopoverPrimitive.Portal container={dialogo}>
        <PopoverPrimitive.Content className={styles.painel} align="start" sideOffset={6} collisionPadding={8} onOpenAutoFocus={(e) => e.preventDefault()} onCloseAutoFocus={(e) => e.preventDefault()} aria-label="Clientes encontrados">
          {achados?.length ? <ul>{achados.map((c) => <li key={c.id}>
            <button type="button" onMouseDown={(e) => e.preventDefault()} onClick={() => { aoEscolher(c); setBusca(""); setAberto(false); }}>
              <strong>{c.nome}</strong>{c.ucs.length ? <small>{c.ucs.length === 1 ? "1 UC" : `${c.ucs.length} UCs`}</small> : null}
            </button></li>)}</ul> : <p className={styles.vazioDoPainel}>Nenhum cliente com esse nome.</p>}
        </PopoverPrimitive.Content>
      </PopoverPrimitive.Portal>
    </PopoverPrimitive.Root>
    {erro ? <span className={m.erro} role="alert">{erro}</span> : null}
  </div>;
}

/** Unidades consumidoras do cliente: várias, com a contagem no campo. */
function CampoDeUcs({ id, cliente, escolhidas, aoMudar }: { id: string; cliente: Cliente | null; escolhidas: string[]; aoMudar: (ids: string[]) => void }) {
  const [dialogo, ref] = useDialogo();
  const [aberto, setAberto] = useState(false);
  const total = cliente?.ucs.length ?? 0;
  const texto = !cliente ? "Escolha o cliente" : total === 0 ? "Sem unidades" : escolhidas.length === 0 ? "Nenhuma selecionada" : escolhidas.length === 1 ? "1 selecionada" : `${escolhidas.length} selecionadas`;
  return <div ref={ref} className={m.campo}>
    <label htmlFor={id}>Unidades consumidoras</label>
    <PopoverPrimitive.Root open={aberto && total > 0} onOpenChange={setAberto}>
      <PopoverPrimitive.Trigger asChild>
        <button id={id} type="button" className={`${m.caixa} ${m.caixaSelecao}`} disabled={total === 0} aria-haspopup="listbox">
          <span className={m.caixaIcone} aria-hidden="true"><Zap size={20} strokeWidth={1.3} absoluteStrokeWidth /></span>
          <span className={`${m.valor} ${escolhidas.length ? "" : m.valorVazio}`}>{texto}</span>
          <ChevronDown size={20} strokeWidth={1.3} absoluteStrokeWidth className={m.seta} aria-hidden="true" />
        </button>
      </PopoverPrimitive.Trigger>
      <PopoverPrimitive.Portal container={dialogo}>
        <PopoverPrimitive.Content className={styles.painel} align="start" sideOffset={6} collisionPadding={8} aria-label="Unidades consumidoras">
          <ul>{cliente?.ucs.map((uc) => {
            const marcada = escolhidas.includes(uc.id);
            return <li key={uc.id}><label className={styles.uc}>
              <input type="checkbox" checked={marcada} onChange={() => aoMudar(marcada ? escolhidas.filter((x) => x !== uc.id) : [...escolhidas, uc.id])} />
              <span className={styles.ucMarca} aria-hidden="true"><Check size={12} strokeWidth={2} /></span>{uc.codigo}
            </label></li>;
          })}</ul>
        </PopoverPrimitive.Content>
      </PopoverPrimitive.Portal>
    </PopoverPrimitive.Root>
  </div>;
}

/** A área de soltar o comprovante (PDF, JPG ou PNG até 25 MB); escolhido, mostra o nome e deixa tirar. */
function AreaDoComprovante({ arquivo, aoEscolher, erro, obrigatorio }: { arquivo: File | null; aoEscolher: (f: File | null) => void; erro?: string | undefined; obrigatorio: boolean }) {
  const entrada = useRef<HTMLInputElement>(null);
  const [sobre, setSobre] = useState(false);
  const idDoErro = useId();
  const soltar = (e: DragEvent) => { e.preventDefault(); setSobre(false); const f = e.dataTransfer.files[0]; if (f) aoEscolher(f); };
  return <div className={styles.comprovante}>
    <input ref={entrada} type="file" hidden accept="application/pdf,image/jpeg,image/png" aria-label={obrigatorio ? "Comprovante (obrigatório)" : "Comprovante"} onChange={(e) => { const f = e.target.files?.[0]; if (f) aoEscolher(f); e.target.value = ""; }} />
    <div className={styles.area} data-sobre={sobre ? "true" : undefined} data-erro={erro ? "true" : undefined}
      onDragOver={(e) => { e.preventDefault(); e.dataTransfer.dropEffect = "copy"; }} onDragEnter={(e) => { e.preventDefault(); setSobre(true); }}
      onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setSobre(false); }} onDrop={soltar}>
      <button type="button" className={styles.areaBotao} onClick={() => entrada.current?.click()} aria-describedby={erro ? idDoErro : undefined}>
        <span className={styles.areaIcone} aria-hidden="true"><Upload size={18} strokeWidth={1.5} absoluteStrokeWidth /></span>
        <span className={styles.areaTexto}>
          <strong><span className={styles.soDesktop}>{arquivo ? arquivo.name : "Arraste o comprovante ou clique para escolher"}</span><span className={styles.soMobile}>{arquivo ? arquivo.name : "Arraste ou escolha o comprovante"}</span></strong>
          <small>{arquivo ? "Clique para trocar o arquivo" : "PDF, JPG ou PNG até 25 MB"}</small>
        </span>
      </button>
      {arquivo ? <button type="button" className={styles.areaTirar} aria-label="Tirar o comprovante" onClick={() => aoEscolher(null)}><X size={16} strokeWidth={1.3} absoluteStrokeWidth aria-hidden="true" /></button> : null}
    </div>
    {erro ? <span id={idDoErro} className={m.erro} role="alert">{erro}</span> : null}
  </div>;
}

/**
 * Novo lançamento (Figma 01B a 01D): despesa ou receita na mesma janela. Cria pela API de cada tipo (conta a pagar ou
 * cobrança), com o responsável, e envia o comprovante, se houver, como anexo do lançamento criado.
 */
export function NovoLancamento({ opcoes, usuario, permissao = { gerente: false, recebe: false }, podeDespesa = true, podeReceita = true, aoCancelar, aoCriar, aoAbrirExistente, edicao, clienteInicial }: {
  opcoes: OpcoesDoFinanceiro;
  usuario: { id: string; nome: string };
  /** O que a pessoa pode no "Pago"; a API confere de novo. Só na criação. */
  permissao?: PermissaoDoNovoLancamento;
  /** Quais tipos a pessoa cria (Contas a pagar e Contas a receber). Só na criação. */
  podeDespesa?: boolean;
  podeReceita?: boolean;
  aoCancelar: () => void;
  /** Só na criação. */
  aoCriar?: (lancamento: Lancamento) => void;
  aoAbrirExistente?: (id: string) => void;
  /** Receita já com o cliente escolhido (a ficha do cliente no CRM): abre em Receita, com as UCs dele marcadas. Só na criação. */
  clienteInicial?: Cliente | null;
  /**
   * Edição (a janela "Editar lançamento"): a mesma janela, já preenchida com o lançamento. Não muda o tipo, a empresa, o cliente nem a
   * competência; o valor só muda pela correção, com motivo. `somenteValor` é o "Corrigir valor" da despesa paga.
   */
  edicao?: {
    lancamento: Lancamento;
    gerente?: boolean | undefined;
    somenteValor?: boolean | undefined;
    aoSalvo: (lancamento: Lancamento) => void;
    aoGravouParte?: ((lancamento: Lancamento) => void) | undefined;
  };
}) {
  const hoje = hojeEmManaus();
  const id = useId();
  const [campos, setCampos] = useState<CamposDoNovoLancamento>(() => (edicao ? camposParaEdicao(edicao.lancamento) : { ...novoLancamentoVazio(hoje, usuario.id), tipo: podeDespesa && !clienteInicial ? "saida" : "entrada", ...(clienteInicial ? { clientId: clienteInicial.id, ucIds: clienteInicial.ucs.map((u) => u.id) } : {}) }));
  // Na edição, o lançamento como está no servidor agora (muda quando uma parte do salvamento já gravou).
  const [base, setBase] = useState<Lancamento | null>(edicao?.lancamento ?? null);
  const [motivoDaCorrecao, setMotivoDaCorrecao] = useState("");
  const [cliente, setCliente] = useState<Cliente | null>(clienteInicial ?? null);
  const [arquivo, setArquivo] = useState<File | null>(null);
  const [descricaoTocada, setDescricaoTocada] = useState(Boolean(edicao));
  const [erros, setErros] = useState<Record<string, string>>({});
  const [mensagem, setMensagem] = useState<string | null>(null);
  const [repetida, setRepetida] = useState<{ id: string; codigo: string } | null>(null);
  const [enviando, setEnviando] = useState(false);
  const [dialogo, refDoStatus] = useDialogo();
  const mudar = (parcial: Partial<CamposDoNovoLancamento>) => {
    setCampos((c) => ({ ...c, ...parcial }));
    setErros((e) => { const resto = { ...e }; for (const k of Object.keys(parcial)) delete resto[k]; return resto; });
  };

  const despesa = campos.tipo === "saida";
  const empresas = (["plugga", "waze"] as const).map((v) => ({ value: v, label: ROTULO_DA_EMPRESA[v], icone: Building2 }));
  const categoriaAtual = base?.categoria ?? null;
  const categoriasDaLista = despesa ? categoriasDaSaida(opcoes, campos.empresa, categoriaAtual?.id) : categoriasDaEntrada(opcoes, campos.empresa);
  // Na edição a categoria atual fica na lista mesmo inativa: o menu não pode escondê-la.
  const categorias = (categoriaAtual && !categoriasDaLista.some((c) => c.id === categoriaAtual.id) ? [...categoriasDaLista, { id: categoriaAtual.id, nome: categoriaAtual.nome }] : categoriasDaLista)
    .map((c) => ({ value: c.id, label: c.nome, icone: Tag }));
  const centros = [{ value: SEM_CENTRO, label: "Sem centro de custo", icone: FolderOpen }, ...projetosDaEmpresa(opcoes, campos.empresa, base?.projeto ?? null).map((p) => ({ value: p.id, label: p.nome, icone: FolderOpen }))];
  const bancos = contasDaEmpresa(opcoes, campos.empresa, base?.contaCorrente?.id).map((c) => ({ value: c.id, label: c.nome, icone: Banknote }));
  const formas = formasDoLancamento.map((f) => ({ value: f, label: ROTULO_DA_FORMA[f], icone: CreditCard }));
  const responsaveis = [...(opcoes.responsaveis ?? [])];
  if (!edicao && usuario.id && !responsaveis.some((p) => p.id === usuario.id)) responsaveis.unshift({ id: usuario.id, nome: usuario.nome });
  if (base?.responsavel && !responsaveis.some((p) => p.id === base.responsavel!.id)) responsaveis.unshift(base.responsavel);
  const pessoas = responsaveis.map((p) => ({ value: p.id, label: p.nome, icone: User }));
  const semEmpresa = campos.empresa ? undefined : "Escolha a empresa primeiro";
  const perm = base && edicao ? permissoesDaEdicao(base, edicao.gerente, edicao.somenteValor) : null;
  const soValor = perm?.somenteValor ?? false;
  // Campos só para leitura na edição: tudo na correção do valor; o que a aprovação da Gerente trava; o centro de custo que não muda.
  const travado = { geral: soValor, aprovacao: soValor || (perm?.camposTravados ?? false), fornecedor: soValor || (perm?.camposTravados ?? false) || (perm?.fornecedorFixo ?? false), centro: soValor || (perm ? !perm.projetoMuda : false) };
  const valorTravado = perm ? !perm.podeCorrigirValor : false;
  const pedeMotivo = Boolean(base && perm?.podeCorrigirValor && valorMudou(base, campos.valor));

  function trocarTipo(tipo: TipoDoNovoLancamento) {
    if (tipo === campos.tipo) return;
    setRepetida(null); setMensagem(null);
    mudar({ tipo, categoriaId: "", status: "pendente" });
  }
  function trocarEmpresa(empresa: CompanyKey) {
    if (empresa === campos.empresa) return;
    setRepetida(null);
    mudar({ empresa, ...semDependenciasDaEmpresa, ...(!despesa && !descricaoTocada ? { descricao: "" } : {}) });
  }
  function escolherCategoria(categoriaId: string) {
    const nome = categorias.find((c) => c.value === categoriaId)?.label;
    mudar({ categoriaId, ...(!despesa && !descricaoTocada && nome ? { descricao: descricaoSugerida(nome, campos.competencia) } : {}) });
  }
  function escolherCompetencia(competencia: string) {
    const nome = categorias.find((c) => c.value === campos.categoriaId)?.label;
    setRepetida(null);
    mudar({ competencia, ...(!descricaoTocada && nome ? { descricao: descricaoSugerida(nome, competencia) } : {}) });
  }
  function escolherCliente(c: Cliente | null) {
    setCliente(c); setRepetida(null);
    mudar({ clientId: c?.id ?? "", ucIds: c ? c.ucs.map((u) => u.id) : [] });
  }

  async function salvarEdicao() {
    if (!edicao || !base || !perm) return;
    const { corpo, correcao, porCampo } = corpoDaEdicaoDoLancamento(base, campos, perm, motivoDaCorrecao);
    setErros(porCampo); setMensagem(null);
    if (Object.keys(porCampo).length) { setMensagem("Confira os campos destacados."); return; }
    if (Object.keys(corpo).length === 0 && !correcao) { aoCancelar(); return; }
    setEnviando(true);
    try {
      let atual = base;
      let gravouAlgo = false;
      if (Object.keys(corpo).length) {
        const r = await enviar<Lancamento>(`/api/financeiro/lancamentos/${base.id}`, "PATCH", corpo);
        if (!r.ok) { setErros(r.erro.porCampo); setMensagem(r.erro.mensagem); return; }
        atual = r.dados; gravouAlgo = true; setBase(atual);
      }
      if (correcao) {
        const r = await enviar<Lancamento>(`/api/financeiro/lancamentos/${atual.id}/acoes`, "POST", correcao);
        if (!r.ok) {
          const motivo = Object.values(r.erro.porCampo)[0] ?? r.erro.mensagem;
          setMensagem(gravouAlgo ? `Os dados foram salvos, mas o valor não foi corrigido: ${motivo.charAt(0).toLocaleLowerCase("pt-BR")}${motivo.slice(1)}` : motivo);
          if (gravouAlgo) edicao.aoGravouParte?.(atual);
          return;
        }
        atual = r.dados;
      }
      edicao.aoSalvo(atual);
    } finally {
      setEnviando(false);
    }
  }

  async function salvar(evento: FormEvent<HTMLFormElement>) {
    evento.preventDefault();
    if (enviando) return;
    if (edicao) { await salvarEdicao(); return; }
    const { pedido, porCampo } = corpoDoNovoLancamento(campos, { temComprovante: arquivo !== null, permissao });
    const problema = arquivo ? problemaDoAnexo(arquivo) : null;
    if (problema) porCampo.arquivo = problema;
    setErros(porCampo); setMensagem(null); setRepetida(null);
    if (!pedido || problema) { setMensagem("Confira os campos destacados."); return; }
    setEnviando(true);
    try {
      // Com comprovante, vai tudo no mesmo envio (`dados` com o JSON e o `arquivo`): o lançamento e o anexo nascem juntos.
      let requisicao: RequestInit;
      if (arquivo) {
        const formulario = new FormData();
        formulario.set("dados", JSON.stringify(pedido.corpo));
        formulario.set("arquivo", arquivo);
        requisicao = { method: "POST", body: formulario };
      } else {
        requisicao = { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(pedido.corpo) };
      }
      const resposta = await fetch(pedido.rota, requisicao);
      const dados = await resposta.json().catch(() => null);
      if (!resposta.ok) {
        const existente = resposta.status === 409 ? cobrancaExistente(dados) : null;
        if (existente) {
          setRepetida(existente);
          setMensagem(`Já existe a cobrança ${existente.codigo} deste cliente em ${campos.competencia.split("-").reverse().join("/")}.`);
          return;
        }
        const erro = lerErro(dados, "Não foi possível criar o lançamento. Tente de novo.");
        setErros(erro.porCampo); setMensagem(erro.mensagem);
        return;
      }
      aoCriar?.(dados as Lancamento);
    } catch {
      setMensagem("Sem conexão com o servidor. Tente de novo.");
    } finally {
      setEnviando(false);
    }
  }

  const e = (campo: string) => erros[campo] ?? null;
  const subtitulo = base ? (soValor ? `${base.codigo} · Corrigir o valor` : `${base.codigo} · ${despesa ? "Despesa" : "Receita"} da ${ROTULO_DA_EMPRESA[base.empresa]}`) : SUBTITULO_DO_TIPO[campos.tipo];
  const tituloDaJanela = edicao ? (soValor ? "Corrigir valor" : "Editar lançamento") : "Novo lançamento";
  return <ModalPadrao titulo={tituloDaJanela} subtitulo={subtitulo} icone={edicao ? Pencil : Banknote} larguraDoModal={608} larguraNoMobile={358} aoFechar={aoCancelar}
    saidaAnimada={false} onSubmit={salvar} rotuloDoFechar="Fechar"
    rodape={<>
      <button type="button" className={m.texto} onClick={aoCancelar}>Cancelar</button>
      {edicao
        ? <button type="submit" className={m.primario} disabled={enviando}><Check size={16} strokeWidth={1.4} absoluteStrokeWidth aria-hidden="true" />{enviando ? "Salvando…" : "Salvar"}</button>
        : <button type="submit" className={m.primario} disabled={enviando}><Plus size={16} strokeWidth={1.4} absoluteStrokeWidth aria-hidden="true" />{enviando ? "Criando…" : ROTULO_DO_BOTAO[campos.tipo]}</button>}
    </>}>
    <div className={styles.conteudo}>
      {mensagem ? <div className={`${m.aviso} ${m.avisoErro} ${styles.avisoComAcao}`} role="alert"><span>{mensagem}</span>{repetida ? <button type="button" className={styles.abrir} onClick={() => aoAbrirExistente?.(repetida.id)}>Abrir {repetida.codigo}</button> : null}</div> : null}

      {edicao ? null : <div className={styles.tipos} role="radiogroup" aria-label="Tipo de lançamento">
        {([["saida", "Despesa", "Conta a pagar", ArrowUp], ["entrada", "Receita", "Cobrança de cliente", ArrowDown]] as const).map(([valor, nome, nota, Icone]) =>
          <button key={valor} type="button" role="radio" aria-checked={campos.tipo === valor} className={`${styles.tipo} ${valor === "saida" ? styles.tipoDespesa : styles.tipoReceita}`} disabled={valor === "saida" ? !podeDespesa : !podeReceita} onClick={() => trocarTipo(valor)}>
            <span className={styles.tipoIcone} aria-hidden="true"><Icone size={18} strokeWidth={1.3} absoluteStrokeWidth /></span>
            <span className={styles.tipoTexto}><strong>{nome}</strong><small>{nota}</small></span>
            <span className={styles.radio} aria-hidden="true"><i /></span>
          </button>)}
      </div>}

      <div className={`${styles.banda} ${edicao ? styles.bandaDaEdicao : ""}`}>
        <div className={m.campo}>
          <label htmlFor={`${id}-valor`}>Valor</label>
          <div className={`${styles.valor} ${m.caixa}`} data-erro={e("valor") ? "true" : undefined}>
            <span aria-hidden="true">R$</span>
            <input id={`${id}-valor`} type="text" inputMode="numeric" autoComplete="off" placeholder="0,00" value={campos.valor} aria-invalid={e("valor") ? true : undefined} disabled={valorTravado || enviando}
              onChange={(ev) => mudar({ valor: maskCurrencyTyping(ev.target.value, campos.valor, false, 14).text })} />
          </div>
          {e("valor") ? <span className={m.erro} role="alert">{e("valor")}</span> : null}
        </div>
        <div className={m.campo}>
          <label htmlFor={`${id}-vencimento`}>Vencimento</label>
          <div className={m.caixa} data-erro={e("vencimento") ? "true" : undefined}>
            <span className={m.caixaIcone} aria-hidden="true"><Calendar size={20} strokeWidth={1.3} absoluteStrokeWidth /></span>
            <CampoDeData id={`${id}-vencimento`} rotulo="Vencimento" valor={campos.vencimento} {...(!despesa ? { min: hoje } : {})} aoMudar={(data) => mudar({ vencimento: data })} semCaixa classeDaEntrada={m.entrada} mostrarErro={false} desabilitado={travado.aprovacao} />
          </div>
          {e("vencimento") ? <span className={m.erro} role="alert">{e("vencimento")}</span> : null}
        </div>
        {edicao ? null : <div ref={refDoStatus} className={m.campo}>
          <label htmlFor={`${id}-status`}>Status</label>
          <Select value={campos.status} onValueChange={(v) => mudar({ status: v as StatusDoNovoLancamento })}>
            <Trigger id={`${id}-status`} className={`${m.caixa} ${m.caixaSelecao} ${styles.status}`} data-erro={e("status") ? "true" : undefined}>
              <Selo status={campos.status} />
              <ChevronDown size={20} strokeWidth={1.3} absoluteStrokeWidth className={m.seta} aria-hidden="true" />
            </Trigger>
            <SelectContent className={`${m.menu} ${styles.menuStatus}`} container={dialogo} align="end" aria-label="Status">
              {STATUS_DO_NOVO_LANCAMENTO.map((s) => {
                const disponivel = statusDisponivel(s.value, campos.tipo, permissao);
                return <SelectItem key={s.value} value={s.value} textValue={s.label} disabled={!disponivel} className={`${m.opcao} ${styles.opcaoDeStatus}`}
                  {...(!disponivel ? { title: MOTIVO_DO_PAGO_INDISPONIVEL[campos.tipo] } : {})}><Selo status={s.value} /></SelectItem>;
              })}
            </SelectContent>
          </Select>
          {e("status") ? <span className={m.erro} role="alert">{e("status")}</span> : null}
        </div>}
      </div>

      {pedeMotivo ? <CampoDeTexto id={`${id}-motivo`} rotulo="Motivo da correção" icone={MessageSquare} value={motivoDaCorrecao} maxLength={500} autoComplete="off" erro={e("motivoDaCorrecao")} disabled={enviando}
        placeholder="Ex.: juros do atraso" onChange={(ev) => { setMotivoDaCorrecao(ev.target.value); setErros((x) => Object.fromEntries(Object.entries(x).filter(([campo]) => campo !== "motivoDaCorrecao"))); }} /> : null}

      <div className={styles.dados}>
        <CampoDeSelecao id={`${id}-empresa`} rotulo="Empresa" icone={Building2} opcoes={empresas} valor={campos.empresa ?? ""} placeholder="Selecione a empresa" erro={e("empresa")} desabilitado={Boolean(edicao)} aoMudar={(v) => trocarEmpresa(v as CompanyKey)} />
        {despesa ? <CampoDeSelecao id={`${id}-fornecedor`} rotulo="Fornecedor" icone={Briefcase} opcoes={opcoes.fornecedores.map((f) => ({ value: f.id, label: f.nome, icone: Briefcase }))} valor={campos.fornecedorId}
          placeholder="Selecione o fornecedor" erro={e("fornecedorId")} desabilitado={travado.fornecedor} aoMudar={(v) => mudar({ fornecedorId: v })} />
          : <CampoDeSelecao id={`${id}-competencia`} rotulo="Competência" icone={Calendar} opcoes={competenciasParaEscolher(hoje).map((c) => ({ value: c.value, label: competenciaPorExtenso(c.value), icone: Calendar }))} valor={campos.competencia} erro={e("competencia")} desabilitado={Boolean(edicao)} aoMudar={escolherCompetencia} />}

        {!despesa && base ? <CampoDeTexto id={`${id}-cliente`} rotulo="Cliente" icone={IdCard} value={base.favorecido.nome} readOnly disabled className={styles.largo} /> : null}
        {!despesa && !base ? <>
          <CampoDeCliente id={`${id}-cliente`} cliente={cliente} aoEscolher={escolherCliente} erro={e("clientId") ?? undefined} />
          <CampoDeUcs id={`${id}-ucs`} cliente={cliente} escolhidas={campos.ucIds} aoMudar={(ucIds) => mudar({ ucIds })} />
        </> : null}

        <CampoDeTexto id={`${id}-descricao`} rotulo="Descrição" icone={FileText} value={campos.descricao} maxLength={200} autoComplete="off" erro={e("descricao")} disabled={travado.geral}
          placeholder={despesa ? "Ex.: Honorários contábeis · dez/2026" : "Ex.: Gestão de energia · dez/2026"} onChange={(ev) => { setDescricaoTocada(true); mudar({ descricao: ev.target.value }); }} />
        <CampoDeSelecao id={`${id}-responsavel`} rotulo="Responsável" icone={User} opcoes={pessoas} valor={campos.responsavelId} placeholder="Selecione a pessoa" erro={e("responsavelId")} desabilitado={travado.geral} aoMudar={(v) => mudar({ responsavelId: v })} />

        <CampoDeSelecao id={`${id}-categoria`} rotulo="Categoria" icone={Tag} opcoes={categorias} valor={campos.categoriaId} placeholder={semEmpresa ?? "Selecione a categoria"} desabilitado={!campos.empresa || travado.geral} erro={e("categoriaId")} aoMudar={escolherCategoria} />
        {despesa
          ? <CampoDeSelecao id={`${id}-centro`} rotulo="Centro de custo" icone={FolderOpen} opcoes={centros} valor={campos.projetoId || SEM_CENTRO} desabilitado={!campos.empresa || travado.centro} erro={e("projetoId") ?? (base && travado.centro && !soValor ? motivoDoProjetoEmLeitura(base) : null)} aoMudar={(v) => mudar({ projetoId: v === SEM_CENTRO ? "" : v })} />
          : <CampoDeSelecao id={`${id}-banco`} rotulo="Banco" icone={Banknote} opcoes={bancos} valor={campos.contaCorrenteId} placeholder={semEmpresa ?? "Selecione o banco"} desabilitado={!campos.empresa || travado.geral} erro={e("contaCorrenteId")} aoMudar={(v) => mudar({ contaCorrenteId: v })} />}

        {despesa ? <>
          <CampoDeSelecao id={`${id}-forma`} rotulo="Forma de pagamento" icone={CreditCard} opcoes={formas} valor={campos.forma} placeholder="Selecione" erro={e("forma")} desabilitado={travado.aprovacao} aoMudar={(v) => mudar({ forma: v as CamposDoNovoLancamento["forma"] })} />
          <CampoDeSelecao id={`${id}-banco`} rotulo="Banco" icone={Banknote} opcoes={bancos} valor={campos.contaCorrenteId} placeholder={semEmpresa ?? "Selecione o banco"} desabilitado={!campos.empresa || travado.aprovacao} erro={e("contaCorrenteId")} aoMudar={(v) => mudar({ contaCorrenteId: v })} />
          <CampoDeTexto id={`${id}-observacao`} rotulo="Observação" icone={MessageSquare} className={styles.largo} value={campos.observacao} maxLength={2000} autoComplete="off" erro={e("observacao")} disabled={travado.geral}
            placeholder="Ex.: pagar até o meio-dia" onChange={(ev) => mudar({ observacao: ev.target.value })} />
        </> : <>
          <CampoDeSelecao id={`${id}-centro`} rotulo="Centro de custo" icone={FolderOpen} opcoes={centros} valor={campos.projetoId || SEM_CENTRO} desabilitado={!campos.empresa || travado.centro} erro={e("projetoId") ?? (base && travado.centro && !soValor ? motivoDoProjetoEmLeitura(base) : null)} aoMudar={(v) => mudar({ projetoId: v === SEM_CENTRO ? "" : v })} />
          <CampoDeTexto id={`${id}-observacao`} rotulo="Observação" icone={MessageSquare} value={campos.observacao} maxLength={2000} autoComplete="off" erro={e("observacao")} disabled={travado.geral}
            placeholder="Ex.: enviar por e-mail" onChange={(ev) => mudar({ observacao: ev.target.value })} />
        </>}
      </div>

      {edicao ? null : <AreaDoComprovante obrigatorio={despesa && campos.status === "pago"} arquivo={arquivo} aoEscolher={(f) => { setArquivo(f); setErros((x) => Object.fromEntries(Object.entries(x).filter(([campo]) => campo !== "arquivo"))); }} erro={e("arquivo") ?? undefined} />}
    </div>
  </ModalPadrao>;
}
