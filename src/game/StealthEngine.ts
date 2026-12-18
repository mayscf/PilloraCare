import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { createProceduralTextures, type TextureBundle } from './textures';
import {
  buildBriefcaseObjective,
  buildCivilianModel,
  buildGetawayCar,
  buildGuardModel,
  buildSniperModel,
  buildZeroModel,
  type BriefcaseRig,
  type CharacterRig,
  type SniperRig,
  type VehicleRig,
} from './models';
import { buildChicagoSunsetWorld, type WorldData } from './world';
import type { TacticalAudioEngine } from './audio';
import type { AlertLevel, ColliderBox, HudSnapshot, InputState, MissionPhase, RadarBlip } from './types';

interface GuardActor {
  id: string;
  rig: CharacterRig;
  coneMesh: THREE.Mesh;
  coneMat: THREE.MeshBasicMaterial;
  waypoints: THREE.Vector3[];
  wpIndex: number;
  baseSpeed: number;
  pos: THREE.Vector3;
  yaw: number;
  state: AlertLevel;
  investigatePos: THREE.Vector3 | null;
  waitTimer: number;
  walkPhase: number;
  attackCooldown: number;
}

interface CivilianActor {
  id: string;
  rig: CharacterRig;
  waypoints: THREE.Vector3[];
  wpIndex: number;
  dir: 1 | -1;
  baseSpeed: number;
  pos: THREE.Vector3;
  yaw: number;
  waitTimer: number;
  walkPhase: number;
}

// Reusable scratch math objects (zero GC in render loop)
const _v1 = new THREE.Vector3();
const _v2 = new THREE.Vector3();
const _v3 = new THREE.Vector3();
const _camTarget = new THREE.Vector3();
const _camDesired = new THREE.Vector3();

function segmentIntersectsAABB2D(
  ax: number,
  az: number,
  bx: number,
  bz: number,
  box: ColliderBox
): boolean {
  const dx = bx - ax;
  const dz = bz - az;
  let tmin = 0;
  let tmax = 1;

  if (Math.abs(dx) < 1e-6) {
    if (ax < box.minX || ax > box.maxX) return false;
  } else {
    const invD = 1 / dx;
    let t1 = (box.minX - ax) * invD;
    let t2 = (box.maxX - ax) * invD;
    if (t1 > t2) [t1, t2] = [t2, t1];
    tmin = Math.max(tmin, t1);
    tmax = Math.min(tmax, t2);
    if (tmin > tmax) return false;
  }

  if (Math.abs(dz) < 1e-6) {
    if (az < box.minZ || az > box.maxZ) return false;
  } else {
    const invD = 1 / dz;
    let t1 = (box.minZ - az) * invD;
    let t2 = (box.maxZ - az) * invD;
    if (t1 > t2) [t1, t2] = [t2, t1];
    tmin = Math.max(tmin, t1);
    tmax = Math.min(tmax, t2);
    if (tmin > tmax) return false;
  }

  return true;
}

function segmentIntersectsAABB3D(
  ax: number,
  ay: number,
  az: number,
  bx: number,
  by: number,
  bz: number,
  box: ColliderBox
): number | null {
  const dx = bx - ax;
  const dy = by - ay;
  const dz = bz - az;
  let tmin = 0;
  let tmax = 1;

  const axes: [number, number, number, number][] = [
    [ax, dx, box.minX, box.maxX],
    [ay, dy, 0, box.height],
    [az, dz, box.minZ, box.maxZ],
  ];

  for (const [o, d, minB, maxB] of axes) {
    if (Math.abs(d) < 1e-6) {
      if (o < minB || o > maxB) return null;
    } else {
      const inv = 1 / d;
      let t1 = (minB - o) * inv;
      let t2 = (maxB - o) * inv;
      if (t1 > t2) [t1, t2] = [t2, t1];
      tmin = Math.max(tmin, t1);
      tmax = Math.min(tmax, t2);
      if (tmin > tmax) return null;
    }
  }
  return tmin;
}

