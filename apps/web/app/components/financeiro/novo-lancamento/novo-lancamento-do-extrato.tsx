"use client";

import {
  formasDoLancamento,
  lancamentoCriadoNaConciliacaoSchema,
  transferenciaCriadaSchema,
  type ContaCorrente,
  type MovimentoDoExtrato,
  type OpcoesDoFinanceiro,
} from "@plugga/shared";
import { ArrowDown, ArrowUp, ArrowUpDown, Banknote, Briefcase, Building2, Calendar, CreditCard, FileText, FolderOpen, Lock, MessageSquare, Plus, Tag, User, type LucideIcon } from "lucide-react";
import { useId, useRef, useState, useSyncExternalStore, type CSSProperties, type FormEvent, type ReactNode } from "react";

import { lerErro } from "../../../lib/clientes";
import { categoriasDaEntrada, cobrancaExistente, competenciasParaEscolher } from "../../../lib/cobranca-manual";
import { ROTULO_DA_EMPRESA } from "../../../lib/compras";
import {
  corpoDaTransferencia,
  mensagemDaTransferencia,
  motivoSemCriacao,
  type AcessoDaCriacao,
  type TipoDaCriacao,
} from "../../../lib/conciliacao";
import { categoriasDaSaida, problemaDoAnexo, projetosDaEmpresa, ROTULO_DA_FORMA } from "../../../lib/ficha-do-lancamento";
import { competenciaPorExtenso, type CamposDoNovoLancamento } from "../../../lib/novo-lancamento";
import {
  camposIniciaisDoExtrato,
  COMPROVANTE_OBRIGATORIO_NA_LINHA_DO_EXTRATO,
  corpoDoLancamentoDoExtrato,
  dadosTravadosDoExtrato,
  debitoDaLinha,
  errosDaJanelaDoExtrato,
  MOTIVO_DO_CAMPO_TRAVADO,
  mensagemDaCriacaoDoExtrato,
  mensagemDaFalhaDoExtrato,
  rotuloDaOutraConta,
  ROTULO_DO_TIPO_DA_LINHA,
  subtituloDoExtrato,
  tamanhoDoValorTravado,
  tiposDaJanelaDoExtrato,
} from "../../../lib/novo-lancamento-do-extrato";
import { CampoDeSelecao, CampoDeTexto, estilosDoModal as m, ModalPadrao } from "../../clientes/base/modal-padrao";
import { enviarAnexo } from "../anexos-do-lancamento";
import styles from "./novo-lancamento.module.css";
import extra from "./novo-lancamento-do-extrato.module.css";
import { AreaDoComprovante, CampoDeCliente, SeloDeStatus, type Cliente } from "./pecas-do-novo-lancamento";

const SEM_CENTRO = "sem-centro";

/** O que a Conciliação entrega à janela: a linha do extrato sem lançamento, a conta dela e o que a pessoa pode criar. */
export type DadosDoExtrato = {
  movimento: MovimentoDoExtrato;
  /** A conta corrente da linha: fixa a empresa e o banco. */
  conta: ContaCorrente;
  acesso: AcessoDaCriacao;
  /** As contas ativas da mesma empresa, menos a da linha: o outro lado de uma transferência. */
  outrasContas: ContaCorrente[];
  /** Depois de criar (e anexar o comprovante, se houve): o aviso para a tela, que fecha a janela e recarrega o painel. */
  aoCriado: (r: { mensagem: string; lancamentoId?: string }) => void;
};

const noCelular = (aviso: () => void) => {
  const consulta = window.matchMedia("(max-width: 640px)");
  consulta.addEventListener("change", aviso);
  return () => consulta.removeEventListener("change", aviso);
};

/** A largura da folha do celular (o mesmo ponto de quebra do modal padrão): o subtítulo do cabeçalho é mais curto lá. */
function useCelular(): boolean {
  return useSyncExternalStore(noCelular, () => window.matchMedia("(max-width: 640px)").matches, () => false);
}

