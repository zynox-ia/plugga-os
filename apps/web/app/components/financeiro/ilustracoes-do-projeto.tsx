import type { SVGProps } from "react";

import { iniciais, type ClienteDoProjeto, type Projeto } from "../../lib/prototipo-centro-de-custo";
import styles from "./ilustracoes-do-projeto.module.css";

/**
 * As ilustrações da ficha do projeto (PLU-362, direção B): SVG próprio, inline, só nas cores da paleta
 * (azul, marinho, ciano da marca e neutros). Nenhuma foto, nenhuma imagem externa. Decorativas: o texto ao
 * lado diz o que é (aria-hidden). Sem estado e sem ids, servem ao servidor e ao cliente.
 */

const AZUL = "#0066CC";
const AZUL_VIVO = "#0077FF";
const AZUL_ESCURO = "#004DA8";
const CIANO = "#33B5FF";
const CIANO_FORTE = "#00A3FF";
const CIANO_CLARO = "#BAE6FD";
const GELO = "#F0F8FF";
const ROSTO = "#DCEFFC";
const MARINHO = "#0F294A";
const MARINHO_MEDIO = "#143660";
const MARINHO_FUNDO = "#0A192F";

const Svg = ({ viewBox, children, ...resto }: SVGProps<SVGSVGElement>) =>
  <svg viewBox={viewBox} aria-hidden="true" focusable="false" {...resto}>{children}</svg>;

const sombra = (cx: number, cy: number, rx: number) => <ellipse cx={cx} cy={cy} rx={rx} ry="3" fill={MARINHO_FUNDO} opacity=".1" />;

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

// ---------------------------------------------------------------- tipo do projeto (sobre fundo azul)

type TipoDeProjeto = "usina" | "carport" | "eletroposto" | "om" | "gestao";

export function tipoDoProjeto(p: Pick<Projeto, "nome" | "tipo">): TipoDeProjeto {
  if (/carport/i.test(p.nome)) return "carport";
  if (/eletroposto/i.test(p.tipo)) return "eletroposto";
  if (/opera[cç][aã]o|manuten/i.test(p.tipo)) return "om";
  if (/gest[aã]o/i.test(p.tipo)) return "gestao";
  return "usina";
}

const painel = (d: string, linhas: string) => <>
  <path d={d} fill="#fff" />
  <path d={linhas} stroke={AZUL_VIVO} strokeWidth="1.3" opacity=".75" />
</>;

