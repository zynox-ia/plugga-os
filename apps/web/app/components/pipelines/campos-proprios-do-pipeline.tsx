"use client";

import type { PipelineFieldInput } from "@plugga/shared";
import { ArrowDown, ArrowUp, CalendarDays, CircleAlert, CircleDollarSign, Ellipsis, GripVertical, Hash, Kanban, List, Plus, ToggleLeft, Trash2, Type, User, type LucideIcon } from "lucide-react";
import { useId, useRef, useState } from "react";

import { novaChave, type Rascunho } from "../../lib/pipelines";
import { PopupDeConfirmacao } from "../ui/popup-de-confirmacao";
import { Popover, PopoverContent, PopoverTrigger } from "../ui/shadcn/popover";
import type { PropsDaSecao } from "./editor-de-pipeline";
import estilos from "./campos-proprios-do-pipeline.module.css";

type Campo = Rascunho["fields"][number];
type TipoDeCampo = PipelineFieldInput["type"];

const MAXIMO_DE_CAMPOS = 40;
const TIPOS: { tipo: TipoDeCampo; nome: string; rapido: string; icone: LucideIcon }[] = [
  { tipo: "text", nome: "Texto", rapido: "Texto", icone: Type },
  { tipo: "number", nome: "Número", rapido: "Número", icone: Hash },
  { tipo: "money", nome: "Moeda (R$)", rapido: "Moeda", icone: CircleDollarSign },
  { tipo: "date", nome: "Data", rapido: "Data", icone: CalendarDays },
  { tipo: "select", nome: "Seleção", rapido: "Seleção", icone: List },
  { tipo: "boolean", nome: "Sim ou não", rapido: "Sim ou não", icone: ToggleLeft },
  { tipo: "person", nome: "Pessoa da equipe", rapido: "Pessoa", icone: User },
];
const doTipo = (tipo: TipoDeCampo) => TIPOS.find((item) => item.tipo === tipo) ?? TIPOS[0]!;
const preenchido = (n: number) => (n === 1 ? "Preenchido em 1 negócio" : `Preenchido em ${n} negócios`);

/**
 * Aba Campos do modal Configurar pipelines (Figma 02D · Campos, desktop 271:378405, mobile 271:378555).
 * Clicar no campo abre a edição (nome, tipo e opções); a edição aberta não tem desenho próprio no
 * Figma e usa o Plugga/Campo (46:309).
 */
