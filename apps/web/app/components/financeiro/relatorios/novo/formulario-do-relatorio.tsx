"use client";

import { obterModeloDoRelatorio, rotulosDasBasesDoRelatorio, rotulosDosAgrupamentosDoRelatorio, rotulosDasJanelasDoRelatorio, type ModeloDeRelatorio } from "@plugga/shared";
import { ArrowUpDown, Building2, Calendar, CalendarDays, ChartNoAxesColumn, ChartNoAxesCombined, FileText, History, List, SlidersHorizontal, type LucideIcon } from "lucide-react";
import { useId, useState, type ReactNode } from "react";

import { agrupamentoDoRelatorio, baseDoRelatorio, tipoDoRelatorio, type AtalhoDoModal, type Filtros } from "../../../../lib/relatorios";
import {
  CHIPS_DO_PERIODO, empresaDoRascunho, OPCOES_DE_EMPRESA, periodoAoEscolher, textoDoPeriodo, TIPOS_DE_RELATORIO, type EscolhaDeEmpresa,
} from "../../../../lib/relatorios-novo";
import { CampoDeSelecao, CampoDeTexto, estilosDoModal as m } from "../../../clientes/base/modal-padrao";
import { CampoDeData } from "../../../ui/campo-de-data";
import { ChipsDeFiltro } from "./chips-de-filtro";
import estilos from "./formulario-do-relatorio.module.css";
import { ICONE_DO_TIPO } from "./icones-dos-tipos";
import type { EstadoDoRascunho } from "./use-rascunho-do-relatorio";

const ICONE_DO_PERIODO: Readonly<Record<AtalhoDoModal, LucideIcon>> = {
  mes: Calendar, anterior: History, trimestre: ChartNoAxesColumn, ano: ChartNoAxesCombined, personalizado: SlidersHorizontal,
};

/** Um único "todos" no menu de análise: o menu não aceita valor vazio. */
const AMBOS = "ambos";
const OPCOES_DA_ANALISE = [{ value: AMBOS, label: "Entradas e saídas" }, { value: "entrada", label: "Só entradas" }, { value: "saida", label: "Só saídas" }];
const opcoesDe = (rotulos: Readonly<Record<string, string>>) => Object.entries(rotulos).map(([value, label]) => ({ value, label }));

/** O recipiente dos menus que abrem dentro da janela: o `<dialog>` que envolve o formulário. */
export function useDialogoDoFormulario() {
  const [dialogo, setDialogo] = useState<HTMLElement | null>(null);
  return [dialogo, (elemento: HTMLElement | null) => setDialogo(elemento?.closest("dialog") ?? null)] as const;
}

/**
 * O período (Figma 07H, 07M e 07N): o título, o texto do período já resolvido contra hoje e os cinco chips. "Escolher" abre os dois
 * campos de data. O chip marcado fica em verde claro com borda.
 */
