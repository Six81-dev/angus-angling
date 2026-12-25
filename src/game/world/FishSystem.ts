import * as THREE from 'three';
import {
  FishAIState,
  FishFightPhase,
  LureId,
  SonarEcho,
  SpeciesId,
  SpotConfig,
  WeatherPreset,
} from '../types';
import { SPECIES } from '../data/species';
import { WEATHER_ECOLOGY } from '../data/weather';
import { getFishFinCutout, getFishPBR } from '../utils/AssetTextures';
import { getRiverbedHeight } from './Environment';

export interface ActiveFish {
  id: string;
  speciesId: SpeciesId;
  weightLb: number;
  lengthIn: number;
  mesh: THREE.Group;
  bodyMesh: THREE.Mesh;
  basePositions: Float32Array;
  tailGroup: THREE.Group;
  position: THREE.Vector3;
  velocity: THREE.Vector3;
  headingYaw: number;
  swimPhase: number;
  state: FishAIState;
  stateTimer: number;
  patrolCenter: THREE.Vector3;
  patrolRadius: number;
  targetDepthM: number;
  interest: number;
  stamina: number;
  maxStamina: number;
  breaching: boolean;
  breachVy: number;
  runDir: number;
  bodyLen: number;
  fightPhase: FishFightPhase;
  fightPhaseTimer: number;
  fightPhaseDuration: number;
  breachCooldown: number;
  breachCount: number;
  tailWalkPending: boolean;
}

export interface FishUpdateCallbacks {
  onStrike: (fish: ActiveFish) => void;
  onBreach: (fish: ActiveFish) => void;
  onSplash: (x: number, z: number, amp: number) => void;
  onFollowTurnAway?: (fish: ActiveFish) => void;
  onFightPhaseChange?: (fish: ActiveFish, phase: FishFightPhase) => void;
  onTailWalk?: (fish: ActiveFish) => void;
  onBubbles?: (pos: THREE.Vector3, count: number, spread: number) => void;
  onSurfaceChurn?: (x: number, z: number, intensity: number) => void;
}

interface SpineFinRef {
  group: THREE.Group;
  baseZ: number;
}

interface PectoralFinRef {
  group: THREE.Group;
  side: number;
  baseRotX: number;
  baseRotY: number;
  baseRotZ: number;
}

interface PelvicFinRef {
  group: THREE.Group;
  side: number;
  baseRotX: number;
  baseRotZ: number;
}

interface BarbelsRef {
  group: THREE.Group;
  baseRotX: number;
  baseRotZ: number;
  phaseOffset: number;
}

interface FishRig {
  bodyLen: number;
  jawPivot: THREE.Group | null;
  jawBaseRotX: number;
  jawOpen: number;
  jawMaxAngle: number;
  pectorals: PectoralFinRef[];
  pelvics: PelvicFinRef[];
  spineFins: SpineFinRef[];
  barbels: BarbelsRef[];
  scuteMesh: THREE.Mesh | null;
  scuteBasePositions: Float32Array | null;
  tailBaseZ: number;
  tailBaseY: number;
  headCounterYaw: number;
}

interface BodySample {
  topY: number;
  botY: number;
  halfW: number;
  centerY: number;
}

interface EyePlacement {
  s: number;
  yFrac: number;
  radiusFrac: number;
  forwardTilt: number;
}

interface SpeciesSkinTuning {
  metalness: number;
  roughness: number;
  clearcoat: number;
  clearcoatRoughness: number;
  normalScale: number;
  envMapIntensity: number;
  finTintMixWhite: number;
  finOpacity: number;
}

const BODY_RINGS = 36;
const BODY_SEGS = 22;

const SKIN_TUNING: Record<SpeciesId, SpeciesSkinTuning> = {
  smallmouth: {
    metalness: 0.34,
    roughness: 0.24,
    clearcoat: 0.92,
    clearcoatRoughness: 0.14,
    normalScale: 1.0,
    envMapIntensity: 1.15,
    finTintMixWhite: 0.08,
    finOpacity: 0.9,
  },
  muskie: {
    metalness: 0.24,
    roughness: 0.26,
    clearcoat: 0.92,
    clearcoatRoughness: 0.14,
    normalScale: 1.0,
    envMapIntensity: 1.05,
    finTintMixWhite: 0.06,
    finOpacity: 0.9,
  },
  'striped-bass': {
    metalness: 0.64,
    roughness: 0.19,
    clearcoat: 0.95,
    clearcoatRoughness: 0.1,
    normalScale: 1.0,
    envMapIntensity: 1.4,
    finTintMixWhite: 0.22,
    finOpacity: 0.88,
  },
  sturgeon: {
    metalness: 0.16,
    roughness: 0.4,
    clearcoat: 0.92,
    clearcoatRoughness: 0.14,
    normalScale: 1.35,
    envMapIntensity: 1.0,
    finTintMixWhite: 0.1,
    finOpacity: 0.92,
  },
  pickerel: {
    metalness: 0.28,
    roughness: 0.24,
    clearcoat: 0.92,
    clearcoatRoughness: 0.14,
    normalScale: 1.0,
    envMapIntensity: 1.1,
    finTintMixWhite: 0.08,
    finOpacity: 0.89,
  },
  perch: {
    metalness: 0.36,
    roughness: 0.23,
    clearcoat: 0.92,
    clearcoatRoughness: 0.14,
    normalScale: 1.0,
    envMapIntensity: 1.2,
    finTintMixWhite: 0.04,
    finOpacity: 0.92,
  },
};

const EYE_PLACEMENT: Record<SpeciesId, EyePlacement> = {
  smallmouth: { s: 0.145, yFrac: 0.25, radiusFrac: 0.112, forwardTilt: 0.22 },
  muskie: { s: 0.185, yFrac: 0.29, radiusFrac: 0.125, forwardTilt: 0.3 },
  'striped-bass': { s: 0.14, yFrac: 0.24, radiusFrac: 0.105, forwardTilt: 0.24 },
  sturgeon: { s: 0.175, yFrac: 0.26, radiusFrac: 0.085, forwardTilt: 0.18 },
  pickerel: { s: 0.182, yFrac: 0.3, radiusFrac: 0.132, forwardTilt: 0.3 },
  perch: { s: 0.132, yFrac: 0.26, radiusFrac: 0.132, forwardTilt: 0.22 },
};

const GILL_CENTER_S: Record<SpeciesId, number> = {
  smallmouth: 0.275,
  muskie: 0.295,
  'striped-bass': 0.265,
  sturgeon: 0.28,
  pickerel: 0.29,
  perch: 0.26,
};

/**
 * Biologically accurate length-weight allometry W = (L^exp / div) * conditionFactor
 * calibrated to real New Brunswick / Saint John River fish populations, plus tailFrac
 * converting total length (snout to tail tip) cleanly into lofted bodyLen.
 */
const WEIGHT_ALLOMETRY: Record<SpeciesId, { div: number; exp: number; tailFrac: number }> = {
  smallmouth: { div: 2750, exp: 3.15, tailFrac: 0.21 },
  muskie: { div: 7400, exp: 3.18, tailFrac: 0.24 },
  'striped-bass': { div: 2700, exp: 3.05, tailFrac: 0.24 },
  sturgeon: { div: 9300, exp: 3.21, tailFrac: 0.27 },
  pickerel: { div: 4800, exp: 3.10, tailFrac: 0.24 },
  perch: { div: 2200, exp: 3.12, tailFrac: 0.21 },
};

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = THREE.MathUtils.clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

/**
 * Species-accurate longitudinal profile sampled at s in [0, 1]
 * (s = 0 is nose tip at +Z, s = 1 is caudal peduncle at -Z).
 * Returned values are normalized half-extents relative to body height / width.
 */
function sampleSpeciesProfile(speciesId: SpeciesId, s: number): BodySample {
  let topY = 1.0;
  let botY = -1.0;
  let halfW = 1.0;
  let centerY = 0;

  if (speciesId === 'smallmouth') {
    // Deep muscular bronzeback shoulders, arched dorsal crest, thick football torso & sturdy peduncle
    if (s < 0.36) {
      const t = s / 0.36;
      const arch = Math.pow(t, 0.48);
      topY = 0.09 + arch * 1.02;
      botY = -0.11 - Math.pow(t, 0.52) * 1.04;
      halfW = 0.18 + Math.pow(t, 0.45) * 0.98;
      centerY = (1 - t) * -0.05;
    } else {
      const t = (s - 0.36) / 0.64;
      const taper = Math.pow(1 - t, 0.64);
      const peduncle = smoothstep(0.68, 1.0, s);
      topY = 0.31 + taper * 0.8 - peduncle * 0.02;
      botY = -0.3 - Math.pow(1 - t, 0.62) * 0.85;
      halfW = 0.28 + Math.pow(1 - t, 0.66) * 0.92;
    }
    const shoulder = Math.exp(-Math.pow((s - 0.38) / 0.2, 2));
    halfW += shoulder * 0.14;
    botY -= shoulder * 0.06;
  } else if (speciesId === 'muskie') {
    // Broad-shouldered muscular Esox torpedo with dramatic flattened duckbill snout
    if (s < 0.21) {
      const t = s / 0.21;
      const billCurve = Math.pow(t, 0.44);
      topY = 0.07 + billCurve * 0.5 + smoothstep(0.11, 0.21, s) * 0.28;
      botY = -0.06 - Math.pow(t, 0.52) * 0.52 - smoothstep(0.1, 0.21, s) * 0.22;
      halfW = 0.22 + Math.pow(t, 0.34) * 0.78;
      centerY = (1 - t) * -0.04;
    } else if (s < 0.68) {
      const t = (s - 0.21) / 0.47;
      const barrel = Math.sin(t * Math.PI * 0.84);
      topY = 0.85 + barrel * 0.24;
      botY = -0.8 - barrel * 0.3;
      halfW = 1.0 + barrel * 0.22;
    } else {
      const t = (s - 0.68) / 0.32;
      const fade = Math.pow(1 - t, 0.66);
      topY = 0.34 + fade * 0.7;
      botY = -0.32 - fade * 0.7;
      halfW = 0.32 + Math.pow(1 - t, 0.68) * 0.82;
    }
  } else if (speciesId === 'pickerel') {
    // Muscular emerald ambush silhouette with sharp duckbill jaw and solid flank
    if (s < 0.2) {
      const t = s / 0.2;
      topY = 0.06 + Math.pow(t, 0.44) * 0.48 + smoothstep(0.11, 0.2, s) * 0.28;
      botY = -0.06 - Math.pow(t, 0.52) * 0.5 - smoothstep(0.1, 0.2, s) * 0.22;
      halfW = 0.2 + Math.pow(t, 0.36) * 0.76;
      centerY = (1 - t) * -0.04;
    } else if (s < 0.68) {
      const t = (s - 0.2) / 0.48;
      const barrel = Math.sin(t * Math.PI * 0.85);
      topY = 0.82 + barrel * 0.22;
      botY = -0.78 - barrel * 0.27;
      halfW = 0.96 + barrel * 0.2;
    } else {
      const t = (s - 0.68) / 0.32;
      const fade = Math.pow(1 - t, 0.66);
      topY = 0.31 + fade * 0.68;
      botY = -0.3 - fade * 0.66;
      halfW = 0.29 + Math.pow(1 - t, 0.68) * 0.8;
    }
  } else if (speciesId === 'striped-bass') {
    // Powerful thick-shouldered chrome torpedo built for Fundy tidal current
    if (s < 0.34) {
      const t = s / 0.34;
      const forehead = smoothstep(0.0, 0.28, s);
      topY = 0.09 + Math.pow(t, 0.45) * 0.82 + forehead * 0.18;
      botY = -0.1 - Math.pow(t, 0.52) * 0.96;
      halfW = 0.16 + Math.pow(t, 0.46) * 0.98;
      centerY = (1 - t) * -0.06;
    } else {
      const t = (s - 0.34) / 0.66;
      const curve = Math.pow(1 - t, 0.66);
      topY = 0.27 + curve * 0.82;
      botY = -0.26 - Math.pow(1 - t, 0.64) * 0.84;
      halfW = 0.26 + Math.pow(1 - t, 0.68) * 0.92;
    }
    const bellyFull = Math.exp(-Math.pow((s - 0.42) / 0.22, 2));
    botY -= bellyFull * 0.07;
    halfW += bellyFull * 0.1;
  } else if (speciesId === 'sturgeon') {
    // Shovel rostrum snout, stout armored pentagonal torso, flat underside, upturned tail shaft
    if (s < 0.18) {
      const t = s / 0.18;
      topY = 0.07 + Math.pow(t, 0.58) * 0.55;
      botY = -0.06 - Math.pow(t, 0.72) * 0.42;
      halfW = 0.22 + Math.pow(t, 0.38) * 0.76;
      centerY = -0.08 + smoothstep(0.1, 0.18, s) * 0.05;
    } else if (s < 0.42) {
      const t = (s - 0.18) / 0.24;
      const rise = smoothstep(0, 1, t);
      topY = 0.62 + rise * 0.54;
      botY = -0.48 - rise * 0.32;
      halfW = 0.98 + rise * 0.28;
      centerY = -0.03 * (1 - rise);
    } else {
      const t = (s - 0.42) / 0.58;
      const armor = Math.pow(1 - t, 0.65);
      topY = 0.25 + armor * 0.91;
      botY = -0.18 - Math.pow(1 - t, 0.68) * 0.62;
      halfW = 0.24 + Math.pow(1 - t, 0.68) * 1.02;
      // Subtle upward heterocercal sweep along the caudal shaft
      centerY = smoothstep(0.76, 1.0, s) * 0.34;
    }
  } else {
    // Yellow Perch: plump high-backed humped panfish profile
    if (s < 0.32) {
      const t = s / 0.32;
      const hump = smoothstep(0.08, 0.32, s);
      topY = 0.09 + Math.pow(t, 0.48) * 0.85 + hump * 0.28;
      botY = -0.1 - Math.pow(t, 0.54) * 0.92;
      halfW = 0.16 + Math.pow(t, 0.48) * 0.96;
      centerY = (1 - t) * -0.06;
    } else {
      const t = (s - 0.32) / 0.68;
      const back = Math.pow(1 - t, 0.62);
      topY = 0.28 + back * 0.94;
      botY = -0.26 - Math.pow(1 - t, 0.64) * 0.78;
      halfW = 0.25 + Math.pow(1 - t, 0.68) * 0.92;
    }
    const belly = Math.exp(-Math.pow((s - 0.4) / 0.2, 2));
    halfW += belly * 0.1;
    botY -= belly * 0.06;
  }

  return {
    topY: Math.max(0.05, topY),
    botY: Math.min(-0.04, botY),
    halfW: Math.max(0.06, halfW),
    centerY,
  };
}

