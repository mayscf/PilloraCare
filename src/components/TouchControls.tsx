import React, { useRef, useState } from 'react';
import type { HudSnapshot } from '../game/types';

interface TouchControlsProps {
  hud: HudSnapshot;
  onJoystick: (x: number, y: number) => void;
  onCrouch: () => void;
  onSprint: (active: boolean) => void;
  onPeek: (side: 'left' | 'right' | 'none') => void;
  onInteract: () => void;
}

export const TouchControls: React.FC<TouchControlsProps> = ({
  hud,
  onJoystick,
  onCrouch,
  onSprint,
  onPeek,
  onInteract,
}) => {
  const padRef = useRef<HTMLDivElement>(null);
  const activeTouchId = useRef<number | null>(null);
  const [knobOffset, setKnobOffset] = useState({ x: 0, y: 0 });

  const updateStick = (clientX: number, clientY: number) => {
    const el = padRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;
    const maxR = rect.width * 0.38;
    let dx = clientX - cx;
    let dy = clientY - cy;
    const dist = Math.hypot(dx, dy);
    if (dist > maxR) {
      dx = (dx / dist) * maxR;
      dy = (dy / dist) * maxR;
    }
    setKnobOffset({ x: dx, y: dy });
    onJoystick(dx / maxR, dy / maxR);
  };

  const resetStick = () => {
    activeTouchId.current = null;
    setKnobOffset({ x: 0, y: 0 });
    onJoystick(0, 0);
  };

  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-4 z-20 flex items-end justify-between px-4 pb-safe">
      {/* Left Virtual Thumbstick */}
      <div
        ref={padRef}
        onPointerDown={(e) => {
          e.stopPropagation();
          activeTouchId.current = e.pointerId;
          (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
          updateStick(e.clientX, e.clientY);
        }}
        onPointerMove={(e) => {
          if (activeTouchId.current !== e.pointerId) return;
          e.stopPropagation();
          updateStick(e.clientX, e.clientY);
        }}
        onPointerUp={(e) => {
          if (activeTouchId.current !== e.pointerId) return;
          e.stopPropagation();
          resetStick();
        }}
        onPointerCancel={resetStick}
        className="pointer-events-auto relative h-28 w-28 rounded-full border border-white/20 bg-[#0B0C10]/75 touch-none"
        aria-label="Movement Joystick"
      >
        <div
          className="absolute left-1/2 top-1/2 h-11 w-11 -translate-x-1/2 -translate-y-1/2 rounded-full border border-amber-400/60 bg-amber-500/30"
          style={{
            transform: `translate(calc(-50% + ${knobOffset.x}px), calc(-50% + ${knobOffset.y}px))`,
          }}
        />
      </div>

      {/* Right Tactical Action Cluster */}
      <div className="pointer-events-auto grid grid-cols-2 gap-2">
        {!hud.driving && (
          <>
            <button
              type="button"
              onPointerDown={(e) => {
                e.stopPropagation();
                onPeek('left');
              }}
              onPointerUp={() => onPeek('none')}
              onPointerCancel={() => onPeek('none')}
              className={`min-h-[44px] min-w-[68px] rounded-md border px-3 py-2 text-xs font-medium transition-colors ${
                hud.peekingSide === 'left'
                  ? 'border-amber-400 bg-amber-500/25 text-amber-200'
                  : 'border-white/15 bg-[#0B0C10]/85 text-[#F4F1EA]'
              }`}
            >
              Peek L
            </button>
            <button
              type="button"
              onPointerDown={(e) => {
                e.stopPropagation();
                onPeek('right');
              }}
              onPointerUp={() => onPeek('none')}
              onPointerCancel={() => onPeek('none')}
              className={`min-h-[44px] min-w-[68px] rounded-md border px-3 py-2 text-xs font-medium transition-colors ${
                hud.peekingSide === 'right'
                  ? 'border-amber-400 bg-amber-500/25 text-amber-200'
                  : 'border-white/15 bg-[#0B0C10]/85 text-[#F4F1EA]'
              }`}
            >
              Peek R
            </button>
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onCrouch();
              }}
              className={`min-h-[44px] rounded-md border px-3 py-2 text-xs font-semibold transition-colors ${
                hud.crouched
                  ? 'border-amber-400 bg-amber-500/25 text-amber-200'
                  : 'border-white/15 bg-[#0B0C10]/85 text-[#F4F1EA]'
              }`}
            >
              {hud.crouched ? 'Crouched' : 'Crouch'}
            </button>
            <button
              type="button"
              onPointerDown={(e) => {
                e.stopPropagation();
                onSprint(true);
              }}
              onPointerUp={() => onSprint(false)}
              onPointerCancel={() => onSprint(false)}
              className={`min-h-[44px] rounded-md border px-3 py-2 text-xs font-semibold ${
                hud.sprinting
                  ? 'border-amber-400 bg-amber-500/25 text-amber-200'
                  : 'border-white/15 bg-[#0B0C10]/85 text-[#F4F1EA]'
              }`}
            >
              Sprint
            </button>
          </>
        )}

        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onInteract();
          }}
          disabled={!hud.nearbyPrompt}
          className={`col-span-2 min-h-[46px] rounded-md border px-4 py-2 text-xs font-semibold transition-colors ${
            hud.nearbyPrompt
              ? 'border-amber-400 bg-amber-500 text-[#0B0C10]'
              : 'border-white/10 bg-[#0B0C10]/65 text-white/40'
          }`}
        >
          {hud.nearbyPrompt ? hud.nearbyPrompt.replace(/\s*\[F\]/, '') : 'Interact'}
        </button>
      </div>
    </div>
  );
};
