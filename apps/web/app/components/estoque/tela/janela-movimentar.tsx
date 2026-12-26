"use client";

import type { BuscarClientesDeCompraResposta, ItemDeEstoqueNaLista, Movimentacao, ObraDeCompra, OpcoesDeEstoqueResposta, PedidoParaEntrada, PedidosParaEntradaResposta } from "@plugga/shared";
import { ArrowDown, ArrowDownUp, ArrowLeft, ArrowRight, ArrowUp, Banknote, Briefcase, Check, ClipboardList, FolderOpen, Info, MapPin, Package, Plus, RotateCw, Search, SlidersHorizontal, User, X, type LucideIcon } from "lucide-react";
import { useEffect, useRef, useState, type FormEvent } from "react";

import { enviar, type ErroDoFormulario } from "../../../lib/clientes";
import { hojeEmManaus, ROTULO_DA_EMPRESA } from "../../../lib/compras";
import { opcaoDoPedido, problemaDaEscolhaDoPedido, problemaDaQuantidadeDoPedido, type PedidosDoItem } from "../../../lib/entrada-por-compra";
import { numeroDigitado, paraContrato, previaDaMovimentacao, qtd, type TipoRegistravel } from "../../../lib/estoque";
import { barraDaPrevia } from "../../../lib/estoque-tela";
import { CampoDeSelecao, CampoDeTexto, estilosDoModal as m, ModalPadrao } from "../../clientes/base/modal-padrao";
import { dinheiro } from "../../compras/tela/formato";
import { ICONE } from "../../compras/tela/pecas";
import { FecharModal } from "../../modal";
import { CampoDeData } from "../../ui/campo-de-data";
import estilos from "./janelas.module.css";
import { MarcaDoItem } from "./pecas";

export type Movimento = TipoRegistravel | "devolucao";

const ABAS: { id: Movimento; rotulo: string; subtitulo: string; icone: LucideIcon; data: string; acao: string }[] = [
  { id: "entrada", rotulo: "Entrada", subtitulo: "Material que chegou", icone: ArrowDown, data: "Chegou em", acao: "Registrar entrada" },
  { id: "saida", rotulo: "Saída", subtitulo: "Material que vai sair", icone: ArrowUp, data: "Saiu em", acao: "Registrar saída" },
  { id: "devolucao", rotulo: "Devolução", subtitulo: "Material que voltou", icone: ArrowLeft, data: "Voltou em", acao: "Registrar devolução" },
  { id: "ajuste", rotulo: "Ajuste", subtitulo: "Corrigir o saldo pela contagem", icone: SlidersHorizontal, data: "Contado em", acao: "Ajustar saldo" },
];
const DESTINOS = [{ id: "obra", rotulo: "Projeto", icone: FolderOpen }, { id: "cliente", rotulo: "Cliente", icone: User }, { id: "interno", rotulo: "Uso interno", icone: Briefcase }] as const;
const ORIGENS = [{ id: "compra", rotulo: "Compra", icone: ClipboardList }, { id: "outra", rotulo: "Outra origem", icone: MapPin }] as const;
const SEM_PEDIDO = "sem";

/** Escolha única em cartões (rádios de verdade: as setas trocam). */
function Opcoes<V extends string>({ rotulo, nome, opcoes, valor, aoMudar, escondeRotulo, classe }: {
  rotulo: string; nome: string; opcoes: readonly { id: V; rotulo: string; icone: LucideIcon }[]; valor: V; aoMudar: (v: V) => void; escondeRotulo?: boolean; classe?: string;
}) {
  return <fieldset className={`${estilos.opcoes} ${classe ?? ""}`}>
    <legend className={escondeRotulo ? "sr-only" : undefined}>{rotulo}</legend>
    <div>{opcoes.map((o) => <label key={o.id}>
      <input type="radio" name={nome} value={o.id} checked={valor === o.id} onChange={() => aoMudar(o.id)} />
      <o.icone size={16} {...ICONE} /><span>{o.rotulo}</span>
    </label>)}</div>
  </fieldset>;
}

