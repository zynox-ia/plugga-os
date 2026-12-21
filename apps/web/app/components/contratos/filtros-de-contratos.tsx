"use client";

import { Check, ChevronDown, CircleCheck, IdCard, MapPin, SlidersHorizontal, Users, X, type LucideIcon } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";

import { Modal, FecharModal } from "../modal";
import { EMPRESAS_POR_ID } from "../../lib/organizacao";
import { SELOS, type ChaveDoSelo } from "./situacao-do-contrato";
import estilos from "./filtros-de-contratos.module.css";

export type PeriodoDeContratos = "" | "30" | "90" | "365";
export type FiltrosAplicados = { ownerId: string; selo: ChaveDoSelo | ""; companyId: "" | "plugga" | "waze"; periodo: PeriodoDeContratos };
export const SEM_FILTROS: FiltrosAplicados = { ownerId: "", selo: "", companyId: "", periodo: "" };

export const PERIODOS: { valor: PeriodoDeContratos; rotulo: string }[] = [
  { valor: "30", rotulo: "Últimos 30 dias" },
  { valor: "90", rotulo: "Últimos 90 dias" },
  { valor: "365", rotulo: "Últimos 12 meses" },
];
type Opcao = { valor: string; rotulo: string };

function Campo({ rotulo, icone: Icone, opcoes, valor, vazio, aoMudar }: {
  rotulo: string;
  icone: LucideIcon;
  opcoes: Opcao[];
  valor: string;
  /** Texto da opção "sem filtro". */
  vazio: string;
  aoMudar: (valor: string) => void;
}) {
  const [aberto, setAberto] = useState(false);
  const raiz = useRef<HTMLDivElement>(null);
  const id = useId();
  const escolhida = opcoes.find((opcao) => opcao.valor === valor);

  useEffect(() => {
    if (!aberto) return;
    const aoClicar = (evento: MouseEvent) => { if (!raiz.current?.contains(evento.target as Node)) setAberto(false); };
    document.addEventListener("mousedown", aoClicar);
    return () => document.removeEventListener("mousedown", aoClicar);
  }, [aberto]);

  const todas: Opcao[] = [{ valor: "", rotulo: vazio }, ...opcoes];

  return (
    <div className={estilos.campo} ref={raiz}
      onKeyDown={(evento) => { if (evento.key === "Escape" && aberto) { evento.stopPropagation(); evento.preventDefault(); setAberto(false); } }}>
      <span className={estilos.rotulo} id={`${id}-rotulo`}>{rotulo}</span>
      <button type="button" className={estilos.caixa} aria-haspopup="listbox" aria-expanded={aberto} aria-labelledby={`${id}-rotulo ${id}-valor`} onClick={() => setAberto((estado) => !estado)}>
        <Icone size={20} strokeWidth={1.3} absoluteStrokeWidth aria-hidden="true" />
        <span className={estilos.valor} id={`${id}-valor`}>{escolhida?.rotulo ?? vazio}</span>
        <ChevronDown size={20} strokeWidth={1.3} absoluteStrokeWidth aria-hidden="true" data-aberto={aberto} />
      </button>
      {aberto ? (
        <div className={estilos.lista} role="listbox" aria-labelledby={`${id}-rotulo`}>
          {todas.map((opcao) => (
            <button key={opcao.valor || "todos"} type="button" role="option" aria-selected={opcao.valor === valor} className={estilos.opcao}
              onClick={() => { aoMudar(opcao.valor); setAberto(false); }}>
              <span className={estilos.opcaoIcone}><Icone size={18} strokeWidth={1.3} absoluteStrokeWidth aria-hidden="true" /></span>
              <span className={estilos.opcaoTexto}>{opcao.rotulo}</span>
              {opcao.valor === valor ? <Check size={16} strokeWidth={1.3} absoluteStrokeWidth aria-hidden="true" /> : null}
            </button>
          ))}
        </div>
      ) : null}
    </div>
  );
}

/** CRM / 09C · Filtros de contratos (Figma 340:367038 desktop · 340:367958 mobile). */
export function FiltrosDeContratos({ responsaveis, valores, aoAplicar, aoFechar }: {
  responsaveis: Opcao[];
  valores: FiltrosAplicados;
  aoAplicar: (filtros: FiltrosAplicados) => void;
  aoFechar: () => void;
}) {
  const [rascunho, setRascunho] = useState<FiltrosAplicados>(valores);
  const mudar = <K extends keyof FiltrosAplicados>(chave: K) => (valor: string) => setRascunho((atual) => ({ ...atual, [chave]: valor as FiltrosAplicados[K] }));

  return (
    <Modal rotulo="Filtros de contratos" largura="estreita" className={estilos.dialogo} aoFechar={aoFechar}>
      <span className={estilos.alca} aria-hidden="true" />
      <header className={estilos.cabecalho}>
        <span className={estilos.icone} aria-hidden="true"><SlidersHorizontal size={22} strokeWidth={1.3} absoluteStrokeWidth /></span>
        <div className={estilos.titulo}>
          <h2>Filtros de contratos</h2>
          <p>Refine a lista de contratos</p>
        </div>
        <FecharModal>
          {(fechar) => <button type="button" className={estilos.fechar} aria-label="Fechar" onClick={fechar}><X size={18} strokeWidth={1.3} absoluteStrokeWidth aria-hidden="true" /></button>}
        </FecharModal>
      </header>
      <div className={estilos.corpo}>
        <Campo rotulo="Responsável" icone={Users} opcoes={responsaveis} valor={rascunho.ownerId} vazio="Todos" aoMudar={mudar("ownerId")} />
        <Campo rotulo="Empresa" icone={MapPin} valor={rascunho.companyId} vazio="Todas as empresas"
          opcoes={Object.values(EMPRESAS_POR_ID).map((empresa) => ({ valor: empresa.id, rotulo: empresa.nome }))} aoMudar={mudar("companyId")} />
        <Campo rotulo="Período" icone={IdCard} valor={rascunho.periodo} vazio="Todo o período"
          opcoes={PERIODOS.map((periodo) => ({ valor: periodo.valor, rotulo: periodo.rotulo }))} aoMudar={mudar("periodo")} />
        <Campo rotulo="Estado" icone={CircleCheck} valor={rascunho.selo} vazio="Todos"
          opcoes={(Object.keys(SELOS) as ChaveDoSelo[]).map((chave) => ({ valor: chave, rotulo: SELOS[chave].rotulo }))} aoMudar={mudar("selo")} />
      </div>
      <footer className={estilos.rodape}>
        <button type="button" className={estilos.limpar} onClick={() => { setRascunho(SEM_FILTROS); aoAplicar(SEM_FILTROS); }}>Limpar filtros</button>
        <button type="button" className={estilos.aplicar} onClick={() => aoAplicar(rascunho)}>
          <SlidersHorizontal size={16} strokeWidth={1.4} absoluteStrokeWidth aria-hidden="true" />
          Aplicar filtros
        </button>
      </footer>
    </Modal>
  );
}
