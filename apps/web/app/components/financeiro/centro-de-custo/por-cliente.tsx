"use client";

import { Trigger as TriggerDoSelect } from "@radix-ui/react-select";
import { ArrowDown, ArrowUp, Building, Calendar, ChevronDown, ChevronUp, Ellipsis } from "lucide-react";
import { Fragment, useEffect, useState, type CSSProperties, type MouseEvent, type ReactNode } from "react";

import { lerVencimentosDoCliente } from "../../../lib/centro-de-custo-arquivos";
import {
  acimaDoOrcamento,
  clientesEmTexto,
  GRUPO_SEM_CLIENTE_ID,
  ordensDosClientes,
  projetosEmTexto,
  ROTULO_DA_ORDEM_DOS_CLIENTES,
  semMovimento,
  tomDoResultado,
  valorDoCentro,
  type ClienteDoCentro,
  type FormatoDoResumo,
  type OrdemDosClientes,
  type VencimentoNaTela,
} from "../../../lib/centro-de-custo-tela";
import type { Projeto } from "../../../lib/centro-de-custo";
import { MenuDeAcoes } from "../../clientes/base/menu-de-acoes";
import { Select, SelectContent, SelectItem } from "../../ui/shadcn/select";
import { CaixaDeSelecao } from "../notas-fiscais/pecas-das-notas";
import estilos from "./por-cliente.module.css";
import { AvisoAcimaDoOrcamento, EmpresaPonto, ICONE, IconeDoTipo, itensDoMenuDoCliente, RiscosDoResultado, SeloDaSituacao, SeloDoResultado } from "./pecas-do-centro";

export type AcoesDoPorCliente = {
  aoVer: (p: Projeto) => void;
  aoExportarCliente: (c: ClienteDoCentro, formato: FormatoDoResumo) => void;
};

type Vencimentos = { estado: "carregando" } | { estado: "ok"; itens: VencimentoNaTela[] } | { estado: "erro"; mensagem: string };

/** Os próximos vencimentos do cliente, lidos quando ele abre. O grupo "Sem cliente" não tem (a API pede um cliente de verdade). */
function useVencimentosDoCliente(clienteId: string): [Vencimentos | null, () => void] {
  const [lidos, setLidos] = useState<{ id: string; vencimentos: Vencimentos } | null>(null);
  const [tentativa, setTentativa] = useState(0);
  const semLeitura = clienteId === GRUPO_SEM_CLIENTE_ID;
  useEffect(() => {
    if (semLeitura) return;
    const controle = new AbortController();
    setLidos({ id: clienteId, vencimentos: { estado: "carregando" } });
    void lerVencimentosDoCliente(clienteId, controle.signal).then((r) => {
      if (controle.signal.aborted) return;
      setLidos({ id: clienteId, vencimentos: r.ok ? { estado: "ok", itens: r.itens } : { estado: "erro", mensagem: r.mensagem } });
    });
    return () => controle.abort();
  }, [clienteId, semLeitura, tentativa]);
  if (semLeitura) return [null, () => undefined];
  return [lidos?.id === clienteId ? lidos.vencimentos : { estado: "carregando" }, () => setTentativa((n) => n + 1)];
}

function ValorDoCliente({ cliente }: { cliente: ClienteDoCentro }) {
  if (cliente.semMovimento) return <span className={estilos.valorDoCliente} data-tom="neutro">—</span>;
  return <span className={estilos.valorDoCliente} data-tom={tomDoResultado(cliente.resultado)}>{valorDoCentro(cliente.resultado)}</span>;
}

