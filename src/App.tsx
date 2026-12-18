import React, { useCallback, useEffect, useRef, useState } from 'react';
import { TacticalAudioEngine } from './game/audio';
import { StealthGameEngine } from './game/StealthEngine';
import type { CommsLine, HudSnapshot } from './game/types';
import { TacticalHud } from './components/TacticalHud';
import { TouchControls } from './components/TouchControls';

const INITIAL_HUD: HudSnapshot = {
  phase: 'INFILTRATE',
  alertLevel: 'UNAWARE',
  suspicion: 0,
  sniperExposure: 0,
  sniperLocked: false,
  crouched: false,
  sprinting: false,
  inCover: false,
  blendingIn: false,
  peekingSide: 'none',
  driving: false,
  vehicleSpeedKmh: 0,
  distanceToObjective: 42,
  objectiveLabel: 'Infiltrate Courtyard & Recover Encrypted Drive',
  nearbyPrompt: null,
  health: 100,
  elapsedSeconds: 0,
  silentBonus: true,
  spottedCount: 0,
  hasBriefcase: false,
  radar: {
    cameraYaw: 0,
    playerYaw: Math.PI,
    sniperDx: 43,
    sniperDz: -38.7,
    sniperExposed: false,
    blips: [],
  },
};

export function App() {
  const mountRef = useRef<HTMLDivElement>(null);
  const audioRef = useRef<TacticalAudioEngine | null>(null);
  const engineRef = useRef<StealthGameEngine | null>(null);

  const [hud, setHud] = useState<HudSnapshot>(INITIAL_HUD);
  const [subtitle, setSubtitle] = useState<CommsLine | null>(null);
  const [muted, setMuted] = useState(false);
  const [damageFlash, setDamageFlash] = useState(false);
  const [controlsCollapsed, setControlsCollapsed] = useState(false);
  const [showTouchControls, setShowTouchControls] = useState(() => {
    if (typeof window === 'undefined') return false;
    return 'ontouchstart' in window || navigator.maxTouchPoints > 0;
  });

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const audio = new TacticalAudioEngine((line) => {
      setSubtitle(line);
    });
    audioRef.current = audio;

    const engine = new StealthGameEngine(
      container,
      audio,
      (snapshot) => {
        setHud(snapshot);
      },
      () => {
        setDamageFlash(true);
        window.setTimeout(() => setDamageFlash(false), 180);
      }
    );
    engineRef.current = engine;

    return () => {
      engine.dispose();
      audio.dispose();
      engineRef.current = null;
      audioRef.current = null;
    };
  }, []);

  const handleToggleMute = useCallback(() => {
    setMuted((prev) => {
      const next = !prev;
      audioRef.current?.setMuted(next);
      return next;
    });
  }, []);

  const handleReplayComms = useCallback(() => {
    audioRef.current?.unlock();
    audioRef.current?.replayLast();
  }, []);

  const handleRestart = useCallback(() => {
    audioRef.current?.unlock();
    engineRef.current?.resetMission(false);
  }, []);

  useEffect(() => {
    const onShortcut = (e: KeyboardEvent) => {
      if (e.repeat) return;
      if (e.code === 'KeyM') {
        handleToggleMute();
      } else if (e.code === 'KeyV') {
        handleReplayComms();
      } else if (e.code === 'KeyR') {
        handleRestart();
      } else if (e.code === 'KeyH') {
        setControlsCollapsed((p) => !p);
      }
    };
    window.addEventListener('keydown', onShortcut);
    return () => window.removeEventListener('keydown', onShortcut);
  }, [handleToggleMute, handleReplayComms, handleRestart]);

  return (
    <main className="relative h-screen w-screen overflow-hidden bg-[#0B0C10]">
      {/* Isolated Three.js WebGL Viewport Container */}
      <div
        ref={mountRef}
        className="h-full w-full cursor-grab active:cursor-grabbing"
        aria-label="Chicago Sunset Third-Person Stealth Action Viewport"
      />

      {/* Tactical HUD & Comms Overlay */}
      <TacticalHud
        hud={hud}
        subtitle={subtitle}
        muted={muted}
        showTouchControls={showTouchControls}
        controlsCollapsed={controlsCollapsed}
        damageFlash={damageFlash}
        onToggleMute={handleToggleMute}
        onReplayComms={handleReplayComms}
        onRestart={handleRestart}
        onToggleTouch={() => setShowTouchControls((p) => !p)}
        onToggleControlsBar={() => setControlsCollapsed((p) => !p)}
        onTriggerInteract={() => engineRef.current?.triggerInteract()}
      />

      {/* Mobile / Optional On-Screen Touch Controls */}
      {showTouchControls && hud.phase !== 'COMPLETE' && hud.phase !== 'FAILED' && (
        <TouchControls
          hud={hud}
          onJoystick={(x, y) => engineRef.current?.setTouchJoystick(x, y)}
          onCrouch={() => engineRef.current?.toggleCrouch()}
          onSprint={(active) => engineRef.current?.setSprint(active)}
          onPeek={(side) => engineRef.current?.setPeek(side)}
          onInteract={() => engineRef.current?.triggerInteract()}
        />
      )}
    </main>
  );
}

export default App;
