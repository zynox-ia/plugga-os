"use client";

import type { Activity, ClientDetail, ListActivitiesResponse } from "@plugga/shared";
import { ArrowUpRight, Calendar, CircleCheck, ClipboardList, FileText, Plus, SolarPanel } from "lucide-react";
import { useEffect, useMemo, useState, type CSSProperties, type FormEvent, type ReactNode } from "react";

import { documentoFormatado, enviar, telefoneFormatado } from "../../../lib/clientes";
import { formatarData, formatarNumero } from "../../../lib/format";
import { ROTULO_INSTALACAO_SOLAR } from "../../../lib/projetos-solares-lead";
import estilos from "./visao-geral.module.css";
import { useContratosDoCliente } from "./contratos-dados";
import { dataDoContrato } from "./contratos-situacao";
import { useDadosComerciais, type ProjetoDoCliente } from "./projetos-dados";
import type { PropsDaAba } from "./tipos";

const ICONE = { strokeWidth: 1.3, absoluteStrokeWidth: true, "aria-hidden": true } as const;
const MESES_NA_LINHA = 24;
const MESES_NA_LINHA_MOBILE = 18;
const LIMITE_DE_PROJETOS = 2;
const LIMITE_DE_ATIVIDADES = 5;
const LIMITE_DE_NOTAS = 2000;

const formatoDeAtividade = new Intl.DateTimeFormat("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit", timeZone: "America/Manaus" });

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

