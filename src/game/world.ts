import * as THREE from 'three';
import type { TextureBundle } from './textures';
import type { ColliderBox } from './types';
import { buildCameraUnit, type CameraUnitRig } from './models';

export interface GuardPatrolConfig {
  id: string;
  waypoints: THREE.Vector3[];
  speed: number;
  shirtTint: number;
}

export interface SurveillanceCamConfig {
  id: string;
  position: THREE.Vector3;
  baseYaw: number;
  sweepAmplitude: number;
  sweepSpeed: number;
  range: number;
  fovRad: number;
  rig: CameraUnitRig;
}

export interface CivilianWalkerConfig {
  id: string;
  waypoints: THREE.Vector3[];
  speed: number;
  coatTint: number;
  hairTint: number;
}

export interface WorldData {
  colliders: ColliderBox[];
  guardConfigs: GuardPatrolConfig[];
  civilianConfigs: CivilianWalkerConfig[];
  cameras: SurveillanceCamConfig[];
  sniperTowerPos: THREE.Vector3;
  briefcasePos: THREE.Vector3;
  carStartPos: THREE.Vector3;
  carStartYaw: number;
  extractionPos: THREE.Vector3;
  extractionRing: THREE.Mesh;
  streetLights: THREE.PointLight[];
  courtyardFloodLights: THREE.PointLight[];
}

export function createSunsetSkyDome(scene: THREE.Scene) {
  const skyGeo = new THREE.SphereGeometry(240, 32, 20);
  const skyMat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    uniforms: {
      topColor: { value: new THREE.Color(0x16142c) },      // deep twilight indigo-violet
      midColor: { value: new THREE.Color(0x9b2728) },      // moody crimson-copper sunset
      horizonColor: { value: new THREE.Color(0xff7b29) },  // glowing Chicago amber-orange horizon
      sunDir: { value: new THREE.Vector3(-0.72, 0.14, -0.67).normalize() },
    },
    vertexShader: `
      varying vec3 vWorldPos;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldPos = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: `
      varying vec3 vWorldPos;
      uniform vec3 topColor;
      uniform vec3 midColor;
      uniform vec3 horizonColor;
      uniform vec3 sunDir;
      void main() {
        vec3 dir = normalize(vWorldPos);
        float h = clamp(dir.y, 0.0, 1.0);
        vec3 col = mix(horizonColor, midColor, smoothstep(0.0, 0.24, h));
        col = mix(col, topColor, smoothstep(0.2, 0.72, h));

        float sunAmt = max(dot(dir, sunDir), 0.0);
        col += vec3(1.0, 0.65, 0.25) * pow(sunAmt, 14.0) * 0.55;
        col += vec3(1.0, 0.92, 0.75) * pow(sunAmt, 160.0) * 1.1;

        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });
  const sky = new THREE.Mesh(skyGeo, skyMat);
  scene.add(sky);
}

