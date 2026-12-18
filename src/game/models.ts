import * as THREE from 'three';
import type { TextureBundle } from './textures';

export interface CharacterRig {
  root: THREE.Group;
  hips: THREE.Group;
  torso: THREE.Group;
  chest: THREE.Group;
  coatTailL?: THREE.Mesh;
  coatTailR?: THREE.Mesh;
  neck: THREE.Group;
  head: THREE.Group;
  leftShoulder: THREE.Group;
  leftElbow: THREE.Group;
  rightShoulder: THREE.Group;
  rightElbow: THREE.Group;
  leftHip: THREE.Group;
  leftKnee: THREE.Group;
  leftFoot: THREE.Group;
  rightHip: THREE.Group;
  rightKnee: THREE.Group;
  rightFoot: THREE.Group;
}

export interface VehicleRig {
  root: THREE.Group;
  chassis: THREE.Group;
  wheels: THREE.Group[];
  headlights: THREE.SpotLight[];
  brakeLightsMat: THREE.MeshStandardMaterial;
}

export interface CameraUnitRig {
  root: THREE.Group;
  gimbal: THREE.Group;
  ledMat: THREE.MeshStandardMaterial;
  visionCone: THREE.Mesh;
  visionMat: THREE.MeshBasicMaterial;
}

export interface BriefcaseRig {
  root: THREE.Group;
  caseGroup: THREE.Group;
  beaconRing: THREE.Mesh;
  stripMat: THREE.MeshStandardMaterial;
}

export interface SniperRig {
  root: THREE.Group;
  riflePivot: THREE.Group;
  muzzleWorldAnchor: THREE.Object3D;
  laserLine: THREE.Line;
  laserMat: THREE.LineBasicMaterial;
  impactDot: THREE.Mesh;
  impactMat: THREE.MeshBasicMaterial;
}

function addContactShadow(parent: THREE.Group, tex: THREE.Texture, radius: number) {
  const geo = new THREE.PlaneGeometry(radius * 2, radius * 2);
  const mat = new THREE.MeshBasicMaterial({
    map: tex,
    transparent: true,
    depthWrite: false,
    opacity: 0.56,
  });
  const shadow = new THREE.Mesh(geo, mat);
  shadow.rotation.x = -Math.PI / 2;
  shadow.position.y = 0.025;
  parent.add(shadow);
}

function makeAnatomicalLimb(
  rTop: number,
  rBottom: number,
  length: number,
  mat: THREE.Material,
  radialSegs = 14
): THREE.Mesh {
  const geo = new THREE.CylinderGeometry(rTop, rBottom, length, radialSegs, 2);
  const mesh = new THREE.Mesh(geo, mat);
  mesh.position.y = -length * 0.5;
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}

function makeSculptedBoot(leatherMat: THREE.Material, soleMat: THREE.Material): THREE.Group {
  const foot = new THREE.Group();

  // Ankle collar
  const ankle = new THREE.Mesh(new THREE.CylinderGeometry(0.056, 0.06, 0.09, 12), leatherMat);
  ankle.position.set(0, -0.02, 0);
  ankle.castShadow = true;
  foot.add(ankle);

  // Heel + vamp capsule
  const upper = new THREE.Mesh(new THREE.CapsuleGeometry(0.055, 0.13, 6, 12), leatherMat);
  upper.rotation.x = Math.PI / 2;
  upper.scale.set(1.05, 1.0, 0.78);
  upper.position.set(0, -0.068, 0.052);
  upper.castShadow = true;
  foot.add(upper);

  // Sculpted rubber tread sole
  const sole = new THREE.Mesh(new THREE.CapsuleGeometry(0.058, 0.145, 4, 12), soleMat);
  sole.rotation.x = Math.PI / 2;
  sole.scale.set(1.08, 1.0, 0.35);
  sole.position.set(0, -0.098, 0.055);
  foot.add(sole);

  return foot;
}

function makeGlovedHand(gloveMat: THREE.Material, fingerMat: THREE.Material = gloveMat): THREE.Group {
  const hand = new THREE.Group();
  const palm = new THREE.Mesh(new THREE.SphereGeometry(0.044, 10, 10), gloveMat);
  palm.scale.set(0.78, 1.25, 0.95);
  palm.position.set(0, -0.05, 0.01);
  palm.castShadow = true;
  hand.add(palm);

  const fingers = new THREE.Mesh(new THREE.CapsuleGeometry(0.026, 0.05, 4, 8), fingerMat);
  fingers.scale.set(0.85, 1.0, 0.9);
  fingers.position.set(0, -0.105, 0.014);
  fingers.rotation.x = 0.14;
  fingers.castShadow = true;
  hand.add(fingers);

  const thumb = new THREE.Mesh(new THREE.CapsuleGeometry(0.014, 0.032, 4, 6), fingerMat);
  thumb.position.set(0, -0.065, 0.045);
  thumb.rotation.x = -0.45;
  hand.add(thumb);
  return hand;
}