/** O desenho do tipo do projeto, em branco e ciano, para ficar sobre o azul da marca. */
export function IlustracaoDoTipo({ projeto, className }: { projeto: Pick<Projeto, "nome" | "tipo">; className?: string }) {
  const tipo = tipoDoProjeto(projeto);
  if (tipo === "carport") return <Svg viewBox="0 0 64 64" className={className}>
    {painel("M6 20 34 12l24 8-28 8Z", "M15 17.4 39 25.6M24 14.8l24 8.2M20 24.3l28-8.3")}
    <path d="M12 27v26M52 22v24" stroke={CIANO_CLARO} strokeWidth="2.4" strokeLinecap="round" />
    <path d="M18 46c0-3 2-5 5-5.5l3-5c.8-1.4 2-2 3.6-2h9c1.6 0 2.8.6 3.6 2l3 5c3 .5 5 2.5 5 5.5v4H18Z" fill={CIANO_CLARO} />
    <circle cx="25.5" cy="50.5" r="3.6" fill={MARINHO_FUNDO} /><circle cx="43" cy="50.5" r="3.6" fill={MARINHO_FUNDO} />
    <path d="M28.5 40.5l2.2-3.5h7.8l2.2 3.5Z" fill={AZUL} />
  </Svg>;
  if (tipo === "eletroposto") return <Svg viewBox="0 0 64 64" className={className}>
    <rect x="16" y="9" width="22" height="44" rx="5" fill="#fff" />
    <rect x="20" y="14" width="14" height="10" rx="2" fill={AZUL} />
    <path d="m28 27-4 7h4l-2 6 6-8h-4l2-5Z" fill={AZUL_VIVO} />
    <path d="M12 54h30" stroke={CIANO_CLARO} strokeWidth="2.4" strokeLinecap="round" />
    <path d="M38 30c8 0 10 4 10 10v6" stroke={CIANO_CLARO} strokeWidth="2.6" fill="none" strokeLinecap="round" />
    <rect x="44" y="45" width="8" height="9" rx="2" fill={CIANO_CLARO} />
  </Svg>;
  if (tipo === "om") return <Svg viewBox="0 0 64 64" className={className}>
    {painel("M6 40 28 29l24 9-22 11Z", "M13.3 36.3 37 45.6M20.6 32.6l24 9.1M17 44.6 41 33.4")}
    <path d="M41.5 7.5a9 9 0 0 0-8.6 11.6L20 32a3.2 3.2 0 1 0 4.5 4.5L37.4 23.6A9 9 0 0 0 49 15l-5.5 3-4.5-4.5 3-5.5Z" fill={CIANO_CLARO} stroke="#fff" strokeWidth="1.4" strokeLinejoin="round" />
  </Svg>;
  if (tipo === "gestao") return <Svg viewBox="0 0 64 64" className={className}>
    <rect x="9" y="11" width="46" height="38" rx="6" fill="#fff" />
    <path d="M17 40V31M26 40V25M35 40V29M44 40V19" stroke={AZUL} strokeWidth="4.5" strokeLinecap="round" />
    <path d="M17 24l9-6 9 4 10-8" stroke={CIANO_FORTE} strokeWidth="2" fill="none" strokeLinecap="round" strokeLinejoin="round" />
    <path d="M24 55h16M32 49v6" stroke={CIANO_CLARO} strokeWidth="2.4" strokeLinecap="round" />
  </Svg>;
  return <Svg viewBox="0 0 64 64" className={className}>
    <circle cx="48" cy="15" r="6.5" fill={CIANO_CLARO} />
    <path d="M48 3.5v3M48 23.5v3M36.5 15h3M56.5 15h3M39.9 6.9l2 2M54.1 21.1l2 2M56.1 6.9l-2 2" stroke={CIANO_CLARO} strokeWidth="2" strokeLinecap="round" />
    <ellipse cx="32" cy="55.5" rx="22" ry="3.2" fill={MARINHO_FUNDO} opacity=".22" />
    <path d="M20 43v11M44 31v17" stroke={CIANO_CLARO} strokeWidth="2.4" strokeLinecap="round" />
    {painel("M7 38 31 26l26 10-24 12Z", "M15 34l25.7 10.3M23 30l25.7 10.3M19 43l25-12.3")}
  </Svg>;
}

// ---------------------------------------------------------------- material (sobre fundo claro)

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