function LinhaDoCliente({ cliente, aberto, selecionando, marcado, celular, aoAbrir, aoAlternar }: {
  cliente: ClienteDoCentro; aberto: boolean; selecionando: boolean; marcado: boolean; celular: boolean; aoAbrir: () => void; aoAlternar: () => void;
}) {
  const aoClicar = (e: MouseEvent) => { if ((e.target as HTMLElement).closest("label, input")) return; if (selecionando) aoAlternar(); else aoAbrir(); };
  return <li className={estilos.item} data-aberto={aberto ? "true" : undefined}>
    <div className={estilos.linha} data-aberto={aberto ? "true" : undefined} data-selecionado={marcado ? "true" : undefined}>
      {selecionando ? <CaixaDeSelecao marcada={marcado} rotulo={`Selecionar o cliente ${cliente.nome}`} aoMudar={aoAlternar} /> : null}
      <button type="button" className={estilos.abrir} data-cliente={cliente.id} aria-expanded={celular ? aberto : undefined} aria-current={!celular && aberto ? "true" : undefined} onClick={aoClicar}>
        <span className={estilos.icone} aria-hidden="true"><Building size={18} {...ICONE} /></span>
        <span className={estilos.textos}><strong title={cliente.nome}>{cliente.nome}</strong><small>{projetosEmTexto(cliente.projetos.length)}</small></span>
        <ValorDoCliente cliente={cliente} />
        {celular ? <ChevronDown size={16} {...ICONE} className={estilos.chevron} /> : null}
      </button>
    </div>
  </li>;
}

function OrdemDosClientes({ ordem, aoMudar }: { ordem: OrdemDosClientes; aoMudar: (o: OrdemDosClientes) => void }) {
  return <Select value={ordem} onValueChange={(v) => aoMudar(v as OrdemDosClientes)}>
    <TriggerDoSelect className={estilos.ordem} aria-label="Ordem dos clientes"><span>{ROTULO_DA_ORDEM_DOS_CLIENTES[ordem]}{ordem !== "nome" ? <span className={estilos.primeiroNoCelular}> primeiro</span> : null}</span><ChevronDown size={12} {...ICONE} /></TriggerDoSelect>
    <SelectContent align="start">{ordensDosClientes.map((o) => <SelectItem key={o} value={o}>{ROTULO_DA_ORDEM_DOS_CLIENTES[o]}</SelectItem>)}</SelectContent>
  </Select>;
}

/** O cliente em destaque: a faixa em degradê com o resultado, o gasto, o recebido e os riscos. No celular o cabeçalho recolhe o cliente. */
function DestaqueDoCliente({ cliente, celular, aoRecolher, aoExportar }: { cliente: ClienteDoCentro; celular: boolean; aoRecolher: () => void; aoExportar: (formato: FormatoDoResumo) => void }) {
  const resumo = { gasto: cliente.gasto, recebido: cliente.recebido };
  return <section className={estilos.destaque} aria-label={`Cliente ${cliente.nome}`} data-cliente-aberto={cliente.id}>
    <div className={estilos.topo}>
      <span className={estilos.iconeDoDestaque} aria-hidden="true"><Building size={20} {...ICONE} /></span>
      <div className={estilos.nomeDoDestaque}><h2 title={cliente.nome}>{cliente.nome}</h2><span>{projetosEmTexto(cliente.projetos.length)}</span></div>
      {celular
        ? <button type="button" className={estilos.recolher} aria-label={`Recolher ${cliente.nome}`} aria-expanded="true" onClick={aoRecolher}><ChevronUp size={18} {...ICONE} /></button>
        : <MenuDeAcoes rotulo={`Ações de ${cliente.nome}`} gatilho={<button type="button" className={estilos.recolher} aria-label={`Mais ações de ${cliente.nome}`}><Ellipsis size={18} {...ICONE} /></button>} itens={itensDoMenuDoCliente(aoExportar)} />}
    </div>
    <div className={estilos.numeros}>
      <div className={estilos.resultadoDoDestaque}><span>Resultado</span><strong data-tom={cliente.semMovimento ? "neutro" : tomDoResultado(cliente.resultado)}>{cliente.semMovimento ? "—" : valorDoCentro(cliente.resultado)}</strong></div>
      <div className={estilos.fluxo}>
        <div className={estilos.valoresDoDestaque}>
          <span><small>Gasto</small><b>{valorDoCentro(cliente.gasto)}</b></span>
          <span><small>Recebido</small><b>{valorDoCentro(cliente.recebido)}</b></span>
        </div>
        <RiscosDoResultado resumo={resumo} alto sobre="escuro" />
      </div>
    </div>
  </section>;
}

