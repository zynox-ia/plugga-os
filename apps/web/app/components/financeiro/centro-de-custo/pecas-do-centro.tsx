"use client";

import type { CompanyKey, SituacaoDoProjeto } from "@plugga/shared";
import { ArrowDown, ArrowUpRight, Building, ChevronLeft, ChevronRight, CircleAlert, Download, Ellipsis, Eye, FileSpreadsheet, FileText, PlugZap, SolarPanel, Wrench, Zap, type LucideIcon } from "lucide-react";

import {
  iconeDoProjeto,
  riscosDoResultado,
  ROTULO_CURTO_DA_EMPRESA,
  textoDoRodape,
  tomDoResultado,
  valorDoCentro,
  type FormatoDoResumo,
  type IconeDoProjeto,
} from "../../../lib/centro-de-custo-tela";
import { ROTULO_DA_SITUACAO, type Projeto, type ResumoDoProjeto } from "../../../lib/centro-de-custo";
import { MenuDeAcoes, type ItemDoMenu } from "../../clientes/base/menu-de-acoes";
import estilos from "./pecas-do-centro.module.css";

export const ICONE = { strokeWidth: 1.3, absoluteStrokeWidth: true, "aria-hidden": true } as const;

const ICONE_DO_PROJETO: Record<IconeDoProjeto, LucideIcon> = { solar: SolarPanel, energia: Zap, eletroposto: PlugZap, manutencao: Wrench, predio: Building };

/** O ícone do tipo do projeto (energia solar, gestão de energia, eletroposto, manutenção ou prédio). */
export function IconeDoTipo({ projeto, size }: { projeto: Pick<Projeto, "tipo">; size: number }) {
  const Icone = ICONE_DO_PROJETO[iconeDoProjeto(projeto)];
  return <Icone size={size} {...ICONE} />;
}

/** O selo da situação: `claro` (branco, sobre a capa do card) ou `suave` (tingido, na Lista e nos cards do cliente). */
export function SeloDaSituacao({ situacao, tom = "suave" }: { situacao: SituacaoDoProjeto; tom?: "claro" | "suave" }) {
  return <span className={estilos.selo} data-situacao={situacao} data-tom={tom}><i aria-hidden="true" />{ROTULO_DA_SITUACAO[situacao]}</span>;
}

export function EmpresaPonto({ empresa }: { empresa: CompanyKey }) {
  return <span className={estilos.empresa}><i data-empresa={empresa} aria-hidden="true" />{ROTULO_CURTO_DA_EMPRESA[empresa]}</span>;
}

/** "Energia solar · • Waze", a linha de baixo do nome do projeto. */
export function TipoEEmpresa({ projeto }: { projeto: Pick<Projeto, "tipo" | "empresa"> }) {
  return <span className={estilos.tipoEEmpresa}><span>{projeto.tipo} ·</span><EmpresaPonto empresa={projeto.empresa} /></span>;
}

/**
 * O gráfico em riscos do resultado: de tudo que se mexeu (o maior entre gasto e recebido), a parte que o recebido já cobre do gasto, a sobra
 * (verde) ou a falta (vermelha). Sem movimento, os riscos ficam apagados. O texto alternativo diz os números. `sobre` é para o fundo escuro.
 */
export function RiscosDoResultado({ resumo, alto = false, sobre = "claro" }: { resumo: Pick<ResumoDoProjeto, "gasto" | "recebido">; alto?: boolean; sobre?: "claro" | "escuro" }) {
  const r = riscosDoResultado(resumo);
  const saldo = resumo.recebido - resumo.gasto;
  const texto = r === null
    ? "Sem movimento: nada recebido nem gasto."
    : `Gasto ${valorDoCentro(resumo.gasto)} e recebido ${valorDoCentro(resumo.recebido)}: ${saldo >= 0 ? `sobram ${valorDoCentro(saldo)}` : `faltam ${valorDoCentro(-saldo)}`}.`;
  const parte = (tipo: "coberto" | "sobra" | "falta", fatia: number) => fatia > 0 ? <span key={tipo} className={estilos.risco} data-parte={tipo} style={{ flexGrow: Math.round(fatia * 1000) }} /> : null;
  return <span className={estilos.riscos} data-alto={alto ? "true" : undefined} data-sobre={sobre} role="img" aria-label={texto}>
    {r === null ? <span className={estilos.risco} data-parte="vazio" style={{ flexGrow: 1 }} /> : <>{parte("coberto", r.coberto)}{parte("sobra", r.sobra)}{parte("falta", r.falta)}</>}
  </span>;
}

