"use client";

import { CircleCheck, IdCard, MapPin, SlidersHorizontal, Users } from "lucide-react";
import { useState } from "react";

import { FILTROS_INICIAIS, ROTULO_DO_ESTADO, ROTULO_DO_PERIODO, TIPOS_DA_AGENDA, type FiltrosDaAgenda } from "./agenda-de-atividades";
import { CampoDeEscolha, type OpcaoDoCampo } from "./campos-de-atividade";
import estilos from "./modal-de-atividade.module.css";
import { ModalDeFormulario } from "./modal-de-formulario";

/** 10C · Filtros de atividades: responsável, tipo, período e estado (aplicados no cliente sobre a lista carregada). */
export function FiltrosDeAtividadesModal({ filtros, responsaveis, aoAplicar, aoFechar }: {
  filtros: FiltrosDaAgenda; responsaveis: readonly { id: string; nome: string }[]; aoAplicar: (filtros: Partial<FiltrosDaAgenda>) => void; aoFechar: () => void;
}) {
  const [rascunho, setRascunho] = useState({ responsavelId: filtros.responsavelId, tipo: filtros.tipo, periodo: filtros.periodo, estado: filtros.estado });
  const opcoesDeResponsavel: OpcaoDoCampo[] = [{ valor: "todos", rotulo: "Todos" }, ...responsaveis.map((pessoa) => ({ valor: pessoa.id, rotulo: pessoa.nome }))];
  const opcoesDeTipo: OpcaoDoCampo[] = [{ valor: "todos", rotulo: "Todos os tipos" }, ...Object.entries(TIPOS_DA_AGENDA).map(([valor, rotulo]) => ({ valor, rotulo }))];
  const opcoesDePeriodo: OpcaoDoCampo[] = Object.entries(ROTULO_DO_PERIODO).map(([valor, rotulo]) => ({ valor, rotulo }));
  const opcoesDeEstado: OpcaoDoCampo[] = [{ valor: "todos", rotulo: "Todos" }, ...Object.entries(ROTULO_DO_ESTADO).map(([valor, rotulo]) => ({ valor, rotulo }))];
  const alterar = <K extends keyof typeof rascunho>(campo: K) => (valor: string) => setRascunho((atual) => ({ ...atual, [campo]: valor as (typeof rascunho)[K] }));

  return (
    <ModalDeFormulario icone={SlidersHorizontal} titulo="Filtros de atividades" subtitulo="Refine a lista de atividades" aoFechar={aoFechar}
      aoEnviar={() => { aoAplicar(rascunho); aoFechar(); }}
      rodape={<>
        <button type="button" className={`${estilos.textoDoRodape} ${estilos.rodapeEsquerda}`}
          onClick={() => setRascunho({ responsavelId: FILTROS_INICIAIS.responsavelId, tipo: FILTROS_INICIAIS.tipo, periodo: FILTROS_INICIAIS.periodo, estado: FILTROS_INICIAIS.estado })}>Limpar filtros</button>
        <button type="submit" className={estilos.primario}><SlidersHorizontal size={16} strokeWidth={1.4} absoluteStrokeWidth aria-hidden="true" />Aplicar filtros</button>
      </>}>
      <div className={estilos.linhaDeCampos}>
        <CampoDeEscolha rotulo="Responsável" icone={Users} valor={rascunho.responsavelId} opcoes={opcoesDeResponsavel} aoEscolher={alterar("responsavelId")} />
        <CampoDeEscolha rotulo="Tipo" icone={MapPin} valor={rascunho.tipo} opcoes={opcoesDeTipo} aoEscolher={alterar("tipo")} />
      </div>
      <div className={estilos.linhaDeCampos}>
        <CampoDeEscolha rotulo="Período" icone={IdCard} valor={rascunho.periodo} opcoes={opcoesDePeriodo} aoEscolher={alterar("periodo")} />
        <CampoDeEscolha rotulo="Estado" icone={CircleCheck} valor={rascunho.estado} opcoes={opcoesDeEstado} aoEscolher={alterar("estado")} />
      </div>
    </ModalDeFormulario>
  );
}
