"use client";

import type { Activity, ClientNote, ListActivitiesResponse, ListClientNotesResponse } from "@plugga/shared";
import { ArrowUpRight, Banknote, Calendar, CircleAlert, CircleCheck, ClipboardList, FileText, Plus, SolarPanel } from "lucide-react";
import { useEffect, useMemo, useState, type FormEvent, type ReactNode } from "react";

import { documentoFormatado, enviar, telefoneFormatado } from "../../../lib/clientes";
import { formatarBRL, formatarData, formatarNumero } from "../../../lib/format";
import { formatadorNoFuso } from "../../../lib/fuso";
import { ROTULO_INSTALACAO_SOLAR } from "../../../lib/projetos-solares-lead";
import estilos from "./visao-geral.module.css";
import { useCobrancasDoCliente } from "./cobrancas-do-cliente";
import { useContratosDoCliente } from "./contratos-dados";
import { dataDoContrato, paraTela, somaDosContratos, valorEmReais } from "./contratos-situacao";
import { useHistoricoDoCliente } from "./historico-do-cliente";
import { useDadosComerciais, type ProjetoDoCliente } from "./projetos-dados";
import type { PropsDaAba } from "./tipos";
import { permissoesNoCrm } from "../../../lib/negocios";
import { useSessionUser } from "../../../lib/use-session-user";

const ICONE = { strokeWidth: 1.3, absoluteStrokeWidth: true, "aria-hidden": true } as const;
const MESES_NA_LINHA = 24;
const MESES_NA_LINHA_MOBILE = 18;
const LIMITE_DE_PROJETOS = 2;
const LIMITE_DE_ATIVIDADES = 5;
const LIMITE_DE_NOTAS = 2000;
const LIMITE_DE_ANOTACOES = 3;
const VAZIO = "—";

