"use client";

import { alcancaTela, type BuscarClientesDeCompraResposta, type CompanyKey, type DestinoDeCompra, type ItemDeEstoqueNaLista, type OpcoesDeCompraResposta, type PedidoDeCompra } from "@plugga/shared";
import { Briefcase, Check, Package, ClipboardList, FolderOpen, Plus, Type, User, Users, Banknote, X, type LucideIcon } from "lucide-react";
import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from "react";

import { useSessionUser } from "../../../lib/use-session-user";
import { enviar } from "../../../lib/clientes";
import { COR_DA_EMPRESA, decimalDigitado, hojeEmManaus, problemaDoPrazo, quantidadeDigitada, ROTULO_DA_EMPRESA, valorEmReais } from "../../../lib/compras";
import { qtd } from "../../../lib/estoque";
import { camposDoPedidoAlterados, destinoDoPedidoEmLeitura } from "../../../lib/ficha-do-pedido";
import { corrigirParaAUnidadeDoItem, erroDaLinha, problemaDaUnidade, unidadeAoVincular, unidadeDaLinha, unidadeParaEnviar } from "../../../lib/unidade-da-linha";
import { CampoDeSelecao, CampoDeTexto, estilosDoModal as m, ModalPadrao } from "../../clientes/base/modal-padrao";
import { FecharModal } from "../../modal";
import { useItensDeEstoque } from "../../suprimentos/ligacao-com-estoque";
import { CampoDeData } from "../../ui/campo-de-data";
import { caminhoDoPedido, semErro } from "./acoes";
import { Combo } from "./combo";
import estilos from "./janelas.module.css";
import { ICONE } from "./pecas";

type Item = { chave: number; descricao: string; quantidade: string; unidade: string; estoqueId: string | null };
const UNIDADES = ["un", "m", "kit", "par", "cx", "kg", "h", "lote"];
const NINGUEM = "-";
const itemVazio = (chave: number): Item => ({ chave, descricao: "", quantidade: "", unidade: "un", estoqueId: null });
/** Os itens só mudam até a análise de estoque (contrato): depois as cotações já foram pedidas sobre eles. */
const ETAPAS_COM_ITENS_EDITAVEIS = new Set(["pedido_gerado", "analise_estoque"]);

const DESTINOS: { valor: DestinoDeCompra; rotulo: string; icone: LucideIcon }[] = [
  { valor: "obra", rotulo: "Projeto", icone: FolderOpen },
  { valor: "cliente", rotulo: "Cliente", icone: User },
  { valor: "estoque", rotulo: "Estoque", icone: Package },
  { valor: "interno", rotulo: "Uso interno", icone: Briefcase },
];

const itensDe = (p: PedidoDeCompra): Item[] => p.itens.length
  ? p.itens.map((i, n) => ({ chave: n + 1, descricao: i.descricao, quantidade: Number(i.quantidade).toLocaleString("pt-BR", { maximumFractionDigits: 3, useGrouping: false }), unidade: i.unidade ?? "", estoqueId: i.itemDeEstoque?.id ?? null }))
  : [itemVazio(1)];

/**
 * Novo pedido e edição (Figma 01E). `pedido` edita e envia só o que mudou; `modelo` é o
 * "Comprar de novo": abre um pedido novo preenchido, para revisar e criar pelo fluxo normal.
 */