/** O campo travado: o que vem do banco. Cinza claro, texto cinza e o cadeado à direita; não se edita nem recebe foco. */
function CampoTravado({ id, rotulo, icone: Icone, valor, children }: { id: string; rotulo: string; icone?: LucideIcon; valor?: string; children?: ReactNode }) {
  const dica = useId();
  return <div className={m.campo}>
    <label htmlFor={valor === undefined ? undefined : id} id={`${id}-rotulo`}>{rotulo}</label>
    <div className={`${m.caixa} ${extra.travada} ${children ? extra.caixaDoStatus : ""}`} {...(children ? { role: "group", "aria-labelledby": `${id}-rotulo`, "aria-describedby": dica } : {})}>
      {Icone ? <span className={m.caixaIcone} aria-hidden="true"><Icone size={20} strokeWidth={1.3} absoluteStrokeWidth /></span> : null}
      {children ?? <input id={id} className={`${m.entrada} ${extra.textoTravado}`} value={valor} readOnly tabIndex={-1} aria-describedby={dica} />}
      <span className={extra.cadeado} aria-hidden="true"><Lock size={children ? 16 : 20} strokeWidth={1.3} absoluteStrokeWidth /></span>
    </div>
    <span id={dica} className="sr-only">{MOTIVO_DO_CAMPO_TRAVADO}</span>
  </div>;
}

/**
 * Novo lançamento pela linha do extrato (Figma 04D): a janela Novo lançamento inteira, já preenchida com os dados do banco, que ficam
 * travados com cadeado (valor, dia, status, empresa e banco). Despesa (débito) ou receita (crédito), ou a transferência entre contas da
 * empresa; cria e já concilia com a linha. O comprovante, se houver, vai como anexo do lançamento criado depois da criação: se o anexo
 * falhar, o lançamento fica e o aviso diz.
 */