function makeSculptedHead(
  skinMat: THREE.Material,
  hairMat: THREE.Material,
  eyeMat: THREE.Material,
  earpieceMat?: THREE.Material,
  tousledStyle = false
): THREE.Group {
  const head = new THREE.Group();

  // Cranium (organic oval sphere)
  const cranium = new THREE.Mesh(new THREE.SphereGeometry(0.112, 18, 16), skinMat);
  cranium.scale.set(0.92, 1.08, 1.02);
  cranium.position.set(0, 0.125, -0.005);
  cranium.castShadow = true;
  head.add(cranium);

  // Tapered jawline / chin contour
  const jaw = new THREE.Mesh(new THREE.CylinderGeometry(0.095, 0.062, 0.1, 14), skinMat);
  jaw.scale.set(0.88, 1.0, 0.96);
  jaw.position.set(0, 0.062, 0.018);
  jaw.rotation.x = -0.16;
  jaw.castShadow = true;
  head.add(jaw);

  const chin = new THREE.Mesh(new THREE.SphereGeometry(0.044, 12, 10), skinMat);
  chin.scale.set(0.92, 0.72, 0.85);
  chin.position.set(0, 0.025, 0.056);
  head.add(chin);

  // Brow ridge & nose bridge
  const brow = new THREE.Mesh(new THREE.CapsuleGeometry(0.016, 0.088, 4, 8), skinMat);
  brow.rotation.z = Math.PI / 2;
  brow.position.set(0, 0.148, 0.095);
  head.add(brow);

  const nose = new THREE.Mesh(new THREE.ConeGeometry(0.019, 0.058, 8), skinMat);
  nose.rotation.x = 0.38;
  nose.position.set(0, 0.112, 0.114);
  head.add(nose);

  // Subtle dark eyes under brow
  [-0.036, 0.036].forEach((ex) => {
    const eye = new THREE.Mesh(new THREE.SphereGeometry(0.011, 8, 8), eyeMat);
    eye.position.set(ex, 0.132, 0.098);
    head.add(eye);
  });

  // Ears
  [-0.098, 0.098].forEach((ex) => {
    const ear = new THREE.Mesh(new THREE.SphereGeometry(0.024, 8, 8), skinMat);
    ear.scale.set(0.45, 1.15, 0.72);
    ear.position.set(ex, 0.115, -0.005);
    head.add(ear);
  });

  // Layered dark hair (organic sculpted crown + clean masculine tousled locks for Zero)
  const hairCrown = new THREE.Mesh(new THREE.SphereGeometry(0.119, 18, 14), hairMat);
  hairCrown.scale.set(0.95, 0.93, 1.06);
  hairCrown.position.set(0, 0.162, -0.016);
  hairCrown.castShadow = true;
  head.add(hairCrown);

  if (tousledStyle) {
    // Tousled layered front/temple locks matching Zero's clean masculine hairstyle
    const lockSpecs: [number, number, number, number, number, number, number][] = [
      [0.018, 0.214, 0.062, 0.036, 0.088, 0.25, -0.45],
      [-0.045, 0.198, 0.072, 0.028, 0.078, 0.55, 0.35],
      [0.068, 0.192, 0.062, 0.026, 0.076, 0.45, -0.52],
      [-0.092, 0.162, 0.034, 0.024, 0.075, 0.2, 0.18],
      [0.094, 0.162, 0.032, 0.024, 0.075, 0.2, -0.18],
      [-0.015, 0.232, -0.012, 0.042, 0.095, -0.18, 0.12],
    ];
    lockSpecs.forEach(([x, y, z, r, len, rx, rz]) => {
      const lock = new THREE.Mesh(new THREE.ConeGeometry(r, len, 7), hairMat);
      lock.position.set(x, y, z);
      lock.rotation.set(rx, 0, rz);
      lock.castShadow = true;
      head.add(lock);
    });
  } else {
    const hairCrest = new THREE.Mesh(new THREE.CapsuleGeometry(0.042, 0.092, 6, 10), hairMat);
    hairCrest.rotation.z = Math.PI / 2;
    hairCrest.rotation.y = 0.12;
    hairCrest.scale.set(1.0, 1.0, 0.85);
    hairCrest.position.set(0.008, 0.212, 0.048);
    hairCrest.castShadow = true;
    head.add(hairCrest);
  }

  // Tapered back nape hair
  const hairNape = new THREE.Mesh(new THREE.CylinderGeometry(0.098, 0.072, 0.115, 14), hairMat);
  hairNape.scale.set(0.94, 1.0, 0.74);
  hairNape.position.set(0, 0.105, -0.058);
  head.add(hairNape);

  if (earpieceMat) {
    const earpiece = new THREE.Mesh(new THREE.CapsuleGeometry(0.01, 0.018, 4, 8), earpieceMat);
    earpiece.position.set(0.104, 0.112, 0.004);
    head.add(earpiece);
  }

  return head;
}

/**
 * Zero — Sleek, athletic, well-proportioned human protagonist in a dark tailored urban coat.
 * Zero boxy/voxel geometry; smooth LatheGeometry torso, tapered limbs, and full joint hierarchy.
 */