export function JanelaDoPedido({ opcoes, pedido, modelo, aoFechar, aoSalvar }: {
  opcoes: OpcoesDeCompraResposta;
  pedido?: PedidoDeCompra;
  modelo?: PedidoDeCompra;
  aoFechar: () => void;
  aoSalvar: (pedido: PedidoDeCompra) => void;
}) {
  const base = pedido ?? modelo;
  // Com a conta a pagar gerada, a empresa, o destino e o projeto ficam só em leitura (a API recusa a troca).
  const { usuario } = useSessionUser();
  const veEstoque = !!usuario?.acesso && alcancaTela(usuario.acesso, "suprimentos.estoque");
  const reposicaoDecidida = pedido?.destino.tipo === "estoque" && !!pedido.origemAtendimento;
  const destinoEmLeitura = destinoDoPedidoEmLeitura(pedido) || reposicaoDecidida;
  const destinos = DESTINOS.filter((d) => d.valor !== "estoque" || base?.destino.tipo === "estoque" || (veEstoque && !pedido?.origemAtendimento));
  const itensEditaveis = !pedido || ETAPAS_COM_ITENS_EDITAVEIS.has(pedido.etapa);
  const [empresa, setEmpresa] = useState<CompanyKey | null>(base?.empresa ?? null);
  const [titulo, setTitulo] = useState(base?.titulo ?? "");
  const [descricao, setDescricao] = useState(base?.descricao ?? "");
  const [destino, setDestino] = useState<DestinoDeCompra>(base?.destino.tipo ?? "obra");
  // Comprar de novo: um projeto que saiu das ativas não vai para o pedido novo.
  const [obraId, setObraId] = useState<string | null>(() => {
    const obra = base?.destino.obra?.id ?? null;
    return pedido || !obra || opcoes.obras.some((o) => o.id === obra) ? obra : null;
  });
  const [cliente, setCliente] = useState<{ id: string; nome: string } | null>(base?.destino.cliente ?? null);
  const [buscaDoDestino, setBuscaDoDestino] = useState<string | null>(null);
  const [clientes, setClientes] = useState<BuscarClientesDeCompraResposta["itens"]>([]);
  const [itens, setItens] = useState<Item[]>(() => (base ? itensDe(base) : [itemVazio(1)]));
  const [prazo, setPrazo] = useState(pedido?.prazoEntregaDesejado ?? "");
  const [dataLegivel, setDataLegivel] = useState(true);
  const [valorOrcado, setValorOrcado] = useState(base?.valorOrcado ? valorEmReais(base.valorOrcado)! : "");
  const [responsavel, setResponsavel] = useState(base?.responsavel?.id && opcoes.pessoas.some((p) => p.id === base.responsavel!.id) ? base.responsavel.id : NINGUEM);
  const [erros, setErros] = useState<Record<string, string>>({});
  const [recusa, setRecusa] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);
  const [linhasEnviadas, setLinhasEnviadas] = useState<number[]>([]);
  const proximaChave = useRef(itens.length + 1);
  const corpoRef = useRef<HTMLDivElement>(null);
  const adicionarItemRef = useRef<HTMLButtonElement>(null);
  const focar = useRef(false);
  const hoje = hojeEmManaus();
  const estoque = useItensDeEstoque(empresa);
  const carregandoVinculos = destino === "estoque" && empresa !== null && estoque.itens === null && itens.some((i) => i.estoqueId);

  useEffect(() => {
    if (!focar.current) return;
    focar.current = false;
    const alvo = corpoRef.current?.querySelector<HTMLElement>('[aria-invalid="true"]') ?? corpoRef.current?.querySelector<HTMLElement>('[role="alert"]');
    alvo?.focus(); alvo?.scrollIntoView({ block: "center" });
  }, [erros, recusa]);

  const termoDoCliente = destino === "cliente" ? (buscaDoDestino ?? "").trim() : "";
  useEffect(() => {
    if (termoDoCliente.length < 2) { setClientes([]); return; }
    const controle = new AbortController();
    const espera = setTimeout(async () => {
      const r = await enviar<BuscarClientesDeCompraResposta>(`/api/suprimentos/compras/clientes?${new URLSearchParams({ busca: termoDoCliente })}`, "GET", undefined, controle.signal);
      if (r.ok) setClientes(r.dados.itens);
    }, 250);
    return () => { clearTimeout(espera); controle.abort(); };
  }, [termoDoCliente]);

  function limparErros(...campos: string[]) {
    setErros((atuais) => campos.reduce(semErro, atuais));
    if (Object.keys(erros).length) setRecusa(null);
  }
  function limparErrosDoItem(chave: number, campos: string[]) {
    const indice = linhasEnviadas.indexOf(chave);
    limparErros("itens", ...campos.map((campo) => `item-${chave}-${campo}`),
      ...(indice < 0 ? [] : ["descricao", "quantidade", "unidade", "itemDeEstoqueId"].map((campo) => `itens.${indice}.${campo}`)));
  }
  function alterarItem(chave: number, parcial: Partial<Item>) {
    setItens((atuais) => atuais.map((i) => (i.chave === chave ? { ...i, ...parcial } : i)));
    limparErrosDoItem(chave, [...("descricao" in parcial ? ["descricao"] : []), ...("quantidade" in parcial || "unidade" in parcial || "estoqueId" in parcial ? ["quantidade"] : [])]);
  }
  function trocarEmpresa(nova: CompanyKey) {
    if (nova === empresa) return;
    setEmpresa(nova); setObraId(null); setItens((atuais) => atuais.map((i) => ({ ...i, estoqueId: null })));
    limparErros("empresa", "obraId");
  }
  function trocarDestino(novo: DestinoDeCompra) {
    if (novo === destino) return;
    setDestino(novo); setObraId(null); setCliente(null); setBuscaDoDestino(null);
    limparErros("obraId", "clientId");
  }
  function teclarNoDestino(e: KeyboardEvent<HTMLDivElement>) {
    if (!["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"].includes(e.key)) return;
    e.preventDefault();
    const i = destinos.findIndex((d) => d.valor === destino);
    const proximo = destinos[(i + (e.key === "ArrowLeft" || e.key === "ArrowUp" ? destinos.length - 1 : 1)) % destinos.length]!;
    trocarDestino(proximo.valor);
    e.currentTarget.querySelector<HTMLButtonElement>(`[data-valor="${proximo.valor}"]`)?.focus();
  }

  const obrasDaEmpresa = opcoes.obras.filter((o) => o.empresa === empresa);
  const obra = opcoes.obras.find((o) => o.id === obraId) ?? (pedido?.destino.obra && pedido.destino.obra.id === obraId ? { id: obraId, nome: pedido.destino.obra.nome, cliente: null } : null);
  const filtro = (buscaDoDestino ?? "").trim().toLocaleLowerCase("pt-BR");
  const opcoesDeObra = obrasDaEmpresa
    .filter((o) => !filtro || `${o.nome} ${o.cliente?.nome ?? ""}`.toLocaleLowerCase("pt-BR").includes(filtro))
    .map((o) => ({ valor: o.id, rotulo: o.nome, detalhe: o.cliente?.nome }));

  async function salvar(evento: FormEvent) {
    evento.preventDefault();
    const porCampo: Record<string, string> = {};
    if (!empresa) porCampo.empresa = "Escolha a empresa do pedido.";
    if (!titulo.trim()) porCampo.titulo = "Informe o nome do pedido.";
    if (destino === "obra" && !obraId) porCampo.obraId = "Escolha o projeto.";
    if (destino === "cliente" && !cliente) porCampo.clientId = "Escolha o cliente.";
    const preenchidos = itens.filter((i) => i.descricao.trim() || i.quantidade.trim());
    if (preenchidos.length === 0) porCampo.itens = "Inclua pelo menos um item.";
    preenchidos.forEach((i) => {
      if (destino === "estoque" && !i.estoqueId) porCampo[`item-${i.chave}-descricao`] = "Selecione um item do estoque da empresa.";
      else if (!i.descricao.trim()) porCampo[`item-${i.chave}-descricao`] = "Descreva o material.";
      if (!quantidadeDigitada(i.quantidade)) porCampo[`item-${i.chave}-quantidade`] = "Quantidade maior que zero, até 3 casas.";
    });
    // A data digitada fora do limite chega assim mesmo ao formulário: ele para no campo e diz o motivo, sem usar a última válida.
    const problemaDaEntrega = !prazo && !dataLegivel ? "Informe uma data válida no formato dd/mm/aaaa."
      : prazo && prazo < hoje && prazo !== pedido?.prazoEntregaDesejado ? `Escolha uma data a partir de ${hoje.split("-").reverse().join("/")}.`
        : problemaDoPrazo(prazo, hoje, pedido?.prazoEntregaDesejado);
    if (problemaDaEntrega) porCampo.prazoEntregaDesejado = problemaDaEntrega.charAt(0).toUpperCase() + problemaDaEntrega.slice(1);
    const orcado = valorOrcado.trim() ? decimalDigitado(valorOrcado) : null;
    if (valorOrcado.trim() && (!orcado || Number(orcado) <= 0)) porCampo.valorOrcado = "Valor como 1.450,00.";
    setRecusa(null);
    if (Object.keys(porCampo).length) {
      if (porCampo.itens && Object.keys(porCampo).length === 1) adicionarItemRef.current?.focus();
      else focar.current = true;
      setErros(porCampo);
      return;
    }

    const corpo: Record<string, unknown> = {
      empresa, titulo: titulo.trim(), descricao: descricao.trim() || null,
      destino, obraId: destino === "obra" ? obraId : null, clientId: destino === "cliente" ? cliente?.id ?? null : null,
      // A unidade enviada é a da própria linha: nada é convertido em silêncio.
      itens: preenchidos.map((i) => ({ descricao: i.descricao.trim(), quantidade: quantidadeDigitada(i.quantidade), unidade: unidadeParaEnviar(i), ...(i.estoqueId ? { itemDeEstoqueId: i.estoqueId } : {}) })),
      prazoEntregaDesejado: prazo, valorOrcado: orcado, responsavelId: responsavel === NINGUEM ? null : responsavel,
    };
    const envio = pedido ? camposDoPedidoAlterados(pedido, corpo, itensEditaveis, destinoEmLeitura) : corpo;
    if (pedido && Object.keys(envio).length === 0) { aoFechar(); return; }
    if ("itens" in envio) {
      const conflitos = Object.fromEntries(preenchidos.flatMap((i) => { const p = problemaDaUnidade(unidadeDaLinha(i, estoque.itens)); return p ? [[`item-${i.chave}-quantidade`, p]] : []; }));
      if (Object.keys(conflitos).length) { focar.current = true; setErros(conflitos); return; }
    }
    // O servidor aponta a linha pelo índice no envio: guarda a ordem para mostrar a recusa na linha certa.
    setLinhasEnviadas(preenchidos.map((i) => i.chave));
    setEnviando(true); setErros({});
    const r = await enviar<PedidoDeCompra>(pedido ? caminhoDoPedido(pedido.id) : "/api/suprimentos/compras/pedidos", pedido ? "PATCH" : "POST", envio);
    setEnviando(false);
    if (r.ok) { aoSalvar(r.dados); return; }
    focar.current = true; setErros(r.erro.porCampo); setRecusa(r.erro.mensagem);
  }

  const erroDe = (campo: string) => erros[campo] ? <span className={m.erro} role="alert">{erros[campo]}</span> : null;

  return <ModalPadrao titulo={pedido ? "Editar pedido" : "Novo pedido"} subtitulo="O que precisa ser comprado" icone={ClipboardList} larguraDoModal={640} aoFechar={aoFechar} onSubmit={salvar}
    rodape={<><FecharModal>{(fechar) => <button type="button" className={m.texto} onClick={fechar}>Cancelar</button>}</FecharModal>
      <button type="submit" className={m.primario} disabled={enviando || carregandoVinculos}><Check size={16} {...ICONE} />{enviando ? "Salvando…" : pedido ? "Salvar alterações" : "Criar pedido"}</button></>}>
    <div ref={corpoRef} style={{ display: "contents" }}>
      {recusa ? <p className={`${m.aviso} ${m.avisoErro}`} role="alert" tabIndex={-1}>{recusa}</p> : null}
      <div className={estilos.secao}>
        <fieldset className={estilos.empresas} disabled={destinoEmLeitura} aria-label="Empresa">
          {(["waze", "plugga"] as const).map((e) => <label key={e} className={estilos.opcao}>
            <input type="radio" name="empresa" value={e} checked={empresa === e} onChange={() => trocarEmpresa(e)} aria-invalid={erros.empresa ? true : undefined} />
            <span className={estilos.ponto} style={{ background: COR_DA_EMPRESA[e] }} aria-hidden="true" />
            <strong>{ROTULO_DA_EMPRESA[e]}</strong>
            <span className={estilos.marcador} aria-hidden="true" />
          </label>)}
        </fieldset>
        {erroDe("empresa")}
      </div>
      <CampoDeTexto id="pedido-nome" rotulo="Nome do pedido" icone={Type} maxLength={200} autoComplete="off" value={titulo} erro={erros.titulo} onChange={(e) => { setTitulo(e.target.value); limparErros("titulo"); }} placeholder="Material elétrico da Ponta Negra" />
      <div className={estilos.secao}>
        <p className={estilos.secaoTitulo} id="pedido-destino">Para onde vai</p>
        <div className={estilos.destinos} role="radiogroup" aria-labelledby="pedido-destino" onKeyDown={teclarNoDestino}>
          {destinos.map((d) => <button key={d.valor} type="button" role="radio" data-valor={d.valor} aria-checked={destino === d.valor} tabIndex={destino === d.valor ? 0 : -1} disabled={destinoEmLeitura} onClick={() => trocarDestino(d.valor)}>
            <d.icone size={16} {...ICONE} />{d.rotulo}
          </button>)}
        </div>
      </div>
      {destino === "estoque" && <p className={estilos.travado}>{carregandoVinculos ? "Conferindo os itens do estoque…" : "Ao confirmar a retirada, os itens entram no estoque."}</p>}
      {destino === "obra" ? <div className={m.campo}>
        <label htmlFor="pedido-projeto">Projeto</label>
        {destinoEmLeitura ? <p className={estilos.travado}>{obra?.nome ?? "-"}</p> : <Combo id="pedido-projeto" rotulo="Projeto" icone={FolderOpen} erro={Boolean(erros.obraId)} desabilitado={!empresa}
          placeholder={!empresa ? "Escolha a empresa primeiro" : obrasDaEmpresa.length ? "Buscar projeto" : "Nenhum projeto desta empresa"}
          texto={buscaDoDestino ?? obra?.nome ?? ""} aoDigitar={(t) => { setBuscaDoDestino(t); setObraId(null); }}
          aoEscolher={(o) => { setObraId(o.valor); setBuscaDoDestino(null); limparErros("obraId"); }} opcoes={opcoesDeObra} vazio="Nenhum projeto encontrado. O cadastro fica em Obras, na Engenharia." />}
        {erroDe("obraId")}
      </div> : null}
      {destino === "cliente" ? <div className={m.campo}>
        <label htmlFor="pedido-cliente">Cliente</label>
        {destinoEmLeitura ? <p className={estilos.travado}>{cliente?.nome ?? "-"}</p> : <Combo id="pedido-cliente" rotulo="Cliente" icone={Users} erro={Boolean(erros.clientId)}
          placeholder="Digite ao menos 2 letras do nome" texto={buscaDoDestino ?? cliente?.nome ?? ""} aoDigitar={(t) => { setBuscaDoDestino(t); setCliente(null); }}
          aoEscolher={(o) => { setCliente({ id: o.valor, nome: o.rotulo }); setBuscaDoDestino(null); limparErros("clientId"); }}
          opcoes={clientes.map((c) => ({ valor: c.id, rotulo: c.nome }))} vazio={termoDoCliente.length >= 2 ? "Nenhum cliente ativo com esse nome" : undefined} />}
        {erroDe("clientId")}
      </div> : null}
      <div className={estilos.secao}>
        <p className={estilos.secaoTitulo}>Itens</p>
        <ul className={estilos.itens}>
          {itens.map((i, n) => <LinhaDoItem key={i.chave} numero={n + 1} item={i} empresa={empresa} estoque={estoque} editavel={itensEditaveis}
            erroDaDescricao={erros[`item-${i.chave}-descricao`]} erroDaQuantidade={erros[`item-${i.chave}-quantidade`] ?? erroDaLinha(erros, linhasEnviadas, i.chave) ?? undefined}
            aoMudar={(parcial) => alterarItem(i.chave, parcial)} aoTirar={() => {
              setItens((atuais) => atuais.filter((x) => x.chave !== i.chave));
              limparErrosDoItem(i.chave, ["descricao", "quantidade"]);
              if (itens.length === 1) adicionarItemRef.current?.focus();
            }} />)}
          {itensEditaveis ? <li><button ref={adicionarItemRef} type="button" className={estilos.adicionar} onClick={() => {
            setItens((atuais) => [...atuais, itemVazio(proximaChave.current++)]);
            limparErros("itens");
          }}><Plus size={16} {...ICONE} />Adicionar item</button></li> : null}
        </ul>
        {!itensEditaveis ? <p className={estilos.travado}>Os itens só podem ser alterados até a análise de estoque.</p> : null}
        {erroDe("itens")}
      </div>
      <div className={estilos.tres}>
        <div className={m.campo}>
          <label htmlFor="pedido-entrega">Entrega desejada</label>
          <CampoDeData id="pedido-entrega" rotulo="Entrega desejada" valor={prazo} aoMudar={(dia, valida) => { setPrazo(dia); setDataLegivel(valida || dia !== ""); limparErros("prazoEntregaDesejado"); }} min={pedido && pedido.prazoEntregaDesejado < hoje ? undefined : hoje} entregaForaDoLimite invalido={Boolean(erros.prazoEntregaDesejado)} mostrarErro={false} />
          {erroDe("prazoEntregaDesejado")}
        </div>
        <CampoDeTexto id="pedido-orcado" rotulo="Valor orçado" icone={Banknote} inputMode="decimal" autoComplete="off" placeholder="Opcional" value={valorOrcado} erro={erros.valorOrcado} onChange={(e) => { setValorOrcado(e.target.value); limparErros("valorOrcado"); }} onBlur={() => { const d = decimalDigitado(valorOrcado); if (d) setValorOrcado(valorEmReais(d)!); }} />
        <CampoDeSelecao id="pedido-responsavel" rotulo="Responsável" icone={User} valor={responsavel} aoMudar={(v) => { setResponsavel(v); limparErros("responsavelId"); }} erro={erros.responsavelId}
          opcoes={[{ value: NINGUEM, label: "Sem responsável" }, ...opcoes.pessoas.map((p) => ({ value: p.id, label: p.nome }))]} />
      </div>
      <div className={m.campo}>
        <label htmlFor="pedido-observacao">Observação</label>
        <textarea id="pedido-observacao" className={estilos.observacao} rows={1} maxLength={4000} value={descricao} aria-invalid={erros.descricao ? true : undefined} onChange={(e) => { setDescricao(e.target.value); limparErros("descricao"); }} placeholder="Marca preferida, local de entrega…" />
        {erroDe("descricao")}
      </div>
    </div>
  </ModalPadrao>;
}