/** O desenho do item, para o inventário e os pedidos: cabo no carretel, conector MC4, kit de fixação, módulo, inversor… */
export function IlustracaoDoMaterial({ nome, className }: { nome: string; className?: string }) {
  const tipo = tipoDoMaterial(nome);
  const p = { viewBox: "0 0 64 64", className };
  if (tipo === "cabo") return <Svg {...p}>
    {sombra(33, 56, 22)}
    <ellipse cx="21" cy="31" rx="8" ry="19" fill={MARINHO_MEDIO} />
    <path d="M21 12h22v38H21Z" fill={MARINHO} />
    <path d="M23 17c7 2 13 2 20 0M23 23c7 2 13 2 20 0M23 29c7 2 13 2 20 0M23 35c7 2 13 2 20 0M23 41c7 2 13 2 20 0" stroke={CIANO} strokeWidth="2.2" fill="none" opacity=".9" />
    <ellipse cx="43" cy="31" rx="8" ry="19" fill={AZUL} /><ellipse cx="43" cy="31" rx="4.6" ry="11" fill={AZUL_ESCURO} /><ellipse cx="43" cy="31" rx="2" ry="4.6" fill={GELO} />
    <path d="M27 48c-4 4-10 5-16 3" stroke={MARINHO} strokeWidth="2.6" fill="none" strokeLinecap="round" />
  </Svg>;
  if (tipo === "conector") return <Svg {...p}>
    {sombra(32, 55, 22)}
    <g transform="rotate(-24 32 32)">
      <path d="M2 31h9" stroke={MARINHO} strokeWidth="3.2" strokeLinecap="round" />
      <rect x="10" y="25" width="21" height="12" rx="5" fill={MARINHO} /><path d="M16 25v12M20 25v12" stroke={CIANO} strokeWidth="1.2" opacity=".7" />
      <rect x="30" y="27" width="6" height="8" rx="1.5" fill={CIANO_CLARO} />
      <rect x="35" y="25.5" width="19" height="11" rx="4.5" fill={AZUL} /><path d="M45 25.5v11M49 25.5v11" stroke={GELO} strokeWidth="1.2" opacity=".6" />
      <path d="M53 31h9" stroke={AZUL} strokeWidth="3.2" strokeLinecap="round" />
    </g>
  </Svg>;
  if (tipo === "fixacao") return <Svg {...p}>
    <path d="M4 50c5-4 9-4 14 0s9 4 14 0 9-4 14 0 9 4 14 0v8H4Z" fill={CIANO_CLARO} />
    <path d="M4 50c5-4 9-4 14 0s9 4 14 0 9-4 14 0 9 4 14 0" stroke={CIANO} strokeWidth="1.6" fill="none" />
    <path d="M16 49V36h5v-4M44 49V36h5v-4" fill="none" stroke={MARINHO} strokeWidth="3.2" strokeLinecap="round" strokeLinejoin="round" />
    <rect x="6" y="24" width="52" height="8" rx="2" fill={AZUL} /><path d="M6 27.5h52" stroke={GELO} strokeWidth="1" opacity=".55" />
    <circle cx="18.5" cy="28" r="1.4" fill={GELO} /><circle cx="46.5" cy="28" r="1.4" fill={GELO} />
    <rect x="24" y="12" width="16" height="9" rx="2" fill={MARINHO_MEDIO} /><path d="M28 12v9M32 12v9M36 12v9" stroke={CIANO} strokeWidth="1" opacity=".7" />
  </Svg>;
  if (tipo === "modulo") return <Svg {...p}>
    {sombra(32, 56, 22)}
    <path d="M9 40 33 14l22 14-24 24Z" fill={MARINHO} />
    <path d="M17 31.3l22.8 13.9M25 22.7l22.8 13.9M16.3 46.3l24-25.4M23.7 49.2 47.3 24.1" stroke={CIANO} strokeWidth="1.2" opacity=".8" />
    <path d="M9 40 33 14l22 14-24 24Z" fill="none" stroke={CIANO_CLARO} strokeWidth="1.6" />
  </Svg>;
  if (tipo === "inversor") return <Svg {...p}>
    {sombra(32, 57, 20)}
    <path d="M14 12h30l6 4v38H20l-6-4Z" fill={AZUL_ESCURO} /><path d="M14 12h30v38H14Z" fill={AZUL} />
    <rect x="20" y="18" width="18" height="10" rx="2" fill={MARINHO_FUNDO} />
    <path d="M23 25l3-3 3 2 4-4 2 2" stroke={CIANO} strokeWidth="1.4" fill="none" strokeLinecap="round" strokeLinejoin="round" />
    <circle cx="22" cy="34" r="1.6" fill={CIANO_CLARO} /><circle cx="27" cy="34" r="1.6" fill={CIANO_CLARO} />
    <path d="M20 40h18M20 44h18" stroke={GELO} strokeWidth="1.4" opacity=".5" strokeLinecap="round" />
    <path d="M22 50v6M36 50v6" stroke={MARINHO} strokeWidth="2.4" strokeLinecap="round" />
  </Svg>;
  if (tipo === "quadro") return <Svg {...p}>
    {sombra(32, 57, 20)}
    <rect x="13" y="12" width="38" height="42" rx="4" fill={GELO} stroke={AZUL} strokeWidth="2" />
    <rect x="18" y="20" width="28" height="12" rx="2" fill={CIANO_CLARO} />
    <rect x="21" y="22" width="4" height="8" rx="1" fill={MARINHO} /><rect x="27.5" y="22" width="4" height="8" rx="1" fill={MARINHO} />
    <rect x="34" y="22" width="4" height="8" rx="1" fill={MARINHO} /><rect x="40" y="22" width="3" height="8" rx="1" fill={MARINHO} />
    <path d="M33 37l-5 8h5l-2 6 6-9h-5l2-5Z" fill={AZUL} />
  </Svg>;
  if (tipo === "eletroduto") return <Svg {...p}>
    {sombra(32, 56, 22)}
    <ellipse cx="32" cy="34" rx="22" ry="17" fill="none" stroke={MARINHO_MEDIO} strokeWidth="7" />
    <ellipse cx="32" cy="34" rx="22" ry="17" fill="none" stroke={CIANO} strokeWidth="7" strokeDasharray="1.6 3.4" opacity=".55" />
    <ellipse cx="32" cy="34" rx="12" ry="8.5" fill="none" stroke={AZUL} strokeWidth="6" />
    <path d="M52 42c4 3 7 7 8 11" stroke={MARINHO_MEDIO} strokeWidth="7" strokeLinecap="round" fill="none" />
  </Svg>;
  if (tipo === "carregador") return <Svg {...p}>
    {sombra(30, 57, 18)}
    <rect x="17" y="8" width="24" height="46" rx="5" fill={AZUL} />
    <rect x="21" y="13" width="16" height="10" rx="2" fill={MARINHO_FUNDO} />
    <path d="m30 27-4 7h4l-2 6 6-8h-4l2-5Z" fill={CIANO_CLARO} />
    <path d="M41 30c8 0 10 4 10 10v6" stroke={MARINHO} strokeWidth="2.6" fill="none" strokeLinecap="round" />
    <rect x="47" y="45" width="8" height="9" rx="2" fill={MARINHO} />
  </Svg>;
  return <Svg {...p}>
    {sombra(32, 56, 22)}
    <path d="M32 10 54 21v24L32 56 10 45V21Z" fill={CIANO_FORTE} />
    <path d="M10 21 32 32 54 21 32 10Z" fill={CIANO_CLARO} />
    <path d="M32 32v24L10 45V21Z" fill={CIANO} />
    <path d="M21 15.5 43 26.5" stroke={GELO} strokeWidth="3" />
  </Svg>;
}

