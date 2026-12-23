import estilos from "./perfil.module.css";

/**
 * Faixa do mapa do cartão Endereço (Figma 330:321282): quadras, ruas, rio e pino. Ainda não há latitude/longitude
 * na API, então o desenho é ilustrativo (sem nomes de ruas) e o endereço real vai no link "Abrir no mapa".
 */
export function PerfilMapa() {
  return (
    <>
      <svg className={estilos.mapaSvg} viewBox="5 27 430 92" preserveAspectRatio="xMidYMid slice" aria-hidden="true" focusable="false">
        <rect x="0" y="0" width="440" height="150" fill="#eff9f9" />
        <path d="M0 92 C40 90 100 104 150 150 L0 150 Z" fill="#bce0df" />
        <g fill="#ddf0ef">
          <rect x="170" y="12" width="70" height="34" rx="4" /><rect x="250" y="12" width="60" height="34" rx="4" />
          <rect x="170" y="62" width="70" height="34" rx="4" /><rect x="330" y="62" width="100" height="34" rx="4" />
          <rect x="250" y="110" width="60" height="32" rx="4" /><rect x="170" y="110" width="60" height="32" rx="4" />
          <rect x="30" y="12" width="110" height="34" rx="4" /><rect x="30" y="62" width="90" height="22" rx="4" />
        </g>
        <rect x="330" y="10" width="100" height="38" rx="6" fill="#d9f2e8" />
        <g stroke="#ffffff" strokeWidth="5" fill="none">
          <path d="M160 0V150M244 0V150M320 52V150M20 56H440M130 104H440" />
        </g>
        <path d="M10 59 C120 62 230 98 440 105" stroke="#ffffff" strokeWidth="9" fill="none" />
        <ellipse cx="286" cy="83.5" rx="7" ry="2.5" fill="#001414" opacity="0.18" />
        <path transform="translate(274 49)" d="M12 .75C5.8.75.75 5.8.75 12c0 8.4 11.25 21.25 11.25 21.25S23.25 20.4 23.25 12C23.25 5.8 18.2.75 12 .75Z" fill="#007c5f" stroke="#ffffff" strokeWidth="1.5" />
        <circle cx="286.5" cy="61.5" r="4.5" fill="#ffffff" />
      </svg>
      <span className={estilos.mapaZoom} aria-hidden="true"><span>+</span><span>−</span></span>
    </>
  );
}