function LinhaDoItem({ numero, item, empresa, estoque, editavel, erroDaDescricao, erroDaQuantidade, aoMudar, aoTirar }: {
  numero: number;
  item: Item;
  empresa: CompanyKey | null;
  estoque: { itens: ItemDeEstoqueNaLista[] | null; indisponivel: boolean };
  editavel: boolean;
  erroDaDescricao?: string;
  erroDaQuantidade?: string;
  aoMudar: (parcial: Partial<Item>) => void;
  aoTirar: () => void;
}) {
  const u = unidadeDaLinha(item, estoque.itens);
  const vinculado = item.estoqueId ? estoque.itens?.find((x) => x.id.toLowerCase() === item.estoqueId!.toLowerCase()) ?? null : null;
  const termo = item.descricao.trim().toLocaleLowerCase("pt-BR");
  const sugestoes = (estoque.itens ?? []).filter((x) => x.empresa === empresa && x.ativo)
    .filter((x) => !termo || (vinculado && vinculado.nome.toLocaleLowerCase("pt-BR") === termo) || `${x.nome} ${x.codigo}`.toLocaleLowerCase("pt-BR").includes(termo))
    .slice(0, 20);
  const disponivel = Number(vinculado?.saldo.disponivel ?? 0);
  const pedida = Number(quantidadeDigitada(item.quantidade) ?? 0);
  const situacao = vinculado
    ? { tom: disponivel <= 0 ? "zero" : disponivel >= pedida ? "ok" : "parcial", texto: disponivel <= 0 ? "Sem estoque" : `${qtd(String(disponivel), vinculado.unidade)} no estoque` }
    : item.estoqueId ? { tom: "", texto: estoque.indisponivel ? "Ligado ao estoque" : "Ligado a um item do estoque" }
      : item.descricao.trim() ? { tom: "", texto: "Fora do estoque" } : null;
  const outroNome = vinculado && vinculado.nome !== item.descricao.trim() ? vinculado.nome : null;

  return <li className={estilos.item} role="group" aria-label={`Item ${numero}`}>
    <div className={estilos.itemLinha}>
      <div className={estilos.itemNome}>
        <Combo rotulo={`Descrição do item ${numero}`} semCaixa classeDaEntrada={estilos.itemEntrada} placeholder="Material ou serviço" erro={Boolean(erroDaDescricao)} desabilitado={!editavel}
          texto={item.descricao} aoDigitar={(descricao) => aoMudar({ descricao })}
          aoEscolher={(o) => { const x = estoque.itens?.find((y) => y.id === o.valor); if (x) aoMudar({ estoqueId: x.id, descricao: x.nome, ...unidadeAoVincular(item, x) }); }}
          opcoes={sugestoes.map((x) => ({ valor: x.id, rotulo: x.nome, detalhe: `${x.codigo} · ${qtd(x.saldo.disponivel, x.unidade)} no estoque` }))} />
        {situacao ? <span className={estilos.situacaoDoItem} data-tom={situacao.tom || undefined}>
          {outroNome ? `${outroNome} · ` : ""}{situacao.texto}
          {item.estoqueId && editavel ? <> · <button type="button" className={m.texto} style={{ height: "auto", padding: 0, fontSize: 11, lineHeight: "13px" }} onClick={() => aoMudar({ estoqueId: null })}>desvincular</button></> : null}
        </span> : null}
      </div>
      <div className={estilos.quantidade} data-erro={erroDaQuantidade ? "true" : undefined}>
        <input inputMode="decimal" autoComplete="off" aria-label={`Quantidade do item ${numero}`} aria-invalid={erroDaQuantidade ? true : undefined} placeholder="Qtd." disabled={!editavel} value={item.quantidade} onChange={(e) => aoMudar({ quantidade: e.target.value })} />
        <select aria-label={`Unidade do item ${numero}`} title={u.dica ?? undefined} value={u.exibida} disabled={u.travada || !editavel} onChange={(e) => aoMudar({ unidade: e.target.value })}>
          {[...new Set([...UNIDADES, u.exibida].filter(Boolean))].map((x) => <option key={x} value={x}>{x}</option>)}
        </select>
      </div>
      {editavel ? <button type="button" className={estilos.tirar} aria-label={`Remover item ${numero}`} onClick={aoTirar}><X size={16} {...ICONE} /></button> : null}
    </div>
    {u.conflito && editavel ? <div className={estilos.problemaDoItem} role="status">
      <span>{u.dica}</span>
      <button type="button" onClick={() => aoMudar(corrigirParaAUnidadeDoItem(u.conflito!))}>Usar {u.conflito.doItem} e digitar a quantidade</button>
    </div> : null}
    {erroDaDescricao ? <span className={m.erro} role="alert">{erroDaDescricao}</span> : null}
    {erroDaQuantidade ? <span className={m.erro} role="alert">{erroDaQuantidade}</span> : null}
  </li>;
}
