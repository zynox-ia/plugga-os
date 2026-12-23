"use client";

import * as PopoverPrimitive from "@radix-ui/react-popover";
import { Check, ChevronDown, Plus, Tag, type LucideIcon } from "lucide-react";
import { useId, useState, type KeyboardEvent } from "react";

import { categoriasParaEscolher } from "../../../lib/tarefas-do-financeiro";
import { CampoPadrao, estilosDoModal as m } from "../../clientes/base/modal-padrao";
import estilos from "./campo-de-categoria.module.css";

const MAXIMO = 40;

/**
 * A categoria da tarefa: um campo em que se digita. A lista mostra as categorias já usadas no departamento (as que combinam com o que foi
 * digitado) e, quando o nome não existe, oferece "Criar categoria 'X'". Nada de categoria fixa no código: ela passa a existir quando uma
 * tarefa a usa. O valor só muda ao escolher uma opção (clique ou Enter).
 */
export function CampoDeCategoria({ id, valor, existentes, aoMudar, desabilitado, rotulo = "Categoria", icone: Icone = Tag, rotuloDoCriar = "Criar categoria", rotuloDoSem = "Sem categoria", semOpcao = true, placeholder, rotuloDaLista = "Categorias", comSeta = false, erro, maximo = MAXIMO, textoVazio = "Nenhuma categoria ainda: digite para criar." }: {
  id: string; valor: string; existentes: readonly string[]; aoMudar: (categoria: string) => void; desabilitado?: boolean;
  /** O mesmo campo serve ao motivo da recusa (Lançamentos): o rótulo, o ícone e os textos mudam; o comportamento não. */
  rotulo?: string; icone?: LucideIcon; rotuloDoCriar?: string; rotuloDoSem?: string;
  /** Falso quando o campo é obrigatório: não há a opção "sem" e o campo não aceita ficar vazio. */
  semOpcao?: boolean; placeholder?: string; rotuloDaLista?: string;
  /** Seta de menu à direita (o campo do motivo, no Figma 02H). */
  comSeta?: boolean; erro?: string | null;
  /** Tamanho máximo do texto e o aviso da lista quando ainda não há nada para escolher. */
  maximo?: number; textoVazio?: string;
}) {
  const listaId = useId();
  const [aberto, setAberto] = useState(false);
  const [busca, setBusca] = useState("");
  const [destaque, setDestaque] = useState(0);
  const [dialogo, setDialogo] = useState<HTMLElement | null>(null);
  const opcoes = categoriasParaEscolher(existentes, busca, { comSem: semOpcao });
  const escolher = (categoria: string) => { aoMudar(categoria); setAberto(false); setBusca(""); };

  function teclado(evento: KeyboardEvent<HTMLInputElement>) {
    if (evento.key === "ArrowDown" || evento.key === "ArrowUp") {
      evento.preventDefault();
      setAberto(true);
      setDestaque((d) => (opcoes.length === 0 ? 0 : (d + (evento.key === "ArrowDown" ? 1 : opcoes.length - 1)) % opcoes.length));
    } else if (evento.key === "Enter") {
      evento.preventDefault();
      const opcao = opcoes[Math.min(destaque, opcoes.length - 1)];
      if (aberto && opcao) escolher(opcao.tipo === "sem" ? "" : opcao.categoria);
    } else if (evento.key === "Escape" && aberto) {
      evento.stopPropagation();
      setAberto(false);
      setBusca("");
    }
  }

  return <div ref={(elemento) => setDialogo(elemento?.closest("dialog") ?? null)} className={estilos.campo}>
    <PopoverPrimitive.Root open={aberto && !desabilitado} onOpenChange={(o) => { setAberto(o); if (!o) setBusca(""); }}>
      <PopoverPrimitive.Anchor asChild>
        <div>
          <CampoPadrao id={id} rotulo={rotulo} icone={Icone} erro={erro}>
            <input id={id} className={m.entrada} role="combobox" aria-expanded={aberto} aria-controls={listaId} aria-autocomplete="list" autoComplete="off" maxLength={maximo}
              aria-activedescendant={aberto && opcoes.length ? `${listaId}-${Math.min(destaque, opcoes.length - 1)}` : undefined}
              disabled={desabilitado} placeholder={placeholder ?? (semOpcao ? rotuloDoSem : "Selecione ou digite")} value={aberto ? busca : valor}
              onFocus={() => { setAberto(true); setBusca(""); setDestaque(0); }}
              onChange={(e) => { setBusca(e.target.value); setAberto(true); setDestaque(0); }}
              onKeyDown={teclado} />
            {comSeta ? <ChevronDown size={20} strokeWidth={1.3} absoluteStrokeWidth className={estilos.seta} aria-hidden="true" /> : null}
          </CampoPadrao>
        </div>
      </PopoverPrimitive.Anchor>
      <PopoverPrimitive.Portal container={dialogo}>
        <PopoverPrimitive.Content className={estilos.lista} align="start" sideOffset={6} collisionPadding={12} onOpenAutoFocus={(e) => e.preventDefault()}
          onInteractOutside={(e) => { if ((e.target as HTMLElement | null)?.id === id) e.preventDefault(); }}>
          {opcoes.length === 0 ? <p className={estilos.vazio}>{textoVazio}</p> : null}
          <ul id={listaId} role="listbox" aria-label={rotuloDaLista} hidden={opcoes.length === 0}>
            {opcoes.map((o, i) => <li key={o.tipo === "criar" ? `criar:${o.categoria}` : o.tipo === "sem" ? "sem" : o.categoria} id={`${listaId}-${i}`} role="option" aria-selected={o.tipo === "existente" && o.categoria === valor || o.tipo === "sem" && valor === ""}
              data-destaque={i === destaque ? "true" : undefined} onMouseEnter={() => setDestaque(i)} onMouseDown={(e) => e.preventDefault()} onClick={() => escolher(o.tipo === "sem" ? "" : o.categoria)}>
              {o.tipo === "criar" ? <Plus size={16} strokeWidth={1.3} absoluteStrokeWidth aria-hidden="true" /> : <Icone size={16} strokeWidth={1.3} absoluteStrokeWidth aria-hidden="true" />}
              <span>{o.tipo === "criar" ? <>{rotuloDoCriar} “{o.categoria}”</> : o.tipo === "sem" ? rotuloDoSem : o.categoria}</span>
              {o.tipo === "existente" && o.categoria === valor || o.tipo === "sem" && valor === "" ? <Check size={16} strokeWidth={1.4} absoluteStrokeWidth aria-hidden="true" /> : null}
            </li>)}
          </ul>
        </PopoverPrimitive.Content>
      </PopoverPrimitive.Portal>
    </PopoverPrimitive.Root>
  </div>;
}