export function buildZeroModel(textures: TextureBundle): CharacterRig {
  const root = new THREE.Group();
  addContactShadow(root, textures.contactShadow, 0.68);

  const coatMat = new THREE.MeshStandardMaterial({
    color: 0x20232a,
    roughness: 0.68,
    metalness: 0.14,
    bumpMap: textures.fabricBump,
    bumpScale: 0.008,
  });
  const chestPlateMat = new THREE.MeshStandardMaterial({
    color: 0x161920,
    roughness: 0.56,
    metalness: 0.22,
    bumpMap: textures.fabricBump,
    bumpScale: 0.006,
  });
  const shirtMat = new THREE.MeshStandardMaterial({
    color: 0x0e1014,
    roughness: 0.84,
    metalness: 0.04,
  });
  const trouserMat = new THREE.MeshStandardMaterial({
    color: 0x13161c,
    roughness: 0.84,
    metalness: 0.05,
    bumpMap: textures.fabricBump,
    bumpScale: 0.006,
  });
  const leatherMat = new THREE.MeshStandardMaterial({
    color: 0x121318,
    roughness: 0.36,
    metalness: 0.24,
  });
  const soleMat = new THREE.MeshStandardMaterial({
    color: 0x090a0c,
    roughness: 0.88,
    metalness: 0.05,
  });
  const buckleMat = new THREE.MeshStandardMaterial({
    color: 0xa4acb8,
    roughness: 0.22,
    metalness: 0.88,
  });
  const skinMat = new THREE.MeshStandardMaterial({
    color: 0xd0a082,
    roughness: 0.56,
    metalness: 0.02,
  });
  const hairMat = new THREE.MeshStandardMaterial({
    color: 0x151418,
    roughness: 0.68,
    metalness: 0.12,
  });
  const eyeMat = new THREE.MeshStandardMaterial({
    color: 0x111318,
    roughness: 0.2,
  });
  const earpieceMat = new THREE.MeshStandardMaterial({
    color: 0xf59e0b,
    emissive: 0xf59e0b,
    emissiveIntensity: 1.5,
    roughness: 0.2,
    metalness: 0.8,
  });

  // Hips / Pelvis Pivot at y = 0.93m
  const hips = new THREE.Group();
  hips.position.set(0, 0.93, 0);
  root.add(hips);

  const pelvisMesh = new THREE.Mesh(
    new THREE.CylinderGeometry(0.152, 0.162, 0.18, 16),
    trouserMat
  );
  pelvisMesh.scale.set(1.18, 1.0, 0.76);
  pelvisMesh.castShadow = true;
  hips.add(pelvisMesh);

  // Tactical utility belt & brushed steel buckle
  const belt = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.16, 0.044, 18), leatherMat);
  belt.scale.set(1.18, 1.0, 0.78);
  belt.position.y = 0.075;
  hips.add(belt);

  const buckle = new THREE.Mesh(new THREE.BoxGeometry(0.065, 0.046, 0.025), buckleMat);
  buckle.position.set(0, 0.075, 0.126);
  hips.add(buckle);

  // Torso (waist pivot) -> Chest (breathing & strong athletic V-taper build)
  const torso = new THREE.Group();
  torso.position.set(0, 0.09, 0);
  hips.add(torso);

  const chest = new THREE.Group();
  torso.add(chest);

  // Sculpted athletic Lathe torso: trim waist expanding sharply into broad muscular lats/shoulders
  const torsoProfile = [
    new THREE.Vector2(0.01, 0.0),
    new THREE.Vector2(0.152, 0.02),
    new THREE.Vector2(0.146, 0.13),
    new THREE.Vector2(0.188, 0.34),
    new THREE.Vector2(0.208, 0.45),
    new THREE.Vector2(0.132, 0.52),
    new THREE.Vector2(0.068, 0.54),
    new THREE.Vector2(0.01, 0.54),
  ];
  const torsoGeo = new THREE.LatheGeometry(torsoProfile, 22);
  const coatTorso = new THREE.Mesh(torsoGeo, coatMat);
  coatTorso.scale.set(1.18, 1.0, 0.74);
  coatTorso.castShadow = true;
  coatTorso.receiveShadow = true;
  chest.add(coatTorso);

  // Fitted dark charcoal tactical chest rig panel (matching Zero portrait silhouette)
  const chestRig = new THREE.Mesh(new THREE.CylinderGeometry(0.192, 0.152, 0.29, 16), chestPlateMat);
  chestRig.scale.set(1.15, 1.0, 0.79);
  chestRig.position.set(0, 0.275, 0.008);
  chestRig.castShadow = true;
  chest.add(chestRig);

  // Inner dark crew-neck shirt visible above tactical collar opening
  const innerShirt = new THREE.Mesh(new THREE.CylinderGeometry(0.082, 0.068, 0.16, 12), shirtMat);
  innerShirt.scale.set(1.02, 1.0, 0.8);
  innerShirt.position.set(0, 0.455, 0.055);
  chest.add(innerShirt);

  // High popped tactical jacket collar
  const collarShape = new THREE.CylinderGeometry(0.112, 0.126, 0.115, 16, 1, true, Math.PI * 0.22, Math.PI * 1.56);
  const collarMesh = new THREE.Mesh(collarShape, new THREE.MeshStandardMaterial({
    color: 0x20232a,
    roughness: 0.65,
    metalness: 0.14,
    side: THREE.DoubleSide,
  }));
  collarMesh.position.set(0, 0.538, -0.012);
  collarMesh.rotation.y = Math.PI;
  collarMesh.castShadow = true;
  chest.add(collarMesh);

  // Dual tactical shoulder straps & brushed steel chest clasps
  [-1, 1].forEach((side) => {
    const strap = new THREE.Mesh(new THREE.BoxGeometry(0.048, 0.24, 0.17), leatherMat);
    strap.position.set(side * 0.125, 0.425, 0.01);
    strap.rotation.z = side * -0.18;
    strap.castShadow = true;
    chest.add(strap);

    const clasp = new THREE.Mesh(new THREE.BoxGeometry(0.046, 0.024, 0.02), buckleMat);
    clasp.position.set(side * 0.112, 0.39, 0.132);
    clasp.rotation.z = side * -0.18;
    chest.add(clasp);
  });

  // Short tailored tactical jacket hip hem flaps (subtle secondary flare without hiding athletic silhouette)
  const coatTailGeo = new THREE.CylinderGeometry(0.154, 0.168, 0.14, 12, 1, true, 0, Math.PI * 0.85);
  const tailMat = new THREE.MeshStandardMaterial({
    color: 0x1b1e25,
    roughness: 0.72,
    side: THREE.DoubleSide,
  });
  const coatTailL = new THREE.Mesh(coatTailGeo, tailMat);
  coatTailL.scale.set(1.16, 1.0, 0.76);
  coatTailL.position.set(0, -0.025, 0);
  coatTailL.rotation.y = Math.PI * 0.58;
  coatTailL.castShadow = true;
  hips.add(coatTailL);

  const coatTailR = new THREE.Mesh(coatTailGeo, tailMat);
  coatTailR.scale.set(1.16, 1.0, 0.76);
  coatTailR.position.set(0, -0.025, 0);
  coatTailR.rotation.y = -Math.PI * 1.43;
  coatTailR.castShadow = true;
  hips.add(coatTailR);

  // Neck & Sculpted Head (tousled dark hair + earpiece)
  const neck = new THREE.Group();
  neck.position.set(0, 0.525, 0.005);
  chest.add(neck);

  const neckMesh = new THREE.Mesh(new THREE.CylinderGeometry(0.058, 0.072, 0.11, 12), skinMat);
  neckMesh.position.y = 0.04;
  neck.add(neckMesh);

  const head = makeSculptedHead(skinMat, hairMat, eyeMat, earpieceMat, true);
  head.position.set(0, 0.075, 0);
  neck.add(head);

  // Articulated Muscular Arms (Broad Deltoid -> Upper Arm -> Elbow -> Forearm -> Fingerless Tactical Glove)
  const makeArm = (side: -1 | 1) => {
    const shoulder = new THREE.Group();
    shoulder.position.set(side * 0.248, 0.45, 0);
    chest.add(shoulder);

    const deltoid = new THREE.Mesh(new THREE.SphereGeometry(0.072, 12, 12), coatMat);
    deltoid.scale.set(1.04, 1.1, 0.98);
    deltoid.castShadow = true;
    shoulder.add(deltoid);

    // Shoulder MOLLE webbing accent matching Zero portrait
    const pad = new THREE.Mesh(new THREE.BoxGeometry(0.032, 0.085, 0.09), chestPlateMat);
    pad.position.set(side * 0.054, -0.055, 0);
    shoulder.add(pad);

    const upperArm = makeAnatomicalLimb(0.065, 0.054, 0.28, coatMat);
    shoulder.add(upperArm);

    const elbow = new THREE.Group();
    elbow.position.set(0, -0.28, 0);
    shoulder.add(elbow);

    const elbowCap = new THREE.Mesh(new THREE.SphereGeometry(0.05, 10, 10), coatMat);
    elbow.add(elbowCap);

    const forearm = makeAnatomicalLimb(0.052, 0.041, 0.25, coatMat);
    elbow.add(forearm);

    const cuff = new THREE.Mesh(new THREE.CylinderGeometry(0.044, 0.042, 0.032, 12), leatherMat);
    cuff.position.y = -0.24;
    elbow.add(cuff);

    const hand = makeGlovedHand(leatherMat, skinMat);
    hand.position.y = -0.255;
    elbow.add(hand);

    return { shoulder, elbow };
  };

  const leftArm = makeArm(-1);
  const rightArm = makeArm(1);

  // Articulated Legs (Hip -> Thigh -> Knee -> Calf -> Foot/Boot)
  const makeLeg = (side: -1 | 1) => {
    const hip = new THREE.Group();
    hip.position.set(side * 0.108, -0.04, 0);
    hips.add(hip);

    const hipCap = new THREE.Mesh(new THREE.SphereGeometry(0.082, 12, 12), trouserMat);
    hip.add(hipCap);

    const thigh = makeAnatomicalLimb(0.084, 0.064, 0.42, trouserMat);
    hip.add(thigh);

    const knee = new THREE.Group();
    knee.position.set(0, -0.42, 0);
    hip.add(knee);

    const kneeCap = new THREE.Mesh(new THREE.SphereGeometry(0.063, 12, 10), trouserMat);
    knee.add(kneeCap);

    const calf = makeAnatomicalLimb(0.064, 0.048, 0.39, trouserMat);
    knee.add(calf);

    const foot = new THREE.Group();
    foot.position.set(0, -0.39, 0);
    knee.add(foot);

    const boot = makeSculptedBoot(leatherMat, soleMat);
    foot.add(boot);

    return { hip, knee, foot };
  };

  const leftLeg = makeLeg(-1);
  const rightLeg = makeLeg(1);

  return {
    root,
    hips,
    torso,
    chest,
    coatTailL,
    coatTailR,
    neck,
    head,
    leftShoulder: leftArm.shoulder,
    leftElbow: leftArm.elbow,
    rightShoulder: rightArm.shoulder,
    rightElbow: rightArm.elbow,
    leftHip: leftLeg.hip,
    leftKnee: leftLeg.knee,
    leftFoot: leftLeg.foot,
    rightHip: rightLeg.hip,
    rightKnee: rightLeg.knee,
    rightFoot: rightLeg.foot,
  };
}

