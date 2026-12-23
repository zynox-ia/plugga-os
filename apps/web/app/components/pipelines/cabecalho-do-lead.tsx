"use client";

import type { DealDetail, Pipeline } from "@plugga/shared";
import { Archive, ArrowRight, Building2, Ellipsis, MapPin, Pencil, Plus, RotateCcw, Trophy, UserRound, X } from "lucide-react";
import { useRef, useState } from "react";
import { ROTULO_ORIGEM } from "../../lib/clientes";
import type { PermissoesNoCrm } from "../../lib/negocios";
import { FecharModal } from "../modal";
import estilos from "./casca-do-lead.module.css";

const ICONE = { strokeWidth: 1.3, absoluteStrokeWidth: true, "aria-hidden": true } as const;

export type AcoesDoCabecalho = {
  /** "Editar" do cabeçalho: edita o perfil na aba Perfil e o lead (modal Editar lead) nas demais. */
  editar: () => void;
  editarLead?: () => void;
  ganhar: () => void;
  perder: () => void;
  mover: () => void;
  duplicar?: () => void;
  arquivar?: () => void;
  reabrir?: () => void;
};

/**
 * Cabeçalho da ficha (Figma 207:48035). Na Visão geral os controles são Perdido · Ganho · Mais ações · Fechar;
 * nas demais abas, Editar · Mais ações · Fechar. O menu Mais ações é o 319:285915.
 */
