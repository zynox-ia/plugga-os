"use client";

import { Check, ChevronDown, User, Users } from "lucide-react";
import { useState } from "react";

import { Popover, PopoverContent, PopoverTrigger } from "../ui/shadcn/popover";
import estilos from "./atividades.module.css";

export type OpcaoDeResponsavel = { id: string; nome: string; quantidade: number };

/**
 * Seletor "Responsável · Todos" (Plugga/Tipo de pessoa 191:25849) e o
 * Menu · Responsável do 10J: avatar, nome e quantidade de atividades de cada pessoa.
 */
export function SeletorDeResponsavel({ opcoes, total, valor, aoEscolher, compacto = false }: {
  opcoes: readonly OpcaoDeResponsavel[]; total: number; valor: string; aoEscolher: (id: string) => void;
  /** Versão do bloco Desempenho da equipe (341:139305): ícone de pessoas e borda. */
  compacto?: boolean;
}) {
  const [aberto, setAberto] = useState(false);
  const escolhida = opcoes.find((opcao) => opcao.id === valor);
  function escolher(id: string) { setAberto(false); aoEscolher(id); }
  return (
    <Popover open={aberto} onOpenChange={setAberto}>
      <PopoverTrigger asChild>
        {compacto ? (
          <button type="button" className={estilos.seletorCompacto} aria-label="Filtrar o desempenho por responsável" aria-haspopup="listbox" aria-expanded={aberto}>
            <Users size={16} strokeWidth={1.3} absoluteStrokeWidth aria-hidden="true" />
            <strong>Responsável</strong>
            <span className={estilos.seletorComplemento}>· {escolhida ? escolhida.nome : "Todos"}</span>
            <ChevronDown size={16} strokeWidth={1.3} absoluteStrokeWidth aria-hidden="true" />
          </button>
        ) : (
          <button type="button" className={estilos.seletor} aria-label="Filtrar por responsável" aria-haspopup="listbox" aria-expanded={aberto}>
            <span className={estilos.seletorPonto} aria-hidden="true" />
            <strong>Responsável</strong>
            <span className={estilos.seletorComplemento}>· {escolhida ? escolhida.nome : "Todos"}</span>
            <ChevronDown size={16} strokeWidth={1.3} absoluteStrokeWidth aria-hidden="true" />
          </button>
        )}
      </PopoverTrigger>
      {aberto ? (
        <PopoverContent align="end" sideOffset={6} className={estilos.menuResponsavel} aria-label="Responsável">
          <div role="listbox" aria-label="Responsável" className={estilos.opcoes}>
            <button type="button" role="option" aria-selected={valor === "todos"} className={estilos.opcao} data-selecionada={valor === "todos" || undefined} onClick={() => escolher("todos")}>
              <Users size={18} strokeWidth={1.3} absoluteStrokeWidth aria-hidden="true" />
              <span className={estilos.opcaoNome}>Todos os responsáveis</span>
              <span className={estilos.opcaoQuantidade}>{total}</span>
              {valor === "todos" ? <Check size={16} strokeWidth={1.3} absoluteStrokeWidth aria-hidden="true" /> : null}
            </button>
            {opcoes.map((opcao) => (
              <button key={opcao.id} type="button" role="option" aria-selected={valor === opcao.id} className={estilos.opcao} data-selecionada={valor === opcao.id || undefined} onClick={() => escolher(opcao.id)}>
                <span className={estilos.opcaoAvatar} aria-hidden="true"><User size={12} strokeWidth={1.3} absoluteStrokeWidth /></span>
                <span className={estilos.opcaoNome}>{opcao.nome}</span>
                <span className={estilos.opcaoQuantidade}>{opcao.quantidade}</span>
                {valor === opcao.id ? <Check size={16} strokeWidth={1.3} absoluteStrokeWidth aria-hidden="true" /> : null}
              </button>
            ))}
          </div>
        </PopoverContent>
      ) : null}
    </Popover>
  );
}