/**
 * Patrol Guard — Realistic armored security operative with articulated joints and tactical gear.
 */
export function buildGuardModel(textures: TextureBundle, shirtTint = 0x2c3340): CharacterRig {
  const root = new THREE.Group();
  addContactShadow(root, textures.contactShadow, 0.68);

  const uniformMat = new THREE.MeshStandardMaterial({
    color: shirtTint,
    roughness: 0.78,
    metalness: 0.08,
    bumpMap: textures.fabricBump,
    bumpScale: 0.006,
  });
  const vestMat = new THREE.MeshStandardMaterial({ color: 0x161920, roughness: 0.52, metalness: 0.25 });
  const skinMat = new THREE.MeshStandardMaterial({ color: 0xc5977a, roughness: 0.6 });
  const hairMat = new THREE.MeshStandardMaterial({ color: 0x1d1a18, roughness: 0.8 });
  const eyeMat = new THREE.MeshStandardMaterial({ color: 0x121418, roughness: 0.3 });
  const bootMat = new THREE.MeshStandardMaterial({ color: 0x101114, roughness: 0.4, metalness: 0.2 });
  const soleMat = new THREE.MeshStandardMaterial({ color: 0x090a0c, roughness: 0.9 });

  const hips = new THREE.Group();
  hips.position.set(0, 0.93, 0);
  root.add(hips);

  const pelvis = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.165, 0.18, 14), uniformMat);
  pelvis.scale.set(1.16, 1.0, 0.78);
  hips.add(pelvis);

  const torso = new THREE.Group();
  torso.position.set(0, 0.09, 0);
  hips.add(torso);

  const chest = new THREE.Group();
  torso.add(chest);

  const torsoProfile = [
    new THREE.Vector2(0.01, 0),
    new THREE.Vector2(0.16, 0.02),
    new THREE.Vector2(0.162, 0.16),
    new THREE.Vector2(0.19, 0.36),
    new THREE.Vector2(0.195, 0.45),
    new THREE.Vector2(0.125, 0.52),
    new THREE.Vector2(0.01, 0.53),
  ];
  const bodyMesh = new THREE.Mesh(new THREE.LatheGeometry(torsoProfile, 16), uniformMat);
  bodyMesh.scale.set(1.16, 1.0, 0.76);
  bodyMesh.castShadow = true;
  chest.add(bodyMesh);

  // Armored tactical vest plate
  const vestPlate = new THREE.Mesh(new THREE.CylinderGeometry(0.195, 0.182, 0.36, 14), vestMat);
  vestPlate.scale.set(1.18, 1.0, 0.82);
  vestPlate.position.y = 0.28;
  vestPlate.castShadow = true;
  chest.add(vestPlate);

  const neck = new THREE.Group();
  neck.position.set(0, 0.52, 0);
  chest.add(neck);

  const neckMesh = new THREE.Mesh(new THREE.CylinderGeometry(0.058, 0.07, 0.1, 10), skinMat);
  neckMesh.position.y = 0.04;
  neck.add(neckMesh);

  const head = makeSculptedHead(skinMat, hairMat, eyeMat);
  head.position.set(0, 0.07, 0);
  neck.add(head);

  // Peaked tactical cap
  const capCrown = new THREE.Mesh(new THREE.SphereGeometry(0.118, 14, 10, 0, Math.PI * 2, 0, Math.PI * 0.52), vestMat);
  capCrown.scale.set(0.96, 0.85, 1.06);
  capCrown.position.set(0, 0.165, 0);
  head.add(capCrown);

  const capBrim = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.115, 0.018, 12, 1, false, -Math.PI * 0.4, Math.PI * 0.8), vestMat);
  capBrim.position.set(0, 0.16, 0.065);
  capBrim.rotation.x = 0.14;
  head.add(capBrim);

  const makeArm = (side: -1 | 1) => {
    const shoulder = new THREE.Group();
    shoulder.position.set(side * 0.238, 0.44, 0);
    chest.add(shoulder);
    const deltoid = new THREE.Mesh(new THREE.SphereGeometry(0.065, 10, 10), uniformMat);
    shoulder.add(deltoid);
    shoulder.add(makeAnatomicalLimb(0.06, 0.05, 0.27, uniformMat, 10));

    const elbow = new THREE.Group();
    elbow.position.set(0, -0.27, 0);
    shoulder.add(elbow);
    elbow.add(makeAnatomicalLimb(0.048, 0.04, 0.25, uniformMat, 10));
    const hand = makeGlovedHand(bootMat);
    hand.position.y = -0.25;
    elbow.add(hand);
    return { shoulder, elbow };
  };

  const leftArm = makeArm(-1);
  const rightArm = makeArm(1);

  // Flashlight in guard's right hand
  const torch = new THREE.Mesh(
    new THREE.CylinderGeometry(0.028, 0.034, 0.19, 10),
    new THREE.MeshStandardMaterial({ color: 0x333842, metalness: 0.8, roughness: 0.25 })
  );
  torch.rotation.x = Math.PI / 2;
  torch.position.set(0, -0.32, 0.09);
  rightArm.elbow.add(torch);

  const makeLeg = (side: -1 | 1) => {
    const hip = new THREE.Group();
    hip.position.set(side * 0.11, -0.04, 0);
    hips.add(hip);
    hip.add(makeAnatomicalLimb(0.084, 0.064, 0.42, uniformMat, 10));

    const knee = new THREE.Group();
    knee.position.set(0, -0.42, 0);
    hip.add(knee);
    knee.add(makeAnatomicalLimb(0.064, 0.048, 0.39, uniformMat, 10));

    const foot = new THREE.Group();
    foot.position.set(0, -0.39, 0);
    knee.add(foot);
    foot.add(makeSculptedBoot(bootMat, soleMat));
    return { hip, knee, foot };
  };

  const leftLeg = makeLeg(-1);
  const rightLeg = makeLeg(1);

  return {
    root,
    hips,
    torso,
    chest,
    neck,
    head,
    leftShoulder: leftArm.shoulder,
    leftElbow: leftArm.elbow,
    rightShoulder: rightArm.shoulder,
    rightElbow: rightArm.elbow,
    leftHip: leftLeg.hip,
    leftKnee: leftLeg.knee,
    leftFoot: leftLeg.foot,
    rightHip: rightLeg.hip,
    rightKnee: rightLeg.knee,
    rightFoot: rightLeg.foot,
  };
}

