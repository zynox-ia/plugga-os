import type { CompanyKey } from "@plugga/shared";
import {
  ArrowDownToLine, ArrowDownUp, Building2, CalendarRange, Clock, CreditCard, FileText, FolderKanban, Landmark, Package,
  Tag, Truck, UserRound, Users, Wallet, Wifi, type LucideIcon,
} from "lucide-react";

import { ROTULO_DA_EMPRESA } from "../../lib/compras";
import { gerarRelatorio, obterModelo, reais, tipoDoRelatorio, type Lancamento, type Modelo, type RelatorioSalvo } from "../../lib/prototipo-relatorios";
import { EmpresaComPonto } from "../suprimentos/empresa";
import styles from "./prototipo-relatorios.module.css";

/** Partes sem estado dos Relatórios do Financeiro (PLU-360), usadas pelo card, pela lista e pela ficha. */

export type Resultado = ReturnType<typeof gerarRelatorio>;
export type ItemDoRelatorio = { relatorio: RelatorioSalvo; resultado: Resultado };

/** O ícone do tipo de análise. */
export const ICONE_DO_MODELO: Record<Modelo, LucideIcon> = {
  categorias: ArrowDownUp, impostos: Landmark, fornecedor: Truck, cliente: UserRound,
  projeto: FolderKanban, fluxo: Wallet, abertas: Clock, comparativo: CalendarRange,
};

/** O ícone da natureza da categoria (a mesma natureza que dá o ícone do card em Lançamentos). */
export const ICONE_DA_NATUREZA: Record<Lancamento["natureza"], LucideIcon> = {
  receita: ArrowDownToLine, material: Package, servico: FileText, telecom: Wifi, aluguel: Building2,
  locacao: Truck, imposto: Landmark, pessoal: Users, tarifa: CreditCard, outros: Tag,
};

export const SEM_EMPRESA = "Todas as empresas";

export const ehEmpresa = (valor: string | undefined): valor is CompanyKey => valor === "plugga" || valor === "waze";
export const nomeDaEmpresa = (valor: string | undefined) => (ehEmpresa(valor) ? ROTULO_DA_EMPRESA[valor] : SEM_EMPRESA);

/** A empresa do relatório com o ponto da cor; sem empresa, o texto só. */
export function EmpresaDoRelatorio({ empresa, curto }: { empresa: string | undefined; curto?: boolean }) {
  return ehEmpresa(empresa) ? <EmpresaComPonto empresa={empresa} curto={curto} /> : <span>{SEM_EMPRESA}</span>;
}

/** "Entradas e saídas por categoria · ● Plugga": o tipo da análise encolhe primeiro, com reticências. */
export function LinhaDoRelatorio({ relatorio, classe }: { relatorio: RelatorioSalvo; classe: string }) {
  const { nome } = obterModelo(relatorio.modelo);
  return <span className={classe} title={`${nome} · ${nomeDaEmpresa(relatorio.filtros.empresa)}`}>
    <span className={styles.reticencias}>{nome}</span><span aria-hidden="true">·</span><EmpresaDoRelatorio empresa={relatorio.filtros.empresa} curto />
  </span>;
}

/** Os números que o card e a lista mostram de um relatório: os dois lados, ou o lado só e a maior categoria. */
export function numerosDoRelatorio({ relatorio, resultado }: ItemDoRelatorio) {
  const tipo = tipoDoRelatorio(relatorio.modelo, relatorio.filtros);
  const linhas = [...resultado.entradas.grupos, ...resultado.saidas.grupos].flatMap(({ linhas: doGrupo }) => doGrupo);
  const lancamentos = linhas.reduce((soma, linha) => soma + linha.lancamentos.length, 0);
  const lado = tipo === "entrada" ? resultado.entradas : resultado.saidas;
  const porCategoria = new Map<string, number>();
  for (const linha of linhas) porCategoria.set(linha.nome, (porCategoria.get(linha.nome) ?? 0) + linha.total);
  const [maior] = [...porCategoria].sort((a, b) => b[1] - a[1]);
  const giro = resultado.entradas.total + resultado.saidas.total;
  return {
    tipo, lancamentos, lado: lado.total,
    maior: maior ? { nome: maior[0], parte: lado.total ? maior[1] / lado.total : 0 } : null,
    parteDasEntradas: giro ? resultado.entradas.total / giro : 0.5,
  };
}

export const porcento = (parte: number) => `${Math.round(parte * 100)}%`.replace("-", "−");

/** O valor com o sinal do sentido: "+ R$ 1.000,00" ou "− R$ 1.000,00". */
export const comSinal = (item: Pick<Lancamento, "tipo" | "valor">) => `${item.tipo === "entrada" ? "+" : "−"} ${reais(item.valor)}`;

export function EstadoVazio({ icone: Icone, titulo, texto }: { icone: LucideIcon; titulo: string; texto: string }) {
  return <div className="lista-negocios-vazia" role="status">
    <div className="lista-negocios-vazia-icone" aria-hidden="true"><Icone size={20} /></div>
    <h3 className="lista-negocios-vazia-titulo">{titulo}</h3><p className="lista-negocios-vazia-desc">{texto}</p>
  </div>;
}