// ---------------------------------------------------------------- carrinho de compras isométrico

/** O carrinho em isometria (três faces e o interior), com um módulo e uma caixa dentro. */
export function CarrinhoIsometrico({ className }: { className?: string }) {
  return <Svg viewBox="22 4 172 160" className={className}>
    <ellipse cx="118" cy="150" rx="74" ry="11" fill={MARINHO_FUNDO} opacity=".09" />
    <path d="M100 40 177.9 85 164.95 118.5 104.3 83.5Z" fill={MARINHO_MEDIO} />
    <path d="M100 40 56.7 65 69.7 103.5 104.3 83.5Z" fill={MARINHO} />
    <path d="M104.3 40.5 130.3 55.5 104.3 70.5 78.35 55.5Z" fill={CIANO_CLARO} />
    <path d="M130.3 55.5 104.3 70.5 104.3 102.5 130.3 87.5Z" fill={CIANO_FORTE} />
    <path d="M78.35 55.5 104.3 70.5 104.3 102.5 78.35 87.5Z" fill={CIANO} />
    <path d="M91.3 48 117.3 63" stroke={GELO} strokeWidth="3" opacity=".8" />
    <path d="M119.05 49 146.8 65 146.8 107 119.05 91Z" fill={MARINHO} />
    <path d="M128.3 54.3v42M137.5 59.7v42M119.05 63l27.75 16M119.05 77l27.75 16" stroke={CIANO} strokeWidth="1.1" opacity=".85" />
    <path d="M119.05 49 146.8 65 146.8 107 119.05 91Z" fill="none" stroke={GELO} strokeWidth="1.4" />
    <path d="M56.7 65 134.6 110 130.3 138.5 69.7 103.5Z" fill={AZUL} />
    <path d="M134.6 110 177.9 85 164.95 118.5 130.3 138.5Z" fill={AZUL_ESCURO} />
    <path d="M72.28 74 81.82 110.5M87.86 83 93.94 117.5M103.44 92 106.06 124.5M119.02 101 118.18 131.5M63.2 84.25 132.45 124.25M145.43 103.75 138.96 133.5M156.25 97.5 147.63 128.5M167.08 91.25 156.29 123.5M132.45 124.25 171.4 101.75" stroke={GELO} strokeWidth="1.3" opacity=".28" />
    <path d="M56.7 65 134.6 110 177.9 85" fill="none" stroke={CIANO} strokeWidth="3.2" strokeLinecap="round" strokeLinejoin="round" />
    <path d="M56.7 65 100 40 177.9 85" fill="none" stroke={AZUL_VIVO} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" opacity=".8" />
    <path d="M100 40 78.35 15.5M56.7 65 35.05 40.5" stroke={MARINHO_MEDIO} strokeWidth="3.6" strokeLinecap="round" />
    <path d="M78.35 15.5 35.05 40.5" stroke={AZUL_VIVO} strokeWidth="7.5" strokeLinecap="round" />
    <path d="M69.7 103.5 74 117M130.3 138.5 131.2 150M164.95 118.5 160.6 133" stroke={MARINHO} strokeWidth="3.2" strokeLinecap="round" />
    {[[74, 118], [131.2, 150], [160.6, 133.5]].map(([cx, cy]) => <g key={cx}><circle cx={cx} cy={cy} r="6.5" fill={MARINHO_FUNDO} /><circle cx={cx} cy={cy} r="2.3" fill={CIANO_CLARO} /></g>)}
    <circle cx="40" cy="70" r="2.4" fill={CIANO} /><circle cx="186" cy="58" r="3" fill={CIANO} /><circle cx="172" cy="40" r="1.8" fill={CIANO} />
    <path d="M158 22v10M153 27h10" stroke={CIANO} strokeWidth="2.2" strokeLinecap="round" />
  </Svg>;
}