/**
 * Civilian Pedestrian — Sculpted urban Chicago commuter for crowd blending along Fulton St and courtyard fringes.
 */
export function buildCivilianModel(
  textures: TextureBundle,
  coatTint = 0x3b3530,
  hairTint = 0x241d19
): CharacterRig {
  const root = new THREE.Group();
  addContactShadow(root, textures.contactShadow, 0.64);

  const coatMat = new THREE.MeshStandardMaterial({
    color: coatTint,
    roughness: 0.78,
    metalness: 0.06,
    bumpMap: textures.fabricBump,
    bumpScale: 0.006,
  });
  const trouserMat = new THREE.MeshStandardMaterial({
    color: 0x1e222a,
    roughness: 0.85,
    metalness: 0.04,
  });
  const skinMat = new THREE.MeshStandardMaterial({ color: 0xcca184, roughness: 0.58 });
  const hairMat = new THREE.MeshStandardMaterial({ color: hairTint, roughness: 0.75 });
  const eyeMat = new THREE.MeshStandardMaterial({ color: 0x15171c, roughness: 0.3 });
  const shoeMat = new THREE.MeshStandardMaterial({ color: 0x181514, roughness: 0.45 });
  const soleMat = new THREE.MeshStandardMaterial({ color: 0x0b0b0c, roughness: 0.9 });

  const hips = new THREE.Group();
  hips.position.set(0, 0.93, 0);
  root.add(hips);

  const pelvis = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.158, 0.17, 14), trouserMat);
  pelvis.scale.set(1.14, 1.0, 0.76);
  hips.add(pelvis);

  const torso = new THREE.Group();
  torso.position.set(0, 0.085, 0);
  hips.add(torso);

  const chest = new THREE.Group();
  torso.add(chest);

  const torsoProfile = [
    new THREE.Vector2(0.01, 0),
    new THREE.Vector2(0.15, 0.02),
    new THREE.Vector2(0.148, 0.16),
    new THREE.Vector2(0.174, 0.36),
    new THREE.Vector2(0.18, 0.45),
    new THREE.Vector2(0.115, 0.51),
    new THREE.Vector2(0.01, 0.52),
  ];
  const bodyMesh = new THREE.Mesh(new THREE.LatheGeometry(torsoProfile, 16), coatMat);
  bodyMesh.scale.set(1.12, 1.0, 0.74);
  bodyMesh.castShadow = true;
  chest.add(bodyMesh);

  const neck = new THREE.Group();
  neck.position.set(0, 0.51, 0);
  chest.add(neck);

  const neckMesh = new THREE.Mesh(new THREE.CylinderGeometry(0.052, 0.064, 0.1, 10), skinMat);
  neckMesh.position.y = 0.04;
  neck.add(neckMesh);

  const head = makeSculptedHead(skinMat, hairMat, eyeMat);
  head.position.set(0, 0.07, 0);
  neck.add(head);

  const makeArm = (side: -1 | 1) => {
    const shoulder = new THREE.Group();
    shoulder.position.set(side * 0.22, 0.43, 0);
    chest.add(shoulder);
    shoulder.add(new THREE.Mesh(new THREE.SphereGeometry(0.058, 10, 10), coatMat));
    shoulder.add(makeAnatomicalLimb(0.054, 0.045, 0.26, coatMat, 10));

    const elbow = new THREE.Group();
    elbow.position.set(0, -0.26, 0);
    shoulder.add(elbow);
    elbow.add(makeAnatomicalLimb(0.044, 0.036, 0.24, coatMat, 10));
    const hand = makeGlovedHand(skinMat);
    hand.position.y = -0.24;
    elbow.add(hand);
    return { shoulder, elbow };
  };

  const leftArm = makeArm(-1);
  const rightArm = makeArm(1);

  const makeLeg = (side: -1 | 1) => {
    const hip = new THREE.Group();
    hip.position.set(side * 0.102, -0.04, 0);
    hips.add(hip);
    hip.add(makeAnatomicalLimb(0.078, 0.06, 0.42, trouserMat, 10));

    const knee = new THREE.Group();
    knee.position.set(0, -0.42, 0);
    hip.add(knee);
    knee.add(makeAnatomicalLimb(0.06, 0.045, 0.39, trouserMat, 10));

    const foot = new THREE.Group();
    foot.position.set(0, -0.39, 0);
    knee.add(foot);
    foot.add(makeSculptedBoot(shoeMat, soleMat));
    return { hip, knee, foot };
  };

  const leftLeg = makeLeg(-1);
  const rightLeg = makeLeg(1);

  return {
    root,
    hips,
    torso,
    chest,
    neck,
    head,
    leftShoulder: leftArm.shoulder,
    leftElbow: leftArm.elbow,
    rightShoulder: rightArm.shoulder,
    rightElbow: rightArm.elbow,
    leftHip: leftLeg.hip,
    leftKnee: leftLeg.knee,
    leftFoot: leftLeg.foot,
    rightHip: rightLeg.hip,
    rightKnee: rightLeg.knee,
    rightFoot: rightLeg.foot,
  };
}