/**
 * Evaluates a point (x, y, z) on the anatomical loft surface for normalized
 * longitudinal coordinate s in [0, 1] and circumferential angle theta in [0, 2*PI]
 * (theta = 0 dorsal +Y, PI/2 right +X, PI belly -Y, 3*PI/2 left -X).
 */
function sampleBodySurfacePoint(
  speciesId: SpeciesId,
  len: number,
  height: number,
  width: number,
  s: number,
  theta: number
): THREE.Vector3 {
  const prof = sampleSpeciesProfile(speciesId, s);
  const sinT = Math.sin(theta);
  const cosT = Math.cos(theta);
  const absTheta = theta <= Math.PI ? theta : Math.PI * 2 - theta; // [0..PI]

  const z = (0.5 - s) * len;
  let rx = sinT * prof.halfW * (width * 0.5);
  let ry = (cosT >= 0 ? cosT * prof.topY : cosT * Math.abs(prof.botY)) * (height * 0.5);

  if (speciesId === 'sturgeon') {
    // True pentagonal armored cross-section with flat benthic belly and 5 raised bony keels
    const torsoBlend = smoothstep(0.08, 0.24, s) * (1 - 0.35 * smoothstep(0.84, 1.0, s));
    const dorsalKeel = Math.exp(-Math.pow(absTheta / 0.22, 2)) * 0.14;
    const upperKeel = Math.exp(-Math.pow((absTheta - 1.18) / 0.26, 2)) * 0.13;
    const lowerKeel = Math.exp(-Math.pow((absTheta - 2.18) / 0.26, 2)) * 0.12;
    const ridgeScale = 1 + (dorsalKeel + upperKeel + lowerKeel) * torsoBlend;

    rx *= ridgeScale;
    ry *= ridgeScale;

    // Flatten the underside aggressively for benthic bottom-hugging silhouette
    if (cosT < 0) {
      const flat = THREE.MathUtils.lerp(1.0, 0.58, smoothstep(0.14, 0.32, s));
      const bellyBand = smoothstep(1.75, 2.5, absTheta);
      ry *= THREE.MathUtils.lerp(1.0, flat, 0.55 + bellyBand * 0.45);
      // Widen lower ventrolateral corners slightly to sell pentagonal cross-section
      rx *= 1 + bellyBand * (1 - smoothstep(2.55, Math.PI, absTheta)) * 0.2 * torsoBlend;
    }
    // Flatten duck/shovel rostrum from top & bottom
    if (s < 0.18) {
      const bill = 1 - smoothstep(0.06, 0.18, s);
      rx *= 1 + bill * 0.18;
      if (cosT < 0) ry *= 1 - bill * 0.35;
    }
  } else {
    // Subtle anatomical lateral sculpting: slightly sharper dorsal ridge, plumper lower flank
    const dorsalTighten = Math.exp(-Math.pow(absTheta / 0.55, 2)) * 0.1;
    rx *= 1 - dorsalTighten;
    if (cosT < 0) {
      rx *= 1 + (1 - Math.abs(cosT)) * 0.05;
    }

    // Flatten pike/muskie duckbill snout dorsoventrally
    if ((speciesId === 'muskie' || speciesId === 'pickerel') && s < 0.2) {
      const snoutFlat = 1 - smoothstep(0.06, 0.2, s);
      rx *= 1 + snoutFlat * 0.16;
      if (cosT > 0) ry *= 1 - snoutFlat * 0.2;
    }
  }

  // Sculpt subtle gill/operculum flare & recessed posterior crease directly into the loft
  const gillS = GILL_CENTER_S[speciesId];
  const flankMask = Math.pow(Math.abs(sinT), 1.35) * smoothstep(0.25, 0.72, absTheta);
  const gillArch = gillS + Math.pow((absTheta - Math.PI * 0.58) / 1.05, 2) * 0.032;
  const distGill = s - gillArch;
  const cheekFlare = Math.exp(-Math.pow((distGill + 0.018) / 0.025, 2)) * 0.085;
  const gillGroove = Math.exp(-Math.pow((distGill - 0.012) / 0.012, 2)) * -0.075;
  rx *= 1 + (cheekFlare + gillGroove) * flankMask;

  // Subtle recessed orbital eye sockets so 3D glass eyes nestle cleanly into the skull
  const eye = EYE_PLACEMENT[speciesId];
  const dsEye = (s - eye.s) / 0.042;
  const dyEye = (ry / Math.max(0.01, height * 0.5) - eye.yFrac) / 0.22;
  const dEyeSq = dsEye * dsEye + dyEye * dyEye;
  if (dEyeSq < 2.5 && Math.abs(sinT) > 0.35) {
    const socketDepth = Math.exp(-dEyeSq * 1.45) * 0.11 * Math.abs(sinT);
    rx *= 1 - socketDepth;
  }

  const y = ry + prof.centerY * (height * 0.5);
  return new THREE.Vector3(rx, y, z);
}

/**
 * Guarantees every vertex normal is finite and unit-length (zero NaNs).
 */
function sanitizeNormals(geo: THREE.BufferGeometry): void {
  const norm = geo.getAttribute('normal') as THREE.BufferAttribute | undefined;
  if (!norm) return;
  for (let i = 0; i < norm.count; i++) {
    const nx = norm.getX(i);
    const ny = norm.getY(i);
    const nz = norm.getZ(i);
    const lenSq = nx * nx + ny * ny + nz * nz;
    if (!Number.isFinite(lenSq) || lenSq < 1e-10) {
      norm.setXYZ(i, 0, 1, 0);
    } else if (Math.abs(lenSq - 1) > 1e-4) {
      const inv = 1 / Math.sqrt(lenSq);
      norm.setXYZ(i, nx * inv, ny * inv, nz * inv);
    }
  }
  norm.needsUpdate = true;
}

/**
 * Smooths vertex normals across the duplicated dorsal UV seam (j = 0 and j = segs)
 * so there is zero visible lighting crease down the fish's back centerline.
 */
function smoothSeamNormals(geo: THREE.BufferGeometry, rings: number, segs: number): void {
  const norm = geo.getAttribute('normal') as THREE.BufferAttribute | undefined;
  if (!norm) return;
  const stride = segs + 1;
  for (let i = 0; i <= rings; i++) {
    const a = i * stride;
    const b = i * stride + segs;
    let nx = norm.getX(a) + norm.getX(b);
    let ny = norm.getY(a) + norm.getY(b);
    let nz = norm.getZ(a) + norm.getZ(b);
    const len = Math.hypot(nx, ny, nz);
    if (Number.isFinite(len) && len > 1e-6) {
      nx /= len;
      ny /= len;
      nz /= len;
      norm.setXYZ(a, nx, ny, nz);
      norm.setXYZ(b, nx, ny, nz);
    }
  }
  norm.needsUpdate = true;
}

/**
 * Evaluates lateral spine S-curve offset at longitudinal position bz.
 * Head/shoulders (s <= 0.20) stay rigid so eyes, jaws, gill plates, and
 * barbels stay locked cleanly to the skull while the torso sweeps smoothly.
 */
function evalSpineFlex(bz: number, bodyLen: number, phase: number, amp: number): number {
  const s = THREE.MathUtils.clamp(0.5 - bz / Math.max(0.2, bodyLen), 0, 1);
  const w = Math.max(0, (s - 0.2) / 0.8);
  const envelope = w * w * 1.35 + w * 0.22;
  return Math.sin(phase - s * 5.2) * amp * envelope;
}

/**
 * Builds the 36 × 22 anatomical lofted fish body BufferGeometry with sealed nose/tail
 * caps and seam-free side UV wrapping (u=0 head, u=1 tail, v=1 dorsal, v=0 belly).
 */
