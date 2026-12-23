"use client";

import * as SelectPrimitive from "@radix-ui/react-select";
import type { Deal, Pipeline, PipelinePerson } from "@plugga/shared";
import { Check, ChevronDown, Globe, Kanban, SlidersHorizontal, Tag, User, Users, X, type LucideIcon } from "lucide-react";
import { useId, useRef, useState } from "react";

import { ROTULO_ORIGEM } from "../../lib/clientes";
import { FILTROS_DO_FUNIL_INICIAIS, origensDosNegocios, type FiltrosDoFunil } from "../../lib/filtros-do-funil";
import { FecharModal, Modal } from "../modal";
import { CampoDeData } from "../ui/campo-de-data";
import estilos from "./filtros-do-pipeline.module.css";

/** Valor reservado para "sem filtro": o Select do Radix não aceita item com texto vazio. */
const TODOS = "__todos__";

const ICONE = { size: 20, strokeWidth: 1.3, absoluteStrokeWidth: true, "aria-hidden": true } as const;

type Opcao = { valor: string; rotulo: string; icone?: LucideIcon };

function CampoSelecao({ rotulo, icone: Icone, valor, opcoes, vazio, aoMudar }: {
  rotulo: string;
  /** O ícone do campo; no menu aberto, vale para a opção que não tem o próprio. */
  icone: LucideIcon;
  valor: string;
  opcoes: Opcao[];
  /** Texto de "sem filtro" (ex.: "Todos os responsáveis"). */
  vazio: string;
  aoMudar: (valor: string) => void;
}) {
  const id = useId();
  const gatilho = useRef<HTMLButtonElement>(null);
  const [conteiner, setConteiner] = useState<HTMLElement | null>(null);
  return (
    <div className={estilos.campo}>
      <label id={`${id}-rotulo`} htmlFor={id} className={estilos.rotulo}>{rotulo}</label>
      <SelectPrimitive.Root
        value={valor || TODOS}
        onValueChange={(proximo) => aoMudar(proximo === TODOS ? "" : proximo)}
        onOpenChange={(aberto) => { if (aberto) setConteiner(gatilho.current?.closest("dialog") ?? null); }}
      >
        <SelectPrimitive.Trigger ref={gatilho} id={id} className={estilos.caixa} aria-labelledby={`${id}-rotulo`}>
          <Icone {...ICONE} />
          <span className={estilos.valor}><SelectPrimitive.Value /></span>
          <SelectPrimitive.Icon asChild><ChevronDown {...ICONE} className={estilos.seta} /></SelectPrimitive.Icon>
        </SelectPrimitive.Trigger>
        <SelectPrimitive.Portal container={conteiner}>
          <SelectPrimitive.Content className={estilos.lista} position="popper" align="start" sideOffset={6} collisionPadding={8}>
            <SelectPrimitive.Viewport>
              {([{ valor: TODOS, rotulo: vazio }, ...opcoes] as Opcao[]).map(({ icone: IconeDaOpcao = Icone, ...opcao }) => (
                <SelectPrimitive.Item key={opcao.valor} value={opcao.valor} className={estilos.item}>
                  <span className={estilos.itemIcone}><IconeDaOpcao size={18} strokeWidth={1.3} absoluteStrokeWidth aria-hidden="true" /></span>
                  <SelectPrimitive.ItemText>{opcao.rotulo}</SelectPrimitive.ItemText>
                  <SelectPrimitive.ItemIndicator className={estilos.marca}><Check size={18} strokeWidth={1.3} absoluteStrokeWidth aria-hidden="true" /></SelectPrimitive.ItemIndicator>
                </SelectPrimitive.Item>
              ))}
            </SelectPrimitive.Viewport>
          </SelectPrimitive.Content>
        </SelectPrimitive.Portal>
      </SelectPrimitive.Root>
    </div>
  );
}

function CampoData({ rotulo, valor, min, max, aoMudar }: { rotulo: string; valor: string; min?: string; max?: string; aoMudar: (valor: string) => void }) {
  const id = useId();
  return (
    <div className={estilos.campo}>
      <label htmlFor={id} className={estilos.rotulo}>{rotulo}</label>
      <CampoDeData id={id} rotulo={rotulo} valor={valor} min={min} max={max} aoMudar={aoMudar} />
    </div>
  );
}

/**
 * Modal "Filtros do funil" (Figma 245:100428 desktop, 245:100518 mobile).
 * Abre por quem o renderiza: o botão que o abre fica na página (não está no Figma).
 * "Aplicar filtros" entrega o rascunho a `aoAplicar`; "Limpar filtros" só zera os campos.
 */