export function CaixaDoPeriodo({ titulo = "Período", atalho, de, ate, hoje, erro, desabilitado, aoMudar }: {
  titulo?: string;
  atalho: AtalhoDoModal;
  de: string;
  ate: string;
  hoje: string;
  erro?: string | undefined;
  desabilitado?: boolean;
  aoMudar: (parcial: { atalho: AtalhoDoModal; de: string; ate: string }) => void;
}) {
  const id = useId();
  return <div className={estilos.periodo} data-erro={erro ? "true" : undefined}>
    <div className={estilos.periodoTopo}>
      <strong id={`${id}-titulo`}>{titulo}</strong>
      <span className={estilos.periodoTexto}><Calendar size={14} strokeWidth={1.3} absoluteStrokeWidth aria-hidden="true" /><span aria-live="polite">{textoDoPeriodo(de, ate)}</span></span>
    </div>
    <div className={estilos.chips} role="radiogroup" aria-labelledby={`${id}-titulo`}>
      {CHIPS_DO_PERIODO.map(({ valor, rotulo }) => {
        const Icone = ICONE_DO_PERIODO[valor];
        return <button key={valor} type="button" role="radio" aria-checked={atalho === valor} className={estilos.chip} disabled={desabilitado}
          onClick={() => aoMudar(periodoAoEscolher(valor, hoje, { de, ate }))}>
          <Icone size={16} strokeWidth={1.3} absoluteStrokeWidth aria-hidden="true" />{rotulo}
        </button>;
      })}
    </div>
    {atalho === "personalizado" ? <div className={estilos.datas}>
      <div className={m.campo}>
        <label htmlFor={`${id}-de`}>De</label>
        <div className={m.caixa} data-erro={erro ? "true" : undefined}>
          <span className={m.caixaIcone} aria-hidden="true"><Calendar size={20} strokeWidth={1.3} absoluteStrokeWidth /></span>
          <CampoDeData id={`${id}-de`} rotulo="Início do período" valor={de} max={ate || undefined} desabilitado={Boolean(desabilitado)} aoMudar={(dia) => aoMudar({ atalho, de: dia, ate })}
            semCaixa classeDaEntrada={m.entrada} mostrarErro={false} />
        </div>
      </div>
      <div className={m.campo}>
        <label htmlFor={`${id}-ate`}>Até</label>
        <div className={m.caixa} data-erro={erro ? "true" : undefined}>
          <span className={m.caixaIcone} aria-hidden="true"><Calendar size={20} strokeWidth={1.3} absoluteStrokeWidth /></span>
          <CampoDeData id={`${id}-ate`} rotulo="Fim do período" valor={ate} min={de || undefined} desabilitado={Boolean(desabilitado)} aoMudar={(dia) => aoMudar({ atalho, de, ate: dia })}
            semCaixa classeDaEntrada={m.entrada} mostrarErro={false} />
        </div>
      </div>
    </div> : null}
    {erro ? <span className={m.erro} role="alert">{erro}</span> : null}
  </div>;
}

/** O menu de empresa dos relatórios: "Plugga e Waze" (as duas), Plugga ou Waze. */
export function CampoDeEmpresa({ id, filtros, erro, desabilitado, aoMudar }: {
  id: string; filtros: Pick<Filtros, "empresa">; erro?: string | undefined; desabilitado?: boolean; aoMudar: (escolha: EscolhaDeEmpresa) => void;
}) {
  return <CampoDeSelecao id={id} rotulo="Empresa" icone={Building2} opcoes={OPCOES_DE_EMPRESA} valor={empresaDoRascunho(filtros)} erro={erro ?? null}
    {...(desabilitado ? { desabilitado } : {})} aoMudar={(valor) => aoMudar(valor as EscolhaDeEmpresa)} />;
}

/** O interruptor "Salvar também como modelo da equipe" (Figma 07H). */
function Interruptor({ rotulo, ligado, desabilitado, aoMudar }: { rotulo: string; ligado: boolean; desabilitado: boolean; aoMudar: (ligado: boolean) => void }) {
  const id = useId();
  return <div className={estilos.interruptor}>
    <span id={id}>{rotulo}</span>
    <button type="button" role="switch" aria-checked={ligado} aria-labelledby={id} className={estilos.chave} disabled={desabilitado} onClick={() => aoMudar(!ligado)}><i /></button>
  </div>;
}

/**
 * O corpo do passo 2 do Novo relatório (07H) e do Novo modelo (07N), e da Edição: nome, período, o que analisar, agrupar por, empresa,
 * contar pela data de e os filtros em chips. No modelo, o tipo é um campo (e o período se chama "Período padrão"); no relatório, o
 * tipo já foi escolhido no passo 1 e o interruptor salva também um modelo da equipe.
 */
