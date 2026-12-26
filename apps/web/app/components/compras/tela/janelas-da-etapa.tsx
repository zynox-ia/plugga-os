"use client";

import { ARQUIVO_DE_COMPRA_MAX_BYTES, formasDePagamento, rotulosDaFormaDePagamento, tiposDeArquivoDeCompra, type AcaoDoPedido, type FormaDePagamento, type Fornecedor, type OpcoesDeCompraResposta, type PedidoDeCompra } from "@plugga/shared";
import { ArrowDown, ArrowRight, ArrowUp, Banknote, Box, Building2, Check, ChevronDown, CircleAlert, CircleCheck, Clock, CreditCard, FileText, Flag, FolderOpen, Landmark, MapPin, Package, Plus, QrCode, ReceiptText, ShieldCheck, User, Users, X } from "lucide-react";
import { useState, type FormEvent } from "react";

import { decimalDigitado, diaCurto, hojeEmManaus, numeroDoPedido, quantidadeLegivel, urlDoArquivo, valorEmReais } from "../../../lib/compras";
import { motivoDaDevolucao, MOTIVOS_DA_DEVOLUCAO, OUTRO_MOTIVO, prazoDaJanela } from "../../../lib/compras-tela";
import { textoDaLinha, tomDaLinha } from "../../../lib/cobertura-do-estoque";
import { entradaDoRecebimento, entradaInicial, itensComVinculo, numeroDigitado, qtd, type EstadoDaEntrada } from "../../../lib/estoque";
import { comparacaoComOrcado, opcaoDoEstoque } from "../../../lib/ficha-do-pedido";
import { CampoDeSelecao, CampoDeTexto, estilosDoModal as m, ModalPadrao } from "../../clientes/base/modal-padrao";
import { PopupPadrao } from "../../clientes/base/popup-padrao";
import { AreaDeArquivo } from "../../financeiro/lancamentos/area-de-arquivo";
import { FornecedorForm } from "../../fornecedores/fornecedor-form";
import { FecharModal } from "../../modal";
import { CampoDeData } from "../../ui/campo-de-data";
import { enviarComArquivo, problemaDoArquivo } from "../nova-cotacao";
import { BancosDoPedido } from "./bancos-do-pedido";
import { buscarPedido, caminhoDoPedido, executarAcao, semErro } from "./acoes";
import { dinheiro } from "./formato";
import estilos from "./janelas.module.css";
import { ICONE } from "./pecas";
import { useCobertura } from "./usar-cobertura";

export type JanelaDoPedido = {
  pedido: PedidoDeCompra;
  aoFechar: () => void;
  /** A ação deu certo: o pedido já na etapa nova. */
  aoMudar: (pedido: PedidoDeCompra, aviso: string | null) => void;
  /** O pedido mudou por fora (conflito): a tela troca o que está mostrando. */
  aoRecarregar: (pedido: PedidoDeCompra) => void;
};

const comInicialMaiuscula = (texto: string) => texto.charAt(0).toUpperCase() + texto.slice(1);

const subtituloDe = (p: PedidoDeCompra) => `${numeroDoPedido(p.numero)} · ${p.titulo}`;

