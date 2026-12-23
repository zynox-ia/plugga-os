"use client";

import type { Activity as Atividade, Deal, LeadSolarProject, Pipeline, PipelinePerson, SolarPendency } from "@plugga/shared";
import { BriefcaseBusiness, ClipboardList, Check, Mail, Phone, Plus, Sparkles, Trophy, UserRound } from "lucide-react";
import { useEffect, useId, useState } from "react";
import { cargaParaRender, iniciarCarga, type Carga } from "../../lib/carga-por-chave";
import { ROTULO_ORIGEM, telefoneFormatado } from "../../lib/clientes";
import { formatarBRL, formatarData, formatarNumero } from "../../lib/format";
import { formatadorNoFuso } from "../../lib/fuso";
import { diasNaEtapa, estaParado } from "../../lib/negocios";
import { listarProjetosSolaresDoLead, ROTULO_INSTALACAO_SOLAR } from "../../lib/projetos-solares-lead";
import { displayDate } from "../ui/date-value";
import { AcoesDoProcessoSolar } from "./acoes-do-processo-solar";
import type { ControleAtividadesDoNegocio } from "./use-atividades-do-negocio";
import visao from "./visao-geral-do-lead.module.css";

const formatoDia = formatadorNoFuso("pt-BR", { day: "2-digit", month: "2-digit" });
const formatoHora = formatadorNoFuso("pt-BR", { hour: "2-digit", minute: "2-digit", hourCycle: "h23" });

/** `12/12 às 14:30` (fuso de Manaus). */
function diaEHora(valor: string | null | undefined): string {
  if (!valor) return "—";
  const data = new Date(valor);
  if (Number.isNaN(data.getTime())) return "—";
  return `${formatoDia.format(data)} às ${formatoHora.format(data)}`;
}

/** Lê uma lista do negócio só quando `habilitado`; falha vira "erro" e o campo mostra que não foi possível consultar. */
function useLista<T>(negocioId: string, versao: number | undefined, habilitado: boolean, ler: (id: string, signal: AbortSignal) => Promise<T[]>): Carga<T[]> {
  const chave = `${negocioId}:${versao ?? ""}:${habilitado}`;
  const [guardado, setGuardado] = useState<{ chave: string; carga: Carga<T[]> }>(() => ({ chave, carga: { estado: habilitado ? "carregando" : "ok", dados: [] } }));
  useEffect(() => {
    if (!habilitado) { setGuardado({ chave, carga: { estado: "ok", dados: [] } }); return; }
    return iniciarCarga(chave, negocioId, ler, setGuardado);
    // `ler` fica fora: é sempre listarProjetosSolaresDoLead, função exportada de módulo
    // (mesma referência em toda chamada), nunca recriada por render.
  }, [negocioId, versao, habilitado]);
  // Deriva no próprio render: se a chave guardada ainda é de outro negócio/versão, o efeito da
  // consulta atual ainda não concluiu — não mostra o dado antigo nem espera o próximo render.
  return cargaParaRender(guardado.chave, chave, guardado.carga, habilitado);
}

function partesDoProjeto(projeto: LeadSolarProject): string[] {
  const partes = [ROTULO_INSTALACAO_SOLAR[projeto.installationType], `${formatarNumero(projeto.averageConsumptionKwh)} kWh/mês`];
  if (projeto.estimatedPowerKwp) partes.push(`${formatarNumero(projeto.estimatedPowerKwp)} kWp`);
  return partes;
}

const resumoDoProjeto = (projeto: LeadSolarProject) => partesDoProjeto(projeto).join(" · ");

/** Seta de uma etapa (Figma "Seta" da Trilha de etapas): ponta à direita, entalhe à esquerda, cantos arredondados nas pontas da trilha. */
const SETAS = {
  inicio: { caixa: "0 0 145 40", d: "M0 10C0 4.47715 4.47715 0 10 0H130.574C131.989 0 133.299 0.747674 134.018 1.96619L143.466 17.9662C144.207 19.2209 144.207 20.7791 143.466 22.0338L134.018 38.0338C133.299 39.2523 131.989 40 130.574 40H10C4.47717 40 0 35.5228 0 30V10Z" },
  meio: { caixa: "0 0 142 40", d: "M0.561724 6.03381C-1.01277 3.36734 0.909455 0 4.00608 0H127.573C128.988 0 130.298 0.747675 131.017 1.96619L140.465 17.9662C141.205 19.2209 141.205 20.7791 140.465 22.0338L131.017 38.0338C130.298 39.2523 128.988 40 127.573 40H4.00609C0.909465 40 -1.01277 36.6327 0.561723 33.9662L7.60751 22.0338C8.34836 20.7791 8.34836 19.2209 7.60751 17.9662L0.561724 6.03381Z" },
  fim: { caixa: "0 0 142 40", d: "M0.561724 6.03381C-1.01277 3.36734 0.909454 0 4.00608 0H131.666C137.188 0 141.666 4.47715 141.666 10V30C141.666 35.5228 137.188 40 131.666 40H4.00609C0.909467 40 -1.01277 36.6327 0.561724 33.9662L7.60751 22.0338C8.34836 20.7791 8.34836 19.2209 7.60751 17.9662L0.561724 6.03381Z" },
} as const;

