import type { ModeloDeRelatorio } from "@plugga/shared";

import estilos from "./galeria-de-modelos.module.css";

/**
 * A ilustração do cartão do modelo da equipe (Figma 07L): o desenho do tipo de gráfico que o relatório mostra, não dados. Cada tipo tem
 * o seu: barras por categoria, barras por pessoa, colunas por semana, faixas de atraso, anel de impostos e linha do comparativo.
 */
export function MiniaturaDoModelo({ modelo }: { modelo: ModeloDeRelatorio }) {
  return <svg className={estilos.desenho} viewBox="0 0 320 112" preserveAspectRatio="xMidYMid meet" aria-hidden="true" focusable="false">
    <Desenho modelo={modelo} />
  </svg>;
}

const FORTE = "#007c5f";
const MEDIO = "#00af88";
const CLARO = "#8fdcc5";
const MUITO_CLARO = "#d9f2e8";
const NEUTRO = "#005151";
const NEUTRO_CLARO = "#afc2c2";

function Desenho({ modelo }: { modelo: ModeloDeRelatorio }) {
  if (modelo === "categorias") return <>
    <rect x="20" y="30" width="160" height="12" rx="6" fill={FORTE} /><rect x="184" y="30" width="80" height="12" rx="6" fill={MEDIO} />
    <rect x="268" y="30" width="26" height="12" rx="6" fill={CLARO} /><rect x="298" y="30" width="12" height="12" rx="6" fill={MUITO_CLARO} />
    <rect x="20" y="62" width="98" height="12" rx="6" fill={NEUTRO} /><rect x="122" y="62" width="62" height="12" rx="6" fill={NEUTRO_CLARO} />
    <rect x="188" y="62" width="30" height="12" rx="6" fill={MUITO_CLARO} /><rect x="222" y="62" width="24" height="12" rx="6" fill="#e3f5ef" />
  </>;
  if (modelo === "fornecedor" || modelo === "cliente") return <>
    <rect x="20" y="22" width="290" height="10" rx="5" fill="#e3f5ef" /><rect x="20" y="22" width="262" height="10" rx="5" fill={FORTE} />
    <rect x="20" y="50" width="290" height="10" rx="5" fill="#e3f5ef" /><rect x="20" y="50" width="180" height="10" rx="5" fill={MEDIO} />
    <rect x="20" y="78" width="290" height="10" rx="5" fill="#e3f5ef" /><rect x="20" y="78" width="72" height="10" rx="5" fill={NEUTRO_CLARO} />
  </>;
  if (modelo === "fluxo") {
    const colunas = [[22, 14], [34, 10], [26, 16], [14, 24], [30, 12], [20, 22], [34, 18], [28, 12]] as const;
    return <>
      <line x1="16" y1="54" x2="304" y2="54" stroke="#cadcdb" strokeWidth="1" />
      {colunas.map(([acima, abaixo], i) => <g key={i}>
        <rect x={30 + i * 34} y={54 - acima} width="12" height={acima} rx="4" fill={FORTE} />
        <rect x={30 + i * 34} y="58" width="12" height={abaixo} rx="4" fill={NEUTRO_CLARO} />
      </g>)}
    </>;
  }
  if (modelo === "abertas") {
    const colunas = [[58, MEDIO], [40, MEDIO], [28, "#f5a524"], [18, "#b42318"]] as const;
    return <>{colunas.map(([altura, cor], i) => <rect key={i} x={46 + i * 66} y={96 - altura} width="44" height={altura} rx="8" fill={cor} opacity={i === 0 ? 1 : 0.85} />)}</>;
  }
  if (modelo === "impostos") return <>
    <circle cx="160" cy="56" r="30" fill="none" stroke={MUITO_CLARO} strokeWidth="14" />
    <circle cx="160" cy="56" r="30" fill="none" stroke={FORTE} strokeWidth="14" strokeDasharray="82 188" transform="rotate(-90 160 56)" />
    <circle cx="160" cy="56" r="30" fill="none" stroke={MEDIO} strokeWidth="14" strokeDasharray="54 188" strokeDashoffset="-86" transform="rotate(-90 160 56)" />
  </>;
  if (modelo === "projeto") return <>
    <rect x="20" y="26" width="210" height="12" rx="6" fill={FORTE} /><rect x="20" y="44" width="150" height="12" rx="6" fill={NEUTRO_CLARO} />
    <rect x="20" y="66" width="120" height="12" rx="6" fill={FORTE} /><rect x="20" y="84" width="86" height="12" rx="6" fill={NEUTRO_CLARO} />
  </>;
  return <>
    <path d="M16 78 C50 70 62 46 94 54 S146 80 178 58 S238 30 304 34" fill="none" stroke={MEDIO} strokeWidth="4" strokeLinecap="round" />
    <path d="M16 78 C50 70 62 46 94 54 S146 80 178 58 S238 30 304 34 L304 104 L16 104 Z" fill={MEDIO} opacity="0.12" />
  </>;
}
