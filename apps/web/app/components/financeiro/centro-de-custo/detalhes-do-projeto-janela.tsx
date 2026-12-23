"use client";

import { projetoDoCentroRespostaSchema, type CompraDoProjeto, type EntradaDoProjeto, type FormatoDeExportacaoDoCentro, type ProjetoDoCentro } from "@plugga/shared";
import { ArrowDown, ArrowUp, ClipboardList, Download, LayoutDashboard, Link2, Package, UserRound, X, type LucideIcon } from "lucide-react";
import { useCallback, useEffect, useId, useMemo, useRef, useState, type KeyboardEvent } from "react";

import { podeAbrirPagina } from "../../../lib/acesso-paginas";
import type { AbaDoProjeto as AbaDaPagina } from "../../../lib/centro-de-custo-tela";
import { hrefDaFicha } from "../../../lib/clientes";
import { useSessionUser } from "../../../lib/use-session-user";
import type { ItemDoMenu } from "../../clientes/base/menu-de-acoes";
import { Modal } from "../../modal";
import { AbaCompras, type LinhaDeCompra } from "./aba-compras";
import { AbaDeContas, type AvisoDaAba, type LinhaDeConta } from "./aba-de-contas";
import { AbaMaterial, type LinhaDeMaterial } from "./aba-material";
import { AbaVisaoGeral } from "./aba-visao-geral";
import { baixarPorPost } from "./baixar-do-projeto";
import { CabecalhoDoProjeto } from "./cabecalho-do-projeto";
import estilos from "./detalhes-do-projeto-janela.module.css";
import {
  abasDoProjeto,
  categoriaDaSaida,
  diaEMes,
  diaLegivel,
  enderecoDoProjeto,
  entradasDaLista,
  faixaDeEntradas,
  faixaDeSaidas,
  reais,
  saidasDaLista,
  situacaoDaConta,
  type AbaDoProjeto,
} from "./detalhes-do-projeto";
import { FaixaDeContas } from "./faixa-de-contas";
import { JanelaDeLancamentoDoProjeto } from "./janela-de-lancamento-do-projeto";
import { baixarComprovanteDoLancamento, JanelaDaNotaDaConta, JanelaDeEdicaoDoPedido, JanelaDeNovoLancamentoDoProjeto } from "./janelas-de-apoio";
import { CancelarDespesaPopup, CancelarEntradaPopup, CancelarPedidoPopup, DevolverAoEstoqueJanela, NovaCotacaoJanela, PedirCompraJanela, RegistrarRecebimentoJanela } from "./janelas";
import {
  acaoDeVerCompra,
  acaoDeVerEntrada,
  acaoDeVerMaterial,
  acaoDeVerSaida,
  itensDaCompra,
  itensDaEntrada,
  itensDaSaida,
  itensDoMaterial,
  permissoesDoProjeto,
  type EfeitosDoMenu,
  type JanelaAberta,
} from "./menus-do-projeto";

const ICONE = { strokeWidth: 1.3, absoluteStrokeWidth: true, "aria-hidden": true } as const;

const ABAS: readonly { id: AbaDoProjeto; rotulo: string; icone: LucideIcon }[] = [
  { id: "visao-geral", rotulo: "Visão geral", icone: LayoutDashboard },
  { id: "entradas", rotulo: "Entradas", icone: ArrowDown },
  { id: "saidas", rotulo: "Saídas", icone: ArrowUp },
  { id: "material", rotulo: "Material", icone: Package },
  { id: "compras", rotulo: "Compras", icone: ClipboardList },
];

type Leitura = { tipo: "lendo" } | { tipo: "erro"; naoEncontrado: boolean } | { tipo: "pronto"; projeto: ProjetoDoCentro; hoje: string };

const COR_DO_RECEBIDO = "#00af88";
const COR_DO_A_RECEBER = "#91cac9";

/**
 * Detalhes do projeto (Figma 06E a 06K): a janela de 1040 px (358 no celular) com o topo em degradê, o botão "Novo lançamento", o menu "…" e as
 * abas Visão geral, Entradas, Saídas, Material e Compras. Lê `GET /financeiro/centro-de-custo/:projetoId` quando abre e de novo depois de
 * qualquer gravação; as janelas das ações (as de Lançamentos, Notas fiscais e Compras, e as do Centro de custo) abrem por cima, e `aoMudou()`
 * avisa a página para recarregar a lista atrás.
 */
