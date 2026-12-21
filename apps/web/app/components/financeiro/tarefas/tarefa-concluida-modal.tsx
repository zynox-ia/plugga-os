"use client";

import * as PopoverPrimitive from "@radix-ui/react-popover";
import type { EvidenciaDeTarefa, OcorrenciaDeTarefa } from "@plugga/shared";
import { Check, ListTodo, MessageSquare, Paperclip, X } from "lucide-react";
import { useState } from "react";

import { horaDaPessoa } from "../../../lib/fuso";
import { urlDaEvidencia } from "../../../lib/tarefas";
import { diaDaConclusao, quemConcluiu, resumoDaTarefa, SELO_DA_SITUACAO } from "../../../lib/tarefas-do-financeiro";
import { estilosDoModal as m } from "../../clientes/base/modal-padrao";
import { FecharModal } from "../../modal";
import { FaixaDaJanela, JanelaDeTarefa, LinhaDeDados, ListaDeDados } from "./janela-de-tarefa";
import estilos from "./tarefa-concluida-modal.module.css";

const abrir = (e: EvidenciaDeTarefa) => ({ href: urlDaEvidencia(e.url), target: "_blank", rel: "noopener noreferrer" }) as const;

/** O clipe com a quantidade: uma evidência abre direto em outra aba; várias abrem uma lista, cada uma em outra aba. */
function Anexos({ evidencias }: { evidencias: readonly EvidenciaDeTarefa[] }) {
  const [dialogo, setDialogo] = useState<HTMLElement | null>(null);
  if (evidencias.length === 0) return <span />;
  const conteudo = <><Paperclip size={18} strokeWidth={1.4} absoluteStrokeWidth aria-hidden="true" /><span>{evidencias.length}</span></>;
  if (evidencias.length === 1) {
    const [unica] = evidencias as [EvidenciaDeTarefa];
    return <a className={estilos.anexos} {...abrir(unica)} aria-label={`Abrir a evidência ${unica.nome}, em outra aba`}>{conteudo}</a>;
  }
  return <div ref={(elemento) => setDialogo(elemento?.closest("dialog") ?? null)} className={estilos.anexosGrupo}>
    <PopoverPrimitive.Root>
      <PopoverPrimitive.Trigger asChild>
        <button type="button" className={estilos.anexos} aria-label={`${evidencias.length} evidências`} aria-haspopup="dialog">{conteudo}</button>
      </PopoverPrimitive.Trigger>
      <PopoverPrimitive.Portal container={dialogo}>
        <PopoverPrimitive.Content className={estilos.painel} align="start" side="top" sideOffset={8} collisionPadding={8} aria-label="Evidências da tarefa">
          <ul>{evidencias.map((e) => <li key={e.id}><a {...abrir(e)}><Paperclip size={16} strokeWidth={1.3} absoluteStrokeWidth aria-hidden="true" /><span>{e.nome}</span></a></li>)}</ul>
        </PopoverPrimitive.Content>
      </PopoverPrimitive.Portal>
    </PopoverPrimitive.Root>
  </div>;
}

/**
 * Tarefa concluída (Figma 01K, desktop 395:330775 e celular 395:332773): a hora da conclusão, quem concluiu, o resultado, o
 * checklist com o que foi feito e o clipe com as evidências.
 */
export function TarefaConcluidaModal({ ocorrencia: o, aoFechar }: { ocorrencia: OcorrenciaDeTarefa; aoFechar: () => void }) {
  const c = o.conclusao;
  if (!c) return null;
  const quem = quemConcluiu(c);
  return <JanelaDeTarefa titulo={o.titulo} subtitulo={resumoDaTarefa(o)} icone={ListTodo} largura={640} selo={SELO_DA_SITUACAO.concluida} aoFechar={aoFechar}
    corpo={<>
      <FaixaDaJanela rotulo="Concluída às" destaque={horaDaPessoa(c.em)} lado={<>{quem ? <strong>{quem}</strong> : null}<small>{diaDaConclusao(c.em)}</small></>} />
      {c.resultado || c.checklist.length ? <ListaDeDados>
        {c.resultado ? <LinhaDeDados icone={MessageSquare} rotulo="Resultado" normal>{c.resultado}</LinhaDeDados> : null}
        {c.checklist.length ? <LinhaDeDados icone={ListTodo} rotulo="Checklist" normal>
          <ul className={estilos.itens}>{c.checklist.map((item, i) => <li key={i} className={estilos.item} data-feito={item.feito ? "true" : "false"}>
            {item.feito ? <Check size={14} strokeWidth={1.3} absoluteStrokeWidth aria-hidden="true" /> : <X size={14} strokeWidth={1.3} absoluteStrokeWidth aria-hidden="true" />}
            <span><span className="sr-only">{item.feito ? "Feito: " : "Não marcado: "}</span>{item.texto}</span>
          </li>)}</ul>
        </LinhaDeDados> : null}
      </ListaDeDados> : null}
    </>}
    rodape={<div className={estilos.rodape}>
      <Anexos evidencias={c.evidencias} />
      <FecharModal>{(fechar) => <button type="button" className={m.secundario} onClick={fechar}>Fechar</button>}</FecharModal>
    </div>} />;
}
