"use client";

import { Banknote, CalendarDays, ChevronDown, ChevronUp, Clock3, Expand, MoreHorizontal, Sparkles, Trash2, Trees } from "lucide-react";
import type { CSSProperties } from "react";

import { novaChave } from "../../lib/pipelines";
import { Button } from "../ui/button";
import { IconPlus } from "../ui/icons";
import { Switch } from "../ui/selection";
import type { PropsDaSecao } from "./editor-de-pipeline";
import { SeletorDeCor } from "./seletor-de-cor";

function ErroDaLista({ texto }: { texto?: string }) {
  return texto ? (
    <p className="aviso aviso--erro" role="alert">
      {texto}
    </p>
  ) : null;
}

function BotaoAcaoLinha({
  rotulo,
  icone,
  aoClicar,
  desabilitado,
  perigo,
}: {
  rotulo: string;
  icone: "cima" | "baixo" | "lixeira";
  aoClicar: () => void;
  desabilitado?: boolean;
  perigo?: boolean;
}) {
  return (
    <Button
      variant={perigo ? "danger" : "secondary"}
      size="sm"
      iconOnly
      aria-label={rotulo}
      title={rotulo}
      disabled={desabilitado}
      onClick={aoClicar}
      className={perigo ? "botao-acao--perigo" : ""}
      icon={
        icone === "cima" ? (
          <ChevronUp size={14} />
        ) : icone === "baixo" ? (
          <ChevronDown size={14} />
        ) : (
          <Trash2 size={14} />
        )
      }
    />
  );
}

export function SecaoEtiquetas({ rascunho, aoAlterar, erros }: PropsDaSecao) {
  const etiquetas = rascunho.tags;
  const sugestoes = [{ nome: "Financiamento", icone: Banknote }, { nome: "Aguardando cliente", icone: Clock3 }, { nome: "Visita agendada", icone: CalendarDays }, { nome: "Ampliação de sistema", icone: Expand }, { nome: "Rural", icone: Trees }].filter(({ nome }) => !etiquetas.some((etiqueta) => etiqueta.name.toLocaleLowerCase("pt-BR") === nome.toLocaleLowerCase("pt-BR")));
  const alterar = (i: number, parcial: Partial<(typeof etiquetas)[number]>) =>
    aoAlterar({ tags: etiquetas.map((etiqueta, j) => (j === i ? { ...etiqueta, ...parcial } : etiqueta)) });

  return (
    <div className="secao-lista secao-lista--etiquetas">
      <ErroDaLista texto={erros.tags} />
      {etiquetas.length === 0 ? <p className="lista-vazia">Nenhuma etiqueta ainda. Ex.: Grupo A, Indicação, Urgente.</p> : null}
      <ul className="linhas-config">
        {etiquetas.map((etiqueta, i) => (
          <li key={etiqueta.chave} style={{ "--cor-etiqueta": etiqueta.color } as CSSProperties}>
            <span className="linha-etapa-nome">
              <SeletorDeCor valor={etiqueta.color} rotulo={`Cor da etiqueta ${etiqueta.name || i + 1}`} aoMudar={(color) => alterar(i, { color })} />
              <input aria-label={`Nome da etiqueta ${i + 1}`} value={etiqueta.name} maxLength={40} placeholder="Nome da etiqueta" onChange={(e) => alterar(i, { name: e.target.value })} />
            </span>
            <details className="menu-etiqueta">
              <summary aria-label={`Ações da etiqueta ${etiqueta.name || i + 1}`}><MoreHorizontal size={18} aria-hidden="true" /></summary>
              <span className="acoes-linha"><BotaoAcaoLinha rotulo={`Excluir etiqueta ${etiqueta.name || i + 1}`} icone="lixeira" perigo aoClicar={() => aoAlterar({ tags: etiquetas.filter((_, j) => j !== i) })} /></span>
            </details>
          </li>
        ))}
      </ul>
      {sugestoes.length > 0 ? <div className="config-adicao-rapida config-sugestoes"><p><Sparkles size={16} aria-hidden="true" /> Sugestões para este pipeline · toque para adicionar</p><div>{sugestoes.map(({ nome, icone: Icone }) => <Button key={nome} variant="secondary" size="sm" disabled={etiquetas.length >= 40} icon={<Icone size={15} />} onClick={() => aoAlterar({ tags: [...etiquetas, { chave: novaChave(), name: nome, color: "#0B7A57" }] })}>{nome}</Button>)}</div></div> : null}
    </div>
  );
}

export function SecaoMotivos({ rascunho, aoAlterar, erros }: PropsDaSecao) {
  const motivos = rascunho.lossReasons;
  const alterar = (i: number, parcial: Partial<(typeof motivos)[number]>) =>
    aoAlterar({ lossReasons: motivos.map((motivo, j) => (j === i ? { ...motivo, ...parcial } : motivo)) });

  return (
    <div className="secao-lista">
      <p className="dica">O vendedor escolhe um destes ao dar o negócio como perdido. Um motivo pode pedir a data para voltar a falar com o cliente.</p>
      <ErroDaLista texto={erros.lossReasons} />
      {motivos.length === 0 ? <p className="lista-vazia">Nenhum motivo de perda ainda.</p> : null}
      <ul className="linhas-config">
        {motivos.map((motivo, i) => (
          <li key={motivo.chave}>
            <input aria-label={`Motivo de perda ${i + 1}`} value={motivo.name} maxLength={80} placeholder="Motivo de perda" onChange={(e) => alterar(i, { name: e.target.value })} />
            <Switch
              label="Pede data para revisitar"
              checked={motivo.asksRevisitDate}
              onChange={(e) => alterar(i, { asksRevisitDate: e.target.checked })}
            />
            <span className="acoes-linha">
              <BotaoAcaoLinha rotulo={`Excluir motivo ${motivo.name || i + 1}`} icone="lixeira" perigo aoClicar={() => aoAlterar({ lossReasons: motivos.filter((_, j) => j !== i) })} />
            </span>
          </li>
        ))}
      </ul>
      <Button
        variant="secondary"
        icon={<IconPlus />}
        className="adicionar-linha-btn"
        onClick={() => aoAlterar({ lossReasons: [...motivos, { chave: novaChave(), name: "", asksRevisitDate: false }] })}
      >
        Novo motivo
      </Button>
    </div>
  );
}