/**
 * Elevated Rooftop Sniper — hooded marksman silhouette with precision rifle & laser sightline.
 */
export function buildSniperModel(scene: THREE.Scene): SniperRig {
  const root = new THREE.Group();

  const cloakMat = new THREE.MeshStandardMaterial({ color: 0x161920, roughness: 0.85 });
  const gunMat = new THREE.MeshStandardMaterial({ color: 0x1e222a, metalness: 0.85, roughness: 0.28 });
  const scopeMat = new THREE.MeshStandardMaterial({
    color: 0xef4444,
    emissive: 0xef4444,
    emissiveIntensity: 2.2,
  });

  const crouchTorso = new THREE.Mesh(new THREE.CapsuleGeometry(0.2, 0.5, 6, 12), cloakMat);
  crouchTorso.scale.set(1.18, 1.0, 0.85);
  crouchTorso.position.set(0, 0.56, 0);
  crouchTorso.rotation.x = 0.25;
  root.add(crouchTorso);

  const hood = new THREE.Mesh(new THREE.SphereGeometry(0.17, 12, 12), cloakMat);
  hood.scale.set(0.95, 1.08, 1.05);
  hood.position.set(0, 0.98, 0.12);
  root.add(hood);

  const riflePivot = new THREE.Group();
  riflePivot.position.set(0.14, 0.88, 0.18);
  root.add(riflePivot);

  const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.026, 0.036, 1.55, 8), gunMat);
  barrel.rotation.x = Math.PI / 2;
  barrel.position.z = 0.72;
  riflePivot.add(barrel);

  const scope = new THREE.Mesh(new THREE.CylinderGeometry(0.038, 0.038, 0.34, 10), gunMat);
  scope.rotation.x = Math.PI / 2;
  scope.position.set(0, 0.08, 0.35);
  riflePivot.add(scope);

  const lens = new THREE.Mesh(new THREE.CircleGeometry(0.034, 10), scopeMat);
  lens.position.set(0, 0.08, 0.53);
  riflePivot.add(lens);

  const muzzleWorldAnchor = new THREE.Object3D();
  muzzleWorldAnchor.position.set(0, 0, 1.48);
  riflePivot.add(muzzleWorldAnchor);

  const laserGeo = new THREE.BufferGeometry().setFromPoints([
    new THREE.Vector3(0, 12, 0),
    new THREE.Vector3(0, 0, 0),
  ]);
  const laserMat = new THREE.LineBasicMaterial({
    color: 0xff3b30,
    transparent: true,
    opacity: 0.78,
  });
  const laserLine = new THREE.Line(laserGeo, laserMat);
  laserLine.frustumCulled = false;
  scene.add(laserLine);

  const impactMat = new THREE.MeshBasicMaterial({
    color: 0xff3b30,
    transparent: true,
    opacity: 0.75,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  const impactDot = new THREE.Mesh(new THREE.RingGeometry(0.16, 0.42, 24), impactMat);
  impactDot.rotation.x = -Math.PI / 2;
  scene.add(impactDot);

  return {
    root,
    riflePivot,
    muzzleWorldAnchor,
    laserLine,
    laserMat,
    impactDot,
    impactMat,
  };
}

/**
 * Wall-mounted Surveillance Camera Unit with sweeping vision wedge.
 */
export function buildCameraUnit(range: number, fovRad: number): CameraUnitRig {
  const root = new THREE.Group();

  const bracketMat = new THREE.MeshStandardMaterial({ color: 0x262930, metalness: 0.75, roughness: 0.35 });
  const housingMat = new THREE.MeshStandardMaterial({ color: 0xd8dde4, metalness: 0.2, roughness: 0.35 });
  const ledMat = new THREE.MeshStandardMaterial({
    color: 0xf59e0b,
    emissive: 0xf59e0b,
    emissiveIntensity: 1.8,
  });

  const mount = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.3, 0.14), bracketMat);
  root.add(mount);

  const arm = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.1, 0.46), bracketMat);
  arm.position.set(0, 0, 0.24);
  root.add(arm);

  const gimbal = new THREE.Group();
  gimbal.position.set(0, -0.05, 0.46);
  root.add(gimbal);

  const body = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.2, 0.42), housingMat);
  body.position.set(0, -0.04, 0.1);
  body.rotation.x = 0.25;
  gimbal.add(body);

  const lens = new THREE.Mesh(
    new THREE.CylinderGeometry(0.065, 0.065, 0.06, 12),
    new THREE.MeshStandardMaterial({ color: 0x090b0f, metalness: 0.9, roughness: 0.1 })
  );
  lens.rotation.x = Math.PI / 2 + 0.25;
  lens.position.set(0, -0.09, 0.31);
  gimbal.add(lens);

  const led = new THREE.Mesh(new THREE.SphereGeometry(0.032, 8, 8), ledMat);
  led.position.set(0.07, -0.02, 0.3);
  gimbal.add(led);

  const sectorShape = new THREE.Shape();
  sectorShape.moveTo(0, 0);
  const segs = 18;
  for (let i = 0; i <= segs; i++) {
    const a = -fovRad / 2 + (fovRad * i) / segs;
    sectorShape.lineTo(Math.sin(a) * range, Math.cos(a) * range);
  }
  sectorShape.closePath();

  const coneGeo = new THREE.ShapeGeometry(sectorShape);
  coneGeo.rotateX(Math.PI / 2);
  const visionMat = new THREE.MeshBasicMaterial({
    color: 0xf59e0b,
    transparent: true,
    opacity: 0.18,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  const visionCone = new THREE.Mesh(coneGeo, visionMat);
  visionCone.position.y = -4.25;
  gimbal.add(visionCone);

  return { root, gimbal, ledMat, visionCone, visionMat };
}

/**
 * Sleek Dark Chicago Getaway Muscle Coupe — 10+ composite parts, clearcoat paint, rotating wheels.
 */
export function buildGetawayCar(textures: TextureBundle): VehicleRig {
  const root = new THREE.Group();
  addContactShadow(root, textures.contactShadow, 2.7);

  const chassis = new THREE.Group();
  root.add(chassis);

  const paintMat = new THREE.MeshPhysicalMaterial({
    color: 0x151820,
    metalness: 0.72,
    roughness: 0.26,
    clearcoat: 1.0,
    clearcoatRoughness: 0.08,
  });
  const trimMat = new THREE.MeshStandardMaterial({
    color: 0x2a2f3a,
    metalness: 0.85,
    roughness: 0.28,
  });
  const glassMat = new THREE.MeshStandardMaterial({
    color: 0x131a24,
    metalness: 0.9,
    roughness: 0.08,
    transparent: true,
    opacity: 0.86,
  });
  const tireMat = new THREE.MeshStandardMaterial({ color: 0x121316, roughness: 0.88, metalness: 0.05 });
  const rimMat = new THREE.MeshStandardMaterial({ color: 0x9aa3b0, roughness: 0.2, metalness: 0.92 });
  const headMat = new THREE.MeshStandardMaterial({
    color: 0xfff0cc,
    emissive: 0xffd584,
    emissiveIntensity: 2.0,
  });
  const brakeLightsMat = new THREE.MeshStandardMaterial({
    color: 0x991b1b,
    emissive: 0xef4444,
    emissiveIntensity: 0.9,
  });

  const lowerBody = new THREE.Mesh(new THREE.BoxGeometry(2.04, 0.56, 4.45), paintMat);
  lowerBody.position.y = 0.56;
  lowerBody.castShadow = true;
  lowerBody.receiveShadow = true;
  chassis.add(lowerBody);

  const hood = new THREE.Mesh(new THREE.BoxGeometry(1.76, 0.1, 1.55), paintMat);
  hood.position.set(0, 0.86, 1.25);
  hood.rotation.x = 0.05;
  chassis.add(hood);

  const cabin = new THREE.Mesh(new THREE.BoxGeometry(1.68, 0.52, 2.05), paintMat);
  cabin.position.set(0, 1.06, -0.22);
  cabin.castShadow = true;
  chassis.add(cabin);

  const windshield = new THREE.Mesh(new THREE.BoxGeometry(1.56, 0.44, 0.14), glassMat);
  windshield.position.set(0, 1.04, 0.78);
  windshield.rotation.x = -0.52;
  chassis.add(windshield);

  const rearGlass = new THREE.Mesh(new THREE.BoxGeometry(1.54, 0.42, 0.14), glassMat);
  rearGlass.position.set(0, 1.04, -1.2);
  rearGlass.rotation.x = 0.55;
  chassis.add(rearGlass);

  const sideGlass = new THREE.Mesh(new THREE.BoxGeometry(1.71, 0.34, 1.65), glassMat);
  sideGlass.position.set(0, 1.07, -0.22);
  chassis.add(sideGlass);

  const frontBumper = new THREE.Mesh(new THREE.BoxGeometry(2.08, 0.24, 0.22), trimMat);
  frontBumper.position.set(0, 0.36, 2.22);
  chassis.add(frontBumper);

  const grille = new THREE.Mesh(new THREE.BoxGeometry(1.3, 0.22, 0.08), trimMat);
  grille.position.set(0, 0.62, 2.23);
  chassis.add(grille);

  const rearSpoiler = new THREE.Mesh(new THREE.BoxGeometry(1.86, 0.06, 0.28), trimMat);
  rearSpoiler.position.set(0, 0.92, -2.05);
  chassis.add(rearSpoiler);

  const hlL = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.14, 0.08), headMat);
  hlL.position.set(-0.74, 0.63, 2.22);
  const hlR = hlL.clone();
  hlR.position.x = 0.74;
  chassis.add(hlL, hlR);

  const tlL = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.13, 0.08), brakeLightsMat);
  tlL.position.set(-0.68, 0.66, -2.23);
  const tlR = tlL.clone();
  tlR.position.x = 0.68;
  chassis.add(tlL, tlR);

  const wheels: THREE.Group[] = [];
  const wheelPositions: [number, number, number][] = [
    [-0.98, 0.36, 1.38],
    [0.98, 0.36, 1.38],
    [-0.98, 0.36, -1.38],
    [0.98, 0.36, -1.38],
  ];

  wheelPositions.forEach(([wx, wy, wz]) => {
    const wg = new THREE.Group();
    wg.position.set(wx, wy, wz);

    const tire = new THREE.Mesh(new THREE.CylinderGeometry(0.36, 0.36, 0.26, 18), tireMat);
    tire.rotation.z = Math.PI / 2;
    tire.castShadow = true;
    wg.add(tire);

    const rim = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.22, 0.275, 12), rimMat);
    rim.rotation.z = Math.PI / 2;
    wg.add(rim);

    root.add(wg);
    wheels.push(wg);
  });

  const headlights: THREE.SpotLight[] = [];
  [-0.72, 0.72].forEach((hx) => {
    const spot = new THREE.SpotLight(0xffe4b5, 3.5, 28, Math.PI / 5, 0.45, 1.5);
    spot.position.set(hx, 0.68, 2.25);
    spot.target.position.set(hx, 0.1, 14);
    root.add(spot);
    root.add(spot.target);
    headlights.push(spot);
  });

  return { root, chassis, wheels, headlights, brakeLightsMat };
}