/** Envio de uma ação do pedido, com o estado de ocupado e a recusa para mostrar na janela. */
function useEnvio({ pedido, aoMudar, aoRecarregar }: Pick<JanelaDoPedido, "pedido" | "aoMudar" | "aoRecarregar">) {
  const [enviando, setEnviando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const [porCampo, setPorCampo] = useState<Record<string, string>>({});
  async function agir(acao: AcaoDoPedido, arquivo?: File): Promise<boolean> {
    setEnviando(true); setErro(null);
    const r = await executarAcao(pedido, acao, arquivo);
    setEnviando(false);
    if (r.ok) { aoMudar(r.pedido, r.aviso); return true; }
    setPorCampo(r.porCampo);
    setErro(r.erro);
    if (r.atualizado) aoRecarregar(r.atualizado);
    return false;
  }
  return { enviando, setEnviando, erro, setErro, porCampo, setPorCampo, agir };
}

const Recusa = ({ texto }: { texto: string | null }) => texto
  ? <p className={`${m.aviso} ${m.avisoErro}`} role="alert"><CircleAlert size={16} {...ICONE} />{texto}</p>
  : null;

const Cancelar = () => <FecharModal>{(fechar) => <button type="button" className={m.texto} onClick={fechar}>Cancelar</button>}</FecharModal>;

/* ---------- 01H · Análise de estoque ---------- */

export function JanelaAnalise({ quemComprar, ...p }: JanelaDoPedido & { quemComprar: boolean }) {
  const { pedido } = p;
  const envio = useEnvio(p);
  const cobertura = useCobertura(pedido.id, pedido.updatedAt);
  const vinculados = pedido.itens.length > 0 && pedido.itens.every((i) => i.itemDeEstoque);
  const estoque = pedido.destino.tipo === "estoque"
    ? { disponivel: false, texto: "A reposição requer uma compra." }
    : opcaoDoEstoque(vinculados, cobertura.dados);
  const dados = typeof cobertura.dados === "object" ? cobertura.dados : null;
  const unico = dados && dados.itens.length === 1 && dados.itens[0]!.itemDeEstoque && dados.itens[0]!.motivo !== "unidade_diferente" ? dados.itens[0]! : null;
  const misto = pedido.destino.tipo !== "estoque" && dados && !dados.atendeTudo && dados.itens.some((i) => Number(i.atende) > 0);
  const [escolha, setEscolha] = useState<"estoque" | "aquisicao" | "misto" | null>(null);
  const origem = escolha ?? (misto ? "misto" : estoque.disponivel && !quemComprar ? "estoque" : "aquisicao");
  async function decidir() {
    if (cobertura.dados === null) return;
    const divisao = origem === "misto" ? dados?.itens.map((i) => ({
      itemDoPedidoId: i.itemDoPedidoId, itemDeEstoqueId: i.itemDeEstoque?.id ?? null,
      quantidade: i.quantidadePedida, reservar: i.atende,
    })) : undefined;
    if (!await envio.agir({ acao: "decidir_estoque", origem, divisao })) {
      setEscolha(null);
      cobertura.tentarDeNovo();
    }
  }
  const unidade = unico?.itemDeEstoque?.unidade ?? "un";
  const disponivel = Math.max(0, Number(unico?.disponivel ?? 0));
  const pedida = Number(unico?.quantidadePedida ?? 0);
  const parte = pedida > 0 ? Math.min(1, disponivel / pedida) : 0;
  const atendidos = dados ? dados.itens.filter((l) => l.motivo === null).length : 0;

  return <ModalPadrao titulo="Análise de estoque" subtitulo={subtituloDe(pedido)} icone={Box} aoFechar={p.aoFechar}
    onSubmit={(e: FormEvent) => { e.preventDefault(); void decidir(); }}
    rodape={<><Cancelar /><button type="submit" className={m.primario} disabled={envio.enviando || cobertura.dados === null}>
      {origem === "estoque" ? <><Check size={16} {...ICONE} />Usar estoque</> : <><ArrowRight size={16} {...ICONE} /><span className={estilos.noComputador}>Continuar para cotações</span><span className={estilos.soNoCelular}>Ir para cotações</span></>}
    </button></>}>
    <Recusa texto={envio.erro} />
    <div className={estilos.saldo} data-analise={!!unico} aria-busy={cobertura.dados === null}>
      {cobertura.dados === null ? <p>Consultando o estoque…</p>
        : cobertura.dados === "erro" ? <p role="alert">Não foi possível consultar o estoque agora. <button type="button" className={m.texto} onClick={cobertura.tentarDeNovo}>Tentar de novo</button></p>
          : unico ? <>
            <div className={estilos.saldoNumeros}>
              <div><span>No estoque</span><strong>{qtd(String(disponivel), unidade)}</strong></div>
              <div><span>Pedido</span><strong>{qtd(unico.quantidadePedida, unidade)}</strong></div>
            </div>
            <div className={estilos.riscos} aria-hidden="true">
              {Array.from({ length: 50 }, (_, i) => <i key={i} data-cobre={i < Math.round(parte * 50)} />)}
            </div>
            <p className={estilos.saldoLegenda}>
              <span>Atende {Math.floor(parte * 100)}% do pedido</span>
              {disponivel < pedida ? <span data-tom="falta">Faltam {qtd(String(pedida - disponivel), unidade)}</span> : <span data-tom="ok">Dá para atender tudo</span>}
            </p>
          </> : <>
            <div className={estilos.saldoNumeros}>
              <div><span>Itens que o estoque atende</span><strong>{atendidos} de {dados?.itens.length ?? 0}</strong></div>
            </div>
            <ul className={estilos.linhasDoSaldo}>
              {dados?.itens.map((l) => { const texto = textoDaLinha(l); return <li key={l.itemDoPedidoId} data-tom={tomDaLinha(l)}>
                <span title={l.descricao}>{l.descricao}</span>
                {origem === "misto" ? <span>Separa {qtd(l.atende, l.unidadePedida ?? "un")}<small>Cota {qtd(Number(l.quantidadePedida) - Number(l.atende), l.unidadePedida ?? "un")}</small></span>
                  : <span>{texto.atende}{texto.porque ? <small>{texto.porque}</small> : null}</span>}
              </li>; })}
            </ul>
          </>}
    </div>
    <fieldset className={estilos.opcoes} data-analise disabled={envio.enviando}>
      <legend>O que fazer</legend>
      {misto ? <label className={estilos.opcao}>
        <input type="radio" name="origem" value="misto" checked={origem === "misto"} onChange={() => setEscolha("misto")} />
        <i aria-hidden="true"><Box size={18} {...ICONE} /></i>
        <span><strong><span className={estilos.noComputador}>Usar o estoque e comprar o resto</span><span className={estilos.soNoCelular}>Usar e comprar o resto</span></strong>
          <small>{unico ? `Separa ${qtd(unico.atende, unidade)} e cota ${qtd(pedida - Number(unico.atende), unidade)}` : "Separa o disponível e cota só o que falta"}</small></span>
        <span className={estilos.marcador} aria-hidden="true" />
      </label> : <label className={estilos.opcao}>
        <input type="radio" name="origem" value="estoque" checked={origem === "estoque"} disabled={!estoque.disponivel} onChange={() => setEscolha("estoque")} />
        <i aria-hidden="true"><Box size={18} {...ICONE} /></i>
        <span><strong>Usar o estoque</strong><small>{estoque.texto}</small></span>
        <span className={estilos.marcador} aria-hidden="true" />
      </label>}
      <label className={estilos.opcao}>
        <input type="radio" name="origem" value="aquisicao" checked={origem === "aquisicao"} onChange={() => setEscolha("aquisicao")} />
        <i aria-hidden="true"><Banknote size={18} {...ICONE} /></i>
        <span><strong>Comprar tudo</strong><small>{unico ? `Cota os ${qtd(unico.quantidadePedida, unidade)} e não mexe no estoque` : "Segue para Cotações e não mexe no estoque"}</small></span>
        <span className={estilos.marcador} aria-hidden="true" />
      </label>
    </fieldset>
  </ModalPadrao>;
}

export function RestanteDaCompra({ pedido }: { pedido: PedidoDeCompra }) {
  if (!pedido.escopoCompra) return null;
  return <div className={estilos.saldo}>
    <strong>Comprar apenas o restante</strong>
    <ul className={estilos.linhasDoSaldo}>{pedido.itens.filter((i) => Number(i.quantidadeComprar) > 0).map((i) =>
      <li key={i.id}><span title={i.descricao}>{i.descricao}</span><span>{quantidadeLegivel(i.quantidadeComprar!, i.unidade)}</span></li>)}</ul>
  </div>;
}

/* ---------- 01I · Nova cotação ---------- */

export function JanelaCotacao({ opcoes, podeCadastrarFornecedor, aoFornecedorNovo, ...p }: JanelaDoPedido & { opcoes: OpcoesDeCompraResposta; podeCadastrarFornecedor: boolean; aoFornecedorNovo: () => void }) {
  const { pedido } = p;
  const [fornecedores, setFornecedores] = useState(opcoes.fornecedores);
  const [fornecedor, setFornecedor] = useState("");
  const [valor, setValor] = useState("");
  const [frete, setFrete] = useState("");
  const [prazo, setPrazo] = useState("");
  const [condicoes, setCondicoes] = useState("");
  const [escopoConfirmado, setEscopoConfirmado] = useState<string | null>(null);
  const [arquivo, setArquivo] = useState<File | null>(null);
  const [erros, setErros] = useState<Record<string, string>>({});
  const [recusa, setRecusa] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);
  const [cadastrando, setCadastrando] = useState(false);
  const total = Number(decimalDigitado(valor) ?? 0) + Number(decimalDigitado(frete) ?? 0);
  const comMoeda = (texto: string, mudar: (v: string) => void) => () => { const d = decimalDigitado(texto); if (d) mudar(valorEmReais(d) ?? texto); };

  async function salvar(evento: FormEvent) {
    evento.preventDefault();
    const porCampo: Record<string, string> = {};
    const v = decimalDigitado(valor);
    const f = frete.trim() ? decimalDigitado(frete) : null;
    const dias = prazo.trim() ? Number(prazo.trim()) : null;
    if (!fornecedor) porCampo.fornecedorId = "Escolha o fornecedor.";
    if (!v || Number(v) <= 0) porCampo.valor = "Informe o valor, como 1.450,00.";
    if (frete.trim() && f === null) porCampo.valorFrete = "Informe o frete, como 120,00.";
    if (dias !== null && (dias < 1 || dias > 365)) porCampo.prazoEntregaDias = "De 1 a 365 dias úteis.";
    if (pedido.escopoCompra && escopoConfirmado !== pedido.escopoCompra) {
      porCampo.escopoCompra = "Confirme que a cotação inclui só o restante a comprar.";
    }
    const problema = arquivo ? problemaDoArquivo(arquivo) : "Anexe a cotação.";
    if (problema) porCampo.arquivo = problema.charAt(0).toUpperCase() + problema.slice(1);
    setErros(porCampo);
    if (Object.keys(porCampo).length) return;
    const form = new FormData();
    form.set("fornecedorId", fornecedor);
    if (escopoConfirmado) form.set("escopoCompra", escopoConfirmado);
    form.set("valor", v!);
    if (f) form.set("valorFrete", f);
    if (dias !== null) form.set("prazoEntregaDias", String(dias));
    if (condicoes.trim()) form.set("condicoesPagamento", condicoes.trim());
    form.set("arquivo", arquivo!);
    setEnviando(true); setRecusa(null);
    const r = await enviarComArquivo(`${caminhoDoPedido(pedido.id)}/cotacoes`, form);
    setEnviando(false);
    if (r.ok) { p.aoMudar(r.dados, "Cotação registrada."); return; }
    setErros(r.erro.porCampo); setRecusa(r.erro.mensagem);
  }

  return <><ModalPadrao titulo="Nova cotação" subtitulo={subtituloDe(pedido)} icone={FileText} aoFechar={p.aoFechar} onSubmit={salvar}
    rodape={<><Cancelar /><button type="submit" className={m.primario} disabled={enviando}><Check size={16} {...ICONE} />
      {enviando ? "Enviando…" : <><span className={estilos.noComputador}>Registrar cotação</span><span className={estilos.soNoCelular}>Registrar</span></>}</button></>}>
    <Recusa texto={recusa} />
    <RestanteDaCompra pedido={pedido} />
    <div className={estilos.destaque}>
      <div><strong>Total da cotação</strong><span>Valor com frete</span></div>
      <span className={estilos.valor} aria-live="polite">{valorEmReais(total.toFixed(2))}</span>
    </div>
    <div className={estilos.comBotao}>
      <CampoDeSelecao id="cotacao-fornecedor" rotulo="Fornecedor" icone={Building2} valor={fornecedor} aoMudar={setFornecedor} erro={erros.fornecedorId}
        placeholder={fornecedores.length ? "Selecione o fornecedor" : "Nenhum fornecedor ativo"}
        opcoes={fornecedores.map((f) => ({ value: f.id, label: f.nomeFantasia ?? f.nome, icone: Building2 }))} />
      {podeCadastrarFornecedor ? <button type="button" className={m.secundario} onClick={() => setCadastrando(true)}><Plus size={16} {...ICONE} />Novo fornecedor</button> : null}
    </div>
    <div className={estilos.duas}>
      <CampoDeTexto id="cotacao-valor" rotulo="Valor" icone={Banknote} inputMode="decimal" autoComplete="off" placeholder="R$ 0,00" value={valor} erro={erros.valor} onChange={(e) => setValor(e.target.value)} onBlur={comMoeda(valor, setValor)} />
      <CampoDeTexto id="cotacao-frete" rotulo="Frete" icone={Package} inputMode="decimal" autoComplete="off" placeholder="Grátis" value={frete} erro={erros.valorFrete} onChange={(e) => setFrete(e.target.value)} onBlur={comMoeda(frete, setFrete)} />
      <CampoDeTexto id="cotacao-prazo" rotulo="Prazo de entrega" icone={Clock} inputMode="numeric" autoComplete="off" placeholder="Dias úteis" value={prazo} erro={erros.prazoEntregaDias} onChange={(e) => setPrazo(e.target.value.replace(/\D/g, "").slice(0, 3))} />
      <CampoDeTexto id="cotacao-condicoes" rotulo="Condição de pagamento" icone={CreditCard} maxLength={500} autoComplete="off" placeholder="À vista no PIX" value={condicoes} erro={erros.condicoesPagamento} onChange={(e) => setCondicoes(e.target.value)} />
    </div>
    {pedido.escopoCompra && <div className={estilos.confirmacaoCotacao}>
      <label className={estilos.entradaOpcao}>
        <input className={estilos.caixaSelecao} type="checkbox" required disabled={enviando}
          checked={escopoConfirmado === pedido.escopoCompra} aria-invalid={erros.escopoCompra ? true : undefined}
          aria-describedby={erros.escopoCompra ? "erro-escopo-compra" : undefined}
          onChange={(ev) => {
            setEscopoConfirmado(ev.target.checked ? pedido.escopoCompra ?? null : null);
            setErros((atuais) => semErro(atuais, "escopoCompra"));
          }} />
        Confirmo que a cotação inclui só o restante a comprar.
      </label>
      {erros.escopoCompra && <span className={m.erro} id="erro-escopo-compra" role="alert">{erros.escopoCompra}</span>}
    </div>}
    <AreaDeArquivo arquivo={arquivo} aoEscolher={setArquivo} titulo="Arraste a cotação ou clique para escolher" tituloNoCelular="Arraste ou escolha a cotação"
      apoio="Obrigatório · PDF, JPG ou PNG até 25 MB" aceita={tiposDeArquivoDeCompra.join(",")} rotulo="Arquivo da cotação" erro={erros.arquivo} desabilitado={enviando} />
  </ModalPadrao>
  {/* Fora do <form> da cotação: um formulário dentro do outro recarregava a página ao enviar. */}
  {cadastrando ? <FornecedorForm aoCancelar={() => setCadastrando(false)} aoSalvar={(novo: Fornecedor) => {
    setFornecedores((atuais) => [...atuais, { id: novo.id, nome: novo.nome, nomeFantasia: novo.nomeFantasia }]);
    setFornecedor(novo.id); setCadastrando(false); aoFornecedorNovo();
  }} /> : null}
  </>;
}

