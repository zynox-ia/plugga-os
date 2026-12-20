"use client";

import type { PipelineFieldInput } from "@plugga/shared";
import { CalendarDays, ChevronDown, ChevronUp, CircleDollarSign, GripVertical, Hash, List, Pencil, ToggleLeft, Trash2, Type, User } from "lucide-react";
import { useState } from "react";
import { novaChave } from "../../lib/pipelines";
import { Modal } from "../modal";
import { Button } from "../ui/button";
import { TextField } from "../ui/fields";
import { SelectField } from "../ui/select-field";
import { Checkbox } from "../ui/selection";
import type { PropsDaSecao } from "./editor-de-pipeline";
import styles from "./campos-do-pipeline.module.css";

const TIPOS = [
  { value: "text", label: "Texto" }, { value: "number", label: "Número" },
  { value: "money", label: "Moeda (R$)" }, { value: "date", label: "Data" },
  { value: "select", label: "Seleção" }, { value: "boolean", label: "Sim ou não" },
  { value: "person", label: "Pessoa da equipe" },
];
const ICONES_TIPO = { text: Type, number: Hash, money: CircleDollarSign, date: CalendarDays, select: List, boolean: ToggleLeft, person: User };

export function SecaoCamposDoPipeline({ rascunho, aoAlterar, erros }: PropsDaSecao) {
  const [excluindo, setExcluindo] = useState<string | null>(null);
  const [editando, setEditando] = useState<Record<string, boolean>>({});
  const [pega, setPega] = useState<number | null>(null);
  const [arrastando, setArrastando] = useState<number | null>(null);
  const campos = rascunho.fields;
  const perfil = rascunho.processProfile;
  const camposVinculados = new Set(perfil ? Object.values(perfil.bindings).map((referencia) => referencia.fieldId) : []);
  const opcoesVinculadas = new Set(perfil ? Object.values(perfil.bindings.installationType.options) : []);
  const alvo = campos.find((campo) => campo.chave === excluindo);
  const alterar = (indice: number, parcial: Partial<PipelineFieldInput>) => aoAlterar({ fields: campos.map((campo, i) => i === indice ? { ...campo, ...parcial } : campo) });
  function remover(chave: string) {
    const campo = campos.find((item) => item.chave === chave)!;
    aoAlterar({ fields: campos.filter((item) => item.chave !== chave), confirmedFieldRemovals: campo.id && campo.valueCount ? [...(rascunho.confirmedFieldRemovals ?? []), campo.id] : rascunho.confirmedFieldRemovals });
    setExcluindo(null);
  }
  function mover(indice: number, destino: number) {
    const copia = [...campos];
    const [campo] = copia.splice(indice, 1);
    copia.splice(destino, 0, campo!);
    aoAlterar({ fields: copia });
  }
  return <div className={styles.lista}>
    {erros.fields ? <p className="aviso aviso--erro" role="alert">{erros.fields}</p> : null}
    {!campos.length ? <p className={styles.nota}>Nenhum campo configurado. Use “Adicionar campo” para começar.</p> : null}
    {campos.length ? <div className={styles.camposAgrupados}>
    {campos.map((campo, indice) => {
      const vinculado = !!campo.id && camposVinculados.has(campo.id);
      const aberto = editando[campo.chave] ?? !campo.id;
      const IconeTipo = ICONES_TIPO[campo.type];
      const tipoNome = TIPOS.find((tipo) => tipo.value === campo.type)?.label ?? campo.type;
      return <section className={styles.campo} key={campo.chave} aria-label={`Campo ${indice + 1}: ${campo.name || "sem nome"}`}
        draggable={pega === indice}
        onDragStart={(e) => { setArrastando(indice); e.dataTransfer.effectAllowed = "move"; }}
        onDragOver={(e) => { if (arrastando !== null) e.preventDefault(); }}
        onDrop={(e) => { e.preventDefault(); if (arrastando !== null && arrastando !== indice) mover(arrastando, indice); setArrastando(null); setPega(null); }}
        onDragEnd={() => { setArrastando(null); setPega(null); }}>
      <div className={styles.topo}>
        <span className={styles.alca} aria-hidden="true" title="Arraste para reordenar" onPointerDown={() => setPega(indice)} onPointerUp={() => setPega(null)}><GripVertical size={16} /></span>
        <span className={styles.tipoIcone} aria-hidden="true"><IconeTipo size={18} /></span>
        <div className={styles.identidade}><h3>{campo.name || "Novo campo"}</h3><span>{tipoNome}{campo.type === "select" ? ` · ${(campo.options ?? []).length} opções` : ""}</span></div>
        <div className={styles.visibilidade}>
          <button type="button" aria-pressed={campo.showOnCard} onClick={() => alterar(indice, { showOnCard: !campo.showOnCard })}>Quadro</button>
          <button type="button" aria-pressed={campo.showInList} onClick={() => alterar(indice, { showInList: !campo.showInList })}>Lista</button>
        </div>
        <div className={styles.acoes}>
        <Button variant="secondary" size="sm" iconOnly icon={<Pencil size={14} />} aria-label={`Editar campo ${campo.name || indice + 1}`} aria-expanded={aberto} onClick={() => setEditando((anteriores) => ({ ...anteriores, [campo.chave]: !aberto }))} />
        <Button variant="secondary" size="sm" iconOnly icon={<ChevronUp size={14} />} aria-label={`Subir campo ${campo.name || indice + 1}`} disabled={indice === 0} onClick={() => mover(indice, indice - 1)} />
        <Button variant="secondary" size="sm" iconOnly icon={<ChevronDown size={14} />} aria-label={`Descer campo ${campo.name || indice + 1}`} disabled={indice === campos.length - 1} onClick={() => mover(indice, indice + 1)} />
        <Button variant="danger" size="sm" iconOnly icon={<Trash2 size={14} />} aria-label={`Excluir campo ${campo.name || indice + 1}`} disabled={vinculado} onClick={() => campo.valueCount ? setExcluindo(campo.chave) : remover(campo.chave)} />
      </div></div>
      {aberto ? <>
      <div className={styles.grade}>
        <TextField label="Nome do campo" required maxLength={80} value={campo.name} onChange={(e) => alterar(indice, { name: e.target.value })} />
        <SelectField label="Tipo do campo" options={TIPOS} value={campo.type} disabled={vinculado || !!campo.valueCount} hint={vinculado ? "Usado na ficha Solar. O campo e seu tipo são preservados." : campo.valueCount ? "O tipo é preservado porque há negócios com este campo preenchido." : undefined} onChange={(type) => alterar(indice, { type: type as PipelineFieldInput["type"], options: type === "select" ? [{ name: "" }] : [] })} />
      </div>
      {campo.type === "select" ? <div className={styles.opcoes}>
        {(campo.options ?? []).map((opcao, i) => <div className={styles.opcao} key={opcao.id ?? i}>
          <TextField label={`Opção ${i + 1}`} value={opcao.name} required maxLength={80} onChange={(e) => alterar(indice, { options: campo.options!.map((item, j) => i === j ? { ...item, name: e.target.value } : item) })} />
          <Button variant="secondary" size="sm" iconOnly icon={<Trash2 size={14} />} aria-label={`Remover opção ${opcao.name || i + 1}`} disabled={campo.options!.length <= 1 || (campo.id === perfil?.bindings.installationType.fieldId && !!opcao.id && opcoesVinculadas.has(opcao.id))} onClick={() => alterar(indice, { options: campo.options!.filter((_, j) => i !== j) })} />
        </div>)}
        <Button variant="secondary" size="sm" disabled={(campo.options?.length ?? 0) >= 60} onClick={() => alterar(indice, { options: [...(campo.options ?? []), { name: "" }] })}>Adicionar opção</Button>
      </div> : null}
      <div className={styles.grade}>
        <Checkbox label="Mostrar no cartão do Kanban" checked={campo.showOnCard} onChange={(e) => alterar(indice, { showOnCard: e.target.checked })} />
        <Checkbox label="Mostrar na lista de negócios" checked={campo.showInList} onChange={(e) => alterar(indice, { showInList: e.target.checked })} />
      </div>
      </> : null}
    </section>;
    })}
    </div> : null}
    <div className="config-adicao-rapida">
      <p>Adicionar rápido · escolha o tipo e dê um nome</p>
      <div>{TIPOS.map((tipo) => {
        const IconeTipo = ICONES_TIPO[tipo.value as PipelineFieldInput["type"]];
        return <Button key={tipo.value} variant="secondary" size="sm" icon={<IconeTipo size={15} />} disabled={campos.length >= 40} onClick={() => aoAlterar({ fields: [...campos, { chave: novaChave(), name: "", type: tipo.value as PipelineFieldInput["type"], options: tipo.value === "select" ? [{ name: "" }] : [], showOnCard: false, showInList: false }] })}>{tipo.value === "money" ? "Moeda" : tipo.value === "person" ? "Pessoa" : tipo.label}</Button>;
      })}</div>
    </div>
    {alvo ? <Modal rotulo="Excluir campo preenchido?" aoFechar={() => setExcluindo(null)}><div className={styles.confirmacao}>
      <h2>Excluir “{alvo.name}”?</h2><p>Este campo está preenchido em {alvo.valueCount} {alvo.valueCount === 1 ? "negócio" : "negócios"}. Ao salvar o pipeline, os valores serão removidos. O histórico anterior será preservado.</p>
      <div className={styles.acoes}><Button variant="secondary" autoFocus onClick={() => setExcluindo(null)}>Cancelar</Button><Button variant="danger" onClick={() => remover(alvo.chave)}>Excluir campo e valores</Button></div>
    </div></Modal> : null}
  </div>;
}