/** O selo do resultado, com a seta: verde quando sobra, vermelho quando falta, neutro com "—" quando o projeto não se mexeu. */
export function SeloDoResultado({ centavos, semMovimento, compacto = false }: { centavos: number; semMovimento: boolean; compacto?: boolean }) {
  if (semMovimento) return <span className={estilos.resultado} data-tom="neutro" data-compacto={compacto ? "true" : undefined}><b>—</b></span>;
  const tom = tomDoResultado(centavos);
  const Seta = tom === "negativo" ? ArrowDown : ArrowUpRight;
  return <span className={estilos.resultado} data-tom={tom} data-compacto={compacto ? "true" : undefined}><Seta size={compacto ? 14 : 16} {...ICONE} /><b>{valorDoCentro(centavos)}</b></span>;
}

/** "Acima do orçamento", em vermelho, com o alerta. */
export function AvisoAcimaDoOrcamento() {
  return <span className={estilos.acima}><CircleAlert size={12} {...ICONE} />Acima do orçamento</span>;
}

type AcoesDoProjeto = { aoVer: (p: Projeto) => void; aoExportar: (p: Projeto, formato: FormatoDoResumo) => void };

export function itensDoMenuDoProjeto(p: Projeto, a: AcoesDoProjeto): ItemDoMenu[] {
  return [
    { rotulo: "Ver detalhes", icone: Eye, aoEscolher: () => a.aoVer(p) },
    { rotulo: "Baixar resumo em PDF", icone: FileText, aoEscolher: () => a.aoExportar(p, "pdf") },
    { rotulo: "Baixar resumo em CSV", icone: FileSpreadsheet, aoEscolher: () => a.aoExportar(p, "csv") },
  ];
}

/** O olho (abre os detalhes) e o menu "…" da linha ou do card. */
export function AcoesDoProjeto({ projeto, acoes, classe }: { projeto: Projeto; acoes: AcoesDoProjeto; classe?: string | undefined }) {
  return <span className={`${estilos.acoes} ${classe ?? ""}`}>
    <button type="button" className={estilos.iconeDeAcao} aria-label={`Ver os detalhes de ${projeto.nome}`} title="Ver detalhes" onClick={(e) => { e.stopPropagation(); acoes.aoVer(projeto); }}><Eye size={16} {...ICONE} /></button>
    <MenuDeAcoes rotulo={`Ações de ${projeto.nome}`} gatilho={<button type="button" className={estilos.iconeDeAcao} aria-label={`Mais ações de ${projeto.nome}`} onClick={(e) => e.stopPropagation()}><Ellipsis size={16} {...ICONE} /></button>} itens={itensDoMenuDoProjeto(projeto, acoes)} />
  </span>;
}

/** O menu "…" do cliente aberto: baixa o resumo de todos os projetos dele. */
export function itensDoMenuDoCliente(aoExportar: (formato: FormatoDoResumo) => void): ItemDoMenu[] {
  return [
    { rotulo: "Baixar resumo em PDF", icone: Download, aoEscolher: () => aoExportar("pdf") },
    { rotulo: "Baixar resumo em CSV", icone: FileSpreadsheet, aoEscolher: () => aoExportar("csv") },
  ];
}

/** "Mostrando 1–6 de 8" e a troca de página (só quando há mais de uma). `solto` é o rodapé dos Cards, num vidro próprio. */
export function RodapeDaLista({ pagina, paginas, mostradas, total, tamanho, solto = false, aoMudarPagina }: {
  pagina: number; paginas: number; mostradas: number; total: number; tamanho: number; solto?: boolean; aoMudarPagina: (pagina: number) => void;
}) {
  return <nav className={estilos.rodape} data-solto={solto ? "true" : undefined} aria-label="Paginação dos projetos">
    <span role="status">{textoDoRodape(pagina, mostradas, total, tamanho)}</span>
    {paginas > 1 ? <span className={estilos.paginas}>
      <button type="button" aria-label="Página anterior" disabled={pagina <= 1} onClick={() => aoMudarPagina(pagina - 1)}><ChevronLeft size={16} {...ICONE} /></button>
      <b aria-current="page">{pagina} de {paginas}</b>
      <button type="button" aria-label="Próxima página" disabled={pagina >= paginas} onClick={() => aoMudarPagina(pagina + 1)}><ChevronRight size={16} {...ICONE} /></button>
    </span> : null}
  </nav>;
}