/* ---------- 01J · Aprovar compra ---------- */

export function JanelaAprovar({ aoDevolver, ...p }: JanelaDoPedido & { aoDevolver: () => void }) {
  const { pedido } = p;
  const envio = useEnvio(p);
  const escolhida = pedido.cotacoes.find((c) => c.id === pedido.cotacaoSelecionadaId);
  const maior = Math.max(...pedido.cotacoes.map((c) => Number(c.valorTotal)), 1);
  const comparacao = pedido.escopoCompra ? null : comparacaoComOrcado(pedido.valorOrcado, escolhida?.valorTotal ?? null);
  const semDiferenca = comparacao && Number(pedido.valorOrcado) === Number(escolhida?.valorTotal);
  const prazo = prazoDaJanela(pedido, hojeEmManaus());
  const destino = pedido.destino.tipo === "obra" ? { rotulo: "Projeto", nome: pedido.destino.obra?.nome, Icone: FolderOpen }
    : pedido.destino.tipo === "cliente" ? { rotulo: "Cliente", nome: pedido.destino.cliente?.nome, Icone: Users }
      : pedido.destino.tipo === "estoque" ? { rotulo: "Destino", nome: "Estoque", Icone: Package }
      : { rotulo: "Destino", nome: "Uso interno", Icone: Building2 };
  const pode = (a: PedidoDeCompra["acoesPermitidas"][number]) => pedido.acoesPermitidas.includes(a);
  const condicoes = escolhida ? [escolhida.prazoEntregaDias ? `${escolhida.prazoEntregaDias} dias úteis` : null, escolhida.condicoesPagamento].filter(Boolean).join(" · ") : "";

  return <ModalPadrao titulo="Aprovar compra" subtitulo={subtituloDe(pedido)} icone={ShieldCheck} aoFechar={p.aoFechar} rodapeEntre={false}
    onSubmit={(e: FormEvent) => { e.preventDefault(); void envio.agir({ acao: "aprovar" }); }}
    rodape={<>
      {pode("revisar") ? <button type="button" className={`${m.texto} ${estilos.textoPerigo}`} disabled={envio.enviando} onClick={aoDevolver}>
        <span className={estilos.noComputador}>Devolver para cotação</span><span className={estilos.soNoCelular}>Devolver</span></button> : <Cancelar />}
      {pode("aprovar") ? <button type="submit" className={m.primario} disabled={envio.enviando}><Check size={16} {...ICONE} />Aprovar compra</button> : null}
    </>}>
    <Recusa texto={envio.erro} />
    {escolhida ? <div className={estilos.heroi}>
      <div className={estilos.heroiTopo}>
        <i aria-hidden="true"><Building2 size={18} {...ICONE} /></i>
        <div><strong>{escolhida.fornecedor.nome}</strong>{condicoes ? <span>{condicoes}</span> : null}</div>
      </div>
      <div className={estilos.heroiValor}>
        <strong>{dinheiro(escolhida.valorTotal)}</strong>
        {comparacao && !semDiferenca ? <span>{comparacao.abaixo ? <ArrowDown size={14} {...ICONE} /> : <ArrowUp size={14} {...ICONE} />}{comparacao.diferenca} {comparacao.abaixo ? "abaixo" : "acima"} do orçado</span> : null}
      </div>
    </div> : <p className={`${m.aviso} ${m.avisoErro}`}><CircleAlert size={16} {...ICONE} />Este pedido está sem cotação escolhida.</p>}
    <RestanteDaCompra pedido={pedido} />
    {pedido.cotacoes.length > 1 ? <div className={estilos.comparado}>
      <p className={estilos.secaoTitulo}>Comparado com</p>
      <ul>
        {[...pedido.cotacoes].sort((a, b) => Number(a.valorTotal) - Number(b.valorTotal)).map((c) => <li key={c.id} data-escolhida={c.id === escolhida?.id ? "true" : undefined}>
          <p><span>{c.fornecedor.nome}</span><em>{dinheiro(c.valorTotal)}</em></p>
          <span className={estilos.barra} aria-hidden="true"><i style={{ width: `${(Number(c.valorTotal) / maior) * 100}%` }} /></span>
        </li>)}
      </ul>
    </div> : null}
    <dl className={estilos.linhas}>
      <div><dt><destino.Icone size={16} {...ICONE} />{destino.rotulo}</dt><dd>{destino.nome ?? "-"}</dd></div>
      <div><dt><User size={16} {...ICONE} />Pedido por</dt><dd>{pedido.solicitante.nome}</dd></div>
      {prazo ? <div><dt><CircleAlert size={16} {...ICONE} />Prazo</dt><dd data-tom={prazo.tom}>{prazo.texto}</dd></div> : null}
    </dl>
    <p className={m.aviso}><CreditCard size={16} {...ICONE} />Ao aprovar, a conta entra em Contas a pagar no Financeiro.</p>
  </ModalPadrao>;
}