function Seta({ posicao, atual }: { posicao: keyof typeof SETAS; atual: boolean }) {
  const id = useId();
  const { caixa, d } = SETAS[posicao];
  return (
    <svg className={visao.seta} viewBox={caixa} preserveAspectRatio="none" aria-hidden="true" focusable="false">
      {atual ? <defs>
        <linearGradient id={`${id}-g`} x1="0" y1="0" x2="0" y2="1"><stop stopColor="#ffffff" /><stop offset="1" stopColor="#EFF9F9" /></linearGradient>
        <clipPath id={`${id}-c`}><path d={d} /></clipPath>
      </defs> : null}
      <path className={visao.forma} d={d} fill={atual ? `url(#${id}-g)` : undefined} />
      {atual ? <path className={visao.contorno} d={d} clipPath={`url(#${id}-c)`} /> : null}
    </svg>
  );
}

export function ResumoDoLead({
  negocio, pipeline, pendencias = [], visitaMarcadaPara, atividades, proxima, responsaveis, bloqueado,
  aoMover, aoGanhar, aoAdicionarAnotacao, aoAtualizar, podeEditar,
}: {
  podeEditar: boolean;
  negocio: Deal;
  pipeline: Pipeline;
  pendencias?: SolarPendency[];
  /** Data e hora marcadas na O.S. de visita em aberto. */
  visitaMarcadaPara?: string | null;
  atividades: Pick<ControleAtividadesDoNegocio, "atividades" | "carregando" | "erro">;
  proxima: Atividade | null;
  responsaveis: PipelinePerson[];
  bloqueado: boolean;
  aoMover: (id: string) => void;
  aoGanhar: () => void;
  aoAdicionarAnotacao: (texto: string) => Promise<boolean>;
  /** Recarrega a ficha depois de uma ação que muda o negócio (ex.: ações do processo Solar). */
  aoAtualizar?: () => void;
}) {
  const [anotacao, setAnotacao] = useState("");
  const [erroAnotacao, setErroAnotacao] = useState(false);
  const solar = pipeline.processProfile?.key === "solar_commercial";
  const projetos = useLista(negocio.id, negocio.version, true, listarProjetosSolaresDoLead);
  const projeto = projetos.dados[0];
  // Fora do processo Solar o projeto é opcional: sem ele, o indicador mostra o negócio.
  const mostraSistema = solar || !!projeto;
  const etapas = [...pipeline.stages, { id: "ganho", name: pipeline.wonLabel }];
  const indiceEtapa = etapas.findIndex((etapa) => etapa.id === (negocio.status === "won" ? "ganho" : negocio.stageId));
  const nomeEtapa = etapas[indiceEtapa]?.name;
  const encerrado = negocio.status !== "open";
  const situacao = negocio.status === "lost" ? pipeline.lostLabel : nomeEtapa;
  const parado = estaParado(negocio, pipeline);
  const origem = negocio.lead.origin;
  const contato = negocio.contact ?? negocio.lead;
  const telefone = contato.phone?.replace(/\D/g, "");
  const recentes = [...atividades.atividades].sort((a, b) => b.createdAt.localeCompare(a.createdAt)).slice(0, 5);
  const partes = projeto ? partesDoProjeto(projeto) : [];
  const estadoProjeto = projetos.estado === "carregando" ? "Carregando…"
    : projetos.estado === "erro" ? "Não foi possível consultar"
      : projeto ? resumoDoProjeto(projeto) : "Nenhum projeto cadastrado";
  const resumo = pendencias.length ? pendencias.map((item) => item.message).join(" ")
    : [encerrado ? situacao : nomeEtapa ? "Na etapa " + nomeEtapa : null,
      proxima ? "Próxima atividade: " + proxima.title : null,
      projeto ? resumoDoProjeto(projeto) : null].filter(Boolean).join(" · ");
  const proximaEtapa = indiceEtapa >= 0 ? etapas[indiceEtapa + 1]?.name : undefined;
  const autor = (atividade: Atividade) => responsaveis.find((pessoa) => pessoa.id === atividade.createdBy.id)?.name ?? (atividade.createdBy.type === "system" ? "Sistema" : "Autor não informado");

  return (
    <div className={visao.visao}>
      <section aria-label="Indicadores do negócio" className={visao.identidade}>
        {/* O nome do lead já está no cabeçalho do modal: aqui ficam etapa e valor. */}
        <span className={visao.iconeNegocio} aria-hidden="true"><BriefcaseBusiness size={18} strokeWidth={1.3} absoluteStrokeWidth /></span>
        <div className={visao.identidadeTexto}>
          <p className={visao.codigo}>PLU-{String(negocio.number).padStart(4, "0")} · {negocio.title}</p>
          {situacao ? <span className={visao.etapaAtual}>{situacao}</span> : null}
        </div>
        <div className={visao.valor}>
          {negocio.value === null
            ? <span className={`${visao.valorNumero} ${visao.valorVazio}`} title="Valor não informado"><span className="sr-only">Valor do negócio: não informado. </span>R$ 0,00</span>
            : <span className={visao.valorNumero}><span className="sr-only">Valor do negócio: </span>{formatarBRL(negocio.value)}</span>}
          {negocio.closedAt ? <small className={visao.valorNota}>Fechado em {formatarData(negocio.closedAt)}</small>
            : parado ? <small className={`${visao.valorNota} ${visao.parado}`}>Parado há {diasNaEtapa(negocio)} dias</small> : null}
        </div>
      </section>

      {negocio.status !== "lost" ? (
        <div className={visao.trilhaBloco}>
          <ol className={visao.trilha} aria-label="Etapas do negócio">
            {etapas.map((item, indice) => {
              const ganho = item.id === "ganho";
              const estado = indice < indiceEtapa ? "feita" : indice === indiceEtapa ? "atual" : "proxima";
              const posicao = indice === 0 ? "inicio" : indice === etapas.length - 1 ? "fim" : "meio";
              return (
                <li key={item.id} className={visao.etapa} data-estado={estado} data-ganho={ganho || undefined} aria-current={estado === "atual" ? "step" : undefined}>
                  <button type="button" className={visao.etapaBotao} aria-label={item.name} disabled={!podeEditar || encerrado || bloqueado || estado === "atual"} onClick={() => ganho ? aoGanhar() : aoMover(item.id)}>
                    <Seta posicao={posicao} atual={estado === "atual"} />
                    <span className={visao.etapaRotulo} aria-hidden="true">
                      {estado === "feita" ? <Check size={14} strokeWidth={1.3} absoluteStrokeWidth /> : null}
                      {ganho && estado !== "feita" ? <span className={visao.iconeGanho}><Trophy size={14} strokeWidth={1} absoluteStrokeWidth /></span> : null}
                      <span className={visao.nome}>{item.name}</span>
                      <span className={visao.numero}>{indice + 1}</span>
                    </span>
                  </button>
                </li>
              );
            })}
          </ol>
          {nomeEtapa ? <p className={visao.legenda}><span>Etapa {indiceEtapa + 1} de {etapas.length} · <strong>{nomeEtapa}</strong></span>{proximaEtapa ? <span>Próxima: {proximaEtapa}</span> : null}</p> : null}
        </div>
      ) : null}

      <div className={visao.colunas}>
        <div className={visao.negocio}>
          <section className={visao.destaque} aria-label="Resumo do negócio">
            <h3><Sparkles size={15} strokeWidth={1.3} absoluteStrokeWidth aria-hidden="true" />Resumo do negócio</h3>
            <p>{resumo || "Acompanhe o negócio pelas atividades registradas."}</p>
          </section>

          {podeEditar ? <AcoesDoProcessoSolar negocio={negocio} pipeline={pipeline} pendencias={pendencias} aoAtualizar={aoAtualizar} /> : null}

          <section aria-label="Resumo comercial">
            <dl className={visao.indicadores}>
              <div className={visao.indicador}><dt>Previsão de fechamento</dt><dd>{negocio.expectedCloseDate ? displayDate(negocio.expectedCloseDate) : "Não informada"}</dd></div>
              {visitaMarcadaPara
                ? <div className={visao.indicador}><dt>Visita agendada</dt><dd>{diaEHora(visitaMarcadaPara)}</dd></div>
                : <div className={visao.indicador}><dt>Responsável</dt><dd>{negocio.owner.name}</dd></div>}
              <div className={visao.indicador}>
                <dt>{mostraSistema ? "Sistema" : "Negócio"}</dt>
                {mostraSistema && partes.length === 3 ? <>
                  <dd className={visao.soDesktop}>{estadoProjeto}</dd>
                  <dd className={visao.soMobile}>{partes[0]} · {partes[2]}</dd>
                  <small className={visao.soMobile}>{partes[1]}</small>
                </> : <dd>{mostraSistema ? estadoProjeto : negocio.title}</dd>}
              </div>
              <div className={visao.indicador}><dt>Origem do lead</dt><dd>{origem ? (ROTULO_ORIGEM[origem as keyof typeof ROTULO_ORIGEM] ?? origem) : "Não informada"}</dd></div>
            </dl>
          </section>

          <div className={visao.espaco} />

          <section className={visao.contato} aria-label="Contato">
            <span className={visao.avatarContato} aria-hidden="true"><UserRound size={20} strokeWidth={1.3} absoluteStrokeWidth /></span>
            <div className={visao.contatoTexto}>
              <strong>{contato.name}</strong>
              <small>{[contato.jobTitle, contato.phone && telefoneFormatado(contato.phone)].filter(Boolean).join(" · ") || "Contato do lead"}</small>
            </div>
            {contato.email ? <a className={visao.contatoAcao} href={"mailto:" + contato.email} aria-label={"Enviar e-mail para " + contato.name}><Mail size={16} strokeWidth={1.3} absoluteStrokeWidth aria-hidden="true" /></a> : null}
            {telefone ? <a className={visao.contatoAcao} href={"tel:" + telefone} aria-label={"Ligar para " + contato.name}><Phone size={16} strokeWidth={1.3} absoluteStrokeWidth aria-hidden="true" /></a> : null}
          </section>
        </div>

        <section className={visao.atividades} aria-label="Atividades">
          <h3>Atividades</h3>
          {podeEditar ? <form className={visao.anotar} onSubmit={async (evento) => {
            evento.preventDefault();
            const texto = anotacao.trim();
            if (!texto || bloqueado) return;
            const salvou = await aoAdicionarAnotacao(texto);
            setErroAnotacao(!salvou);
            if (salvou) setAnotacao("");
          }}>
            <input className={visao.campo} value={anotacao} maxLength={2000} disabled={bloqueado}
              onChange={(evento) => { setAnotacao(evento.target.value); setErroAnotacao(false); }}
              aria-label="Adicionar anotação" placeholder="Adicionar anotação…" />
            <button type="submit" className={visao.botaoPrimario} disabled={bloqueado || !anotacao.trim()}>
              <Plus size={16} strokeWidth={1.4} absoluteStrokeWidth aria-hidden="true" />Adicionar
            </button>
          </form> : null}
          {erroAnotacao ? <p className={visao.erroAnotacao} role="alert">Não foi possível adicionar a anotação. O texto foi mantido.</p> : null}
          {negocio.lead.notes ? <p className={visao.notas}>{negocio.lead.notes}</p> : null}
          {atividades.carregando || atividades.erro || !recentes.length ? (
            <p className={visao.vazio}>{atividades.carregando ? "Carregando atividades…" : atividades.erro ? "Não foi possível consultar as atividades." : "Nenhuma atividade registrada."}</p>
          ) : (
            <ol className={visao.lista}>
              {recentes.map((atividade) => (
                <li key={atividade.id} className={visao.item}>
                  <div className={visao.itemTrilho}>
                    <span className={visao.itemIcone} aria-hidden="true"><ClipboardList size={15} strokeWidth={1.3} absoluteStrokeWidth /></span>
                    <span className={visao.itemLinha} aria-hidden="true" />
                  </div>
                  <div className={visao.itemTexto}>
                    <p>{atividade.title}</p>
                    <small>{autor(atividade)} · {diaEHora(atividade.createdAt)}</small>
                  </div>
                </li>
              ))}
            </ol>
          )}
        </section>
      </div>
    </div>
  );
}
