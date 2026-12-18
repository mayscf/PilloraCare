import React, { useState } from 'react';
import {
  Car,
  Crosshair,
  Eye,
  Gamepad2,
  RotateCcw,
  Shield,
  User,
  Volume2,
  VolumeX,
  Radio,
  ChevronDown,
  ChevronUp,
  X,
} from 'lucide-react';
import type { CommsLine, HudSnapshot } from '../game/types';
import { MiniRadar } from './MiniRadar';
import zeroPortrait from '../assets/images/zero_portrait_1796900546337.jpg';
import elenaPortrait from '../assets/images/elena_portrait_1796900545834.jpg';

interface TacticalHudProps {
  hud: HudSnapshot;
  subtitle: CommsLine | null;
  muted: boolean;
  showTouchControls: boolean;
  controlsCollapsed: boolean;
  damageFlash: boolean;
  onToggleMute: () => void;
  onReplayComms: () => void;
  onRestart: () => void;
  onToggleTouch: () => void;
  onToggleControlsBar: () => void;
  onTriggerInteract: () => void;
}

function formatTime(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export const TacticalHud: React.FC<TacticalHudProps> = ({
  hud,
  subtitle,
  muted,
  showTouchControls,
  controlsCollapsed,
  damageFlash,
  onToggleMute,
  onReplayComms,
  onRestart,
  onToggleTouch,
  onToggleControlsBar,
  onTriggerInteract,
}) => {
  const [showDossier, setShowDossier] = useState(false);
  const [zeroImgFailed, setZeroImgFailed] = useState(false);
  const [elenaImgFailed, setElenaImgFailed] = useState(false);

  const alertTone =
    hud.alertLevel === 'ALERTED'
      ? 'text-red-400 border-red-500/40'
      : hud.alertLevel === 'SUSPICIOUS'
        ? 'text-amber-300 border-amber-400/40'
        : 'text-emerald-300 border-white/12';

  const alertLabel =
    hud.alertLevel === 'ALERTED'
      ? 'Alerted · Pursuit'
      : hud.alertLevel === 'SUSPICIOUS'
        ? 'Suspicious'
        : 'Unaware';

  const portraitBorder =
    hud.alertLevel === 'ALERTED' || hud.sniperLocked
      ? 'border-red-500/65'
      : hud.alertLevel === 'SUSPICIOUS'
        ? 'border-amber-400/65'
        : 'border-amber-500/35';

  return (
    <div className="pointer-events-none fixed inset-0 z-10 flex flex-col justify-between p-3 sm:p-4 pt-safe pb-safe">
      {/* Subtle Tension Vignette on Hit, Sniper Lock, or High Alert */}
      {(damageFlash || hud.sniperLocked || hud.alertLevel === 'ALERTED') && (
        <div
          className={`pointer-events-none fixed inset-0 z-30 ${
            damageFlash
              ? 'border-8 border-red-600/75 bg-red-900/20'
              : hud.sniperLocked
                ? 'border-[3px] border-red-500/45'
                : 'border-2 border-red-500/28'
          }`}
        />
      )}

      {/* TOP BAR: Mini-Radar + Zero Portrait & Objective Tracker (Left) & Threat / Utility Controls (Right) */}
      <div className="flex items-start justify-between gap-3">
        {/* Top-Left: Sleek Mobile-Action Radar + Zero Operative Card */}
        <div className="pointer-events-auto flex items-start gap-2.5 sm:gap-3">
          <MiniRadar
            radar={hud.radar}
            alertLevel={hud.alertLevel}
            hasBriefcase={hud.hasBriefcase}
            blendingIn={hud.blendingIn}
          />

          <div className="flex max-w-[265px] sm:max-w-md items-center gap-3 rounded-lg border border-white/12 bg-[#0B0C10]/90 px-3 py-2.5">
            <button
              type="button"
              onClick={() => setShowDossier(true)}
              title="Open Operative Zero Dossier"
              className={`group relative h-14 w-11 sm:h-16 sm:w-12 shrink-0 overflow-hidden rounded-md border bg-[#14151B] transition-colors hover:border-amber-400 ${portraitBorder}`}
            >
              {!zeroImgFailed ? (
                <img
                  src={zeroPortrait}
                  alt="Operative Zero tactical portrait"
                  referrerPolicy="no-referrer"
                  onError={() => setZeroImgFailed(true)}
                  className="h-full w-full object-cover object-top transition-transform duration-200 group-hover:scale-105"
                />
              ) : (
                <div className="flex h-full w-full items-center justify-center text-amber-400">
                  <User className="h-5 w-5" />
                </div>
              )}
            </button>

            <div className="min-w-0">
              <div className="flex items-center gap-2 text-[11px] sm:text-xs text-amber-400">
                <span className="font-display font-semibold tracking-wide truncate">
                  Zero · Wabash Sunset
                </span>
                <span aria-hidden="true">·</span>
                <span className="font-mono-tabular text-[#D6D1C7]">
                  {formatTime(hud.elapsedSeconds)}
                </span>
              </div>

              <p className="mt-0.5 text-xs sm:text-sm font-semibold text-[#F4F1EA] leading-snug">
                {hud.objectiveLabel}
              </p>

              <div className="mt-1.5 flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-[11px] sm:text-xs text-[#C7C2B8]">
                <span className="font-mono-tabular">
                  Target {hud.distanceToObjective}m
                </span>
                <span aria-hidden="true">·</span>
                <span className="font-mono-tabular">
                  Vitality {hud.health}%
                </span>
                <span aria-hidden="true">·</span>
                <span className={hud.blendingIn ? 'font-medium text-emerald-300' : ''}>
                  {hud.driving
                    ? `Coupe ${hud.vehicleSpeedKmh} km/h`
                    : hud.blendingIn
                      ? 'Blended in Crowd'
                      : hud.peekingSide === 'left'
                        ? 'Peeking Left'
                        : hud.peekingSide === 'right'
                          ? 'Peeking Right'
                          : hud.crouched
                            ? hud.inCover
                              ? 'In Cover (Crouched)'
                              : 'Stealth Crouch'
                            : hud.inCover
                              ? 'Near Cover'
                              : hud.sprinting
                                ? 'Sprinting'
                                : 'Standing'}
                </span>
              </div>
            </div>
          </div>
        </div>

        {/* Top-Right: Stealth / Sniper Threat + Audio & Restart Controls */}
        <div className="pointer-events-auto flex flex-col items-end gap-2">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onReplayComms}
              title="Replay last comms line (V)"
              className="flex min-h-[40px] items-center gap-1.5 rounded-lg border border-white/12 bg-[#0B0C10]/88 px-3 py-2 text-xs font-medium text-[#F4F1EA] hover:border-amber-400/50 transition-colors whitespace-nowrap shrink-0"
            >
              <Radio className="h-3.5 w-3.5 text-amber-400" />
              <span className="hidden sm:inline">Replay</span>
            </button>

            <button
              type="button"
              onClick={onToggleMute}
              title="Toggle audio and speech (M)"
              className="flex min-h-[40px] items-center gap-1.5 rounded-lg border border-white/12 bg-[#0B0C10]/88 px-3 py-2 text-xs font-medium text-[#F4F1EA] hover:border-amber-400/50 transition-colors whitespace-nowrap shrink-0"
            >
              {muted ? (
                <VolumeX className="h-3.5 w-3.5 text-red-400" />
              ) : (
                <Volume2 className="h-3.5 w-3.5 text-amber-400" />
              )}
              <span className="hidden sm:inline">{muted ? 'Muted' : 'Audio On'}</span>
            </button>

            <button
              type="button"
              onClick={onToggleTouch}
              title="Toggle on-screen touch pad"
              className={`flex min-h-[40px] items-center gap-1.5 rounded-lg border px-3 py-2 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                showTouchControls
                  ? 'border-amber-400/60 bg-amber-500/20 text-amber-200'
                  : 'border-white/12 bg-[#0B0C10]/88 text-[#F4F1EA] hover:border-amber-400/50'
              }`}
            >
              <Gamepad2 className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Touch</span>
            </button>

            <button
              type="button"
              onClick={onRestart}
              title="Instant Restart (R)"
              className="flex min-h-[40px] items-center gap-1.5 rounded-lg border border-white/12 bg-[#0B0C10]/88 px-3 py-2 text-xs font-medium text-[#F4F1EA] hover:border-amber-400/50 transition-colors whitespace-nowrap shrink-0"
            >
              <RotateCcw className="h-3.5 w-3.5 text-amber-400" />
              <span>Restart</span>
            </button>
          </div>

          {/* Suspicion & Sniper Exposure Readout */}
          <div className={`w-64 rounded-lg border bg-[#0B0C10]/88 px-3.5 py-2.5 ${alertTone}`}>
            <div className="flex items-center justify-between text-xs">
              <span className="flex items-center gap-1.5 font-medium">
                <Eye className="h-3.5 w-3.5" />
                <span>{alertLabel}</span>
              </span>
              <span className="font-mono-tabular">{hud.suspicion}%</span>
            </div>
            <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-white/10">
              <div
                className={`h-full transition-[width] duration-100 ${
                  hud.alertLevel === 'ALERTED'
                    ? 'bg-red-500'
                    : hud.alertLevel === 'SUSPICIOUS'
                      ? 'bg-amber-400'
                      : 'bg-emerald-400'
                }`}
                style={{ width: `${hud.suspicion}%` }}
              />
            </div>

            <div className="mt-2.5 flex items-center justify-between text-xs text-[#E5E0D5]">
              <span className="flex items-center gap-1.5 font-medium">
                <Crosshair className={`h-3.5 w-3.5 ${hud.sniperLocked ? 'text-red-400' : 'text-amber-400'}`} />
                <span>{hud.sniperLocked ? 'Sniper Lock Exposure' : 'Sniper Sightline'}</span>
              </span>
              <span className={`font-mono-tabular ${hud.sniperLocked ? 'text-red-400' : ''}`}>
                {hud.sniperExposure}%
              </span>
            </div>
            <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-white/10">
              <div
                className={`h-full transition-[width] duration-75 ${
                  hud.sniperExposure > 55 ? 'bg-red-500' : 'bg-amber-500'
                }`}
                style={{ width: `${hud.sniperExposure}%` }}
              />
            </div>
          </div>
        </div>
      </div>

      {/* CONTEXTUAL CENTER PROMPTS (Sniper Warning + Interact Prompt) */}
      <div className="flex flex-col items-center justify-center gap-2">
        {hud.sniperLocked && hud.phase !== 'COMPLETE' && hud.phase !== 'FAILED' && (
          <div className="rounded-md border border-red-500/70 bg-[#1B090B]/92 px-4 py-1.5 text-xs font-semibold tracking-wide text-red-200">
            Sniper Sightline Exposed · Take Cover Behind Crates or Vehicles
          </div>
        )}

        {hud.nearbyPrompt && (
          <button
            type="button"
            onClick={onTriggerInteract}
            className="pointer-events-auto flex items-center gap-2 rounded-md border border-amber-400 bg-[#0B0C10]/92 px-4 py-2 text-sm font-semibold text-amber-300 hover:bg-amber-500 hover:text-[#0B0C10] transition-colors"
          >
            {hud.driving ? (
              <Car className="h-4 w-4" />
            ) : (
              <Shield className="h-4 w-4" />
            )}
            <span>{hud.nearbyPrompt}</span>
          </button>
        )}
      </div>

      {/* BOTTOM AREA: Live Comms Portrait + Subtitle + Collapsible Controls Dock */}
      <div className="flex flex-col items-center gap-2">
        {subtitle && (
          <div className="pointer-events-auto flex max-w-xl items-center gap-3 rounded-lg border border-white/14 bg-[#0B0C10]/92 px-3.5 py-2.5">
            <div className="h-11 w-11 sm:h-12 sm:w-12 shrink-0 overflow-hidden rounded-md border border-amber-400/45 bg-[#15161D]">
              {subtitle.speaker === 'ELENA' ? (
                !elenaImgFailed ? (
                  <img
                    src={elenaPortrait}
                    alt="Elena tactical handler portrait"
                    referrerPolicy="no-referrer"
                    onError={() => setElenaImgFailed(true)}
                    className="h-full w-full object-cover object-top"
                  />
                ) : (
                  <div className="flex h-full w-full items-center justify-center text-amber-400">
                    <Radio className="h-5 w-5" />
                  </div>
                )
              ) : !zeroImgFailed ? (
                <img
                  src={zeroPortrait}
                  alt="Zero field operative portrait"
                  referrerPolicy="no-referrer"
                  onError={() => setZeroImgFailed(true)}
                  className="h-full w-full object-cover object-top"
                />
              ) : (
                <div className="flex h-full w-full items-center justify-center text-amber-400">
                  <User className="h-5 w-5" />
                </div>
              )}
            </div>

            <div className="min-w-0 text-left">
              <div className="text-xs font-semibold tracking-wide text-amber-400">
                {subtitle.speaker === 'ELENA' ? 'Elena · Tactical Earpiece' : 'Zero · Field Operative'}
              </div>
              <p className="mt-0.5 text-sm text-[#F4F1EA] leading-snug">
                “{subtitle.text}”
              </p>
            </div>
          </div>
        )}

        {!showTouchControls && (
          <div className="pointer-events-auto flex flex-col items-center">
            <button
              type="button"
              onClick={onToggleControlsBar}
              className="flex items-center gap-1.5 rounded-t-md border border-b-0 border-white/12 bg-[#0B0C10]/86 px-3 py-1 text-xs text-[#C7C2B8] hover:text-[#F4F1EA]"
            >
              {controlsCollapsed ? (
                <>
                  <ChevronUp className="h-3.5 w-3.5" />
                  <span>Show Controls (H)</span>
                </>
              ) : (
                <>
                  <ChevronDown className="h-3.5 w-3.5" />
                  <span>Hide Controls (H)</span>
                </>
              )}
            </button>

            {!controlsCollapsed && (
              <div className="flex flex-wrap items-center justify-center gap-x-4 gap-y-1 rounded-lg border border-white/12 bg-[#0B0C10]/88 px-4 py-2 text-xs text-[#D6D1C7]">
                <span>WASD Move / Drive</span>
                <span aria-hidden="true">·</span>
                <span>C Crouch</span>
                <span aria-hidden="true">·</span>
                <span>Q / E Peek</span>
                <span aria-hidden="true">·</span>
                <span>Shift Sprint</span>
                <span aria-hidden="true">·</span>
                <span>F Steal / Car</span>
                <span aria-hidden="true">·</span>
                <span>Drag Look</span>
              </div>
            )}
          </div>
        )}
      </div>

      {/* OPERATIVE DOSSIER MODAL (Opened from Top-Left Zero Portrait) */}
      {showDossier && (
        <div className="pointer-events-auto fixed inset-0 z-40 flex items-center justify-center bg-[#07080B]/82 p-4">
          <div className="relative w-full max-w-lg rounded-xl border border-amber-500/30 bg-[#0E1015] p-5 sm:p-6">
            <button
              type="button"
              onClick={() => setShowDossier(false)}
              aria-label="Close Operative Dossier"
              className="absolute right-4 top-4 rounded-md border border-white/12 bg-[#161922] p-1.5 text-[#C7C2B8] hover:border-amber-400/50 hover:text-[#F4F1EA]"
            >
              <X className="h-4 w-4" />
            </button>

            <div className="flex flex-col sm:flex-row gap-5 items-center sm:items-start">
              <div className="aspect-[3/4] w-40 sm:w-44 shrink-0 overflow-hidden rounded-lg border border-amber-400/40 bg-[#14161D]">
                {!zeroImgFailed ? (
                  <img
                    src={zeroPortrait}
                    alt="Zero full upper-body key art portrait"
                    referrerPolicy="no-referrer"
                    onError={() => setZeroImgFailed(true)}
                    className="h-full w-full object-cover object-top"
                  />
                ) : (
                  <div className="flex h-full w-full items-center justify-center text-amber-400">
                    <User className="h-12 w-12" />
                  </div>
                )}
              </div>

              <div className="min-w-0 flex-1 text-left">
                <div className="text-xs font-semibold tracking-wide text-amber-400">
                  Operative Profile · Wabash Sector
                </div>
                <h2 className="mt-1 font-display text-2xl font-bold text-[#F4F1EA]">
                  Zero
                </h2>
                <p className="mt-2 text-sm text-[#C7C2B8] leading-relaxed">
                  Covert infiltration & wheelman specialist deployed to Chicago at dusk. Equipped with dark tactical weave, encrypted earpiece link to Elena, and a getaway coupe staged on Fulton Street.
                </p>

                <div className="mt-4 space-y-2 border-t border-white/10 pt-3 text-xs text-[#D6D1C7]">
                  <div className="flex justify-between">
                    <span className="text-[#9C978E]">Handler Link</span>
                    <span className="font-medium text-amber-300">Elena · Active Earpiece</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-[#9C978E]">Primary Target</span>
                    <span>North Vault Encrypted Drive</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-[#9C978E]">Extraction</span>
                    <span>East Fulton Street Perimeter</span>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => setShowDossier(false)}
                  className="mt-5 w-full rounded-lg bg-amber-500 px-4 py-2 text-sm font-semibold text-[#0B0C10] hover:bg-amber-400 transition-colors"
                >
                  Resume Operation
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* MISSION COMPLETE / FAILED DEBRIEF MODAL */}
      {(hud.phase === 'COMPLETE' || hud.phase === 'FAILED') && (
        <div className="pointer-events-auto fixed inset-0 z-40 flex items-center justify-center bg-[#07080B]/82 p-4">
          <div className="w-full max-w-lg rounded-xl border border-white/15 bg-[#0E1015] p-6">
            <div className="flex flex-col sm:flex-row gap-5 items-center sm:items-stretch">
              <div className="aspect-[3/4] w-28 sm:w-32 shrink-0 overflow-hidden rounded-lg border border-amber-500/35 bg-[#14161D]">
                {!zeroImgFailed ? (
                  <img
                    src={zeroPortrait}
                    alt="Zero tactical debrief portrait"
                    referrerPolicy="no-referrer"
                    onError={() => setZeroImgFailed(true)}
                    className="h-full w-full object-cover object-top"
                  />
                ) : (
                  <div className="flex h-full w-full items-center justify-center text-amber-400">
                    <User className="h-10 w-10" />
                  </div>
                )}
              </div>

              <div className="flex-1 min-w-0">
                <div className="text-xs font-semibold tracking-wide text-amber-400">
                  {hud.phase === 'COMPLETE' ? 'Stage 1 Extracted' : 'Stage 1 Failed'}
                </div>
                <h2 className="mt-1 font-display text-2xl font-bold text-[#F4F1EA]">
                  {hud.phase === 'COMPLETE'
                    ? 'Encrypted Drive Recovered'
                    : 'Zero Compromised'}
                </h2>
                <p className="mt-2 text-sm text-[#C7C2B8]">
                  {hud.phase === 'COMPLETE'
                    ? hud.silentBonus
                      ? 'Zero infiltrated Wabash Courtyard, bypassed the rooftop sniper, and extracted undetected.'
                      : 'Zero recovered the encrypted drive and broke out through Fulton Street under pursuit.'
                    : 'Perimeter security or the rooftop sniper neutralized Zero before extraction.'}
                </p>

                <div className="mt-4 grid grid-cols-3 gap-3 border-y border-white/10 py-3 text-center">
                  <div>
                    <div className="text-xs text-[#9C978E]">Time</div>
                    <div className="mt-0.5 font-mono-tabular text-base font-semibold text-[#F4F1EA]">
                      {formatTime(hud.elapsedSeconds)}
                    </div>
                  </div>
                  <div>
                    <div className="text-xs text-[#9C978E]">Alerts</div>
                    <div className="mt-0.5 font-mono-tabular text-base font-semibold text-[#F4F1EA]">
                      {hud.spottedCount}
                    </div>
                  </div>
                  <div>
                    <div className="text-xs text-[#9C978E]">Rating</div>
                    <div className="mt-0.5 text-base font-semibold text-amber-400">
                      {hud.phase === 'FAILED'
                        ? 'MIA'
                        : hud.silentBonus
                          ? 'Ghost'
                          : 'Wheelman'}
                    </div>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={onRestart}
                  className="mt-4 flex w-full items-center justify-center gap-2 rounded-lg bg-amber-500 px-4 py-2.5 text-sm font-semibold text-[#0B0C10] hover:bg-amber-400 transition-colors"
                >
                  <RotateCcw className="h-4 w-4" />
                  <span>Replay Stage 1</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
