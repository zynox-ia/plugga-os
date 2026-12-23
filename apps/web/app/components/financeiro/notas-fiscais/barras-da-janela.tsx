/** O código de barras do cartão do valor (Figma 05E "Código de barras" 150×34): só enfeite, sempre o mesmo desenho. Vão, barra, vão, barra… em pixels do desenho. */
const VAOS_E_BARRAS = [2, 2, 5, 3, 5, 1, 2, 1, 2, 3, 5, 2, 5, 3, 2, 1, 2, 1, 5, 2, 2, 2, 3, 1, 2, 1, 2, 2, 5, 3, 5, 1, 2, 1, 2, 3, 5, 2, 5, 3, 2, 1, 2, 1, 5, 2, 2, 2, 3, 1, 2, 1, 2, 2, 5, 3, 5, 1, 4];

const LARGURA = VAOS_E_BARRAS.reduce((soma, n) => soma + n, 0);
const ALTURA = 34;

const BARRAS = (() => {
  const barras: { x: number; largura: number }[] = [];
  let x = 0;
  VAOS_E_BARRAS.forEach((n, i) => {
    if (i % 2 === 1) barras.push({ x, largura: n });
    x += n;
  });
  return barras;
})();

export function BarrasDaJanela({ className }: { className?: string | undefined }) {
  return <svg className={className} viewBox={`0 0 ${LARGURA} ${ALTURA}`} preserveAspectRatio="none" aria-hidden="true" focusable="false">
    {BARRAS.map((b) => <rect key={b.x} x={b.x} y={0} width={b.largura} height={ALTURA} fill="#91cac9" />)}
  </svg>;
}