// ---------------------------------------------------------------- cena da capa

/** O telhado com a usina e o sol, com as linhas de planta ao fundo: fica à direita da capa, abaixo da linha das ações. */
export function CenaDaCapa({ className }: { className?: string }) {
  return <Svg viewBox="96 36 324 124" className={className} preserveAspectRatio="xMaxYMax meet">
    <path d="M96 50h324M96 80h324M96 110h324M96 140h324M100 36v124M160 36v124M220 36v124M280 36v124M340 36v124M400 36v124" stroke={CIANO} strokeWidth="1" opacity=".1" />
    <circle cx="372" cy="96" r="18" fill={CIANO_CLARO} opacity=".95" />
    <circle cx="372" cy="96" r="29" fill="none" stroke={CIANO} strokeWidth="1.2" opacity=".35" />
    <circle cx="372" cy="96" r="41" fill="none" stroke={CIANO} strokeWidth="1" opacity=".18" />
    <path d="M120 160V112l84-44 104 40v52Z" fill={MARINHO_MEDIO} />
    <path d="M204 68l104 40v52H204Z" fill={MARINHO} opacity=".6" />
    <path d="M110 116l94-52 114 46" fill="none" stroke={CIANO} strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" opacity=".7" />
    <path d="M140 104l46-24 22 9-46 24ZM168 117l46-24 22 9-46 24ZM196 130l46-24 22 9-46 24ZM224 143l46-24 22 9-46 24Z" fill={AZUL} />
    <path d="M151.5 98l22 9.2M163 92l22 9.2M174.5 86l22 9.2M179.5 111l22 9.2M191 105l22 9.2M202.5 99l22 9.2M207.5 124l22 9.2M219 118l22 9.2M230.5 112l22 9.2M235.5 137l22 9.2M247 131l22 9.2M258.5 125l22 9.2" stroke={CIANO_CLARO} strokeWidth="1" opacity=".55" />
    <rect x="236" y="70" width="12" height="22" fill={MARINHO} />
  </Svg>;
}
