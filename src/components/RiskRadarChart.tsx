import React, { useState } from 'react';
import type { RiskRadarScores } from '../types';

interface RiskRadarChartProps {
  radar: RiskRadarScores;
}

const AXES: Array<{ key: keyof RiskRadarScores; label: string; short: string }> = [
  { key: 'drug_drug_risk', label: 'Drug-Drug Interaction', short: 'DDI' },
  { key: 'food_drug_risk', label: 'Food-Drug Risk', short: 'Food' },
  { key: 'dosage_risk', label: 'Dosage Ceiling', short: 'Dosage' },
  { key: 'renal_hepatic_risk', label: 'Renal Load (eGFR)', short: 'Renal' },
  { key: 'chronotherapy_conflict', label: 'Timing Conflict', short: 'Chrono' },
  { key: 'adherence_complexity', label: 'Regimen Burden', short: 'Burden' },
];

export const RiskRadarChart: React.FC<RiskRadarChartProps> = ({ radar }) => {
  const [hovered, setHovered] = useState<number | null>(null);
  const cx = 170;
  const cy = 148;
  const radius = 92;
  const levels = [25, 50, 75, 100];

  const pointFor = (index: number, value: number) => {
    const angle = (Math.PI * 2 * index) / AXES.length - Math.PI / 2;
    const r = (Math.max(0, Math.min(100, value)) / 100) * radius;
    return { x: cx + Math.cos(angle) * r, y: cy + Math.sin(angle) * r };
  };

  const labelPointFor = (index: number) => {
    const angle = (Math.PI * 2 * index) / AXES.length - Math.PI / 2;
    const r = radius + 28;
    return { x: cx + Math.cos(angle) * r, y: cy + Math.sin(angle) * r };
  };

  const polygonPoints = AXES.map((a, i) => {
    const val = Number(radar[a.key]) || 0;
    const p = pointFor(i, val);
    return `${p.x.toFixed(1)},${p.y.toFixed(1)}`;
  }).join(' ');

  const bandColor =
    radar.risk_band === 'critical'
      ? { stroke: '#FB7185', fill: 'rgba(251, 113, 133, 0.22)', text: 'text-rose-400', glyph: '✖ Critical' }
      : radar.risk_band === 'high'
        ? { stroke: '#F59E0B', fill: 'rgba(245, 158, 11, 0.22)', text: 'text-amber-400', glyph: '▲ High Risk' }
        : radar.risk_band === 'moderate'
          ? { stroke: '#22D3EE', fill: 'rgba(34, 211, 238, 0.18)', text: 'text-cyan-300', glyph: '▲ Moderate' }
          : { stroke: '#34D399', fill: 'rgba(52, 211, 153, 0.18)', text: 'text-emerald-400', glyph: '● Low Risk' };

  return (
    <div className="flex flex-col">
      <div className="flex items-baseline justify-between gap-4 border-b border-slate-800/80 pb-3">
        <div>
          <h3 className="text-sm font-semibold text-slate-100">Interaction Risk Radar</h3>
          <p className="mt-0.5 text-xs text-slate-400">Six-axis pharmacotherapy profile</p>
        </div>
        <div className="text-right">
          <div className="font-mono-tabular text-2xl font-semibold text-slate-50">
            {radar.composite_score.toFixed(1)}
            <span className="ml-1 text-xs font-normal text-slate-400">/ 100</span>
          </div>
          <div className={`text-xs font-medium ${bandColor.text}`}>{bandColor.glyph}</div>
        </div>
      </div>

      <div className="relative mx-auto mt-2 w-full max-w-[340px]">
        <svg viewBox="0 0 340 292" className="h-auto w-full overflow-visible" role="img" aria-label="Six-axis medication risk radar chart">
          {levels.map((lvl) => {
            const pts = AXES.map((_, i) => {
              const p = pointFor(i, lvl);
              return `${p.x.toFixed(1)},${p.y.toFixed(1)}`;
            }).join(' ');
            return (
              <polygon
                key={lvl}
                points={pts}
                fill="none"
                stroke="#1E293B"
                strokeWidth="1"
              />
            );
          })}

          {AXES.map((axis, i) => {
            const outer = pointFor(i, 100);
            const lp = labelPointFor(i);
            const value = Number(radar[axis.key]) || 0;
            return (
              <g key={axis.key}>
                <line
                  x1={cx}
                  y1={cy}
                  x2={outer.x}
                  y2={outer.y}
                  stroke="#1E293B"
                  strokeWidth="1"
                />
                <text
                  x={lp.x}
                  y={lp.y - 4}
                  textAnchor="middle"
                  className="fill-slate-400 text-[10px] font-medium"
                >
                  {axis.short}
                </text>
                <text
                  x={lp.x}
                  y={lp.y + 9}
                  textAnchor="middle"
                  className="fill-slate-200 font-mono text-[10px]"
                  style={{ fontVariantNumeric: 'tabular-nums' }}
                >
                  {Math.round(value)}
                </text>
              </g>
            );
          })}

          <polygon
            points={polygonPoints}
            fill={bandColor.fill}
            stroke={bandColor.stroke}
            strokeWidth="2"
            strokeLinejoin="round"
            style={{ transition: 'all 260ms cubic-bezier(0.16, 1, 0.3, 1)' }}
          />

          {AXES.map((axis, i) => {
            const value = Number(radar[axis.key]) || 0;
            const p = pointFor(i, value);
            const isHovered = hovered === i;
            return (
              <circle
                key={`dot-${axis.key}`}
                cx={p.x}
                cy={p.y}
                r={isHovered ? 6 : 4}
                fill={bandColor.stroke}
                stroke="#0E1623"
                strokeWidth="2"
                className="cursor-pointer transition-transform"
                onMouseEnter={() => setHovered(i)}
                onMouseLeave={() => setHovered(null)}
              />
            );
          })}
        </svg>

        {hovered !== null && (
          <div className="pointer-events-none absolute right-2 top-2 rounded-md border border-slate-700 bg-[#070C14]/95 px-2.5 py-1.5 text-xs text-slate-200">
            <div className="font-medium">{AXES[hovered].label}</div>
            <div className="font-mono-tabular text-cyan-300">
              {Number(radar[AXES[hovered].key]).toFixed(1)} / 100
            </div>
          </div>
        )}
      </div>

      <div className="mt-1 grid grid-cols-2 gap-x-6 gap-y-2 border-t border-slate-800/80 pt-3 text-xs">
        {AXES.map((a) => {
          const val = Number(radar[a.key]) || 0;
          return (
            <div key={a.key} className="flex items-center justify-between text-slate-400">
              <span className="truncate pr-2">{a.label}</span>
              <span className="font-mono-tabular text-slate-200">{val.toFixed(0)}</span>
            </div>
          );
        })}
      </div>
    </div>
  );
};