export function NovoLancamentoDoExtrato({ opcoes, usuario, aoCancelar, aoAbrirExistente, doExtrato }: {
  opcoes: OpcoesDoFinanceiro;
  usuario: { id: string; nome: string };
  aoCancelar: () => void;
  /** O "Abrir CP-0001" do aviso "já existe": só aparece com esta função (a tela decide se a pessoa alcança os Lançamentos). */
  aoAbrirExistente?: (id: string) => void;
  doExtrato: DadosDoExtrato;
}) {
  const { movimento, conta, acesso, outrasContas, aoCriado } = doExtrato;
  const id = useId();
  const celular = useCelular();
  const debito = debitoDaLinha(movimento);
  const travados = dadosTravadosDoExtrato(movimento, conta);
  const tipos = tiposDaJanelaDoExtrato(movimento, acesso, outrasContas.length);
  const [escolha, setEscolha] = useState<TipoDaCriacao>(tipos[0] ?? (debito ? "despesa" : "receita"));
  const [campos, setCampos] = useState<CamposDoNovoLancamento>(() => camposIniciaisDoExtrato(movimento, conta, usuario.id));
  const [outraContaId, setOutraContaId] = useState(outrasContas.length === 1 ? outrasContas[0]!.id : "");
  const [descricaoDaTransferencia, setDescricaoDaTransferencia] = useState("");
  const [cliente, setCliente] = useState<Cliente | null>(null);
  const [arquivo, setArquivo] = useState<File | null>(null);
  const [erros, setErros] = useState<Record<string, string>>({});
  const [mensagem, setMensagem] = useState<string | null>(null);
  const [repetida, setRepetida] = useState<{ id: string; codigo: string } | null>(null);
  const [enviando, setEnviando] = useState(false);
  // Trava síncrona: o duplo clique (ou Enter repetido) não chega a mandar duas vezes.
  const emEnvio = useRef(false);
  const mudar = (parcial: Partial<CamposDoNovoLancamento>) => {
    setCampos((c) => ({ ...c, ...parcial }));
    setErros((e) => { const resto = { ...e }; for (const k of Object.keys(parcial)) delete resto[k]; return resto; });
    setRepetida(null);
  };

  const despesa = campos.tipo === "saida";
  const transferencia = escolha === "transferencia";
  const semTipos = tipos.length === 0;
  const empresa = travados.empresa;
  const outra = outrasContas.find((c) => c.id === outraContaId);

  const categorias = (despesa ? categoriasDaSaida(opcoes, empresa) : categoriasDaEntrada(opcoes, empresa)).map((c) => ({ value: c.id, label: c.nome, icone: Tag }));
  const centros = [{ value: SEM_CENTRO, label: "Sem centro de custo", icone: FolderOpen }, ...projetosDaEmpresa(opcoes, empresa).map((p) => ({ value: p.id, label: p.nome, icone: FolderOpen }))];
  const formas = formasDoLancamento.map((f) => ({ value: f, label: ROTULO_DA_FORMA[f], icone: CreditCard }));
  const responsaveis = [...(opcoes.responsaveis ?? [])];
  if (usuario.id && !responsaveis.some((p) => p.id === usuario.id)) responsaveis.unshift({ id: usuario.id, nome: usuario.nome });
  const pessoas = responsaveis.map((p) => ({ value: p.id, label: p.nome, icone: User }));
  const e = (campo: string) => erros[campo] ?? null;
  const limpar = (campo: string) => setErros((x) => { const resto = { ...x }; delete resto[campo]; return resto; });

  function trocarTipo(tipo: TipoDaCriacao) {
    if (tipo === escolha) return;
    setEscolha(tipo); setErros({}); setMensagem(null); setRepetida(null);
  }
  function escolherCliente(c: Cliente | null) {
    setCliente(c);
    mudar({ clientId: c?.id ?? "" });
  }

  /** POST com a falha lida por inteiro: o 409 da linha já usada ou da cobrança repetida traz o existente. */
  async function postar(url: string, corpo: unknown): Promise<unknown | null> {
    try {
      const resposta = await fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(corpo) });
      const dados: unknown = await resposta.json().catch(() => null);
      if (resposta.ok) return dados;
      const erro = lerErro(dados, "Não foi possível criar. Tente de novo.");
      setErros(errosDaJanelaDoExtrato(erro.porCampo));
      const existente = resposta.status === 409 ? cobrancaExistente(dados) : null;
      setRepetida(existente);
      setMensagem(mensagemDaFalhaDoExtrato(erro, (dados as { mensagem?: string } | null)?.mensagem, existente !== null));
      return null;
    } catch {
      setMensagem("Sem conexão com o servidor. Tente de novo.");
      return null;
    }
  }

  async function salvar(evento: FormEvent<HTMLFormElement>) {
    evento.preventDefault();
    if (emEnvio.current || semTipos) return;
    setMensagem(null); setRepetida(null);

    if (transferencia) {
      const { corpo, porCampo } = corpoDaTransferencia({ outraContaId, descricao: descricaoDaTransferencia }, movimento);
      setErros(porCampo);
      if (!corpo) { setMensagem("Confira os campos destacados."); return; }
      emEnvio.current = true; setEnviando(true);
      try {
        const dados = await postar("/api/financeiro/conciliacao/transferencia", corpo);
        if (dados === null) return;
        const lida = transferenciaCriadaSchema.safeParse(dados);
        const daLinha = lida.success ? (debito ? lida.data.saida.id : lida.data.entrada.id) : undefined;
        aoCriado({
          mensagem: lida.success ? mensagemDaTransferencia(lida.data.transferencia.codigo, debito, outra?.nome ?? "outra conta") : "Transferência criada.",
          ...(daLinha ? { lancamentoId: daLinha } : {}),
        });
      } finally {
        emEnvio.current = false; setEnviando(false);
      }
      return;
    }

    const { corpo, porCampo } = corpoDoLancamentoDoExtrato(campos, movimento, { temComprovante: arquivo !== null });
    const problema = arquivo ? problemaDoAnexo(arquivo) : null;
    if (problema) porCampo.arquivo = problema;
    setErros(porCampo);
    if (!corpo || problema) { setMensagem("Confira os campos destacados."); return; }
    emEnvio.current = true; setEnviando(true);
    try {
      const dados = await postar("/api/financeiro/conciliacao/lancamento", corpo);
      if (dados === null) return;
      const lido = lancamentoCriadoNaConciliacaoSchema.safeParse(dados);
      const lancamentoId = lido.success ? lido.data.lancamento.id : undefined;
      let comprovante: "sem" | "anexado" | { falhou: string } = "sem";
      if (arquivo) {
        if (!lancamentoId) comprovante = { falhou: "a resposta do servidor veio incompleta" };
        else {
          const anexo = await enviarAnexo(lancamentoId, "comprovante", arquivo);
          comprovante = anexo.ok ? "anexado" : { falhou: anexo.erro.mensagem };
        }
      }
      aoCriado({
        mensagem: mensagemDaCriacaoDoExtrato(lido.success ? lido.data.lancamento.codigo : "O lançamento", { conciliado: lido.success ? lido.data.conciliado : true, comprovante }),
        ...(lancamentoId ? { lancamentoId } : {}),
      });
    } finally {
      emEnvio.current = false; setEnviando(false);
    }
  }

  const subtitulo = subtituloDoExtrato({ banco: conta.nome, debito, descricao: movimento.descricao, celular });
  const cartoes = tipos.map((t) => ({ tipo: t, ...ROTULO_DO_TIPO_DA_LINHA[t] }));
  const iconeDoTipo = { despesa: ArrowUp, receita: ArrowDown, transferencia: ArrowUpDown } as const;
  const classeDoTipo = { despesa: styles.tipoDespesa, receita: styles.tipoReceita, transferencia: extra.tipoTransferencia } as const;

  // Sem nenhum tipo possível (a tela normalmente nem abre a janela), a janela só diz por quê.
  if (semTipos) {
    return <ModalPadrao titulo="Novo lançamento" subtitulo={subtitulo} icone={Banknote} larguraDoModal={608} larguraNoMobile={358} aoFechar={aoCancelar} saidaAnimada={false} rotuloDoFechar="Fechar"
      rodape={<button type="button" className={m.texto} onClick={aoCancelar}>Fechar</button>}>
      <div className={styles.conteudo}><div className={`${m.aviso} ${m.avisoErro}`} role="alert"><span>{motivoSemCriacao(movimento, acesso, outrasContas.length)}</span></div></div>
    </ModalPadrao>;
  }

  return <ModalPadrao titulo="Novo lançamento" subtitulo={subtitulo} icone={Banknote} larguraDoModal={608} larguraNoMobile={358} aoFechar={aoCancelar}
    saidaAnimada={false} onSubmit={salvar} rotuloDoFechar="Fechar" rodapeCheioNoMobile
    rodape={<>
      <button type="button" className={m.texto} onClick={aoCancelar}>Cancelar</button>
      <button type="submit" className={m.primario} disabled={enviando}><Plus size={16} strokeWidth={1.4} absoluteStrokeWidth aria-hidden="true" />{enviando ? "Criando…" : "Criar e conciliar"}</button>
    </>}>
    <div className={styles.conteudo}>
      {mensagem ? <div className={`${m.aviso} ${m.avisoErro} ${styles.avisoComAcao}`} role="alert"><span>{mensagem}</span>{repetida && aoAbrirExistente ? <button type="button" className={styles.abrir} onClick={() => aoAbrirExistente(repetida.id)}>Abrir {repetida.codigo}</button> : null}</div> : null}

      <div className={`${styles.tipos} ${cartoes.length === 1 ? extra.tiposUnico : ""}`} role="radiogroup" aria-label="Tipo de lançamento">
        {cartoes.map(({ tipo, nome, nota }) => {
          const Icone = iconeDoTipo[tipo];
          return <button key={tipo} type="button" role="radio" aria-checked={escolha === tipo} className={`${styles.tipo} ${classeDoTipo[tipo]}`} onClick={() => trocarTipo(tipo)}>
            <span className={`${styles.tipoIcone} ${extra.iconeDoTipo}`} aria-hidden="true"><Icone size={18} strokeWidth={1.3} absoluteStrokeWidth /></span>
            <span className={styles.tipoTexto}><strong>{nome}</strong><small>{nota}</small></span>
            <span className={styles.radio} aria-hidden="true"><i /></span>
          </button>;
        })}
      </div>

      <div className={styles.banda}>
        <div className={m.campo}>
          <label htmlFor={`${id}-valor`}>Valor</label>
          <div className={`${styles.valor} ${m.caixa} ${extra.travada}`}>
            <span aria-hidden="true">R$</span>
            <input id={`${id}-valor`} type="text" className={extra.numeroTravado} style={{ "--tamanho-do-valor": `${tamanhoDoValorTravado(travados.valor)}px` } as CSSProperties} value={travados.valor} readOnly tabIndex={-1} aria-describedby={`${id}-dica`} />
            <span className={extra.cadeado} aria-hidden="true"><Lock size={16} strokeWidth={1.3} absoluteStrokeWidth /></span>
          </div>
        </div>
        <CampoTravado id={`${id}-dia`} rotulo={travados.rotuloDoDia} icone={Calendar} valor={travados.diaNaTela} />
        <CampoTravado id={`${id}-status`} rotulo="Status">
          <SeloDeStatus rotulo={travados.rotuloDoStatus} tom="pago" />
        </CampoTravado>
      </div>
      <span id={`${id}-dica`} className="sr-only">{MOTIVO_DO_CAMPO_TRAVADO}</span>

      <div className={styles.dados}>
        <CampoTravado id={`${id}-empresa`} rotulo="Empresa" icone={Building2} valor={ROTULO_DA_EMPRESA[empresa]} />
        {transferencia ? <CampoTravado id={`${id}-banco`} rotulo="Banco" icone={Banknote} valor={travados.contaNome} /> : null}

        {transferencia ? <>
          <CampoDeSelecao id={`${id}-outra-conta`} rotulo={rotuloDaOutraConta(movimento)} icone={Banknote} opcoes={outrasContas.map((c) => ({ value: c.id, label: c.nome, icone: Banknote }))}
            valor={outraContaId} placeholder="Selecione a conta" erro={e("outraContaId")} aoMudar={(v) => { setOutraContaId(v); limpar("outraContaId"); }} />
          <CampoDeTexto id={`${id}-descricao-da-transferencia`} rotulo="Descrição (opcional)" icone={FileText} value={descricaoDaTransferencia} maxLength={200} autoComplete="off" erro={e("descricao")}
            placeholder={outra ? `Transferência de ${debito ? conta.nome : outra.nome} para ${debito ? outra.nome : conta.nome}` : "Transferência entre contas"}
            onChange={(ev) => { setDescricaoDaTransferencia(ev.target.value); limpar("descricao"); }} />
          {outra ? <p className={`${m.aviso} ${styles.largo} ${extra.resumo}`} role="status">
            {debito ? `Saem desta conta e entram na ${outra.nome}, no dia ${travados.diaNaTela}. A perna desta linha fica conciliada; a da ${outra.nome} espera o extrato daquela conta.`
              : `Saem da ${outra.nome} e entram nesta conta, no dia ${travados.diaNaTela}. A perna desta linha fica conciliada; a da ${outra.nome} espera o extrato daquela conta.`}
          </p> : null}
        </> : <>
          {despesa
            ? <CampoDeSelecao id={`${id}-fornecedor`} rotulo="Fornecedor" icone={Briefcase} opcoes={opcoes.fornecedores.map((f) => ({ value: f.id, label: f.nome, icone: Briefcase }))} valor={campos.fornecedorId}
                placeholder="Selecione o fornecedor" erro={e("fornecedorId")} aoMudar={(v) => mudar({ fornecedorId: v })} />
            : <CampoDeCliente id={`${id}-cliente`} cliente={cliente} aoEscolher={escolherCliente} erro={e("clientId") ?? undefined} />}

          <CampoDeTexto id={`${id}-descricao`} rotulo="Descrição" icone={FileText} value={campos.descricao} maxLength={200} autoComplete="off" erro={e("descricao")}
            placeholder={despesa ? "Ex.: Honorários contábeis · dez/2026" : "Ex.: Gestão de energia · dez/2026"} onChange={(ev) => mudar({ descricao: ev.target.value })} />
          <CampoDeSelecao id={`${id}-responsavel`} rotulo="Responsável" icone={User} opcoes={pessoas} valor={campos.responsavelId} placeholder="Selecione a pessoa" erro={e("responsavelId")} aoMudar={(v) => mudar({ responsavelId: v })} />

          <CampoDeSelecao id={`${id}-categoria`} rotulo="Categoria" icone={Tag} opcoes={categorias} valor={campos.categoriaId} placeholder="Selecione a categoria" erro={e("categoriaId")} aoMudar={(v) => mudar({ categoriaId: v })} />
          {despesa
            ? <CampoDeSelecao id={`${id}-centro`} rotulo="Centro de custo" icone={FolderOpen} opcoes={centros} valor={campos.projetoId || SEM_CENTRO} erro={e("projetoId")} aoMudar={(v) => mudar({ projetoId: v === SEM_CENTRO ? "" : v })} />
            : <CampoDeSelecao id={`${id}-competencia`} rotulo="Competência" icone={Calendar} opcoes={competenciasParaEscolher(movimento.dia).map((c) => ({ value: c.value, label: competenciaPorExtenso(c.value), icone: Calendar }))}
                valor={campos.competencia} erro={e("competencia")} aoMudar={(v) => mudar({ competencia: v })} />}

          {despesa ? <>
            <CampoDeSelecao id={`${id}-forma`} rotulo="Forma de pagamento" icone={CreditCard} opcoes={formas} valor={campos.forma} placeholder="Selecione" erro={e("forma")} aoMudar={(v) => mudar({ forma: v as CamposDoNovoLancamento["forma"] })} />
            <CampoTravado id={`${id}-banco`} rotulo="Banco" icone={Banknote} valor={travados.contaNome} />
            <CampoDeTexto id={`${id}-observacao`} rotulo="Observação" icone={MessageSquare} className={styles.largo} value={campos.observacao} maxLength={2000} autoComplete="off" erro={e("observacao")}
              placeholder="Ex.: pagar até o meio-dia" onChange={(ev) => mudar({ observacao: ev.target.value })} />
          </> : <>
            <CampoDeSelecao id={`${id}-centro`} rotulo="Centro de custo" icone={FolderOpen} opcoes={centros} valor={campos.projetoId || SEM_CENTRO} erro={e("projetoId")} aoMudar={(v) => mudar({ projetoId: v === SEM_CENTRO ? "" : v })} />
            <CampoTravado id={`${id}-banco`} rotulo="Banco" icone={Banknote} valor={travados.contaNome} />
            <CampoDeTexto id={`${id}-observacao`} rotulo="Observação" icone={MessageSquare} className={styles.largo} value={campos.observacao} maxLength={2000} autoComplete="off" erro={e("observacao")}
              placeholder="Ex.: enviar por e-mail" onChange={(ev) => mudar({ observacao: ev.target.value })} />
          </>}
        </>}
      </div>

      {transferencia ? null : <AreaDoComprovante obrigatorio={COMPROVANTE_OBRIGATORIO_NA_LINHA_DO_EXTRATO} arquivo={arquivo} aoEscolher={(f) => { setArquivo(f); limpar("arquivo"); }} erro={e("arquivo") ?? undefined} />}
    </div>
  </ModalPadrao>;
}
