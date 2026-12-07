// Small hand-built charts: one series each, ink marks, recessive grid, hover tooltips and a table view.
import { useState } from 'react';

const niceMax = v => {
  const step = 10 ** Math.floor(Math.log10(v));
  return Math.ceil(v / step) * step;
};

export function LineChart({ data, x, y, format, formatX = String, label }) {
  const [hover, setHover] = useState(null);
  const W = 700, H = 280, L = 52, R = 12, T = 12, B = 30;
  const max = niceMax(Math.max(...data.map(y)));
  const px = i => L + (i * (W - L - R)) / Math.max(1, data.length - 1);
  const py = v => T + (H - T - B) * (1 - v / max);
  const ticks = [0, 0.25, 0.5, 0.75, 1].map(t => t * max);
  const xTicks = data.filter((d, i) => i % Math.ceil(data.length / 6) === 0 || i === data.length - 1);
  const path = data.map((d, i) => `${i ? 'L' : 'M'}${px(i).toFixed(1)},${py(y(d)).toFixed(1)}`).join(' ');
  const onMove = e => {
    const r = e.currentTarget.getBoundingClientRect();
    const sx = ((e.clientX - r.left) / r.width) * W;
    const i = Math.round(((sx - L) / (W - L - R)) * (data.length - 1));
    setHover(Math.max(0, Math.min(data.length - 1, i)));
  };
  const h = hover != null ? data[hover] : null;
  return (
    <div className="chart">
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={label} onMouseMove={onMove} onMouseLeave={() => setHover(null)}>
        {ticks.map(t => (
          <g key={t}>
            <line x1={L} x2={W - R} y1={py(t)} y2={py(t)} stroke="var(--line)" />
            <text x={L - 8} y={py(t) + 4} textAnchor="end" fontSize="12" fill="var(--muted)">{format(t)}</text>
          </g>
        ))}
        {xTicks.map(d => <text key={x(d)} x={px(data.indexOf(d))} y={H - 8} textAnchor="middle" fontSize="12" fill="var(--muted)">{formatX(x(d))}</text>)}
        <path d={path} fill="none" stroke="var(--ink)" strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" />
        {h && <>
          <line x1={px(hover)} x2={px(hover)} y1={T} y2={H - B} stroke="var(--faint)" strokeDasharray="3 3" />
          <circle cx={px(hover)} cy={py(y(h))} r="6" fill="var(--plate)" stroke="var(--ink)" strokeWidth="2" />
        </>}
        <rect x={L} y={T} width={W - L - R} height={H - T - B} fill="transparent" />
      </svg>
      {h && <div className="tip" style={{ left: `${(px(hover) / W) * 100}%`, top: `${(py(y(h)) / H) * 100}%` }}>{formatX(x(h))}<b>{format(y(h))}</b>{h.count != null && `${h.count.toLocaleString()} cars`}</div>}
    </div>
  );
}

export function BarList({ data, label, value, format, note, highlightFirst, labelWidth = 120 }) {
  const max = Math.max(...data.map(value), 1);
  return (
    <div className="barlist" role="list">
      {data.map((d, i) => (
        <div key={label(d)} className="barrow" role="listitem" style={{ gridTemplateColumns: `${labelWidth}px 1fr` }} title={note ? note(d) : undefined}>
          <span>{label(d)}</span>
          <span className="track"><span className={`bar${highlightFirst && i === 0 ? ' hi' : ''}`} style={{ width: `${(value(d) / max) * 78}%` }} /><span className="val num">{format(value(d))}</span></span>
        </div>
      ))}
    </div>
  );
}

export function Columns({ data, label, value, format, note }) {
  const max = Math.max(...data.map(value), 1);
  return (
    <div className="columns" role="list">
      {data.map(d => (
        <div key={label(d)} className="col" role="listitem" title={note ? note(d) : undefined}>
          <span className="xs b num" style={{ color: 'var(--ink2)' }}>{format(value(d))}</span>
          <span className="bar" style={{ height: `${(value(d) / max) * 180}px` }} />
          <span className="xs muted">{label(d)}</span>
        </div>
      ))}
    </div>
  );
}

export function TableView({ rows, columns }) {
  return (
    <details className="table-view">
      <summary>Show as table</summary>
      <table>
        <thead><tr>{columns.map(c => <th key={c[0]} style={{ textAlign: 'left' }} className="xs muted">{c[0]}</th>)}</tr></thead>
        <tbody>{rows.map((r, i) => <tr key={i}>{columns.map(c => <td key={c[0]}>{c[1](r)}</td>)}</tr>)}</tbody>
      </table>
    </details>
  );
}
