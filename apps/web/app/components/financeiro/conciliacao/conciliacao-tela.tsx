"use client";

import { Trigger as TriggerDoSelect } from "@radix-ui/react-select";
import {
  conciliarSchema,
  criarTarifaSchema,
  criarTarifasSchema,
  desfazerConciliacaoSchema,
  conciliarSugeridosSchema,
  LIMITE_DE_PARES_VISTOS,
  sugeridosConciliadosSchema,
  extratoImportadoSchema,
  marcarNaConciliacaoSchema,
  type ContaCorrente,
  type ExtratoImportado,
  type LancamentoNaConciliacao,
  type MovimentoDoExtrato,
  type OpcoesDoFinanceiro,
  type PainelDaConciliacao,
} from "@plugga/shared";
import { Calendar, Check, ChevronDown, CircleCheck, Clock, List, Pencil, Plus, Search, Sparkles, Upload, FileText, ArrowUpDown, Circle, X } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";

import { MenuDeAcoes } from "../../clientes/base/menu-de-acoes";
import { lerErro } from "../../../lib/clientes";
import { hojeEmManaus } from "../../../lib/compras";
import { contasDaTela } from "../../../lib/configuracoes-do-financeiro";
import { correcaoDoPar, escopoDoSaldo, hrefDaConciliacao, motivoSemCriacao, opcoesDeCriacao, outrasContasDaLinha, periodoAceito, saldosDaConciliacao, type FiltrosDaConciliacao } from "../../../lib/conciliacao";
import { avisoDoLote,
  casaComABusca,
  leiturasPorConta,
  porcentagemConciliada,
  quandoFoiLido,
  rotuloDaCriacao,
  rotuloDasTarifas,
  rotuloDoLote,
  textoDaDiferenca,
  diferencaDoPar,
  valorEmReaisDaConciliacao,
  diaDaConciliacao,
  valorDoLancamentoNaConciliacao,
  escolhasDasLinhas, rotuloDosPossiveis,
  chaveDoLado,
  tarifasDoLote,
  NENHUM_DESTES,
  semOsDispensados,
} from "../../../lib/conciliacao-tela";
import { atalhosDeMes, escolhaDoPeriodo } from "../../../lib/periodo-por-atalho";
import { rotuloDoIntervalo } from "../../../lib/periodo-livre";
import { validarCorpo, type EsquemaDeCorpo } from "../../../lib/requisicao";
import { Select, SelectContent, SelectItem } from "../../ui/shadcn/select";
import { NovoLancamento } from "../novo-lancamento/novo-lancamento";
import { LogoDaConta } from "../lancamentos/logo-do-banco";
import { ConciliadoPopup } from "./conciliado-popup";
import { CorrigirValorJanela } from "./corrigir-valor-janela";
import { CriarTarifaJanela, CriarTarifasEmLoteJanela } from "./criar-tarifa-janela";
import { DesfazerConciliacaoPopup } from "./desfazer-popup";
import { ImportarExtratoJanela } from "./importar-extrato-janela";
import { BotaoDoPar, CartaoDoExtrato, CartaoDoLancamento, CartaoDoRelogio, CartaoQueFalta, ParDaConciliacao, SecaoDaConciliacao, TextoDoCentro, type FaseDaAnimacao } from "./pecas-da-conciliacao";
import estilos from "./conciliacao-tela.module.css";
import { fraseDaRecusa } from "../../../lib/recusa-da-api";

const NOMES_DO_MES = ["Janeiro", "Fevereiro", "Março", "Abril", "Maio", "Junho", "Julho", "Agosto", "Setembro", "Outubro", "Novembro", "Dezembro"] as const;
const rotuloDoMes = (chave: string): string => { const [ano, mes] = chave.split("-").map(Number) as [number, number]; return `${NOMES_DO_MES[mes - 1] ?? chave} de ${ano}`; };
const dormir = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
const semMovimento = () => typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

async function enviarJson(url: string, schema: EsquemaDeCorpo<unknown>, corpo: unknown): Promise<{ ok: true; data: unknown } | { ok: false; message: string; porCampo?: Record<string, string> }> {
  const validado = validarCorpo(schema, corpo);
  if (!validado.ok) return validado;
  try {
    const resposta = await fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(validado.dados) });
    const payload: unknown = await resposta.json().catch(() => null);
    if (!resposta.ok) {
      const erro = lerErro(payload, "Não foi possível concluir. Tente de novo.");
      return { ok: false, message: fraseDaRecusa(erro), porCampo: erro.porCampo };
    }
    return { ok: true, data: payload };
  } catch {
    return { ok: false, message: "Sem conexão com o servidor. Tente de novo." };
  }
}

const rotuloDaConta = (conta: Pick<ContaCorrente, "nome" | "empresa">): { nome: string; empresa: string } => ({ nome: conta.nome.trim(), empresa: conta.empresa === "waze" ? "Waze" : "Plugga" });


