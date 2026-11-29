import type { CompanyKey, NaturezaDeCategoria } from "@plugga/shared";
import {
  ArrowDownToLine, ArrowDownUp, Building2, CalendarRange, Clock, CreditCard, FileText, FolderKanban, Landmark, Package,
  Tag, Truck, UserRound, Users, Wallet, Wifi, type LucideIcon,
} from "lucide-react";

import { ROTULO_DA_EMPRESA } from "../../lib/compras";
import { empresaUnica, obterModelo, type Filtros, type Modelo } from "../../lib/relatorios";
import { EmpresaComPonto } from "../suprimentos/empresa";
import styles from "./relatorios.module.css";

/** Partes sem estado dos Relatórios do Financeiro (PLU-360), usadas pelo card, pela lista e pela ficha. */

/** O ícone do tipo de análise. */
export const ICONE_DO_MODELO: Record<Modelo, LucideIcon> = {
  categorias: ArrowDownUp, impostos: Landmark, fornecedor: Truck, cliente: UserRound,
  projeto: FolderKanban, fluxo: Wallet, abertas: Clock, comparativo: CalendarRange,
};

/** O ícone da natureza da categoria (a mesma natureza que dá o ícone do card em Lançamentos). */
export const ICONE_DA_NATUREZA: Record<NaturezaDeCategoria, LucideIcon> = {
  receita: ArrowDownToLine, material: Package, servico: FileText, telecom: Wifi, aluguel: Building2,
  locacao: Truck, imposto: Landmark, pessoal: Users, tarifa: CreditCard, outros: Tag,
};

export const SEM_EMPRESA = "Todas as empresas";

export const ehEmpresa = (valor: string | undefined): valor is CompanyKey => valor === "plugga" || valor === "waze";
export const nomeDaEmpresa = (valor: string | undefined) => (ehEmpresa(valor) ? ROTULO_DA_EMPRESA[valor] : SEM_EMPRESA);

/** A empresa do relatório com o ponto da cor; sem empresa (ou com as duas), o texto só. */
export function EmpresaDoRelatorio({ filtros, curto }: { filtros: Pick<Filtros, "empresa">; curto?: boolean }) {
  const empresa = empresaUnica(filtros);
  return empresa ? <EmpresaComPonto empresa={empresa} curto={curto} /> : <span>{SEM_EMPRESA}</span>;
}

/** "Entradas e saídas por categoria · ● Plugga": o tipo da análise encolhe primeiro, com reticências. */
export function LinhaDoRelatorio({ modelo, filtros, classe }: { modelo: Modelo; filtros: Pick<Filtros, "empresa">; classe: string }) {
  const { nome } = obterModelo(modelo);
  return <span className={classe} title={`${nome} · ${nomeDaEmpresa(empresaUnica(filtros))}`}>
    <span className={styles.reticencias}>{nome}</span><span aria-hidden="true">·</span><EmpresaDoRelatorio filtros={filtros} curto />
  </span>;
}

export function EstadoVazio({ icone: Icone, titulo, texto }: { icone: LucideIcon; titulo: string; texto: string }) {
  return <div className="lista-negocios-vazia" role="status">
    <div className="lista-negocios-vazia-icone" aria-hidden="true"><Icone size={20} /></div>
    <h3 className="lista-negocios-vazia-titulo">{titulo}</h3><p className="lista-negocios-vazia-desc">{texto}</p>
  </div>;
}
