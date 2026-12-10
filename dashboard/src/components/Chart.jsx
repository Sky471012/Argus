/**
 * Dependency-free SVG line chart for 0–100% series over time.
 * points: [{ at: ISO string, cpuPct?, memUsedPct? }]
 */
export default function Chart({ points, height = 180 }) {
  const width = 640;
  const pad = { top: 12, right: 12, bottom: 24, left: 36 };

  if (!points || points.length < 2) {
    return <div className="chart-empty">Not enough data points yet — waiting for telemetry…</div>;
  }

  const innerW = width - pad.left - pad.right;
  const innerH = height - pad.top - pad.bottom;
  const times = points.map((p) => Date.parse(p.at));
  const tMin = Math.min(...times);
  const tMax = Math.max(...times);
  const tSpan = Math.max(tMax - tMin, 1);

  const x = (t) => pad.left + ((t - tMin) / tSpan) * innerW;
  const y = (v) => pad.top + (1 - Math.min(100, Math.max(0, v)) / 100) * innerH;

  const line = (key) =>
    points
      .map((p, i) => `${i === 0 ? 'M' : 'L'}${x(times[i]).toFixed(1)},${y(p[key] ?? 0).toFixed(1)}`)
      .join(' ');

  const yTicks = [0, 25, 50, 75, 100];
  const firstLabel = new Date(tMin).toLocaleTimeString();
  const lastLabel = new Date(tMax).toLocaleTimeString();

  return (
    <svg viewBox={`0 0 ${width} ${height}`} className="chart" role="img" aria-label="CPU and memory over time">
      {yTicks.map((t) => (
        <g key={t}>
          <line x1={pad.left} x2={width - pad.right} y1={y(t)} y2={y(t)} className="chart-grid" />
          <text x={pad.left - 6} y={y(t) + 4} className="chart-tick" textAnchor="end">
            {t}
          </text>
        </g>
      ))}
      <path d={line('cpuPct')} className="chart-line chart-cpu" />
      <path d={line('memUsedPct')} className="chart-line chart-mem" />
      <text x={pad.left} y={height - 6} className="chart-tick">
        {firstLabel}
      </text>
      <text x={width - pad.right} y={height - 6} className="chart-tick" textAnchor="end">
        {lastLabel}
      </text>
      <g transform={`translate(${width - 170}, ${pad.top})`}>
        <line x1="0" x2="14" y1="6" y2="6" className="chart-line chart-cpu" />
        <text x="18" y="10" className="chart-legend">
          CPU %
        </text>
        <line x1="70" x2="84" y1="6" y2="6" className="chart-line chart-mem" />
        <text x="88" y="10" className="chart-legend">
          MEM %
        </text>
      </g>
    </svg>
  );
}