/** "Movimentar" (Figma 03H a 03K): entrada, saída, devolução de projeto e ajuste do saldo. */
export function JanelaMovimentar({ itens, itemInicial, tipoInicial = "entrada", aoCancelar, aoRegistrar, aoCadastrarItem }: {
  itens: ItemDeEstoqueNaLista[];
  itemInicial?: ItemDeEstoqueNaLista | null;
  tipoInicial?: Movimento;
  aoCancelar: () => void;
  aoRegistrar: (m: Movimentacao) => void;
  aoCadastrarItem: () => void;
}) {
  const hoje = hojeEmManaus();
  const [tipo, setTipo] = useState<Movimento>(tipoInicial);
  const [data, setData] = useState(hoje);
  const [itemId, setItemId] = useState<string | null>(itemInicial?.id ?? null);
  const [busca, setBusca] = useState("");
  const [quantidade, setQuantidade] = useState("");
  const [custo, setCusto] = useState("");
  const [origem, setOrigem] = useState<"compra" | "outra">("compra");
  const [pedidoId, setPedidoId] = useState("");
  const [destino, setDestino] = useState<"obra" | "cliente" | "interno">("obra");
  const [obraId, setObraId] = useState("");
  const [cliente, setCliente] = useState<{ id: string; nome: string } | null>(null);
  const [buscaCliente, setBuscaCliente] = useState("");
  const [clientes, setClientes] = useState<BuscarClientesDeCompraResposta["itens"] | null>(null);
  const [area, setArea] = useState("");
  const [contado, setContado] = useState("");
  const [observacao, setObservacao] = useState("");
  const [obras, setObras] = useState<ObraDeCompra[] | null>(null);
  // A lista é do item em que foi carregada: trocar o item a descarta.
  const [pedidos, setPedidos] = useState<{ chave: string; lista: PedidoParaEntrada[] | "erro" } | null>(null);
  const [recargaDosPedidos, setRecargaDosPedidos] = useState(0);
  const [erro, setErro] = useState<ErroDoFormulario | null>(null);
  const [enviando, setEnviando] = useState(false);
  const corpo = useRef<HTMLDivElement>(null);
  const focar = useRef(false);

  const aba = ABAS.find((a) => a.id === tipo)!;
  const item = itens.find((i) => i.id === itemId) ?? null;
  const unidade = item?.unidade ?? "un";
  const porCompra = tipo === "entrada" && origem === "compra";
  const chaveDosPedidos = `${itemId ?? ""}:${recargaDosPedidos}`;
  const pedidosDoItem: PedidosDoItem = !itemId ? "sem_item" : pedidos && pedidos.chave === chaveDosPedidos ? pedidos.lista : "carregando";
  const pedidoEscolhido = Array.isArray(pedidosDoItem) ? pedidosDoItem.find((p) => p.id === pedidoId) ?? null : null;
  // Um pedido escolhido que não está na lista atual bloqueia o envio: a entrada não vira avulsa sozinha.
  const problemaDoPedido = porCompra ? problemaDaEscolhaDoPedido(pedidoId, pedidosDoItem) : null;
  const e = (campo: string) => erro?.porCampo[campo] || erro?.porCampo[campo.split(".").at(-1) ?? campo] || undefined;

  const termo = busca.trim().toLocaleLowerCase("pt-BR");
  const achados = itens.filter((i) => `${i.nome} ${i.codigo}`.toLocaleLowerCase("pt-BR").includes(termo));

  const precisaDeObras = tipo === "saida" || tipo === "devolucao";
  useEffect(() => {
    if (!precisaDeObras || obras) return;
    const controle = new AbortController();
    void enviar<OpcoesDeEstoqueResposta>("/api/suprimentos/estoque/opcoes", "GET", undefined, controle.signal).then((r) => { if (!controle.signal.aborted) setObras(r.ok ? r.dados.obras : []); });
    return () => controle.abort();
  }, [precisaDeObras, obras]);

  // Pedidos que ainda aceitam entrada do item escolhido, pela rota do Estoque (basta a tela de Estoque).
  useEffect(() => {
    if (!porCompra || !itemId) return;
    const controle = new AbortController();
    void enviar<PedidosParaEntradaResposta>(`/api/suprimentos/estoque/itens/${encodeURIComponent(itemId)}/pedidos-para-entrada`, "GET", undefined, controle.signal)
      .then((r) => { if (!controle.signal.aborted) setPedidos({ chave: chaveDosPedidos, lista: r.ok ? r.dados.itens : "erro" }); });
    return () => controle.abort();
  }, [porCompra, itemId, chaveDosPedidos]);

  useEffect(() => {
    if (destino !== "cliente" || buscaCliente.trim().length < 2) { setClientes(null); return; }
    const controle = new AbortController();
    const espera = setTimeout(async () => {
      const r = await enviar<BuscarClientesDeCompraResposta>(`/api/suprimentos/estoque/clientes?${new URLSearchParams({ busca: buscaCliente.trim() })}`, "GET", undefined, controle.signal);
      if (r.ok && !controle.signal.aborted) setClientes(r.dados.itens);
    }, 250);
    return () => { clearTimeout(espera); controle.abort(); };
  }, [buscaCliente, destino]);

  useEffect(() => {
    if (!erro || !focar.current) return;
    focar.current = false;
    const alvo = corpo.current?.querySelector<HTMLElement>('[aria-invalid="true"]');
    alvo?.focus(); alvo?.scrollIntoView({ block: "center" });
  }, [erro]);

  const q = numeroDigitado(quantidade);
  const contadoN = numeroDigitado(contado);
  const custoN = numeroDigitado(custo, 2);
  const previa = item ? previaDaMovimentacao(tipo === "devolucao" ? "entrada" : tipo, item.saldo, Number(item.estoqueMinimo), q, contadoN) : null;
  const obrasDaEmpresa = (obras ?? []).filter((o) => !item || o.empresa === item.empresa);

  function escolherItem(id: string | null) {
    setItemId(id); setPedidoId(""); setObraId(""); setBusca("");
    setErro((atual) => atual && { ...atual, porCampo: { ...atual.porCampo, itemId: "" } });
  }

  /** A linha sob a barra: o que a movimentação vale ou o que a impede. */
  function nota(): { texto: string; tom?: "alerta" | "perigo" } | null {
    if (!item || !previa) return null;
    const medio = item.saldo.custoMedio === null ? null : Number(item.saldo.custoMedio);
    if (previa.excedeDisponivel) return { texto: `Saída maior que o disponível (${qtd(item.saldo.disponivel, unidade)}).`, tom: "perigo" };
    if (previa.abaixoDoReservado) return { texto: `Abaixo do reservado (${qtd(item.saldo.reservado, unidade)}).`, tom: "perigo" };
    if (tipo === "entrada") return q && custoN ? { texto: `A entrada vale ${dinheiro(Math.round(q * custoN * 100) / 100)} e atualiza o custo médio.` } : null;
    if (tipo === "devolucao") return medio === null ? null : { texto: `Volta pelo custo médio, ${dinheiro(medio)} por ${unidade}.` };
    if (tipo === "ajuste") {
      if (contadoN === null || contadoN === previa.hoje) return null;
      const diferenca = Math.abs(contadoN - previa.hoje);
      return { texto: `Diferença de ${qtd(diferenca, unidade)}${medio === null ? "" : `, no valor de ${dinheiro(Math.round(diferenca * medio * 100) / 100)}`}.` };
    }
    return Number(item.estoqueMinimo) > 0 && previa.disponivelDepois < Number(item.estoqueMinimo) ? { texto: `O disponível fica abaixo do mínimo de ${qtd(item.estoqueMinimo, unidade)}.`, tom: "alerta" } : null;
  }

  async function registrar(evento: FormEvent) {
    evento.preventDefault();
    const porCampo: Record<string, string> = {};
    if (!data) porCampo.data = "Informe a data (dd/mm/aaaa).";
    else if (data > hoje) porCampo.data = "A data não pode ser futura.";
    if (!item) porCampo.itemId = "Escolha o item.";
    if (tipo === "ajuste") {
      if (contadoN === null) porCampo.saldoContado = "Informe a quantidade contada.";
      else if (item && contadoN < Number(item.saldo.reservado)) porCampo.saldoContado = `Não pode ficar abaixo do reservado (${qtd(item.saldo.reservado, unidade)}).`;
      if (!observacao.trim()) porCampo.observacao = "Informe o motivo do ajuste.";
    } else {
      if (q === null || q <= 0) porCampo.quantidade = "Informe uma quantidade maior que zero.";
      else if (tipo === "saida" && item && q > Number(item.saldo.disponivel)) porCampo.quantidade = `Saldo insuficiente: disponível ${qtd(item.saldo.disponivel, unidade)}.`;
      if (tipo === "entrada") {
        if (custoN === null || custoN <= 0) porCampo.custoUnitario = "Informe o custo, como 9,50.";
        const doPedido = origem === "compra" ? problemaDaQuantidadeDoPedido(pedidoEscolhido, q, unidade) : null;
        if (doPedido && !porCampo.quantidade) porCampo.quantidade = doPedido;
        if (problemaDoPedido) porCampo["origem.pedidoId"] = problemaDoPedido;
      }
      if (tipo === "devolucao" && !obraId) porCampo["origem.obraId"] = "Escolha o projeto.";
      if (tipo === "saida" && destino === "obra" && !obraId) porCampo["destino.obraId"] = "Escolha o projeto.";
      if (tipo === "saida" && destino === "cliente" && !cliente) porCampo["destino.clientId"] = "Escolha o cliente.";
    }
    if (Object.keys(porCampo).length) { focar.current = true; setErro({ mensagem: "Confira os campos destacados.", porCampo }); return; }

    const comum = { itemId: item!.id, data, observacao: observacao.trim() || null };
    const enviado = tipo === "ajuste" ? { tipo, ...comum, saldoContado: paraContrato(contadoN!, 3), observacao: observacao.trim() }
      : tipo === "saida" ? { tipo, ...comum, quantidade: paraContrato(q!, 3), destino: { tipo: destino, obraId: destino === "obra" ? obraId : null, clientId: destino === "cliente" ? cliente!.id : null, area: destino === "interno" ? area.trim() || null : null } }
        // A devolução de um projeto volta pelo custo médio: a API usa o de agora.
        : tipo === "devolucao" ? { tipo: "entrada", ...comum, quantidade: paraContrato(q!, 3), origem: { tipo: "devolucao", obraId } }
          : { tipo, ...comum, quantidade: paraContrato(q!, 3), custoUnitario: custoN!.toFixed(2), origem: { tipo: origem, pedidoId: origem === "compra" && pedidoEscolhido ? pedidoEscolhido.id : null } };
    setEnviando(true); setErro(null);
    const r = await enviar<Movimentacao>("/api/suprimentos/estoque/movimentacoes", "POST", enviado);
    setEnviando(false);
    if (r.ok) { aoRegistrar(r.dados); return; }
    focar.current = true; setErro(r.erro);
  }

  const barra = previa ? barraDaPrevia(previa.hoje, previa.depois, Number(item!.estoqueMinimo)) : null;
  const linha = nota();

  const campoDaQuantidade = tipo === "ajuste"
    ? <CampoDeTexto id="mov-contado" rotulo="Quantidade contada" icone={Package} inputMode="decimal" autoComplete="off" placeholder={`0 ${unidade}`} value={contado} onChange={(ev) => setContado(ev.target.value)} erro={e("saldoContado")} />
    : <CampoDeTexto id="mov-quantidade" rotulo="Quantidade" icone={Package} inputMode="decimal" autoComplete="off" placeholder={`0 ${unidade}`} value={quantidade} onChange={(ev) => setQuantidade(ev.target.value)} erro={e("quantidade")} />;
  const campoDaData = <div className={m.campo}>
    <label htmlFor="mov-data">{aba.data}</label>
    <CampoDeData id="mov-data" rotulo={aba.data} valor={data} aoMudar={(dia) => { setData(dia); setErro((atual) => atual && { ...atual, porCampo: { ...atual.porCampo, data: "" } }); }} max={hoje} entregaForaDoLimite invalido={Boolean(e("data"))} mostrarErro={false} />
    {e("data") ? <span className={m.erro} role="alert">{e("data")}</span> : null}
  </div>;
  const campoDaObra = (id: string, rotulo: string, problema: string | undefined) => <CampoDeSelecao id={id} rotulo={rotulo} icone={FolderOpen} valor={obraId} aoMudar={setObraId} erro={problema}
    placeholder={obras === null ? "Carregando projetos…" : obrasDaEmpresa.length ? "Selecionar o projeto" : "Nenhum projeto desta empresa"} opcoes={obrasDaEmpresa.map((o) => ({ value: o.id, label: o.nome }))} />;
  const campoDaObservacao = <CampoDeTexto id="mov-observacao" rotulo={tipo === "ajuste" ? "Motivo" : "Observação"} maxLength={1000} value={observacao} onChange={(ev) => setObservacao(ev.target.value)} erro={e("observacao")} />;

  return <ModalPadrao titulo="Movimentar" subtitulo={aba.subtitulo} icone={ArrowDownUp} aoFechar={aoCancelar} onSubmit={registrar}
    rodape={<><FecharModal>{(f) => <button type="button" className={m.texto} onClick={f} disabled={enviando}>Cancelar</button>}</FecharModal>
      <button type="submit" className={m.primario} disabled={enviando}><Check size={16} {...ICONE} />{enviando ? "Registrando…" : aba.acao}</button></>}>
    <div ref={corpo} style={{ display: "contents" }}>
      {erro?.mensagem && !Object.values(erro.porCampo).some(Boolean) ? <p role="alert" className={`${m.aviso} ${m.avisoErro}`}>{erro.mensagem}</p> : null}
      <Opcoes rotulo="Tipo de movimentação" escondeRotulo nome="mov-tipo" classe={estilos.quatro} opcoes={ABAS} valor={tipo} aoMudar={(t) => { setTipo(t); setObraId(""); setErro(null); }} />

      {item ? <div className={estilos.item}>
        <MarcaDoItem categoria={item.categoria} />
        <p><strong>{item.nome}</strong><small>{item.codigo} · {ROTULO_DA_EMPRESA[item.empresa]}</small></p>
        <button type="button" onClick={() => escolherItem(null)}>Trocar</button>
      </div> : <div className={estilos.escolher}>
        <CampoDeTexto id="mov-item" rotulo="Item" icone={Search} type="search" autoComplete="off" value={busca} onChange={(ev) => setBusca(ev.target.value)} erro={e("itemId")} />
        {achados.length ? <ul aria-label="Itens">{achados.slice(0, 30).map((i) => <li key={i.id}>
          <button type="button" onClick={() => escolherItem(i.id)}>
            <MarcaDoItem categoria={i.categoria} />
            <span><strong>{i.nome}</strong><small>{i.codigo} · {ROTULO_DA_EMPRESA[i.empresa]}</small></span>
            <b>{qtd(i.saldo.disponivel, i.unidade)}</b>
          </button>
        </li>)}</ul> : <p className={estilos.nada} role="status">Nenhum item encontrado</p>}
        <button type="button" className={estilos.cadastrar} onClick={aoCadastrarItem}><Plus size={16} {...ICONE} />Cadastrar item novo</button>
      </div>}

      {tipo === "entrada" ? <>
        <Opcoes rotulo="De onde veio" nome="mov-origem" opcoes={ORIGENS} valor={origem} aoMudar={(o) => { setOrigem(o); setPedidoId(""); }} />
        {origem === "compra" ? <div className={estilos.pedido}>
          <CampoDeSelecao id="mov-pedido" rotulo="Pedido de compra" icone={ClipboardList} valor={pedidoId || SEM_PEDIDO} erro={e("origem.pedidoId") ?? (pedidoId ? problemaDoPedido ?? undefined : undefined)}
            desabilitado={!pedidoId && (!Array.isArray(pedidosDoItem) || pedidosDoItem.length === 0)}
            aoMudar={(v) => { setPedidoId(v === SEM_PEDIDO ? "" : v); setErro((atual) => atual && { ...atual, porCampo: { ...atual.porCampo, "origem.pedidoId": "", pedidoId: "" } }); }}
            opcoes={[
              { value: SEM_PEDIDO, label: pedidosDoItem === "carregando" ? "Carregando pedidos…" : "Sem pedido" },
              ...(Array.isArray(pedidosDoItem) ? pedidosDoItem : []).map((p) => ({ value: p.id, label: opcaoDoPedido(p, unidade).label })),
              // O pedido escolhido que saiu da lista continua visível, marcado, até a pessoa trocar.
              ...(pedidoId && !pedidoEscolhido ? [{ value: pedidoId, label: "Pedido escolhido (indisponível)" }] : []),
            ]} />
          {pedidoEscolhido ? <small>{opcaoDoPedido(pedidoEscolhido, unidade).description}</small> : null}
          {pedidosDoItem === "erro" ? <button type="button" className={estilos.cadastrar} onClick={() => setRecargaDosPedidos((n) => n + 1)}><RotateCw size={14} {...ICONE} />Recarregar pedidos</button> : null}
        </div> : null}
        <div className={estilos.tres}>
          {campoDaQuantidade}
          <CampoDeTexto id="mov-custo" rotulo={`Custo por ${unidade}`} icone={Banknote} inputMode="decimal" autoComplete="off" placeholder="R$ 0,00" value={custo} onChange={(ev) => setCusto(ev.target.value)} erro={e("custoUnitario")} />
          {campoDaData}
        </div>
      </> : null}

      {tipo === "saida" ? <>
        <Opcoes rotulo="Para onde vai" nome="mov-destino" opcoes={DESTINOS} valor={destino} aoMudar={(d) => { setDestino(d); setObraId(""); setCliente(null); setArea(""); }} />
        {destino === "obra" ? campoDaObra("mov-obra", "Projeto", e("destino.obraId")) : null}
        {destino === "cliente" ? cliente ? <div className={estilos.item}>
          <p><small>Cliente</small><strong>{cliente.nome}</strong></p>
          <button type="button" aria-label={`Trocar o cliente ${cliente.nome}`} onClick={() => setCliente(null)}><X size={16} {...ICONE} /></button>
        </div> : <div className={estilos.escolher}>
          <CampoDeTexto id="mov-cliente" rotulo="Cliente" icone={Search} type="search" autoComplete="off" placeholder="Digite 2 letras" value={buscaCliente} onChange={(ev) => setBuscaCliente(ev.target.value)} erro={e("destino.clientId")} />
          {clientes?.length ? <ul aria-label="Clientes encontrados">{clientes.map((c) => <li key={c.id}><button type="button" onClick={() => { setCliente(c); setBuscaCliente(""); }}><span><strong>{c.nome}</strong></span></button></li>)}</ul>
            : clientes ? <p className={estilos.nada} role="status">Nenhum cliente encontrado</p> : null}
        </div> : null}
        {destino === "interno" ? <CampoDeTexto id="mov-area" rotulo="Área" maxLength={100} value={area} onChange={(ev) => setArea(ev.target.value)} erro={e("destino.area")} /> : null}
        <div className={estilos.duas}>{campoDaQuantidade}{campoDaData}</div>
        {campoDaObservacao}
      </> : null}

      {tipo === "devolucao" ? <>
        {campoDaObra("mov-devolveu", "Projeto que devolveu", e("origem.obraId"))}
        <div className={estilos.duas}>{campoDaQuantidade}{campoDaData}</div>
        {campoDaObservacao}
      </> : null}

      {tipo === "ajuste" ? <>
        <div className={estilos.duas}>{campoDaQuantidade}{campoDaData}</div>
        {campoDaObservacao}
      </> : null}

      {item && previa && barra ? <div className={estilos.previa} aria-live="polite">
        <div className={estilos.numeros}>
          <p><span>Hoje</span><strong>{qtd(previa.hoje, unidade)}</strong></p>
          <ArrowRight size={16} {...ICONE} />
          <p className={estilos.depois}><span>Depois</span><strong>{qtd(previa.depois, unidade)}</strong></p>
          <p className={estilos.disponivel}><span>Disponível</span><strong data-alerta={Number(item.estoqueMinimo) > 0 && previa.disponivelDepois < Number(item.estoqueMinimo) ? "true" : undefined}>{qtd(previa.disponivelDepois, unidade)}</strong></p>
        </div>
        <span className={estilos.barra} aria-hidden="true">
          <span><i style={{ width: `${barra.fica}%` }} /><i data-sentido={barra.sentido} style={{ left: `${barra.fica}%`, width: `${barra.diferenca}%` }} /></span>
          {barra.minimo === null ? null : <b style={{ left: `${barra.minimo}%` }} />}
        </span>
        {linha ? <p className={estilos.nota} data-tom={linha.tom}><Info size={14} {...ICONE} />{linha.texto}</p> : null}
      </div> : null}
    </div>
  </ModalPadrao>;
}