export function CamposPropriosDoPipeline({ rascunho, aoAlterar, erros }: PropsDaSecao) {
  const campos = rascunho.fields;
  const [excluindo, setExcluindo] = useState<string | null>(null);
  const [editando, setEditando] = useState<Record<string, boolean>>({});
  const [pega, setPega] = useState<number | null>(null);
  const [origem, setOrigem] = useState<number | null>(null);
  const [alvo, setAlvo] = useState<number | null>(null);
  const lista = useRef<HTMLDivElement>(null);

  const perfil = rascunho.processProfile;
  const camposVinculados = new Set(perfil ? Object.values(perfil.bindings).map((referencia) => referencia.fieldId) : []);
  const opcoesVinculadas = new Set(perfil ? Object.values(perfil.bindings.installationType.options) : []);
  const emExclusao = campos.find((campo) => campo.chave === excluindo);

  const alterar = (i: number, parcial: Partial<PipelineFieldInput>) => aoAlterar({ fields: campos.map((campo, j) => (j === i ? { ...campo, ...parcial } : campo)) });
  const adicionar = (tipo: TipoDeCampo) => aoAlterar({ fields: [...campos, { chave: novaChave(), name: "", type: tipo, options: tipo === "select" ? [{ name: "" }] : [], showOnCard: false, showInList: false }] });
  function mover(de: number, para: number) {
    const copia = [...campos];
    const [campo] = copia.splice(de, 1);
    copia.splice(para, 0, campo!);
    aoAlterar({ fields: copia });
  }
  function remover(chave: string) {
    const campo = campos.find((item) => item.chave === chave)!;
    aoAlterar({
      fields: campos.filter((item) => item.chave !== chave),
      confirmedFieldRemovals: campo.id && campo.valueCount ? [...(rascunho.confirmedFieldRemovals ?? []), campo.id] : rascunho.confirmedFieldRemovals,
    });
    setExcluindo(null);
  }
  const soltar = () => { setOrigem(null); setAlvo(null); setPega(null); };
  const cheio = campos.length >= MAXIMO_DE_CAMPOS;

  return (
    <div className={estilos.secao}>
      <div className={estilos.resumo}>
        <div className={estilos.resumoTexto}>
          <strong>{campos.length === 1 ? "1 campo próprio" : `${campos.length} campos próprios`}</strong>
          <span>Aparecem na ficha do negócio nesta ordem</span>
        </div>
        <button type="button" className={estilos.adicionar} disabled={cheio} onClick={() => adicionar("text")}>
          <Plus size={16} strokeWidth={1.4} absoluteStrokeWidth aria-hidden="true" />
          Adicionar campo
        </button>
      </div>

      {erros.fields ? (
        <p className={estilos.erro} role="alert"><CircleAlert size={16} strokeWidth={1.3} absoluteStrokeWidth aria-hidden="true" /> {erros.fields}</p>
      ) : null}

      {campos.length > 0 ? (
        <div ref={lista} className={estilos.lista}>
          {campos.map((campo, i) => {
            const nome = campo.name.trim() || `${i + 1}`;
            const tipo = doTipo(campo.type);
            const vinculado = !!campo.id && camposVinculados.has(campo.id);
            const aberto = editando[campo.chave] ?? !campo.id;
            return (
              <section
                key={campo.chave}
                className={estilos.campo}
                aria-label={`Campo ${i + 1}: ${campo.name || "sem nome"}`}
                data-arrastando={origem === i || undefined}
                data-alvo={(alvo === i && origem !== null && origem !== i) || undefined}
                draggable={pega === i}
                onDragStart={(e) => { setOrigem(i); e.dataTransfer.effectAllowed = "move"; }}
                onDragOver={(e) => { if (origem === null) return; e.preventDefault(); setAlvo(i); }}
                onDrop={(e) => { e.preventDefault(); if (origem !== null && origem !== i) mover(origem, i); soltar(); }}
                onDragEnd={soltar}
              >
                <div className={estilos.linha}>
                  <span className={estilos.alca} title="Arraste para reordenar" aria-hidden="true" onPointerDown={() => setPega(i)} onPointerUp={() => setPega(null)}>
                    <GripVertical size={16} strokeWidth={1.3} absoluteStrokeWidth />
                  </span>
                  <span className={estilos.tipoIcone} aria-hidden="true"><tipo.icone size={18} strokeWidth={1.3} absoluteStrokeWidth /></span>
                  <button
                    type="button"
                    className={estilos.identidade}
                    aria-label={`Editar campo ${nome}`}
                    aria-expanded={aberto}
                    onClick={() => setEditando((anteriores) => ({ ...anteriores, [campo.chave]: !aberto }))}
                  >
                    <strong>{campo.name || "Novo campo"}</strong>
                    <span>{tipo.nome}{campo.type === "select" ? ` · ${(campo.options ?? []).length === 1 ? "1 opção" : `${(campo.options ?? []).length} opções`}` : ""}</span>
                  </button>
                  <div className={estilos.visibilidade}>
                    <button type="button" className={estilos.chip} aria-pressed={campo.showOnCard} onClick={() => alterar(i, { showOnCard: !campo.showOnCard })}>
                      <Kanban size={14} strokeWidth={1.3} absoluteStrokeWidth aria-hidden="true" />Quadro
                    </button>
                    <button type="button" className={estilos.chip} aria-pressed={campo.showInList} onClick={() => alterar(i, { showInList: !campo.showInList })}>
                      <List size={14} strokeWidth={1.3} absoluteStrokeWidth aria-hidden="true" />Lista
                    </button>
                  </div>
                  <MaisAcoes
                    nome={nome}
                    primeiro={i === 0}
                    ultimo={i === campos.length - 1}
                    vinculado={vinculado}
                    container={() => lista.current?.closest("dialog") ?? null}
                    aoSubir={() => mover(i, i - 1)}
                    aoDescer={() => mover(i, i + 1)}
                    aoExcluir={() => (campo.valueCount ? setExcluindo(campo.chave) : remover(campo.chave))}
                  />
                </div>
                {aberto ? (
                  <EdicaoDoCampo
                    campo={campo}
                    vinculado={vinculado}
                    opcoesVinculadas={campo.id === perfil?.bindings.installationType.fieldId ? opcoesVinculadas : new Set()}
                    aoAlterar={(parcial) => alterar(i, parcial)}
                  />
                ) : null}
              </section>
            );
          })}
        </div>
      ) : null}

      <section className={estilos.rapido} aria-label="Adicionar rápido">
        <p className={estilos.rapidoTopo}><strong>Adicionar rápido</strong><span>· escolha o tipo e dê um nome</span></p>
        <div className={estilos.rapidoTipos}>
          {TIPOS.map(({ tipo, rapido, icone: Icone }) => (
            <button key={tipo} type="button" className={estilos.tipoRapido} disabled={cheio} onClick={() => adicionar(tipo)}>
              <span className={estilos.tipoRapidoIcone} aria-hidden="true"><Icone size={14} strokeWidth={1.3} absoluteStrokeWidth /></span>
              <span>{rapido}</span>
            </button>
          ))}
        </div>
      </section>

      {emExclusao ? (
        <PopupDeConfirmacao
          titulo="Excluir campo preenchido?"
          mensagem={`Ao salvar o pipeline, os valores deste campo saem dos negócios. O histórico anterior é preservado.`}
          item={emExclusao.name || "Campo sem nome"}
          detalheDoItem={preenchido(emExclusao.valueCount ?? 0)}
          tom="perigo"
          rotuloDoVoltar="Cancelar"
          rotuloDaAcao="Excluir campo e valores"
          aoConfirmar={() => remover(emExclusao.chave)}
          aoVoltar={() => setExcluindo(null)}
        />
      ) : null}
    </div>
  );
}

