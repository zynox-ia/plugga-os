import { Cable, CircuitBoard, Package, Plug, PlugZap, SolarPanel, Wrench, Zap, type LucideIcon } from "lucide-react";
import type { SVGProps } from "react";

import { iniciais, type ClienteDoProjeto } from "../../lib/prototipo-centro-de-custo";
import styles from "./ilustracoes-do-projeto.module.css";

/**
 * A identidade da ficha do projeto (PLU-362): o avatar do cliente (uma ilustração própria em SVG, só na
 * paleta, nunca a foto de alguém; sem ela, as iniciais) e o ícone pequeno do tipo de material. Decorativos: o
 * texto ao lado diz o que é (aria-hidden). Sem estado e sem ids, servem ao servidor e ao cliente.
 */

const AZUL = "#0066CC";
const CIANO_CLARO = "#BAE6FD";
const GELO = "#F0F8FF";
const ROSTO = "#DCEFFC";
const MARINHO = "#0F294A";
const MARINHO_MEDIO = "#143660";
const MARINHO_FUNDO = "#0A192F";

const Svg = ({ viewBox, children, ...resto }: SVGProps<SVGSVGElement>) =>
  <svg viewBox={viewBox} aria-hidden="true" focusable="false" {...resto}>{children}</svg>;


// ---------------------------------------------------------------- avatar do cliente

/** A ilustração do avatar de exemplo: uma pessoa em duotom da marca (não é foto). */
function AvatarIlustrado() {
  return <Svg viewBox="0 0 64 64">
    <circle cx="50" cy="13" r="7" fill="#fff" opacity=".55" />
    <path d="M8 66c2-13 12-19.5 24-19.5S54 53 56 66Z" fill={AZUL} />
    <path d="M25.5 47.2 32 55l6.5-7.8" fill={GELO} />
    <path d="M29.5 49.6 32 55l2.5-5.4" fill={MARINHO} />
    <rect x="27.6" y="37.5" width="8.8" height="10.5" rx="3.6" fill={CIANO_CLARO} />
    <ellipse cx="20.6" cy="29" rx="2.3" ry="3" fill={CIANO_CLARO} /><ellipse cx="43.4" cy="29" rx="2.3" ry="3" fill={CIANO_CLARO} />
    <ellipse cx="32" cy="28.5" rx="11.2" ry="12.6" fill={ROSTO} />
    <path d="M20.5 27.5C20 18 25 14 32.3 14 39.8 14 44 18.6 43.6 26.5c-2.6-4.2-7.4-6-12.4-5.2-4.3.7-7.6 2.8-10.7 6.2Z" fill={MARINHO_MEDIO} />
    <path d="M24 37c2.4 3.8 5 5 8 5s5.6-1.2 8-5c-1.6 1-4.4 1.6-8 1.6S25.6 38 24 37Z" fill={MARINHO_MEDIO} opacity=".9" />
    <circle cx="27.6" cy="29" r="1.25" fill={MARINHO_FUNDO} /><circle cx="36.4" cy="29" r="1.25" fill={MARINHO_FUNDO} />
    <path d="M29.6 34.4c1.4.9 3.4.9 4.8 0" stroke={MARINHO_FUNDO} strokeWidth="1.2" fill="none" strokeLinecap="round" />
  </Svg>;
}

/** O avatar do cliente, para identificar de relance: a imagem quando houver; sem ela, as iniciais no círculo com o gradiente da marca. */
export function AvatarDoCliente({ cliente, tamanho = 40, className = "" }: { cliente: ClienteDoProjeto; tamanho?: number; className?: string }) {
  const tam = { inlineSize: tamanho, blockSize: tamanho, fontSize: Math.round(tamanho * 0.36) };
  if (cliente.avatar) return <span className={`${styles.avatar} ${className}`} style={tam} aria-hidden="true"><AvatarIlustrado /></span>;
  return <span className={`${styles.avatar} ${styles.iniciais} ${className}`} style={tam} aria-hidden="true">{iniciais(cliente.nome)}</span>;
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