/* ---------- 01K · Registrar pagamento ---------- */

const ICONE_DA_FORMA: Record<FormaDePagamento, typeof CreditCard> = { pix: QrCode, boleto: ReceiptText, cartao_credito: CreditCard, transferencia: Landmark };

export function JanelaPagamento(p: JanelaDoPedido) {
  const { pedido } = p;
  const envio = useEnvio(p);
  const escolhida = pedido.cotacoes.find((c) => c.id === pedido.cotacaoSelecionadaId);
  const [forma, setForma] = useState<FormaDePagamento | "">("");
  const [pagoEm, setPagoEm] = useState(hojeEmManaus());
  const [banco, setBanco] = useState("");
  const [confirmado, confirmar] = useState("");
  const [arquivo, setArquivo] = useState<File | null>(null);
  const [erros, setErros] = useState<Record<string, string>>({});
  const dados = pedido.opcoesPagamento;
  const [manter, setManter] = useState(false);
  const [substituir, setSubstituir] = useState("");
  const atual = manter && dados?.comprovante ? dados.comprovante : pedido.comprovantePendente ?? dados?.comprovante;
  const trocar = dados?.comprovante && (arquivo || atual !== dados.comprovante) ? dados.comprovante : null;
  const seguir = pedido.acoesPermitidas.includes("seguir_para_retirada");
  const podePagar = pedido.acoesPermitidas.includes("registrar_pagamento") && dados && dados.contas.length > 0;
  const divergente = dados && dados.valor !== pedido.valorCotado;
  const empresa = pedido.empresa === "waze" ? "Waze" : "Plugga";

  async function salvar(evento: FormEvent) {
    evento.preventDefault();
    if (envio.enviando) return;
    if (seguir) { await envio.agir({ acao: "seguir_para_retirada" }); return; }
    if (!podePagar || !dados) return;
    const novos: Record<string, string> = {};
    if (!forma) novos.forma = "Escolha a forma de pagamento.";
    if (!pagoEm || pagoEm > hojeEmManaus()) novos.dia = "Informe uma data até hoje.";
    if (!dados.contas.some((c) => c.id === banco)) novos.banco = "Escolha o banco.";
    if (divergente && confirmado !== dados.valor) novos.valor = "Confirme o valor da conta.";
    const problema = arquivo ? problemaDoArquivo(arquivo) : null;
    if (problema) novos.arquivo = problema;
    if (trocar && substituir !== trocar.id) novos.troca = "Confirme a troca do comprovante.";
    if (!arquivo && !atual?.id) novos.arquivo = "Anexe o comprovante do pagamento.";
    setErros(novos);
    if (!forma || Object.keys(novos).length) return;
    envio.setErro(null);
    let comprovanteId = atual?.id;
    if (arquivo) {
      const form = new FormData(); form.set("arquivo", arquivo);
      envio.setEnviando(true);
      const enviado = await enviarComArquivo(`${caminhoDoPedido(pedido.id)}/comprovante`, form);
      if (!enviado.ok) {
        envio.setEnviando(false);
        envio.setErro(enviado.erro.mensagem);
        if (enviado.erro.codigo === "CONFLITO_ESTADO") {
          const novo = await buscarPedido(pedido.id);
          if (novo.ok) p.aoRecarregar(novo.dados);
        }
        return;
      }
      setArquivo(null);
      p.aoRecarregar(enviado.dados);
      comprovanteId = enviado.dados.comprovantePendente?.id;
    }
    if (!comprovanteId) { envio.setEnviando(false); envio.setErro("Confira o comprovante do pedido."); return; }
    await envio.agir({ acao: "registrar_pagamento", forma, pagoEm, contaCorrenteId: banco, comprovanteId,
      anexoFinanceiroEsperado: dados.comprovante?.id ?? null, valorEsperado: dados.valor, confirmaDiferenca: confirmado === dados.valor });
  }

  return <ModalPadrao titulo={seguir ? "Seguir para Retirada" : "Registrar pagamento"} subtitulo={`${numeroDoPedido(pedido.numero)} · Compra da ${empresa === "Waze" ? "Waze Energia" : empresa}`}
    icone={CircleCheck} larguraDoModal={608} larguraNoMobile={358} aoFechar={p.aoFechar} onSubmit={salvar}
    rodape={<><Cancelar />{(seguir || podePagar) && <button type="submit" className={`${m.primario} ${estilos.registrar}`} disabled={envio.enviando}>
      <Check size={16} {...ICONE} />{envio.enviando ? "Registrando…" : seguir ? "Seguir para Retirada" :
        <><span className={estilos.noComputador}>Registrar pagamento</span><span className={estilos.soNoCelular}>Registrar</span></>}
    </button>}</>}>
    <Recusa texto={envio.erro} />
    {seguir ? <p>O Financeiro já pagou esta conta. O pedido seguirá sem nova baixa.</p>
      : !dados || !podePagar ? <p role="status">{dados ? "Não há conta corrente ativa para esta empresa." : "Confira a conta e sua permissão em Contas a pagar."}</p>
      : <>
        <div className={`${estilos.destaque} ${estilos.pagamento}`}>
          <div><strong title={pedido.titulo}>{pedido.titulo}</strong><span className={estilos.vencimento}><span>{escolhida?.fornecedor.nome}</span> · vence em {diaCurto(dados.vencimento)}</span></div>
          <span className={estilos.valor}>{valorEmReais(dados.valor)}</span>
        </div>
        {divergente && <div className={m.campo}>
          <label><input type="checkbox" checked={confirmado === dados.valor} onChange={(e) => confirmar(e.target.checked ? dados.valor : "")} /> Confirmo o pagamento de {valorEmReais(dados.valor)}. A cotação foi de {valorEmReais(pedido.valorCotado)}.</label>
          {erros.valor && <span className={m.erro} role="alert">{erros.valor}</span>}
        </div>}
        <div className={estilos.duas}>
          <div className={m.campo}>
            <label htmlFor="pago-em">Pago em</label>
            <CampoDeData id="pago-em" rotulo="Pago em" valor={pagoEm} aoMudar={(d) => { setPagoEm(d); setErros(semErro(erros, "dia")); }}
              max={hojeEmManaus()} entregaForaDoLimite mostrarErro={false} invalido={Boolean(erros.dia)} desabilitado={envio.enviando} />
            {erros.dia && <span className={m.erro} role="alert">{erros.dia}</span>}
          </div>
          <CampoDeSelecao id="pagamento-forma" rotulo="Forma de pagamento" icone={CreditCard} valor={forma} aoMudar={(v) => { setForma(v as FormaDePagamento); setErros(semErro(erros, "forma")); }} erro={erros.forma}
            desabilitado={envio.enviando} opcoes={formasDePagamento.map((f) => ({ value: f, label: rotulosDaFormaDePagamento[f], icone: ICONE_DA_FORMA[f] }))} />
        </div>
        <BancosDoPedido contas={dados.contas} empresa={empresa} valor={banco} escolher={(id) => { setBanco(id); setErros(semErro(erros, "banco")); }} bloqueado={envio.enviando} erro={erros.banco} />
        <AreaDeArquivo arquivo={arquivo} aoEscolher={(a) => { setArquivo(a); setSubstituir(""); setErros(semErro(erros, "arquivo")); }} atual={atual ? { titulo: atual.nome, apoio: "Comprovante anexado · clique para trocar" } : undefined}
          titulo="Arraste o comprovante ou clique para escolher" tituloNoCelular="Arraste ou escolha o comprovante"
          apoio={`Obrigatório · PDF, JPG ou PNG até ${ARQUIVO_DE_COMPRA_MAX_BYTES / 1024 / 1024} MB`} aceita={tiposDeArquivoDeCompra.join(",")} rotulo="Comprovante do pagamento" erro={erros.arquivo} desabilitado={envio.enviando} />
        {pedido.comprovantePendente && <a className={m.texto} href={urlDoArquivo(pedido.comprovantePendente.url)} target="_blank" rel="noopener noreferrer">Abrir o comprovante anexado</a>}
        {dados.comprovante && pedido.comprovantePendente && !arquivo && <label>
          <input type="checkbox" disabled={envio.enviando} checked={manter} onChange={(e) => { setManter(e.target.checked); setSubstituir(""); }} /> Usar {dados.comprovante.nome} do Financeiro
        </label>}
        {trocar && <div className={m.campo}>
          <label><input type="checkbox" disabled={envio.enviando} checked={substituir === trocar.id} onChange={(e) => { setSubstituir(e.target.checked ? trocar.id : ""); setErros(semErro(erros, "troca")); }} /> Substituir {trocar.nome} no Financeiro ao pagar</label>
          {erros.troca && <span role="alert" className={m.erro}>{erros.troca}</span>}
        </div>}
      </>}
  </ModalPadrao>;
}