export function CabecalhoDoLead({ negocio, pipeline, naVisaoGeral, noPerfil, editandoPerfil, ocupado, carregando, bloqueioDeFechar, pode, podeAtribuir, acoes }: {
  negocio: DealDetail | null;
  pipeline: Pipeline;
  naVisaoGeral: boolean;
  noPerfil: boolean;
  editandoPerfil: boolean;
  ocupado: boolean;
  carregando: boolean;
  bloqueioDeFechar: boolean;
  pode: PermissoesNoCrm;
  podeAtribuir: boolean;
  acoes: AcoesDoCabecalho;
}) {
  const [menuAberto, setMenuAberto] = useState(false);
  const botaoMenu = useRef<HTMLButtonElement>(null);
  const origem = negocio?.lead.origin;
  const origemFormatada = origem ? ROTULO_ORIGEM[origem as keyof typeof ROTULO_ORIGEM] ?? origem : "Origem não informada";
  const aberto = negocio?.status === "open";
  const escolher = (acao: () => void) => () => { setMenuAberto(false); acao(); };
  const reabrir = negocio?.status === "lost" ? acoes.reabrir : undefined;
  const temMenu = pode.editar || !!acoes.duplicar || !!acoes.arquivar;

  return (
    <header className={estilos.cabecalho}>
      <div className={estilos.iconeLead} aria-hidden="true">{negocio?.lead.personType === "pf" ? <UserRound size={22} {...ICONE} /> : <Building2 size={22} {...ICONE} />}</div>
      <div className={estilos.titulo}>
        <h2>{negocio?.lead.name ?? (carregando ? "Carregando lead…" : "Lead")}</h2>
        {negocio ? <div className={estilos.metadados}>
          <span className={estilos.origem}>{origemFormatada}</span><span className={estilos.separador} aria-hidden="true">·</span>
          <span><MapPin size={14} {...ICONE} />{[negocio.lead.city, negocio.lead.state].filter(Boolean).join(" / ") || "Localidade não informada"}</span>
          <span className={estilos.separador} aria-hidden="true">·</span>
          <span className={estilos.responsavel}><span className={estilos.avatarMini} aria-hidden="true"><UserRound size={12} {...ICONE} /></span><span>{negocio.owner.name}</span></span>
        </div> : <div className={estilos.metadados} aria-hidden="true" />}
      </div>
      <div className={estilos.controles}
        onBlur={(evento) => { if (!evento.currentTarget.contains(evento.relatedTarget)) setMenuAberto(false); }}
        onKeyDown={(evento) => { if (evento.key === "Escape" && menuAberto) { evento.preventDefault(); evento.stopPropagation(); setMenuAberto(false); botaoMenu.current?.focus(); } }}>
        {naVisaoGeral ? <>
          {negocio && !aberto ? <span className={estilos.situacao}>{negocio.status === "won" ? "Lead ganho" : "Lead perdido"}</span> : null}
          {aberto && pode.editar ? <>
            <button type="button" className={`${estilos.botao} ${estilos.secundario}`} disabled={ocupado} onClick={acoes.perder}><X size={16} strokeWidth={1.4} absoluteStrokeWidth aria-hidden="true" />{pipeline.lostLabel}</button>
            <button type="button" className={`${estilos.botao} ${estilos.primario}`} disabled={ocupado} onClick={acoes.ganhar}><Trophy size={16} strokeWidth={1.4} absoluteStrokeWidth aria-hidden="true" />{pipeline.wonLabel}</button>
          </> : null}
        </> : <>
          {negocio && !aberto ? <span className={estilos.situacao}>{negocio.status === "won" ? "Lead ganho" : "Lead perdido"}</span> : null}
          {editandoPerfil || !pode.editar ? null : <button type="button" className={`${estilos.botao} ${estilos.secundario} ${estilos.editar}`} disabled={!negocio || ocupado} aria-label={noPerfil ? "Editar perfil" : "Editar lead"} onClick={acoes.editar}><Pencil size={16} strokeWidth={1.4} absoluteStrokeWidth aria-hidden="true" /><span className={estilos.rotuloDoBotao}>Editar</span></button>}
        </>}
        {temMenu ? <div className={estilos.ancora}>
        <button ref={botaoMenu} type="button" className={estilos.botaoVidro} disabled={!negocio || ocupado} aria-label="Mais ações do lead" aria-haspopup="menu" aria-expanded={menuAberto} onClick={() => setMenuAberto((valor) => !valor)}><Ellipsis size={18} {...ICONE} /></button>
        {menuAberto && negocio ? <div className={estilos.menu} role="menu" aria-label="Ações do lead">
          {acoes.editarLead ? <button type="button" role="menuitem" className={estilos.menuItem} onClick={escolher(acoes.editarLead)}><Pencil size={16} {...ICONE} />Editar lead</button> : null}
          {aberto && pode.editar ? <button type="button" role="menuitem" className={estilos.menuItem} onClick={escolher(acoes.mover)}><ArrowRight size={16} {...ICONE} />Mover negócio</button> : null}
          {aberto && podeAtribuir && acoes.editarLead ? <button type="button" role="menuitem" className={estilos.menuItem} onClick={escolher(acoes.editarLead)}><UserRound size={16} {...ICONE} />Alterar responsável</button> : null}
          {reabrir ? <button type="button" role="menuitem" className={estilos.menuItem} onClick={escolher(reabrir)}><RotateCcw size={16} {...ICONE} />Reabrir negócio</button> : null}
          {acoes.duplicar ? <button type="button" role="menuitem" className={estilos.menuItem} onClick={escolher(acoes.duplicar)}><Plus size={16} {...ICONE} />Duplicar negócio</button> : null}
          {acoes.arquivar ? <>
            <span className={estilos.menuDivisor} role="separator" />
            <button type="button" role="menuitem" className={`${estilos.menuItem} ${estilos.menuPerigo}`} onClick={escolher(acoes.arquivar)}><Archive size={16} {...ICONE} />Arquivar negócio</button>
          </> : null}
        </div> : null}
        </div> : null}
        <FecharModal>{(fechar) => <button type="button" className={estilos.botaoVidro} disabled={bloqueioDeFechar} onClick={fechar} aria-label="Fechar"><X size={18} {...ICONE} /></button>}</FecharModal>
      </div>
    </header>
  );
}
