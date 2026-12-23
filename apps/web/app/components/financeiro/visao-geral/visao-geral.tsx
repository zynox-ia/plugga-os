"use client";

import type { CaixaDiaADia, CompanyKey, ContaCorrente, Lancamento, LancamentoResumo, ListarLancamentosResposta, ListarTarefasResposta, OcorrenciaDeTarefa, OpcoesDeTarefasResposta, OpcoesDoFinanceiro, ResumoDosLancamentos } from "@plugga/shared";
import { ArrowDown, ArrowUp, Calendar, CheckCircle2, Circle, CircleAlert, Clock, FolderCheck, ListChecks, Plus, SlidersHorizontal, Wallet } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState, type ReactNode } from "react";

import { ROTA_CONCILIACAO } from "../../../lib/conciliacao";
import { contasDaTela, saldoDaConta } from "../../../lib/configuracoes-do-financeiro";
import { ROTULO_DA_EMPRESA, valorEmReais } from "../../../lib/compras";
import { competenciaLegivel, FILTRO_DO_CARD, hrefDosLancamentos } from "../../../lib/financeiro";
import { horaDaPessoa } from "../../../lib/fuso";
import { hrefDeTarefas } from "../../../lib/tarefas";
import {
  CORES_DAS_CONTAS,
  contasDoCartao,
  diaCurto,
  nomeDaContaSemEmpresa,
  partesDasContas,
  porcentagem,
  prazoDaUltimaPendente,
  prazoPorExtenso,
  textoDoRestanteDasTarefas,
  tituloDoVencimento,
  type AbaDeVencimento,
} from "../../../lib/visao-geral-do-financeiro";
import { NovaTarefa } from "../../tarefas/nova-tarefa";
import { ConfiguracoesDoFinanceiro } from "../configuracoes-do-financeiro";
import { NovoLancamento } from "../novo-lancamento/novo-lancamento";
import { GraficoDoCaixa } from "./grafico-do-caixa";
import styles from "./visao-geral.module.css";

const POR_ABA = 6;
const TAREFAS_NO_CARD = 7;
const ABAS: readonly { valor: AbaDeVencimento; rotulo: string; curto: string; icone: typeof CircleAlert; vazio: string }[] = [
  { valor: "vencidos", rotulo: "Vencidos", curto: "Vencidos", icone: CircleAlert, vazio: "Nada vencido." },
  { valor: "hoje", rotulo: "Hoje", curto: "Hoje", icone: Clock, vazio: "Nada vence hoje." },
  { valor: "7", rotulo: "Próximos 7 dias", curto: "7 dias", icone: Calendar, vazio: "Nada vence nos próximos 7 dias." },
];

const reais = (valor: string | null | undefined) => valorEmReais(valor ?? "0") ?? "R$ 0,00";
const soma = (a: string | null | undefined, b: string | null | undefined) => (Number(a ?? 0) + Number(b ?? 0)).toFixed(2);
const unidade = (n: number, um: string, varios: string) => `${n} ${n === 1 ? um : varios}`;

function Cartao({ titulo, link, className = "", children }: { titulo: string; link?: { href: string; rotulo: string } | undefined; className?: string; children: ReactNode }) {
  return <section className={`${styles.cartao} ${className}`} aria-label={titulo}>
    <header className={styles.cartaoTopo}>
      <h2>{titulo}</h2>
      {link ? <Link href={link.href} className={styles.verTodos}>{link.rotulo}</Link> : null}
    </header>
    {children}
  </section>;
}

function Vazio({ icone, titulo, texto }: { icone: ReactNode; titulo: string; texto?: string }) {
  return <div className={styles.vazio}><span aria-hidden="true">{icone}</span><strong>{titulo}</strong>{texto ? <p>{texto}</p> : null}</div>;
}

type Props = {
  hoje: string;
  empresa?: CompanyKey | undefined;
  usuario: { id: string; nome: string };
  resumo: ResumoDosLancamentos | null;
  alcance: { saidas: boolean; entradas: boolean };
  caixa: CaixaDiaADia | null;
  opcoes: OpcoesDoFinanceiro | null;
  opcoesDeTarefas: OpcoesDeTarefasResposta | null;
  tarefas: ListarTarefasResposta | null;
  vencidos: ListarLancamentosResposta | null;
  deHoje: ListarLancamentosResposta | null;
  /** Filtro `7`: de hoje até hoje + 7. A tela tira o que vence hoje da aba "Próximos 7 dias". */
  proximos: ListarLancamentosResposta | null;
  paraAprovar: ListarLancamentosResposta | null;
  abreConciliacao: boolean;
  abreLancamentos: boolean;
  /** Gerente do Financeiro (ou plataforma): aprova e paga, então cria a despesa já paga. */
  gerente: boolean;
};