function Indicador({ icone: Icone, rotulo, rotuloCurto, destino, aoAbrir, children }: { icone: typeof Calendar; rotulo: string; rotuloCurto?: string; destino?: string; aoAbrir?: () => void; children: ReactNode }) {
  const corpo = <>
    <span className={estilos.topo}>
      <span className={estilos.iconeDoIndicador} aria-hidden="true"><Icone size={15} {...ICONE} /></span>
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

function quandoDaAtividade(atividade: Activity): string {
  const prazo = new Date(atividade.currentRound.dueAt);
  return Number.isNaN(prazo.getTime()) ? "" : formatoDeAtividade.format(prazo).replace(", ", " às ");
}

/** CRM / 05A · Visão geral (Figma 225:66558 · mobile 225:67424). */
export function AbaVisaoGeral({ cliente, responsaveis, aoAtualizar, aoIrParaAba }: PropsDaAba) {
  const { dados } = useDadosComerciais(cliente.id);
  const { estado: contratos } = useContratosDoCliente(cliente.id);
  const atividades = useAtividadesDoCliente(cliente.id);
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
  const vigentes = contratos.situacao === "pronto" ? contratos.contratos.filter((contrato) => contrato.status === "ativo" || contrato.status === "vencendo") : [];
  const ultimoAssinado = [...vigentes].filter((contrato) => contrato.signedAt).sort((a, b) => (b.signedAt ?? "").localeCompare(a.signedAt ?? ""))[0];
  const dataDaAssinatura = dataDoContrato(ultimoAssinado?.signedAt)?.slice(0, 5);
  const nomeDoResponsavel = (id: string) => responsaveis.find((responsavel) => responsavel.id === id)?.name ?? "Equipe";

  const celulas: { rotulo: string; valor: string | null }[] = ehPj
    ? [
        { rotulo: "Razão social", valor: cliente.legalName },
        { rotulo: "CNPJ", valor: documento },
        { rotulo: "Telefone", valor: telefoneFormatado(cliente.phone) },
        { rotulo: "E-mail", valor: cliente.email },
      ]
    : [
        { rotulo: "CPF", valor: documento },
        { rotulo: "Telefone", valor: telefoneFormatado(cliente.phone) },
        { rotulo: "E-mail", valor: cliente.email },
        { rotulo: "Cidade / UF", valor: [cliente.city, cliente.state].filter(Boolean).join(" / ") || null },
      ];

  const notasCheias = (cliente.notes?.length ?? 0) + rascunho.trim().length + 2 > LIMITE_DE_NOTAS;

  async function adicionarAnotacao(evento: FormEvent) {
    evento.preventDefault();
    const texto = rascunho.trim();
    if (!texto || salvando) return;
    setSalvando(true);
    setErroDaNota(null);
    const notes = [cliente.notes, texto].filter(Boolean).join("\n\n");
    const resposta = await enviar<ClientDetail>(`/api/clientes/${cliente.id}`, "PATCH", { notes });
    setSalvando(false);
    if (resposta.ok) {
      setRascunho("");
      aoAtualizar(resposta.dados);
    } else {
      setErroDaNota(resposta.erro.porCampo.notes ?? resposta.erro.mensagem);
    }
  }

  return (
    <div className={estilos.aba}>
      <div className={estilos.indicadores} style={{ "--colunas": 3 } as CSSProperties}>
        <Indicador icone={Calendar} rotulo="Cliente desde">
          <p className={estilos.valor}>{formatarData(cliente.createdAt)}</p>
          <div className={estilos.visual}>
            <span><span className={estilos.longo}>{casa.longo}</span><span className={estilos.curto}>{casa.curto}</span></span>
            <LinhaDoTempo meses={meses} total={MESES_NA_LINHA} forma="desktop" />
            <LinhaDoTempo meses={meses} total={MESES_NA_LINHA_MOBILE} forma="mobile" />
          </div>
        </Indicador>
        <Indicador icone={SolarPanel} rotulo="Projetos" destino="projetos" aoAbrir={() => aoIrParaAba("projetos")}>
          <p className={estilos.valor}>{dados.estado !== "pronto" ? "—" : projetos.length === 0 ? "Nenhum" : `${projetos.length} ${projetos.length === 1 ? "projeto" : "projetos"}`}</p>
          <div className={estilos.visual}>{potencia > 0 ? <span>{formatarNumero(potencia)} kWp</span> : null}</div>
        </Indicador>
        <Indicador icone={FileText} rotulo="Contratos vigentes" rotuloCurto="Contratos" destino="contratos" aoAbrir={() => aoIrParaAba("contratos")}>
          <p className={estilos.valor}>{contratos.situacao !== "pronto" ? "—" : vigentes.length === 0 ? "Nenhum" : `${vigentes.length} ${vigentes.length === 1 ? "vigente" : "vigentes"}`}</p>
          <div className={estilos.visual}>
            {dataDaAssinatura ? <span className={estilos.selo}><CircleCheck size={12} {...ICONE} />Assinado <span className={estilos.longo}>em </span>{dataDaAssinatura}</span> : null}
          </div>
        </Indicador>
      </div>

      <div className={estilos.colunas}>
        <div className={estilos.cliente}>
          <h3 className={estilos.rotuloDaSecao}>Dados cadastrais</h3>
          <dl className={estilos.dados}>
            {celulas.map((celula) => <div key={celula.rotulo} className={estilos.celula}>
              <dt>{celula.rotulo}</dt>
              <dd title={celula.valor ?? undefined} data-vazio={celula.valor ? undefined : "true"}>{celula.valor ?? "Não informado"}</dd>
            </div>)}
          </dl>

          <h3 className={estilos.rotuloDaSecao}>Projetos</h3>
          {dados.estado === "carregando" ? <p className={estilos.vazio} role="status">Carregando projetos…</p>
            : dados.estado === "erro" ? <p className={estilos.vazio} role="alert">{dados.mensagem}</p>
            : projetos.length === 0 ? <p className={estilos.vazio}><SolarPanel size={18} {...ICONE} />Este cliente ainda não tem projeto.</p>
            : <>
              <ul className={estilos.projetos}>
                {projetos.slice(0, LIMITE_DE_PROJETOS).map((item) => {
                  const encerrado = item.negocio.status === "lost";
                  const etapa = item.negocio.status === "won" ? "Negócio ganho" : encerrado ? "Negócio perdido" : item.negocio.etapa || "Em negociação";
                  return <li key={item.projeto.id} className={estilos.projeto}>
                    <span className={estilos.projetoIcone} aria-hidden="true"><SolarPanel size={18} {...ICONE} /></span>
                    <span className={estilos.projetoTexto}><strong>{tituloDoProjeto(item)}</strong><span>UC {item.projeto.consumerUnit} · {item.negocio.titulo}</span></span>
                    <span className={estilos.situacao} data-tom={encerrado ? "neutro" : undefined}><i aria-hidden="true" /><span>{etapa}</span></span>
                  </li>;
                })}
              </ul>
              {projetos.length > LIMITE_DE_PROJETOS ? <button type="button" className={estilos.maisProjetos} onClick={() => aoIrParaAba("projetos")}>Ver mais projetos ({projetos.length - LIMITE_DE_PROJETOS})</button> : null}
            </>}
        </div>

        <section className={estilos.lateral} aria-labelledby="visao-geral-atividades">
          <h3 id="visao-geral-atividades" className={estilos.rotuloDaSecao}>Atividades</h3>
          <form className={estilos.novaAnotacao} onSubmit={adicionarAnotacao} noValidate>
            <input className={estilos.campo} aria-label="Adicionar anotação" placeholder="Adicionar anotação…" value={rascunho} maxLength={LIMITE_DE_NOTAS} disabled={salvando}
              onChange={(evento) => { setRascunho(evento.target.value); setErroDaNota(null); }} />
            <button type="submit" className={estilos.adicionar} disabled={salvando || !rascunho.trim() || notasCheias}>
              <Plus size={16} strokeWidth={1.4} absoluteStrokeWidth aria-hidden="true" />Adicionar
            </button>
          </form>
          {erroDaNota ? <p className={estilos.erro} role="alert">{erroDaNota}</p> : null}
          {notasCheias && rascunho.trim() ? <p className={estilos.erro} role="status">A anotação passa do limite de {LIMITE_DE_NOTAS} caracteres do cadastro.</p> : null}
          {cliente.notes ? <p className={estilos.anotacao}>{cliente.notes}</p> : null}
          {atividades === null ? <p className={estilos.semAtividades} role="status">Carregando atividades…</p>
            : atividades === "erro" ? <p className={estilos.erro} role="alert">Não foi possível carregar as atividades.</p>
            : atividades.length === 0 ? <p className={estilos.semAtividades}>Nenhuma atividade registrada para este cliente.</p>
            : <ul className={estilos.atividades}>
              {atividades.map((atividade) => <li key={atividade.id} className={estilos.atividade}>
                <span className={estilos.marco} aria-hidden="true"><span className={estilos.marcoIcone}><ClipboardList size={15} {...ICONE} /></span><span className={estilos.marcoLinha} /></span>
                <span className={estilos.atividadeTexto}><strong>{atividade.title}</strong><span>{nomeDoResponsavel(atividade.currentRound.ownerId)} · {quandoDaAtividade(atividade)}</span></span>
              </li>)}
            </ul>}
        </section>
      </div>
    </div>
  );
}