/* ---------- 01L · Confirmar retirada ---------- */

const milesimos = (valor: string | number) => Math.round(Number(valor) * 1000);
const quantidadePt = (q: number) => (q / 1000).toLocaleString("pt-BR");

function itensPendentes(pedido: PedidoDeCompra) {
  const totais = new Map<string, number>();
  for (const entrega of pedido.recebimentos ?? []) {
    for (const l of entrega.linhas) {
      const reserva = milesimos(l.daReserva ?? 0);
      const chave = l.itemDoPedidoId;
      totais.set(chave, (totais.get(chave) ?? 0) + milesimos(l.quantidade) - reserva);
      totais.set(chave + "-reserva", (totais.get(chave + "-reserva") ?? 0) + reserva);
    }
  }
  return pedido.itens.flatMap((i) => {
    const parcela = (reserva: boolean, quantidade: string) => {
      const id = reserva ? i.id + "-reserva" : i.id;
      const recebido = totais.get(id) ?? 0;
      return { ...i, id, linha: i.id, reserva, quantidade, recebido, saldo: milesimos(quantidade) - recebido };
    };
    return [parcela(true, i.quantidadeReservada ?? "0"), parcela(false, i.quantidadeComprar ?? i.quantidade)];
  }).filter((i) => i.saldo > 0);
}