function CardDoProjeto({ projeto, aoVer }: { projeto: Projeto; aoVer: (p: Projeto) => void }) {
  const r = projeto.resumo;
  const parado = semMovimento(projeto);
  const abrir = (e: MouseEvent) => { if (!(e.target as HTMLElement).closest("button")) aoVer(projeto); };
  return <article className={estilos.projeto} data-projeto={projeto.id} aria-label={projeto.nome} onClick={abrir}>
    <div className={estilos.cabecalhoDoProjeto}>
      <span className={estilos.iconeDoProjeto} aria-hidden="true"><IconeDoTipo projeto={projeto} size={18} /></span>
      <span className={estilos.nomeDoProjeto}>
        <button type="button" title={projeto.nome} onClick={() => aoVer(projeto)}>{projeto.nome}</button>
        <span className={estilos.tipoDoProjeto}><span>{projeto.tipo}</span><EmpresaPonto empresa={projeto.empresa} /></span>
      </span>
      <SeloDaSituacao situacao={projeto.situacao} />
    </div>
    <div className={estilos.gastoERecebido}>
      <span className={estilos.valoresDoProjeto}>
        {parado ? <span className={estilos.semMovimento}>Sem movimento</span> : <>
          <span className={estilos.gasto}><ArrowUp size={14} {...ICONE} />{valorDoCentro(r.gasto)}</span>
          <span className={estilos.recebido}><ArrowDown size={14} {...ICONE} />{valorDoCentro(r.recebido)}</span>
        </>}
      </span>
      <RiscosDoResultado resumo={r} />
    </div>
    <div className={estilos.rodapeDoProjeto}>
      <SeloDoResultado centavos={r.resultado} semMovimento={parado} compacto />
      {acimaDoOrcamento(projeto) ? <AvisoAcimaDoOrcamento /> : null}
    </div>
  </article>;
}

function ProximosVencimentos({ clienteId, celular }: { clienteId: string; celular: boolean }) {
  const [vencimentos, tentarDeNovo] = useVencimentosDoCliente(clienteId);
  if (vencimentos === null) return null;
  return <section className={estilos.vencimentos} aria-label="Próximos vencimentos" aria-busy={vencimentos.estado === "carregando" || undefined}>
    <h3>Próximos vencimentos</h3>
    {vencimentos.estado === "carregando" ? <ul className={estilos.esqueleto} aria-label="Carregando os vencimentos">{[0, 1, 2].map((i) => <li key={i}><span /><span /></li>)}</ul> : null}
    {vencimentos.estado === "erro" ? <div className={estilos.vazio} role="alert"><strong>Não foi possível carregar os vencimentos</strong><p>{vencimentos.mensagem}</p><button type="button" onClick={tentarDeNovo}>Tentar de novo</button></div> : null}
    {vencimentos.estado === "ok" && vencimentos.itens.length === 0 ? <div className={estilos.vazio} role="status"><strong>Nada a vencer</strong><p>Este cliente não tem contas a receber nem a pagar em aberto nos projetos.</p></div> : null}
    {vencimentos.estado === "ok" && vencimentos.itens.length > 0 ? <ul>
      {vencimentos.itens.map((v) => <li key={`${v.tipo}-${v.id}`} className={estilos.vencimento}>
        <span className={estilos.tipo} data-tipo={v.tipo} aria-hidden="true">{v.tipo === "saida" ? <ArrowUp size={16} {...ICONE} /> : <ArrowDown size={16} {...ICONE} />}</span>
        <span className={estilos.textoDoVencimento}>
          <strong title={v.descricao}>{v.descricao}</strong>
          <small>{v.projetoNome}{celular ? ` · ${v.dia}` : ""}</small>
          <span className="sr-only">{v.tipo === "saida" ? "A pagar" : "A receber"}</span>
        </span>
        <span className={estilos.dia}><Calendar size={14} {...ICONE} />{v.dia}</span>
        <b className={estilos.valorDoVencimento}>{valorDoCentro(v.valor)}</b>
      </li>)}
    </ul> : null}
  </section>;
}

