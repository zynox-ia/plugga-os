"use client";

import type { Activity } from "@plugga/shared";
import { CalendarDays, ChevronLeft, ChevronRight, CircleCheck, Eye, User } from "lucide-react";

import { estadoDaAtividade, prazoCurto, TIPOS_DA_AGENDA } from "./agenda-de-atividades";
import estilos from "./atividades.module.css";
import { MenuDaAtividade, podeConcluir, podeReagendar, type AcoesDaAtividade } from "./menu-da-atividade";
import { IconeDoTipo, SeloDeEstado } from "./pecas";

export type ContextoDaLista = {
  agora: Date;
  nomeDoAlvo: (atividade: Activity) => string;
  nomeDaPessoa: (id: string) => string;
  acoes: AcoesDaAtividade;
};

/** 10A · Agenda: a tabela de atividades (desktop) que vira lista de cartões no mobile. */
export function ListaDeAtividades({ atividades, contexto }: { atividades: readonly Activity[]; contexto: ContextoDaLista }) {
  return (
    <div className={estilos.tabela} role="table" aria-label="Atividades">
      <div className={estilos.cabecalhoDaTabela} role="row">
        <span role="columnheader">Atividade</span>
        <span role="columnheader" data-centro="">Negócio</span>
        <span role="columnheader" data-centro="">Responsável</span>
        <span role="columnheader" data-centro="">Prazo</span>
        <span role="columnheader" data-centro="">Estado</span>
        <span role="columnheader" aria-label="Ações" />
      </div>
      {atividades.map((atividade) => <LinhaDaAtividade key={atividade.id} atividade={atividade} contexto={contexto} />)}
    </div>
  );
}

function LinhaDaAtividade({ atividade, contexto }: { atividade: Activity; contexto: ContextoDaLista }) {
  const { acoes, agora } = contexto;
  const estado = estadoDaAtividade(atividade, agora);
  const alvo = contexto.nomeDoAlvo(atividade);
  const responsavel = contexto.nomeDaPessoa(atividade.currentRound.ownerId);
  const prazo = prazoCurto(atividade.currentRound.startsAt);
  return (
    <div className={estilos.linha} role="row" data-estado={estado} data-testid="linha-de-atividade">
      <div className={estilos.celulaAtividade} role="cell">
        <span className={estilos.icone}><IconeDoTipo tipo={atividade.type} /></span>
        <span className={estilos.textoDaAtividade}>
          <button type="button" className={estilos.tituloDaLinha} onClick={() => acoes.aoVer(atividade)}>{atividade.title}</button>
          <span className={estilos.tipoDaLinha}>{TIPOS_DA_AGENDA[atividade.type]}</span>
          <span className={estilos.alvoNoMobile}>{alvo}</span>
          <span className={estilos.prazoNoMobile} data-estado={estado}>{prazo}</span>
        </span>
      </div>
      <div className={estilos.celulaNegocio} role="cell"><span>{alvo}</span></div>
      <div className={estilos.celulaResponsavel} role="cell">
        <User size={14} strokeWidth={1.3} absoluteStrokeWidth aria-hidden="true" /><span>{responsavel}</span>
      </div>
      <div className={estilos.celulaPrazo} role="cell" data-estado={estado}>{prazo}</div>
      <div className={estilos.celulaEstado} role="cell">
        <SeloDeEstado estado={estado} />
        <MenuDaAtividade atividade={atividade} acoes={acoes} classe={estilos.maisNaLinha} />
      </div>
      <div className={estilos.celulaAcoes} role="cell">
        <button type="button" className={estilos.botaoDeIcone} aria-label={`Ver detalhes de ${atividade.title}`} onClick={() => acoes.aoVer(atividade)}>
          <Eye size={16} strokeWidth={1.3} absoluteStrokeWidth aria-hidden="true" />
        </button>
        {acoes.podeEditar(atividade) ? <>
        <button type="button" className={estilos.botaoDeIcone} aria-label={`Reagendar ${atividade.title}`} disabled={!podeReagendar(atividade)} onClick={() => acoes.aoReagendar(atividade)}>
          <CalendarDays size={16} strokeWidth={1.3} absoluteStrokeWidth aria-hidden="true" />
        </button>
        <button type="button" className={`${estilos.botaoDeIcone} ${estilos.botaoConcluir}`} aria-label={`Concluir ${atividade.title}`} disabled={!podeConcluir(atividade)} onClick={() => acoes.aoConcluir(atividade)}>
          <CircleCheck size={16} strokeWidth={1.3} absoluteStrokeWidth aria-hidden="true" />
        </button>
        </> : null}
      </div>
    </div>
  );
}

/** Rodapé da lista: "Mostrando 1–6 de 48" e "‹ 1 de 8 ›". */
export function PaginacaoDaAgenda({ primeiro, ultimo, total, pagina, totalDePaginas, aoMudar }: {
  primeiro: number; ultimo: number; total: number; pagina: number; totalDePaginas: number; aoMudar: (pagina: number) => void;
}) {
  return (
    <nav className={estilos.paginacao} aria-label="Paginação das atividades">
      <span className={estilos.paginacaoTexto} role="status">Mostrando {primeiro}–{ultimo} de {total}</span>
      <div className={estilos.paginas}>
        <button type="button" className={estilos.paginaSeta} aria-label="Página anterior" disabled={pagina <= 1} onClick={() => aoMudar(pagina - 1)}>
          <ChevronLeft size={16} strokeWidth={1.3} absoluteStrokeWidth aria-hidden="true" />
        </button>
        <span className={estilos.paginaAtual}>{pagina} de {totalDePaginas}</span>
        <button type="button" className={estilos.paginaSeta} aria-label="Próxima página" disabled={pagina >= totalDePaginas} onClick={() => aoMudar(pagina + 1)}>
          <ChevronRight size={16} strokeWidth={1.3} absoluteStrokeWidth aria-hidden="true" />
        </button>
      </div>
    </nav>
  );
}
