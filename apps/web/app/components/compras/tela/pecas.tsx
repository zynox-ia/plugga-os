"use client";

import { etapasDeCompra, type CategoriaDeFornecedor, type CategoriaDeItemDeEstoque, type CompanyKey, type EtapaDeCompra, type PedidoDeCompraResumo } from "@plugga/shared";
import { Banknote, BriefcaseBusiness, Check, CircleCheck, CircleAlert, ClipboardList, Clock, CreditCard, HardHat, MapPin, Package, PlugZap, Settings, ShieldCheck, SolarPanel, Wrench, type LucideIcon } from "lucide-react";

import { COR_DA_EMPRESA } from "../../../lib/compras";
import { prazoCurto, ROTULO_DA_ETAPA_NA_TRILHA } from "../../../lib/compras-tela";
import estilos from "./pecas.module.css";

export const ICONE = { strokeWidth: 1.4, absoluteStrokeWidth: true, "aria-hidden": true } as const;

export const ICONE_DA_ETAPA: Record<EtapaDeCompra, LucideIcon> = {
  pedido_gerado: ClipboardList,
  analise_estoque: Package,
  cotacoes: Banknote,
  aprovacao_compra: ShieldCheck,
  pagamento: CreditCard,
  retirada: MapPin,
  concluido: CircleCheck,
};

export const ICONE_DA_CATEGORIA: Record<CategoriaDeItemDeEstoque | CategoriaDeFornecedor, LucideIcon> = {
  kit_solar: SolarPanel,
  material_eletrico: PlugZap,
  material_de_obra: HardHat,
  ferramenta: Wrench,
  escritorio: BriefcaseBusiness,
  servico: Settings,
  outros: Package,
};

/** A categoria do primeiro item; categoria nova no cadastro cai no pacote. */
export const iconeDaCategoria = (categoria: string | null | undefined): LucideIcon =>
  (ICONE_DA_CATEGORIA as Record<string, LucideIcon>)[categoria ?? ""] ?? Package;

/** O quadrado do ícone da categoria do pedido; atrasado fica rosado. */
export function IconeDoPedido({ categoria, atrasado, tamanho = 34 }: { categoria: string | null | undefined; atrasado?: boolean; tamanho?: 34 | 36 }) {
  const Icone = iconeDaCategoria(categoria);
  return <span className={estilos.icone} data-atrasado={atrasado ? "true" : undefined} data-tamanho={tamanho} aria-hidden="true"><Icone size={17} {...ICONE} /></span>;
}

export function Empresa({ empresa, curta = true }: { empresa: CompanyKey; curta?: boolean }) {
  return <span className={estilos.empresa}><i style={{ background: COR_DA_EMPRESA[empresa] }} aria-hidden="true" />{empresa === "waze" ? (curta ? "Waze" : "Waze Energia") : "Plugga"}</span>;
}

const TEXTO_DO_TOM = { normal: "Prazo", hoje: "Prazo", atrasado: "Atrasado", concluido: "Concluído em", cancelado: "" } as const;

export function Prazo({ pedido }: { pedido: Parameters<typeof prazoCurto>[0] }) {
  const prazo = prazoCurto(pedido);
  if (!prazo) return <span className={estilos.semPrazo}>Sem prazo</span>;
  const Icone = prazo.tom === "concluido" ? Check : prazo.tom === "atrasado" || prazo.tom === "cancelado" ? CircleAlert : Clock;
  return <span className={estilos.prazo} data-tom={prazo.tom}>
    <Icone size={12} {...ICONE} />
    {TEXTO_DO_TOM[prazo.tom] && prazo.tom !== "hoje" ? <span className={estilos.soLeitor}>{TEXTO_DO_TOM[prazo.tom]} </span> : null}
    {prazo.texto}
  </span>;
}

/** Os sete traços da coluna Etapa da lista. */
export function Tracos({ etapa, cancelado }: { etapa: PedidoDeCompraResumo["etapa"]; cancelado: boolean }) {
  const ate = etapasDeCompra.indexOf(etapa);
  return <span className={estilos.tracos} data-cancelado={cancelado ? "true" : undefined} aria-hidden="true">
    {etapasDeCompra.map((e, i) => <i key={e} data-cheio={i <= ate ? "true" : undefined} />)}
  </span>;
}

export { ROTULO_DA_ETAPA_NA_TRILHA };