function DetalheDoCliente({ cliente, celular, aoRecolher, acoes, comDestaque = true }: { cliente: ClienteDoCentro; celular: boolean; aoRecolher: () => void; acoes: AcoesDoPorCliente; comDestaque?: boolean }) {
  return <div className={estilos.detalhe}>
    {comDestaque ? <DestaqueDoCliente cliente={cliente} celular={celular} aoRecolher={aoRecolher} aoExportar={(f) => acoes.aoExportarCliente(cliente, f)} /> : null}
    <div className={estilos.projetos}>{cliente.projetos.map((p, i) => <div key={p.id} className={estilos.entra} style={{ "--i": i } as CSSProperties}><CardDoProjeto projeto={p} aoVer={acoes.aoVer} /></div>)}</div>
    <ProximosVencimentos clienteId={cliente.id} celular={celular} />
  </div>;
}

/**
 * Por cliente (Figma 06C): à esquerda os clientes, do maior resultado ao menor, e à direita o cliente aberto, com a faixa em degradê, os cartões dos
 * projetos e os próximos vencimentos. No celular o cliente abre dentro da lista. O cliente aberto vai no endereço.
 */
export function PorCliente({ clientes, aberto, celular, selecionando, marcados, ordem, acoes, botaoDaSelecao, aoMudarOrdem, aoAbrir, aoAlternar }: {
  clientes: readonly ClienteDoCentro[];
  aberto: ClienteDoCentro | null;
  celular: boolean;
  selecionando: boolean;
  marcados: readonly string[];
  ordem: OrdemDosClientes;
  acoes: AcoesDoPorCliente;
  /** O botão que liga a seleção (é da tela, que guarda o estado). */
  botaoDaSelecao: ReactNode;
  aoMudarOrdem: (o: OrdemDosClientes) => void;
  aoAbrir: (id: string | undefined) => void;
  aoAlternar: (id: string) => void;
}) {
  const linha = (c: ClienteDoCentro) => <LinhaDoCliente cliente={c} aberto={aberto?.id === c.id} selecionando={selecionando} marcado={marcados.includes(c.id)} celular={celular} aoAbrir={() => aoAbrir(aberto?.id === c.id && celular ? undefined : c.id)} aoAlternar={() => aoAlternar(c.id)} />;
  const cabecalho = <div className={estilos.cabecalho}>
    <div className={estilos.titulo}><h2>{clientesEmTexto(clientes.length)}</h2><OrdemDosClientes ordem={ordem} aoMudar={aoMudarOrdem} /></div>
    {botaoDaSelecao}
  </div>;
  if (celular) {
    return <div className={estilos.celular}>
      {cabecalho}
      <ul className={estilos.clientes}>{clientes.map((c) => <Fragment key={c.id}>
        {aberto?.id === c.id && !selecionando
          ? <li className={estilos.abertoNoCelular}><DestaqueDoCliente cliente={c} celular aoRecolher={() => aoAbrir(undefined)} aoExportar={(f) => acoes.aoExportarCliente(c, f)} /><DetalheDoCliente cliente={c} celular aoRecolher={() => aoAbrir(undefined)} acoes={acoes} comDestaque={false} /></li>
          : linha(c)}
      </Fragment>)}</ul>
    </div>;
  }
  return <div className={estilos.grade}>
    <section className={estilos.painel} aria-label="Clientes">
      {cabecalho}
      <ul className={estilos.clientes}>{clientes.map((c) => <Fragment key={c.id}>{linha(c)}</Fragment>)}</ul>
    </section>
    {aberto ? <DetalheDoCliente key={aberto.id} cliente={aberto} celular={false} aoRecolher={() => aoAbrir(undefined)} acoes={acoes} /> : null}
  </div>;
}
