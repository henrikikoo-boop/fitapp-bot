'use client';

interface Point {
  date: string;
  kg: number;
}

/**
 * Gráfico de peso em SVG puro.
 *
 * Sem biblioteca: é uma série única e monótona no tempo, e uma dependência de
 * gráficos custaria mais em bundle do que este arquivo inteiro. Usa as
 * variáveis de tema, então acompanha claro/escuro sem código extra.
 */
export function WeightChart({ points }: { points: Point[] }) {
  if (points.length < 2) {
    return (
      <div className="empty small">
        Precisa de pelo menos dois registros de peso para desenhar a evolução.
      </div>
    );
  }

  const W = 640;
  const H = 200;
  const PAD = { top: 16, right: 16, bottom: 26, left: 42 };

  const sorted = [...points].sort((a, b) => a.date.localeCompare(b.date));
  const values = sorted.map((p) => p.kg);

  // Margem de 1 kg impede que uma série quase plana vire uma linha rente à
  // borda, e evita divisão por zero quando todos os pesos são iguais.
  const rawMin = Math.min(...values);
  const rawMax = Math.max(...values);
  const pad = Math.max((rawMax - rawMin) * 0.15, 1);
  const min = rawMin - pad;
  const max = rawMax + pad;

  const plotW = W - PAD.left - PAD.right;
  const plotH = H - PAD.top - PAD.bottom;

  const x = (i: number) => PAD.left + (i / (sorted.length - 1)) * plotW;
  const y = (kg: number) => PAD.top + plotH - ((kg - min) / (max - min)) * plotH;

  const path = sorted.map((p, i) => `${i === 0 ? 'M' : 'L'} ${x(i).toFixed(1)} ${y(p.kg).toFixed(1)}`).join(' ');

  const ticks = [min, (min + max) / 2, max];

  return (
    <svg
      className="chart"
      viewBox={`0 0 ${W} ${H}`}
      role="img"
      aria-label={`Evolução do peso de ${sorted[0].kg} kg a ${sorted[sorted.length - 1].kg} kg`}
    >
      {ticks.map((t, i) => (
        <g key={i}>
          <line className="chart-grid" x1={PAD.left} x2={W - PAD.right} y1={y(t)} y2={y(t)} />
          <text className="chart-label" x={PAD.left - 8} y={y(t) + 4} textAnchor="end">
            {t.toFixed(1)}
          </text>
        </g>
      ))}

      <path className="chart-line" d={path} />

      {sorted.map((p, i) => (
        <circle key={i} className="chart-dot" cx={x(i)} cy={y(p.kg)} r={3}>
          <title>{`${new Date(p.date).toLocaleDateString('pt-BR')}: ${p.kg} kg`}</title>
        </circle>
      ))}

      <text className="chart-label" x={PAD.left} y={H - 6}>
        {new Date(sorted[0].date).toLocaleDateString('pt-BR')}
      </text>
      <text className="chart-label" x={W - PAD.right} y={H - 6} textAnchor="end">
        {new Date(sorted[sorted.length - 1].date).toLocaleDateString('pt-BR')}
      </text>
    </svg>
  );
}
