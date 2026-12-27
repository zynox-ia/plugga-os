"use client";

import type { ItemDeEstoqueNaLista, OpcoesDeCompraResposta, PedidoDeCompra } from "@plugga/shared";
import { Check, ClipboardList, Plus, User, X } from "lucide-react";
import { useEffect, useState, type FormEvent } from "react";

import { enviar } from "../../../lib/clientes";
import { COR_DA_EMPRESA, hojeEmManaus, numeroDoPedido, problemaDoPrazo, ROTULO_DA_EMPRESA } from "../../../lib/compras";
import { numeroDigitado, paraContrato, qtd } from "../../../lib/estoque";
import { corpoDoPedidoDeReposicao, pedidosDeReposicao, valorEstimado, type ModoDeReposicao } from "../../../lib/estoque-tela";
import { CampoDeSelecao, CampoDeTexto, estilosDoModal as m, ModalPadrao } from "../../clientes/base/modal-padrao";
import { dinheiro } from "../../compras/tela/formato";
import { ICONE } from "../../compras/tela/pecas";
import { FecharModal } from "../../modal";
import { CampoDeData } from "../../ui/campo-de-data";
import { MarcaDoItem } from "./pecas";
import estilos from "./pedir-compra.module.css";

const NINGUEM = "-";
const texto = (n: number) => n.toLocaleString("pt-BR", { maximumFractionDigits: 3 });
const sugerida = (i: ItemDeEstoqueNaLista) => (Number(i.saldo.faltaParaOMinimo) > 0 ? texto(Number(i.saldo.faltaParaOMinimo)) : "");

/**
 * "Pedir compra" (Figma 03N): um ou vários itens viram pedidos de compra
 * de reposição, um por empresa (ou um por item). Cada pedido é criado pela rota de
 * Compras; o que já foi criado sai da janela, e uma falha não o repete.
 */
