import { Cable, CircuitBoard, Package, Plug, PlugZap, SolarPanel, Wrench, Zap, type LucideIcon } from "lucide-react";

import { iniciais } from "../../lib/centro-de-custo";
import styles from "./ilustracoes-do-projeto.module.css";

/**
 * A identidade da ficha do projeto (PLU-362): o avatar do cliente (as iniciais no círculo da marca) e o ícone
 * pequeno do tipo de material. Decorativos: o texto ao lado diz o que é (aria-hidden). Sem estado e sem ids,
 * servem ao servidor e ao cliente.
 */

// ---------------------------------------------------------------- avatar do cliente

/** O avatar do cliente, para identificar de relance: as iniciais no círculo com o gradiente da marca. */
export function AvatarDoCliente({ nome, tamanho = 40, className = "" }: { nome: string; tamanho?: number; className?: string }) {
  const tam = { inlineSize: tamanho, blockSize: tamanho, fontSize: Math.round(tamanho * 0.36) };
  return <span className={`${styles.avatar} ${styles.iniciais} ${className}`} style={tam} aria-hidden="true">{iniciais(nome)}</span>;
}

// ---------------------------------------------------------------- ícone do material

type TipoDeMaterial = "cabo" | "conector" | "fixacao" | "modulo" | "inversor" | "quadro" | "eletroduto" | "carregador" | "caixa";

export function tipoDoMaterial(nome: string): TipoDeMaterial {
  const n = nome.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase();
  if (/eletroduto/.test(n)) return "eletroduto";
  if (/cabo/.test(n)) return "cabo";
  if (/mc4|conector/.test(n)) return "conector";
  if (/fixacao|estrutura|trilho/.test(n)) return "fixacao";
  if (/modulo/.test(n)) return "modulo";
  if (/inversor/.test(n)) return "inversor";
  if (/string|dps|quadro|disjuntor/.test(n)) return "quadro";
  if (/carregador/.test(n)) return "carregador";
  return "caixa";
}

const ICONE_DO_MATERIAL: Record<TipoDeMaterial, LucideIcon> = {
  cabo: Cable, conector: Plug, fixacao: Wrench, modulo: SolarPanel, inversor: Zap, quadro: CircuitBoard, eletroduto: Cable, carregador: PlugZap, caixa: Package,
};

/** O ícone pequeno do tipo do item (cabo, conector, fixação, módulo, inversor…), para as linhas do material e das compras. */
export function IconeDoMaterial({ nome, size = 16 }: { nome: string; size?: number }) {
  const Icone = ICONE_DO_MATERIAL[tipoDoMaterial(nome)];
  return <Icone size={size} aria-hidden="true" />;
}