function buildLoftedBodyGeometry(
  speciesId: SpeciesId,
  len: number,
  height: number,
  width: number
): THREE.BufferGeometry {
  const stride = BODY_SEGS + 1;
  const ringVertCount = (BODY_RINGS + 1) * stride;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  for (let i = 0; i <= BODY_RINGS; i++) {
    // Non-linear clustering slightly denser around snout/head and peduncle for crisp close-up contours
    const lin = i / BODY_RINGS;
    const s = 0.004 + (lin - 0.03 * Math.sin(lin * Math.PI * 2)) * 0.992;
    const u = THREE.MathUtils.clamp(0.01 + s * 0.98, 0.01, 0.99);

    for (let j = 0; j <= BODY_SEGS; j++) {
      const theta = (j / BODY_SEGS) * Math.PI * 2;
      const p = sampleBodySurfacePoint(speciesId, len, height, width, s, theta);
      positions.push(p.x, p.y, p.z);

      // Symmetrical dorsal-to-belly UV mapping prevents twisted seam artifacts
      const absTheta = theta <= Math.PI ? theta : Math.PI * 2 - theta;
      const v = THREE.MathUtils.clamp(0.015 + (1 - absTheta / Math.PI) * 0.97, 0.015, 0.985);
      uvs.push(u, v);
    }
  }

  // Outward-facing CCW triangle winding (a, d, b) and (d, c, b)
  for (let i = 0; i < BODY_RINGS; i++) {
    for (let j = 0; j < BODY_SEGS; j++) {
      const a = i * stride + j;
      const b = (i + 1) * stride + j;
      const c = (i + 1) * stride + (j + 1);
      const d = i * stride + (j + 1);
      indices.push(a, d, b);
      indices.push(d, c, b);
    }
  }

  // Watertight nose cap (s = 0, facing +Z)
  const noseProf = sampleSpeciesProfile(speciesId, 0.002);
  const noseCenterIdx = ringVertCount;
  positions.push(0, noseProf.centerY * height * 0.5, len * 0.5);
  uvs.push(0.01, 0.5);
  for (let j = 0; j < BODY_SEGS; j++) {
    const a = j;
    const d = j + 1;
    indices.push(noseCenterIdx, d, a);
  }

  // Watertight caudal peduncle cap (s = 1, facing -Z)
  const tailProf = sampleSpeciesProfile(speciesId, 0.998);
  const tailCenterIdx = ringVertCount + 1;
  positions.push(0, tailProf.centerY * height * 0.5, -len * 0.5);
  uvs.push(0.99, 0.5);
  const lastRow = BODY_RINGS * stride;
  for (let j = 0; j < BODY_SEGS; j++) {
    const b = lastRow + j;
    const c = lastRow + j + 1;
    indices.push(tailCenterIdx, b, c);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  smoothSeamNormals(geo, BODY_RINGS, BODY_SEGS);
  sanitizeNormals(geo);
  return geo;
}

/**
 * Builds a single curved, veined, alpha-cutout dorsal or anal fin BufferGeometry
 * anchored directly along the fish's lofted centerline contour.
 * Local origin sits at the fin's longitudinal center (pivotZ) on Y = 0 so the
 * fin rides flush during spine undulation.
 */
function buildMedianFinGeo(params: {
  speciesId: SpeciesId;
  len: number;
  height: number;
  width: number;
  sStart: number;
  sEnd: number;
  pivotZ: number;
  side: 'dorsal' | 'anal';
  heightFn: (u: number) => number;
  rakeFn: (u: number) => number;
  camberAmp: number;
  spanSegs?: number;
  raySegs?: number;
}): THREE.BufferGeometry {
  const {
    speciesId,
    len,
    height,
    width,
    sStart,
    sEnd,
    pivotZ,
    side,
    heightFn,
    rakeFn,
    camberAmp,
    spanSegs = 14,
    raySegs = 5,
  } = params;

  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  const sign = side === 'dorsal' ? 1 : -1;
  const cols = spanSegs + 1;

  for (let r = 0; r <= raySegs; r++) {
    const t = r / raySegs; // 0 = base inside body, 1 = outer ray tips
    const vTex = 0.08 + t * 0.72; // Stay strictly within fish_fin.png veined ray region
    const fanWidth = 0.28 + Math.sin(t * Math.PI * 0.65) * 0.28; // Widens inside opaque fan

    for (let c = 0; c <= spanSegs; c++) {
      const f = c / spanSegs; // 0 = leading edge, 1 = trailing edge
      const s = THREE.MathUtils.lerp(sStart, sEnd, f);
      const prof = sampleSpeciesProfile(speciesId, s);
      const baseLocalY =
        (prof.centerY + (side === 'dorsal' ? prof.topY - 0.09 : prof.botY + 0.09)) *
        (height * 0.5);
      const baseLocalZ = (0.5 - s) * len - pivotZ;

      const reach = heightFn(f) * height * t;
      const rake = rakeFn(f) * len * t;
      const ripple = Math.sin(f * Math.PI * 3.5) * camberAmp * width * t * t;

      positions.push(ripple, baseLocalY + sign * reach, baseLocalZ - rake);
      const uTex = 0.5 + (f - 0.5) * fanWidth;
      uvs.push(uTex, vTex);
    }
  }

  for (let r = 0; r < raySegs; r++) {
    for (let c = 0; c < spanSegs; c++) {
      const a = r * cols + c;
      const b = a + 1;
      const d = (r + 1) * cols + c;
      const e = d + 1;
      indices.push(a, d, b);
      indices.push(b, d, e);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  sanitizeNormals(geo);
  return geo;
}

/**
 * Builds a gracefully cambered paired paddle/wing fin (pectoral or pelvic)
 * extending outward along +X (mirror via scale.x = -1 or rotation for left side)
 * with fin rays fanning cleanly from base (v = 0.08) to rounded outer edge (v = 0.80).
 */
function buildPairedFinGeo(
  finLen: number,
  finSpan: number,
  sweepBack: number,
  cupCurve: number
): THREE.BufferGeometry {
  const spanSegs = 8;
  const raySegs = 5;
  const cols = spanSegs + 1;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  for (let r = 0; r <= raySegs; r++) {
    const t = r / raySegs;
    const vTex = 0.08 + t * 0.72;
    const uvWidth = 0.3 + Math.sin(t * Math.PI * 0.7) * 0.28;

    for (let c = 0; c <= spanSegs; c++) {
      const f = c / spanSegs; // 0 = leading reinforced edge, 1 = trailing edge
      // Rounded teardrop paddle blade contour
      const lobe = Math.sin(f * Math.PI * 0.88 + 0.14);
      const radialLen = finLen * (0.42 + 0.58 * lobe) * t;
      const zSpread = (0.35 - f) * finSpan * (0.28 + 0.72 * Math.pow(t, 0.72));
      const zSweep = -sweepBack * t * (0.35 + f * 0.85);
      const cupY = -Math.sin(f * Math.PI) * cupCurve * finSpan * t;

      positions.push(radialLen, cupY, zSpread + zSweep);
      uvs.push(0.5 + (f - 0.5) * uvWidth, vTex);
    }
  }

  for (let r = 0; r < raySegs; r++) {
    for (let c = 0; c < spanSegs; c++) {
      const a = r * cols + c;
      const b = a + 1;
      const d = (r + 1) * cols + c;
      const e = d + 1;
      indices.push(a, d, b);
      indices.push(b, d, e);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  sanitizeNormals(geo);
  return geo;
}

/**
 * Builds a custom sculpted forked caudal tail fin (or shark-like heterocercal
 * tail for Shortnose Sturgeon) with radiating veined fin rays mapped along each lobe.
 */
function buildCaudalFinGeo(
  speciesId: SpeciesId,
  len: number,
  height: number,
  tailFork: number
): THREE.BufferGeometry {
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  const isSturgeon = speciesId === 'sturgeon';
  const isEsox = speciesId === 'muskie' || speciesId === 'pickerel';
  const isStriper = speciesId === 'striped-bass';

  const tLen = len * (isSturgeon ? 0.31 : isEsox ? 0.27 : isStriper ? 0.28 : 0.24);
  const tH = height * (isSturgeon ? 0.94 : isEsox ? 0.86 : isStriper ? 0.82 : 0.72);
  const spanSegs = 16;
  const raySegs = 6;
  const cols = spanSegs + 1;

  for (let r = 0; r <= raySegs; r++) {
    const t = r / raySegs; // 0 = caudal peduncle attachment, 1 = outer trailing edge
    const vTex = 0.08 + t * 0.72;
    const uvWidth = 0.28 + Math.sin(t * Math.PI * 0.65) * 0.34;

    for (let c = 0; c <= spanSegs; c++) {
      const f = c / spanSegs; // 0 = bottom lobe tip, 0.5 = fork notch, 1 = top lobe tip
      const signed = f * 2 - 1; // [-1 .. +1]
      const absS = Math.abs(signed);

      let outerY: number;
      let outerZ: number;

      if (isSturgeon) {
        // Classic heterocercal shark-like tail: tall swept upper lobe, compact lower lobe
        if (signed >= 0) {
          outerY = Math.pow(signed, 0.82) * tH * 1.18 + 0.08 * height;
          outerZ = -tLen * (0.34 + Math.pow(signed, 0.92) * 0.86);
        } else {
          const low = -signed;
          outerY = -Math.pow(low, 0.84) * tH * 0.56;
          outerZ = -tLen * (0.34 + Math.pow(low, 1.0) * 0.3);
        }
      } else {
        const lobeRound = isEsox || isStriper ? 0.78 : 0.72;
        const forkDepth = Math.min(0.62, tailFork * (isEsox ? 1.95 : 1.75));
        const lobeShape = Math.pow(absS, lobeRound);
        outerY = Math.sign(signed) * lobeShape * tH;
        // Concave crescent fork indent at center
        const notchFactor = 1 - Math.pow(1 - absS, 1.4) * forkDepth;
        outerZ = -tLen * (0.58 + 0.48 * notchFactor);
        // Slightly fuller upper lobe rounding on smallmouth & perch
        if (!isEsox && !isStriper) {
          outerZ -= Math.sin(absS * Math.PI) * tLen * 0.08;
        }
      }

      const baseHalfY = height * (isSturgeon ? 0.14 : 0.16);
      const y = THREE.MathUtils.lerp(signed * baseHalfY, outerY, t);
      const z = outerZ * t;
      // Subtle living camber flutter across the tail fan
      const x = Math.sin(f * Math.PI * 2.5) * len * 0.012 * t * t;

      positions.push(x, y, z);
      uvs.push(0.5 + (f - 0.5) * uvWidth, vTex);
    }
  }

  for (let r = 0; r < raySegs; r++) {
    for (let c = 0; c < spanSegs; c++) {
      const a = r * cols + c;
      const b = a + 1;
      const d = (r + 1) * cols + c;
      const e = d + 1;
      indices.push(a, d, b);
      indices.push(b, d, e);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  sanitizeNormals(geo);
  return geo;
}

/**
 * Builds all 5 raised rows of sculpted 3D diamond bony scute plates for Shortnose Sturgeon
 * merged into one single BufferGeometry (1 dorsal crest row, 2 upper lateral flank rows,
 * 2 lower ventrolateral edge rows) with per-vertex bone shading colors.
 */
function buildSturgeonScutesGeometry(
  len: number,
  height: number,
  width: number
): { geometry: THREE.BufferGeometry; basePositions: Float32Array } {
  const positions: number[] = [];
  const colors: number[] = [];
  const indices: number[] = [];

  const peakColor = new THREE.Color('#ddd2b0'); // Sun-bleached ivory ridge keel
  const midColor = new THREE.Color('#b4a682');  // Aged bony plate face
  const baseColor = new THREE.Color('#5a513e'); // Recessed armored skirt blending into skin

  const rows: Array<{
    theta: number;
    sStart: number;
    sEnd: number;
    count: number;
    sizeScale: number;
    heightScale: number;
  }> = [
    // Dorsal crest armor row (largest bold hooked plates)
    { theta: 0, sStart: 0.24, sEnd: 0.78, count: 11, sizeScale: 1.18, heightScale: 1.25 },
    // Left & right upper lateral flank keel rows
    { theta: 1.18, sStart: 0.26, sEnd: 0.84, count: 14, sizeScale: 0.92, heightScale: 0.95 },
    { theta: Math.PI * 2 - 1.18, sStart: 0.26, sEnd: 0.84, count: 14, sizeScale: 0.92, heightScale: 0.95 },
    // Left & right lower ventrolateral edge rows
    { theta: 2.18, sStart: 0.3, sEnd: 0.76, count: 10, sizeScale: 0.72, heightScale: 0.76 },
    { theta: Math.PI * 2 - 2.18, sStart: 0.3, sEnd: 0.76, count: 10, sizeScale: 0.72, heightScale: 0.76 },
  ];

  const tangentZ = new THREE.Vector3();
  const tangentTheta = new THREE.Vector3();
  const normal = new THREE.Vector3();
  const right = new THREE.Vector3();
  const forward = new THREE.Vector3();
  const tmp = new THREE.Vector3();

  for (const row of rows) {
    for (let k = 0; k < row.count; k++) {
      const f = row.count > 1 ? k / (row.count - 1) : 0.5;
      const s = THREE.MathUtils.lerp(row.sStart, row.sEnd, f);
      const scaleFade = 0.68 + 0.38 * Math.sin(f * Math.PI);

      const p = sampleBodySurfacePoint('sturgeon', len, height, width, s, row.theta);
      const pBack = sampleBodySurfacePoint('sturgeon', len, height, width, Math.min(0.99, s + 0.012), row.theta);
      const pSide = sampleBodySurfacePoint('sturgeon', len, height, width, s, row.theta + 0.08);

      tangentZ.subVectors(p, pBack).normalize(); // Forward (+Z)
      tangentTheta.subVectors(pSide, p).normalize();
      normal.crossVectors(tangentZ, tangentTheta).normalize();
      if (!Number.isFinite(normal.lengthSq()) || normal.lengthSq() < 0.01) {
        normal.set(Math.sin(row.theta), Math.cos(row.theta), 0).normalize();
      }
      right.crossVectors(normal, tangentZ).normalize();
      forward.copy(tangentZ);

      const plateLen = len * 0.036 * row.sizeScale * scaleFade;
      const plateWid = width * 0.16 * row.sizeScale * scaleFade;
      const plateH = height * 0.105 * row.heightScale * scaleFade;

      // Embed base slightly inside skin surface so zero floating gaps appear at close range
      const embed = -plateH * 0.28;
      const vBase = positions.length / 3;

      const addVert = (
        fw: number,
        rt: number,
        up: number,
        col: THREE.Color
      ): void => {
        tmp
          .copy(p)
          .addScaledVector(forward, fw)
          .addScaledVector(right, rt)
          .addScaledVector(normal, up + embed);
        positions.push(tmp.x, tmp.y, tmp.z);
        colors.push(col.r, col.g, col.b);
      };

      // 6-vertex sculpted diamond armor plate with backward-swept dorsal hook keel
      addVert(plateLen * 0.85, 0, plateH * 0.04, baseColor);               // 0: front diamond tip
      addVert(plateLen * 0.08, plateWid * 0.72, plateH * 0.16, midColor);  // 1: right wing
      addVert(-plateLen * 0.92, 0, plateH * 0.04, baseColor);              // 2: rear diamond tip
      addVert(plateLen * 0.08, -plateWid * 0.72, plateH * 0.16, midColor); // 3: left wing
      addVert(-plateLen * 0.24, 0, plateH * 1.15, peakColor);              // 4: raised hooked crest apex
      addVert(plateLen * 0.36, 0, plateH * 0.62, peakColor);               // 5: forward keel spine

      // Crisp outward-facing facets around the sculpted diamond plate
      indices.push(vBase + 0, vBase + 1, vBase + 5);
      indices.push(vBase + 5, vBase + 1, vBase + 4);
      indices.push(vBase + 4, vBase + 1, vBase + 2);
      indices.push(vBase + 0, vBase + 5, vBase + 3);
      indices.push(vBase + 5, vBase + 4, vBase + 3);
      indices.push(vBase + 4, vBase + 2, vBase + 3);
    }
  }

  const geometry = new THREE.BufferGeometry();
  const posAttr = new THREE.Float32BufferAttribute(positions, 3);
  geometry.setAttribute('position', posAttr);
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  sanitizeNormals(geometry);

  const basePositions = new Float32Array((posAttr.array as Float32Array).length);
  basePositions.set(posAttr.array as Float32Array);
  return { geometry, basePositions };
}

/**
 * Builds a subtle curved 3D operculum (gill plate) rim hugging each flank
 * plus a darker posterior gill-slit accent for close-up anatomical realism.
 */
function buildOperculumGroup(
  speciesId: SpeciesId,
  len: number,
  height: number,
  width: number,
  skinMat: THREE.Material,
  slitMat: THREE.Material
): THREE.Group {
  const group = new THREE.Group();
  const gillS = GILL_CENTER_S[speciesId];
  const segs = 10;

  for (const side of [-1, 1]) {
    const rimPoints: THREE.Vector3[] = [];
    const slitPoints: THREE.Vector3[] = [];

    for (let i = 0; i <= segs; i++) {
      const f = i / segs;
      const absTheta = THREE.MathUtils.lerp(0.68, 2.55, f);
      const theta = side === 1 ? absTheta : Math.PI * 2 - absTheta;
      const archS = gillS + Math.pow((absTheta - Math.PI * 0.56) / 1.05, 2) * 0.036;

      const pRim = sampleBodySurfacePoint(speciesId, len, height, width, archS - 0.008, theta);
      pRim.x += side * width * 0.015;
      rimPoints.push(pRim);

      const pSlit = sampleBodySurfacePoint(speciesId, len, height, width, archS + 0.006, theta);
      pSlit.x -= side * width * 0.004;
      slitPoints.push(pSlit);
    }

    const rimCurve = new THREE.CatmullRomCurve3(rimPoints);
    const rimGeo = new THREE.TubeGeometry(rimCurve, 12, Math.max(0.003, width * 0.03), 5, false);
    const rimMesh = new THREE.Mesh(rimGeo, skinMat);
    group.add(rimMesh);

    const slitCurve = new THREE.CatmullRomCurve3(slitPoints);
    const slitGeo = new THREE.TubeGeometry(slitCurve, 12, Math.max(0.0022, width * 0.018), 4, false);
    const slitMesh = new THREE.Mesh(slitGeo, slitMat);
    group.add(slitMesh);
  }

  return group;
}

/**
 * Builds an articulated lower jaw + dark recessed oral cavity so fish open
 * and flare their mouth realistically during follow, strike, and fight states.
 */
function buildArticulatedJaw(
  speciesId: SpeciesId,
  len: number,
  height: number,
  width: number,
  jawMat: THREE.Material,
  mouthDarkMat: THREE.Material
): { jawPivot: THREE.Group; jawBaseRotX: number; jawMaxAngle: number } {
  const isEsox = speciesId === 'muskie' || speciesId === 'pickerel';
  const isSturgeon = speciesId === 'sturgeon';

  const hingeS = isEsox ? 0.175 : isSturgeon ? 0.155 : 0.132;
  const hingeProf = sampleSpeciesProfile(speciesId, hingeS);
  const hingeZ = (0.5 - hingeS) * len;
  const hingeY = (hingeProf.centerY + hingeProf.botY * 0.56) * (height * 0.5);

  const jawPivot = new THREE.Group();
  jawPivot.position.set(0, hingeY, hingeZ);

  const jawLen = len * (isEsox ? 0.165 : isSturgeon ? 0.068 : 0.118);
  const jawW = width * (isEsox ? 0.42 : isSturgeon ? 0.36 : 0.42);
  const jawThick = height * (isEsox ? 0.095 : isSturgeon ? 0.08 : 0.12);

  // Curved lower mandible shell tapering cleanly forward to chin tip
  const jawGeo = new THREE.SphereGeometry(0.5, 12, 8, 0, Math.PI * 2, Math.PI * 0.45, Math.PI * 0.55);
  const pos = jawGeo.getAttribute('position') as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const f = THREE.MathUtils.clamp(z + 0.5, 0, 1); // 0 = hinge, 1 = snout tip
    const taperW = isEsox ? 0.55 + (1 - f) * 0.45 : 0.48 + (1 - f) * 0.52;
    pos.setXYZ(i, x * jawW * 1.9 * taperW, y * jawThick * 1.6, f * jawLen);
  }
  jawGeo.computeVertexNormals();
  sanitizeNormals(jawGeo);

  const jawMesh = new THREE.Mesh(jawGeo, jawMat);
  jawMesh.position.set(0, 0, -jawLen * 0.08);
  jawPivot.add(jawMesh);

  // Recessed dark interior mouth cavity backing
  const cavityGeo = new THREE.SphereGeometry(0.45, 10, 8);
  cavityGeo.scale(jawW * 1.45, jawThick * 1.15, jawLen * 0.72);
  const cavity = new THREE.Mesh(cavityGeo, mouthDarkMat);
  cavity.position.set(0, jawThick * 0.25, jawLen * 0.38);
  jawPivot.add(cavity);

  // Subtle pearly needle teeth along Esox lower jaw rim for terrifying close-ups
  if (isEsox) {
    const toothMat = new THREE.MeshStandardMaterial({
      color: '#ece7d5',
      roughness: 0.22,
      metalness: 0.05,
    });
    const toothGeo = new THREE.ConeGeometry(Math.max(0.0018, width * 0.013), height * 0.055, 5);
    for (const side of [-1, 1]) {
      for (let t = 0; t < 4; t++) {
        const f = 0.28 + t * 0.19;
        const tooth = new THREE.Mesh(toothGeo, toothMat);
        tooth.position.set(
          side * jawW * (0.48 - f * 0.18),
          jawThick * 0.18,
          f * jawLen * 0.88
        );
        tooth.rotation.z = side * -0.14;
        tooth.rotation.x = -0.1;
        jawPivot.add(tooth);
      }
    }
  }

  const jawBaseRotX = isSturgeon ? 0.06 : 0.02;
  const jawMaxAngle = isEsox ? 0.68 : isSturgeon ? 0.28 : 0.56;
  jawPivot.rotation.x = jawBaseRotX;

  return { jawPivot, jawBaseRotX, jawMaxAngle };
}

/**
 * Manages 16 photorealistic, anatomically lofted 3D fish patrolling the
 * Fredericton river spot, reacting to Angus's lure presentation underwater with
 * authentic follow -> strike -> fight -> breach AI behaviors.
 */
export class FishSystem {
  public readonly group = new THREE.Group();
  private fishes: ActiveFish[] = [];
  private rigs = new Map<string, FishRig>();
  private spot: SpotConfig;
  private fishCounter = 0;
  private tempVec = new THREE.Vector3();

  constructor(scene: THREE.Scene, spot: SpotConfig) {
    this.spot = spot;
    scene.add(this.group);
    this.populateSpot(spot);
  }

  private pickSpeciesWeighted(spot: SpotConfig): SpeciesId {
    const entries = Object.entries(spot.speciesWeights) as [SpeciesId, number][];
    const total = entries.reduce((sum, [, w]) => sum + w, 0);
    let r = Math.random() * total;
    for (const [id, w] of entries) {
      r -= w;
      if (r <= 0) return id;
    }
    return 'smallmouth';
  }

  private buildFishMesh(speciesId: SpeciesId, bodyLen: number, girthScale: number): {
    root: THREE.Group;
    bodyMesh: THREE.Mesh;
    basePositions: Float32Array;
    tailGroup: THREE.Group;
    rig: FishRig;
  } {
    const spec = SPECIES[speciesId];
    const tuning = SKIN_TUNING[speciesId];
    const { heightRatio, widthRatio, tailFork } = spec.bodyAspect;
    const len = bodyLen;
    const height = len * heightRatio * girthScale;
    const width = len * widthRatio * girthScale;

    const root = new THREE.Group();
    const { map, normalMap } = getFishPBR(speciesId);
    const bodyMat = new THREE.MeshPhysicalMaterial({
      map,
      normalMap,
      normalScale: new THREE.Vector2(tuning.normalScale, tuning.normalScale),
      roughness: tuning.roughness,
      metalness: tuning.metalness,
      clearcoat: tuning.clearcoat,
      clearcoatRoughness: tuning.clearcoatRoughness,
      envMapIntensity: tuning.envMapIntensity,
    });

    // 1. Anatomical 36 × 22 lofted 3D fish body oriented along Z (+Z = nose, -Z = tail peduncle)
    const bodyGeo = buildLoftedBodyGeometry(speciesId, len, height, width);
    const pos = bodyGeo.getAttribute('position') as THREE.BufferAttribute;
    const basePositions = new Float32Array((pos.array as Float32Array).length);
    basePositions.set(pos.array as Float32Array);

    const bodyMesh = new THREE.Mesh(bodyGeo, bodyMat);
    bodyMesh.castShadow = false;
    root.add(bodyMesh);

    // 2. Sculpted operculum (gill cover) rim & dark recessed gill slit on each flank
    const gillSlitMat = new THREE.MeshStandardMaterial({
      color: '#191814',
      roughness: 0.88,
      metalness: 0.05,
    });
    const operculum = buildOperculumGroup(speciesId, len, height, width, bodyMat, gillSlitMat);
    root.add(operculum);

    // 3. Articulated strike lower jaw + dark recessed oral cavity
    const jawTint = new THREE.Color(spec.palette.belly).lerp(new THREE.Color(spec.palette.flank), 0.35);
    const jawMat = new THREE.MeshPhysicalMaterial({
      color: jawTint,
      normalMap,
      normalScale: new THREE.Vector2(0.45, 0.45),
      roughness: tuning.roughness + 0.05,
      metalness: tuning.metalness * 0.65,
      clearcoat: 0.88,
      clearcoatRoughness: 0.16,
    });
    const mouthDarkMat = new THREE.MeshStandardMaterial({
      color: '#211314',
      roughness: 0.94,
      metalness: 0.02,
    });
    const { jawPivot, jawBaseRotX, jawMaxAngle } = buildArticulatedJaw(
      speciesId,
      len,
      height,
      width,
      jawMat,
      mouthDarkMat
    );
    root.add(jawPivot);

    // 4. Glossy layered 3D glass cornea/iris eyes nestled in recessed orbital sockets
    const eyePlacement = EYE_PLACEMENT[speciesId];
    const eyeR = Math.max(0.012, height * eyePlacement.radiusFrac);
    const eyeSurfaceY =
      (sampleSpeciesProfile(speciesId, eyePlacement.s).centerY + eyePlacement.yFrac) * (height * 0.5);
    const eyeZ = (0.5 - eyePlacement.s) * len;
    const eyeSinT = Math.sqrt(Math.max(0.08, 1 - eyePlacement.yFrac * eyePlacement.yFrac));
    const eyeTheta = Math.acos(THREE.MathUtils.clamp(eyePlacement.yFrac, -0.9, 0.9));
    const eyeRefSurface = sampleBodySurfacePoint(speciesId, len, height, width, eyePlacement.s, eyeTheta);
    const eyeXAbs = Math.max(width * 0.24, Math.abs(eyeRefSurface.x) - eyeR * (0.28 - eyeSinT * 0.08));

    const socketMat = new THREE.MeshStandardMaterial({ color: '#1b1a14', roughness: 0.72 });
    const irisMat = new THREE.MeshPhysicalMaterial({
      color: spec.palette.eye,
      roughness: 0.22,
      metalness: 0.18,
      clearcoat: 0.8,
      clearcoatRoughness: 0.12,
    });
    const pupilMat = new THREE.MeshStandardMaterial({
      color: spec.palette.iris,
      roughness: 0.08,
      metalness: 0.1,
    });
    const corneaMat = new THREE.MeshPhysicalMaterial({
      color: '#ffffff',
      transparent: true,
      opacity: 0.26,
      depthWrite: false,
      roughness: 0.04,
      metalness: 0.0,
      clearcoat: 1.0,
      clearcoatRoughness: 0.02,
      reflectivity: 1.0,
    });

    const eyeCupGeo = new THREE.TorusGeometry(eyeR * 0.96, eyeR * 0.16, 6, 16);
    const eyeGlobeGeo = new THREE.SphereGeometry(eyeR, 14, 10);
    const pupilGeo = new THREE.SphereGeometry(eyeR * 0.56, 10, 8);
    const corneaGeo = new THREE.SphereGeometry(eyeR * 1.12, 14, 10);

    for (const side of [-1, 1]) {
      const eyeGroup = new THREE.Group();
      eyeGroup.position.set(side * eyeXAbs, eyeSurfaceY, eyeZ);
      eyeGroup.rotation.y = side * eyePlacement.forwardTilt;

      const cup = new THREE.Mesh(eyeCupGeo, socketMat);
      cup.rotation.y = Math.PI / 2;
      cup.position.x = -side * eyeR * 0.12;
      eyeGroup.add(cup);

      const iris = new THREE.Mesh(eyeGlobeGeo, irisMat);
      eyeGroup.add(iris);

      const pupil = new THREE.Mesh(pupilGeo, pupilMat);
      pupil.scale.set(0.65, 1, 1);
      pupil.position.set(side * eyeR * 0.62, 0, eyeR * 0.1);
      eyeGroup.add(pupil);

      const cornea = new THREE.Mesh(corneaGeo, corneaMat);
      cornea.position.set(side * eyeR * 0.12, 0, 0);
      eyeGroup.add(cornea);

      root.add(eyeGroup);
    }

    // 5. Species-accurate alpha-cutout veined rayed fins (fish_fin.png)
    const finTex = getFishFinCutout();
    const finColor = new THREE.Color(spec.palette.fin).lerp(
      new THREE.Color('#ffffff'),
      tuning.finTintMixWhite
    );
    const finMat = new THREE.MeshPhysicalMaterial({
      map: finTex,
      color: finColor,
      alphaTest: 0.32,
      transparent: false,
      side: THREE.DoubleSide,
      depthWrite: true,
      roughness: 0.34,
      metalness: 0.08,
      clearcoat: 0.68,
      clearcoatRoughness: 0.2,
    });

    const spineFins: SpineFinRef[] = [];
    const addMedianFin = (cfg: Omit<Parameters<typeof buildMedianFinGeo>[0], 'speciesId' | 'len' | 'height' | 'width' | 'pivotZ'>): void => {
      const midS = (cfg.sStart + cfg.sEnd) * 0.5;
      const pivotZ = (0.5 - midS) * len;
      const finGeo = buildMedianFinGeo({
        ...cfg,
        speciesId,
        len,
        height,
        width,
        pivotZ,
      });
      const finMesh = new THREE.Mesh(finGeo, finMat);
      const pivot = new THREE.Group();
      pivot.position.set(0, 0, pivotZ);
      pivot.add(finMesh);
      root.add(pivot);
      spineFins.push({ group: pivot, baseZ: pivotZ });
    };

    if (speciesId === 'smallmouth') {
      // Continuous notched spiny + soft dorsal fin
      addMedianFin({
        sStart: 0.31,
        sEnd: 0.76,
        side: 'dorsal',
        heightFn: (u) => {
          if (u < 0.54) {
            return 0.22 + Math.sin((u / 0.54) * Math.PI) * 0.32;
          }
          const t = (u - 0.54) / 0.46;
          return 0.2 + Math.sin(t * Math.PI) * 0.44;
        },
        rakeFn: (u) => 0.03 + u * 0.08,
        camberAmp: 0.08,
        spanSegs: 16,
      });
      addMedianFin({
        sStart: 0.62,
        sEnd: 0.78,
        side: 'anal',
        heightFn: (u) => 0.14 + Math.sin(u * Math.PI) * 0.32,
        rakeFn: (u) => 0.03 + u * 0.06,
        camberAmp: 0.06,
      });
    } else if (speciesId === 'striped-bass') {
      // TWO distinctly separated dorsal fins (sharp spiny front + swept soft rear)
      addMedianFin({
        sStart: 0.31,
        sEnd: 0.48,
        side: 'dorsal',
        heightFn: (u) => 0.1 + Math.pow(Math.sin(u * Math.PI * 0.92 + 0.08), 0.75) * 0.52 * (1 - u * 0.35),
        rakeFn: (u) => 0.04 + u * 0.09,
        camberAmp: 0.07,
      });
      addMedianFin({
        sStart: 0.54,
        sEnd: 0.73,
        side: 'dorsal',
        heightFn: (u) => 0.08 + Math.sin(u * Math.PI) * 0.44 * (1 - u * 0.28),
        rakeFn: (u) => 0.03 + u * 0.08,
        camberAmp: 0.06,
      });
      addMedianFin({
        sStart: 0.6,
        sEnd: 0.75,
        side: 'anal',
        heightFn: (u) => 0.1 + Math.sin(u * Math.PI) * 0.32 * (1 - u * 0.25),
        rakeFn: (u) => 0.03 + u * 0.06,
        camberAmp: 0.05,
      });
    } else if (speciesId === 'perch') {
      // TWO distinctly separated dorsal fins atop high-backed humped panfish silhouette
      addMedianFin({
        sStart: 0.27,
        sEnd: 0.48,
        side: 'dorsal',
        heightFn: (u) => 0.16 + Math.sin(u * Math.PI) * 0.46,
        rakeFn: (u) => 0.02 + u * 0.05,
        camberAmp: 0.07,
      });
      addMedianFin({
        sStart: 0.54,
        sEnd: 0.71,
        side: 'dorsal',
        heightFn: (u) => 0.12 + Math.sin(u * Math.PI) * 0.38,
        rakeFn: (u) => 0.02 + u * 0.05,
        camberAmp: 0.06,
      });
      addMedianFin({
        sStart: 0.6,
        sEnd: 0.75,
        side: 'anal',
        heightFn: (u) => 0.12 + Math.sin(u * Math.PI) * 0.35,
        rakeFn: (u) => 0.02 + u * 0.05,
        camberAmp: 0.05,
      });
    } else if (speciesId === 'muskie' || speciesId === 'pickerel') {
      // Rear-set Esox dorsal & anal fins clustered right near the caudal peduncle
      addMedianFin({
        sStart: 0.71,
        sEnd: 0.87,
        side: 'dorsal',
        heightFn: (u) => 0.12 + Math.sin(u * Math.PI * 0.96) * 0.66,
        rakeFn: (u) => 0.05 + u * 0.07,
        camberAmp: 0.08,
      });
      addMedianFin({
        sStart: 0.73,
        sEnd: 0.88,
        side: 'anal',
        heightFn: (u) => 0.1 + Math.sin(u * Math.PI * 0.96) * 0.58,
        rakeFn: (u) => 0.05 + u * 0.07,
        camberAmp: 0.08,
      });
    } else {
      // Shortnose Sturgeon: single rear-set falcate dorsal & compact anal fin
      addMedianFin({
        sStart: 0.7,
        sEnd: 0.83,
        side: 'dorsal',
        heightFn: (u) => 0.1 + Math.pow(Math.sin(Math.min(1, u * 1.15) * Math.PI * 0.88), 0.75) * 0.78 * (1 - u * 0.42),
        rakeFn: (u) => 0.05 + u * 0.09,
        camberAmp: 0.07,
      });
      addMedianFin({
        sStart: 0.76,
        sEnd: 0.86,
        side: 'anal',
        heightFn: (u) => 0.08 + Math.sin(u * Math.PI) * 0.48 * (1 - u * 0.3),
        rakeFn: (u) => 0.04 + u * 0.06,
        camberAmp: 0.05,
      });
    }

    // 6. Paired fluttering pectoral fins (wide sweeping horizontal foils on sturgeon!)
    const isSturgeon = speciesId === 'sturgeon';
    const isEsox = speciesId === 'muskie' || speciesId === 'pickerel';
    const pecS = isSturgeon ? 0.27 : isEsox ? 0.31 : 0.295;
    const pecProf = sampleSpeciesProfile(speciesId, pecS);
    const pecLen = isSturgeon ? len * 0.175 : len * 0.165;
    const pecSpan = isSturgeon ? height * 0.78 : height * 0.46;
    const pecGeo = buildPairedFinGeo(pecLen, pecSpan, isSturgeon ? len * 0.1 : len * 0.06, isSturgeon ? 0.16 : 0.22);

    const pectorals: PectoralFinRef[] = [];
    for (const side of [-1, 1]) {
      const pecGroup = new THREE.Group();
      const mountY = (pecProf.centerY + pecProf.botY * (isSturgeon ? 0.74 : 0.44)) * (height * 0.5);
      const mountX = side * pecProf.halfW * width * (isSturgeon ? 0.42 : 0.43);
      const mountZ = (0.5 - pecS) * len;
      pecGroup.position.set(mountX, mountY, mountZ);

      const pecMesh = new THREE.Mesh(pecGeo, finMat);
      if (side === -1) pecMesh.scale.x = -1;
      pecGroup.add(pecMesh);

      const baseRotX = isSturgeon ? 0.08 : 0.14;
      const baseRotY = side * (isSturgeon ? 0.42 : 0.62);
      const baseRotZ = side * (isSturgeon ? -0.1 : -0.46);
      pecGroup.rotation.set(baseRotX, baseRotY, baseRotZ);
      root.add(pecGroup);
      pectorals.push({ group: pecGroup, side, baseRotX, baseRotY, baseRotZ });
    }

    // 7. Paired pelvic fins (set mid-belly, shifted rearward on Esox & Sturgeon)
    const pelvS = isEsox ? 0.54 : isSturgeon ? 0.56 : 0.36;
    const pelvProf = sampleSpeciesProfile(speciesId, pelvS);
    const pelvGeo = buildPairedFinGeo(len * 0.115, height * 0.36, len * 0.055, 0.15);
    const pelvics: PelvicFinRef[] = [];
    for (const side of [-1, 1]) {
      const pelvGroup = new THREE.Group();
      const mountY = (pelvProf.centerY + pelvProf.botY * 0.85) * (height * 0.5);
      const mountX = side * pelvProf.halfW * width * 0.24;
      const mountZ = (0.5 - pelvS) * len;
      pelvGroup.position.set(mountX, mountY, mountZ);

      const pelvMesh = new THREE.Mesh(pelvGeo, finMat);
      if (side === -1) pelvMesh.scale.x = -1;
      pelvGroup.add(pelvMesh);

      const baseRotX = 0.24;
      const baseRotZ = side * (isSturgeon ? -0.18 : -0.78);
      pelvGroup.rotation.set(baseRotX, side * 0.48, baseRotZ);
      root.add(pelvGroup);
      pelvics.push({ group: pelvGroup, side, baseRotX, baseRotZ });
    }

    // 8. Species-accurate caudal tail fin pivot (heterocercal shark-like tail on sturgeon!)
    const tailProf = sampleSpeciesProfile(speciesId, 0.99);
    const tailBaseY = tailProf.centerY * (height * 0.5);
    const tailBaseZ = -len * 0.48;
    const tailGroup = new THREE.Group();
    tailGroup.position.set(0, tailBaseY, tailBaseZ);

    const tailGeo = buildCaudalFinGeo(speciesId, len, height, tailFork);
    const tailMesh = new THREE.Mesh(tailGeo, finMat);
    tailGroup.add(tailMesh);
    root.add(tailGroup);

    // 9. Sturgeon-exclusive 5 rows of sculpted 3D diamond bony scutes + 4 animated barbels
    let scuteMesh: THREE.Mesh | null = null;
    let scuteBasePositions: Float32Array | null = null;
    const barbels: BarbelsRef[] = [];

    if (isSturgeon) {
      const scuteData = buildSturgeonScutesGeometry(len, height, width);
      const scuteMat = new THREE.MeshPhysicalMaterial({
        vertexColors: true,
        roughness: 0.42,
        metalness: 0.08,
        clearcoat: 0.78,
        clearcoatRoughness: 0.22,
      });
      scuteMesh = new THREE.Mesh(scuteData.geometry, scuteMat);
      scuteBasePositions = scuteData.basePositions;
      root.add(scuteMesh);

      // 4 animated dangling sensory barbels under the shovel rostrum
      const barbelMat = new THREE.MeshPhysicalMaterial({
        color: '#9b8d6a',
        roughness: 0.58,
        clearcoat: 0.5,
      });
      const barbelXFracs = [-0.28, -0.095, 0.095, 0.28];
      const barbelS = 0.115;
      const barbelProf = sampleSpeciesProfile('sturgeon', barbelS);
      const barbelBaseY = (barbelProf.centerY + barbelProf.botY * 0.62) * (height * 0.5);
      const barbelBaseZ = (0.5 - barbelS) * len;

      barbelXFracs.forEach((bx, idx) => {
        const outerBoost = Math.abs(bx) > 0.2 ? 1.18 : 0.92;
        const bLen = height * 0.44 * outerBoost;
        const curve = new THREE.CatmullRomCurve3([
          new THREE.Vector3(0, 0, 0),
          new THREE.Vector3(bx * width * 0.08, -bLen * 0.48, -bLen * 0.14),
          new THREE.Vector3(bx * width * 0.15, -bLen * 0.95, -bLen * 0.36),
        ]);
        const bGeo = new THREE.TubeGeometry(curve, 7, Math.max(0.0022, width * 0.016), 5, false);
        const bGroup = new THREE.Group();
        bGroup.position.set(bx * width, barbelBaseY, barbelBaseZ);
        bGroup.add(new THREE.Mesh(bGeo, barbelMat));
        const baseRotX = 0.2;
        const baseRotZ = bx * 0.28;
        bGroup.rotation.set(baseRotX, 0, baseRotZ);
        root.add(bGroup);
        barbels.push({
          group: bGroup,
          baseRotX,
          baseRotZ,
          phaseOffset: idx * 0.65,
        });
      });
    }

    const rig: FishRig = {
      bodyLen: len,
      jawPivot,
      jawBaseRotX,
      jawOpen: 0,
      jawMaxAngle,
      pectorals,
      pelvics,
      spineFins,
      barbels,
      scuteMesh,
      scuteBasePositions,
      tailBaseZ,
      tailBaseY,
      headCounterYaw: 0,
    };

    return { root, bodyMesh, basePositions, tailGroup, rig };
  }

  private disposeFish(fish: ActiveFish): void {
    this.group.remove(fish.mesh);
    this.rigs.delete(fish.id);

    const geometries = new Set<THREE.BufferGeometry>();
    const materials = new Set<THREE.Material>();

    fish.mesh.traverse((obj) => {
      if (obj instanceof THREE.Mesh) {
        geometries.add(obj.geometry);
        if (Array.isArray(obj.material)) {
          for (const m of obj.material) materials.add(m);
        } else {
          materials.add(obj.material);
        }
      }
    });

    for (const geo of geometries) geo.dispose();
    for (const mat of materials) mat.dispose();
  }

  public populateSpot(spot: SpotConfig): void {
    this.spot = spot;
    for (const f of this.fishes) {
      this.disposeFish(f);
    }
    this.fishes = [];

    const count = 16;
    for (let i = 0; i < count; i++) {
      // Guarantee at least one of each Triple Crown species at Walking Bridge so players can spot them
      let speciesId: SpeciesId;
      if (spot.id === 'walking-bridge' && i < 3) {
        speciesId = (['muskie', 'striped-bass', 'sturgeon'] as SpeciesId[])[i];
      } else {
        speciesId = this.pickSpeciesWeighted(spot);
      }
      this.fishes.push(this.spawnFish(speciesId, i));
    }
  }

  private spawnFish(speciesId: SpeciesId, slotIndex: number): ActiveFish {
    const spec = SPECIES[speciesId];
    const allo = WEIGHT_ALLOMETRY[speciesId];
    // Realistic distribution: healthy slot-size fish common, true trophies excitingly rarer
    const sizeRoll = Math.pow(Math.random(), 1.18);
    const conditionFactor = 0.92 + Math.random() * 0.18;
    const lengthIn = Number(
      (spec.minLengthIn + sizeRoll * (spec.maxLengthIn - spec.minLengthIn)).toFixed(1)
    );
    const rawWeight = (Math.pow(lengthIn, allo.exp) / allo.div) * conditionFactor;
    const weightLb = Number(
      THREE.MathUtils.clamp(rawWeight, spec.minWeightLb, spec.maxWeightLb).toFixed(1)
    );

    // Single consistent physical scale across all species (1.25x hero readability vs. lures & river)
    const totalLengthM = lengthIn * 0.0254 * 1.25;
    const bodyLen = totalLengthM / (1 + allo.tailFrac);
    const girthScale = conditionFactor * (0.94 + sizeRoll * 0.16);

    const { root, bodyMesh, basePositions, tailGroup, rig } = this.buildFishMesh(
      speciesId,
      bodyLen,
      girthScale
    );

    // Spread patrolling fish across the castable river arc in front of the boat
    const spreadX = (Math.random() - 0.5) * 32;
    const spreadZ = 9 + ((slotIndex % 6) * 5.2) + Math.random() * 6;
    const bottomY = getRiverbedHeight(spreadX, spreadZ, this.spot.id);
    const waterDepth = Math.max(2.0, -bottomY);

    let targetDepthM = THREE.MathUtils.clamp(
      spec.depthBandM[0] + Math.random() * (spec.depthBandM[1] - spec.depthBandM[0]),
      0.85,
      Math.max(1.1, waterDepth - 0.55)
    );
    if (speciesId === 'sturgeon') {
      targetDepthM = Math.max(1.4, waterDepth - 0.55 - Math.random() * 0.65);
    }

    const pos = new THREE.Vector3(spreadX, -targetDepthM, spreadZ);
    root.position.copy(pos);
    this.group.add(root);

    const id = `fish-${++this.fishCounter}`;
    this.rigs.set(id, rig);

    const maxStamina = spec.staminaBase * (0.85 + sizeRoll * 0.5);
    return {
      id,
      speciesId,
      weightLb,
      lengthIn,
      mesh: root,
      bodyMesh,
      basePositions,
      tailGroup,
      position: pos,
      velocity: new THREE.Vector3(),
      headingYaw: Math.random() * Math.PI * 2,
      swimPhase: Math.random() * Math.PI * 2,
      state: 'patrol',
      stateTimer: 0,
      patrolCenter: new THREE.Vector3(spreadX, -targetDepthM, spreadZ),
      patrolRadius: 6 + Math.random() * 7,
      targetDepthM,
      interest: 0,
      stamina: maxStamina,
      maxStamina,
      breaching: false,
      breachVy: 0,
      runDir: Math.random() > 0.5 ? 1 : -1,
      bodyLen,
      fightPhase: 'power-run',
      fightPhaseTimer: 0,
      fightPhaseDuration: 2.2,
      breachCooldown: 1.5,
      breachCount: 0,
      tailWalkPending: false,
    };
  }

  public initFishFight(fish: ActiveFish): void {
    fish.fightPhase = 'power-run';
    fish.fightPhaseTimer = 0;
    fish.fightPhaseDuration = 1.6 + Math.random() * 0.9;
    fish.breachCooldown = 1.35 + Math.random() * 1.15;
    fish.breachCount = 0;
    fish.tailWalkPending = false;
    fish.breaching = false;
    fish.breachVy = 0;
  }

  public respawnFish(fish: ActiveFish): void {
    this.disposeFish(fish);
    const idx = this.fishes.indexOf(fish);
    if (idx >= 0) {
      this.fishes[idx] = this.spawnFish(this.pickSpeciesWeighted(this.spot), idx);
    }
  }

  public resetNonFightFish(): void {
    for (const f of this.fishes) {
      if (f.state === 'curious' || f.state === 'follow' || f.state === 'strike') {
        f.state = 'patrol';
        f.interest = 0;
        f.stateTimer = 0;
      }
    }
  }

  private animateBodyUndulation(fish: ActiveFish, speed: number, thrash: number): void {
    const rig = this.rigs.get(fish.id);
    const bodyLen = rig ? rig.bodyLen : SPECIES[fish.speciesId].bodyAspect.lengthScale;
    const pos = fish.bodyMesh.geometry.getAttribute('position') as THREE.BufferAttribute;
    const base = fish.basePositions;
    const amp = (0.032 + speed * 0.02 + thrash * 0.072) * Math.max(0.55, bodyLen);
    const phase = fish.swimPhase;

    // Smooth S-curve spine flex keeping head/skull rigid
    for (let i = 0; i < pos.count; i++) {
      const bx = base[i * 3];
      const by = base[i * 3 + 1];
      const bz = base[i * 3 + 2];
      const flex = evalSpineFlex(bz, bodyLen, phase, amp);
      pos.setXYZ(i, bx + flex, by, bz);
    }
    pos.needsUpdate = true;

    if (!rig) {
      fish.tailGroup.rotation.y = Math.sin(phase - 2.3) * (0.34 + thrash * 0.42);
      return;
    }

    // Lock sturgeon bony scute armor plates to exact same spine flex equation
    if (rig.scuteMesh && rig.scuteBasePositions) {
      const sPos = rig.scuteMesh.geometry.getAttribute('position') as THREE.BufferAttribute;
      const sBase = rig.scuteBasePositions;
      for (let i = 0; i < sPos.count; i++) {
        const bx = sBase[i * 3];
        const by = sBase[i * 3 + 1];
        const bz = sBase[i * 3 + 2];
        const flex = evalSpineFlex(bz, bodyLen, phase, amp);
        sPos.setXYZ(i, bx + flex, by, bz);
      }
      sPos.needsUpdate = true;
    }

    // Dorsal & anal fins ride flush along the undulating spine slope
    const dzStep = Math.max(0.02, bodyLen * 0.04);
    for (const sf of rig.spineFins) {
      const flexCenter = evalSpineFlex(sf.baseZ, bodyLen, phase, amp);
      const flexAhead = evalSpineFlex(sf.baseZ + dzStep, bodyLen, phase, amp);
      const flexBehind = evalSpineFlex(sf.baseZ - dzStep, bodyLen, phase, amp);
      sf.group.position.x = flexCenter;
      sf.group.rotation.y = -Math.atan2(flexBehind - flexAhead, dzStep * 2);
    }

    // Tail peduncle pivot tracks body end tangentially and sweeps smoothly
    const tailX = evalSpineFlex(rig.tailBaseZ, bodyLen, phase, amp);
    const tailAhead = evalSpineFlex(rig.tailBaseZ + dzStep, bodyLen, phase, amp);
    const tailSlope = -Math.atan2(tailX - tailAhead, dzStep);
    fish.tailGroup.position.set(tailX, rig.tailBaseY, rig.tailBaseZ);
    fish.tailGroup.rotation.y =
      tailSlope * 0.85 + Math.sin(phase - 5.1) * (0.26 + thrash * 0.34);

    // Subtle realistic head counter-yaw applied cleanly to the entire head rig
    rig.headCounterYaw = Math.sin(phase - 0.55) * (0.022 + speed * 0.015 + thrash * 0.055);

    // Independent graceful pectoral fluttering & rowing
    const pecBeat = 0.22 + speed * 0.08 + thrash * 0.24;
    for (const pec of rig.pectorals) {
      const wave = Math.sin(phase * 0.92 + pec.side * 0.18);
      pec.group.rotation.y = pec.baseRotY + pec.side * wave * pecBeat;
      pec.group.rotation.z = pec.baseRotZ + pec.side * Math.cos(phase * 0.92) * (0.1 + thrash * 0.14);
      pec.group.rotation.x = pec.baseRotX + wave * 0.08;
    }

    // Subtle stabilizing pelvic sway
    for (const pelv of rig.pelvics) {
      pelv.group.rotation.z = pelv.baseRotZ + pelv.side * Math.sin(phase * 0.7 - 0.8) * 0.09;
      pelv.group.rotation.x = pelv.baseRotX + Math.cos(phase * 0.7) * 0.05;
    }

    // Sturgeon sensory barbels trail and sway organically with water flow
    for (const barbel of rig.barbels) {
      barbel.group.rotation.x =
        barbel.baseRotX + speed * 0.12 + Math.sin(phase * 0.85 + barbel.phaseOffset) * 0.12;
      barbel.group.rotation.z =
        barbel.baseRotZ + Math.cos(phase * 0.75 + barbel.phaseOffset) * 0.16;
    }

    // Articulated strike jaw opens excitedly in follow/strike/fight states
    if (rig.jawPivot) {
      let targetJaw = 0.04 + Math.sin(phase * 0.55) * 0.03; // Gentle gill breathing
      if (fish.state === 'curious') {
        targetJaw = 0.16 + Math.sin(phase * 0.7) * 0.04;
      } else if (fish.state === 'follow') {
        targetJaw = 0.34 + Math.sin(phase * 1.15) * 0.08;
      } else if (fish.state === 'strike') {
        targetJaw = 1.0;
      } else if (fish.state === 'fight') {
        targetJaw = 0.65 + Math.sin(phase * 1.7) * 0.25;
      } else if (fish.state === 'spooked') {
        targetJaw = 0.02;
      }
      rig.jawOpen = THREE.MathUtils.lerp(rig.jawOpen, targetJaw, fish.state === 'strike' ? 0.35 : 0.16);
      rig.jawPivot.rotation.x = rig.jawBaseRotX + rig.jawOpen * rig.jawMaxAngle;
    }
  }

  public update(params: {
    dt: number;
    lurePos: THREE.Vector3 | null;
    lureId: LureId;
    lureActive: boolean;
    retrieveSpeed: number;
    twitchImpulse: number;
    presentationScore: number;
    presentationTrigger: number;
    canStrike: boolean;
    weather?: WeatherPreset;
    hookedFish: ActiveFish | null;
    tension: number;
    rodSidePull: number;
    rodLift?: number;
    isReeling: boolean;
    callbacks: FishUpdateCallbacks;
  }): {
    followingCount: number;
    followingSpecies: string | null;
    curiousCount: number;
    focusFishPos: THREE.Vector3 | null;
    focusFishDist: number;
    focusFishState: FishAIState | null;
    hookedFightPhase: FishFightPhase | null;
  } {
    const {
      dt,
      lurePos,
      lureId,
      lureActive,
      retrieveSpeed,
      presentationScore,
      presentationTrigger,
      canStrike,
      weather = 'dawn',
      hookedFish,
      callbacks,
    } = params;
    const eco = WEATHER_ECOLOGY[weather];
    let followingCount = 0;
    let followingSpecies: string | null = null;
    let curiousCount = 0;
    let hasActiveFollower = false;

    let focusPriority = -1;
    let focusFishDist = Infinity;
    let focusFishState: FishAIState | null = null;
    let focusFishPos: THREE.Vector3 | null = null;

    for (const f of this.fishes) {
      if (f.state === 'follow' || f.state === 'strike') {
        hasActiveFollower = true;
      }
    }

    for (const fish of this.fishes) {
      if (fish.state === 'landed') {
        continue;
      }
      const spec = SPECIES[fish.speciesId];
      fish.stateTimer += dt;

      if (fish === hookedFish && fish.state === 'fight') {
        this.updateFightFish(
          fish,
          dt,
          params.tension,
          params.rodSidePull,
          params.rodLift ?? 0,
          params.isReeling,
          callbacks
        );
        continue;
      }

      const bottomY = getRiverbedHeight(fish.position.x, fish.position.z, this.spot.id);
      const minY = Math.min(-0.6, bottomY + 0.42);
      const maxY = -0.58;
      const weatherTargetDepthM = fish.targetDepthM + eco.depthOffsetM;
      const weatherMult = eco.speciesMult[fish.speciesId] * eco.aggressionMult;

      if (fish.state === 'spooked') {
        const speed = spec.speedMs * 1.6;
        fish.position.x += Math.sin(fish.headingYaw) * speed * dt;
        fish.position.z += Math.cos(fish.headingYaw) * speed * dt;
        fish.swimPhase += dt * 15;
        this.animateBodyUndulation(fish, 1.5, 0.25);
        if (fish.stateTimer > 3.8) {
          fish.state = 'patrol';
          fish.stateTimer = 0;
          fish.interest = 0;
        }
      } else if (fish.state === 'strike' && lurePos && !hookedFish) {
        // Dramatic visual strike lunge toward lure during slow-motion hit window
        const dist = fish.position.distanceTo(lurePos);
        this.tempVec.copy(lurePos).sub(fish.position);
        const flatDist = Math.hypot(this.tempVec.x, this.tempVec.z);
        const targetYaw = Math.atan2(this.tempVec.x, this.tempVec.z);
        fish.headingYaw = lerpAngle(fish.headingYaw, targetYaw, dt * 14.0);

        const stopOffset = fish.bodyLen * 0.44;
        if (flatDist > stopOffset) {
          const step = Math.min(flatDist - stopOffset, spec.speedMs * 2.6 * dt);
          fish.position.x += Math.sin(targetYaw) * step;
          fish.position.z += Math.cos(targetYaw) * step;
        }
        fish.position.y = THREE.MathUtils.lerp(
          fish.position.y,
          THREE.MathUtils.clamp(lurePos.y, minY, maxY),
          Math.min(1, dt * 12.0)
        );
        fish.swimPhase += dt * 18;
        this.animateBodyUndulation(fish, 1.6, 0.32);

        if (4 > focusPriority || (4 === focusPriority && dist < focusFishDist)) {
          focusPriority = 4;
          focusFishDist = dist;
          focusFishState = 'strike';
          focusFishPos = fish.position.clone();
        }
      } else if (lureActive && lurePos && !hookedFish) {
        const dist = fish.position.distanceTo(lurePos);
        const affinity = spec.preferredLures[lureId];
        const attractRange = 8.2 * affinity;
        const depthMatch = THREE.MathUtils.clamp(
          1 - Math.abs(fish.position.y - lurePos.y) / 3.8,
          0.15,
          1.0
        );

        if (fish.state === 'patrol') {
          if (dist < attractRange && !hasActiveFollower && canStrike) {
            if (presentationScore < 0.22) {
              // Fish ignore dead-sticked or poorly worked lures
              fish.interest = Math.max(0, fish.interest - dt * 0.35);
            } else {
              const distFalloff = 1 - Math.min(1, dist / Math.max(1, attractRange)) * 0.45;
              const stimulus =
                affinity *
                depthMatch *
                distFalloff *
                (0.25 + presentationScore * 0.85 + presentationTrigger * 0.75) *
                spec.aggression *
                weatherMult;
              fish.interest += stimulus * dt * 0.62;
              if (fish.interest > 0.85) {
                fish.state = 'curious';
                fish.stateTimer = 0;
              }
            }
          } else {
            fish.interest = Math.max(0, fish.interest - dt * 0.3);
          }
          this.stepPatrol(fish, dt, spec.speedMs * 0.48, minY, maxY, weatherTargetDepthM);
        } else if (fish.state === 'curious') {
          curiousCount++;
          // Turn and swim smoothly toward the moving lure while checking presentation cadence
          this.tempVec.copy(lurePos).sub(fish.position);
          const targetYaw = Math.atan2(this.tempVec.x, this.tempVec.z);
          fish.headingYaw = lerpAngle(fish.headingYaw, targetYaw, dt * 3.8);

          const approachSpeed = spec.speedMs * (presentationScore >= 0.25 ? 0.9 : 0.45);
          fish.position.add(this.tempVec.normalize().multiplyScalar(approachSpeed * dt));
          fish.position.y = THREE.MathUtils.clamp(fish.position.y, minY, maxY);
          fish.swimPhase += dt * 9.5;
          this.animateBodyUndulation(fish, 0.9, 0.06);

          if (presentationScore < 0.22) {
            fish.interest = Math.max(0, fish.interest - dt * 0.42);
          }

          if (dist < 2.65 && presentationScore >= 0.25) {
            fish.state = 'follow';
            fish.stateTimer = 0;
            fish.interest = 0.88;
            hasActiveFollower = true;
          } else if (
            dist > attractRange + 4.5 ||
            fish.stateTimer > 7.5 ||
            fish.interest <= 0.15
          ) {
            fish.state = 'patrol';
            fish.interest = 0;
          }
        } else if (fish.state === 'follow') {
          followingCount++;
          followingSpecies = spec.name;

          // Dramatic cinematic stalking trail just behind the lure!
          this.tempVec.copy(lurePos).sub(fish.position);
          const flatDist = Math.hypot(this.tempVec.x, this.tempVec.z);
          const targetYaw = Math.atan2(this.tempVec.x, this.tempVec.z);
          fish.headingYaw = lerpAngle(fish.headingYaw, targetYaw, dt * 5.2);

          // Hold 1.15–1.85m behind lure matching its depth so underwater cam shows BOTH cleanly
          const desiredOffset = Math.max(1.15, 1.85 - fish.stateTimer * 0.2);
          const moveSpeed = flatDist > desiredOffset ? spec.speedMs * 1.12 : spec.speedMs * 0.35;
          if (flatDist > desiredOffset) {
            fish.position.x += Math.sin(targetYaw) * moveSpeed * dt;
            fish.position.z += Math.cos(targetYaw) * moveSpeed * dt;
          }
          fish.position.y = THREE.MathUtils.lerp(
            fish.position.y,
            THREE.MathUtils.clamp(lurePos.y - 0.04, minY, maxY),
            dt * 3.2
          );

          fish.swimPhase += dt * (10 + retrieveSpeed * 6);
          this.animateBodyUndulation(fish, 1.0, 0.14);

          // Poor presentation for >1.6s drains follower patience until it turns away
          if (presentationScore < 0.28) {
            fish.interest = Math.max(0, fish.interest - dt * 0.55);
          } else {
            fish.interest = Math.min(1.0, fish.interest + dt * 0.25);
          }

          // Earned strike trigger boosted by live time-of-day/weather ecology
          const strikeChancePerSec =
            (0.14 + presentationScore * 0.34 + presentationTrigger * 0.72) *
            affinity *
            spec.aggression *
            weatherMult;
          if (
            canStrike &&
            fish.stateTimer > 1.05 &&
            dist < 2.15 &&
            presentationScore >= 0.35 &&
            Math.random() < strikeChancePerSec * dt
          ) {
            fish.state = 'strike';
            fish.stateTimer = 0;
            callbacks.onStrike(fish);
          } else if (fish.interest <= 0 || fish.stateTimer > 5.8) {
            fish.state = 'spooked';
            fish.stateTimer = 0;
            fish.interest = 0;
            fish.headingYaw += Math.PI * 0.65 * (Math.random() > 0.5 ? 1 : -1);
            callbacks.onFollowTurnAway?.(fish);
          } else if (dist > 6.5) {
            fish.state = 'patrol';
            fish.interest = 0;
          }
        }

        // Track highest-priority nearby fish for camera proximity framing
        let pri = -1;
        if (fish.state === 'strike') pri = 4;
        else if (fish.state === 'follow') pri = 3;
        else if (fish.state === 'curious') pri = 2;
        else if (fish.state === 'patrol' && dist < 5.5) pri = 1;
        if (pri > 0 && (pri > focusPriority || (pri === focusPriority && dist < focusFishDist))) {
          focusPriority = pri;
          focusFishDist = dist;
          focusFishState = fish.state;
          focusFishPos = fish.position.clone();
        }
      } else {
        if (fish.state !== 'patrol') {
          fish.state = 'patrol';
          fish.interest = 0;
        }
        this.stepPatrol(fish, dt, spec.speedMs * 0.44, minY, maxY, weatherTargetDepthM);
      }

      const rig = this.rigs.get(fish.id);
      fish.mesh.position.copy(fish.position);
      fish.mesh.rotation.set(0, fish.headingYaw + (rig ? rig.headCounterYaw : 0), 0);
    }

    // Soft pairwise separation steering so patrolling/following fish never stack inside each other
    const minSep = 1.65;
    for (let i = 0; i < this.fishes.length; i++) {
      const a = this.fishes[i];
      if (a === hookedFish) continue;
      for (let j = i + 1; j < this.fishes.length; j++) {
        const b = this.fishes[j];
        if (b === hookedFish) continue;
        const dx = b.position.x - a.position.x;
        const dy = (b.position.y - a.position.y) * 1.4;
        const dz = b.position.z - a.position.z;
        const dSq = dx * dx + dy * dy + dz * dz;
        if (dSq > 0.0001 && dSq < minSep * minSep) {
          const d = Math.sqrt(dSq);
          const push = ((minSep - d) / minSep) * dt * 2.2;
          const nx = dx / d;
          const nz = dz / d;
          a.position.x -= nx * push;
          a.position.z -= nz * push;
          b.position.x += nx * push;
          b.position.z += nz * push;
          a.mesh.position.copy(a.position);
          b.mesh.position.copy(b.position);
        }
      }
    }

    return {
      followingCount,
      followingSpecies,
      curiousCount,
      focusFishPos,
      focusFishDist: Number.isFinite(focusFishDist) ? focusFishDist : 99,
      focusFishState,
      hookedFightPhase:
        hookedFish && hookedFish.state === 'fight' ? hookedFish.fightPhase : null,
    };
  }

  private stepPatrol(
    fish: ActiveFish,
    dt: number,
    speed: number,
    minY: number,
    maxY: number,
    targetDepthM: number
  ): void {
    const toCenter = this.tempVec.copy(fish.patrolCenter).sub(fish.position);
    toCenter.y = 0;
    const distFromHome = toCenter.length();
    if (distFromHome > fish.patrolRadius) {
      const homeYaw = Math.atan2(toCenter.x, toCenter.z);
      fish.headingYaw = lerpAngle(fish.headingYaw, homeYaw, dt * 1.2);
    } else {
      fish.headingYaw += Math.sin(fish.swimPhase * 0.17 + fish.patrolRadius) * dt * 0.45;
    }

    fish.position.x += Math.sin(fish.headingYaw) * speed * dt;
    fish.position.z += Math.cos(fish.headingYaw) * speed * dt;
    // Gentle depth shift responding to real time-of-day/weather ecology
    fish.position.y = THREE.MathUtils.lerp(
      fish.position.y,
      THREE.MathUtils.clamp(-targetDepthM, minY, maxY),
      dt * 0.8
    );

    fish.swimPhase += dt * (4.6 + speed * 2.1);
    this.animateBodyUndulation(fish, 0.45, 0.0);
  }

  private setFightPhase(
    fish: ActiveFish,
    phase: FishFightPhase,
    duration: number,
    callbacks: FishUpdateCallbacks
  ): void {
    fish.fightPhase = phase;
    fish.fightPhaseTimer = 0;
    fish.fightPhaseDuration = duration;
    callbacks.onFightPhaseChange?.(fish, phase);
  }

  private updateFightFish(
    fish: ActiveFish,
    dt: number,
    tension: number,
    rodSidePull: number,
    rodLift: number,
    isReeling: boolean,
    callbacks: FishUpdateCallbacks
  ): void {
    const spec = SPECIES[fish.speciesId];
    const boatBow = new THREE.Vector3(0, -0.5, 2.5);
    const toBoat = boatBow.clone().sub(fish.position);
    const dist = Math.hypot(toBoat.x, toBoat.z);
    const bottomY = getRiverbedHeight(fish.position.x, fish.position.z, this.spot.id);
    const staminaPct = Math.max(0, fish.stamina / fish.maxStamina);

    fish.fightPhaseTimer += dt;
    fish.breachCooldown = Math.max(0, fish.breachCooldown - dt);

    // Phase-driven action choreography: power-run -> surface-surge -> breach (with tail-walk) -> deep-dive -> headshake
    const counterFactor = rodSidePull * fish.runDir > 0.25 ? 0.56 : 1.0;
    const baseRun = spec.fightPower * (0.42 + staminaPct * 0.85) * counterFactor;
    let runStrength = baseRun;

    const awayYaw = Math.atan2(-toBoat.x, -toBoat.z);
    const towardYaw = Math.atan2(toBoat.x, toBoat.z);
    let lateralYaw = awayYaw + fish.runDir * (0.85 + Math.sin(fish.stateTimer * 1.7) * 0.25);

    const liftPump = rodLift > 0.2 ? rodLift * 0.85 : 0;
    let pullTowardBoat = isReeling
      ? 1.85 + tension * 1.45 + liftPump - runStrength * 0.55
      : liftPump * 0.6 - runStrength * 0.85;

    if (!fish.breaching && fish.position.y > -1.35) {
      const churnIntensity = THREE.MathUtils.clamp((1.35 + fish.position.y) / 1.15, 0.25, 1.0);
      callbacks.onSurfaceChurn?.(fish.position.x, fish.position.z, churnIntensity);
    }

    if (fish.fightPhase === 'breach' || fish.breaching) {
      // Airborne leap / tail-walking bounce!
      fish.breachVy -= 11.4 * dt;
      fish.position.y += fish.breachVy * dt;
      runStrength = baseRun * 0.72;
      pullTowardBoat *= 0.6;

      if (fish.position.y <= -0.18 && fish.breachVy < 0) {
        callbacks.onSplash(fish.position.x, fish.position.z, 1.55);
        callbacks.onBubbles?.(fish.position, 24, 0.75);

        if (fish.tailWalkPending && staminaPct > 0.14) {
          fish.tailWalkPending = false;
          fish.position.y = -0.14;
          fish.breachVy = 4.2 + Math.random() * 0.9;
          fish.runDir *= Math.random() > 0.45 ? -1 : 1;
          callbacks.onTailWalk?.(fish);
          callbacks.onSplash(fish.position.x, fish.position.z, 1.35);
        } else {
          fish.position.y = -0.62;
          fish.breaching = false;
          this.setFightPhase(fish, 'deep-dive', 1.8 + Math.random() * 0.8, callbacks);
        }
      }
    } else if (fish.fightPhase === 'surface-surge') {
      // Rocket up toward the surface Snell's window before exploding airborne!
      runStrength = baseRun * 1.2;
      const prevY = fish.position.y;
      fish.position.y = THREE.MathUtils.lerp(fish.position.y, -0.22, Math.min(1, dt * 5.2));
      if (prevY < -0.35 && fish.position.y >= -0.35) {
        callbacks.onSplash(fish.position.x, fish.position.z, 0.95);
      }
      if (Math.random() < dt * 16) {
        callbacks.onBubbles?.(fish.position, 4, 0.35);
      }
      if (fish.position.y >= -0.42 || fish.fightPhaseTimer >= 0.65) {
        fish.breaching = true;
        fish.breachVy = 5.9 + Math.random() * 1.7;
        fish.breachCount++;
        fish.breachCooldown = 2.8 + Math.random() * 2.2;
        const canTailWalk =
          fish.speciesId === 'smallmouth' ||
          fish.speciesId === 'muskie' ||
          fish.speciesId === 'pickerel';
        fish.tailWalkPending = canTailWalk && Math.random() < 0.38;
        this.setFightPhase(fish, 'breach', 2.0, callbacks);
        callbacks.onBreach(fish);
        callbacks.onSplash(fish.position.x, fish.position.z, 1.45);
      }
    } else if (fish.fightPhase === 'deep-dive') {
      // Sound hard toward riverbed cobble & boulders; pump Rod Stick UP to break its hold!
      runStrength = baseRun * 0.95;
      pullTowardBoat -= 0.45 * (rodLift > 0.25 ? 0.35 : 1.0);
      const diveTargetY = THREE.MathUtils.clamp(bottomY + 0.55 + liftPump * 1.35, bottomY + 0.45, -0.75);
      fish.position.y = THREE.MathUtils.lerp(fish.position.y, diveTargetY, Math.min(1, dt * 3.4));
      if (Math.random() < dt * 11) {
        callbacks.onBubbles?.(fish.position, 3, 0.32);
      }
      if (fish.fightPhaseTimer >= fish.fightPhaseDuration) {
        if (
          fish.breachCooldown <= 0 &&
          staminaPct > 0.16 &&
          dist > 4.5 &&
          dist < 30 &&
          Math.random() < Math.min(0.88, spec.jumpPropensity * 1.15 + 0.18)
        ) {
          this.setFightPhase(fish, 'surface-surge', 0.75, callbacks);
        } else {
          fish.runDir *= Math.random() > 0.35 ? -1 : 1;
          this.setFightPhase(fish, 'power-run', 1.8 + Math.random() * 1.0, callbacks);
        }
      }
    } else if (fish.fightPhase === 'headshake') {
      // Violent side-to-side thrashing mid-water testing rod counter-angles
      runStrength = baseRun * 1.1;
      if (Math.random() < dt * 1.9) {
        fish.runDir *= -1;
      }
      const targetY = THREE.MathUtils.clamp(-1.45 + liftPump * 0.9, bottomY + 0.5, -0.68);
      fish.position.y = THREE.MathUtils.lerp(fish.position.y, targetY, Math.min(1, dt * 2.8));
      if (fish.fightPhaseTimer >= fish.fightPhaseDuration) {
        if (
          fish.breachCooldown <= 0 &&
          staminaPct > 0.16 &&
          dist > 4.5 &&
          dist < 30 &&
          Math.random() < Math.min(0.88, spec.jumpPropensity * 1.15 + 0.18)
        ) {
          this.setFightPhase(fish, 'surface-surge', 0.75, callbacks);
        } else {
          this.setFightPhase(fish, 'power-run', 1.8 + Math.random() * 1.0, callbacks);
        }
      }
    } else {
      // 'power-run': blistering lateral sprint peeling drag off the reel!
      runStrength = baseRun * 1.65;
      if (Math.random() < dt * 0.45) {
        fish.runDir *= -1;
      }
      if (Math.random() < dt * 10) {
        callbacks.onBubbles?.(fish.position, 2, 0.28);
      }
      const baseTargetY =
        fish.speciesId === 'sturgeon'
          ? Math.min(-0.85, bottomY + 0.65)
          : dist < 8
            ? -0.95
            : THREE.MathUtils.clamp(-1.6 - Math.sin(fish.stateTimer * 1.6) * 0.65, bottomY + 0.5, -0.7);
      const targetY = THREE.MathUtils.clamp(baseTargetY + liftPump * 1.05, bottomY + 0.45, -0.68);
      fish.position.y = THREE.MathUtils.lerp(fish.position.y, targetY, Math.min(1, dt * 2.5));

      if (fish.fightPhaseTimer >= fish.fightPhaseDuration) {
        if (
          fish.breachCooldown <= 0 &&
          staminaPct > 0.16 &&
          dist > 4.5 &&
          dist < 30 &&
          Math.random() < Math.min(0.88, spec.jumpPropensity * 1.15 + 0.18)
        ) {
          this.setFightPhase(fish, 'surface-surge', 0.75, callbacks);
        } else if (Math.random() < 0.5) {
          this.setFightPhase(fish, 'headshake', 1.4 + Math.random() * 0.8, callbacks);
        } else {
          this.setFightPhase(fish, 'deep-dive', 1.8 + Math.random() * 0.8, callbacks);
        }
      }
    }

    lateralYaw = awayYaw + fish.runDir * (0.85 + Math.sin(fish.stateTimer * 1.7) * 0.25);
    fish.position.x +=
      (Math.sin(lateralYaw) * runStrength * 1.35 +
        Math.sin(towardYaw) * pullTowardBoat -
        rodSidePull * 1.65) *
      dt;
    fish.position.z +=
      (Math.cos(lateralYaw) * runStrength * 1.35 + Math.cos(towardYaw) * pullTowardBoat) * dt;
    fish.position.z = Math.max(2.9, Math.min(44, fish.position.z));

    const shakeMult = fish.fightPhase === 'headshake' ? 1.6 : 1.0;
    fish.headingYaw = lerpAngle(
      fish.headingYaw,
      lateralYaw + Math.sin(fish.stateTimer * spec.headshakeFreq * shakeMult) * (fish.fightPhase === 'headshake' ? 0.52 : 0.3),
      dt * (fish.fightPhase === 'headshake' ? 11.5 : 7.5)
    );
    fish.swimPhase += dt * (15 + runStrength * 6);
    this.animateBodyUndulation(fish, fish.fightPhase === 'headshake' ? 1.85 : 1.6, 0.85);

    const rig = this.rigs.get(fish.id);
    fish.mesh.position.copy(fish.position);
    fish.mesh.rotation.set(
      fish.breaching
        ? -fish.breachVy * 0.14
        : fish.fightPhase === 'surface-surge'
          ? -0.45
          : fish.fightPhase === 'deep-dive'
            ? 0.36
            : 0,
      fish.headingYaw + (rig ? rig.headCounterYaw : 0),
      fish.breaching
        ? Math.sin(fish.stateTimer * 22) * 0.65
        : Math.sin(fish.stateTimer * (fish.fightPhase === 'headshake' ? 14 : 8)) * 0.24
    );
  }

  public animateTrophyFish(fish: ActiveFish, dt: number): void {
    fish.swimPhase += dt * 4.2;
    this.animateBodyUndulation(fish, 0.32, 0.08);
  }

  public getSonarEchoes(): SonarEcho[] {
    return this.fishes.map((f) => {
      const dist = Math.hypot(f.position.x, Math.max(0, f.position.z - 2.0));
      return {
        id: f.id,
        distanceM: dist,
        depthM: Math.max(0.3, -f.position.y),
        size: SPECIES[f.speciesId].bodyAspect.lengthScale,
        speciesId: f.speciesId,
        state: f.state,
      };
    });
  }
}

function lerpAngle(current: number, target: number, alpha: number): number {
  let diff = ((target - current + Math.PI) % (Math.PI * 2)) - Math.PI;
  if (diff < -Math.PI) diff += Math.PI * 2;
  return current + diff * Math.min(1, alpha);
}
