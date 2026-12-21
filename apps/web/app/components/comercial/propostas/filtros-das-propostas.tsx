"use client";

import type { CompanyKey } from "@plugga/shared";
import { ChevronDown, CircleCheck, IdCard, MapPin, SlidersHorizontal, Users, X } from "lucide-react";
import { useId, useState, type ReactNode } from "react";

import { estadosDaProposta, ROTULO_DO_ESTADO, ROTULO_DO_PERIODO, type EstadoDaProposta, type FiltrosDasPropostas, type PeriodoDasPropostas } from "../../../lib/propostas";
import { FecharModal, Modal } from "../../modal";
import { MenuSuspenso, type OpcaoDoMenu } from "./menu-suspenso";
import styles from "./filtros-das-propostas.module.css";

const TODOS = "";
const ICONE = { size: 20, strokeWidth: 1.3, absoluteStrokeWidth: true } as const;

function Campo({ rotulo, icone, valor, opcoes, aoMudar }: { rotulo: string; icone: ReactNode; valor: string; opcoes: readonly OpcaoDoMenu[]; aoMudar: (valor: string) => void }) {
  const id = useId();
  const atual = opcoes.find((o) => o.value === valor) ?? opcoes[0]!;
  return <div className={styles.campo}>
    <label id={id} className={styles.rotulo}>{rotulo}</label>
    <MenuSuspenso rotulo={rotulo} opcoes={opcoes.map((o) => ({ ...o, icone: o.icone ?? icone }))} valor={valor} aoEscolher={aoMudar} classeDoPainel={styles.painel}
      gatilho={(props, aberto) => <button {...props} aria-labelledby={`${id}-valor ${id}`} className={styles.caixa} data-aberto={aberto || undefined}>
        <span className={styles.caixaIcone} aria-hidden="true">{icone}</span>
        <span id={`${id}-valor`} className={styles.valor}>{atual.label}</span>
        <ChevronDown className={styles.seta} size={20} strokeWidth={1.3} absoluteStrokeWidth aria-hidden="true" />
      </button>} />
  </div>;
}

/**
 * Filtros de propostas (Figma 08L, desktop 337:353201 e mobile 337:354111, que no celular é uma folha na base da tela): responsável,
 * empresa, período e estado. FORA DA TELA por ora: o Figma não desenha nenhum gatilho que abra este modal (o botão de ícone que existia foi tirado por não estar no desenho); religar quando o André definir onde ele abre. Os valores só valem ao "Aplicar filtros"; "Limpar filtros" volta os quatro campos a "todos".
 */
export function ModalDeFiltrosDasPropostas({ filtros, responsaveis, aoAplicar, aoFechar }: {
  filtros: FiltrosDasPropostas; responsaveis: readonly string[]; aoAplicar: (novos: FiltrosDasPropostas) => void; aoFechar: () => void;
}) {
  const [responsavel, setResponsavel] = useState(filtros.responsavel ?? TODOS);
  const [empresa, setEmpresa] = useState<string>(filtros.empresa ?? TODOS);
  const [periodo, setPeriodo] = useState<string>(filtros.periodo ?? TODOS);
  const [estado, setEstado] = useState<string>(filtros.estado ?? TODOS);
  const limpar = () => { setResponsavel(TODOS); setEmpresa(TODOS); setPeriodo(TODOS); setEstado(TODOS); };
  const aplicar = () => aoAplicar({
    ...(filtros.busca ? { busca: filtros.busca } : {}),
    ...(responsavel ? { responsavel } : {}),
    ...(empresa ? { empresa: empresa as CompanyKey } : {}),
    ...(periodo ? { periodo: periodo as PeriodoDasPropostas } : {}),
    ...(estado ? { estado: estado as EstadoDaProposta } : {}),
  });
  return <Modal rotulo="Filtros de propostas" aoFechar={aoFechar} saidaAnimada={false} className={styles.dialogo}>
    <div className={styles.corpo}>
      <span className={styles.alca} aria-hidden="true" />
      <header className={styles.cabecalho}>
        <span className={styles.icone} aria-hidden="true"><SlidersHorizontal size={22} strokeWidth={1.3} absoluteStrokeWidth /></span>
        <div className={styles.titulos}>
          <h2>Filtros de propostas</h2>
          <p>Refine a lista de propostas</p>
        </div>
        <FecharModal>{() => <button type="button" className={styles.fechar} aria-label="Fechar" onClick={aoFechar}><X size={18} strokeWidth={1.3} absoluteStrokeWidth aria-hidden="true" /></button>}</FecharModal>
      </header>
      <div className={styles.campos}>
        <Campo rotulo="Responsável" icone={<Users {...ICONE} />} valor={responsavel} aoMudar={setResponsavel}
          opcoes={[{ value: TODOS, label: "Todos" }, ...responsaveis.map((r) => ({ value: r, label: r }))]} />
        <Campo rotulo="Empresa" icone={<MapPin {...ICONE} />} valor={empresa} aoMudar={setEmpresa}
          opcoes={[{ value: TODOS, label: "Todas as empresas" }, { value: "plugga", label: "Plugga" }, { value: "waze", label: "Waze Energia" }]} />
        <Campo rotulo="Período" icone={<IdCard {...ICONE} />} valor={periodo} aoMudar={setPeriodo}
          opcoes={[{ value: TODOS, label: "Qualquer período" }, ...(Object.keys(ROTULO_DO_PERIODO) as PeriodoDasPropostas[]).map((p) => ({ value: p, label: ROTULO_DO_PERIODO[p] }))]} />
        <Campo rotulo="Estado" icone={<CircleCheck {...ICONE} />} valor={estado} aoMudar={setEstado}
          opcoes={[{ value: TODOS, label: "Todos os estados" }, ...estadosDaProposta.map((e) => ({ value: e, label: ROTULO_DO_ESTADO[e] }))]} />
      </div>
      <footer className={styles.rodape}>
        <button type="button" className={styles.limpar} onClick={limpar}>Limpar filtros</button>
        <button type="button" className={styles.aplicar} onClick={aplicar}><SlidersHorizontal size={16} strokeWidth={1.4} absoluteStrokeWidth aria-hidden="true" />Aplicar filtros</button>
      </footer>
    </div>
  </Modal>;
}
