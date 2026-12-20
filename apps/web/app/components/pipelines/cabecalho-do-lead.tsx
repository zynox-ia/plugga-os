"use client";

import type { Deal, DealDetail, Pipeline } from "@plugga/shared";
import { Archive, ArrowRight, Building2, Ellipsis, MapPin, Pencil, Plus, Trophy, UserRound, X } from "lucide-react";
import { useRef, useState } from "react";
import { ROTULO_ORIGEM } from "../../lib/clientes";
import { negocioConvertido } from "../../lib/negocios";
import { FecharModal } from "../modal";
import estilos from "./casca-do-lead.module.css";

const ICONE = { strokeWidth: 1.3, absoluteStrokeWidth: true, "aria-hidden": true } as const;
const PRIORIDADES = [{ valor: null, rotulo: "Sem prioridade" }, { valor: "urgente", rotulo: "Urgente" }, { valor: "medio", rotulo: "Médio" }, { valor: "normal", rotulo: "Normal" }] as const;

export type AcoesDoCabecalho = {
  /** "Editar" do cabeçalho: edita o perfil na aba Perfil e o lead (modal Editar lead) nas demais. */
  editar: () => void;
  editarLead?: () => void;
  ganhar: () => void;
  perder: () => void;
  mover: () => void;
  converter?: () => void;
  duplicar?: () => void;
  arquivar?: () => void;
  convertendo: boolean;
  prioridade: (valor: Deal["priority"]) => void;
};

/**
 * Cabeçalho da ficha (Figma 207:48035). Na Visão geral os controles são Perdido · Ganho · Mais ações · Fechar;
 * nas demais abas, Editar · Mais ações · Fechar. O menu Mais ações é o 319:285915.
 */
