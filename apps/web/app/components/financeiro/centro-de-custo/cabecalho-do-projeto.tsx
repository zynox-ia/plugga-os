"use client";

import { rotulosDaSituacaoDoProjeto, type ProjetoDoCentro } from "@plugga/shared";
import { Building2, Calendar, ClipboardList, Ellipsis, Plus, SolarPanel, User, Wrench, X, Zap, type LucideIcon } from "lucide-react";

import { MenuDeAcoes, type ItemDoMenu } from "../../clientes/base/menu-de-acoes";
import { FecharModal } from "../../modal";
import estilos from "./cabecalho-do-projeto.module.css";
import { textoDoInicio } from "./detalhes-do-projeto";

const ICONE = { strokeWidth: 1.3, absoluteStrokeWidth: true, "aria-hidden": true } as const;
const EMPRESA: Readonly<Record<ProjetoDoCentro["empresa"], string>> = { plugga: "Plugga", waze: "Waze" };

/** O ícone do tipo do projeto (o tipo vem do contrato: "Energia solar", "Gestão de energia", "Operação e manutenção", "Projeto", "Interno"). */
export function iconeDoTipoDoProjeto(tipo: string): LucideIcon {
  const t = tipo.toLocaleLowerCase("pt-BR");
  if (t.includes("solar")) return SolarPanel;
  if (t.includes("energia")) return Zap;
  if (t.includes("manuten")) return Wrench;
  if (t.includes("interno")) return Building2;
  return ClipboardList;
}

/**
 * O topo da janela (Figma 06E): degradê com linhas, ícone, nome, dados do projeto e as ações. Sem o projeto (carregando ou com erro) mostra só o
 * título e o fechar, para a janela não abrir vazia.
 */
export function CabecalhoDoProjeto({ projeto, titulo, aoNovoLancamento, menu, containerDoMenu }: {
  projeto: ProjetoDoCentro | null;
  /** O que mostrar como título enquanto o projeto não chegou. */
  titulo: string;
  /** Sem a função, o botão não aparece (projeto inativo ou pessoa que não cria lançamentos). */
  aoNovoLancamento: (() => void) | null;
  menu: ItemDoMenu[];
  containerDoMenu: HTMLElement | null;
}) {
  const fechar = <FecharModal>{(f) => <button type="button" className={estilos.iconeDoBotao} aria-label="Fechar" onClick={f}><X size={20} {...ICONE} /></button>}</FecharModal>;
  const Icone = projeto ? iconeDoTipoDoProjeto(projeto.tipo) : null;
  const desde = projeto ? textoDoInicio(projeto.inicio) : null;
  // Um topo só, com os mesmos lugares antes e depois da leitura: o "Fechar" continua sendo o mesmo botão e guarda o foco.
  return <header className={projeto ? estilos.cabecalho : `${estilos.cabecalho} ${estilos.semDados}`}>
    <div className={estilos.linha}>
      {Icone ? <span className={estilos.icone} aria-hidden="true"><Icone size={22} {...ICONE} /></span> : null}
      <div className={estilos.nome}>
        {projeto && Icone ? <>
          <span className={estilos.tipoDoCelular}>{projeto.tipo}</span>
          <h2 title={projeto.nome}>{projeto.nome}</h2>
          <div className={estilos.dados}>
            <span className={estilos.tipoDeDesktop}><Icone size={14} {...ICONE} />{projeto.tipo}</span>
            <span><Building2 size={14} {...ICONE} />{EMPRESA[projeto.empresa]}</span>
            {projeto.responsavel ? <span title="Responsável"><User size={14} {...ICONE} />{projeto.responsavel.nome}</span> : null}
            {desde ? <span className={estilos.desde}><Calendar size={14} {...ICONE} />{desde}</span> : null}
            <span className={estilos.situacao}><i aria-hidden="true" />{rotulosDaSituacaoDoProjeto[projeto.situacao]}</span>
          </div>
        </> : <h2>{titulo}</h2>}
      </div>
      <div className={estilos.acoes}>
        {projeto && aoNovoLancamento ? <button type="button" className={estilos.novo} aria-label="Novo lançamento" onClick={aoNovoLancamento}><Plus size={16} strokeWidth={1.4} absoluteStrokeWidth aria-hidden="true" /><span className={estilos.rotuloDoNovo}>Novo lançamento</span></button> : null}
        <div className={estilos.icones}>
          {projeto && menu.length ? <MenuDeAcoes rotulo="Ações do projeto" itens={menu} container={containerDoMenu}
            gatilho={<button type="button" className={estilos.iconeDoBotao} aria-label="Mais ações do projeto" aria-haspopup="menu"><Ellipsis size={20} {...ICONE} /></button>} /> : null}
          {fechar}
        </div>
      </div>
    </div>
  </header>;
}

