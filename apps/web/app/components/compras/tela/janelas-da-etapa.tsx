"use client";

import { ARQUIVO_DE_COMPRA_MAX_BYTES, formasDePagamento, rotulosDaFormaDePagamento, tiposDeArquivoDeCompra, type AcaoDoPedido, type FormaDePagamento, type Fornecedor, type OpcoesDeCompraResposta, type PedidoDeCompra } from "@plugga/shared";
import { ArrowDown, ArrowRight, ArrowUp, Banknote, Box, Building2, Calendar, Check, CircleAlert, Clock, CreditCard, FileText, Flag, FolderOpen, Landmark, MapPin, Package, Plus, QrCode, ReceiptText, ShieldCheck, User, Users, X } from "lucide-react";
import { useState, type FormEvent } from "react";

import { decimalDigitado, hojeEmManaus, numeroDoPedido, quantidadeLegivel, urlDoArquivo, valorEmReais } from "../../../lib/compras";
import { motivoDaDevolucao, MOTIVOS_DA_DEVOLUCAO, OUTRO_MOTIVO, prazoDaJanela } from "../../../lib/compras-tela";
import { textoDaLinha, tomDaLinha } from "../../../lib/cobertura-do-estoque";
import { entradaDoRecebimento, entradaInicial, itensComVinculo, qtd, type EstadoDaEntrada } from "../../../lib/estoque";
import { comparacaoComOrcado, opcaoDoEstoque } from "../../../lib/ficha-do-pedido";
import { CampoDeSelecao, CampoDeTexto, estilosDoModal as m, ModalPadrao } from "../../clientes/base/modal-padrao";
import { PopupPadrao } from "../../clientes/base/popup-padrao";
import { AreaDeArquivo } from "../../financeiro/lancamentos/area-de-arquivo";
import { FornecedorForm } from "../../fornecedores/fornecedor-form";
import { FecharModal } from "../../modal";
import { CampoDeData } from "../../ui/campo-de-data";
import { enviarComArquivo, problemaDoArquivo } from "../nova-cotacao";
import { caminhoDoPedido, executarAcao } from "./acoes";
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
  async function agir(acao: AcaoDoPedido): Promise<boolean> {
    setEnviando(true); setErro(null);
    const r = await executarAcao(pedido, acao);
    setEnviando(false);
    if (r.ok) { aoMudar(r.pedido, r.aviso); return true; }
    setErro(r.erro);
    if (r.atualizado) aoRecarregar(r.atualizado);
    return false;
  }
  return { enviando, setEnviando, erro, setErro, agir };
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
  const estoque = opcaoDoEstoque(vinculados, cobertura.dados);
  const dados = typeof cobertura.dados === "object" ? cobertura.dados : null;
  const unico = dados && dados.itens.length === 1 && dados.itens[0]!.itemDeEstoque && dados.itens[0]!.motivo !== "unidade_diferente" ? dados.itens[0]! : null;
  const [escolha, setEscolha] = useState<"estoque" | "aquisicao" | null>(quemComprar ? "aquisicao" : null);
  const origem = escolha ?? (estoque.disponivel ? "estoque" : "aquisicao");
  const unidade = unico?.itemDeEstoque?.unidade ?? "un";
  const disponivel = Math.max(0, Number(unico?.disponivel ?? 0));
  const pedida = Number(unico?.quantidadePedida ?? 0);
  const parte = pedida > 0 ? Math.min(1, disponivel / pedida) : 0;
  const atendidos = dados ? dados.itens.filter((l) => l.motivo === null).length : 0;

  return <ModalPadrao titulo="Análise de estoque" subtitulo={subtituloDe(pedido)} icone={Box} aoFechar={p.aoFechar}
    onSubmit={(e: FormEvent) => { e.preventDefault(); if (cobertura.dados !== null) void envio.agir({ acao: "decidir_estoque", origem }); }}
    rodape={<><Cancelar /><button type="submit" className={m.primario} disabled={envio.enviando || cobertura.dados === null}>
      {origem === "estoque" ? <><Check size={16} {...ICONE} />Usar estoque</> : <><ArrowRight size={16} {...ICONE} /><span className={estilos.noComputador}>Continuar para cotações</span><span className={estilos.soNoCelular}>Ir para cotações</span></>}
    </button></>}>
    <Recusa texto={envio.erro} />
    <div className={estilos.saldo} aria-busy={cobertura.dados === null}>
      {cobertura.dados === null ? <p>Consultando o estoque…</p>
        : cobertura.dados === "erro" ? <p role="alert">Não foi possível consultar o estoque agora. <button type="button" className={m.texto} onClick={cobertura.tentarDeNovo}>Tentar de novo</button></p>
          : unico ? <>
            <div className={estilos.saldoNumeros}>
              <div><span>No estoque</span><strong>{qtd(String(disponivel), unidade)}</strong></div>
              <div><span>Pedido</span><strong>{qtd(unico.quantidadePedida, unidade)}</strong></div>
            </div>
            <div className={estilos.riscos} aria-hidden="true"><i style={{ width: `${parte * 100}%` }} /></div>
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
                <span title={l.descricao}>{l.descricao}</span><span>{texto.atende}{texto.porque ? <small>{texto.porque}</small> : null}</span>
              </li>; })}
            </ul>
          </>}
    </div>
    <fieldset className={estilos.opcoes} disabled={envio.enviando}>
      <legend>O que fazer</legend>
      <label className={estilos.opcao}>
        <input type="radio" name="origem" value="estoque" checked={origem === "estoque"} disabled={!estoque.disponivel} onChange={() => setEscolha("estoque")} />
        <i aria-hidden="true"><Box size={18} {...ICONE} /></i>
        <span><strong>Usar o estoque</strong><small>{estoque.texto}</small></span>
        <span className={estilos.marcador} aria-hidden="true" />
      </label>
      <label className={estilos.opcao}>
        <input type="radio" name="origem" value="aquisicao" checked={origem === "aquisicao"} onChange={() => setEscolha("aquisicao")} />
        <i aria-hidden="true"><Banknote size={18} {...ICONE} /></i>
        <span><strong>Comprar tudo</strong><small>{unico ? `Cota os ${qtd(unico.quantidadePedida, unidade)} e não mexe no estoque` : "Segue para Cotações e não mexe no estoque"}</small></span>
        <span className={estilos.marcador} aria-hidden="true" />
      </label>
    </fieldset>
  </ModalPadrao>;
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
    const problema = arquivo ? problemaDoArquivo(arquivo) : "Anexe a cotação.";
    if (problema) porCampo.arquivo = problema.charAt(0).toUpperCase() + problema.slice(1);
    setErros(porCampo);
    if (Object.keys(porCampo).length) return;
    const form = new FormData();
    form.set("fornecedorId", fornecedor);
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

  return <ModalPadrao titulo="Nova cotação" subtitulo={subtituloDe(pedido)} icone={FileText} aoFechar={p.aoFechar} onSubmit={salvar}
    rodape={<><Cancelar /><button type="submit" className={m.primario} disabled={enviando}><Check size={16} {...ICONE} />
      {enviando ? "Enviando…" : <><span className={estilos.noComputador}>Registrar cotação</span><span className={estilos.soNoCelular}>Registrar</span></>}</button></>}>
    <Recusa texto={recusa} />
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
    <AreaDeArquivo arquivo={arquivo} aoEscolher={setArquivo} titulo="Arraste a cotação ou clique para escolher" tituloNoCelular="Arraste ou escolha a cotação"
      apoio="Obrigatório · PDF, JPG ou PNG até 25 MB" aceita={tiposDeArquivoDeCompra.join(",")} rotulo="Arquivo da cotação" erro={erros.arquivo} desabilitado={enviando} />
    {cadastrando ? <FornecedorForm aoCancelar={() => setCadastrando(false)} aoSalvar={(novo: Fornecedor) => {
      setFornecedores((atuais) => [...atuais, { id: novo.id, nome: novo.nome, nomeFantasia: novo.nomeFantasia }]);
      setFornecedor(novo.id); setCadastrando(false); aoFornecedorNovo();
    }} /> : null}
  </ModalPadrao>;
}