/**
 * Visão geral do Financeiro (Figma 01A, desktop 231:80936 e celular 231:81611): o caixa até o fim do mês, o que está
 * vencido, o que espera aprovação, o saldo das contas, os vencimentos e as tarefas de hoje. Cada cartão só aparece
 * para quem alcança o que ele mostra (a API já entrega só isso).
 */
export function VisaoGeralDoFinanceiro({ hoje, empresa, usuario, resumo, alcance, caixa, opcoes, opcoesDeTarefas, tarefas, vencidos, deHoje, proximos, paraAprovar, abreConciliacao, abreLancamentos, gerente }: Props) {
  const router = useRouter();
  const [novo, setNovo] = useState(false);
  const [configurando, setConfigurando] = useState(false);
  const [criandoTarefa, setCriandoTarefa] = useState(false);
  const [aviso, setAviso] = useState<string | null>(null);
  useEffect(() => { if (!aviso) return; const t = setTimeout(() => setAviso(null), 6000); return () => clearTimeout(t); }, [aviso]);

  const comEmpresa = (parcial: Parameters<typeof hrefDosLancamentos>[0]) => hrefDosLancamentos({ ...parcial, ...(empresa ? { empresa } : {}) });
  const hrefTarefas = hrefDeTarefas("/financeiro/tarefas", empresa ? { empresa } : {});
  const ate = resumo ? `${resumo.ate.slice(8)}/${resumo.ate.slice(5, 7)}` : "";
  const podeCriar = (alcance.saidas || alcance.entradas) && opcoes !== null;
  const temCaixa = Boolean(resumo && (resumo.aReceber || resumo.aPagar));
  const subtitulo = empresa ? `Caixa, vencimentos e tarefas da ${ROTULO_DA_EMPRESA[empresa]}.` : "Caixa, vencimentos e tarefas das duas empresas.";

  return <div className={styles.pagina}>
    <header className={styles.cabecalho}>
      <div className={styles.titulos}>
        <h1>Visão geral</h1>
        <p>{subtitulo}</p>
      </div>
      <div className={styles.acoes}>
        <Link href={hrefTarefas} className={styles.secundario}><ListChecks size={16} strokeWidth={1.4} absoluteStrokeWidth aria-hidden="true" />Tarefas</Link>
        {podeCriar ? <button type="button" className={styles.primario} onClick={() => setNovo(true)}><Plus size={16} strokeWidth={1.4} absoluteStrokeWidth aria-hidden="true" />Novo lançamento</button> : null}
        {opcoes ? <button type="button" className={styles.configurar} aria-label="Configurar o Financeiro" title="Configurar o Financeiro" onClick={() => setConfigurando(true)}><SlidersHorizontal size={18} strokeWidth={1.3} absoluteStrokeWidth aria-hidden="true" /></button> : null}
      </div>
    </header>

    {aviso ? <p className={styles.aviso} role="status">{aviso}</p> : null}
    {opcoes === null && (alcance.saidas || alcance.entradas) ? <p className={`${styles.aviso} ${styles.avisoAlerta}`} role="status">Não foi possível carregar as categorias e as contas: o Novo lançamento fica desligado até recarregar a página.</p> : null}

    {temCaixa && resumo ? <section className={styles.caixa} aria-label={`Caixa até ${ate}`}>
      <div className={styles.saldoProjetado}>
        {resumo.saldoProjetado ? <div className={styles.total}>
          <span className={styles.rotulo}>Saldo projetado em {ate}</span>
          <strong className={styles.numeroGrande}>{reais(resumo.saldoProjetado.valor)}</strong>
          {(() => {
            const noCaixa = Number(resumo.saldoProjetado.saldoNasContas ?? 0);
            const movimento = Number(soma(resumo.aReceber?.valor, `-${resumo.aPagar?.valor ?? 0}`));
            const baseDaBarra = Math.max(noCaixa, 0);
            const parteDoCaixa = baseDaBarra + Math.abs(movimento) === 0 ? 100 : (baseDaBarra / (baseDaBarra + Math.abs(movimento))) * 100;
            return <div className={styles.composicao}>
              <div className={styles.barra} aria-hidden="true"><span style={{ flexBasis: `${parteDoCaixa}%`, background: "#007C5F" }} />{movimento !== 0 ? <span style={{ flexBasis: `${100 - parteDoCaixa}%`, background: movimento > 0 ? "#00AF88" : "#E5484D" }} /> : null}</div>
              <div className={styles.legenda}>
                <span><small>Hoje nas contas</small><b>{resumo.saldoProjetado.saldoNasContas ? reais(resumo.saldoProjetado.saldoNasContas) : "—"}</b></span>
                <span className={styles.legendaFim}><small>Até {ate}</small><b className={movimento < 0 ? styles.negativo : styles.positivo}>{movimento < 0 ? "− " : "+ "}{reais(Math.abs(movimento).toFixed(2))}</b></span>
              </div>
            </div>;
          })()}
        </div> : null}
        <div className={styles.aReceberEAPagar}>
          {resumo.aReceber ? <Link href={comEmpresa(FILTRO_DO_CARD.aReceber)} className={styles.metrica}>
            <span className={`${styles.metricaIcone} ${styles.receber}`} aria-hidden="true"><ArrowDown size={16} strokeWidth={1.3} absoluteStrokeWidth /></span>
            <span className={styles.metricaTexto}><strong>A receber</strong><small>{unidade(resumo.aReceber.quantidade, "cobrança", "cobranças")}</small></span>
            <b className={styles.valorDaMetrica}>{reais(resumo.aReceber.valor)}</b>
          </Link> : null}
          {resumo.aPagar ? <Link href={comEmpresa(FILTRO_DO_CARD.aPagar)} className={styles.metrica}>
            <span className={`${styles.metricaIcone} ${styles.pagar}`} aria-hidden="true"><ArrowUp size={16} strokeWidth={1.3} absoluteStrokeWidth /></span>
            <span className={styles.metricaTexto}><strong>A pagar</strong><small>{unidade(resumo.aPagar.quantidade, "conta", "contas")}</small></span>
            <b className={styles.valorDaMetrica}>{reais(resumo.aPagar.valor)}</b>
          </Link> : null}
        </div>
      </div>
      {caixa ? <div className={styles.caixaDiaADia}>
        <div className={styles.graficoTopo}>
          <h2>Caixa dia a dia</h2>
          <ul className={styles.chaves} aria-label="Legenda do gráfico">
            {caixa.alcance.entradas ? <li><i style={{ background: "#007C5F" }} />Entradas</li> : null}
            {caixa.alcance.saidas ? <li><i style={{ background: "#91CAC9" }} />Saídas</li> : null}
            <li><i style={{ background: "#E5484D" }} />Vencidos</li>
            {caixa.alcance.entradas && caixa.alcance.saidas ? <li><i className={styles.chaveDaLinha} />Saldo</li> : null}
          </ul>
        </div>
        <GraficoDoCaixa caixa={caixa} />
      </div> : null}
    </section> : null}

    {resumo && (alcance.saidas || alcance.entradas) ? <div className={styles.trio}>
      <CartaoDeVencidos resumo={resumo} hoje={hoje} href={comEmpresa(FILTRO_DO_CARD.vencidos)} />
      {alcance.saidas ? <Cartao titulo="Para aprovar" link={{ href: comEmpresa({ visao: "lista", situacao: "pagar-aberto" }), rotulo: "Ver todas" }}>
        {paraAprovar === null ? <Vazio icone={<FolderCheck size={20} strokeWidth={1.3} absoluteStrokeWidth />} titulo="Não foi possível ler as contas." /> : <>
          <div className={styles.contagem}><strong>{paraAprovar.total}</strong><span>{paraAprovar.total === 1 ? "conta espera aprovação" : "contas esperam aprovação"}</span></div>
          {paraAprovar.itens.length ? <ul className={styles.paraAprovar}>{paraAprovar.itens.slice(0, 3).map((l) => <li key={l.id}>
            <Link href={comEmpresa({ visao: "lista", situacao: "pagar-aberto" }) + "&lancamento=" + l.id}>
              <span><strong>{l.descricao.trim() || l.favorecido.nome}</strong><small>{l.favorecido.nome}</small></span><b>{reais(l.valor)}</b>
            </Link></li>)}</ul> : <Vazio icone={<FolderCheck size={20} strokeWidth={1.3} absoluteStrokeWidth />} titulo="Nada esperando aprovação" />}
        </>}
      </Cartao> : null}
      <CartaoDeContas opcoes={opcoes} empresa={empresa} href={abreConciliacao ? (empresa ? `${ROTA_CONCILIACAO}?empresa=${empresa}` : ROTA_CONCILIACAO) : comEmpresa({ visao: "lista" })} />
    </div> : null}

    <div className={styles.baixo}>
      {abreLancamentos && resumo ? <Vencimentos hoje={hoje} empresa={empresa} vencidos={vencidos} deHoje={deHoje} proximos={proximos} /> : null}
      <CartaoDeTarefas tarefas={tarefas} hrefTarefas={hrefTarefas} podeCriar={Boolean(opcoesDeTarefas?.podeCriar)} aoCriar={() => setCriandoTarefa(true)} />
    </div>

    {novo && opcoes ? <NovoLancamento opcoes={opcoes} usuario={usuario} permissao={{ gerente, recebe: alcance.entradas }} podeDespesa={alcance.saidas} podeReceita={alcance.entradas} aoCancelar={() => setNovo(false)}
      aoCriar={(criado: Lancamento) => { setNovo(false); setAviso(`${criado.codigo} criado${criado.etapa === "paga" ? " e pago" : criado.etapa === "recebida" ? " e recebido" : ""}.`); router.refresh(); }}
      aoAbrirExistente={(id) => { setNovo(false); router.push(hrefDosLancamentos(empresa ? { empresa } : {}, id)); }} /> : null}
    {configurando && opcoes ? <ConfiguracoesDoFinanceiro opcoes={opcoes} aoFechar={() => setConfigurando(false)} /> : null}
    {criandoTarefa && opcoesDeTarefas ? <NovaTarefa departamento="financeiro" opcoes={opcoesDeTarefas} exemplo={{ titulo: "Conferir as notas fiscais do Portal Nacional", item: "Baixar o relatório do portal" }}
      {...(empresa ? { empresaInicial: empresa } : {})} hoje={hoje} aoCancelar={() => setCriandoTarefa(false)}
      aoCriar={() => { setCriandoTarefa(false); setAviso("Tarefa criada."); router.refresh(); }} /> : null}
  </div>;
}