export function FormularioDoRelatorio({ modo, estado, hoje, desabilitado, tipoEditavel = modo === "modelo", salvarComoModelo, children }: {
  modo: "relatorio" | "modelo";
  estado: EstadoDoRascunho;
  hoje: string;
  desabilitado: boolean;
  /** O campo "Tipo de relatório" (só no Novo modelo). */
  tipoEditavel?: boolean;
  /** O interruptor de salvar também como modelo; sem ele, não aparece (Novo modelo e edição). */
  salvarComoModelo?: { ligado: boolean; aoMudar: (ligado: boolean) => void };
  /** Entra antes do nome: os avisos da janela. */
  children?: ReactNode;
}) {
  const id = useId();
  const [dialogo, referencia] = useDialogoDoFormulario();
  const { rascunho, erros, mudar, mudarFiltros, mudarEmpresa, mudarModelo } = estado;
  const { modelo, filtros } = rascunho;
  const descricao = obterModeloDoRelatorio(modelo);
  const tipo = tipoDoRelatorio(modelo, filtros);
  const agrupamento = agrupamentoDoRelatorio(modelo, filtros);
  const base = baseDoRelatorio(modelo, filtros);
  const rotuloDoNome = modo === "modelo" ? "Nome do modelo" : "Nome do relatório";
  const nome = <CampoDeTexto id={`${id}-nome`} rotulo={rotuloDoNome} icone={FileText} value={rascunho.nome} maxLength={100} autoComplete="off" disabled={desabilitado}
    placeholder={modo === "modelo" ? "Ex.: Fechamento mensal" : "Ex.: Resultado de dezembro"} erro={erros.nome ?? null} onChange={(e) => mudar({ nome: e.target.value })} />;

  return <div ref={referencia} className={estilos.corpo}>
    {children}
    {tipoEditavel ? <div className={estilos.duplas}>
      {nome}
      <CampoDeSelecao id={`${id}-modelo`} rotulo="Tipo de relatório" icone={ICONE_DO_TIPO[modelo]} erro={erros.modelo ?? null} desabilitado={desabilitado}
        opcoes={TIPOS_DE_RELATORIO.map((t) => ({ value: t.id, label: t.nome, icone: ICONE_DO_TIPO[t.id] }))} valor={modelo} aoMudar={(valor) => mudarModelo(valor as ModeloDeRelatorio)} />
    </div> : nome}

    <CaixaDoPeriodo titulo={modo === "modelo" ? "Período padrão" : "Período"} atalho={rascunho.atalho} de={rascunho.de} ate={rascunho.ate} hoje={hoje}
      erro={erros.periodo} desabilitado={desabilitado} aoMudar={mudar} />

    <div className={estilos.duplas}>
      <CampoDeSelecao id={`${id}-tipo`} rotulo="O que analisar" icone={ArrowUpDown} opcoes={OPCOES_DA_ANALISE} valor={tipo || AMBOS} erro={erros.tipo ?? null}
        desabilitado={desabilitado || descricao.tipoFixo !== null} aoMudar={(valor) => mudarFiltros({ tipo: valor === AMBOS ? undefined : (valor as Filtros["tipo"]) })} />
      <CampoDeSelecao id={`${id}-agrupamento`} rotulo="Agrupar por" icone={List} erro={erros.agrupamento ?? null} desabilitado={desabilitado} valor={agrupamento}
        opcoes={opcoesDe(rotulosDosAgrupamentosDoRelatorio).filter(({ value }) => value !== "atraso" || modelo === "abertas")}
        aoMudar={(valor) => mudarFiltros({ agrupamento: valor as Filtros["agrupamento"] })} />
      {agrupamento === "periodo" ? <CampoDeSelecao id={`${id}-janela`} rotulo="Frequência" icone={CalendarDays} erro={erros.janela ?? null} desabilitado={desabilitado}
        opcoes={opcoesDe(rotulosDasJanelasDoRelatorio)} valor={filtros.janela ?? "mes"} aoMudar={(valor) => mudarFiltros({ janela: valor as Filtros["janela"] })} /> : null}
      <CampoDeEmpresa id={`${id}-empresa`} filtros={filtros} erro={erros.empresa} desabilitado={desabilitado} aoMudar={mudarEmpresa} />
      <CampoDeSelecao id={`${id}-base`} rotulo="Contar pela data de" icone={Calendar} erro={erros.base ?? null} desabilitado={desabilitado || descricao.baseFixa !== null}
        opcoes={opcoesDe(rotulosDasBasesDoRelatorio)} valor={base} aoMudar={(valor) => mudarFiltros({ base: valor as Filtros["base"] })} />
    </div>

    <div className={estilos.filtros}>
      <span className={estilos.rotulo}>Filtros</span>
      <ChipsDeFiltro estado={estado} dialogo={dialogo} desabilitado={desabilitado} erros={erros} />
    </div>

    {salvarComoModelo ? <Interruptor rotulo="Salvar também como modelo da equipe" ligado={salvarComoModelo.ligado} desabilitado={desabilitado} aoMudar={salvarComoModelo.aoMudar} /> : null}
  </div>;
}