/**
 * Target Objective: Armored Silver-Black Encrypted Drive Briefcase on tactical steel table.
 */
export function buildBriefcaseObjective(): BriefcaseRig {
  const root = new THREE.Group();

  const tableMat = new THREE.MeshStandardMaterial({ color: 0x262932, metalness: 0.7, roughness: 0.4 });
  const caseMat = new THREE.MeshStandardMaterial({ color: 0x1c2028, metalness: 0.6, roughness: 0.28 });
  const aluminumMat = new THREE.MeshStandardMaterial({ color: 0xc2c8d2, metalness: 0.9, roughness: 0.2 });
  const stripMat = new THREE.MeshStandardMaterial({
    color: 0xf59e0b,
    emissive: 0xf59e0b,
    emissiveIntensity: 2.0,
  });

  const top = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.08, 0.95), tableMat);
  top.position.y = 0.85;
  top.castShadow = true;
  top.receiveShadow = true;
  root.add(top);

  [
    [-0.65, -0.38],
    [0.65, -0.38],
    [-0.65, 0.38],
    [0.65, 0.38],
  ].forEach(([lx, lz]) => {
    const leg = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.85, 0.08), tableMat);
    leg.position.set(lx, 0.425, lz);
    leg.castShadow = true;
    root.add(leg);
  });

  const caseGroup = new THREE.Group();
  caseGroup.position.set(0, 0.98, 0);
  caseGroup.rotation.y = 0.25;
  root.add(caseGroup);

  const shell = new THREE.Mesh(new THREE.BoxGeometry(0.68, 0.18, 0.48), caseMat);
  shell.castShadow = true;
  caseGroup.add(shell);

  const trim = new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.04, 0.5), aluminumMat);
  caseGroup.add(trim);

  const handle = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.05, 0.08), aluminumMat);
  handle.position.set(0, 0, 0.26);
  caseGroup.add(handle);

  const indicator = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.025, 0.04), stripMat);
  indicator.position.set(0, 0.095, 0.14);
  caseGroup.add(indicator);

  const beaconMat = new THREE.MeshBasicMaterial({
    color: 0xf59e0b,
    transparent: true,
    opacity: 0.42,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  const beaconRing = new THREE.Mesh(new THREE.RingGeometry(1.1, 1.25, 32), beaconMat);
  beaconRing.rotation.x = -Math.PI / 2;
  beaconRing.position.y = 0.03;
  root.add(beaconRing);

  return { root, caseGroup, beaconRing, stripMat };
}