function CartaoDeVencidos({ resumo, hoje, href }: { resumo: ResumoDosLancamentos; hoje: string; href: string }) {
  const v = resumo.vencidos;
  const aReceber = Number(v.aReceber ?? 0);
  const aPagar = Number(v.aPagar ?? 0);
  const total = aReceber + aPagar;
  const quantidade = (v.quantidadeAReceber ?? 0) + (v.quantidadeAPagar ?? 0);
  const link = { href, rotulo: "Ver vencidos" };
  if (total === 0) return <Cartao titulo="Vencidos" link={link}><Vazio icone={<CheckCircle2 size={20} strokeWidth={1.3} absoluteStrokeWidth />} titulo="Nada vencido" texto="Tudo em dia por aqui." /></Cartao>;
  const partes = [v.aReceber !== null ? { chave: "receber", nome: "A receber", valor: v.aReceber, qtd: unidade(v.quantidadeAReceber ?? 0, "cobrança", "cobranças"), cor: "#E5484D" } : null,
    v.aPagar !== null ? { chave: "pagar", nome: "A pagar", valor: v.aPagar, qtd: unidade(v.quantidadeAPagar ?? 0, "conta", "contas"), cor: "#F97066" } : null].filter((p): p is NonNullable<typeof p> => p !== null);
  return <Cartao titulo="Vencidos" link={link}>
    <div className={styles.totalDoCartao}><strong className={`${styles.numeroMedio} ${styles.vermelho}`}>{reais(v.valor)}</strong><small>{unidade(quantidade, "lançamento", "lançamentos")}</small></div>
    <div className={styles.barra} aria-hidden="true">{partes.map((p) => <span key={p.chave} style={{ flexBasis: `${(Number(p.valor) / total) * 100}%`, background: p.cor }} />)}</div>
    <ul className={styles.lista}>
      {partes.map((p) => <li key={p.chave}><i style={{ background: p.cor }} aria-hidden="true" /><span><strong>{p.nome}</strong><small>{p.qtd}</small></span><b>{reais(p.valor)}</b></li>)}
      {v.maisAntigo ? <li className={styles.maisAntigo}><span>Mais antigo</span><strong>{prazoPorExtenso(v.maisAntigo, hoje)}</strong></li> : null}
    </ul>
  </Cartao>;
}

