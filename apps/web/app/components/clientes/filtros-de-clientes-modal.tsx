"use client";

import type { ClientOwner } from "@plugga/shared";
import { CircleCheck, IdCard, MapPin, SlidersHorizontal, Users } from "lucide-react";
import { useState } from "react";

import { CampoDeSelecao, ModalPadrao, estilosDoModal as m } from "./base/modal-padrao";
import styles from "./filtros-de-clientes-modal.module.css";

export type FiltrosDeClientes = { responsavel: string; cidade: string; cadastro: "todos" | "pf" | "pj"; situacao: "todos" | "true" | "false" };
export const SEM_FILTROS: FiltrosDeClientes = { responsavel: "todos", cidade: "todas", cadastro: "todos", situacao: "todos" };

export function filtrosAtivos(filtros: FiltrosDeClientes): number {
  return (Object.keys(SEM_FILTROS) as (keyof FiltrosDeClientes)[]).filter((campo) => filtros[campo] !== SEM_FILTROS[campo]).length;
}

/** Figma "Modal · Filtros de clientes" (328:314618): Responsável, Cidade, Cadastro e Situação. */
export function FiltrosDeClientesModal({ filtros, responsaveis, cidades, aoAplicar, aoFechar }: {
  filtros: FiltrosDeClientes; responsaveis: ClientOwner[]; cidades: string[]; aoAplicar: (filtros: FiltrosDeClientes) => void; aoFechar: () => void;
}) {
  const [rascunho, setRascunho] = useState(filtros);
  const mudar = <C extends keyof FiltrosDeClientes>(campo: C) => (valor: string) => setRascunho((atual) => ({ ...atual, [campo]: valor as FiltrosDeClientes[C] }));

  return <ModalPadrao titulo="Filtros de clientes" subtitulo="Clientes" icone={SlidersHorizontal} cabecalho="grande" larguraDoModal={512} larguraNoMobile={358} aoFechar={aoFechar} rodapeEntre
    onSubmit={(evento) => { evento.preventDefault(); aoAplicar(rascunho); }}
    rodape={<>
      <button type="button" className={m.texto} onClick={() => setRascunho(SEM_FILTROS)}>Limpar filtros</button>
      <button type="submit" className={m.primario}><SlidersHorizontal size={16} strokeWidth={1.4} absoluteStrokeWidth aria-hidden="true" />Aplicar filtros</button>
    </>}>
    <div className={styles.linha}>
      <CampoDeSelecao id="filtro-responsavel" rotulo="Responsável" icone={Users} valor={rascunho.responsavel} aoMudar={mudar("responsavel")}
        opcoes={[{ value: "todos", label: "Todos" }, ...responsaveis.map((pessoa) => ({ value: pessoa.id, label: pessoa.name }))]} />
      <CampoDeSelecao id="filtro-cidade" rotulo="Cidade" icone={MapPin} valor={rascunho.cidade} aoMudar={mudar("cidade")}
        opcoes={[{ value: "todas", label: "Todas" }, ...cidades.map((cidade) => ({ value: cidade, label: cidade }))]} />
    </div>
    <div className={styles.linha}>
      <CampoDeSelecao id="filtro-cadastro" rotulo="Cadastro" icone={IdCard} valor={rascunho.cadastro} aoMudar={mudar("cadastro")}
        opcoes={[{ value: "todos", label: "Todos os clientes" }, { value: "pf", label: "Pessoa física" }, { value: "pj", label: "Pessoa jurídica" }]} />
      <CampoDeSelecao id="filtro-situacao" rotulo="Situação" icone={CircleCheck} valor={rascunho.situacao} aoMudar={mudar("situacao")}
        opcoes={[{ value: "todos", label: "Todas" }, { value: "true", label: "Ativo" }, { value: "false", label: "Inativo" }]} />
    </div>
  </ModalPadrao>;
}