function EdicaoDoCampo({ campo, vinculado, opcoesVinculadas, aoAlterar }: {
  campo: Campo;
  vinculado: boolean;
  opcoesVinculadas: Set<string>;
  aoAlterar: (parcial: Partial<PipelineFieldInput>) => void;
}) {
  const id = useId();
  const tipoTravado = vinculado || !!campo.valueCount;
  const opcoes = campo.options ?? [];
  return (
    <div className={estilos.edicao}>
      <div className={estilos.edicaoGrade}>
        <div className={estilos.campoDs}>
          <label htmlFor={`${id}-nome`}>Nome do campo<span className={estilos.somenteLeitor}> (obrigatório)</span></label>
          <input id={`${id}-nome`} className={estilos.caixa} required maxLength={80} value={campo.name} placeholder="Ex.: Potência do sistema" onChange={(e) => aoAlterar({ name: e.target.value })} />
        </div>
        <div className={estilos.campoDs}>
          <label htmlFor={`${id}-tipo`}>Tipo do campo</label>
          <select
            id={`${id}-tipo`}
            className={`${estilos.caixa} ${estilos.selecao}`}
            value={campo.type}
            disabled={tipoTravado}
            onChange={(e) => {
              const tipo = e.target.value as TipoDeCampo;
              aoAlterar({ type: tipo, options: tipo === "select" ? [{ name: "" }] : [] });
            }}
          >
            {TIPOS.map(({ tipo, nome }) => <option key={tipo} value={tipo}>{nome}</option>)}
          </select>
          {tipoTravado ? (
            <span className={estilos.aviso}>{vinculado ? "Usado na ficha Solar: o tipo é preservado." : "Há negócios com este campo preenchido: o tipo é preservado."}</span>
          ) : null}
        </div>
      </div>
      {campo.type === "select" ? (
        <div className={estilos.opcoes}>
          {opcoes.map((opcao, i) => (
            <div key={opcao.id ?? i} className={estilos.opcao}>
              <div className={estilos.campoDs}>
                <label htmlFor={`${id}-opcao-${i}`}>Opção {i + 1}<span className={estilos.somenteLeitor}> (obrigatório)</span></label>
                <input
                  id={`${id}-opcao-${i}`}
                  className={estilos.caixa}
                  required
                  maxLength={80}
                  value={opcao.name}
                  onChange={(e) => aoAlterar({ options: opcoes.map((item, j) => (j === i ? { ...item, name: e.target.value } : item)) })}
                />
              </div>
              <button
                type="button"
                className={estilos.removerOpcao}
                aria-label={`Remover opção ${opcao.name || i + 1}`}
                disabled={opcoes.length <= 1 || (!!opcao.id && opcoesVinculadas.has(opcao.id))}
                onClick={() => aoAlterar({ options: opcoes.filter((_, j) => j !== i) })}
              >
                <Trash2 size={16} strokeWidth={1.3} absoluteStrokeWidth aria-hidden="true" />
              </button>
            </div>
          ))}
          <button type="button" className={estilos.adicionarOpcao} disabled={opcoes.length >= 60} onClick={() => aoAlterar({ options: [...opcoes, { name: "" }] })}>
            <Plus size={14} strokeWidth={1.3} absoluteStrokeWidth aria-hidden="true" />
            Adicionar opção
          </button>
        </div>
      ) : null}
    </div>
  );
}