function avisoDaFalta(faltas: { descricao: string; falta: number; unidade: string | null }[]) {
  if (faltas.length > 1) return `Faltam materiais de ${faltas.length} itens. O pedido continua em Retirada até chegarem.`;
  const item = faltas[0];
  if (!item) return null;
  const unidade = item.unidade ?? "un";
  const nome = item.descricao.toLocaleLowerCase("pt-BR");
  const plural = item.falta > 1000 && /^[a-zá-ú]+[aoe]$/i.test(nome);
  const material = unidade === "un" && (plural || item.falta === 1000)
    ? `${quantidadePt(item.falta)} ${nome}${plural ? "s" : ""}`
    : `${quantidadePt(item.falta)} ${unidade} de ${nome}`;
  return item.falta > 1000 ? `Faltam ${material}. O pedido continua em Retirada até chegarem.`
    : `Falta ${material}. O pedido continua em Retirada até chegar.`;
}

export function JanelaRetirada(p: JanelaDoPedido) {
  const { pedido } = p;
  const envio = useEnvio(p);
  const doEstoque = pedido.origemAtendimento === "estoque";
  const reposicao = pedido.destino.tipo === "estoque";
  const escolhida = pedido.cotacoes.find((c) => c.id === pedido.cotacaoSelecionadaId);
  const itens = itensPendentes(pedido);
  const notas = pedido.notas ?? [];
  const [operacaoId] = useState(() => crypto.randomUUID());
  const [recebidoEm, setRecebidoEm] = useState(() => hojeEmManaus());
  const [notaId, setNotaId] = useState("");
  const [arquivo, setArquivo] = useState<File | null>(null);
  const [valor, setValor] = useState(() => notas.length ? "" : valorEmReais(pedido.valorCotado) ?? "");
  const [confirmarDiferenca, setConfirmarDiferenca] = useState(false);
  const [quantidades, setQuantidades] = useState<Record<string, string>>(() => Object.fromEntries(itens.map((i) => [i.id, quantidadePt(i.saldo)])));
  const [digitadas, setDigitadas] = useState<Record<string, string>>({});
  const [aproveitar, setAproveitar] = useState<Record<string, boolean>>({});
  const [entrada, setEntrada] = useState<EstadoDaEntrada>(() => doEstoque ? {} : entradaInicial(pedido));
  const [erros, setErros] = useState<Record<string, string>>({});
  const vinculados = doEstoque ? [] : itensComVinculo(pedido);
  const destino = reposicao ? "o estoque" : pedido.destino.obra?.nome ?? pedido.destino.cliente?.nome ?? "uso interno";
  const mudarEntrada = (id: string, parcial: Partial<EstadoDaEntrada[string]>) => setEntrada((e) => ({ ...e, [id]: { ...e[id]!, ...parcial } }));
  const diferenca = envio.porCampo.confirmarDiferenca;
  function reverDiferenca() {
    setConfirmarDiferenca(false);
    if (diferenca) { envio.setPorCampo({}); envio.setErro(null); }
  }
  const manual = new Map(Object.entries(pedido.entradasDisponiveis ?? {}).map(([id, valor]) => [id, milesimos(valor)]));
  const entradas: EstadoDaEntrada = {};
  const parcelas = itens.map((i) => {
    const texto = quantidades[i.id] ?? "";
    const numero = numeroDigitado(texto);
    const chegou = milesimos(numero ?? 0);
    const estoque = i.reserva ? null : i.itemDeEstoque?.id;
    const disponivel = estoque ? manual.get(estoque) ?? 0 : 0;
    const usar = aproveitar[i.id] ? Math.min(chegou, disponivel) : 0;
    if (estoque) manual.set(estoque, disponivel - usar);
    const nova = chegou - usar;
    const e = entrada[i.id];
    if (nova && e) {
      const digitada = digitadas[i.id];
      const qtd = numeroDigitado(digitada ?? quantidadePt(nova));
      entradas[i.id] = { ...e, quantidade: qtd === null ? "" : String(qtd).replace(".", ",") };
    }
    return { ...i, texto, chegou, disponivel, usar, nova, falta: i.saldo - chegou, invalida: numero === null || chegou > i.saldo };
  });
  const comFornecedor = !doEstoque && parcelas.some((i) => !i.reserva && i.chegou > 0);
  const novaNota = comFornecedor && !notaId;
  const aviso = avisoDaFalta(parcelas.filter((i) => i.falta > 0));

  function salvar(evento: FormEvent) {
    evento.preventDefault();
    const novos: Record<string, string> = {};
    const hoje = hojeEmManaus();
    if (!recebidoEm) novos.recebidoEm = "Informe o dia do recebimento.";
    else if (recebidoEm > hoje) novos.recebidoEm = "O recebimento não pode ser numa data futura.";
    else if (recebidoEm < hojeEmManaus(new Date(pedido.createdAt))) novos.recebidoEm = "Não pode ser antes da abertura do pedido.";
    const linhas = pedido.itens.flatMap(({ id }) => {
      const compra = parcelas.find((i) => i.id === id);
      const reserva = parcelas.find((i) => i.linha === id && i.reserva)?.chegou ?? 0;
      const total = (compra?.chegou ?? 0) + reserva;
      return total > 0 ? [{
        itemDoPedidoId: id, quantidade: String(total / 1000),
        ...(reserva && { daReserva: String(reserva / 1000) }),
        ...(compra?.usar && { aproveitada: String(compra.usar / 1000) }),
      }] : [];
    });
    if (!linhas.length) novos.itens = "Selecione o que chegou.";
    for (const i of parcelas) {
      if (i.invalida) novos[i.id] = `Informe uma quantidade de 0 a ${quantidadePt(i.saldo)}.`;
      const e = entradas[i.id];
      if (e?.marcado && milesimos(numeroDigitado(e.quantidade) ?? 0) > i.nova) novos[`${i.id}-quantidade`] = "Use apenas o que chegou e ainda não entrou.";
    }
    const v = decimalDigitado(valor);
    if (novaNota && (!v || Number(v) <= 0)) novos.valor = "Informe o valor da nota, como 1.450,00.";
    if (novaNota && arquivo) {
      if (arquivo.size > ARQUIVO_DE_COMPRA_MAX_BYTES) novos.arquivo = "O arquivo passa de 25 MB.";
      else if (!/\.xml$/i.test(arquivo.name) && problemaDoArquivo(arquivo)) novos.arquivo = "Envie PDF, XML, JPG ou PNG.";
    }
    const noEstoque = entradaDoRecebimento(entradas);
    Object.assign(novos, noEstoque.erros);
    setErros(novos);
    if (Object.keys(novos).length) return;
    void envio.agir({
      acao: "confirmar_recebimento", operacaoId, versao: pedido.recebimentos?.length ?? 0, recebidoEm, linhas,
      ...(novaNota ? { valorFaturado: v! } : comFornecedor && notaId ? { notaId } : {}),
      ...(diferenca && confirmarDiferenca && { confirmarDiferenca }),
      ...(noEstoque.entrada ? { entradaNoEstoque: noEstoque.entrada } : {}),
    }, novaNota ? arquivo ?? undefined : undefined);
  }

  return <ModalPadrao titulo="Confirmar retirada" subtitulo={subtituloDe(pedido)} icone={MapPin} aoFechar={p.aoFechar} onSubmit={salvar}
    rodape={<><Cancelar /><button type="submit" className={m.primario} disabled={envio.enviando}><Check size={16} {...ICONE} />Confirmar retirada</button></>}>
    <Recusa texto={envio.erro} />
    <div className={`${estilos.destaque} ${estilos.destaqueComIcone} ${estilos.retirada}`}>
      <i aria-hidden="true">{doEstoque ? <Box size={18} {...ICONE} /> : <Building2 size={18} {...ICONE} />}</i>
      <div><strong>{doEstoque ? "Do estoque" : escolhida?.fornecedor.nome ?? "Fornecedor"}</strong><span>Para {destino}</span></div>
      {!doEstoque && pedido.valorCotado ? <span className={estilos.valor}>{dinheiro(pedido.valorCotado)}</span> : null}
    </div>
    <div className={estilos.secao}>
      <p className={estilos.secaoTitulo}>O que chegou</p>
      <ul className={estilos.chegou}>
        {parcelas.map((i) => {
          const vinculado = vinculados.some((v) => v.id === i.id);
          const e = entradas[i.id];
          const unidade = i.unidade ?? "un";
          const seletor = unidade === "un" && i.saldo % 1000 === 0 && i.saldo <= 100000;
          const fonte = pedido.escopoCompra ? i.reserva ? "Estoque" : "Fornecedor" : null;
          const rotulo = `Quantidade recebida de ${i.descricao}${fonte ? " · " + fonte : ""}`;
          function mudar(texto: string) {
            setQuantidades({ ...quantidades, [i.id]: texto });
            setDigitadas(semErro(digitadas, i.id));
            reverDiferenca();
            setErros({});
          }
          return <li key={i.id}>
            <div className={estilos.chegouTopo}>
              <label>
                <input className={estilos.caixaSelecao} type="checkbox" disabled={envio.enviando} checked={i.chegou > 0} onChange={(ev) => mudar(ev.target.checked ? quantidadePt(i.saldo) : "0")} />
                <span title={i.descricao}>{fonte && <strong>{fonte} · </strong>}{i.descricao}</span>
              </label>
              <div className={estilos.quantidadeDoItem} data-falta={i.falta !== 0}>
                {seletor ? <>
                  <select aria-label={rotulo} value={i.texto} onChange={(ev) => mudar(ev.target.value)}>
                    {Array.from({ length: i.saldo / 1000 + 1 }, (_, n) => <option key={n} value={n}>{n} de {i.saldo / 1000}</option>)}
                  </select>
                  <ChevronDown size={14} {...ICONE} />
                </> : <>
                  <input aria-label={rotulo} inputMode="decimal" autoComplete="off" value={i.texto}
                    onBlur={() => { if (!i.invalida) setQuantidades((atuais) => ({ ...atuais, [i.id]: quantidadePt(i.chegou) })); }} onChange={(ev) => mudar(ev.target.value)} />
                  <span>de {quantidadeLegivel(String(i.saldo / 1000), unidade)}</span>
                </>}
              </div>
            </div>
            {i.recebido > 0 && <small>Já recebido {quantidadePt(i.recebido)} de {quantidadeLegivel(i.quantidade, unidade)}</small>}
            {erros[i.id] && <span className={m.erro} role="alert">{erros[i.id]}</span>}
            {vinculado && i.disponivel > 0 && i.chegou > 0 && <label className={estilos.entradaOpcao}>
              <input className={estilos.caixaSelecao} type="checkbox" disabled={envio.enviando} checked={!!i.usar} onChange={(ev) => { setAproveitar({ ...aproveitar, [i.id]: ev.target.checked }); setDigitadas(semErro(digitadas, i.id)); }} />
              Aproveitar {quantidadePt(Math.min(i.disponivel, i.chegou))} {unidade} da entrada manual
            </label>}
            {vinculado && e && !reposicao && <label className={estilos.entradaOpcao}>
              <input className={estilos.caixaSelecao} type="checkbox" disabled={envio.enviando} checked={e.marcado} aria-label={`Dar entrada no estoque de ${i.descricao}`} onChange={(ev) => mudarEntrada(i.id, { marcado: ev.target.checked })} />
              Dar entrada no estoque
            </label>}
            {vinculado && e?.marcado ? <div className={estilos.camposDaEntrada}>
              <label className={estilos.campoCurto}><span>Entrou no estoque</span>
                <div data-erro={erros[`${i.id}-quantidade`] ? "true" : undefined}><input inputMode="decimal" readOnly={reposicao} autoComplete="off" value={digitadas[i.id] ?? e.quantidade} onChange={(ev) => setDigitadas({ ...digitadas, [i.id]: ev.target.value })} aria-invalid={erros[`${i.id}-quantidade`] ? true : undefined} /><em>{unidade}</em></div>
                {erros[`${i.id}-quantidade`] ? <span className={m.erro} role="alert">{comInicialMaiuscula(erros[`${i.id}-quantidade`]!)}</span> : null}
              </label>
              <label className={estilos.campoCurto}><span>Custo unitário</span>
                <div data-erro={erros[`${i.id}-custo`] ? "true" : undefined}><em>R$</em><input inputMode="decimal" autoComplete="off" placeholder="0,00" value={e.custo} onChange={(ev) => mudarEntrada(i.id, { custo: ev.target.value })} aria-invalid={erros[`${i.id}-custo`] ? true : undefined} /></div>
                {erros[`${i.id}-custo`] ? <span className={m.erro} role="alert">{comInicialMaiuscula(erros[`${i.id}-custo`]!)}</span> : null}
              </label>
            </div> : null}
          </li>;
        })}
      </ul>
    </div>
    {erros.itens && <span className={m.erro} role="alert">{erros.itens}</span>}
    {aviso && <p className={estilos.pendencia} role="status"><CircleAlert size={16} {...ICONE} />{aviso}</p>}
    {comFornecedor && notas.length > 0 && <CampoDeSelecao id="nota-retirada" rotulo="Nota fiscal" icone={ReceiptText}
      valor={notaId || "nova"} desabilitado={envio.enviando}
      aoMudar={(id) => { setNotaId(id === "nova" ? "" : id); reverDiferenca(); setErros({}); }}
      opcoes={[{ value: "nova", label: "Nova nota" }, ...notas.map((n, i) => ({
        value: n.id, label: [`Usar nota ${i + 1}`, dinheiro(n.valor), n.arquivo?.nome].filter(Boolean).join(" · "),
      }))]} />}
    <div className={novaNota ? estilos.duas : undefined}>
      <div className={m.campo}>
        <label htmlFor="retirado-em">Retirado em</label>
        <CampoDeData id="retirado-em" rotulo="Retirado em" valor={recebidoEm} aoMudar={(dia) => { setRecebidoEm(dia); setErros((atuais) => semErro(atuais, "recebidoEm")); }} min={hojeEmManaus(new Date(pedido.createdAt))} max={hojeEmManaus()} entregaForaDoLimite invalido={Boolean(erros.recebidoEm)} mostrarErro={false} />
        {erros.recebidoEm ? <span className={m.erro} role="alert">{erros.recebidoEm}</span> : null}
      </div>
      {novaNota ? <CampoDeTexto id="retirada-valor" rotulo="Valor da nota" icone={Banknote} inputMode="decimal" autoComplete="off" placeholder="R$ 0,00" value={valor} erro={erros.valor} onChange={(e) => { setValor(e.target.value); reverDiferenca(); }} onBlur={() => { const d = decimalDigitado(valor); if (d) setValor(valorEmReais(d) ?? valor); }} /> : null}
    </div>
    {novaNota && <AreaDeArquivo arquivo={arquivo} aoEscolher={setArquivo} titulo="Arraste a nota fiscal ou clique para escolher" tituloNoCelular="Escolha a nota fiscal"
      apoio="PDF, XML, JPG ou PNG até 25 MB" aceita={[...tiposDeArquivoDeCompra, ".xml"].join(",")} rotulo="Arquivo da nota fiscal" erro={erros.arquivo} desabilitado={envio.enviando} />}
    {diferenca && <label className={estilos.entradaOpcao}>
      <input type="checkbox" checked={confirmarDiferenca} required onChange={(ev) => setConfirmarDiferenca(ev.target.checked)} />
      Confirmo a diferença entre as notas e o valor pago.
    </label>}
  </ModalPadrao>;
}