export function DetalhesDoProjetoJanela({ projetoId, abaInicial = "visao-geral", aoFechar, aoMudou }: {
  projetoId: string;
  abaInicial?: AbaDaPagina;
  aoFechar: () => void;
  aoMudou: () => void;
}) {
  const id = useId();
  const { usuario } = useSessionUser();
  const [leitura, setLeitura] = useState<Leitura>({ tipo: "lendo" });
  const [tentativa, setTentativa] = useState(0);
  // Depois de gravar, o projeto é lido de novo sem voltar ao carregamento: a janela segue aberta, na mesma aba.
  const [recargas, setRecargas] = useState(0);
  const [aba, setAba] = useState<AbaDoProjeto>(abaInicial);
  const [janela, setJanela] = useState<JanelaAberta | null>(null);
  const [aviso, setAviso] = useState<AvisoDaAba | null>(null);
  const [destaque, setDestaque] = useState<string | null>(null);
  const [dialogo, setDialogo] = useState<HTMLElement | null>(null);
  const botoes = useRef<(HTMLButtonElement | null)[]>([]);
  const corpo = useRef<HTMLDivElement | null>(null);
  const guardarDialogo = useCallback((elemento: HTMLElement | null) => setDialogo(elemento?.closest("dialog") ?? null), []);

  useEffect(() => {
    const controle = new AbortController();
    setLeitura((atual) => (recargas > 0 && atual.tipo === "pronto" ? atual : { tipo: "lendo" }));
    fetch(`/api/financeiro/centro-de-custo/${encodeURIComponent(projetoId)}`, { signal: controle.signal, cache: "no-store" })
      .then(async (resposta) => {
        const lido = resposta.ok ? projetoDoCentroRespostaSchema.safeParse(await resposta.json()) : null;
        if (lido?.success) setLeitura({ tipo: "pronto", projeto: lido.data.projeto, hoje: lido.data.hoje });
        // Uma releitura que falha depois de gravar não derruba a janela: fica o que já estava na tela.
        else setLeitura((atual) => (recargas > 0 && atual.tipo === "pronto" ? atual : { tipo: "erro", naoEncontrado: resposta.status === 404 }));
      })
      .catch((erro: unknown) => { if (!(erro instanceof DOMException && erro.name === "AbortError")) setLeitura((atual) => (recargas > 0 && atual.tipo === "pronto" ? atual : { tipo: "erro", naoEncontrado: false })); });
    return () => controle.abort();
  }, [projetoId, tentativa, recargas]);

  // O aviso some sozinho, mas só conta o tempo com a janela livre: com outra janela por cima, a pessoa ainda não o viu.
  useEffect(() => { if (!aviso || janela) return; const t = setTimeout(() => setAviso(null), 8000); return () => clearTimeout(t); }, [aviso, janela]);
  useEffect(() => { corpo.current?.scrollTo({ top: 0 }); }, [aba]);
  useEffect(() => { if (!destaque) return; const t = setTimeout(() => setDestaque(null), 3200); return () => clearTimeout(t); }, [destaque]);

  const p = leitura.tipo === "pronto" ? leitura.projeto : null;
  const hoje = leitura.tipo === "pronto" ? leitura.hoje : "";
  const pode = useMemo(() => permissoesDoProjeto(usuario?.acesso, p?.ativo ?? false), [usuario, p?.ativo]);

  const recarregar = useCallback(() => setRecargas((n) => n + 1), []);
  const atualizou = useCallback(() => { recarregar(); aoMudou(); }, [recarregar, aoMudou]);
  const concluiu = useCallback((mensagem: string) => { setJanela(null); setAviso({ texto: mensagem, tom: "ok" }); atualizou(); }, [atualizou]);
  const fechouJanela = useCallback(() => setJanela(null), []);

  const efeitos: EfeitosDoMenu = useMemo(() => ({
    abrir: setJanela,
    baixarComprovante: (lancamentoId) => { void baixarComprovanteDoLancamento(lancamentoId).then((problema) => { if (problema) setAviso({ texto: problema, tom: "erro" }); }); },
    abrirEmOutraAba: (href) => { window.open(href, "_blank", "noopener,noreferrer"); },
    avisar: (texto) => setAviso({ texto, tom: "erro" }),
    verContaEmSaidas: (saidaId) => { setAba("saidas"); setDestaque(saidaId); },
  }), []);

  // ---------------------------------------------------------------- menu do projeto ("…")
  async function exportarResumo(formato: FormatoDeExportacaoDoCentro) {
    if (!p) return;
    const problema = await baixarPorPost("/api/financeiro/centro-de-custo/exportar", { ids: [p.id], formato }, `resumo-do-projeto.${formato}`);
    setAviso(problema ? { texto: problema, tom: "erro" } : { texto: `Resumo do projeto exportado em ${formato.toUpperCase()}.`, tom: "ok" });
  }
  async function copiarLink() {
    if (!p) return;
    try {
      await navigator.clipboard.writeText(`${window.location.origin}${enderecoDoProjeto(p.id, aba)}`);
      setAviso({ texto: "Link do projeto copiado.", tom: "ok" });
    } catch {
      setAviso({ texto: "Não foi possível copiar o link. Copie o endereço da barra do navegador.", tom: "erro" });
    }
  }
  const podeVerCliente = usuario ? podeAbrirPagina(usuario.acesso, "/clientes") : false;
  const menuDoProjeto: ItemDoMenu[] = p ? [
    { rotulo: "Exportar resumo em PDF", icone: Download, aoEscolher: () => void exportarResumo("pdf") },
    { rotulo: "Exportar resumo em CSV", icone: Download, aoEscolher: () => void exportarResumo("csv") },
    { rotulo: "Copiar link do projeto", icone: Link2, aoEscolher: () => void copiarLink(), divisorAntes: true },
    ...(p.cliente && podeVerCliente ? [{ rotulo: "Ver cliente", icone: UserRound, aoEscolher: () => efeitos.abrirEmOutraAba(hrefDaFicha(p.cliente!.id)) }] : []),
  ] : [];

  // ---------------------------------------------------------------- linhas das abas
  const linhasDeEntradas: LinhaDeConta[] = useMemo(() => (p ? entradasDaLista(p.entradas).map((e: EntradaDoProjeto) => ({
    id: e.id, titulo: e.descricao, apoio: e.codigo, apoioNoCelular: diaLegivel(e.vencimento), vencimento: e.vencimento, valor: e.valor,
    situacao: situacaoDaConta("entrada", e, hoje), itens: itensDaEntrada(e, pode, efeitos), aoVer: pode.receber ? acaoDeVerEntrada(e, efeitos) : undefined,
  })) : []), [p, hoje, pode, efeitos]);

  const linhasDeSaidas: LinhaDeConta[] = useMemo(() => (p ? saidasDaLista(p.saidas).map((s) => ({
    id: s.id, titulo: s.descricao, apoio: categoriaDaSaida(s), apoioNoCelular: `${categoriaDaSaida(s)} · ${diaEMes(s.vencimento)}`, vencimento: s.vencimento, valor: s.valor,
    situacao: situacaoDaConta("saida", s, hoje), itens: itensDaSaida(s, pode, efeitos), aoVer: pode.pagar ? acaoDeVerSaida(s, efeitos) : undefined,
  })) : []), [p, hoje, pode, efeitos]);

  const linhasDeMaterial: LinhaDeMaterial[] = useMemo(() => (p ? p.material.map((m) => ({ material: m, itens: itensDoMaterial(m, pode, efeitos), aoVer: acaoDeVerMaterial(m, pode, efeitos) })) : []), [p, pode, efeitos]);

  const linhasDeCompras: LinhaDeCompra[] = useMemo(() => (p ? p.compras.map((c: CompraDoProjeto) => {
    const conta = c.custo.tipo === "conta" ? p.saidas.find((s) => s.codigo === (c.custo as { codigo: string }).codigo && s.situacao !== "cancelada") ?? null : null;
    return { compra: c, itens: itensDaCompra(c, conta, pode, efeitos), aoVer: acaoDeVerCompra(c, pode, efeitos) };
  }) : []), [p, pode, efeitos]);

  // ---------------------------------------------------------------- abas por teclado
  function navegar(evento: KeyboardEvent<HTMLDivElement>) {
    const atual = abasDoProjeto.indexOf(aba);
    const focado = botoes.current.findIndex((b) => b === evento.target);
    const i = focado >= 0 ? focado : atual;
    const total = abasDoProjeto.length;
    const j = evento.key === "ArrowRight" ? (i + 1) % total : evento.key === "ArrowLeft" ? (i - 1 + total) % total : evento.key === "Home" ? 0 : evento.key === "End" ? total - 1 : null;
    if (j === null) return;
    evento.preventDefault();
    setAba(abasDoProjeto[j]!);
    botoes.current[j]?.focus();
  }

  function conteudoDaAba(projeto: ProjetoDoCentro) {
    if (aba === "visao-geral") return <AbaVisaoGeral projeto={projeto} hoje={hoje} aoVerTodos={setAba} />;
    if (aba === "entradas") {
      const f = faixaDeEntradas(projeto.entradas);
      return <AbaDeContas lado="entrada" projetoId={projeto.id} container={dialogo} linhas={linhasDeEntradas} aoAvisar={setAviso}
        faixa={<FaixaDeContas rotulo="Recebido" total={f.recebido} apoio={`de ${reais(f.contrato)} do contrato`} rotuloDoGrafico={`Recebido ${reais(f.recebido)} e a receber ${reais(f.aReceber)}`}
          partes={[{ rotulo: "Recebido", valor: f.recebido, cor: COR_DO_RECEBIDO }, { rotulo: "A receber", valor: f.aReceber, cor: COR_DO_A_RECEBER }]} />} />;
    }
    if (aba === "saidas") {
      const f = faixaDeSaidas(projeto.saidas);
      return <AbaDeContas lado="saida" projetoId={projeto.id} container={dialogo} linhas={linhasDeSaidas} destaque={destaque} aoAvisar={setAviso}
        faixa={<FaixaDeContas rotulo="Contas do projeto" total={f.total} apoio={`${reais(f.pagas)} pagos`} rotuloDoGrafico={`Contas do projeto por grupo: ${f.grupos.map((g) => `${g.rotulo} ${reais(g.valor)}`).join(", ") || "sem contas"}`}
          partes={f.grupos} />} />;
    }
    if (aba === "material") return <AbaMaterial material={projeto.material} linhas={linhasDeMaterial} container={dialogo} podeAbrirEstoque={pode.estoque} />;
    return <AbaCompras compras={projeto.compras} linhas={linhasDeCompras} container={dialogo} />;
  }

  const idDaAba = (a: AbaDoProjeto) => `${id}-${a}`;

  return <>
    <Modal rotulo={p ? `Detalhes do projeto ${p.nome}` : "Detalhes do projeto"} largura="larga" className={estilos.dialogo} aoFechar={aoFechar}>
      <div ref={guardarDialogo} style={{ display: "contents" }}>
        <CabecalhoDoProjeto projeto={p} titulo="Detalhes do projeto" containerDoMenu={dialogo} menu={menuDoProjeto} aoNovoLancamento={p && pode.novoLancamento ? () => setJanela({ tipo: "novo-lancamento" }) : null} />
        {p ? <>
          <div className={estilos.abas} role="tablist" aria-label="Seções do projeto" aria-orientation="horizontal" onKeyDown={navegar}>
            <div className={estilos.seletor} role="presentation">
              {ABAS.map((a, i) => <button key={a.id} ref={(el) => { botoes.current[i] = el; }} type="button" role="tab" id={idDaAba(a.id)} aria-selected={aba === a.id} aria-controls={`${id}-painel`} aria-label={a.rotulo}
                tabIndex={aba === a.id ? 0 : -1} className={estilos.aba} onClick={() => setAba(a.id)}>
                <a.icone size={16} {...ICONE} /><span>{a.rotulo}</span>
              </button>)}
            </div>
          </div>
          <div className={estilos.palco}>
            <div ref={corpo} id={`${id}-painel`} role="tabpanel" aria-labelledby={idDaAba(aba)} tabIndex={0} className={estilos.corpo}>
              {aviso ? <div className={estilos.aviso} data-tom={aviso.tom} role={aviso.tom === "erro" ? "alert" : "status"}>
                <span>{aviso.texto}</span>
                <button type="button" aria-label="Dispensar aviso" onClick={() => setAviso(null)}><X size={14} {...ICONE} /></button>
              </div> : null}
              {conteudoDaAba(p)}
            </div>
          </div>
        </> : leitura.tipo === "erro"
          ? <div className={estilos.erro} role="alert">
            <strong>{leitura.naoEncontrado ? "Projeto não encontrado" : "Não deu para carregar"}</strong>
            <p>{leitura.naoEncontrado ? "Este projeto não existe mais ou você não tem acesso a ele." : "Não foi possível ler o centro de custo deste projeto."}</p>
            {leitura.naoEncontrado ? null : <button type="button" onClick={() => setTentativa((n) => n + 1)}>Tentar de novo</button>}
          </div>
          : <div className={estilos.espera} role="status" aria-label="Carregando o centro de custo do projeto">
            <div className={estilos.bloco} style={{ height: 167 }} /><div className={estilos.bloco} style={{ height: 180 }} />
          </div>}
      </div>
    </Modal>

    {p ? subjanelas(p) : null}
  </>;

  function subjanelas(projeto: ProjetoDoCentro) {
    if (!janela) return null;
    switch (janela.tipo) {
      case "novo-lancamento":
        return <JanelaDeNovoLancamentoDoProjeto projeto={{ id: projeto.id, empresa: projeto.empresa }} podeDespesa={pode.pagar} podeReceita={pode.receber} aoFechar={fechouJanela} aoConcluido={concluiu} aoAvisar={setAviso}
          aoAbrirExistente={(lancamentoId) => setJanela({ tipo: "lancamento", id: lancamentoId, modo: "detalhes" })} />;
      case "lancamento":
        return <JanelaDeLancamentoDoProjeto key={`${janela.id}-${janela.modo}`} id={janela.id} modo={janela.modo} aoFechar={fechouJanela} aoConcluido={concluiu} aoAtualizou={atualizou} aoAvisar={setAviso} />;
      case "nota":
        return <JanelaDaNotaDaConta key={janela.id} lancamentoId={janela.id} lado={janela.lado} notaDaConta={janela.notaDaConta} aoFechar={fechouJanela} aoConcluido={concluiu} aoAvisar={setAviso} />;
      case "receber":
        return <RegistrarRecebimentoJanela entrada={janela.entrada} projetoNome={projeto.nome} aoFechar={fechouJanela} aoConcluido={concluiu} />;
      case "cancelar-entrada":
        return <CancelarEntradaPopup entrada={janela.entrada} aoFechar={fechouJanela} aoConcluido={concluiu} />;
      case "cancelar-despesa":
        return <CancelarDespesaPopup saida={janela.saida} aoFechar={fechouJanela} aoConcluido={concluiu} />;
      case "devolver":
        return <DevolverAoEstoqueJanela material={janela.material} projetoId={projeto.id} projetoNome={projeto.nome} aoFechar={fechouJanela} aoConcluido={concluiu} />;
      case "pedir-compra":
        return <PedirCompraJanela material={janela.material} projeto={{ id: projeto.id, nome: projeto.nome, tipo: projeto.tipo }} aoFechar={fechouJanela} aoConcluido={concluiu} />;
      case "nova-cotacao":
        return <NovaCotacaoJanela compra={janela.compra} aoFechar={fechouJanela} aoConcluido={concluiu} />;
      case "cancelar-pedido":
        return <CancelarPedidoPopup compra={janela.compra} aoFechar={fechouJanela} aoConcluido={concluiu} />;
      case "editar-pedido":
        return <JanelaDeEdicaoDoPedido key={janela.id} pedidoId={janela.id} aoFechar={fechouJanela} aoConcluido={concluiu} aoAvisar={setAviso} />;
    }
  }
}