/**
 * Conciliação (Figma 04A a 04G5): o extrato do banco à esquerda, o lançamento do Plugga OS à direita e, no meio, a ação que liga os dois.
 * Cada seção é um estado do par: Sugeridos (concilia), Sem lançamento (cria), Valor diferente (corrige), Sem extrato (vê depois) e Conciliados
 * (desfaz). Conciliar anima o par se encaixando e termina no pop-up "Conciliado!".
 */
export function ConciliacaoTela({ filtros, painel, opcoes, gerente, buscaCliente, usuario }: {
  filtros: FiltrosDaConciliacao;
  painel: PainelDaConciliacao;
  opcoes: OpcoesDoFinanceiro | null;
  gerente: boolean;
  buscaCliente: boolean;
  usuario: { id: string; nome: string };
}) {
  const router = useRouter();
  const hoje = hojeEmManaus();
  const [ocupado, setOcupado] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const [erroDaJanela, setErroDaJanela] = useState<string | null>(null);
  /** O que a API apontou por campo na última recusa de uma janela (as de tarifa mostram embaixo do campo). */
  const [camposRecusados, setCamposRecusados] = useState<Record<string, string>>({});
  const [aviso, setAviso] = useState<string | null>(null);
  const [busca, setBusca] = useState("");
  const [celular, setCelular] = useState(false);
  useEffect(() => { setCelular(window.matchMedia("(max-width: 640px)").matches); }, []);
  const [importando, setImportando] = useState(false);
  const [loteTarifas, setLoteTarifas] = useState(false);
  const [tarifaId, setTarifaId] = useState<string | null>(null);
  const [corrigirId, setCorrigirId] = useState<string | null>(null);
  const [criarId, setCriarId] = useState<string | null>(null);
  const [desfazerId, setDesfazerId] = useState<string | null>(null);
  const [verConciliados, setVerConciliados] = useState(filtros.aba === "conciliados");
  const [escolhidos, setEscolhidos] = useState<Record<string, string>>({});
  const [animando, setAnimando] = useState<{ id: string; fase: FaseDaAnimacao } | null>(null);
  const [sucesso, setSucesso] = useState<{ favorecido: string; conta: string | null; valor: string; conciliados: number } | null>(null);
  useEffect(() => { if (!aviso) return; const t = setTimeout(() => setAviso(null), 7000); return () => clearTimeout(t); }, [aviso]);

  const contas = opcoes ? contasDaTela(opcoes, filtros.empresa ?? null).filter((c) => c.ativa) : [];
  const todasAsContas = opcoes?.contasCorrentes ?? [];
  const contaPorId = useMemo(() => new Map(todasAsContas.map((c) => [c.id, c])), [todasAsContas]);
  const porId = useMemo(() => {
    const mapa = new Map<string, LancamentoNaConciliacao>();
    for (const l of [...painel.semExtrato, ...(painel.lancamentosCandidatos ?? []), ...painel.sugeridos.map((p) => p.lancamento), ...painel.valorDiferente.map((p) => p.lancamento), ...painel.conciliados.map((p) => p.lancamento)]) mapa.set(chaveDoLado(l), l);
    return mapa;
  }, [painel]);

  const ir = (proximo: FiltrosDaConciliacao) => router.push(hrefDaConciliacao(proximo));
  const escopo = { de: filtros.de, ate: filtros.ate, ...(filtros.empresa ? { empresa: filtros.empresa } : {}), ...(filtros.conta ? { contaCorrenteId: filtros.conta } : {}) };

  async function agir(url: string, schema: EsquemaDeCorpo<unknown>, corpo: unknown, mensagem: string, naJanela = false) {
    setOcupado(true);
    setErro(null);
    setErroDaJanela(null);
    setCamposRecusados({});
    const r = await enviarJson(url, schema, corpo);
    setOcupado(false);
    if (!r.ok) { if (naJanela) { setErroDaJanela(r.message); setCamposRecusados(r.porCampo ?? {}); } else setErro(r.message); return null; }
    if (mensagem) setAviso(mensagem);
    router.refresh();
    return r.data;
  }

  // ---------- período e conta
  const atalhosDoPeriodo = atalhosDeMes(hoje, 12, rotuloDoMes);
  const periodo = escolhaDoPeriodo(filtros.de, filtros.ate, atalhosDoPeriodo);
  const rotuloDoPeriodo = periodo.intervalo ? rotuloDoIntervalo(periodo.intervalo) : (atalhosDoPeriodo.find((a) => a.value === periodo.atalho)?.label ?? rotuloDoMes(filtros.de.slice(0, 7)));
  const mudarPeriodo = (valor: string) => { const alvo = atalhosDoPeriodo.find((a) => a.value === valor); if (alvo && periodoAceito(alvo.de, alvo.ate)) ir({ ...filtros, de: alvo.de, ate: alvo.ate }); };
  const escopoDoSaldoAtual = escopoDoSaldo(todasAsContas, filtros);
  const contaAtual = escopoDoSaldoAtual.conta;
  const contaForaDaLista = contaAtual && !contas.some((c) => c.id === contaAtual.id) ? contaAtual : null;
  const saldos = escopoDoSaldoAtual.tipo === "contas" ? saldosDaConciliacao(escopoDoSaldoAtual.contas) : null;
  const saldoDoPluggaOS = saldos?.tipo === "calculado" ? valorEmReaisDaConciliacao(saldos.calculado) : "—";

  // ---------- busca
  const passa = (movimento: Pick<MovimentoDoExtrato, "descricao" | "valor"> | null, lancamento: Pick<LancamentoNaConciliacao, "favorecido" | "codigo" | "descricao" | "valor"> | null) =>
    casaComABusca(busca, [movimento?.descricao, lancamento?.favorecido, lancamento?.codigo, lancamento?.descricao], [movimento?.valor, lancamento?.valor].filter((v): v is string => Boolean(v)));
  const sugeridos = painel.sugeridos.filter((p) => passa(p.movimento, p.lancamento));
  const linhasSemLancamento = semOsDispensados(painel.semLancamento, escolhidos);
  const semLancamento = linhasSemLancamento.filter((m) => passa(m, null));
  const diferentes = painel.valorDiferente.filter((p) => passa(p.movimento, p.lancamento));
  const semExtrato = painel.semExtrato.filter((l) => passa(null, l));
  const conciliados = painel.conciliados.filter((p) => passa(p.movimento, p.lancamento));

  // ---------- criação pela linha
  const acessoDaCriacao = { gerente, buscaCliente };
  const podeCriar = (m: MovimentoDoExtrato) => opcoes !== null && opcoesDeCriacao(m, acessoDaCriacao, outrasContasDaLinha(opcoes, m).length).length > 0;
  const semCriacao = (m: MovimentoDoExtrato) => (opcoes ? motivoSemCriacao(m, acessoDaCriacao, outrasContasDaLinha(opcoes, m).length) : null);
  const emCriacao = painel.semLancamento.find((m) => m.id === criarId);
  const emTarifa = painel.semLancamento.find((m) => m.id === tarifaId);
  // O de valor diferente que a pessoa ligou à mão (só a gerência: é quem corrige o valor). A perna de transferência fica de fora.
  const outrosDe = (m: { deOutroValor?: string[] | undefined }) => (gerente ? (m.deOutroValor ?? []).flatMap((id) => { const l = porId.get(id); return l && !l.transferencia ? [l] : []; }) : []);
  const ligados = linhasSemLancamento.flatMap((m) => {
    const lancamento = outrosDe(m).find((l) => chaveDoLado(l) === escolhidos[m.id]);
    return lancamento ? [{ movimento: m, lancamento, diferenca: diferencaDoPar(m.valor, lancamento.valor) }] : [];
  });
  const tarifas = tarifasDoLote(semLancamento, new Set(ligados.map((p) => p.movimento.id)));
  const emCorrecao = painel.valorDiferente.find((p) => p.movimento.id === corrigirId) ?? ligados.find((p) => p.movimento.id === corrigirId);
  const correcao = emCorrecao ? correcaoDoPar(emCorrecao, gerente) : null;
  const emDesfazer = painel.conciliados.find((p) => p.movimento.id === desfazerId);
  const nomeDaConta = (contaId: string): string | null => { const c = contaPorId.get(contaId); return c ? c.nome.trim() : null; };

  // ---------- conciliar um par, com a animação
  async function conciliar(par: { movimento: MovimentoDoExtrato; lancamento: LancamentoNaConciliacao }) {
    if (animando || ocupado) return;
    setErro(null);
    const movimento = semMovimento();
    if (!movimento) setAnimando({ id: par.movimento.id, fase: "clique" });
    setOcupado(true);
    const chamada = enviarJson("/api/financeiro/conciliacao/conciliar", conciliarSchema, { movimentoId: par.movimento.id, lancamentoId: par.lancamento.id, ...(par.lancamento.baixaId ? { baixaId: par.lancamento.baixaId } : {}) });
    if (!movimento) {
      await dormir(180); setAnimando({ id: par.movimento.id, fase: "aproxima" });
      await dormir(300); setAnimando({ id: par.movimento.id, fase: "encaixa" });
      await dormir(300);
    }
    const r = await chamada;
    setOcupado(false);
    // O par pode ter mudado por outra pessoa: o erro fica na tela e a lista é lida de novo.
    if (!r.ok) { setAnimando(null); setErro(r.message); router.refresh(); return; }
    setSucesso({ favorecido: par.lancamento.favorecido, conta: nomeDaConta(par.movimento.contaCorrenteId), valor: par.lancamento.valor, conciliados: painel.resumo.conciliados + 1 });
    setAnimando(null);
    router.refresh();
  }

  // ---------- "Conciliar os N": vão só os pares na tela (a busca vale), e a API diz quais ficaram de fora
  async function conciliarTodos() {
    const vistos = sugeridos.slice(0, LIMITE_DE_PARES_VISTOS)
      .map((p) => ({ movimentoId: p.movimento.id, lancamentoId: p.lancamento.id, ...(p.lancamento.baixaId ? { baixaId: p.lancamento.baixaId } : {}) }));
    const lido = sugeridosConciliadosSchema.safeParse(await agir("/api/financeiro/conciliacao/conciliar-sugeridos", conciliarSugeridosSchema, { ...escopo, vistos }, ""));
    if (!lido.success) return;
    const tipoDoPar = new Map(painel.sugeridos.map((p) => [p.movimento.id, p.lancamento.tipo]));
    setAviso(avisoDoLote(lido.data.conciliados, lido.data.deFora.map((f) => ({ motivo: f.motivo, tipo: tipoDoPar.get(f.movimentoId) ?? "entrada" }))));
  }

  function irParaProximo() {
    setSucesso(null);
    const alvo = document.querySelector<HTMLElement>("[data-par-sugerido]");
    alvo?.scrollIntoView({ behavior: semMovimento() ? "auto" : "smooth", block: "center" });
    alvo?.querySelector<HTMLButtonElement>("button")?.focus({ preventScroll: true });
  }

  const candidatosDe = (m: { candidatos?: string[] | undefined }) => (m.candidatos ?? []).flatMap((id) => { const l = porId.get(id); return l ? [l] : []; });
  // Sobre todas as linhas do painel (não só as que a busca mostra): a escolha e a disputa não dependem do filtro.
  const escolhas = escolhasDasLinhas(linhasSemLancamento.map((m) => ({ id: m.id, candidatos: candidatosDe(m).map(chaveDoLado) })), escolhidos);
  const faseDe = (movimentoId: string) => (animando?.id === movimentoId ? animando.fase : null);
  const lote = rotuloDoLote(Math.min(sugeridos.length, LIMITE_DE_PARES_VISTOS));
  const centroDeConciliar = (par: { movimento: MovimentoDoExtrato; lancamento: LancamentoNaConciliacao }) =>
    <BotaoDoPar rotulo="Conciliar" icone={Check} desabilitado={ocupado} ativo={faseDe(par.movimento.id) === "clique"} aoClicar={() => void conciliar(par)} />;

  const progresso = porcentagemConciliada(painel.resumo.conciliados, painel.resumo.movimentos);
  const leituras = leiturasPorConta(painel.extratos);
  const rotuloDeConta = (c: ContaCorrente) => { const r = rotuloDaConta(c); return <><strong>{r.nome}</strong><small>· {r.empresa}</small></>; };

  return <div className={estilos.pagina}>
    <header className={estilos.cabecalho}>
      <div className={estilos.titulos}><h1>Conciliação</h1><p><span className={estilos.soNoDesktop}>Confira o extrato do banco com os lançamentos.</span><span className={estilos.soNoCelular}>Extrato do banco e lançamentos.</span></p></div>
      <div className={estilos.acoes}>
        <label className={estilos.busca}><Search size={18} strokeWidth={1.3} absoluteStrokeWidth aria-hidden="true" />
          <input type="search" value={busca} maxLength={120} onChange={(e) => setBusca(e.target.value)} placeholder={celular ? "Buscar…" : "Buscar no extrato…"} aria-label="Buscar no extrato e nos lançamentos" /></label>
        <button type="button" className={estilos.primario} onClick={() => setImportando(true)} disabled={!opcoes || contas.length === 0}><Upload size={16} strokeWidth={1.4} absoluteStrokeWidth aria-hidden="true" />Importar extrato</button>
      </div>
    </header>

    <div className={estilos.contaEPeriodo}>
      <div className={estilos.seletores}>
        <Select value={filtros.conta ?? "todas"} onValueChange={(v) => ir({ ...filtros, ...(v === "todas" ? { conta: undefined } : { conta: v }) })}>
          <TriggerDoSelect className={estilos.gatilho} aria-label="Conta">
            {contaAtual ? <><LogoDaConta conta={contaAtual} tamanho={22} />{rotuloDeConta(contaAtual)}</> : <strong>Todas as contas</strong>}
            <ChevronDown size={16} strokeWidth={1.3} absoluteStrokeWidth aria-hidden="true" />
          </TriggerDoSelect>
          <SelectContent align="start">
            <SelectItem value="todas">Todas as contas</SelectItem>
            {[...contas, ...(contaForaDaLista ? [contaForaDaLista] : [])].map((c) => <SelectItem key={c.id} value={c.id} icone={<LogoDaConta conta={c} tamanho={20} />}>{`${rotuloDaConta(c).nome} · ${rotuloDaConta(c).empresa}${c.ativa ? "" : " (inativa)"}`}</SelectItem>)}
          </SelectContent>
        </Select>
        <Select value={periodo.atalho || "intervalo"} onValueChange={mudarPeriodo}>
          <TriggerDoSelect className={estilos.gatilho} aria-label="Período">
            <Calendar size={16} strokeWidth={1.3} absoluteStrokeWidth aria-hidden="true" /><strong>{rotuloDoPeriodo}</strong>
            <ChevronDown size={16} strokeWidth={1.3} absoluteStrokeWidth aria-hidden="true" />
          </TriggerDoSelect>
          <SelectContent align="start">
            {periodo.intervalo ? <SelectItem value="intervalo" disabled>{rotuloDoPeriodo}</SelectItem> : null}
            {atalhosDoPeriodo.map((a) => <SelectItem key={a.value} value={a.value}>{a.label}</SelectItem>)}
          </SelectContent>
        </Select>
      </div>
      <span className={estilos.lido}>{quandoFoiLido(painel.extratos, hoje)}</span>
    </div>

    {erro ? <p className={`${estilos.aviso} ${estilos.avisoErro}`} role="alert">{erro}</p> : null}
    {aviso ? <p className={estilos.aviso} role="status">{aviso}</p> : null}
    {opcoes === null ? <p className={`${estilos.aviso} ${estilos.avisoAlerta}`} role="status">Não foi possível carregar as contas e as categorias: importar extrato, criar e corrigir ficam desligados até recarregar a página.</p> : null}

    <section className={estilos.progresso} aria-label="Progresso da conciliação">
      <div className={estilos.conciliados}>
        <div className={estilos.linhaDoProgresso}>
          <div className={estilos.contagem}><strong>{painel.resumo.conciliados} de {painel.resumo.movimentos}</strong><span>conciliados</span></div>
          <span className={estilos.porcento}>{progresso}%</span>
        </div>
        <div className={estilos.trilho} role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={progresso} aria-label="Conciliados"><i style={{ width: `${progresso}%` }} /></div>
      </div>
      <div className={estilos.valores}>
        <div className={estilos.valor}><small>Falta conciliar</small><strong>{valorEmReaisDaConciliacao(painel.resumo.faltaConciliar)}</strong></div>
        <div className={estilos.valor} title={saldos?.tipo === "oculto" ? "Você só vê um dos lados: o saldo seria parcial." : saldos?.tipo === "sem-saldo-inicial" ? "Informe o saldo inicial da conta em Configurações do Financeiro." : undefined}><small>Saldo no Plugga OS</small><strong>{saldoDoPluggaOS}</strong></div>
      </div>
    </section>

    <div className={estilos.titulosDosLados} aria-hidden="true"><span>No extrato do banco</span><span>No Plugga OS</span></div>

    {painel.sugeridos.length > 0 ? <SecaoDaConciliacao icone={Sparkles} nome="Sugeridos" total={sugeridos.length} sub="O valor e a data batem." pares={sugeridos.length}
      acao={lote ? <button type="button" className={estilos.primario} disabled={ocupado || !!animando} onClick={() => void conciliarTodos()}>
        <Check size={16} strokeWidth={1.4} absoluteStrokeWidth aria-hidden="true" />{lote}</button> : undefined}>
      {sugeridos.map((par) => <ParDaConciliacao key={par.movimento.id} sugerido fase={faseDe(par.movimento.id)} extrato={<CartaoDoExtrato movimento={par.movimento} />} lancamento={<CartaoDoLancamento lancamento={par.lancamento} />} centro={centroDeConciliar(par)} />)}
    </SecaoDaConciliacao> : null}

    {painel.semLancamento.length > 0 ? <SecaoDaConciliacao icone={FileText} nome="Sem lançamento" total={semLancamento.length} sub="Está no banco e falta no Plugga OS." pares={semLancamento.length}
      acao={tarifas.length > 0 ? <button type="button" className={estilos.secundario} disabled={ocupado} onClick={() => { setErroDaJanela(null); setLoteTarifas(true); }}><Plus size={16} strokeWidth={1.4} absoluteStrokeWidth aria-hidden="true" />{rotuloDasTarifas(tarifas.length)}</button> : undefined}>
      {semLancamento.map((m) => {
        const candidatos = candidatosDe(m);
        const escolha = escolhas.get(m.id);
        const lancamento = escolha?.escolhido ? porId.get(escolha.escolhido) : undefined;
        const ligado = ligados.find((p) => p.movimento.id === m.id);
        const nenhumDestes = { chave: "nenhum", rotulo: "Nenhum destes", icone: X, divisorAntes: true, aoEscolher: () => setEscolhidos((a) => ({ ...a, [m.id]: NENHUM_DESTES })) };
        const escolher = (c: LancamentoNaConciliacao) => () => setEscolhidos((a) => ({ ...a, [m.id]: chaveDoLado(c) }));
        if (escolha && candidatos.length > 0 && !ligado) {
          // Com mais de um candidato (ou um que outra linha também aceita), a pessoa escolhe pelo menu; nada é gravado até Conciliar.
          const menu = escolha.precisaEscolher ? <MenuDeAcoes rotulo={`Lançamentos possíveis para ${m.descricao}`} alinhar="end" ancora="[data-cartao]"
            gatilho={<button type="button" className={estilos.trocar} disabled={ocupado || !!animando}>{lancamento ? "Trocar" : "Escolher"}</button>}
            itens={[...candidatos.map((c) => ({
              chave: chaveDoLado(c),
              rotulo: c.favorecido,
              // "Em outra linha" vem primeiro: no celular o fim da linha é o que as reticências cortam.
              detalhe: `${escolha.emOutraLinha.has(chaveDoLado(c)) ? "Em outra linha · " : ""}${c.codigo} · ${diaDaConciliacao(c.liquidadoEm)}`,
              valor: valorDoLancamentoNaConciliacao(c).texto,
              icone: chaveDoLado(c) === escolha.escolhido ? Check : Circle,
              desabilitado: escolha.emOutraLinha.has(chaveDoLado(c)),
              aoEscolher: escolher(c),
            })), nenhumDestes]} /> : null;
          return <ParDaConciliacao key={m.id} fase={faseDe(m.id)} {...(lancamento ? {} : { faltaDoLado: "lancamento" as const })} extrato={<CartaoDoExtrato movimento={m} />}
            lancamento={lancamento ? <CartaoDoLancamento lancamento={lancamento} acao={menu} />
              : <CartaoQueFalta texto={rotuloDosPossiveis(candidatos.length)} acao={menu} />}
            centro={lancamento ? centroDeConciliar({ movimento: m, lancamento }) : <BotaoDoPar rotulo="Conciliar" icone={Check} desabilitado aoClicar={() => {}} />} />;
        }
        const outros = outrosDe(m);
        // Quem disse "Nenhum destes" pode voltar atrás: os de mesmo valor continuam neste menu.
        const mesmoValor = candidatosDe(painel.semLancamento.find((linha) => linha.id === m.id)!);
        const menuDeOutros = outros.length > 0 || mesmoValor.length > 0 ? <MenuDeAcoes rotulo={`${mesmoValor.length > 0 ? "Lançamentos possíveis" : "Lançamentos de outro valor"} para ${m.descricao}`} alinhar="end" ancora="[data-cartao]"
          gatilho={<button type="button" className={estilos.trocar} disabled={ocupado || !!animando}>{ligado ? "Trocar" : "Escolher"}</button>}
          itens={[...mesmoValor.map((c) => ({
            chave: chaveDoLado(c),
            rotulo: c.favorecido,
            detalhe: `${c.codigo} · ${diaDaConciliacao(c.liquidadoEm)}`,
            valor: valorDoLancamentoNaConciliacao(c).texto,
            icone: Circle,
            desabilitado: [...escolhas].some(([linha, e]) => linha !== m.id && e.escolhido === chaveDoLado(c)),
            aoEscolher: escolher(c),
          })), ...outros.map((c) => ({
            chave: chaveDoLado(c),
            rotulo: c.favorecido,
            detalhe: `${c.codigo} · ${diaDaConciliacao(c.liquidadoEm)}`,
            valor: valorDoLancamentoNaConciliacao(c).texto,
            icone: ligado && chaveDoLado(c) === chaveDoLado(ligado.lancamento) ? Check : Circle,
            desabilitado: ligados.some((p) => chaveDoLado(p.lancamento) === chaveDoLado(c) && p.movimento.id !== m.id),
            aoEscolher: escolher(c),
          })), ...(ligado ? [nenhumDestes] : [])]} /> : null;
        if (ligado) {
          return <ParDaConciliacao key={m.id} tom="erro" extrato={<CartaoDoExtrato movimento={m} />}
            lancamento={<CartaoDoLancamento lancamento={ligado.lancamento} tom="erro" complemento={textoDaDiferenca(ligado.diferenca)} acao={menuDeOutros} />}
            centro={<BotaoDoPar rotulo="Corrigir valor" icone={Pencil} variante="erro" desabilitado={ocupado} aoClicar={() => { setErroDaJanela(null); setCorrigirId(m.id); }} />} />;
        }
        const criar = m.pareceTarifa ? () => { setErroDaJanela(null); setTarifaId(m.id); } : podeCriar(m) ? () => { setErro(null); setErroDaJanela(null); setCriarId(m.id); } : null;
        return <ParDaConciliacao key={m.id} faltaDoLado="lancamento" extrato={<CartaoDoExtrato movimento={m} />}
          lancamento={<CartaoQueFalta texto={m.pareceTarifa ? "Parece tarifa bancária" : mesmoValor.length > 0 ? "Nenhum dos lançamentos possíveis" : "Nenhum lançamento com esse valor"} acao={menuDeOutros} />}
          centro={criar ? <BotaoDoPar rotulo={rotuloDaCriacao(m)} icone={Plus} desabilitado={ocupado} aoClicar={criar} /> : <TextoDoCentro>{semCriacao(m) ?? "Sem permissão para criar"}</TextoDoCentro>} />;
      })}
    </SecaoDaConciliacao> : null}

    {painel.valorDiferente.length > 0 ? <SecaoDaConciliacao icone={ArrowUpDown} tom="erro" nome="Valor diferente" total={diferentes.length} sub="O par existe, mas o valor não bate." pares={diferentes.length}>
      {diferentes.map((par) => <ParDaConciliacao key={par.movimento.id} tom="erro" extrato={<CartaoDoExtrato movimento={par.movimento} />}
        lancamento={<CartaoDoLancamento lancamento={par.lancamento} tom="erro" complemento={textoDaDiferenca(par.diferenca)} />}
        centro={correcaoDoPar(par, gerente) ? <BotaoDoPar rotulo="Corrigir valor" icone={Pencil} variante="erro" desabilitado={ocupado} aoClicar={() => { setErroDaJanela(null); setCorrigirId(par.movimento.id); }} /> : <TextoDoCentro>Só a Gerente corrige o valor</TextoDoCentro>} />)}
    </SecaoDaConciliacao> : null}

    {painel.semExtrato.length > 0 ? <SecaoDaConciliacao icone={Clock} nome="Sem extrato" total={semExtrato.length} sub="Está no Plugga OS e ainda não chegou ao banco." pares={semExtrato.length}>
      {semExtrato.map((l) => <ParDaConciliacao key={l.baixaId ?? l.id} faltaDoLado="extrato" extrato={<CartaoDoRelogio texto={l.marcado ? "Marcado para ver depois" : "Ainda não apareceu no extrato"} />}
        lancamento={<CartaoDoLancamento lancamento={l} complemento={l.marcado ? undefined : `${l.tipo === "entrada" ? "recebido" : "pago"} ${l.liquidadoEm.slice(8, 10)}/${l.liquidadoEm.slice(5, 7)}`} />}
        centro={<BotaoDoPar rotulo={l.marcado ? "Retomar" : "Ver depois"} variante="texto" desabilitado={ocupado} aoClicar={() => void agir("/api/financeiro/conciliacao/marcar", marcarNaConciliacaoSchema, { lancamentoId: l.id, ...(l.baixaId ? { baixaId: l.baixaId } : {}), marcado: !l.marcado }, l.marcado ? "Lançamento retomado." : "Lançamento marcado para ver depois.")} />} />)}
    </SecaoDaConciliacao> : null}

    {painel.conciliados.length > 0 ? <SecaoDaConciliacao icone={CircleCheck} nome="Conciliados" total={conciliados.length} sub="Já conferidos neste período." pares={verConciliados ? conciliados.length : 0} amostra={!verConciliados}
      acao={<button type="button" className={estilos.secundario} aria-expanded={verConciliados} onClick={() => setVerConciliados((v) => !v)}><List size={16} strokeWidth={1.4} absoluteStrokeWidth aria-hidden="true" />{verConciliados ? "Ocultar" : `Ver os ${conciliados.length}`}</button>}>
      {(verConciliados ? conciliados : conciliados.slice(0, 2)).map((par) => <ParDaConciliacao key={par.movimento.id} extrato={<CartaoDoExtrato movimento={par.movimento} />}
        lancamento={<CartaoDoLancamento lancamento={par.lancamento} complemento={par.conciliadoPor ? `por ${par.conciliadoPor.nome}` : undefined} />}
        centro={gerente ? <BotaoDoPar rotulo="Desfazer" variante="texto" desabilitado={ocupado} aoClicar={() => { setErroDaJanela(null); setDesfazerId(par.movimento.id); }} /> : <TextoDoCentro>Conciliado</TextoDoCentro>} />)}
    </SecaoDaConciliacao> : null}

    {painel.resumo.movimentos === 0 && painel.semExtrato.length === 0 ? <section className={estilos.secao}><p className={estilos.vazioDaSecao}>Nenhum extrato neste período. Importe o extrato do banco para começar.</p></section> : null}

    {importando && opcoes ? <ImportarExtratoJanela contas={contas} {...(filtros.conta ? { contaInicial: filtros.conta } : {})} leituras={leituras} hoje={hoje} ocupado={ocupado} erro={erroDaJanela} aoFechar={() => setImportando(false)}
      aoImportar={async (contaId, arquivo) => {
        setOcupado(true); setErroDaJanela(null);
        const formulario = new FormData();
        formulario.set("arquivo", arquivo);
        try {
          const resposta = await fetch(`/api/financeiro/contas-correntes/${contaId}/extratos`, { method: "POST", body: formulario });
          const payload: unknown = await resposta.json().catch(() => null);
          if (!resposta.ok) { setErroDaJanela(fraseDaRecusa(lerErro(payload, "Não foi possível importar o extrato."))); setOcupado(false); return; }
          const lido = extratoImportadoSchema.safeParse(payload);
          setOcupado(false); setImportando(false);
          if (!lido.success) { setAviso("Extrato importado."); router.refresh(); return; }
          const extrato: ExtratoImportado = lido.data;
          setAviso(`${extrato.novos} ${extrato.novos === 1 ? "movimento novo" : "movimentos novos"} e ${extrato.repetidos} ${extrato.repetidos === 1 ? "repetido" : "repetidos"}.${extrato.contaConferida === false ? " Não deu para conferir se o arquivo é desta conta: confira antes de conciliar." : ""}`);
          const proximo = periodoAceito(extrato.periodo.de, extrato.periodo.ate) ? { de: extrato.periodo.de, ate: extrato.periodo.ate } : { de: filtros.de, ate: filtros.ate };
          ir({ ...filtros, ...proximo, conta: extrato.contaCorrenteId, aba: "sugeridos" });
          router.refresh();
        } catch {
          setOcupado(false); setErroDaJanela("Sem conexão com o servidor. Tente de novo.");
        }
      }} /> : null}

    {tarifaId && emTarifa && opcoes ? <CriarTarifaJanela movimento={emTarifa} conta={contaPorId.get(emTarifa.contaCorrenteId) ?? null} opcoes={opcoes} ocupado={ocupado} erro={erroDaJanela} campos={camposRecusados} aoFechar={() => setTarifaId(null)}
      aoCriar={(corpo) => void agir("/api/financeiro/conciliacao/tarifa", criarTarifaSchema, corpo, "Tarifa criada e conciliada.", true).then((d) => { if (d) setTarifaId(null); })} /> : null}

    {loteTarifas && opcoes ? <CriarTarifasEmLoteJanela movimentos={tarifas} opcoes={opcoes} ocupado={ocupado} erro={erroDaJanela} campos={camposRecusados} aoFechar={() => setLoteTarifas(false)}
      aoCriar={(corpo) => void agir("/api/financeiro/conciliacao/tarifas", criarTarifasSchema, corpo, "", true).then((d) => {
        if (!d || typeof d !== "object" || !("criadas" in d)) return;
        const criadas = Number((d as { criadas: number }).criadas);
        setAviso(`${criadas} ${criadas === 1 ? "tarifa criada e conciliada" : "tarifas criadas e conciliadas"}.`);
        setLoteTarifas(false);
      })} /> : null}

    {emCorrecao && correcao ? <CorrigirValorJanela par={emCorrecao} correcao={correcao} banco={contaPorId.get(emCorrecao.movimento.contaCorrenteId) ?? null} ocupado={ocupado} aoFechar={() => setCorrigirId(null)}
      aoCorrigido={(mensagem) => { setCorrigirId(null); setErro(null); setAviso(mensagem); router.refresh(); }} /> : null}

    {emDesfazer ? <DesfazerConciliacaoPopup descricao={emDesfazer.lancamento.favorecido} valor={emDesfazer.lancamento.valor} valorCorrigido={emDesfazer.valorCorrigido} ocupado={ocupado} erro={erroDaJanela} aoVoltar={() => setDesfazerId(null)}
      aoDesfazer={() => void agir("/api/financeiro/conciliacao/desfazer", desfazerConciliacaoSchema, { movimentoId: emDesfazer.movimento.id }, "Conciliação desfeita.", true).then((d) => { if (d !== null) setDesfazerId(null); })} /> : null}

    {emCriacao && opcoes ? <NovoLancamento opcoes={opcoes} usuario={usuario} permissao={{ gerente, recebe: buscaCliente }} podeDespesa={gerente} podeReceita={buscaCliente} aoCancelar={() => setCriarId(null)}
      doExtrato={{ movimento: emCriacao, conta: contaPorId.get(emCriacao.contaCorrenteId)!, acesso: acessoDaCriacao, outrasContas: outrasContasDaLinha(opcoes, emCriacao),
        aoCriado: (r) => { setCriarId(null); setErro(null); setAviso(r.mensagem); router.refresh(); } }} /> : null}

    {sucesso ? <ConciliadoPopup favorecido={sucesso.favorecido} conta={sucesso.conta} valor={sucesso.valor} conciliados={sucesso.conciliados} total={painel.resumo.movimentos} temProximo={painel.sugeridos.length > 0}
      aoFechar={() => setSucesso(null)} aoProximo={irParaProximo} /> : null}
  </div>;
}