/* ---------- 01M · Devolver para cotação e 01N · Cancelar pedido ---------- */

export function PopupDevolver(p: JanelaDoPedido) {
  const envio = useEnvio(p);
  const [escolha, setEscolha] = useState<string>(MOTIVOS_DA_DEVOLUCAO[0]);
  const [digitado, setDigitado] = useState("");
  const [erro, setErro] = useState<string | null>(null);
  function confirmar() {
    const motivo = motivoDaDevolucao(escolha, digitado);
    if (!motivo) { setErro("Informe o motivo."); return; }
    setErro(null);
    void envio.agir({ acao: "revisar", motivo });
  }
  return <PopupPadrao titulo="Devolver para cotação?" mensagem="O pedido volta para Cotações e o motivo fica guardado." icone={X} rotuloDaAcao="Devolver" iconeDaAcao={X}
    aoConfirmar={confirmar} aoVoltar={p.aoFechar} acaoDesabilitada={envio.enviando}>
    <div className={estilos.noPopup}>
      <Recusa texto={envio.erro} />
      <CampoDeSelecao id="devolver-motivo" rotulo="Motivo" icone={Flag} valor={escolha} aoMudar={setEscolha}
        opcoes={[...MOTIVOS_DA_DEVOLUCAO, OUTRO_MOTIVO].map((x) => ({ value: x, label: x }))} />
      {escolha === OUTRO_MOTIVO ? <CampoDeTexto id="devolver-outro" rotulo="Qual motivo" maxLength={1000} autoComplete="off" value={digitado} erro={erro} onChange={(e) => setDigitado(e.target.value)} /> : null}
    </div>
  </PopupPadrao>;
}