const formatoDeAtividade = formatadorNoFuso("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
const formatoDeAtividadeComAno = formatadorNoFuso("pt-BR", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" });

/** `quando` é nulo na atividade sem prazo (mostra "—"); `ordem` é a data usada para ordenar (prazo ou, sem prazo, a criação). */
type ItemDaLinha = { id: string; titulo: string; autor: string | null; quando: Date | null; ordem: Date };

/** Meses inteiros entre duas datas. */
function mesesEntre(inicio: Date, fim: Date): number {
  const meses = (fim.getFullYear() - inicio.getFullYear()) * 12 + (fim.getMonth() - inicio.getMonth());
  return Math.max(0, fim.getDate() < inicio.getDate() ? meses - 1 : meses);
}

/** `1 ano e 9 meses` / `1a 9m`. */
function tempoDeCasa(meses: number): { longo: string; curto: string } {
  const anos = Math.floor(meses / 12);
  const resto = meses % 12;
  if (anos === 0 && resto === 0) return { longo: "Menos de 1 mês", curto: "<1m" };
  const longo = [anos > 0 ? `${anos} ${anos === 1 ? "ano" : "anos"}` : null, resto > 0 ? `${resto} ${resto === 1 ? "mês" : "meses"}` : null].filter(Boolean).join(" e ");
  const curto = [anos > 0 ? `${anos}a` : null, resto > 0 ? `${resto}m` : null].filter(Boolean).join(" ");
  return { longo, curto };
}

/** 24 barras (18 no mobile): as preenchidas são os meses de casa; a cada 6 uma barra alta. */
function LinhaDoTempo({ meses, total, forma }: { meses: number; total: number; forma: "desktop" | "mobile" }) {
  const cheias = Math.min(total, Math.round((Math.min(meses, MESES_NA_LINHA) * total) / MESES_NA_LINHA));
  return <span className={estilos.linhaDoTempo} data-forma={forma} aria-hidden="true">
    {Array.from({ length: total }, (_, indice) => <i key={indice} data-alto={indice % 6 === 5 ? "true" : undefined} data-vazio={indice >= cheias ? "true" : undefined} />)}
  </span>;
}

function Indicador({ icone: Icone, tom, rotulo, rotuloCurto, destino, aoAbrir, children }: { icone: typeof Calendar; tom?: "perigo"; rotulo: string; rotuloCurto?: string; destino?: string; aoAbrir?: () => void; children: ReactNode }) {
  const corpo = <>
    <span className={estilos.topo}>
      <span className={estilos.iconeDoIndicador} data-tom={tom} aria-hidden="true"><Icone size={15} {...ICONE} /></span>
      <span className={estilos.rotuloDoIndicador}>{rotuloCurto ? <><span className={estilos.longo}>{rotulo}</span><span className={estilos.curto}>{rotuloCurto}</span></> : rotulo}</span>
      {aoAbrir ? <ArrowUpRight className={estilos.abrir} size={14} {...ICONE} /> : null}
    </span>
    {children}
  </>;
  return aoAbrir
    ? <button type="button" className={estilos.indicador} aria-label={`${rotulo}: abrir ${destino ?? "detalhes"}`} onClick={aoAbrir}>{corpo}</button>
    : <div className={estilos.indicador}>{corpo}</div>;
}

function tituloDoProjeto({ projeto }: ProjetoDoCliente): string {
  const potencia = projeto.estimatedPowerKwp ? ` · ${formatarNumero(projeto.estimatedPowerKwp)} kWp` : "";
  return `${ROTULO_INSTALACAO_SOLAR[projeto.installationType]}${potencia}`;
}

/** Atividades do cliente (`GET /api/atividades?scope=target&clientId=`). */
function useAtividadesDoCliente(clienteId: string) {
  const [atividades, setAtividades] = useState<Activity[] | "erro" | null>(null);
  useEffect(() => {
    const controle = new AbortController();
    void (async () => {
      const resposta = await enviar<ListActivitiesResponse>(`/api/atividades?scope=target&clientId=${encodeURIComponent(clienteId)}&bucket=all&limit=${LIMITE_DE_ATIVIDADES}`, "GET", undefined, controle.signal);
      if (controle.signal.aborted) return;
      setAtividades(resposta.ok ? resposta.dados.activities : "erro");
    })();
    return () => controle.abort();
  }, [clienteId]);
  return atividades;
}

/** Anotações do cliente (`/api/clientes/:id/anotacoes`), da mais nova para a mais antiga. */
function useAnotacoesDoCliente(clienteId: string) {
  const [anotacoes, setAnotacoes] = useState<ClientNote[] | "erro" | null>(null);
  useEffect(() => {
    const controle = new AbortController();
    void (async () => {
      const resposta = await enviar<ListClientNotesResponse>(`/api/clientes/${encodeURIComponent(clienteId)}/anotacoes`, "GET", undefined, controle.signal);
      if (!controle.signal.aborted) setAnotacoes(resposta.ok ? resposta.dados.items : "erro");
    })();
    return () => controle.abort();
  }, [clienteId]);
  return [anotacoes, setAnotacoes] as const;
}

/** `18/12 às 09:00` no ano corrente; `12/03/2025 às 11:40` nos anos anteriores (como no Figma). */
function quandoDoItem(data: Date): string {
  const formato = data.getFullYear() === new Date().getFullYear() ? formatoDeAtividade : formatoDeAtividadeComAno;
  return formato.format(data).replace(", ", " às ");
}

/** Selo da situação do projeto: o projeto herda o estado do negócio (ganho = em execução, aberto = proposta). */
function situacaoDoProjeto(status: ProjetoDoCliente["negocio"]["status"]): { rotulo: string; tom?: "neutro" } {
  if (status === "won") return { rotulo: "Em execução" };
  if (status === "lost") return { rotulo: "Perdido", tom: "neutro" };
  return { rotulo: "Proposta", tom: "neutro" };
}

/** CRM / 05A · Visão geral (Figma 225:66558 · mobile 225:67424). */
export function AbaVisaoGeral({ cliente, responsaveis, aoIrParaAba }: PropsDaAba) {
  const { dados } = useDadosComerciais(cliente.id);
  const { estado: contratos } = useContratosDoCliente(cliente.id);
  const atividades = useAtividadesDoCliente(cliente.id);
  const cobrancas = useCobrancasDoCliente(cliente.id);
  const historico = useHistoricoDoCliente(cliente.id);
  const [anotacoes, setAnotacoes] = useAnotacoesDoCliente(cliente.id);
  const { usuario } = useSessionUser();
  const pode = permissoesNoCrm(usuario?.acesso, "crm.clientes");
  const [rascunho, setRascunho] = useState("");
  const [salvando, setSalvando] = useState(false);
  const [erroDaNota, setErroDaNota] = useState<string | null>(null);

  const criadoEm = useMemo(() => new Date(cliente.createdAt), [cliente.createdAt]);
  const meses = Number.isNaN(criadoEm.getTime()) ? 0 : mesesEntre(criadoEm, new Date());
  const casa = tempoDeCasa(meses);
  const ehPj = cliente.personType === "pj";
  const documento = documentoFormatado(cliente.personType, cliente.document);
  const projetos = dados.estado === "pronto" ? dados.projetos : [];
  const potencia = projetos.reduce((soma, { projeto }) => soma + (projeto.estimatedPowerKwp ? Number(projeto.estimatedPowerKwp) : 0), 0);
  const emExecucao = projetos.filter(({ negocio }) => negocio.status === "won").length;
  const emProposta = projetos.filter(({ negocio }) => negocio.status === "open").length;
  const ativos = emExecucao + emProposta;
  const vigentes = contratos.situacao === "pronto" ? contratos.contratos.filter((contrato) => contrato.status === "ativo" || contrato.status === "vencendo") : [];
  const ultimoAssinado = [...vigentes].filter((contrato) => contrato.signedAt).sort((a, b) => (b.signedAt ?? "").localeCompare(a.signedAt ?? ""))[0];
  const dataDaAssinatura = dataDoContrato(ultimoAssinado?.signedAt)?.slice(0, 5);
  const nomeDoResponsavel = (id: string) => responsaveis.find((responsavel) => responsavel.id === id)?.name ?? "Equipe";
  const cobrancasProntas = cobrancas !== null && cobrancas !== "erro" ? cobrancas : null;
  const vencidas = cobrancasProntas?.vencidas.quantidade ?? 0;

  const celulas: { rotulo: string; valor: string | null }[] = ehPj
    ? [
        { rotulo: "Razão social", valor: cliente.legalName },
        { rotulo: "CNPJ", valor: documento },
        { rotulo: "Telefone", valor: telefoneFormatado(cliente.phone) },
        { rotulo: "E-mail", valor: cliente.email },
      ]
    : [
        { rotulo: "Nome completo", valor: cliente.name },
        { rotulo: "CPF", valor: documento },
        { rotulo: "Telefone", valor: telefoneFormatado(cliente.phone) },
        { rotulo: "E-mail", valor: cliente.email },
      ];

  // Linha do tempo do cartão Atividades: atividades (pelo prazo) e eventos de contrato e proposta do histórico, do mais novo ao mais antigo.
  const itens: ItemDaLinha[] = [
    ...(Array.isArray(atividades) ? atividades.map((atividade) => ({ id: `atividade-${atividade.id}`, titulo: atividade.title, autor: nomeDoResponsavel(atividade.currentRound.ownerId), quando: atividade.currentRound.dueAt ? new Date(atividade.currentRound.dueAt) : null, ordem: new Date(atividade.currentRound.dueAt ?? atividade.createdAt) })) : []),
    ...(historico.situacao === "pronto" ? historico.eventos.filter((evento) => evento.source !== "atividade").map((evento) => ({ id: evento.id, titulo: evento.title, autor: evento.author?.name ?? null, quando: new Date(evento.occurredAt), ordem: new Date(evento.occurredAt) })) : []),
  ].filter((item) => !Number.isNaN(item.ordem.getTime())).sort((a, b) => b.ordem.getTime() - a.ordem.getTime()).slice(0, LIMITE_DE_ATIVIDADES);
  const carregandoItens = atividades === null || historico.situacao === "carregando";

  // As observações antigas do cadastro (campo `notes`) aparecem depois das anotações novas.
  const bolhas: string[] = [...(Array.isArray(anotacoes) ? anotacoes.map((anotacao) => anotacao.body) : []), ...(cliente.notes ? [cliente.notes] : [])].slice(0, LIMITE_DE_ANOTACOES);

  async function adicionarAnotacao(evento: FormEvent) {
    evento.preventDefault();
    const texto = rascunho.trim();
    if (!texto || salvando) return;
    setSalvando(true);
    setErroDaNota(null);
    const resposta = await enviar<ClientNote>(`/api/clientes/${cliente.id}/anotacoes`, "POST", { body: texto });
    setSalvando(false);
    if (resposta.ok) {
      setRascunho("");
      setAnotacoes((atuais) => [resposta.dados, ...(Array.isArray(atuais) ? atuais : [])]);
    } else {
      setErroDaNota(resposta.erro.porCampo.body ?? resposta.erro.mensagem);
    }
  }

  return (
    <div className={estilos.aba}>
      <div className={estilos.indicadores}>
        <Indicador icone={Calendar} rotulo="Cliente desde">
          <p className={estilos.valor}>{formatarData(cliente.createdAt)}</p>
          <div className={estilos.visual}>
            <span><span className={estilos.longo}>{casa.longo}</span><span className={estilos.curto}>{casa.curto}</span></span>
            <LinhaDoTempo meses={meses} total={MESES_NA_LINHA} forma="desktop" />
            <LinhaDoTempo meses={meses} total={MESES_NA_LINHA_MOBILE} forma="mobile" />
          </div>
        </Indicador>
        <Indicador icone={SolarPanel} rotulo="Projetos" destino="projetos" aoAbrir={() => aoIrParaAba("projetos")}>
          <p className={estilos.valor}>{dados.estado !== "pronto" ? VAZIO : `${ativos} ${ativos === 1 ? "ativo" : "ativos"}`}</p>
          <div className={estilos.visual}>
            <span>{potencia > 0 ? `${formatarNumero(potencia)} kWp` : VAZIO}</span>
            {ativos > 0 ? <span className={estilos.barra} aria-hidden="true">
              {emExecucao > 0 ? <i data-tom="verde" style={{ flexGrow: emExecucao }} /> : null}
              {emProposta > 0 ? <i data-tom="ambar" style={{ flexGrow: emProposta }} /> : null}
            </span> : null}
          </div>
        </Indicador>
        <Indicador icone={FileText} rotulo="Contratos vigentes" rotuloCurto="Contratos" destino="contratos" aoAbrir={() => aoIrParaAba("contratos")}>
          <p className={estilos.valor}>{valorEmReais(somaDosContratos(vigentes.map(paraTela)))}</p>
          <div className={estilos.visual}>
            {dataDaAssinatura ? <span className={estilos.selo}><CircleCheck size={12} {...ICONE} />Assinado <span className={estilos.longo}>em </span>{dataDaAssinatura}</span> : null}
          </div>
        </Indicador>
        <Indicador icone={Banknote} tom="perigo" rotulo="Em aberto" destino="financeiro" aoAbrir={() => aoIrParaAba("financeiro")}>
          <p className={estilos.valor}>{cobrancasProntas ? formatarBRL(cobrancasProntas.emAberto.valor) : VAZIO}</p>
          <div className={estilos.visual}>
            {vencidas > 0 ? <span className={estilos.selo} data-tom="perigo"><CircleAlert size={12} {...ICONE} />{vencidas} {vencidas === 1 ? "cobrança vencida" : "cobranças vencidas"}</span> : null}
          </div>
        </Indicador>
      </div>

      <div className={estilos.colunas}>
        <div className={estilos.cliente}>
          <h3 className={estilos.rotuloDaSecao}>Dados cadastrais</h3>
          <dl className={estilos.dados}>
            {celulas.map((celula) => <div key={celula.rotulo} className={estilos.celula}>
              <dt>{celula.rotulo}</dt>
              <dd title={celula.valor ?? undefined} data-vazio={celula.valor ? undefined : "true"}>{celula.valor ?? VAZIO}</dd>
            </div>)}
          </dl>

          <h3 className={estilos.rotuloDaSecao}>Projetos</h3>
          {dados.estado === "carregando" ? <p className={estilos.vazio} role="status">Carregando projetos…</p>
            : dados.estado === "erro" ? <p className={estilos.vazio} role="alert">{dados.mensagem}</p>
            : projetos.length === 0 ? <p className={estilos.vazio}><SolarPanel size={18} {...ICONE} />Este cliente ainda não tem projeto.</p>
            : <>
              <ul className={estilos.projetos}>
                {projetos.slice(0, LIMITE_DE_PROJETOS).map((item) => {
                  const situacao = situacaoDoProjeto(item.negocio.status);
                  return <li key={item.projeto.id} className={estilos.projeto}>
                    <span className={estilos.projetoIcone} aria-hidden="true"><SolarPanel size={18} {...ICONE} /></span>
                    <span className={estilos.projetoTexto}><strong>{tituloDoProjeto(item)}</strong><span>UC {item.projeto.consumerUnit} · {item.negocio.titulo}</span></span>
                    <span className={estilos.situacao} data-tom={situacao.tom}><i aria-hidden="true" /><span>{situacao.rotulo}</span></span>
                  </li>;
                })}
              </ul>
              {projetos.length > LIMITE_DE_PROJETOS ? <button type="button" className={estilos.maisProjetos} onClick={() => aoIrParaAba("projetos")}>Ver mais projetos ({projetos.length - LIMITE_DE_PROJETOS})</button> : null}
            </>}
        </div>

        <section className={estilos.lateral} aria-labelledby="visao-geral-atividades">
          <h3 id="visao-geral-atividades" className={estilos.rotuloDaSecao}>Atividades</h3>
          {pode.editar ? <form className={estilos.novaAnotacao} onSubmit={adicionarAnotacao} noValidate>
            <input className={estilos.campo} aria-label="Adicionar anotação" placeholder="Adicionar anotação…" value={rascunho} maxLength={LIMITE_DE_NOTAS} disabled={salvando}
              onChange={(evento) => { setRascunho(evento.target.value); setErroDaNota(null); }} />
            <button type="submit" className={estilos.adicionar} disabled={salvando || !rascunho.trim()}>
              <Plus size={16} strokeWidth={1.4} absoluteStrokeWidth aria-hidden="true" />Adicionar
            </button>
          </form> : null}
          {erroDaNota ? <p className={estilos.erro} role="alert">{erroDaNota}</p> : null}
          {bolhas.map((texto, indice) => <p key={indice} className={estilos.anotacao}>{texto}</p>)}
          {carregandoItens && itens.length === 0 ? <p className={estilos.semAtividades} role="status">Carregando atividades…</p>
            : atividades === "erro" && historico.situacao === "erro" ? <p className={estilos.erro} role="alert">Não foi possível carregar as atividades.</p>
            : itens.length === 0 ? <p className={estilos.semAtividades}>Nenhuma atividade registrada para este cliente.</p>
            : <ul className={estilos.atividades}>
              {itens.map((item) => <li key={item.id} className={estilos.atividade}>
                <span className={estilos.marco} aria-hidden="true"><span className={estilos.marcoIcone}><ClipboardList size={15} {...ICONE} /></span><span className={estilos.marcoLinha} /></span>
                <span className={estilos.atividadeTexto}><strong>{item.titulo}</strong><span>{item.autor ? `${item.autor} · ` : ""}{item.quando ? quandoDoItem(item.quando) : VAZIO}</span></span>
              </li>)}
            </ul>}
        </section>
      </div>
    </div>
  );
}