/* ---------- 01J · Aprovar compra ---------- */

export function JanelaAprovar({ aoDevolver, ...p }: JanelaDoPedido & { aoDevolver: () => void }) {
  const { pedido } = p;
  const envio = useEnvio(p);
  const escolhida = pedido.cotacoes.find((c) => c.id === pedido.cotacaoSelecionadaId);
  const maior = Math.max(...pedido.cotacoes.map((c) => Number(c.valorTotal)), 1);
  const comparacao = comparacaoComOrcado(pedido.valorOrcado, escolhida?.valorTotal ?? null);
  const semDiferenca = comparacao && Number(pedido.valorOrcado) === Number(escolhida?.valorTotal);
  const prazo = prazoDaJanela(pedido, hojeEmManaus());
  const destino = pedido.destino.tipo === "obra" ? { rotulo: "Projeto", nome: pedido.destino.obra?.nome, Icone: FolderOpen }
    : pedido.destino.tipo === "cliente" ? { rotulo: "Cliente", nome: pedido.destino.cliente?.nome, Icone: Users }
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
  const [forma, setForma] = useState<FormaDePagamento | "">(pedido.pagamento?.forma ?? "");
  const [arquivo, setArquivo] = useState<File | null>(null);
  const [erros, setErros] = useState<{ forma?: string; arquivo?: string }>({});
  const atual = pedido.comprovantePendente;

  async function salvar(evento: FormEvent) {
    evento.preventDefault();
    const problema = arquivo ? problemaDoArquivo(arquivo) : null;
    setErros({ forma: forma ? undefined : "Escolha a forma de pagamento.", arquivo: problema ? `Comprovante: ${problema}` : undefined });
    if (!forma || problema) return;
    envio.setErro(null);
    if (arquivo) {
      const form = new FormData(); form.set("arquivo", arquivo);
      envio.setEnviando(true);
      const enviado = await enviarComArquivo(`${caminhoDoPedido(pedido.id)}/comprovante`, form);
      envio.setEnviando(false);
      // Sem o comprovante no servidor o pagamento não é registrado: nada se perde em silêncio.
      if (!enviado.ok) { envio.setErro(enviado.erro.mensagem); return; }
      setArquivo(null);
      p.aoRecarregar(enviado.dados);
      const r = await executarAcao(enviado.dados, { acao: "registrar_pagamento", forma });
      if (r.ok) p.aoMudar(r.pedido, r.aviso); else envio.setErro(`O comprovante foi anexado, mas o pagamento não foi registrado. ${r.erro}`);
      return;
    }
    await envio.agir({ acao: "registrar_pagamento", forma });
  }

  return <ModalPadrao titulo="Registrar pagamento" subtitulo={`${numeroDoPedido(pedido.numero)} · Compra da ${pedido.empresa === "waze" ? "Waze Energia" : "Plugga"}`} icone={Check} aoFechar={p.aoFechar} onSubmit={salvar}
    rodape={<><Cancelar /><button type="submit" className={m.primario} disabled={envio.enviando}><Check size={16} {...ICONE} />{envio.enviando ? "Registrando…" : "Registrar pagamento"}</button></>}>
    <Recusa texto={envio.erro} />
    <div className={estilos.destaque}>
      <div><strong>{pedido.titulo}</strong>{escolhida ? <span>{escolhida.fornecedor.nome}{escolhida.condicoesPagamento ? ` · ${escolhida.condicoesPagamento}` : ""}</span> : null}</div>
      <span className={estilos.valor}>{valorEmReais(pedido.valorCotado) ?? "Sem valor"}</span>
    </div>
    <CampoDeSelecao id="pagamento-forma" rotulo="Forma de pagamento" icone={CreditCard} valor={forma} aoMudar={(v) => setForma(v as FormaDePagamento)} erro={erros.forma}
      opcoes={formasDePagamento.map((f) => ({ value: f, label: rotulosDaFormaDePagamento[f], icone: ICONE_DA_FORMA[f] }))} />
    <AreaDeArquivo arquivo={arquivo} aoEscolher={setArquivo} atual={atual ? { titulo: atual.nome, apoio: "Comprovante anexado · clique para trocar" } : undefined}
      titulo="Arraste o comprovante ou clique para escolher" tituloNoCelular="Arraste ou escolha o comprovante"
      apoio={`Opcional · PDF, JPG ou PNG até ${ARQUIVO_DE_COMPRA_MAX_BYTES / 1024 / 1024} MB`} aceita={tiposDeArquivoDeCompra.join(",")} rotulo="Comprovante do pagamento" erro={erros.arquivo} desabilitado={envio.enviando} />
    {atual ? <p><a className={m.texto} href={urlDoArquivo(atual.url)} target="_blank" rel="noopener noreferrer">Abrir o comprovante anexado</a></p> : null}
  </ModalPadrao>;
}