function CartaoDeContas({ opcoes, empresa, href }: { opcoes: OpcoesDoFinanceiro | null; empresa: CompanyKey | undefined; href: string }) {
  const contas = opcoes ? contasDaTela(opcoes, empresa ?? null).filter((c) => c.ativa) : [];
  const comSaldo = contas.map((c: ContaCorrente) => ({ c, saldo: saldoDaConta(c).valor })).filter((x): x is { c: ContaCorrente; saldo: string } => x.saldo !== null);
  const [todas, setTodas] = useState(false);
  const corte = contasDoCartao(comSaldo);
  const mostradas = todas ? [...corte.mostradas, ...corte.restantes] : corte.mostradas;
  const restantes = todas ? [] : corte.restantes;
  // Uma fatia por conta mostrada e uma só, cinza, para as demais.
  const partes = partesDasContas([...mostradas.map((x) => Number(x.saldo)), ...(restantes.length ? [restantes.reduce((t, x) => t + Number(x.saldo), 0)] : [])]);
  const total = comSaldo.reduce((t, x) => t + Math.round(Number(x.saldo) * 100), 0) / 100;
  const link = { href, rotulo: "Contas" };
  if (opcoes === null) return <Cartao titulo="Saldo nas contas" link={link}><Vazio icone={<Wallet size={20} strokeWidth={1.3} absoluteStrokeWidth />} titulo="Não foi possível ler as contas." /></Cartao>;
  if (comSaldo.length === 0) return <Cartao titulo="Saldo nas contas" link={link}><Vazio icone={<Wallet size={20} strokeWidth={1.3} absoluteStrokeWidth />} titulo={contas.length ? "Sem saldo inicial" : "Nenhuma conta ativa"} texto={contas.length ? "Informe o saldo inicial das contas nas configurações." : undefined} /></Cartao>;
  return <Cartao titulo="Saldo nas contas" link={link}>
    <div className={styles.totalDoCartao}><strong className={styles.numeroMedio}>{reais(total.toFixed(2))}</strong><small>hoje, em {unidade(comSaldo.length, "conta", "contas")}</small></div>
    <div className={styles.barra} aria-hidden="true">{mostradas.map((x, i) => partes[i]! > 0 ? <span key={x.c.id} style={{ flexBasis: `${partes[i]}%`, background: CORES_DAS_CONTAS[i % CORES_DAS_CONTAS.length] }} /> : null)}
      {(partes[mostradas.length] ?? 0) > 0 ? <span style={{ flexBasis: `${partes[mostradas.length]}%`, background: "#cadcdb" }} /> : null}</div>
    <ul className={`${styles.lista} ${styles.listaDeContas}`}>
      {mostradas.map((x, i) => <li key={x.c.id}>
        <i style={{ background: CORES_DAS_CONTAS[i % CORES_DAS_CONTAS.length] }} aria-hidden="true" />
        <span className={styles.nomeDaConta}><strong>{nomeDaContaSemEmpresa(x.c.nome, x.c.empresa === "waze" ? "Waze" : "Plugga")}</strong><small>{x.c.empresa === "waze" ? "Waze" : "Plugga"}</small></span>
        <b>{reais(x.saldo)}</b>
      </li>)}
    </ul>
    {corte.restantes.length ? <button type="button" className={`${styles.verTodos} ${styles.verTodasAsContas}`} aria-expanded={todas} onClick={() => setTodas((v) => !v)}>{todas ? "Ver menos" : "Ver todas"}</button> : null}
  </Cartao>;
}