/** Plugga/Menu de ações (343:276920): ordem e exclusão do campo. */
function MaisAcoes({ nome, primeiro, ultimo, vinculado, container, aoSubir, aoDescer, aoExcluir }: {
  nome: string;
  primeiro: boolean;
  ultimo: boolean;
  vinculado: boolean;
  container: () => HTMLElement | null;
  aoSubir: () => void;
  aoDescer: () => void;
  aoExcluir: () => void;
}) {
  const [aberto, setAberto] = useState(false);
  const escolher = (acao: () => void) => () => { setAberto(false); acao(); };
  return (
    <Popover open={aberto} onOpenChange={setAberto}>
      <PopoverTrigger asChild>
        <button type="button" className={estilos.maisAcoes} aria-label={`Ações do campo ${nome}`}>
          <Ellipsis size={14} strokeWidth={1.3} absoluteStrokeWidth aria-hidden="true" />
        </button>
      </PopoverTrigger>
      {aberto ? (
        <PopoverContent container={container()} align="end" sideOffset={6} className={estilos.menu} aria-label={`Ações do campo ${nome}`}>
          <button type="button" className={estilos.menuItem} disabled={primeiro} aria-label={`Subir campo ${nome}`} onClick={escolher(aoSubir)}>
            <ArrowUp size={18} strokeWidth={1.3} absoluteStrokeWidth aria-hidden="true" /> Subir
          </button>
          <button type="button" className={estilos.menuItem} disabled={ultimo} aria-label={`Descer campo ${nome}`} onClick={escolher(aoDescer)}>
            <ArrowDown size={18} strokeWidth={1.3} absoluteStrokeWidth aria-hidden="true" /> Descer
          </button>
          <span className={estilos.menuDivisor} role="separator" />
          <button type="button" className={`${estilos.menuItem} ${estilos.menuPerigo}`} disabled={vinculado} aria-label={`Excluir campo ${nome}`} onClick={escolher(aoExcluir)}>
            <Trash2 size={18} strokeWidth={1.3} absoluteStrokeWidth aria-hidden="true" /> Excluir
          </button>
        </PopoverContent>
      ) : null}
    </Popover>
  );
}