function createVisionConeMesh(range: number, fovRad: number): { mesh: THREE.Mesh; mat: THREE.MeshBasicMaterial } {
  const shape = new THREE.Shape();
  shape.moveTo(0, 0);
  const segs = 20;
  for (let i = 0; i <= segs; i++) {
    const angle = -fovRad / 2 + (fovRad * i) / segs;
    shape.lineTo(Math.sin(angle) * range, Math.cos(angle) * range);
  }
  shape.closePath();
  const geo = new THREE.ShapeGeometry(shape);
  geo.rotateX(Math.PI / 2);
  const mat = new THREE.MeshBasicMaterial({
    color: 0x94a3b8,
    transparent: true,
    opacity: 0.16,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.position.y = 0.045;
  return { mesh, mat };
}

export class StealthGameEngine {
  private container: HTMLElement;
  private audio: TacticalAudioEngine;
  private onHudUpdate: (hud: HudSnapshot) => void;
  private onDamageFlash?: () => void;

  private renderer!: THREE.WebGLRenderer;
  private scene!: THREE.Scene;
  private camera!: THREE.PerspectiveCamera;
  private isSoftwareGl = false;
  private textures!: TextureBundle;
  private world!: WorldData;

  private zeroRig!: CharacterRig;
  private carRig!: VehicleRig;
  private briefcaseRig!: BriefcaseRig;
  private sniperRig!: SniperRig;
  private guards: GuardActor[] = [];
  private civilians: CivilianActor[] = [];
  private dustPoints: THREE.Points | null = null;
  private dustBaseY: Float32Array | null = null;

  private input: InputState = {
    forward: false,
    backward: false,
    left: false,
    right: false,
    sprint: false,
    crouch: false,
    peekLeft: false,
    peekRight: false,
    joyX: 0,
    joyY: 0,
  };

  // Player & Vehicle State
  private zeroPos = new THREE.Vector3(-22, 0, 17.5);
  private zeroYaw = Math.PI; // facing North (-Z) into alley
  private zeroWalkPhase = 0;
  private zeroMoveBlend = 0;
  private zeroSprintBlend = 0;
  private zeroCrouchBlend = 0;
  private zeroCoverBlend = 0;
  private zeroTurnBank = 0;
  private pickupAnimTimer = 0;
  private stepAccum = 0;
  private crouched = false;
  private inCover = false;
  private blendingIn = false;
  private peekingSide: 'none' | 'left' | 'right' = 'none';
  private peekWeight = 0;

  private driving = false;
  private carPos = new THREE.Vector3();
  private carYaw = 0;
  private carSpeed = 0;
  private carPitch = 0;
  private carSteerAngle = 0;
  private wheelSpin = 0;

  // Camera orbit state (0 = directly behind Zero facing North -Z into the alley)
  private camYaw = 0;
  private camPitch = 0.31;
  private camRoll = 0;
  private isPointerDragging = false;
  private lastPointerX = 0;
  private lastPointerY = 0;

  // Mission & Threat State
  private phase: MissionPhase = 'INFILTRATE';
  private suspicion = 0;
  private alertLevel: AlertLevel = 'UNAWARE';
  private sniperExposure = 0;
  private sniperSweepPhase = 0;
  private sniperCurrentTarget = new THREE.Vector3(0, 0, -6);
  private sniperCooldown = 0;
  private health = 100;
  private hasBriefcase = false;
  private elapsedSeconds = 0;
  private spottedCount = 0;

  // Narrative one-shot voice flags
  private firedCues = new Set<string>();
  private lastAlertCommsTime = -10;
  private lastSniperCommsTime = -10;

  private clock = new THREE.Clock();
  private frameId = 0;
  private disposed = false;
  private hudEmitAccum = 0;

  constructor(
    container: HTMLElement,
    audio: TacticalAudioEngine,
    onHudUpdate: (hud: HudSnapshot) => void,
    onDamageFlash?: () => void
  ) {
    this.container = container;
    this.audio = audio;
    this.onHudUpdate = onHudUpdate;
    this.onDamageFlash = onDamageFlash;

    this.initScene();
    this.bindInputEvents();
    this.resetMission(true);
    this.startLoop();
  }

  private initScene() {
    this.isSoftwareGl = (() => {
      const gl = document.createElement('canvas').getContext('webgl2');
      if (!gl) return true;
      const ext = gl.getExtension('WEBGL_debug_renderer_info');
      const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
      const gpu = String(gl.getParameter(param));
      gl.getExtension('WEBGL_lose_context')?.loseContext();
      return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
    })();

    this.renderer = new THREE.WebGLRenderer({
      antialias: !this.isSoftwareGl,
      powerPreference: 'high-performance',
    });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.12;
    this.renderer.setPixelRatio(this.isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2));
    this.renderer.setSize(this.container.clientWidth, this.container.clientHeight);
    this.renderer.shadowMap.enabled = !this.isSoftwareGl;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.container.appendChild(this.renderer.domElement);

    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(
      54,
      Math.max(1, this.container.clientWidth) / Math.max(1, this.container.clientHeight),
      0.15,
      360
    );

    // Studio/sunset environment reflections for PBR car paint & metals
    const pmremGenerator = new THREE.PMREMGenerator(this.renderer);
    this.scene.environment = pmremGenerator.fromScene(new RoomEnvironment(), 0.04).texture;
    pmremGenerator.dispose();

    this.textures = createProceduralTextures(
      this.isSoftwareGl ? 1 : this.renderer.capabilities.getMaxAnisotropy()
    );
    this.world = buildChicagoSunsetWorld(this.scene, this.textures, this.isSoftwareGl);

    // Build Zero
    this.zeroRig = buildZeroModel(this.textures);
    this.scene.add(this.zeroRig.root);

    // Build Getaway Car
    this.carRig = buildGetawayCar(this.textures);
    this.scene.add(this.carRig.root);

    // Build Briefcase Objective
    this.briefcaseRig = buildBriefcaseObjective();
    this.briefcaseRig.root.position.copy(this.world.briefcasePos);
    this.scene.add(this.briefcaseRig.root);

    // Build Elevated Rooftop Sniper
    this.sniperRig = buildSniperModel(this.scene);
    this.sniperRig.root.position.copy(this.world.sniperTowerPos);
    this.scene.add(this.sniperRig.root);

    // Build Guards
    this.world.guardConfigs.forEach((cfg) => {
      const rig = buildGuardModel(this.textures, cfg.shirtTint);
      const { mesh: coneMesh, mat: coneMat } = createVisionConeMesh(12.2, Math.PI * 0.38);
      rig.root.add(coneMesh);
      this.scene.add(rig.root);

      this.guards.push({
        id: cfg.id,
        rig,
        coneMesh,
        coneMat,
        waypoints: cfg.waypoints,
        wpIndex: 1,
        baseSpeed: cfg.speed,
        pos: cfg.waypoints[0].clone(),
        yaw: 0,
        state: 'UNAWARE',
        investigatePos: null,
        waitTimer: 0,
        walkPhase: Math.random() * Math.PI * 2,
        attackCooldown: 0,
      });
    });

    // Build Civilian Crowds
    this.world.civilianConfigs.forEach((cfg) => {
      const rig = buildCivilianModel(this.textures, cfg.coatTint, cfg.hairTint);
      this.scene.add(rig.root);
      const startPos = cfg.waypoints[0].clone();
      const nextPos = cfg.waypoints[Math.min(1, cfg.waypoints.length - 1)];
      const yaw = Math.atan2(nextPos.x - startPos.x, nextPos.z - startPos.z);
      rig.root.position.copy(startPos);
      rig.root.rotation.y = yaw;

      this.civilians.push({
        id: cfg.id,
        rig,
        waypoints: cfg.waypoints,
        wpIndex: Math.min(1, cfg.waypoints.length - 1),
        dir: 1,
        baseSpeed: cfg.speed,
        pos: startPos,
        yaw,
        waitTimer: 0,
        walkPhase: Math.random() * Math.PI * 2,
      });
    });

    // Subtle sunset floating dusk dust motes in alley & courtyard
    const dustCount = 110;
    const dustPos = new Float32Array(dustCount * 3);
    const dustBaseY = new Float32Array(dustCount);
    for (let i = 0; i < dustCount; i++) {
      dustPos[i * 3] = (Math.random() - 0.5) * 66;
      const y = 0.5 + Math.random() * 6.5;
      dustPos[i * 3 + 1] = y;
      dustBaseY[i] = y;
      dustPos[i * 3 + 2] = -24 + Math.random() * 52;
    }
    const dustGeo = new THREE.BufferGeometry();
    dustGeo.setAttribute('position', new THREE.BufferAttribute(dustPos, 3));
    const dustMat = new THREE.PointsMaterial({
      color: 0xffa65c,
      size: 0.09,
      transparent: true,
      opacity: 0.48,
      depthWrite: false,
    });
    this.dustPoints = new THREE.Points(dustGeo, dustMat);
    this.dustBaseY = dustBaseY;
    this.scene.add(this.dustPoints);

    if (!this.isSoftwareGl) {
      this.renderer.compile(this.scene, this.camera);
    }
  }

  public resetMission(silentIntro = false) {
    this.phase = 'INFILTRATE';
    this.suspicion = 0;
    this.alertLevel = 'UNAWARE';
    this.sniperExposure = 0;
    this.sniperCooldown = 0;
    this.health = 100;
    this.hasBriefcase = false;
    this.elapsedSeconds = 0;
    this.spottedCount = 0;
    this.firedCues.clear();

    // Reset Zero
    this.zeroPos.set(-22, 0, 17.5);
    this.zeroYaw = Math.PI;
    this.zeroWalkPhase = 0;
    this.zeroMoveBlend = 0;
    this.zeroSprintBlend = 0;
    this.zeroCrouchBlend = 0;
    this.zeroCoverBlend = 0;
    this.zeroTurnBank = 0;
    this.pickupAnimTimer = 0;
    this.peekWeight = 0;
    this.crouched = false;
    this.inCover = false;
    this.blendingIn = false;
    this.driving = false;
    this.zeroRig.root.visible = true;
    this.zeroRig.root.position.copy(this.zeroPos);
    this.zeroRig.root.rotation.y = this.zeroYaw;

    // Reset Car
    this.carPos.copy(this.world.carStartPos);
    this.carYaw = this.world.carStartYaw;
    this.carSpeed = 0;
    this.carPitch = 0;
    this.carSteerAngle = 0;
    this.carRig.chassis.rotation.set(0, 0, 0);
    this.carRig.root.position.copy(this.carPos);
    this.carRig.root.rotation.y = this.carYaw;
    this.carRig.headlights.forEach((l) => (l.intensity = 1.0));

    // Reset Briefcase & Extraction
    this.briefcaseRig.caseGroup.visible = true;
    this.briefcaseRig.beaconRing.visible = true;
    this.world.extractionRing.visible = false;

    // Reset Guards
    this.guards.forEach((g) => {
      g.pos.copy(g.waypoints[0]);
      g.wpIndex = 1;
      g.state = 'UNAWARE';
      g.investigatePos = null;
      g.waitTimer = 0;
      g.attackCooldown = 0;
      g.rig.root.position.copy(g.pos);
    });

    // Reset Civilians
    this.civilians.forEach((c) => {
      c.pos.copy(c.waypoints[0]);
      c.wpIndex = Math.min(1, c.waypoints.length - 1);
      c.dir = 1;
      c.waitTimer = 0;
      const next = c.waypoints[c.wpIndex];
      c.yaw = Math.atan2(next.x - c.pos.x, next.z - c.pos.z);
      c.rig.root.position.copy(c.pos);
      c.rig.root.rotation.y = c.yaw;
    });

    // Reset courtyard floodlights
    this.world.courtyardFloodLights.forEach((light, idx) => {
      light.color.setHex(idx === 0 ? 0xffbe6b : 0xff9f45);
      light.intensity = idx === 0 ? 9.2 : 6.8;
    });

    // Reset Camera smoothly behind Zero looking North into Wabash Alley
    this.camYaw = 0;
    this.camPitch = 0.31;
    this.camRoll = 0;
    this.camera.fov = 54;
    this.camera.updateProjectionMatrix();
    this.camera.position.set(-22 + 0.52, 3.15, 22.15);
    this.camera.lookAt(-22 + 0.52, 1.52, 17.5);

    this.audio.updateEngine(false, 0);
    if (!silentIntro) {
      this.audio.clearComms();
    }

    // Opening comms briefing
    window.setTimeout(() => {
      if (this.disposed) return;
      this.triggerCue(
        'intro-elena',
        'ELENA',
        'Zero, dusk is settling over Wabash. The encrypted drive sits inside the north alcove. Stay close to cover, blend with the street crowd, and watch the sniper.'
      );
      window.setTimeout(() => {
        if (this.disposed || this.phase !== 'INFILTRATE') return;
        this.triggerCue('intro-zero', 'ZERO', 'Copy, Elena. Moving in.');
      }, 6800);
    }, 600);

    this.emitHud();
  }

  private triggerCue(id: string, speaker: 'ELENA' | 'ZERO', text: string, priority = false) {
    if (this.firedCues.has(id)) return;
    this.firedCues.add(id);
    this.audio.speak(speaker, text, priority, id);
  }

  // --- INPUT & TOUCH API ---
  public setTouchJoystick(x: number, y: number) {
    this.input.joyX = THREE.MathUtils.clamp(x, -1, 1);
    this.input.joyY = THREE.MathUtils.clamp(y, -1, 1);
  }

  public toggleCrouch() {
    if (this.driving || this.phase === 'COMPLETE' || this.phase === 'FAILED') return;
    this.crouched = !this.crouched;
  }

  public setSprint(active: boolean) {
    this.input.sprint = active;
  }

  public setPeek(side: 'left' | 'right' | 'none') {
    this.input.peekLeft = side === 'left';
    this.input.peekRight = side === 'right';
  }

  public triggerInteract() {
    this.audio.unlock();
    if (this.phase === 'COMPLETE' || this.phase === 'FAILED') return;

    // 1. Driving toggle
    if (this.driving) {
      this.exitCar();
      return;
    }

    // 2. Recover Briefcase if near
    if (!this.hasBriefcase && this.zeroPos.distanceTo(this.world.briefcasePos) < 2.8) {
      this.recoverBriefcase();
      return;
    }

    // 3. Enter Getaway Coupe if near
    if (this.zeroPos.distanceTo(this.carPos) < 3.9) {
      this.enterCar();
    }
  }

  private recoverBriefcase() {
    this.hasBriefcase = true;
    this.pickupAnimTimer = 0.65;
    this.phase = 'EXTRACT';
    this.briefcaseRig.caseGroup.visible = false;
    this.briefcaseRig.beaconRing.visible = false;
    this.world.extractionRing.visible = true;
    this.audio.playPickupChime();

    this.triggerCue('briefcase-zero', 'ZERO', 'I have the encrypted drive. Heading to extraction.', true);
    window.setTimeout(() => {
      if (this.disposed || this.phase !== 'EXTRACT') return;
      this.triggerCue(
        'briefcase-elena',
        'ELENA',
        'Nicely done. Your coupe is waiting on Fulton Street, or slip quietly past the east alley.'
      );
    }, 3600);
  }

  private enterCar() {
    this.driving = true;
    this.crouched = false;
    this.zeroRig.root.visible = false;
    this.carRig.headlights.forEach((l) => (l.intensity = 4.5));
    this.audio.playCarDoor();
    if (!this.firedCues.has('car-zero')) {
      this.triggerCue('car-zero', 'ZERO', 'Behind the wheel. Clearing the block.');
    }
  }

  private exitCar() {
    if (Math.abs(this.carSpeed) > 6) return; // slow down before exiting
    this.driving = false;
    this.carSpeed = 0;
    this.audio.updateEngine(false, 0);
    this.audio.playCarDoor();
    this.carRig.headlights.forEach((l) => (l.intensity = 1.2));

    // Place Zero cleanly beside driver door (left side of car)
    const sideOffsetX = -Math.cos(this.carYaw) * 1.75;
    const sideOffsetZ = Math.sin(this.carYaw) * 1.75;
    this.zeroPos.set(this.carPos.x + sideOffsetX, 0, this.carPos.z + sideOffsetZ);
    this.resolveCharacterCollisions(this.zeroPos, 0.42);
    this.zeroYaw = this.carYaw;
    this.zeroRig.root.visible = true;
  }

  private bindInputEvents() {
    const onKeyDown = (e: KeyboardEvent) => {
      this.audio.unlock();
      switch (e.code) {
        case 'KeyW':
        case 'ArrowUp':
          this.input.forward = true;
          break;
        case 'KeyS':
        case 'ArrowDown':
          this.input.backward = true;
          break;
        case 'KeyA':
        case 'ArrowLeft':
          this.input.left = true;
          break;
        case 'KeyD':
        case 'ArrowRight':
          this.input.right = true;
          break;
        case 'ShiftLeft':
        case 'ShiftRight':
          this.input.sprint = true;
          break;
        case 'KeyC':
          if (!e.repeat) this.toggleCrouch();
          break;
        case 'KeyQ':
          this.input.peekLeft = true;
          break;
        case 'KeyE':
          this.input.peekRight = true;
          break;
        case 'KeyF':
          if (!e.repeat) this.triggerInteract();
          break;
      }
    };

    const onKeyUp = (e: KeyboardEvent) => {
      switch (e.code) {
        case 'KeyW':
        case 'ArrowUp':
          this.input.forward = false;
          break;
        case 'KeyS':
        case 'ArrowDown':
          this.input.backward = false;
          break;
        case 'KeyA':
        case 'ArrowLeft':
          this.input.left = false;
          break;
        case 'KeyD':
        case 'ArrowRight':
          this.input.right = false;
          break;
        case 'ShiftLeft':
        case 'ShiftRight':
          this.input.sprint = false;
          break;
        case 'KeyQ':
          this.input.peekLeft = false;
          break;
        case 'KeyE':
          this.input.peekRight = false;
          break;
      }
    };

    const canvas = this.renderer.domElement;
    const onPointerDown = (e: PointerEvent) => {
      this.audio.unlock();
      if (e.button !== 0 && e.pointerType === 'mouse') return;
      this.isPointerDragging = true;
      this.lastPointerX = e.clientX;
      this.lastPointerY = e.clientY;
    };
    const onPointerMove = (e: PointerEvent) => {
      if (!this.isPointerDragging) return;
      const dx = e.clientX - this.lastPointerX;
      const dy = e.clientY - this.lastPointerY;
      this.lastPointerX = e.clientX;
      this.lastPointerY = e.clientY;
      this.camYaw -= dx * 0.0055;
      this.camPitch = THREE.MathUtils.clamp(this.camPitch + dy * 0.004, 0.1, 0.85);
    };
    const onPointerUp = () => {
      this.isPointerDragging = false;
    };

    const onResize = () => {
      if (this.disposed) return;
      const w = Math.max(1, this.container.clientWidth);
      const h = Math.max(1, this.container.clientHeight);
      this.camera.aspect = w / h;
      this.camera.updateProjectionMatrix();
      this.renderer.setSize(w, h);
    };

    const onContextLost = (e: Event) => {
      e.preventDefault();
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('resize', onResize);
    canvas.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);
    canvas.addEventListener('webglcontextlost', onContextLost);

    this.cleanupEvents = () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('resize', onResize);
      canvas.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
      canvas.removeEventListener('webglcontextlost', onContextLost);
    };
  }
  private cleanupEvents = () => {};

  private resolveCharacterCollisions(pos: THREE.Vector3, radius: number) {
    // World outer limits
    pos.x = THREE.MathUtils.clamp(pos.x, -42, 42);
    pos.z = THREE.MathUtils.clamp(pos.z, -24, 33);

    for (const box of this.world.colliders) {
      const closestX = THREE.MathUtils.clamp(pos.x, box.minX, box.maxX);
      const closestZ = THREE.MathUtils.clamp(pos.z, box.minZ, box.maxZ);
      const dx = pos.x - closestX;
      const dz = pos.z - closestZ;
      const distSq = dx * dx + dz * dz;
      if (distSq < radius * radius) {
        if (distSq > 1e-6) {
          const dist = Math.sqrt(distSq);
          const push = radius - dist;
          pos.x += (dx / dist) * push;
          pos.z += (dz / dist) * push;
        } else {
          // Inside box: push out shortest axis
          const leftPen = Math.abs(pos.x - box.minX);
          const rightPen = Math.abs(box.maxX - pos.x);
          const topPen = Math.abs(pos.z - box.minZ);
          const botPen = Math.abs(box.maxZ - pos.z);
          const m = Math.min(leftPen, rightPen, topPen, botPen);
          if (m === leftPen) pos.x = box.minX - radius;
          else if (m === rightPen) pos.x = box.maxX + radius;
          else if (m === topPen) pos.z = box.minZ - radius;
          else pos.z = box.maxZ + radius;
        }
      }
    }
  }

  private findNearestCoverBox(pos: THREE.Vector3): { box: ColliderBox; normalX: number; normalZ: number } | null {
    let bestBox: ColliderBox | null = null;
    let bestDistSq = 1.25 * 1.25;
    let bestNx = 0;
    let bestNz = 0;

    for (const box of this.world.colliders) {
      if (!box.isCover) continue;
      const closestX = THREE.MathUtils.clamp(pos.x, box.minX, box.maxX);
      const closestZ = THREE.MathUtils.clamp(pos.z, box.minZ, box.maxZ);
      const dx = pos.x - closestX;
      const dz = pos.z - closestZ;
      const distSq = dx * dx + dz * dz;
      if (distSq < bestDistSq) {
        bestDistSq = distSq;
        bestBox = box;
        const len = Math.hypot(dx, dz);
        if (len > 1e-4) {
          bestNx = dx / len;
          bestNz = dz / len;
        } else {
          bestNx = 0;
          bestNz = 1;
        }
      }
    }
    return bestBox ? { box: bestBox, normalX: bestNx, normalZ: bestNz } : null;
  }

  private hasLineOfSight2D(ax: number, az: number, bx: number, bz: number, zeroIsCrouchedInCover: boolean): boolean {
    for (const box of this.world.colliders) {
      if (!box.blocksSight) continue;
      // Low cover only blocks sight if Zero is crouched (or tall obstacle >= 1.6m)
      if (box.height < 1.65 && !zeroIsCrouchedInCover) continue;
      if (segmentIntersectsAABB2D(ax, az, bx, bz, box)) {
        return false;
      }
    }
    return true;
  }

  private computeThreatHeadLookYaw(): number {
    // Subtle secondary head tracking toward highest-priority nearby threat (sniper lock or alerted/suspicious guard)
    let targetX: number | null = null;
    let targetZ: number | null = null;
    let bestScore = 0;

    if (this.sniperExposure > 20) {
      targetX = this.world.sniperTowerPos.x;
      targetZ = this.world.sniperTowerPos.z;
      bestScore = 100;
    }

    for (const g of this.guards) {
      const dist = Math.hypot(g.pos.x - this.zeroPos.x, g.pos.z - this.zeroPos.z);
      if (dist > 14) continue;
      const alertWeight = g.state === 'ALERTED' ? 90 : g.state === 'SUSPICIOUS' ? 60 : 22;
      const score = alertWeight - dist * 1.4;
      if (score > bestScore) {
        bestScore = score;
        targetX = g.pos.x;
        targetZ = g.pos.z;
      }
    }

    if (targetX === null || targetZ === null) return 0;
    const worldAngle = Math.atan2(targetX - this.zeroPos.x, targetZ - this.zeroPos.z);
    let rel = worldAngle - this.zeroYaw;
    while (rel > Math.PI) rel -= Math.PI * 2;
    while (rel < -Math.PI) rel += Math.PI * 2;
    return Math.abs(rel) < 1.35 ? THREE.MathUtils.clamp(rel * 0.65, -0.72, 0.72) : 0;
  }

  private animateHumanRig(
    rig: CharacterRig,
    dt: number,
    elapsed: number,
    opts: {
      moving: boolean;
      sprinting: boolean;
      crouched: boolean;
      inCover: boolean;
      walkPhase: number;
      peekWeight: number;
      headYawLook: number;
      isZero?: boolean;
      moveBlend?: number;
      sprintBlend?: number;
      crouchBlend?: number;
      coverBlend?: number;
      turnBank?: number;
      alertPose?: number;
      pickupWeight?: number;
    }
  ) {
    const { moving, sprinting, crouched, inCover, walkPhase, peekWeight, headYawLook, isZero } = opts;
    const m = opts.moveBlend ?? (moving ? 1 : 0);
    const sp = opts.sprintBlend ?? (moving && sprinting ? 1 : 0);
    const cr = opts.crouchBlend ?? (crouched ? 1 : 0);
    const cv = opts.coverBlend ?? (inCover ? 1 : 0);
    const bank = opts.turnBank ?? 0;
    const alertPose = opts.alertPose ?? 0;
    const pickup = opts.pickupWeight ?? 0;

    // 1. Breathing & Idle Weight Shift
    const breathFreq = THREE.MathUtils.lerp(1.75, 4.1, sp);
    const breathAmp = THREE.MathUtils.lerp(0.015, 0.028, sp);
    const breath = Math.sin(elapsed * breathFreq);

    // 2. Blended Hip Height, Stride Bob & Crouch Stance
    const walkBob = Math.abs(Math.sin(walkPhase)) * THREE.MathUtils.lerp(0.038, 0.068, sp) * (1 - cr * 0.45);
    const baseHipY = THREE.MathUtils.lerp(0.93, 0.61, cr) - Math.abs(peekWeight) * 0.04 - pickup * 0.14;
    const targetHipY = baseHipY + walkBob * m + breath * 0.008 * (1 - m);
    rig.hips.position.y = THREE.MathUtils.damp(rig.hips.position.y, targetHipY, 14, dt);

    // Hip lateral weight shift & athletic turn bank
    const idleHipRoll = Math.sin(elapsed * 0.9) * 0.024;
    const strideHipRoll = Math.sin(walkPhase) * THREE.MathUtils.lerp(0.03, 0.055, sp);
    const hipRoll = THREE.MathUtils.lerp(idleHipRoll, strideHipRoll, m) + bank * 0.09;
    rig.hips.rotation.z = THREE.MathUtils.damp(rig.hips.rotation.z, hipRoll, 11, dt);

    // 3. Blended Torso Pitch, Counter-Twist & Cover Peek Lean
    const standIdlePitch = 0.025 + cv * 0.08;
    const standMovePitch = THREE.MathUtils.lerp(0.07, 0.31, sp);
    const crouchPitch = THREE.MathUtils.lerp(0.35, 0.25, cv);
    const uprightPitch = THREE.MathUtils.lerp(standIdlePitch, standMovePitch, m);
    const targetTorsoPitch = THREE.MathUtils.lerp(uprightPitch, crouchPitch, cr) + pickup * 0.42;
    rig.torso.rotation.x = THREE.MathUtils.damp(rig.torso.rotation.x, targetTorsoPitch, 12, dt);

    const idleTorsoYaw = Math.sin(elapsed * 0.62) * 0.032;
    const strideTorsoYaw = -Math.sin(walkPhase) * THREE.MathUtils.lerp(0.09, 0.17, sp);
    const torsoYaw =
      THREE.MathUtils.lerp(idleTorsoYaw, strideTorsoYaw, m) +
      peekWeight * 0.34 +
      bank * 0.16;
    rig.torso.rotation.y = THREE.MathUtils.damp(rig.torso.rotation.y, torsoYaw, 11, dt);

    // Cover peeking lean: shift hips smoothly around cover edge + tilt torso & shoulder
    const targetPeekRoll = -peekWeight * 0.38 - bank * 0.18;
    const targetPeekShift = peekWeight * 0.42;
    rig.torso.rotation.z = THREE.MathUtils.damp(rig.torso.rotation.z, targetPeekRoll, 13, dt);
    rig.hips.position.x = THREE.MathUtils.damp(rig.hips.position.x, targetPeekShift, 13, dt);

    // Chest breathing expansion
    const chestScale = 1 + breath * breathAmp;
    rig.chest.scale.set(chestScale, 1, chestScale);

    // Coat tail secondary motion for Zero (reactive to sprint speed + turn + stride)
    if (rig.coatTailL && rig.coatTailR) {
      const coatFlare =
        0.02 +
        m * (0.09 + sp * 0.24) +
        m * Math.abs(Math.sin(walkPhase)) * 0.075 +
        Math.abs(bank) * 0.1;
      rig.coatTailL.rotation.x = THREE.MathUtils.damp(rig.coatTailL.rotation.x, coatFlare, 9, dt);
      rig.coatTailR.rotation.x = THREE.MathUtils.damp(rig.coatTailR.rotation.x, coatFlare * 0.92, 9, dt);
    }

    // 4. Head Secondary Motion (Look around idle + threat/aim tracking + turn anticipation + peek)
    const idleScan =
      isZero && m < 0.15
        ? Math.sin(elapsed * 0.58) * 0.24 * Math.max(0, Math.sin(elapsed * 0.21))
        : 0;
    const targetHeadYaw = THREE.MathUtils.clamp(
      headYawLook + idleScan + peekWeight * 0.34 + bank * 0.28,
      -0.85,
      0.85
    );
    rig.head.rotation.y = THREE.MathUtils.damp(rig.head.rotation.y, targetHeadYaw, 8.5, dt);
    rig.head.rotation.x = THREE.MathUtils.damp(
      rig.head.rotation.x,
      THREE.MathUtils.lerp(breath * 0.015 - sp * 0.14, -0.2, cr),
      9,
      dt
    );
    rig.head.rotation.z = THREE.MathUtils.damp(rig.head.rotation.z, peekWeight * 0.12 - bank * 0.1, 9, dt);

    // 5. Blended Articulated Legs (Idle -> Walk -> Sprint -> Stealth Crouch)
    const lSin = Math.sin(walkPhase);
    const rSin = Math.sin(walkPhase + Math.PI);
    const thighAmp = THREE.MathUtils.lerp(0.5, 0.84, sp) * (1 - cr * 0.22);
    const idleLThigh = THREE.MathUtils.lerp(-0.03, -0.78, cr);
    const idleRThigh = THREE.MathUtils.lerp(0.04, -0.62, cr);
    const idleLKnee = THREE.MathUtils.lerp(0.07, 1.38, cr);
    const idleRKnee = THREE.MathUtils.lerp(0.04, 1.24, cr);
    const idleLFoot = THREE.MathUtils.lerp(-0.04, -0.58, cr);
    const idleRFoot = THREE.MathUtils.lerp(-0.08, -0.62, cr);

    const crouchThighBias = -0.68 * cr;
    const crouchKneeBias = THREE.MathUtils.lerp(0.08, 1.25, cr);
    const swingKneeGain = THREE.MathUtils.lerp(0.6, 1.05, sp);

    const moveLThigh = crouchThighBias - lSin * thighAmp;
    const moveRThigh = crouchThighBias - rSin * thighAmp;
    const moveLKnee = crouchKneeBias + Math.max(0, -lSin) * swingKneeGain + Math.max(0, lSin) * 0.16;
    const moveRKnee = crouchKneeBias + Math.max(0, -rSin) * swingKneeGain + Math.max(0, rSin) * 0.16;
    const moveLFoot = THREE.MathUtils.lerp(-moveLThigh * 0.35 - moveLKnee * 0.35, -0.54, cr);
    const moveRFoot = THREE.MathUtils.lerp(-moveRThigh * 0.35 - moveRKnee * 0.35, -0.54, cr);

    rig.leftHip.rotation.x = THREE.MathUtils.damp(rig.leftHip.rotation.x, THREE.MathUtils.lerp(idleLThigh, moveLThigh, m), 16, dt);
    rig.rightHip.rotation.x = THREE.MathUtils.damp(rig.rightHip.rotation.x, THREE.MathUtils.lerp(idleRThigh, moveRThigh, m), 16, dt);
    rig.leftKnee.rotation.x = THREE.MathUtils.damp(rig.leftKnee.rotation.x, THREE.MathUtils.lerp(idleLKnee, moveLKnee, m), 16, dt);
    rig.rightKnee.rotation.x = THREE.MathUtils.damp(rig.rightKnee.rotation.x, THREE.MathUtils.lerp(idleRKnee, moveRKnee, m), 16, dt);
    rig.leftFoot.rotation.x = THREE.MathUtils.damp(rig.leftFoot.rotation.x, THREE.MathUtils.lerp(idleLFoot, moveLFoot, m), 15, dt);
    rig.rightFoot.rotation.x = THREE.MathUtils.damp(rig.rightFoot.rotation.x, THREE.MathUtils.lerp(idleRFoot, moveRFoot, m), 15, dt);

    // 6. Blended Arms & Elbows (Idle -> Walk -> Sprint -> Crouch -> Cover Peek -> Guard Alert Flashlight)
    const armAmp = THREE.MathUtils.lerp(0.45, 0.78, sp) * (1 - cr * 0.42);
    const idleLArmX = THREE.MathUtils.lerp(-0.04 + breath * 0.018, -0.34, cr);
    const idleRArmX = THREE.MathUtils.lerp(0.02 - breath * 0.015, -0.28, cr);
    const idleLElbow = THREE.MathUtils.lerp(-0.22 - cv * 0.35, -0.84, cr);
    const idleRElbow = THREE.MathUtils.lerp(-0.26 - cv * 0.35, -0.9, cr);

    const moveBaseElbow = THREE.MathUtils.lerp(THREE.MathUtils.lerp(-0.36, -1.28, sp), -0.78, cr);
    const moveLArmX = rSin * armAmp;
    const moveRArmX = lSin * armAmp;
    const moveLElbow = moveBaseElbow - Math.max(0, -rSin) * 0.36;
    const moveRElbow = moveBaseElbow - Math.max(0, -lSin) * 0.36;

    // Cover peek tightens outer elbow into alert stance; pickup reaches forward smoothly
    const peekArmRaise = Math.abs(peekWeight) * 0.35;
    let targetLShoulderX =
      THREE.MathUtils.lerp(idleLArmX, moveLArmX, m) - (peekWeight < -0.1 ? peekArmRaise : 0);
    let targetRShoulderX =
      THREE.MathUtils.lerp(idleRArmX, moveRArmX, m) -
      (peekWeight > 0.1 ? peekArmRaise : 0) -
      pickup * 0.95;
    const targetLElbowX = THREE.MathUtils.lerp(idleLElbow, moveLElbow, m) - (peekWeight < -0.1 ? 0.45 : 0);
    let targetRElbowX =
      THREE.MathUtils.lerp(idleRElbow, moveRElbow, m) -
      (peekWeight > 0.1 ? 0.45 : 0) -
      pickup * 0.35;

    // Guard suspicious/alerted tactical flashlight raise
    if (alertPose > 0.01) {
      targetRShoulderX = THREE.MathUtils.lerp(targetRShoulderX, -0.92, alertPose);
      targetRElbowX = THREE.MathUtils.lerp(targetRElbowX, -0.44, alertPose);
      targetLShoulderX = THREE.MathUtils.lerp(targetLShoulderX, -0.22, alertPose);
    }

    const armFlareZ = THREE.MathUtils.lerp(0.09, 0.14, cr) + cv * 0.04;
    rig.leftShoulder.rotation.x = THREE.MathUtils.damp(rig.leftShoulder.rotation.x, targetLShoulderX, 14, dt);
    rig.rightShoulder.rotation.x = THREE.MathUtils.damp(rig.rightShoulder.rotation.x, targetRShoulderX, 14, dt);
    rig.leftShoulder.rotation.z = THREE.MathUtils.damp(rig.leftShoulder.rotation.z, armFlareZ, 11, dt);
    rig.rightShoulder.rotation.z = THREE.MathUtils.damp(rig.rightShoulder.rotation.z, -armFlareZ, 11, dt);
    rig.leftElbow.rotation.x = THREE.MathUtils.damp(rig.leftElbow.rotation.x, targetLElbowX, 14, dt);
    rig.rightElbow.rotation.x = THREE.MathUtils.damp(rig.rightElbow.rotation.x, targetRElbowX, 14, dt);
  }

  private updateZero(dt: number, elapsed: number) {
    if (this.driving) {
      this.inCover = false;
      this.peekingSide = 'none';
      this.zeroMoveBlend = THREE.MathUtils.damp(this.zeroMoveBlend, 0, 12, dt);
      return;
    }

    let moveX = (this.input.right ? 1 : 0) - (this.input.left ? 1 : 0) + this.input.joyX;
    let moveZ = (this.input.backward ? 1 : 0) - (this.input.forward ? 1 : 0) + this.input.joyY;
    const rawMag = Math.hypot(moveX, moveZ);
    const mag = Math.min(1, rawMag);
    if (rawMag > 1) {
      moveX /= rawMag;
      moveZ /= rawMag;
    }

    const moving = mag > 0.08;
    const sprinting = moving && this.input.sprint && !this.crouched;
    const speed = this.crouched ? 2.6 : sprinting ? 6.75 : 4.2;

    let headYawLook = this.computeThreatHeadLookYaw();
    let targetTurnBank = 0;

    if (moving) {
      const forwardX = -Math.sin(this.camYaw);
      const forwardZ = -Math.cos(this.camYaw);
      const rightX = Math.cos(this.camYaw);
      const rightZ = -Math.sin(this.camYaw);

      const worldDx = forwardX * -moveZ + rightX * moveX;
      const worldDz = forwardZ * -moveZ + rightZ * moveX;

      this.zeroPos.x += worldDx * speed * mag * dt;
      this.zeroPos.z += worldDz * speed * mag * dt;

      const carDx = this.zeroPos.x - this.carPos.x;
      const carDz = this.zeroPos.z - this.carPos.z;
      const carDist = Math.hypot(carDx, carDz);
      if (carDist < 1.85 && carDist > 1e-4) {
        const push = 1.85 - carDist;
        this.zeroPos.x += (carDx / carDist) * push;
        this.zeroPos.z += (carDz / carDist) * push;
      }

      this.resolveCharacterCollisions(this.zeroPos, 0.42);

      const targetYaw = Math.atan2(worldDx, worldDz);
      let diff = targetYaw - this.zeroYaw;
      while (diff > Math.PI) diff -= Math.PI * 2;
      while (diff < -Math.PI) diff += Math.PI * 2;
      const turnSpeed = sprinting ? 9.5 : 11.5;
      this.zeroYaw += diff * Math.min(1, dt * turnSpeed);
      targetTurnBank = THREE.MathUtils.clamp(diff * 0.75, -1, 1);

      // Lead head smoothly into turns when not locked onto a nearby threat
      if (Math.abs(headYawLook) < 0.05) {
        headYawLook = THREE.MathUtils.clamp(diff * 0.65, -0.55, 0.55);
      }

      const strideRate = (sprinting ? 12.6 : this.crouched ? 6.6 : 8.5) * (0.45 + 0.55 * mag);
      this.zeroWalkPhase += dt * strideRate;
      this.stepAccum += dt * (sprinting ? 3.25 : this.crouched ? 1.48 : 2.15) * mag;
      if (this.stepAccum >= 1) {
        this.stepAccum -= 1;
        this.audio.playFootstep(this.crouched, sprinting);
      }
    } else {
      this.zeroWalkPhase = THREE.MathUtils.damp(this.zeroWalkPhase, 0, 8, dt);
    }

    const coverHit = this.findNearestCoverBox(this.zeroPos);
    this.inCover = coverHit !== null;
    this.peekingSide = this.input.peekLeft ? 'left' : this.input.peekRight ? 'right' : 'none';

    // Cleanly align Zero's shoulders toward cover wall when crouched stationary in cover
    if (!moving && this.crouched && coverHit) {
      const faceCoverYaw = Math.atan2(-coverHit.normalX, -coverHit.normalZ);
      let cDiff = faceCoverYaw - this.zeroYaw;
      while (cDiff > Math.PI) cDiff -= Math.PI * 2;
      while (cDiff < -Math.PI) cDiff += Math.PI * 2;
      this.zeroYaw += cDiff * Math.min(1, dt * 9.5);
    }

    // When standing idle without an active nearby threat, gently turn head toward camera look direction
    if (!moving && !(this.crouched && coverHit) && Math.abs(headYawLook) < 0.05) {
      const aimYaw = this.camYaw + Math.PI;
      let lookDiff = aimYaw - this.zeroYaw;
      while (lookDiff > Math.PI) lookDiff -= Math.PI * 2;
      while (lookDiff < -Math.PI) lookDiff += Math.PI * 2;
      if (Math.abs(lookDiff) < 1.35) {
        headYawLook = lookDiff * 0.52;
      }
    }

    // Smoothly damp locomotion & posture blend channels
    this.pickupAnimTimer = Math.max(0, this.pickupAnimTimer - dt);
    const pickupWeight = this.pickupAnimTimer > 0 ? Math.sin((this.pickupAnimTimer / 0.65) * Math.PI) : 0;

    this.zeroMoveBlend = THREE.MathUtils.damp(this.zeroMoveBlend, moving ? mag : 0, 11, dt);
    this.zeroSprintBlend = THREE.MathUtils.damp(this.zeroSprintBlend, sprinting ? 1 : 0, 9, dt);
    this.zeroCrouchBlend = THREE.MathUtils.damp(this.zeroCrouchBlend, this.crouched ? 1 : 0, 12, dt);
    this.zeroCoverBlend = THREE.MathUtils.damp(this.zeroCoverBlend, this.inCover ? 1 : 0, 10, dt);
    this.zeroTurnBank = THREE.MathUtils.damp(this.zeroTurnBank, targetTurnBank, 10, dt);

    const targetPeek = this.peekingSide === 'left' ? -1 : this.peekingSide === 'right' ? 1 : 0;
    this.peekWeight = THREE.MathUtils.damp(this.peekWeight, targetPeek, 12, dt);

    this.animateHumanRig(this.zeroRig, dt, elapsed, {
      moving,
      sprinting,
      crouched: this.crouched,
      inCover: this.inCover,
      walkPhase: this.zeroWalkPhase,
      peekWeight: this.peekWeight,
      headYawLook,
      isZero: true,
      moveBlend: this.zeroMoveBlend,
      sprintBlend: this.zeroSprintBlend,
      crouchBlend: this.zeroCrouchBlend,
      coverBlend: this.zeroCoverBlend,
      turnBank: this.zeroTurnBank,
      pickupWeight,
    });

    this.zeroRig.root.position.copy(this.zeroPos);
    this.zeroRig.root.rotation.y = this.zeroYaw;

    // Crowd blending check (calm pace near street/courtyard pedestrians)
    const isSprintingFoot = moving && this.input.sprint && !this.crouched;
    let nearCivilian = false;
    for (const c of this.civilians) {
      if (Math.hypot(this.zeroPos.x - c.pos.x, this.zeroPos.z - c.pos.z) < 2.65) {
        nearCivilian = true;
        break;
      }
    }
    this.blendingIn = !isSprintingFoot && this.alertLevel !== 'ALERTED' && nearCivilian;
    if (this.blendingIn && !this.firedCues.has('crowd-elena')) {
      this.triggerCue(
        'crowd-elena',
        'ELENA',
        'Stay in step with the evening crowd, Zero. Keep your pace calm and let them mask your silhouette.'
      );
    }

    // Trigger perimeter arrival comms once Zero enters alley/courtyard
    if (this.zeroPos.z < 11.5 && !this.firedCues.has('perimeter-elena')) {
      this.triggerCue(
        'perimeter-elena',
        'ELENA',
        'You’re inside the alley perimeter. Mind the sweeping camera above and hold close to the crates.'
      );
    }
    if (this.zeroPos.z < -2.0 && !this.firedCues.has('courtyard-elena')) {
      this.triggerCue(
        'courtyard-elena',
        'ELENA',
        'Courtyard ahead. Rooftop sniper holds the northeast angle—wait until his laser clears your lane.'
      );
    }
  }

  private updateCivilians(dt: number, elapsed: number) {
    const alerted = this.alertLevel === 'ALERTED';

    for (const c of this.civilians) {
      if (alerted) {
        // Hurry outward along Fulton St sidewalks away from courtyard action
        const fleeX = c.pos.x < 0 ? -36 : 36;
        const fleeZ = 16.5;
        const fx = fleeX - c.pos.x;
        const fz = fleeZ - c.pos.z;
        const fDist = Math.hypot(fx, fz);

        if (fDist > 0.7) {
          const speed = c.baseSpeed * 1.85;
          const moveDx = fx / fDist;
          const moveDz = fz / fDist;
          c.pos.x += moveDx * speed * dt;
          c.pos.z += moveDz * speed * dt;
          this.resolveCharacterCollisions(c.pos, 0.4);

          const desiredYaw = Math.atan2(moveDx, moveDz);
          let dYaw = desiredYaw - c.yaw;
          while (dYaw > Math.PI) dYaw -= Math.PI * 2;
          while (dYaw < -Math.PI) dYaw += Math.PI * 2;
          c.yaw += dYaw * Math.min(1, dt * 8);

          c.walkPhase += dt * speed * 3.4;
          this.animateHumanRig(c.rig, dt, elapsed, {
            moving: true,
            sprinting: true,
            crouched: false,
            inCover: false,
            walkPhase: c.walkPhase,
            peekWeight: 0,
            headYawLook: 0,
          });
        } else {
          this.animateHumanRig(c.rig, dt, elapsed, {
            moving: false,
            sprinting: false,
            crouched: true,
            inCover: false,
            walkPhase: c.walkPhase,
            peekWeight: 0,
            headYawLook: Math.sin(elapsed * 2.1 + c.walkPhase) * 0.3,
          });
        }
      } else {
        const targetPt = c.waypoints[c.wpIndex];
        const tx = targetPt.x - c.pos.x;
        const tz = targetPt.z - c.pos.z;
        const tDist = Math.hypot(tx, tz);

        if (tDist > 0.4) {
          const moveDx = tx / tDist;
          const moveDz = tz / tDist;
          c.pos.x += moveDx * c.baseSpeed * dt;
          c.pos.z += moveDz * c.baseSpeed * dt;
          this.resolveCharacterCollisions(c.pos, 0.4);

          const desiredYaw = Math.atan2(moveDx, moveDz);
          let dYaw = desiredYaw - c.yaw;
          while (dYaw > Math.PI) dYaw -= Math.PI * 2;
          while (dYaw < -Math.PI) dYaw += Math.PI * 2;
          c.yaw += dYaw * Math.min(1, dt * 7);

          c.walkPhase += dt * c.baseSpeed * 3.5;
          this.animateHumanRig(c.rig, dt, elapsed, {
            moving: true,
            sprinting: false,
            crouched: false,
            inCover: false,
            walkPhase: c.walkPhase,
            peekWeight: 0,
            headYawLook: 0,
          });
        } else {
          c.waitTimer += dt;
          if (c.waitTimer > 0.85) {
            c.waitTimer = 0;
            const nextIdx = c.wpIndex + c.dir;
            if (nextIdx >= c.waypoints.length || nextIdx < 0) {
              c.dir = c.dir === 1 ? -1 : 1;
            }
            c.wpIndex = THREE.MathUtils.clamp(c.wpIndex + c.dir, 0, c.waypoints.length - 1);
          }
          this.animateHumanRig(c.rig, dt, elapsed, {
            moving: false,
            sprinting: false,
            crouched: false,
            inCover: false,
            walkPhase: c.walkPhase,
            peekWeight: 0,
            headYawLook: Math.sin(elapsed * 0.8 + c.wpIndex) * 0.25,
          });
        }
      }

      c.rig.root.position.copy(c.pos);
      c.rig.root.rotation.y = c.yaw;
    }
  }

  private updateVehicle(dt: number) {
    if (!this.driving) {
      this.carRig.root.position.copy(this.carPos);
      this.carRig.root.rotation.y = this.carYaw;
      return;
    }

    const throttle = (this.input.forward ? 1 : 0) - (this.input.backward ? 1 : 0) - this.input.joyY;
    const steerInput = (this.input.left ? 1 : 0) - (this.input.right ? 1 : 0) - this.input.joyX;

    const maxFwd = 22;
    const maxRev = -8.5;
    if (throttle > 0.05) {
      this.carSpeed = Math.min(maxFwd, this.carSpeed + throttle * 16.5 * dt);
    } else if (throttle < -0.05) {
      if (this.carSpeed > 0.8) {
        this.carSpeed = Math.max(0, this.carSpeed + throttle * 26 * dt); // braking
      } else {
        this.carSpeed = Math.max(maxRev, this.carSpeed + throttle * 11 * dt);
      }
    } else {
      // Natural rolling friction
      this.carSpeed = THREE.MathUtils.damp(this.carSpeed, 0, 2.4, dt);
    }

    const speedFactor = Math.min(1, Math.abs(this.carSpeed) / 5.5);
    const dirSign = this.carSpeed >= -0.1 ? 1 : -1;
    this.carSteerAngle = THREE.MathUtils.damp(this.carSteerAngle, steerInput * 0.45, 9, dt);
    this.carYaw += steerInput * 2.15 * speedFactor * dirSign * dt;

    const prevX = this.carPos.x;
    const prevZ = this.carPos.z;
    this.carPos.x += Math.sin(this.carYaw) * this.carSpeed * dt;
    this.carPos.z += Math.cos(this.carYaw) * this.carSpeed * dt;

    // Collide car against world bounds & obstacles
    this.carPos.x = THREE.MathUtils.clamp(this.carPos.x, -42, 42);
    this.carPos.z = THREE.MathUtils.clamp(this.carPos.z, -23, 32);

    for (const box of this.world.colliders) {
      const closestX = THREE.MathUtils.clamp(this.carPos.x, box.minX, box.maxX);
      const closestZ = THREE.MathUtils.clamp(this.carPos.z, box.minZ, box.maxZ);
      const dx = this.carPos.x - closestX;
      const dz = this.carPos.z - closestZ;
      const distSq = dx * dx + dz * dz;
      const r = 1.45;
      if (distSq < r * r) {
        if (distSq > 1e-5) {
          const dist = Math.sqrt(distSq);
          this.carPos.x += (dx / dist) * (r - dist);
          this.carPos.z += (dz / dist) * (r - dist);
        } else {
          this.carPos.x = prevX;
          this.carPos.z = prevZ;
        }
        this.carSpeed *= 0.45;
      }
    }

    // Keep Zero synced inside car
    this.zeroPos.copy(this.carPos);
    this.zeroYaw = this.carYaw;

    // Animate wheels & suspension body roll + acceleration squat / brake dive
    this.wheelSpin += (this.carSpeed / 0.36) * dt;
    this.carRig.wheels.forEach((w, idx) => {
      w.rotation.x = this.wheelSpin;
      if (idx < 2) {
        w.rotation.y = this.carSteerAngle;
      }
    });

    const targetPitch = throttle > 0.1 ? -0.028 : throttle < -0.1 && this.carSpeed > 1 ? 0.036 : 0;
    this.carPitch = THREE.MathUtils.damp(this.carPitch, targetPitch, 8, dt);
    this.carRig.chassis.rotation.x = this.carPitch;

    this.carRig.chassis.rotation.z = THREE.MathUtils.damp(
      this.carRig.chassis.rotation.z,
      -steerInput * speedFactor * 0.055,
      8,
      dt
    );
    this.carRig.brakeLightsMat.emissiveIntensity = throttle < -0.1 ? 3.2 : 0.9;

    this.carRig.root.position.copy(this.carPos);
    this.carRig.root.rotation.y = this.carYaw;

    // Camera gently follows behind car
    let yawDiff = this.carYaw + Math.PI - this.camYaw;
    while (yawDiff > Math.PI) yawDiff -= Math.PI * 2;
    while (yawDiff < -Math.PI) yawDiff += Math.PI * 2;
    if (!this.isPointerDragging) {
      this.camYaw += yawDiff * Math.min(1, dt * 3.2);
    }

    this.audio.updateEngine(true, Math.min(1, Math.abs(this.carSpeed) / maxFwd));
  }

  private updateSniper(dt: number, elapsed: number) {
    this.sniperSweepPhase = elapsed * 0.58;
    const sweepX = Math.sin(this.sniperSweepPhase) * 12.5 - 0.5;
    const sweepZ = -6.0 + Math.cos(this.sniperSweepPhase * 0.72) * 8.5;

    this.sniperCooldown = Math.max(0, this.sniperCooldown - dt);

    // Compute ray from sniper muzzle to Zero's upper torso
    const sniperOrigin = this.world.sniperTowerPos;
    const zeroTargetY = this.crouched ? 0.9 : 1.48;
    const hasOcclusion = (() => {
      for (const box of this.world.colliders) {
        if (!box.blocksSniper) continue;
        const hitT = segmentIntersectsAABB3D(
          sniperOrigin.x,
          sniperOrigin.y + 0.95,
          sniperOrigin.z,
          this.zeroPos.x,
          zeroTargetY,
          this.zeroPos.z,
          box
        );
        if (hitT !== null && hitT < 0.98) {
          return true;
        }
      }
      return false;
    })();

    const inCourtyardZone =
      !this.driving && this.zeroPos.z < 5.5 && this.zeroPos.z > -18.5 && Math.abs(this.zeroPos.x) < 18.5;

    const distToSweep = Math.hypot(this.zeroPos.x - sweepX, this.zeroPos.z - sweepZ);
    const exposedToSniper = inCourtyardZone && !hasOcclusion && distToSweep < 7.5;

    if (exposedToSniper) {
      // Sniper subtly locks onto Zero
      _v1.set(this.zeroPos.x, zeroTargetY, this.zeroPos.z);
      this.sniperCurrentTarget.lerp(_v1, Math.min(1, dt * 4.5));
      const rate = this.crouched ? 24 : 42;
      this.sniperExposure = Math.min(100, this.sniperExposure + rate * dt);
      this.audio.playSniperWarning(this.sniperExposure);

      if (elapsed - this.lastSniperCommsTime > 14) {
        this.lastSniperCommsTime = elapsed;
        this.audio.speak(
          'ELENA',
          'Easy—that laser is sweeping your lane. Drop behind the crates or armored van.',
          false,
          'sniper-warn-elena'
        );
      }

      if (this.sniperExposure >= 100 && this.sniperCooldown <= 0) {
        this.sniperCooldown = 3.5;
        this.sniperExposure = 55;
        this.applyDamage(45);
        this.suspicion = Math.max(this.suspicion, 92);
        this.audio.playAlarmCue();
      }
    } else {
      _v1.set(sweepX, 0.05, sweepZ);
      this.sniperCurrentTarget.lerp(_v1, Math.min(1, dt * 3.5));
      this.sniperExposure = Math.max(0, this.sniperExposure - 38 * dt);
    }

    // Orient sniper rifle & cast visual laser beam clipped by cover!
    this.sniperRig.root.lookAt(this.sniperCurrentTarget.x, this.world.sniperTowerPos.y, this.sniperCurrentTarget.z);
    this.sniperRig.riflePivot.lookAt(this.sniperCurrentTarget);

    this.sniperRig.muzzleWorldAnchor.getWorldPosition(_v1);
    let endPoint = this.sniperCurrentTarget.clone();
    let bestT = 1.0;
    for (const box of this.world.colliders) {
      if (!box.blocksSniper) continue;
      const t = segmentIntersectsAABB3D(
        _v1.x,
        _v1.y,
        _v1.z,
        endPoint.x,
        endPoint.y,
        endPoint.z,
        box
      );
      if (t !== null && t < bestT) {
        bestT = t;
      }
    }
    if (bestT < 1.0) {
      endPoint.lerpVectors(_v1, endPoint, bestT);
    }

    const posAttr = this.sniperRig.laserLine.geometry.getAttribute('position') as THREE.BufferAttribute;
    posAttr.setXYZ(0, _v1.x, _v1.y, _v1.z);
    posAttr.setXYZ(1, endPoint.x, endPoint.y, endPoint.z);
    posAttr.needsUpdate = true;

    this.sniperRig.impactDot.position.set(endPoint.x, Math.max(0.05, endPoint.y + 0.03), endPoint.z);
    const pulse = 1 + Math.sin(elapsed * 12) * 0.14;
    this.sniperRig.impactDot.scale.setScalar(exposedToSniper ? pulse * 1.45 : pulse);
    this.sniperRig.laserMat.opacity = exposedToSniper ? 0.96 : 0.62;
  }

  private updateCamerasAndGuards(dt: number, elapsed: number) {
    let anyDetectedThisFrame = false;

    // 1. Surveillance Cameras
    for (const cam of this.world.cameras) {
      const yaw = cam.baseYaw + Math.sin(elapsed * cam.sweepSpeed) * cam.sweepAmplitude;
      cam.rig.gimbal.rotation.y = yaw - cam.baseYaw;

      const worldYaw = yaw;
      const dx = this.zeroPos.x - cam.position.x;
      const dz = this.zeroPos.z - cam.position.z;
      const dist = Math.hypot(dx, dz);

      let camSeesZero = false;
      if (dist < cam.range) {
        const angleToZero = Math.atan2(dx, dz);
        let diff = angleToZero - worldYaw;
        while (diff > Math.PI) diff -= Math.PI * 2;
        while (diff < -Math.PI) diff += Math.PI * 2;
        if (Math.abs(diff) < cam.fovRad * 0.5) {
          if (this.hasLineOfSight2D(cam.position.x, cam.position.z, this.zeroPos.x, this.zeroPos.z, this.crouched && this.inCover)) {
            camSeesZero = true;
          }
        }
      }

      const crowdScale = this.blendingIn ? 0.32 : 1.0;

      if (camSeesZero) {
        anyDetectedThisFrame = true;
        this.suspicion = Math.min(100, this.suspicion + (this.driving ? 55 : 32 * crowdScale) * dt);
        cam.rig.visionMat.color.setHex(0xef4444);
        cam.rig.visionMat.opacity = 0.32;
        cam.rig.ledMat.color.setHex(0xef4444);
        cam.rig.ledMat.emissive.setHex(0xef4444);
      } else {
        cam.rig.visionMat.color.setHex(0xf59e0b);
        cam.rig.visionMat.opacity = 0.16;
        cam.rig.ledMat.color.setHex(0xf59e0b);
        cam.rig.ledMat.emissive.setHex(0xf59e0b);
      }
    }

    // 2. Patrol Guards
    const zeroCoverHidden = this.crouched && this.inCover;
    const isSprintingFoot =
      !this.driving &&
      this.input.sprint &&
      !this.crouched &&
      (this.input.forward || this.input.backward || this.input.left || this.input.right || Math.hypot(this.input.joyX, this.input.joyY) > 0.2);

    for (const g of this.guards) {
      g.attackCooldown = Math.max(0, g.attackCooldown - dt);

      const dx = this.zeroPos.x - g.pos.x;
      const dz = this.zeroPos.z - g.pos.z;
      const dist = Math.hypot(dx, dz);

      const sightRange = this.driving ? 17.5 : this.crouched ? 9.5 : 13.0;
      const fov = Math.PI * 0.38;

      let seesZero = false;
      if (dist < sightRange) {
        const angleToZero = Math.atan2(dx, dz);
        let diff = angleToZero - g.yaw;
        while (diff > Math.PI) diff -= Math.PI * 2;
        while (diff < -Math.PI) diff += Math.PI * 2;

        if (Math.abs(diff) < fov * 0.5 || dist < 1.9) {
          if (this.hasLineOfSight2D(g.pos.x, g.pos.z, this.zeroPos.x, this.zeroPos.z, zeroCoverHidden)) {
            seesZero = true;
          }
        }
      }

      // Noise awareness (sprinting or driving loud coupe nearby)
      const hearsNoise = (isSprintingFoot && dist < 8.5) || (this.driving && Math.abs(this.carSpeed) > 3 && dist < 14);

      if (seesZero) {
        anyDetectedThisFrame = true;
        const distFactor = THREE.MathUtils.clamp(1.3 - dist / sightRange, 0.35, 1.3);
        const stealthFactor = (this.crouched ? 0.65 : 1.0) * (this.blendingIn ? 0.32 : 1.0);
        this.suspicion = Math.min(100, this.suspicion + 44 * distFactor * stealthFactor * dt);
        g.investigatePos = this.zeroPos.clone();
      } else if (hearsNoise) {
        anyDetectedThisFrame = true;
        this.suspicion = Math.min(100, this.suspicion + 26 * dt);
        g.investigatePos = this.zeroPos.clone();
      }

      // Guard Behavior State Machine
      const prevLevel = g.state;
      if (this.suspicion >= 85) {
        g.state = 'ALERTED';
      } else if (this.suspicion >= 28) {
        g.state = 'SUSPICIOUS';
      } else {
        g.state = 'UNAWARE';
      }

      if (g.state === 'ALERTED' && prevLevel !== 'ALERTED') {
        this.spottedCount += 1;
        this.audio.playAlarmCue();
      }

      let targetPt = g.waypoints[g.wpIndex];
      let moveSpeed = g.baseSpeed;

      if (g.state === 'ALERTED') {
        targetPt = g.investigatePos || this.zeroPos;
        moveSpeed = 4.6;
        if (dist < 1.85 && !this.driving && g.attackCooldown <= 0) {
          g.attackCooldown = 1.4;
          this.applyDamage(28);
        }
      } else if (g.state === 'SUSPICIOUS' && g.investigatePos) {
        targetPt = g.investigatePos;
        moveSpeed = 2.65;
      }

      const tx = targetPt.x - g.pos.x;
      const tz = targetPt.z - g.pos.z;
      const tDist = Math.hypot(tx, tz);

      const guardAlertPose = g.state === 'ALERTED' ? 1 : g.state === 'SUSPICIOUS' ? 0.72 : 0;

      if (tDist > 0.45) {
        const moveDx = tx / tDist;
        const moveDz = tz / tDist;
        g.pos.x += moveDx * moveSpeed * dt;
        g.pos.z += moveDz * moveSpeed * dt;
        this.resolveCharacterCollisions(g.pos, 0.42);

        const desiredYaw = Math.atan2(moveDx, moveDz);
        let dYaw = desiredYaw - g.yaw;
        while (dYaw > Math.PI) dYaw -= Math.PI * 2;
        while (dYaw < -Math.PI) dYaw += Math.PI * 2;
        g.yaw += dYaw * Math.min(1, dt * 8);

        g.walkPhase += dt * moveSpeed * 3.4;
        this.animateHumanRig(g.rig, dt, elapsed, {
          moving: true,
          sprinting: g.state === 'ALERTED',
          crouched: false,
          inCover: false,
          walkPhase: g.walkPhase,
          peekWeight: 0,
          headYawLook: THREE.MathUtils.clamp(dYaw * 0.5, -0.45, 0.45),
          alertPose: guardAlertPose,
        });
      } else {
        if (g.state === 'UNAWARE') {
          g.waitTimer += dt;
          if (g.waitTimer > 1.2) {
            g.waitTimer = 0;
            g.wpIndex = (g.wpIndex + 1) % g.waypoints.length;
          }
        }
        this.animateHumanRig(g.rig, dt, elapsed, {
          moving: false,
          sprinting: false,
          crouched: false,
          inCover: false,
          walkPhase: g.walkPhase,
          peekWeight: 0,
          headYawLook: Math.sin(elapsed * 0.9 + g.wpIndex) * 0.34,
          alertPose: guardAlertPose,
        });
      }

      g.rig.root.position.copy(g.pos);
      g.rig.root.rotation.y = g.yaw;

      // Update vision cone tint
      if (g.state === 'ALERTED') {
        g.coneMat.color.setHex(0xef4444);
        g.coneMat.opacity = 0.28;
      } else if (g.state === 'SUSPICIOUS') {
        g.coneMat.color.setHex(0xf59e0b);
        g.coneMat.opacity = 0.22;
      } else {
        g.coneMat.color.setHex(0x94a3b8);
        g.coneMat.opacity = 0.14;
      }
    }

    // Decay suspicion when out of sight
    if (!anyDetectedThisFrame) {
      const decay = this.alertLevel === 'ALERTED' ? 9.5 : 15;
      this.suspicion = Math.max(0, this.suspicion - decay * dt);
    } else if (this.suspicion > 18 && this.suspicion < 85) {
      this.audio.playSuspicionPulse(this.suspicion);
    }

    const prevGlobalAlert = this.alertLevel;
    this.alertLevel =
      this.suspicion >= 85 ? 'ALERTED' : this.suspicion >= 28 ? 'SUSPICIOUS' : 'UNAWARE';

    if (this.alertLevel === 'SUSPICIOUS' && prevGlobalAlert === 'UNAWARE' && elapsed - this.lastAlertCommsTime > 12) {
      this.lastAlertCommsTime = elapsed;
      this.audio.speak(
        'ELENA',
        'Hold still. Security noticed movement in your sector—stay low until they pass.',
        false,
        'suspicious-elena'
      );
    } else if (this.alertLevel === 'ALERTED' && prevGlobalAlert !== 'ALERTED' && elapsed - this.lastAlertCommsTime > 10) {
      this.lastAlertCommsTime = elapsed;
      this.audio.speak(
        'ELENA',
        this.hasBriefcase
          ? 'Cover is blown. Break for the coupe on Fulton Street and take it east.'
          : 'You’re made, Zero. Break sightlines or push hard for the vault.',
        true,
        'alerted-elena'
      );
    }
  }

  private applyDamage(amount: number) {
    if (this.phase === 'COMPLETE' || this.phase === 'FAILED') return;
    this.health = Math.max(0, this.health - amount);
    this.onDamageFlash?.();
    if (this.health <= 0) {
      this.phase = 'FAILED';
      this.audio.updateEngine(false, 0);
      this.audio.speak(
        'ELENA',
        'Zero, I’ve lost your vital feed. Pulling the signal—reset when ready.',
        true,
        'failed-elena'
      );
    }
  }

  private updateWorldReactivity(elapsed: number) {
    // React courtyard security floodlights when perimeter alert escalates
    const alerted = this.alertLevel === 'ALERTED';
    const suspicious = this.alertLevel === 'SUSPICIOUS';
    this.world.courtyardFloodLights.forEach((light, idx) => {
      if (alerted) {
        const pulse = 0.5 + 0.5 * Math.sin(elapsed * 7.5 + idx * 1.4);
        light.color.setHex(pulse > 0.42 ? 0xff3b2f : 0xff9e3c);
        light.intensity = 7.5 + pulse * 5.2;
      } else if (suspicious) {
        light.color.setHex(0xffa638);
        light.intensity = idx === 0 ? 10.0 : 7.8;
      } else {
        light.color.setHex(idx === 0 ? 0xffbe6b : 0xff9f45);
        light.intensity = idx === 0 ? 9.2 : 6.8;
      }
    });

    // Gently drift evening Chicago dusk particles
    if (this.dustPoints && this.dustBaseY) {
      const attr = this.dustPoints.geometry.getAttribute('position') as THREE.BufferAttribute;
      for (let i = 0; i < this.dustBaseY.length; i++) {
        attr.setY(i, this.dustBaseY[i] + Math.sin(elapsed * 0.45 + i * 0.7) * 0.25);
      }
      attr.needsUpdate = true;
    }
  }

  private updateCamera(dt: number, elapsed: number) {
    const targetPos = this.driving ? this.carPos : this.zeroPos;
    const baseDist = this.driving
      ? 7.2
      : this.crouched
        ? 4.18 - Math.abs(this.peekWeight) * 0.34
        : 4.85 - this.zeroCoverBlend * 0.28 - Math.abs(this.peekWeight) * 0.32;
    const heightOffset = this.driving ? 1.85 : THREE.MathUtils.lerp(1.54, 1.12, this.zeroCrouchBlend);

    // Shoulder offset + responsive cover peek framing shift + slight sprint cadence
    const strideCamBob =
      !this.driving && this.zeroMoveBlend > 0.1
        ? Math.sin(this.zeroWalkPhase * 2) * (0.02 + this.zeroSprintBlend * 0.032) * this.zeroMoveBlend
        : 0;
    const shoulderOffset = this.driving ? 0 : 0.52 + this.peekWeight * 0.92;
    const rightX = Math.cos(this.camYaw);
    const rightZ = -Math.sin(this.camYaw);

    _camTarget.set(
      targetPos.x + rightX * shoulderOffset,
      targetPos.y + heightOffset + strideCamBob,
      targetPos.z + rightZ * shoulderOffset
    );

    const horizDist = Math.cos(this.camPitch) * baseDist;
    const vertDist = Math.sin(this.camPitch) * baseDist;

    _camDesired.set(
      _camTarget.x + Math.sin(this.camYaw) * horizDist,
      _camTarget.y + vertDist,
      _camTarget.z + Math.cos(this.camYaw) * horizDist
    );

    // Prevent brick buildings from blocking camera line of sight to Zero
    let minHitT = 1.0;
    for (const box of this.world.colliders) {
      if (box.height < 2.8) continue;
      const t = segmentIntersectsAABB3D(
        _camTarget.x,
        _camTarget.y,
        _camTarget.z,
        _camDesired.x,
        _camDesired.y,
        _camDesired.z,
        box
      );
      if (t !== null && t > 0.18 && t < minHitT) {
        minHitT = t;
      }
    }
    if (minHitT < 1.0) {
      _camDesired.lerpVectors(_camTarget, _camDesired, Math.max(0.32, minHitT - 0.08));
    }

    _camDesired.y = Math.max(0.85, _camDesired.y);

    const camFollowRate = this.driving ? 11 : 12;
    this.camera.position.lerp(_camDesired, 1 - Math.exp(-camFollowRate * dt));
    this.camera.lookAt(_camTarget);

    // Subtle dynamic camera roll during cover peek, high-speed turns, or sprint banking
    const targetRoll = this.driving
      ? -this.carSteerAngle * Math.min(1, Math.abs(this.carSpeed) / 14) * 0.055
      : -this.peekWeight * 0.025 + this.zeroTurnBank * 0.014 * this.zeroSprintBlend;
    this.camRoll = THREE.MathUtils.damp(this.camRoll, targetRoll, 9, dt);
    if (Math.abs(this.camRoll) > 0.0005) {
      this.camera.rotateZ(this.camRoll);
    }

    // Dynamic FOV widening when driving at speed OR sprinting on foot, slight focus tighten in cover/peek
    const targetFov = this.driving
      ? 54 + (Math.abs(this.carSpeed) / 22) * 14
      : 54 + this.zeroSprintBlend * 6.5 - this.zeroCrouchBlend * 2.5 - Math.abs(this.peekWeight) * 2.2;
    if (Math.abs(this.camera.fov - targetFov) > 0.05) {
      this.camera.fov = THREE.MathUtils.damp(this.camera.fov, targetFov, 7, dt);
      this.camera.updateProjectionMatrix();
    }
    void elapsed;
  }

  private updateObjectiveAndExtraction(elapsed: number) {
    // Animate briefcase beacon & extraction ring
    if (!this.hasBriefcase) {
      const s = 1 + Math.sin(elapsed * 3.5) * 0.08;
      this.briefcaseRig.beaconRing.scale.setScalar(s);
    } else {
      const s = 1 + Math.sin(elapsed * 4.5) * 0.1;
      this.world.extractionRing.scale.setScalar(s);
      const distToExtract = Math.hypot(
        this.zeroPos.x - this.world.extractionPos.x,
        this.zeroPos.z - this.world.extractionPos.z
      );
      if (distToExtract < 4.5 && this.phase === 'EXTRACT') {
        this.phase = 'COMPLETE';
        this.audio.updateEngine(false, 0);
        this.audio.playPickupChime();
        this.triggerCue(
          'extract-complete-zero',
          'ZERO',
          this.spottedCount === 0
            ? 'Clear of the perimeter. Package secured without a trace.'
            : 'Out of the hot zone. Drive is secured.',
          true
        );
      }
    }
  }

  private emitHud() {
    const activeTarget = this.hasBriefcase ? this.world.extractionPos : this.world.briefcasePos;
    const distanceToObjective = Math.round(
      Math.hypot(this.zeroPos.x - activeTarget.x, this.zeroPos.z - activeTarget.z)
    );

    let nearbyPrompt: string | null = null;
    if (this.phase !== 'COMPLETE' && this.phase !== 'FAILED') {
      if (this.driving) {
        nearbyPrompt = Math.abs(this.carSpeed) < 6 ? 'Exit Coupe [F]' : 'Brake to Exit';
      } else if (!this.hasBriefcase && this.zeroPos.distanceTo(this.world.briefcasePos) < 2.8) {
        nearbyPrompt = 'Recover Encrypted Drive [F]';
      } else if (this.zeroPos.distanceTo(this.carPos) < 3.9) {
        nearbyPrompt = 'Enter Getaway Coupe [F]';
      }
    }

    const objectiveLabel =
      this.phase === 'COMPLETE'
        ? 'Stage 1 Complete — Encrypted Drive Extracted'
        : this.phase === 'FAILED'
          ? 'Mission Compromised — Signal Lost'
          : !this.hasBriefcase
            ? 'Infiltrate Courtyard & Recover Encrypted Drive'
            : this.alertLevel === 'ALERTED'
              ? 'Break Contact & Escape to East Fulton Extraction'
              : 'Reach East Fulton Extraction Point';

    const blips: RadarBlip[] = [];
    for (const g of this.guards) {
      blips.push({
        id: g.id,
        kind: 'guard',
        dx: g.pos.x - this.zeroPos.x,
        dz: g.pos.z - this.zeroPos.z,
        yaw: g.yaw,
        alert: g.state,
      });
    }
    for (const cam of this.world.cameras) {
      blips.push({
        id: cam.id,
        kind: 'camera',
        dx: cam.position.x - this.zeroPos.x,
        dz: cam.position.z - this.zeroPos.z,
        yaw: cam.baseYaw + cam.rig.gimbal.rotation.y,
      });
    }
    for (const civ of this.civilians) {
      blips.push({
        id: civ.id,
        kind: 'civilian',
        dx: civ.pos.x - this.zeroPos.x,
        dz: civ.pos.z - this.zeroPos.z,
      });
    }
    if (!this.driving) {
      blips.push({
        id: 'getaway-car',
        kind: 'vehicle',
        dx: this.carPos.x - this.zeroPos.x,
        dz: this.carPos.z - this.zeroPos.z,
        yaw: this.carYaw,
      });
    }
    blips.push({
      id: 'active-objective',
      kind: 'objective',
      dx: activeTarget.x - this.zeroPos.x,
      dz: activeTarget.z - this.zeroPos.z,
    });

    this.onHudUpdate({
      phase: this.phase,
      alertLevel: this.alertLevel,
      suspicion: Math.round(this.suspicion),
      sniperExposure: Math.round(this.sniperExposure),
      sniperLocked: this.sniperExposure > 25,
      crouched: this.crouched,
      sprinting: this.input.sprint && !this.crouched && !this.driving,
      inCover: this.inCover,
      blendingIn: this.blendingIn,
      peekingSide: this.peekingSide,
      driving: this.driving,
      vehicleSpeedKmh: Math.round(Math.abs(this.carSpeed) * 4.2),
      distanceToObjective,
      objectiveLabel,
      nearbyPrompt,
      health: Math.round(this.health),
      elapsedSeconds: Math.floor(this.elapsedSeconds),
      silentBonus: this.spottedCount === 0,
      spottedCount: this.spottedCount,
      hasBriefcase: this.hasBriefcase,
      radar: {
        cameraYaw: this.camYaw,
        playerYaw: this.zeroYaw,
        sniperDx: this.world.sniperTowerPos.x - this.zeroPos.x,
        sniperDz: this.world.sniperTowerPos.z - this.zeroPos.z,
        sniperExposed: this.sniperExposure > 15,
        blips,
      },
    });
  }

  private afterDraw(cb: () => void) {
    const gl = this.renderer.getContext() as WebGL2RenderingContext;
    const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    gl.flush();
    const poll = () => {
      if (this.disposed) return;
      const state = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
      if (state === gl.UNSIGNALED) {
        this.frameId = window.setTimeout(poll, 5);
      } else {
        if (sync) gl.deleteSync(sync);
        this.frameId = window.setTimeout(cb, 80);
      }
    };
    this.frameId = window.setTimeout(poll, 5);
  }

  private startLoop() {
    const tick = () => {
      if (this.disposed) return;
      const dt = Math.min(0.05, this.clock.getDelta());
      const elapsed = this.clock.elapsedTime;

      if (this.phase !== 'COMPLETE' && this.phase !== 'FAILED') {
        this.elapsedSeconds += dt;
        this.updateZero(dt, elapsed);
        this.updateCivilians(dt, elapsed);
        this.updateVehicle(dt);
        this.updateSniper(dt, elapsed);
        this.updateCamerasAndGuards(dt, elapsed);
        this.updateObjectiveAndExtraction(elapsed);
        this.updateWorldReactivity(elapsed);
      }
      this.updateCamera(dt, elapsed);

      this.renderer.render(this.scene, this.camera);

      this.hudEmitAccum += dt;
      if (this.hudEmitAccum >= 0.08) {
        this.hudEmitAccum = 0;
        this.emitHud();
      }

      if (this.isSoftwareGl) {
        this.afterDraw(tick);
      } else {
        this.frameId = requestAnimationFrame(tick);
      }
    };

    if (this.isSoftwareGl) {
      this.afterDraw(tick);
    } else {
      this.frameId = requestAnimationFrame(tick);
    }
  }

  public dispose() {
    this.disposed = true;
    cancelAnimationFrame(this.frameId);
    clearTimeout(this.frameId);
    this.cleanupEvents();
    this.textures.dispose();
    this.scene.traverse((obj) => {
      if ((obj as THREE.Mesh).isMesh || (obj as THREE.Points).isPoints) {
        const m = obj as THREE.Mesh | THREE.Points;
        m.geometry?.dispose();
        if (Array.isArray(m.material)) {
          m.material.forEach((mat) => mat.dispose());
        } else {
          m.material?.dispose();
        }
      }
    });
    this.renderer.dispose();
    if (this.renderer.domElement.parentNode === this.container) {
      this.container.removeChild(this.renderer.domElement);
    }
  }
}