export function FiltrosDoFunilModal({ pipeline, negocios, responsaveis, usuarioId, filtros, aoAplicar, aoFechar }: {
  pipeline: Pipeline;
  negocios: Deal[];
  responsaveis: PipelinePerson[];
  usuarioId: string | null;
  filtros: FiltrosDoFunil;
  aoAplicar: (filtros: FiltrosDoFunil) => void;
  aoFechar: () => void;
}) {
  const [rascunho, setRascunho] = useState(filtros);
  // Muda ao limpar: zera também o texto incompleto que ficou num campo de data.
  const [limpezas, setLimpezas] = useState(0);
  const mudar = <K extends keyof FiltrosDoFunil>(campo: K) => (valor: FiltrosDoFunil[K]) => setRascunho((atual) => ({ ...atual, [campo]: valor }));

  const pessoas: Opcao[] = [
    ...(usuarioId && responsaveis.some((pessoa) => pessoa.id === usuarioId) ? [{ valor: usuarioId, rotulo: "Só os meus", icone: User }] : []),
    ...responsaveis.filter((pessoa) => pessoa.id !== usuarioId).map((pessoa) => ({ valor: pessoa.id, rotulo: pessoa.name, icone: User })),
  ];
  const origens = origensDosNegocios(negocios);
  if (rascunho.origem && !origens.includes(rascunho.origem)) origens.push(rascunho.origem);

  return (
    <Modal rotulo="Filtros do funil" aoFechar={aoFechar} largura="estreita" className={estilos.dialogo}>
      <div className={estilos.folha}>
        <span className={estilos.alca} aria-hidden="true" />
        <header className={estilos.cabecalho}>
          <span className={estilos.icone} aria-hidden="true"><SlidersHorizontal size={22} strokeWidth={1.3} absoluteStrokeWidth /></span>
          <div className={estilos.titulo}>
            <h2>Filtros do funil</h2>
            <p>Pipelines / {pipeline.name}</p>
          </div>
          <FecharModal>
            {(fechar) => (
              <button type="button" className={estilos.fechar} aria-label="Fechar" onClick={fechar}>
                <X size={18} strokeWidth={1.3} absoluteStrokeWidth aria-hidden="true" />
              </button>
            )}
          </FecharModal>
        </header>

        <div className={estilos.corpo}>
          <div className={estilos.par}>
            <CampoSelecao rotulo="Responsável" icone={Users} valor={rascunho.responsavel} opcoes={pessoas} vazio="Minha equipe" aoMudar={mudar("responsavel")} />
            <CampoSelecao rotulo="Origem" icone={Globe} valor={rascunho.origem} opcoes={origens.map((origem) => ({ valor: origem, rotulo: ROTULO_ORIGEM[origem as keyof typeof ROTULO_ORIGEM] ?? origem })).sort((a, b) => a.rotulo.localeCompare(b.rotulo, "pt-BR"))} vazio="Todas" aoMudar={mudar("origem")} />
          </div>
          <div className={estilos.par}>
            <CampoSelecao rotulo="Etapa" icone={Kanban} valor={rascunho.etapa} opcoes={pipeline.stages.map((etapa) => ({ valor: etapa.id, rotulo: etapa.name }))} vazio="Todas" aoMudar={mudar("etapa")} />
            <CampoSelecao rotulo="Etiqueta" icone={Tag} valor={rascunho.etiqueta} opcoes={pipeline.tags.map((etiqueta) => ({ valor: etiqueta.id, rotulo: etiqueta.name }))} vazio="Todas" aoMudar={mudar("etiqueta")} />
          </div>
          <div className={estilos.par} key={limpezas}>
            <CampoData rotulo="Desde" valor={rascunho.desde} max={rascunho.ate || undefined} aoMudar={mudar("desde")} />
            <CampoData rotulo="Até" valor={rascunho.ate} min={rascunho.desde || undefined} aoMudar={mudar("ate")} />
          </div>
        </div>

        <footer className={estilos.rodape}>
          <button type="button" className={estilos.limpar} onClick={() => { setRascunho(FILTROS_DO_FUNIL_INICIAIS); setLimpezas((atual) => atual + 1); }}>Limpar filtros</button>
          <FecharModal>
            {(fechar) => (
              <button type="button" className={estilos.aplicar} onClick={() => { aoAplicar(rascunho); fechar(); }}>
                <SlidersHorizontal size={16} strokeWidth={1.4} absoluteStrokeWidth aria-hidden="true" />
                <span>Aplicar filtros</span>
              </button>
            )}
          </FecharModal>
        </footer>
      </div>
    </Modal>
  );
}