function LinhaDeVencimento({ l, hoje, empresa, aba }: { l: LancamentoResumo; hoje: string; empresa: CompanyKey | undefined; aba: AbaDeVencimento }) {
  const saida = l.tipo === "saida";
  const atrasado = l.vencimento < hoje;
  const complemento = saida ? l.favorecido.nome : `${l.quantidadeDeUcs ?? 0} ${(l.quantidadeDeUcs ?? 0) === 1 ? "UC" : "UCs"}`;
  return <li>
    <Link className={styles.linhaDeVencimento} href={hrefDosLancamentos({ vencimento: aba, ...(empresa ? { empresa } : {}) }, l.id)}>
      <span className={`${styles.marca} ${saida ? styles.marcaSaida : styles.marcaEntrada}`} aria-hidden="true">{saida ? <ArrowUp size={16} strokeWidth={1.3} absoluteStrokeWidth /> : <ArrowDown size={16} strokeWidth={1.3} absoluteStrokeWidth />}</span>
      <span className={styles.textoDaLinha}><strong>{tituloDoVencimento(l, competenciaLegivel)}</strong><small>{l.codigo} · {complemento}</small></span>
      <span className={styles.empresaDaLinha}><i style={{ background: l.empresa === "waze" ? "#91CAC9" : "#00AF88" }} aria-hidden="true" />{l.empresa === "waze" ? "Waze" : "Plugga"}</span>
      <span className={styles.quando}><b className={atrasado ? styles.vermelho : ""}>{l.vencimento === hoje ? "Hoje" : diaCurto(l.vencimento)}</b><small>{prazoPorExtenso(l.vencimento, hoje)}</small></span>
      <span className={`${styles.valorDaLinha} ${saida ? "" : styles.positivo}`}><b>{saida ? "− " : "+ "}{reais(l.valorVigente ?? l.valor)}</b><small className={atrasado ? styles.vermelho : ""}>{prazoPorExtenso(l.vencimento, hoje)}</small></span>
    </Link>
  </li>;
}

