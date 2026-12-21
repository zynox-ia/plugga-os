"use client";

import * as PopoverPrimitive from "@radix-ui/react-popover";
import { Check, Plus, Tag } from "lucide-react";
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
export function CampoDeCategoria({ id, valor, existentes, aoMudar, desabilitado }: { id: string; valor: string; existentes: readonly string[]; aoMudar: (categoria: string) => void; desabilitado?: boolean }) {
  const listaId = useId();
  const [aberto, setAberto] = useState(false);
  const [busca, setBusca] = useState("");
  const [destaque, setDestaque] = useState(0);
  const [dialogo, setDialogo] = useState<HTMLElement | null>(null);
  const opcoes = categoriasParaEscolher(existentes, busca);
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
          <CampoPadrao id={id} rotulo="Categoria" icone={Tag}>
            <input id={id} className={m.entrada} role="combobox" aria-expanded={aberto} aria-controls={listaId} aria-autocomplete="list" autoComplete="off" maxLength={MAXIMO}
              disabled={desabilitado} placeholder="Sem categoria" value={aberto ? busca : valor}
              onFocus={() => { setAberto(true); setBusca(""); setDestaque(0); }}
              onChange={(e) => { setBusca(e.target.value); setAberto(true); setDestaque(0); }}
              onKeyDown={teclado} />
          </CampoPadrao>
        </div>
      </PopoverPrimitive.Anchor>
      <PopoverPrimitive.Portal container={dialogo}>
        <PopoverPrimitive.Content className={estilos.lista} align="start" sideOffset={6} collisionPadding={12} onOpenAutoFocus={(e) => e.preventDefault()}
          onInteractOutside={(e) => { if ((e.target as HTMLElement | null)?.id === id) e.preventDefault(); }}>
          <ul id={listaId} role="listbox" aria-label="Categorias">
            {opcoes.map((o, i) => <li key={o.tipo === "criar" ? `criar:${o.categoria}` : o.tipo === "sem" ? "sem" : o.categoria} role="option" aria-selected={o.tipo === "existente" && o.categoria === valor || o.tipo === "sem" && valor === ""}
              data-destaque={i === destaque ? "true" : undefined} onMouseEnter={() => setDestaque(i)} onMouseDown={(e) => e.preventDefault()} onClick={() => escolher(o.tipo === "sem" ? "" : o.categoria)}>
              {o.tipo === "criar" ? <Plus size={16} strokeWidth={1.3} absoluteStrokeWidth aria-hidden="true" /> : <Tag size={16} strokeWidth={1.3} absoluteStrokeWidth aria-hidden="true" />}
              <span>{o.tipo === "criar" ? <>Criar categoria “{o.categoria}”</> : o.tipo === "sem" ? "Sem categoria" : o.categoria}</span>
              {o.tipo === "existente" && o.categoria === valor || o.tipo === "sem" && valor === "" ? <Check size={16} strokeWidth={1.4} absoluteStrokeWidth aria-hidden="true" /> : null}
            </li>)}
          </ul>
        </PopoverPrimitive.Content>
      </PopoverPrimitive.Portal>
    </PopoverPrimitive.Root>
  </div>;
}
