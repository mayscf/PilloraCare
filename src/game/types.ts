export type AlertLevel = 'UNAWARE' | 'SUSPICIOUS' | 'ALERTED';

export type MissionPhase =
  | 'INFILTRATE'
  | 'RECOVER_DRIVE'
  | 'EXTRACT'
  | 'COMPLETE'
  | 'FAILED';

export type Speaker = 'ELENA' | 'ZERO';

export interface CommsLine {
  id: string;
  cueKey?: string;
  speaker: Speaker;
  text: string;
  timestamp: number;
}

export type RadarBlipKind = 'guard' | 'camera' | 'civilian' | 'objective' | 'vehicle';

export interface RadarBlip {
  id: string;
  kind: RadarBlipKind;
  dx: number; // world X offset relative to Zero
  dz: number; // world Z offset relative to Zero
  yaw?: number;
  alert?: AlertLevel;
}

export interface RadarTelemetry {
  cameraYaw: number;
  playerYaw: number;
  sniperDx: number;
  sniperDz: number;
  sniperExposed: boolean;
  blips: RadarBlip[];
}

export interface HudSnapshot {
  phase: MissionPhase;
  alertLevel: AlertLevel;
  suspicion: number; // 0..100
  sniperExposure: number; // 0..100
  sniperLocked: boolean;
  crouched: boolean;
  sprinting: boolean;
  inCover: boolean;
  blendingIn: boolean;
  peekingSide: 'none' | 'left' | 'right';
  driving: boolean;
  vehicleSpeedKmh: number;
  distanceToObjective: number;
  objectiveLabel: string;
  nearbyPrompt: string | null;
  health: number; // 0..100
  elapsedSeconds: number;
  silentBonus: boolean;
  spottedCount: number;
  hasBriefcase: boolean;
  radar: RadarTelemetry;
}

export interface InputState {
  forward: boolean;
  backward: boolean;
  left: boolean;
  right: boolean;
  sprint: boolean;
  crouch: boolean;
  peekLeft: boolean;
  peekRight: boolean;
  joyX: number; // -1..1
  joyY: number; // -1..1
}

export interface ColliderBox {
  id: string;
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  height: number;
  blocksSight: boolean;
  blocksSniper: boolean;
  isCover: boolean;
}