function Vencimentos({ hoje, empresa, vencidos, deHoje, proximos }: { hoje: string; empresa: CompanyKey | undefined; vencidos: ListarLancamentosResposta | null; deHoje: ListarLancamentosResposta | null; proximos: ListarLancamentosResposta | null }) {
  const itensProximos = proximos?.itens.filter((i) => i.vencimento !== hoje) ?? [];
  const totais: Record<AbaDeVencimento, number | null> = { vencidos: vencidos?.total ?? null, hoje: deHoje?.total ?? null, "7": proximos && deHoje ? Math.max(0, proximos.total - deHoje.total) : null };
  const itens: Record<AbaDeVencimento, LancamentoResumo[] | null> = { vencidos: vencidos?.itens ?? null, hoje: deHoje?.itens ?? null, "7": proximos ? itensProximos : null };
  const [aba, setAba] = useState<AbaDeVencimento>(() => ABAS.find((a) => (totais[a.valor] ?? 0) > 0)?.valor ?? "vencidos");
  const atual = ABAS.find((a) => a.valor === aba)!;
  const lista = itens[aba];
  const mostrados = lista?.slice(0, POR_ABA) ?? [];
  const total = totais[aba];
  return <section className={styles.vencimentos} aria-label="Vencimentos">
    <header className={styles.vencimentosTopo}>
      <h2>Vencimentos</h2>
      <Link href={hrefDosLancamentos({ visao: "lista", vencimento: aba === "7" ? "7" : aba, ...(empresa ? { empresa } : {}) })} className={`${styles.verTodos} ${styles.soCelular}`}>Ver todos</Link>
      <div className={styles.periodo} role="tablist" aria-label="Período dos vencimentos">
        {ABAS.map((a) => {
          const Icone = a.icone;
          return <button key={a.valor} type="button" role="tab" aria-selected={a.valor === aba} className={styles.aba} onClick={() => setAba(a.valor)}>
            <Icone size={15} strokeWidth={1.3} absoluteStrokeWidth aria-hidden="true" /><span className={styles.rotuloLongo}>{a.rotulo}</span><span className={styles.rotuloCurto}>{a.curto}</span>
            {totais[a.valor] !== null ? <span className={styles.quantidade}>{totais[a.valor]}</span> : null}
          </button>;
        })}
      </div>
    </header>
    <div className={styles.cabecaDaTabela} aria-hidden="true"><span>Lançamento</span><span>Empresa</span><span>Vencimento</span><span>Valor</span></div>
    {lista === null ? <Vazio icone={<atual.icone size={20} strokeWidth={1.3} absoluteStrokeWidth />} titulo="Não foi possível ler os vencimentos." />
      : mostrados.length === 0 ? <Vazio icone={<atual.icone size={20} strokeWidth={1.3} absoluteStrokeWidth />} titulo={atual.vazio} />
        : <ul className={styles.linhas} role="tabpanel">{mostrados.map((l) => <LinhaDeVencimento key={l.id} l={l} hoje={hoje} empresa={empresa} aba={aba} />)}</ul>}
    <footer className={styles.rodapeDaLista}>
      <span>{total !== null ? `Mostrando ${mostrados.length} de ${total}` : ""}</span>
      <Link href={hrefDosLancamentos({ visao: "lista", vencimento: aba, ...(empresa ? { empresa } : {}) })} className={styles.verTodos}>Ver todos</Link>
    </footer>
  </section>;
}