export function PedirCompra({ itens, todos, modo, aoFechar, aoCriar }: {
  itens: ItemDeEstoqueNaLista[];
  /** Os itens ativos, para "Adicionar item". */
  todos: ItemDeEstoqueNaLista[];
  modo: ModoDeReposicao;
  aoFechar: () => void;
  /** Chamado ao terminar, com os pedidos criados. */
  aoCriar: (pedidos: { id: string; numero: number }[]) => void;
}) {
  const hoje = hojeEmManaus();
  const [linhas, setLinhas] = useState(() => itens.map((item) => ({ item, quantidade: sugerida(item) })));
  const [prazo, setPrazo] = useState("");
  const [responsavel, setResponsavel] = useState(NINGUEM);
  const [observacao, setObservacao] = useState("");
  const [pessoas, setPessoas] = useState<OpcoesDeCompraResposta["pessoas"]>([]);
  const [adicionando, setAdicionando] = useState(false);
  const [erros, setErros] = useState<Record<string, string>>({});
  const [criados, setCriados] = useState<{ id: string; numero: number }[]>([]);
  const [enviando, setEnviando] = useState(false);

  useEffect(() => {
    const controle = new AbortController();
    void enviar<OpcoesDeCompraResposta>("/api/suprimentos/compras/opcoes", "GET", undefined, controle.signal).then((r) => { if (r.ok && !controle.signal.aborted) setPessoas(r.dados.pessoas); });
    return () => controle.abort();
  }, []);

  const numeradas = linhas.map((l) => ({ ...l, numero: numeroDigitado(l.quantidade) }));
  const pedidos = pedidosDeReposicao(linhas, modo);
  const total = valorEstimado(numeradas);
  const fora = todos.filter((i) => !linhas.some((l) => l.item.id === i.id));
  const quantos = `${pedidos.length} ${pedidos.length === 1 ? "pedido" : "pedidos"}`;

  async function criar(evento: FormEvent) {
    evento.preventDefault();
    const faltas: Record<string, string> = {};
    for (const l of numeradas) if (l.numero === null || l.numero <= 0) faltas[l.item.id] = "Informe uma quantidade maior que zero.";
    const problema = problemaDoPrazo(prazo, hoje);
    if (problema) faltas.prazo = problema;
    if (!linhas.length) faltas.geral = "Adicione pelo menos um item.";
    setErros(faltas);
    if (Object.keys(faltas).length) return;

    setEnviando(true);
    const feitos = [...criados];
    const extras = { prazo, responsavelId: responsavel === NINGUEM ? null : responsavel, observacao };
    const contratadas = numeradas.map((l) => ({ item: l.item, quantidade: paraContrato(l.numero!, 3) }));
    for (const pedido of pedidosDeReposicao(contratadas, modo)) {
      const r = await enviar<PedidoDeCompra>("/api/suprimentos/compras/pedidos", "POST", corpoDoPedidoDeReposicao(pedido, extras));
      if (!r.ok) {
        setEnviando(false);
        setErros({ geral: `${feitos.length ? "Parte dos pedidos já foi criada. " : ""}${r.erro.mensagem}` });
        return;
      }
      feitos.push({ id: r.dados.id, numero: r.dados.numero });
      setCriados([...feitos]);
      setLinhas((atuais) => atuais.filter((l) => !pedido.linhas.some((p) => p.item.id === l.item.id)));
    }
    setEnviando(false);
    aoCriar(feitos);
  }

  // Fechar depois de criar parte dos pedidos ainda avisa a tela.
  const fechar = () => (criados.length ? aoCriar(criados) : aoFechar());

  return <ModalPadrao titulo="Pedir compra" subtitulo={linhas.length === 1 ? "1 item para repor o estoque" : `${linhas.length} itens para repor o estoque`} icone={ClipboardList} larguraDoModal={608} aoFechar={fechar} onSubmit={criar}
    rodape={<><FecharModal>{(f) => <button type="button" className={m.texto} onClick={f} disabled={enviando}>Cancelar</button>}</FecharModal>
      <button type="submit" className={m.primario} disabled={enviando || !linhas.length}><Check size={16} {...ICONE} />{enviando ? "Criando…" : pedidos.length > 1 ? `Criar ${quantos}` : "Criar pedido"}</button></>}>
    {erros.geral ? <p role="alert" className={`${m.aviso} ${m.avisoErro}`}>{erros.geral}</p> : null}
    {criados.length ? <p role="status" className={m.aviso}>Criado: {criados.map((p) => numeroDoPedido(p.numero)).join(", ")}</p> : null}

    <div className={estilos.itens}>
      {(["waze", "plugga"] as const).map((empresa) => {
        const daEmpresa = numeradas.filter((l) => l.item.empresa === empresa);
        if (!daEmpresa.length) return null;
        const soma = valorEstimado(daEmpresa);
        return <section key={empresa} aria-label={ROTULO_DA_EMPRESA[empresa]}>
          <header><i style={{ background: COR_DA_EMPRESA[empresa] }} aria-hidden="true" /><strong>{ROTULO_DA_EMPRESA[empresa]}</strong><span>{daEmpresa.length === 1 ? "1 item" : `${daEmpresa.length} itens`}</span>{soma === null ? null : <b>{dinheiro(soma)}</b>}</header>
          <ul>
            {daEmpresa.map(({ item: i, quantidade }) => <li key={i.id}>
              <MarcaDoItem categoria={i.categoria} />
              <div>
                <strong>{i.nome}</strong>
                <span data-situacao={i.saldo.situacao}>{Number(i.saldo.disponivel) > 0 ? `Tem ${qtd(i.saldo.disponivel, i.unidade)}` : "Sem estoque"}</span>
                {Number(i.estoqueMinimo) > 0 ? <small>mínimo {qtd(i.estoqueMinimo, i.unidade)}</small> : null}
                {erros[i.id] ? <small role="alert" className={estilos.erro}>{erros[i.id]}</small> : null}
              </div>
              <label data-erro={erros[i.id] ? "true" : undefined}>
                <input inputMode="decimal" autoComplete="off" aria-label={`Quantidade de ${i.nome}`} aria-invalid={erros[i.id] ? true : undefined} value={quantidade}
                  onChange={(e) => setLinhas((atuais) => atuais.map((l) => (l.item.id === i.id ? { ...l, quantidade: e.target.value } : l)))} />
                <span>{i.unidade}</span>
              </label>
              <button type="button" aria-label={`Tirar ${i.nome}`} onClick={() => setLinhas((atuais) => atuais.filter((l) => l.item.id !== i.id))}><X size={15} {...ICONE} /></button>
            </li>)}
          </ul>
        </section>;
      })}
      {adicionando && fora.length ? <div className={estilos.escolha}>
        <CampoDeSelecao id="repor-adicionar" rotulo="Item para adicionar" valor="" placeholder="Escolher item" aoMudar={(id) => { const item = fora.find((i) => i.id === id); if (item) setLinhas((atuais) => [...atuais, { item, quantidade: sugerida(item) }]); setAdicionando(false); }}
          opcoes={fora.map((i) => ({ value: i.id, label: `${i.nome} · ${i.codigo} · ${ROTULO_DA_EMPRESA[i.empresa]}` }))} />
      </div> : <button type="button" className={estilos.adicionar} disabled={!fora.length} onClick={() => setAdicionando(true)}><Plus size={16} {...ICONE} />Adicionar item</button>}
    </div>

    <div className={estilos.dupla}>
    <div className={m.campo}>
      <label htmlFor="repor-entrega">Entrega desejada</label>
      <CampoDeData id="repor-entrega" rotulo="Entrega desejada" valor={prazo} aoMudar={(dia) => { setPrazo(dia); setErros((e) => ({ ...e, prazo: "" })); }} min={hoje} entregaForaDoLimite invalido={Boolean(erros.prazo)} mostrarErro={false} />
      {erros.prazo ? <span className={m.erro} role="alert">{erros.prazo}</span> : null}
    </div>
    <CampoDeSelecao id="repor-responsavel" rotulo="Responsável" icone={User} valor={responsavel} aoMudar={setResponsavel}
      opcoes={[{ value: NINGUEM, label: "Sem responsável" }, ...pessoas.map((p) => ({ value: p.id, label: p.nome }))]} />
    </div>
    <CampoDeTexto id="repor-observacao" rotulo="Observação" maxLength={1000} value={observacao} onChange={(e) => setObservacao(e.target.value)} />

    {pedidos.length ? <div className={estilos.resumo}>
      <p><strong>Vira {quantos}</strong><span>{modo === "junto" ? "Um para cada empresa" : "Um para cada item"}</span></p>
      {total === null ? null : <p><span>Valor estimado</span><b>{dinheiro(total)}</b></p>}
    </div> : null}
  </ModalPadrao>;
}