export function CabecalhoDoLead({ negocio, pipeline, naVisaoGeral, noPerfil, editandoPerfil, ocupado, alterado, bloqueioDeFechar, podeAtribuir, acoes }: {
  negocio: DealDetail | null;
  pipeline: Pipeline;
  naVisaoGeral: boolean;
  noPerfil: boolean;
  editandoPerfil: boolean;
  ocupado: boolean;
  alterado: boolean;
  bloqueioDeFechar: boolean;
  podeAtribuir: boolean;
  acoes: AcoesDoCabecalho;
}) {
  const [menuAberto, setMenuAberto] = useState(false);
  const botaoMenu = useRef<HTMLButtonElement>(null);
  const origem = negocio?.lead.origin;
  const origemFormatada = origem ? ROTULO_ORIGEM[origem as keyof typeof ROTULO_ORIGEM] ?? origem : "Origem não informada";
  const aberto = negocio?.status === "open";
  const escolher = (acao: () => void) => () => { setMenuAberto(false); acao(); };

  return (
    <header className={estilos.cabecalho}>
      <div className={estilos.iconeLead} aria-hidden="true">{negocio?.lead.personType === "pf" ? <UserRound size={22} {...ICONE} /> : <Building2 size={22} {...ICONE} />}</div>
      <div className={estilos.titulo}>
        <h2>{negocio?.lead.name ?? "Carregando lead…"}</h2>
        {negocio ? <div className={estilos.metadados}>
          <span className={estilos.origem}>{origemFormatada}</span><span className={estilos.separador} aria-hidden="true">·</span>
          <span><MapPin size={14} {...ICONE} />{[negocio.lead.city, negocio.lead.state].filter(Boolean).join(" / ") || "Localidade não informada"}</span>
          <span className={estilos.separador} aria-hidden="true">·</span>
          <span className={estilos.responsavel}><span className={estilos.avatarMini} aria-hidden="true"><UserRound size={12} {...ICONE} /></span><span>{negocio.owner.name}</span></span>
        </div> : null}
      </div>
      <div className={estilos.controles}
        onBlur={(evento) => { if (!evento.currentTarget.contains(evento.relatedTarget)) setMenuAberto(false); }}
        onKeyDown={(evento) => { if (evento.key === "Escape" && menuAberto) { evento.preventDefault(); evento.stopPropagation(); setMenuAberto(false); botaoMenu.current?.focus(); } }}>
        {naVisaoGeral ? <>
          {negocio && !aberto ? <span className={estilos.situacao}>{negocio.status === "won" ? "Lead ganho" : "Lead perdido"}</span> : null}
          {aberto ? <>
            <button type="button" className={`${estilos.botao} ${estilos.secundario}`} disabled={ocupado} onClick={acoes.perder}><X size={16} strokeWidth={1.4} absoluteStrokeWidth aria-hidden="true" />{pipeline.lostLabel}</button>
            <button type="button" className={`${estilos.botao} ${estilos.primario}`} disabled={ocupado} onClick={acoes.ganhar}><Trophy size={16} strokeWidth={1.4} absoluteStrokeWidth aria-hidden="true" />{pipeline.wonLabel}</button>
          </> : null}
        </> : <>
          {negocio && !aberto ? <span className={estilos.situacao}>{negocio.status === "won" ? "Lead ganho" : "Lead perdido"}</span> : null}
          {editandoPerfil ? null : <button type="button" className={`${estilos.botao} ${estilos.secundario} ${estilos.editar}`} disabled={!negocio || ocupado} aria-label={noPerfil ? "Editar perfil" : "Editar lead"} onClick={acoes.editar}><Pencil size={16} strokeWidth={1.4} absoluteStrokeWidth aria-hidden="true" /><span className={estilos.rotuloDoBotao}>Editar</span></button>}
        </>}
        <div className={estilos.ancora}>
        <button ref={botaoMenu} type="button" className={estilos.botaoVidro} disabled={!negocio || ocupado} aria-label="Mais ações do lead" aria-haspopup="menu" aria-expanded={menuAberto} onClick={() => setMenuAberto((valor) => !valor)}><Ellipsis size={18} {...ICONE} /></button>
        {menuAberto && negocio ? <div className={estilos.menu} role="menu" aria-label="Ações do lead">
          {acoes.editarLead ? <button type="button" role="menuitem" className={estilos.menuItem} onClick={escolher(acoes.editarLead)}><Pencil size={16} {...ICONE} />Editar lead</button> : null}
          {aberto ? <button type="button" role="menuitem" className={estilos.menuItem} onClick={escolher(acoes.mover)}><ArrowRight size={16} {...ICONE} />Mover negócio</button> : null}
          {aberto && podeAtribuir && acoes.editarLead ? <button type="button" role="menuitem" className={estilos.menuItem} onClick={escolher(acoes.editarLead)}><UserRound size={16} {...ICONE} />Alterar responsável</button> : null}
          {aberto && !negocioConvertido(negocio) && acoes.converter ? <button type="button" role="menuitem" className={estilos.menuItem} disabled={acoes.convertendo} onClick={escolher(acoes.converter)}><UserRound size={16} {...ICONE} />Converter em cliente</button> : null}
          <button type="button" role="menuitem" className={estilos.menuItem} disabled={!acoes.duplicar} onClick={acoes.duplicar ? escolher(acoes.duplicar) : undefined}><Plus size={16} {...ICONE} />Duplicar negócio</button>
          <span className={estilos.menuDivisor} role="separator" />
          <button type="button" role="menuitem" className={`${estilos.menuItem} ${estilos.menuPerigo}`} disabled={!acoes.arquivar} onClick={acoes.arquivar ? escolher(acoes.arquivar) : undefined}><Archive size={16} {...ICONE} />Arquivar negócio</button>
          <span className={estilos.menuDivisor} role="separator" />
          <span className={estilos.menuTitulo}>Prioridade</span>
          {PRIORIDADES.map((opcao) => <button key={opcao.rotulo} type="button" role="menuitemradio" aria-checked={negocio.priority === opcao.valor} className={estilos.menuItem} disabled={alterado} onClick={escolher(() => acoes.prioridade(opcao.valor))}><span className={estilos.pontoPrioridade} data-p={opcao.valor ?? "nenhuma"} aria-hidden="true" />{opcao.rotulo}</button>)}
        </div> : null}
        </div>
        <FecharModal>{(fechar) => <button type="button" className={estilos.botaoVidro} disabled={bloqueioDeFechar} onClick={fechar} aria-label="Fechar"><X size={18} {...ICONE} /></button>}</FecharModal>
      </div>
    </header>
  );
}