function Rosca({ percentual }: { percentual: number }) {
  const r = 34;
  const c = 2 * Math.PI * r;
  return <span className={styles.rosca}>
    <svg width="76" height="76" viewBox="0 0 76 76" aria-hidden="true">
      <circle cx="38" cy="38" r={r} fill="none" stroke="#DDF0EF" strokeWidth="8" />
      {percentual > 0 ? <circle cx="38" cy="38" r={r} fill="none" stroke="#00AF88" strokeWidth="8" strokeLinecap="round" strokeDasharray={`${(c * percentual) / 100} ${c}`} transform="rotate(-90 38 38)" /> : null}
    </svg>
    <b>{percentual}%</b>
  </span>;
}

function CartaoDeTarefas({ tarefas, hrefTarefas, podeCriar, aoCriar }: { tarefas: ListarTarefasResposta | null; hrefTarefas: string; podeCriar: boolean; aoCriar: () => void }) {
  const itens: OcorrenciaDeTarefa[] = tarefas ? [...tarefas.itens].sort((a, b) => Date.parse(a.prazoEm) - Date.parse(b.prazoEm)) : [];
  const total = tarefas?.progresso.total ?? 0;
  const feitas = tarefas?.progresso.concluidas ?? 0;
  const pendentes = itens.filter((t) => t.situacao !== "concluida");
  const prazoDaUltima = prazoDaUltimaPendente(pendentes.map((t) => t.prazoEm));
  const ultimo = prazoDaUltima ? horaDaPessoa(prazoDaUltima) : null;
  return <section className={`${styles.cartao} ${styles.tarefas}`} aria-label="Tarefas de hoje">
    <header className={styles.cartaoTopo}><h2>Tarefas de hoje</h2><Link href={hrefTarefas} className={styles.verTodos}>Ver todas</Link></header>
    {tarefas === null ? <Vazio icone={<ListChecks size={20} strokeWidth={1.3} absoluteStrokeWidth />} titulo="Não foi possível ler as tarefas." />
      : total === 0 ? <Vazio icone={<ListChecks size={20} strokeWidth={1.3} absoluteStrokeWidth />} titulo="Nenhuma tarefa para hoje" />
        : <>
          <div className={styles.progresso}>
            <Rosca percentual={porcentagem(feitas, total)} />
            <span className={styles.progressoTexto}><strong>{feitas} de {total} concluídas</strong><small>{textoDoRestanteDasTarefas(total - feitas, ultimo)}</small></span>
          </div>
          <ul className={styles.listaDeTarefas}>{itens.slice(0, TAREFAS_NO_CARD).map((t) => {
            const feita = t.situacao === "concluida";
            return <li key={t.id}><Link href={hrefTarefas} className={feita ? styles.feita : ""}>
              {feita ? <CheckCircle2 size={18} strokeWidth={1.5} absoluteStrokeWidth aria-label="Concluída" /> : <Circle size={18} strokeWidth={1.5} absoluteStrokeWidth aria-label="A fazer" />}
              <span>{t.titulo}</span><time dateTime={t.prazoEm}>{horaDaPessoa(t.prazoEm)}</time>
            </Link></li>;
          })}</ul>
        </>}
    {podeCriar ? <button type="button" className={styles.novaTarefa} onClick={aoCriar}><Plus size={16} strokeWidth={1.4} absoluteStrokeWidth aria-hidden="true" />Nova tarefa</button> : null}
  </section>;
}
