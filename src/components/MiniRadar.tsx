import React from 'react';
import type { AlertLevel, RadarTelemetry } from '../game/types';

interface MiniRadarProps {
  radar: RadarTelemetry;
  alertLevel: AlertLevel;
  hasBriefcase: boolean;
  blendingIn: boolean;
}

const RADAR_SIZE = 116;
const CENTER = RADAR_SIZE / 2;
const RADIUS = 48;
const WORLD_RANGE = 34;

function projectToRadar(dx: number, dz: number, camYaw: number) {
  const cosY = Math.cos(camYaw);
  const sinY = Math.sin(camYaw);
  const relRight = dx * cosY - dz * sinY;
  const relForward = -dx * sinY - dz * cosY;
  return { relRight, relForward };
}

function yawToSvgAngleDeg(entityYaw: number, camYaw: number): number {
  const dirX = Math.sin(entityYaw - camYaw);
  const dirForward = -Math.cos(entityYaw - camYaw);
  return (Math.atan2(dirX, dirForward) * 180) / Math.PI;
}

export const MiniRadar: React.FC<MiniRadarProps> = ({
  radar,
  alertLevel,
  hasBriefcase,
  blendingIn,
}) => {
  const { cameraYaw, playerYaw, sniperDx, sniperDz, sniperExposed, blips } = radar;

  // Sniper bearing arc on outer rim
  const sniperProj = projectToRadar(sniperDx, sniperDz, cameraYaw);
  const sniperAngleRad = Math.atan2(sniperProj.relRight, sniperProj.relForward);
  const arcHalf = 0.24;
  const arcR = RADIUS + 3;
  const arcStartX = CENTER + Math.sin(sniperAngleRad - arcHalf) * arcR;
  const arcStartY = CENTER - Math.cos(sniperAngleRad - arcHalf) * arcR;
  const arcEndX = CENTER + Math.sin(sniperAngleRad + arcHalf) * arcR;
  const arcEndY = CENTER - Math.cos(sniperAngleRad + arcHalf) * arcR;

  const playerDeg = yawToSvgAngleDeg(playerYaw, cameraYaw);

  const ringBorderColor =
    alertLevel === 'ALERTED'
      ? 'border-red-500/70'
      : alertLevel === 'SUSPICIOUS'
        ? 'border-amber-400/70'
        : blendingIn
          ? 'border-emerald-400/60'
          : 'border-white/15';

  return (
    <div
      className={`relative flex h-[106px] w-[106px] sm:h-[116px] sm:w-[116px] shrink-0 items-center justify-center rounded-full border bg-[#0B0C10]/90 ${ringBorderColor}`}
      aria-label="Tactical Radar"
    >
      <svg
        viewBox={`0 0 ${RADAR_SIZE} ${RADAR_SIZE}`}
        className="h-full w-full overflow-visible"
      >
        {/* Radar Grid Rings & Crosshairs */}
        <circle
          cx={CENTER}
          cy={CENTER}
          r={RADIUS}
          fill="#0D1016"
          fillOpacity={0.9}
          stroke="rgba(255,255,255,0.14)"
          strokeWidth={1}
        />
        <circle
          cx={CENTER}
          cy={CENTER}
          r={RADIUS * 0.54}
          fill="none"
          stroke="rgba(255,255,255,0.08)"
          strokeWidth={1}
          strokeDasharray="2 3"
        />
        <line
          x1={CENTER}
          y1={CENTER - RADIUS}
          x2={CENTER}
          y2={CENTER + RADIUS}
          stroke="rgba(255,255,255,0.06)"
          strokeWidth={1}
        />
        <line
          x1={CENTER - RADIUS}
          y1={CENTER}
          x2={CENTER + RADIUS}
          y2={CENTER}
          stroke="rgba(255,255,255,0.06)"
          strokeWidth={1}
        />

        {/* Subtle Perimeter Ticks */}
        {[0, 90, 180, 270].map((deg) => (
          <line
            key={deg}
            x1={CENTER}
            y1={CENTER - RADIUS}
            x2={CENTER}
            y2={CENTER - RADIUS + 4}
            stroke="rgba(255,255,255,0.28)"
            strokeWidth={1.2}
            transform={`rotate(${deg} ${CENTER} ${CENTER})`}
          />
        ))}

        {/* Camera View Cone Guide (Upward) */}
        <path
          d={`M ${CENTER} ${CENTER} L ${CENTER - 16} ${CENTER - RADIUS + 2} A ${RADIUS} ${RADIUS} 0 0 1 ${CENTER + 16} ${CENTER - RADIUS + 2} Z`}
          fill="rgba(245,158,11,0.07)"
        />

        {/* Rooftop Sniper Bearing Arc & Rim Marker */}
        <path
          d={`M ${arcStartX.toFixed(1)} ${arcStartY.toFixed(1)} A ${arcR} ${arcR} 0 0 1 ${arcEndX.toFixed(1)} ${arcEndY.toFixed(1)}`}
          fill="none"
          stroke={sniperExposed ? '#ef4444' : '#f97316'}
          strokeWidth={sniperExposed ? 3.2 : 2.1}
          strokeLinecap="round"
          strokeOpacity={sniperExposed ? 0.96 : 0.7}
        />
        <g transform={`translate(${CENTER}, ${CENTER}) rotate(${((sniperAngleRad * 180) / Math.PI).toFixed(1)})`}>
          <polygon
            points={`0,${-arcR - 4} 3,${-arcR + 1.5} -3,${-arcR + 1.5}`}
            fill={sniperExposed ? '#ef4444' : '#fb923c'}
          />
        </g>

        {/* Blips */}
        {blips.map((b) => {
          const { relRight, relForward } = projectToRadar(b.dx, b.dz, cameraYaw);
          const dist = Math.hypot(relRight, relForward);
          const clampedScale =
            dist > WORLD_RANGE ? (RADIUS - 3) / Math.max(dist, 1e-4) : RADIUS / WORLD_RANGE;

          // Hide non-objective blips outside range; clamp objective to rim
          if (dist > WORLD_RANGE && b.kind !== 'objective' && b.kind !== 'vehicle') {
            return null;
          }

          const sx = CENTER + relRight * (dist > WORLD_RANGE ? (RADIUS - 4) / dist : RADIUS / WORLD_RANGE);
          const sy = CENTER - relForward * (dist > WORLD_RANGE ? (RADIUS - 4) / dist : RADIUS / WORLD_RANGE);

          if (b.kind === 'civilian') {
            return (
              <circle
                key={b.id}
                cx={sx}
                cy={sy}
                r={2.1}
                fill="#94a3b8"
                fillOpacity={0.78}
              />
            );
          }

          if (b.kind === 'camera') {
            const camDeg = yawToSvgAngleDeg(b.yaw ?? 0, cameraYaw);
            return (
              <g key={b.id} transform={`translate(${sx.toFixed(1)}, ${sy.toFixed(1)}) rotate(${camDeg.toFixed(1)})`}>
                <path
                  d="M 0 0 L -5 -9 L 5 -9 Z"
                  fill="#f59e0b"
                  fillOpacity={0.28}
                />
                <rect x={-2} y={-2} width={4} height={4} rx={0.8} fill="#fbbf24" />
              </g>
            );
          }

          if (b.kind === 'guard') {
            const guardDeg = yawToSvgAngleDeg(b.yaw ?? 0, cameraYaw);
            const guardColor =
              b.alert === 'ALERTED'
                ? '#ef4444'
                : b.alert === 'SUSPICIOUS'
                  ? '#f59e0b'
                  : '#f8fafc';
            return (
              <g key={b.id} transform={`translate(${sx.toFixed(1)}, ${sy.toFixed(1)}) rotate(${guardDeg.toFixed(1)})`}>
                <path
                  d="M 0 0 L -6 -10 L 6 -10 Z"
                  fill={guardColor}
                  fillOpacity={b.alert === 'UNAWARE' ? 0.14 : 0.28}
                />
                <polygon
                  points="0,-4.4 3.4,3.4 0,1.6 -3.4,3.4"
                  fill={guardColor}
                />
              </g>
            );
          }

          if (b.kind === 'vehicle') {
            const carDeg = yawToSvgAngleDeg(b.yaw ?? 0, cameraYaw);
            const alpha = dist > WORLD_RANGE ? 0.65 : 0.95;
            return (
              <g
                key={b.id}
                transform={`translate(${sx.toFixed(1)}, ${sy.toFixed(1)}) rotate(${carDeg.toFixed(1)})`}
                opacity={alpha}
              >
                <rect
                  x={-2.5}
                  y={-4.5}
                  width={5}
                  height={9}
                  rx={1.2}
                  fill="#38bdf8"
                  stroke="#0b0c10"
                  strokeWidth={0.8}
                />
              </g>
            );
          }

          if (b.kind === 'objective') {
            const objColor = hasBriefcase ? '#10b981' : '#f59e0b';
            return (
              <g key={b.id} transform={`translate(${sx.toFixed(1)}, ${sy.toFixed(1)})`}>
                <polygon
                  points="0,-4.8 4.8,0 0,4.8 -4.8,0"
                  fill={objColor}
                  stroke="#0b0c10"
                  strokeWidth={1}
                />
              </g>
            );
          }

          void clampedScale;
          return null;
        })}

        {/* Zero Center Arrow */}
        <g transform={`translate(${CENTER}, ${CENTER}) rotate(${playerDeg.toFixed(1)})`}>
          <polygon
            points="0,-5.5 4.2,4.5 0,2 -4.2,4.5"
            fill="#f4f1ea"
            stroke="#0b0c10"
            strokeWidth={0.9}
          />
        </g>
      </svg>

      {/* Subtle Sniper Direction Tag */}
      <span
        className={`pointer-events-none absolute -bottom-2 rounded px-1.5 py-0.5 text-[9px] font-semibold tracking-wider uppercase ${
          sniperExposed
            ? 'bg-red-600 text-white'
            : 'border border-white/15 bg-[#0B0C10] text-amber-300'
        }`}
      >
        {sniperExposed ? 'Sniper Lock' : 'Sniper'}
      </span>
    </div>
  );
};