export function buildChicagoSunsetWorld(
  scene: THREE.Scene,
  textures: TextureBundle,
  isSoftwareGl: boolean
): WorldData {
  const colliders: ColliderBox[] = [];
  const streetLights: THREE.PointLight[] = [];
  const courtyardFloodLights: THREE.PointLight[] = [];

  // Horizon-matched atmospheric crimson-amber sunset fog & sky dome
  scene.fog = new THREE.FogExp2(0x4e1e20, 0.0088);
  createSunsetSkyDome(scene);

  // Lighting Rig: Dramatic Sunset Golden-Amber Key + Crimson-Tinted Fill + Shoulder/Hair Rim
  const sunLight = new THREE.DirectionalLight(0xff8e3c, 2.55);
  sunLight.position.set(-48, 15, -42); // Low dramatic golden-hour sunset angle casting long shadows
  sunLight.castShadow = !isSoftwareGl;
  sunLight.shadow.mapSize.width = 2048;
  sunLight.shadow.mapSize.height = 2048;
  sunLight.shadow.camera.near = 5;
  sunLight.shadow.camera.far = 140;
  sunLight.shadow.camera.left = -46;
  sunLight.shadow.camera.right = 46;
  sunLight.shadow.camera.top = 46;
  sunLight.shadow.camera.bottom = -46;
  sunLight.shadow.bias = -0.0005;
  sunLight.shadow.normalBias = 0.025;
  scene.add(sunLight);

  const hemiLight = new THREE.HemisphereLight(0x56466d, 0x3b1817, 1.05);
  scene.add(hemiLight);

  // Warm crimson-amber rim light grazing Zero's shoulders, collar, and tousled hair
  const sunsetRimLight = new THREE.DirectionalLight(0xff6b2b, 1.05);
  sunsetRimLight.position.set(-28, 9, -35);
  scene.add(sunsetRimLight);

  const coolFillLight = new THREE.DirectionalLight(0x5e6fa3, 0.48);
  coolFillLight.position.set(35, 22, 32);
  scene.add(coolFillLight);

  // Shared PBR Materials
  const brickRedMat = new THREE.MeshStandardMaterial({
    map: textures.brickRed,
    bumpMap: textures.brickBump,
    bumpScale: 0.055,
    roughness: 0.84,
    metalness: 0.05,
  });
  const brickDarkMat = new THREE.MeshStandardMaterial({
    map: textures.brickDark,
    bumpMap: textures.brickBump,
    bumpScale: 0.045,
    roughness: 0.82,
    metalness: 0.08,
  });
  const windowMat = new THREE.MeshStandardMaterial({
    map: textures.windowFacade,
    roughness: 0.35,
    metalness: 0.4,
    emissive: 0x3a200a,
    emissiveIntensity: 0.35,
  });
  const concreteMat = new THREE.MeshStandardMaterial({
    map: textures.concrete,
    bumpMap: textures.concreteBump,
    bumpScale: 0.03,
    roughness: 0.88,
    metalness: 0.05,
  });
  const steelMat = new THREE.MeshStandardMaterial({
    color: 0x262930,
    roughness: 0.38,
    metalness: 0.82,
  });
  const crateMat = new THREE.MeshStandardMaterial({
    map: textures.crate,
    roughness: 0.78,
    metalness: 0.08,
  });
  const metalCrateMat = new THREE.MeshStandardMaterial({
    map: textures.metalCrate,
    roughness: 0.42,
    metalness: 0.72,
  });
  const dumpsterMat = new THREE.MeshStandardMaterial({
    map: textures.dumpsterMetal,
    roughness: 0.56,
    metalness: 0.48,
  });

  const addBoxObstacle = (
    id: string,
    cx: number,
    cz: number,
    w: number,
    h: number,
    d: number,
    mat: THREE.Material,
    opts: { blocksSight?: boolean; blocksSniper?: boolean; isCover?: boolean; yBase?: number } = {}
  ) => {
    const yBase = opts.yBase ?? 0;
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
    mesh.position.set(cx, yBase + h / 2, cz);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    scene.add(mesh);

    if (yBase === 0) {
      colliders.push({
        id,
        minX: cx - w / 2,
        maxX: cx + w / 2,
        minZ: cz - d / 2,
        maxZ: cz + d / 2,
        height: h,
        blocksSight: opts.blocksSight ?? true,
        blocksSniper: opts.blocksSniper ?? h >= 1.15,
        isCover: opts.isCover ?? h <= 2.4,
      });
    }
    return mesh;
  };

  // --- GROUND PLANES (staggered Y >= 0.02 to prevent Z-fighting) ---
  // Broad extended city asphalt plane so outdoor world never ends in a void
  const outerGround = new THREE.Mesh(
    new THREE.PlaneGeometry(360, 360),
    new THREE.MeshStandardMaterial({
      map: textures.asphalt,
      roughnessMap: textures.asphaltRoughness,
      roughness: 0.88,
      metalness: 0.14,
    })
  );
  outerGround.rotation.x = -Math.PI / 2;
  outerGround.receiveShadow = true;
  scene.add(outerGround);

  // Courtyard & Alley concrete/paver slab (elevated 0.03m above street asphalt)
  const courtyardSlab = new THREE.Mesh(
    new THREE.BoxGeometry(60, 0.06, 40),
    new THREE.MeshStandardMaterial({ map: textures.alleyPaver, roughness: 0.86, metalness: 0.05 })
  );
  courtyardSlab.position.set(0, 0.01, -4);
  courtyardSlab.receiveShadow = true;
  scene.add(courtyardSlab);

  // Sidewalk curb along Z = 15.5
  const sidewalk = new THREE.Mesh(new THREE.BoxGeometry(110, 0.16, 4.2), concreteMat);
  sidewalk.position.set(0, 0.08, 16.5);
  sidewalk.receiveShadow = true;
  scene.add(sidewalk);

  // Yellow Double Center Line along West-East Fulton Street (Z = 24.5)
  const laneLineMat = new THREE.MeshBasicMaterial({ color: 0xeab308 });
  [-0.22, 0.22].forEach((offset) => {
    const line = new THREE.Mesh(new THREE.PlaneGeometry(140, 0.14), laneLineMat);
    line.rotation.x = -Math.PI / 2;
    line.position.set(0, 0.03, 24.5 + offset);
    scene.add(line);
  });

  // --- CHICAGO BRICK WAREHOUSE BUILDINGS (framing the alley & courtyard) ---
  // West Warehouse Building (flanking West Alley)
  addBoxObstacle('bldg-west', -29, 0, 14, 15, 28, brickRedMat, { isCover: false });
  // Upper windowed facade on West Building
  const westWin = new THREE.Mesh(new THREE.BoxGeometry(14.1, 10, 26), windowMat);
  westWin.position.set(-29, 9.5, 0);
  scene.add(westWin);

  // South-Center Building Block (separates Courtyard from Fulton Street, leaving West Alley & East Alley openings)
  addBoxObstacle('bldg-south-center', -2, 11, 20, 11, 6, brickDarkMat, { isCover: false });
  const southWin = new THREE.Mesh(new THREE.BoxGeometry(19.6, 7.5, 6.1), windowMat);
  southWin.position.set(-2, 7, 11);
  scene.add(southWin);

  // Fire escape balcony detail on South-Center Building
  const fePlatform = new THREE.Mesh(new THREE.BoxGeometry(5.5, 0.18, 1.4), steelMat);
  fePlatform.position.set(-2, 4.5, 14.6);
  scene.add(fePlatform);
  const feLadder = new THREE.Mesh(new THREE.BoxGeometry(0.6, 4.5, 0.12), steelMat);
  feLadder.position.set(0.2, 2.3, 15.1);
  scene.add(feLadder);

  // North Vault Main Brick Building (houses the Target Alcove at X=-3.5, Z=-21)
  addBoxObstacle('bldg-north-west', -18, -26, 20, 14, 8, brickRedMat, { isCover: false });
  addBoxObstacle('bldg-north-east', 12, -26, 20, 14, 8, brickRedMat, { isCover: false });
  addBoxObstacle('bldg-north-back', -3, -27.5, 12, 14, 5, brickDarkMat, { isCover: false });
  // Alcove overhang roof
  const alcoveRoof = new THREE.Mesh(new THREE.BoxGeometry(11, 1.2, 6), steelMat);
  alcoveRoof.position.set(-3, 4.8, -22.5);
  alcoveRoof.castShadow = true;
  scene.add(alcoveRoof);

  // East Warehouse Wing
  addBoxObstacle('bldg-east', 29, -4, 12, 13, 34, brickDarkMat, { isCover: false });
  const eastWin = new THREE.Mesh(new THREE.BoxGeometry(12.1, 8.5, 32), windowMat);
  eastWin.position.set(29, 8.5, -4);
  scene.add(eastWin);

  // Perimeter Boundary Brick Walls (North-West & East-South connectors)
  addBoxObstacle('wall-west-far', -28, -18, 6, 3.2, 10, brickDarkMat, { isCover: true });

  // --- ELEVATED SNIPER CATWALK TOWER (North-East corner X = 21, Z = -22, Y = 12) ---
  const towerBase = addBoxObstacle('sniper-tower', 21, -22, 4.6, 11.4, 4.6, brickDarkMat, { isCover: false });
  towerBase.receiveShadow = true;
  const catwalkDeck = new THREE.Mesh(new THREE.BoxGeometry(5.6, 0.35, 5.6), steelMat);
  catwalkDeck.position.set(21, 11.55, -22);
  scene.add(catwalkDeck);
  // Parapet railing
  const parapet = new THREE.Mesh(new THREE.BoxGeometry(5.6, 0.85, 0.28), steelMat);
  parapet.position.set(21, 12.1, -19.3);
  scene.add(parapet);
  // Water tower silhouette above sniper
  const wtLegs = new THREE.Mesh(new THREE.CylinderGeometry(1.4, 1.7, 2.8, 6), steelMat);
  wtLegs.position.set(21.6, 13.0, -23.2);
  scene.add(wtLegs);
  const wtTank = new THREE.Mesh(
    new THREE.CylinderGeometry(1.5, 1.5, 2.6, 12),
    new THREE.MeshStandardMaterial({ color: 0x4b382a, roughness: 0.88 })
  );
  wtTank.position.set(21.6, 15.6, -23.2);
  scene.add(wtTank);

  // --- COVER OBJECTS (Crates, Brick Low Walls, Dumpsters, Jersey Barriers, Parked Vehicles) ---
  // West Alley cover
  addBoxObstacle('cover-alley-dumpster', -19.5, 10.5, 2.4, 1.45, 1.5, dumpsterMat, { isCover: true });
  addBoxObstacle('cover-alley-crate1', -15.5, 4.2, 1.8, 1.45, 1.8, crateMat, { isCover: true });
  addBoxObstacle('cover-alley-barrier', -19.2, -1.5, 2.8, 1.25, 0.85, concreteMat, { isCover: true });

  // Courtyard Tactical Cover Islands (blocking both guards & sniper sightline!)
  addBoxObstacle('cover-court-crates-w', -10.5, -5.5, 2.8, 1.65, 2.2, metalCrateMat, { isCover: true });
  addBoxObstacle('cover-court-crate-top', -10.5, -5.5, 1.4, 1.1, 1.3, crateMat, { yBase: 1.65, isCover: false });

  addBoxObstacle('cover-court-wall-mid', -2.5, -9.5, 4.8, 1.45, 0.9, brickRedMat, { isCover: true });
  addBoxObstacle('cover-court-crates-e', 7.5, -4.0, 2.4, 1.65, 2.4, metalCrateMat, { isCover: true });
  addBoxObstacle('cover-court-barrier-s', 2.5, 3.2, 3.6, 1.35, 0.9, concreteMat, { isCover: true });
  addBoxObstacle('cover-court-dumpster-n', -11.5, -16.5, 2.6, 1.5, 1.6, dumpsterMat, { isCover: true });
  addBoxObstacle('cover-court-crates-ne', 4.5, -15.5, 2.2, 1.5, 1.8, metalCrateMat, { isCover: true });

  // East Exit Alley Cover
  addBoxObstacle('cover-east-crate', 15.8, 6.5, 2.0, 1.5, 1.8, crateMat, { isCover: true });
  addBoxObstacle('cover-east-dumpster', 20.5, 11.2, 2.5, 1.45, 1.5, dumpsterMat, { isCover: true });

  // Parked Armored Security Van in Courtyard (great tall cover!)
  const vanGroup = new THREE.Group();
  vanGroup.position.set(11.5, 0, -10.5);
  vanGroup.rotation.y = -0.18;
  const vanBody = new THREE.Mesh(
    new THREE.BoxGeometry(2.3, 1.9, 5.0),
    new THREE.MeshStandardMaterial({ color: 0x262a33, roughness: 0.42, metalness: 0.5 })
  );
  vanBody.position.y = 1.15;
  vanBody.castShadow = true;
  vanBody.receiveShadow = true;
  vanGroup.add(vanBody);
  const vanCab = new THREE.Mesh(
    new THREE.BoxGeometry(2.2, 1.45, 1.3),
    new THREE.MeshStandardMaterial({ color: 0x1e2128, roughness: 0.45, metalness: 0.5 })
  );
  vanCab.position.set(0, 0.92, 2.75);
  vanGroup.add(vanCab);
  scene.add(vanGroup);
  colliders.push({
    id: 'cover-parked-van',
    minX: 10.1,
    maxX: 12.9,
    minZ: -13.3,
    maxZ: -7.5,
    height: 2.1,
    blocksSight: true,
    blocksSniper: true,
    isCover: true,
  });

  // Parked Civilian Sedans on Fulton Street (street-side cover & realism)
  const addParkedSedan = (id: string, x: number, z: number, colorHex: number) => {
    const sg = new THREE.Group();
    sg.position.set(x, 0, z);
    const body = new THREE.Mesh(
      new THREE.BoxGeometry(4.2, 0.75, 1.88),
      new THREE.MeshStandardMaterial({ color: colorHex, roughness: 0.35, metalness: 0.55 })
    );
    body.position.y = 0.55;
    body.castShadow = true;
    sg.add(body);
    const roof = new THREE.Mesh(
      new THREE.BoxGeometry(2.1, 0.52, 1.66),
      new THREE.MeshStandardMaterial({ color: colorHex, roughness: 0.35, metalness: 0.55 })
    );
    roof.position.set(-0.15, 1.15, 0);
    roof.castShadow = true;
    sg.add(roof);
    scene.add(sg);
    colliders.push({
      id,
      minX: x - 2.1,
      maxX: x + 2.1,
      minZ: z - 0.95,
      maxZ: z + 0.95,
      height: 1.4,
      blocksSight: true,
      blocksSniper: true,
      isCover: true,
    });
  };
  addParkedSedan('parked-sedan-1', 4.5, 19.6, 0x3b4252);
  addParkedSedan('parked-sedan-2', 22.5, 29.5, 0x4c2d2a);

  // --- EARLY EVENING STREETLAMPS & COURTYARD WORKLAMPS ---
  const addStreetLamp = (x: number, z: number, color = 0xffa742, intensity = 7.5, isCourtyard = false) => {
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.12, 6.2, 8), steelMat);
    pole.position.set(x, 3.1, z);
    scene.add(pole);
    const arm = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.1, 1.4), steelMat);
    arm.position.set(x, 6.1, z + 0.55);
    scene.add(arm);
    const bulb = new THREE.Mesh(
      new THREE.SphereGeometry(0.2, 8, 8),
      new THREE.MeshStandardMaterial({ color: 0xffd28a, emissive: color, emissiveIntensity: 3.2 })
    );
    bulb.position.set(x, 5.95, z + 1.15);
    scene.add(bulb);

    const light = new THREE.PointLight(color, intensity, 22, 1.6);
    light.position.set(x, 5.6, z + 1.15);
    scene.add(light);
    streetLights.push(light);
    if (isCourtyard) {
      courtyardFloodLights.push(light);
    }
  };

  addStreetLamp(-24, 15.8);
  addStreetLamp(-2, 15.8);
  addStreetLamp(24, 15.8);
  // Courtyard security floodlights (reactive on high alert)
  addStreetLamp(-3, -20.5, 0xffbe6b, 9.2, true);
  addStreetLamp(14, -2.5, 0xff9f45, 6.8, true);

  // --- CHICAGO SKYLINE SILHOUETTES & ELEVATED "L" TRAIN TRESTLE ---
  const skylineMat = new THREE.MeshStandardMaterial({ color: 0x1b1922, roughness: 0.78, metalness: 0.25 });
  const skylineData: [number, number, number, number, number][] = [
    [-55, -55, 18, 42, 18],
    [-28, -62, 22, 58, 20],
    [4, -58, 19, 48, 18],
    [34, -64, 24, 66, 22],
    [62, -52, 20, 44, 18],
    [-68, 2, 16, 36, 26],
    [68, 6, 18, 38, 28],
  ];
  skylineData.forEach(([bx, bz, bw, bh, bd]) => {
    const b = new THREE.Mesh(new THREE.BoxGeometry(bw, bh, bd), skylineMat);
    b.position.set(bx, bh / 2, bz);
    scene.add(b);
  });

  // Elevated Chicago "L" Steel Trestle along Z = -42
  const elDeck = new THREE.Mesh(new THREE.BoxGeometry(160, 0.9, 5.5), steelMat);
  elDeck.position.set(0, 9.2, -42);
  scene.add(elDeck);
  for (let px = -64; px <= 64; px += 16) {
    const pillar = new THREE.Mesh(new THREE.BoxGeometry(0.8, 9.2, 0.8), steelMat);
    pillar.position.set(px, 4.6, -42);
    scene.add(pillar);
  }

  // --- SURVEILLANCE CAMERAS ---
  const cam1Rig = buildCameraUnit(13, Math.PI / 3.2);
  cam1Rig.root.position.set(-12.1, 4.35, 8.2);
  cam1Rig.root.rotation.y = -Math.PI * 0.65;
  scene.add(cam1Rig.root);

  const cam2Rig = buildCameraUnit(12.5, Math.PI / 3.2);
  cam2Rig.root.position.set(1.9, 4.35, -18.2);
  cam2Rig.root.rotation.y = Math.PI * 0.22;
  scene.add(cam2Rig.root);

  const cameras: SurveillanceCamConfig[] = [
    {
      id: 'cam-alley',
      position: new THREE.Vector3(-12.1, 4.35, 8.2),
      baseYaw: -Math.PI * 0.65,
      sweepAmplitude: 0.62,
      sweepSpeed: 0.68,
      range: 13,
      fovRad: Math.PI / 3.2,
      rig: cam1Rig,
    },
    {
      id: 'cam-vault',
      position: new THREE.Vector3(1.9, 4.35, -18.2),
      baseYaw: Math.PI * 0.22,
      sweepAmplitude: 0.68,
      sweepSpeed: 0.78,
      range: 12.5,
      fovRad: Math.PI / 3.2,
      rig: cam2Rig,
    },
  ];

  // --- GUARD PATROL ROUTES ---
  const guardConfigs: GuardPatrolConfig[] = [
    {
      id: 'guard-alley',
      waypoints: [
        new THREE.Vector3(-12.5, 0, 4.5),
        new THREE.Vector3(-3.5, 0, 4.5),
        new THREE.Vector3(-3.5, 0, -2.5),
        new THREE.Vector3(-12.5, 0, 0.5),
      ],
      speed: 2.25,
      shirtTint: 0x2c3340,
    },
    {
      id: 'guard-courtyard',
      waypoints: [
        new THREE.Vector3(2.5, 0, -7.5),
        new THREE.Vector3(16.5, 0, -4.5),
        new THREE.Vector3(16.5, 0, 4.5),
        new THREE.Vector3(6.5, 0, -0.5),
      ],
      speed: 2.4,
      shirtTint: 0x352e2d,
    },
    {
      id: 'guard-vault',
      waypoints: [
        new THREE.Vector3(-9.5, 0, -14.5),
        new THREE.Vector3(-0.5, 0, -14.5),
        new THREE.Vector3(1.5, 0, -19.5),
        new THREE.Vector3(-8.5, 0, -18.5),
      ],
      speed: 2.1,
      shirtTint: 0x262c36,
    },
  ];

  // --- EVENING CHICAGO PEDESTRIANS / CROWD BLENDING ---
  const civilianConfigs: CivilianWalkerConfig[] = [
    {
      id: 'civ-fulton-west',
      waypoints: [
        new THREE.Vector3(-21, 0, 16.4),
        new THREE.Vector3(-6, 0, 16.4),
        new THREE.Vector3(6, 0, 16.4),
      ],
      speed: 1.55,
      coatTint: 0x383236,
      hairTint: 0x211916,
    },
    {
      id: 'civ-fulton-east',
      waypoints: [
        new THREE.Vector3(24, 0, 16.5),
        new THREE.Vector3(11, 0, 16.5),
        new THREE.Vector3(-1, 0, 16.5),
      ],
      speed: 1.48,
      coatTint: 0x2d3748,
      hairTint: 0x3a2a1e,
    },
    {
      id: 'civ-alley-worker',
      waypoints: [
        new THREE.Vector3(-14.2, 0, 13.5),
        new THREE.Vector3(-14.2, 0, 7.2),
        new THREE.Vector3(-17.8, 0, 4.5),
      ],
      speed: 1.38,
      coatTint: 0x4a3b32,
      hairTint: 0x171414,
    },
    {
      id: 'civ-courtyard-commuter',
      waypoints: [
        new THREE.Vector3(18.5, 0, 13.8),
        new THREE.Vector3(14.5, 0, 3.2),
        new THREE.Vector3(11.5, 0, -2.5),
      ],
      speed: 1.5,
      coatTint: 0x3b3847,
      hairTint: 0x2b1f1a,
    },
    {
      id: 'civ-plaza-stroll',
      waypoints: [
        new THREE.Vector3(-8.5, 0, 16.3),
        new THREE.Vector3(2.5, 0, 16.3),
        new THREE.Vector3(15.5, 0, 16.3),
      ],
      speed: 1.42,
      coatTint: 0x45312c,
      hairTint: 0x1a1718,
    },
  ];

  // --- EXTRACTION BEACON ON FULTON STREET EASTBOUND ---
  const extractionPos = new THREE.Vector3(38, 0, 24.5);
  const extractionRing = new THREE.Mesh(
    new THREE.RingGeometry(3.2, 3.65, 36),
    new THREE.MeshBasicMaterial({
      color: 0x10b981,
      transparent: true,
      opacity: 0.75,
      side: THREE.DoubleSide,
      depthWrite: false,
    })
  );
  extractionRing.rotation.x = -Math.PI / 2;
  extractionRing.position.set(extractionPos.x, 0.04, extractionPos.z);
  extractionRing.visible = false;
  scene.add(extractionRing);

  return {
    colliders,
    guardConfigs,
    civilianConfigs,
    cameras,
    sniperTowerPos: new THREE.Vector3(21, 11.75, -21.2),
    briefcasePos: new THREE.Vector3(-3.2, 0, -21.2),
    carStartPos: new THREE.Vector3(-14.5, 0, 21.5),
    carStartYaw: Math.PI / 2, // Facing East (+X) down Fulton St
    extractionPos,
    extractionRing,
    streetLights,
    courtyardFloodLights,
  };
}