export function PopupCancelar(p: JanelaDoPedido) {
  const { pedido } = p;
  const envio = useEnvio(p);
  const [motivo, setMotivo] = useState("");
  const parcial = Boolean(pedido.recebimentos?.length);
  return <PopupPadrao titulo={parcial ? "Cancelar o restante?" : "Cancelar este pedido?"}
    mensagem={parcial ? `${numeroDoPedido(pedido.numero)} · As entregas já registradas serão mantidas. Não dá para desfazer.` : `${numeroDoPedido(pedido.numero)} · ${pedido.titulo} para na etapa atual. Não dá para desfazer.`}
    icone={X} rotuloDaAcao={parcial ? "Cancelar restante" : "Cancelar pedido"} iconeDaAcao={X} acaoDesabilitada={envio.enviando} aoVoltar={p.aoFechar}
    aoConfirmar={() => void envio.agir(motivo.trim() ? { acao: "cancelar", motivo: motivo.trim() } : { acao: "cancelar" })}>
    <div className={estilos.noPopup}>
      <Recusa texto={envio.erro} />
      <CampoDeTexto id="cancelar-motivo" rotulo="Motivo (opcional)" maxLength={1000} autoComplete="off" value={motivo} onChange={(e) => setMotivo(e.target.value)} />
    </div>
  </PopupPadrao>;
}