/* ---------- 01L · Confirmar retirada ---------- */

export function JanelaRetirada(p: JanelaDoPedido) {
  const { pedido } = p;
  const envio = useEnvio(p);
  const doEstoque = pedido.origemAtendimento === "estoque";
  const escolhida = pedido.cotacoes.find((c) => c.id === pedido.cotacaoSelecionadaId);
  const [recebidoEm, setRecebidoEm] = useState(() => hojeEmManaus());
  const [valor, setValor] = useState(() => valorEmReais(pedido.valorCotado) ?? "");
  const [entrada, setEntrada] = useState<EstadoDaEntrada>(() => (doEstoque ? {} : entradaInicial(pedido)));
  const [erros, setErros] = useState<Record<string, string>>({});
  const vinculados = doEstoque ? [] : itensComVinculo(pedido);
  const destino = pedido.destino.obra?.nome ?? pedido.destino.cliente?.nome ?? "uso interno";
  const mudarEntrada = (id: string, parcial: Partial<EstadoDaEntrada[string]>) => setEntrada((e) => ({ ...e, [id]: { ...e[id]!, ...parcial } }));

  function salvar(evento: FormEvent) {
    evento.preventDefault();
    const novos: Record<string, string> = {};
    const hoje = hojeEmManaus();
    if (!recebidoEm) novos.recebidoEm = "Informe o dia do recebimento.";
    else if (recebidoEm > hoje) novos.recebidoEm = "O recebimento não pode ser numa data futura.";
    else if (recebidoEm < hojeEmManaus(new Date(pedido.createdAt))) novos.recebidoEm = "Não pode ser antes da abertura do pedido.";
    if (doEstoque) {
      setErros(novos);
      if (!Object.keys(novos).length) void envio.agir({ acao: "confirmar_recebimento", recebidoEm });
      return;
    }
    const v = decimalDigitado(valor);
    if (!v || Number(v) <= 0) novos.valor = "Informe o valor da nota, como 1.450,00.";
    const noEstoque = entradaDoRecebimento(entrada);
    Object.assign(novos, noEstoque.erros);
    setErros(novos);
    if (Object.keys(novos).length) return;
    void envio.agir({ acao: "confirmar_recebimento", recebidoEm, valorFaturado: v!, ...(noEstoque.entrada ? { entradaNoEstoque: noEstoque.entrada } : {}) });
  }

  return <ModalPadrao titulo="Confirmar retirada" subtitulo={subtituloDe(pedido)} icone={MapPin} aoFechar={p.aoFechar} onSubmit={salvar}
    rodape={<><Cancelar /><button type="submit" className={m.primario} disabled={envio.enviando}><Check size={16} {...ICONE} />Confirmar retirada</button></>}>
    <Recusa texto={envio.erro} />
    <div className={`${estilos.destaque} ${estilos.destaqueComIcone}`}>
      <i aria-hidden="true">{doEstoque ? <Box size={18} {...ICONE} /> : <Building2 size={18} {...ICONE} />}</i>
      <div><strong>{doEstoque ? "Do estoque" : escolhida?.fornecedor.nome ?? "Fornecedor"}</strong><span>Para {destino}</span></div>
      {!doEstoque && pedido.valorCotado ? <span className={estilos.valor}>{dinheiro(pedido.valorCotado)}</span> : null}
    </div>
    <div className={estilos.secao}>
      <p className={estilos.secaoTitulo}>O que chegou</p>
      <ul className={estilos.chegou}>
        {pedido.itens.map((i) => {
          const vinculado = vinculados.some((v) => v.id === i.id);
          const e = entrada[i.id];
          const unidade = i.unidade ?? "un";
          return <li key={i.id}>
            <div className={estilos.chegouTopo}>
              <label>
                {vinculado ? <input type="checkbox" checked={e?.marcado ?? false} aria-label={`Dar entrada no estoque de ${i.descricao}`} onChange={(ev) => mudarEntrada(i.id, { marcado: ev.target.checked })} /> : null}
                <span title={i.descricao}>{i.descricao}</span>
              </label>
              <span className={estilos.quantidadeDoItem}>{quantidadeLegivel(i.quantidade, unidade)}</span>
            </div>
            {vinculado && e?.marcado ? <div className={estilos.camposDaEntrada}>
              <label className={estilos.campoCurto}><span>Entrou no estoque</span>
                <div data-erro={erros[`${i.id}-quantidade`] ? "true" : undefined}><input inputMode="decimal" autoComplete="off" value={e.quantidade} onChange={(ev) => mudarEntrada(i.id, { quantidade: ev.target.value })} aria-invalid={erros[`${i.id}-quantidade`] ? true : undefined} /><em>{unidade}</em></div>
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
    <div className={doEstoque ? undefined : estilos.duas}>
      <div className={m.campo}>
        <label htmlFor="retirado-em">Retirado em</label>
        <div className={m.caixa} data-erro={erros.recebidoEm ? "true" : undefined}>
          <span className={m.caixaIcone} aria-hidden="true"><Calendar size={20} strokeWidth={1.3} absoluteStrokeWidth /></span>
          <CampoDeData id="retirado-em" rotulo="Retirado em" valor={recebidoEm} aoMudar={setRecebidoEm} min={hojeEmManaus(new Date(pedido.createdAt))} max={hojeEmManaus()} entregaForaDoLimite invalido={Boolean(erros.recebidoEm)} semCaixa classeDaEntrada={m.entrada} mostrarErro={false} />
        </div>
        {erros.recebidoEm ? <span className={m.erro} role="alert">{erros.recebidoEm}</span> : null}
      </div>
      {!doEstoque ? <CampoDeTexto id="retirada-valor" rotulo="Valor da nota" icone={Banknote} inputMode="decimal" autoComplete="off" placeholder="R$ 0,00" value={valor} erro={erros.valor} onChange={(e) => setValor(e.target.value)} onBlur={() => { const d = decimalDigitado(valor); if (d) setValor(valorEmReais(d) ?? valor); }} /> : null}
    </div>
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
  return <PopupPadrao titulo="Cancelar este pedido?" mensagem={`${numeroDoPedido(pedido.numero)} · ${pedido.titulo} para na etapa atual. Não dá para desfazer.`}
    icone={X} rotuloDaAcao="Cancelar pedido" iconeDaAcao={X} acaoDesabilitada={envio.enviando} aoVoltar={p.aoFechar}
    aoConfirmar={() => void envio.agir(motivo.trim() ? { acao: "cancelar", motivo: motivo.trim() } : { acao: "cancelar" })}>
    <div className={estilos.noPopup}>
      <Recusa texto={envio.erro} />
      <CampoDeTexto id="cancelar-motivo" rotulo="Motivo (opcional)" maxLength={1000} autoComplete="off" value={motivo} onChange={(e) => setMotivo(e.target.value)} />
    </div>
  </PopupPadrao>;
}
