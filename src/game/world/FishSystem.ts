import * as THREE from 'three';
import {
  FightMode,
  FishAIState,
  FishFightPhase,
  LureId,
  SonarEcho,
  SpeciesId,
  SpotConfig,
  WeatherPreset,
} from '../types';
import { biteFit } from '../data/biteSize';
import { LURES } from '../data/lures';
import { SPECIES } from '../data/species';
import { WEATHER_ECOLOGY } from '../data/weather';
import { FinTexture, getFinTexture, getFishPBR } from '../utils/AssetTextures';
import { getRiverbedHeight } from './Environment';
import { enableWaterOptics } from './WaterOptics';
import {
  FISH_ANATOMY,
  FishDims,
  buildBody,
  buildEyes,
  buildFin,
  buildJaw,
  sampleSection,
  surfaceNormal,
  surfacePoint,
} from './FishAnatomy';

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
  boatsideSurgeCount: number;
  isInitialHold: boolean;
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

interface SpeciesSkinTuning {
  metalness: number;
  roughness: number;
  clearcoat: number;
  clearcoatRoughness: number;
  normalScale: number;
  envMapIntensity: number;
}

const SKIN_TUNING: Record<SpeciesId, SpeciesSkinTuning> = {
  smallmouth: { metalness: 0.08, roughness: 0.42, clearcoat: 0.4, clearcoatRoughness: 0.28, normalScale: 0.75, envMapIntensity: 1.0 },
  muskie: { metalness: 0.08, roughness: 0.4, clearcoat: 0.42, clearcoatRoughness: 0.28, normalScale: 0.6, envMapIntensity: 1.0 },
  'striped-bass': { metalness: 0.32, roughness: 0.34, clearcoat: 0.6, clearcoatRoughness: 0.18, normalScale: 0.65, envMapIntensity: 1.2 },
  sturgeon: { metalness: 0.02, roughness: 0.52, clearcoat: 0.45, clearcoatRoughness: 0.3, normalScale: 0.9, envMapIntensity: 0.95 },
  pickerel: { metalness: 0.1, roughness: 0.4, clearcoat: 0.42, clearcoatRoughness: 0.28, normalScale: 0.6, envMapIntensity: 1.0 },
  perch: { metalness: 0.1, roughness: 0.4, clearcoat: 0.4, clearcoatRoughness: 0.28, normalScale: 0.75, envMapIntensity: 1.05 },
};

interface MedianFinCfg {
  side: 'dorsal' | 'anal';
  s0: number;
  s1: number;
  /** Tallest ray, as a fraction of body height. */
  h: number;
  /** Outline: where the fin peaks, and its relative height at each end. */
  peak: number;
  start: number;
  end: number;
  /** Ray lean at the front and back, radians from vertical. */
  lean0: number;
  lean1: number;
  rays: number;
  spiny?: boolean;
  tint?: (f: number, t: number, c: THREE.Color) => void;
}

/** Fin edge height: rises from `start` to 1 at `peak`, then falls to `end`. */
function finOutline(f: number, peak: number, start: number, end: number): number {
  if (f <= peak) return start + (1 - start) * Math.sin((f / peak) * Math.PI * 0.5);
  const t = (f - peak) / (1 - peak);
  return end + (1 - end) * Math.pow(Math.cos(t * Math.PI * 0.5), 0.85);
}

/** Dark blotch at the rear of a yellow perch's spiny dorsal. */
const perchBlotch = (f: number, t: number, c: THREE.Color): void => {
  const k = Math.exp(-Math.pow((f - 0.86) / 0.12, 2) - Math.pow((t - 0.45) / 0.35, 2));
  c.multiplyScalar(1 - 0.8 * k);
};

const MEDIAN_FINS: Record<SpeciesId, MedianFinCfg[]> = {
  smallmouth: [
    { side: 'dorsal', s0: 0.35, s1: 0.605, h: 0.2, peak: 0.45, start: 0.35, end: 0.42, lean0: 0.55, lean1: 0.8, rays: 10, spiny: true },
    { side: 'dorsal', s0: 0.6, s1: 0.8, h: 0.33, peak: 0.42, start: 0.55, end: 0.32, lean0: 0.5, lean1: 1.05, rays: 14 },
    { side: 'anal', s0: 0.645, s1: 0.8, h: 0.29, peak: 0.42, start: 0.4, end: 0.3, lean0: 0.55, lean1: 1.05, rays: 12 },
  ],
  'striped-bass': [
    { side: 'dorsal', s0: 0.345, s1: 0.535, h: 0.36, peak: 0.3, start: 0.35, end: 0.08, lean0: 0.45, lean1: 0.95, rays: 9, spiny: true },
    { side: 'dorsal', s0: 0.575, s1: 0.765, h: 0.33, peak: 0.16, start: 0.7, end: 0.22, lean0: 0.55, lean1: 1.05, rays: 13 },
    { side: 'anal', s0: 0.625, s1: 0.775, h: 0.31, peak: 0.18, start: 0.6, end: 0.22, lean0: 0.55, lean1: 1.05, rays: 12 },
  ],
  perch: [
    { side: 'dorsal', s0: 0.315, s1: 0.56, h: 0.32, peak: 0.36, start: 0.45, end: 0.12, lean0: 0.35, lean1: 0.85, rays: 13, spiny: true, tint: perchBlotch },
    { side: 'dorsal', s0: 0.59, s1: 0.76, h: 0.27, peak: 0.24, start: 0.6, end: 0.25, lean0: 0.5, lean1: 1.0, rays: 14 },
    { side: 'anal', s0: 0.64, s1: 0.755, h: 0.28, peak: 0.3, start: 0.6, end: 0.3, lean0: 0.5, lean1: 1.0, rays: 9 },
  ],
  muskie: [
    { side: 'dorsal', s0: 0.745, s1: 0.885, h: 0.5, peak: 0.42, start: 0.4, end: 0.38, lean0: 0.5, lean1: 1.0, rays: 18 },
    { side: 'anal', s0: 0.765, s1: 0.89, h: 0.46, peak: 0.42, start: 0.4, end: 0.38, lean0: 0.5, lean1: 1.0, rays: 16 },
  ],
  pickerel: [
    { side: 'dorsal', s0: 0.75, s1: 0.88, h: 0.48, peak: 0.42, start: 0.4, end: 0.4, lean0: 0.5, lean1: 1.0, rays: 16 },
    { side: 'anal', s0: 0.77, s1: 0.885, h: 0.44, peak: 0.42, start: 0.4, end: 0.4, lean0: 0.5, lean1: 1.0, rays: 14 },
  ],
  sturgeon: [
    { side: 'dorsal', s0: 0.795, s1: 0.905, h: 0.46, peak: 0.16, start: 0.6, end: 0.25, lean0: 0.65, lean1: 1.1, rays: 18 },
    { side: 'anal', s0: 0.835, s1: 0.905, h: 0.36, peak: 0.2, start: 0.6, end: 0.3, lean0: 0.75, lean1: 1.1, rays: 12 },
  ],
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
 * Raised bony scutes along a sturgeon's back and lower flanks. The mid-flank row is
 * carried by the skin texture and its normal map.
 */
function buildSturgeonScutesGeometry(d: FishDims): {
  geometry: THREE.BufferGeometry;
  basePositions: Float32Array;
} {
  const positions: number[] = [];
  const colors: number[] = [];
  const indices: number[] = [];
  const ridge = new THREE.Color('#a3967a');
  const plate = new THREE.Color('#766b56');
  const skirt = new THREE.Color('#4a4335');
  const rows = [
    { theta: 0, s0: 0.265, s1: 0.775, count: 11, size: 1 },
    { theta: 2.3, s0: 0.32, s1: 0.6, count: 9, size: 0.6 },
    { theta: Math.PI * 2 - 2.3, s0: 0.32, s1: 0.6, count: 9, size: 0.6 },
  ];
  const p = new THREE.Vector3();
  const v = new THREE.Vector3();
  const c = new THREE.Color();
  const right = new THREE.Vector3();
  const RAD = 12;
  for (const row of rows) {
    for (let k = 0; k < row.count; k++) {
      const f = k / (row.count - 1);
      const s = THREE.MathUtils.lerp(row.s0, row.s1, f);
      const fade = row.size * (0.62 + 0.38 * Math.sin((0.2 + f * 0.75) * Math.PI));
      surfacePoint('sturgeon', d, s, row.theta, p);
      const n = surfaceNormal('sturgeon', d, s, row.theta);
      const out = new THREE.Vector3(p.x, p.y, 0);
      if (n.dot(out) < 0) n.negate();
      const fwd = surfacePoint('sturgeon', d, s - 0.01, row.theta).sub(p).normalize();
      right.crossVectors(n, fwd).normalize();
      const L = d.len * 0.0235 * fade;
      const Wd = d.width * 0.15 * fade;
      const Ht = d.height * 0.085 * fade;
      const base = positions.length / 3;
      // Rounded plate: rim, mid ring, then a keel swept toward the tail
      const add = (z: number, x: number, h: number, col: THREE.Color): void => {
        v.copy(p).addScaledVector(fwd, z).addScaledVector(right, x).addScaledVector(n, h);
        positions.push(v.x, v.y, v.z);
        colors.push(col.r, col.g, col.b);
      };
      for (let j = 0; j < RAD; j++) {
        const a = (j / RAD) * Math.PI * 2;
        add(Math.cos(a) * L, Math.sin(a) * Wd, -Ht * 0.55, skirt);
      }
      for (let j = 0; j < RAD; j++) {
        const a = (j / RAD) * Math.PI * 2;
        const keel = Math.pow(Math.abs(Math.cos(a)), 4);
        c.copy(plate).lerp(ridge, keel * 0.7);
        add(Math.cos(a) * L * 0.62 - L * 0.1, Math.sin(a) * Wd * 0.55, Ht * (0.22 + 0.4 * keel), c);
      }
      add(-L * 0.34, 0, Ht * 1.0, ridge);
      for (let j = 0; j < RAD; j++) {
        const q = (j + 1) % RAD;
        indices.push(base + j, base + q, base + RAD + j, base + q, base + RAD + q, base + RAD + j);
        indices.push(base + RAD + j, base + RAD + q, base + RAD * 2);
      }
    }
  }
  const geometry = new THREE.BufferGeometry();
  const attr = new THREE.Float32BufferAttribute(positions, 3);
  geometry.setAttribute('position', attr);
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  return { geometry, basePositions: new Float32Array(attr.array as Float32Array) };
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
    const dims: FishDims = { len, height, width };
    const isSturgeon = speciesId === 'sturgeon';
    const isEsox = speciesId === 'muskie' || speciesId === 'pickerel';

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

    // 1. Body skin, open under the lip where the jaw fits
    const bodyGeo = buildBody(speciesId, dims);
    const pos = bodyGeo.getAttribute('position') as THREE.BufferAttribute;
    const basePositions = new Float32Array(pos.array as Float32Array);
    const bodyMesh = new THREE.Mesh(bodyGeo, bodyMat);
    bodyMesh.castShadow = false;
    root.add(bodyMesh);

    // 2. Hinged jaw and mouth lining (sturgeon mouths sit hidden under the snout)
    const mouthMat = new THREE.MeshStandardMaterial({
      color: isEsox ? '#a88c7d' : '#96695c',
      vertexColors: true,
      roughness: 0.5,
      side: THREE.DoubleSide,
    });
    const jawParts = buildJaw(speciesId, dims, bodyMat, mouthMat);
    if (jawParts) root.add(jawParts.jaw, jawParts.skull);

    // 3. Eyes
    const lidMat = new THREE.MeshStandardMaterial({
      color: new THREE.Color(spec.palette.dorsal).multiplyScalar(0.55),
      roughness: 0.45,
    });
    root.add(buildEyes(speciesId, dims, spec.palette.eye, spec.palette.iris, lidMat));

    // 4. Fins
    const makeFinMat = (kind: FinTexture): THREE.MeshPhysicalMaterial =>
      new THREE.MeshPhysicalMaterial({
        map: getFinTexture(kind),
        vertexColors: true,
        alphaTest: 0.4,
        side: THREE.DoubleSide,
        roughness: 0.42,
        clearcoat: 0.45,
        clearcoatRoughness: 0.25,
      });
    const softMat = makeFinMat(isEsox ? 'fin_spotted' : 'fin_soft');
    const spinyMat = makeFinMat('fin_spiny');

    const flank = new THREE.Color(spec.palette.flank);
    const dorsal = new THREE.Color(spec.palette.dorsal);
    const finBase = new THREE.Color(spec.palette.fin);
    const finRoot = finBase.clone().lerp(dorsal, 0.45);
    const finTip = finBase.clone().lerp(flank, 0.3).multiplyScalar(1.15);
    // Yellow perch wear their orange on the lower fins only; the backs stay olive
    const olive = speciesId === 'perch';
    const topRoot = olive ? dorsal.clone().lerp(flank, 0.2) : finRoot;
    const topTip = olive ? dorsal.clone().lerp(flank, 0.6) : finTip;
    const lowRoot = olive ? finBase.clone().lerp(flank, 0.35) : finRoot;
    const lowTip = olive ? finBase.clone() : finTip;

    const spineFins: SpineFinRef[] = [];
    const addMedianFin = (cfg: MedianFinCfg): void => {
      const pivotZ = (0.5 - (cfg.s0 + cfg.s1) * 0.5) * len;
      const up = cfg.side === 'dorsal';
      const geo = buildFin({
        rays: cfg.rays,
        root: (f) => {
          const s = THREE.MathUtils.lerp(cfg.s0, cfg.s1, f);
          const c = sampleSection(speciesId, s);
          return [(up ? c.top - 0.07 : c.bot + 0.07) * height * 0.5, (0.5 - s) * len - pivotZ];
        },
        angle: (f) => {
          const a = THREE.MathUtils.lerp(cfg.lean0, cfg.lean1, f);
          return up ? a : Math.PI - a;
        },
        length: (f) => finOutline(f, cfg.peak, cfg.start, cfg.end) * cfg.h * height,
        curl: up ? 0.25 : -0.25,
        ripple: width * 0.05,
        scallop: cfg.spiny ? 0.16 : 0,
        rootColor: up ? topRoot : lowRoot,
        tipColor: up ? topTip : lowTip,
        tint: cfg.tint,
      });
      const pivot = new THREE.Group();
      pivot.position.z = pivotZ;
      pivot.add(new THREE.Mesh(geo, cfg.spiny ? spinyMat : softMat));
      root.add(pivot);
      spineFins.push({ group: pivot, baseZ: pivotZ });
    };
    MEDIAN_FINS[speciesId].forEach(addMedianFin);

    // Pectorals and pelvics are fans in the Y-Z plane, hinged outward from the flank
    const pairedFin = (finLen: number, rootW: number, a0: number, a1: number, rays: number): THREE.BufferGeometry =>
      buildFin({
        rays,
        root: (f) => [(0.5 - f) * rootW, (0.5 - f) * rootW * 0.5],
        angle: (f) => THREE.MathUtils.lerp(a0, a1, f),
        length: (f) => finLen * finOutline(f, 0.38, 0.72, 0.42),
        curl: 0.12,
        ripple: finLen * 0.05,
        rootColor: lowRoot,
        tipColor: lowTip,
      });

    const pecS = isSturgeon ? 0.265 : FISH_ANATOMY[speciesId].gillS + 0.022;
    const pecGeo = isSturgeon
      ? pairedFin(len * 0.15, height * 0.26, 2.0, 2.75, 18)
      : pairedFin(len * (isEsox ? 0.1 : 0.145), height * 0.17, 1.3, 2.25, 13);
    const pectorals: PectoralFinRef[] = [];
    for (const side of [-1, 1]) {
      const th = Math.PI * (isSturgeon ? 0.76 : isEsox ? 0.8 : 0.68);
      const g = new THREE.Group();
      surfacePoint(speciesId, dims, pecS, side > 0 ? th : Math.PI * 2 - th, g.position);
      g.position.x *= 0.97;
      g.add(new THREE.Mesh(pecGeo, softMat));
      const baseRotX = 0;
      const baseRotY = side * (isSturgeon ? -0.12 : -0.5);
      const baseRotZ = side * (isSturgeon ? 1.2 : isEsox ? 0.75 : 0.25);
      g.rotation.set(baseRotX, baseRotY, baseRotZ);
      root.add(g);
      pectorals.push({ group: g, side, baseRotX, baseRotY, baseRotZ });
    }

    const pelvS = isEsox ? 0.56 : isSturgeon ? 0.62 : 0.37;
    const pelvGeo = pairedFin(len * (isEsox || isSturgeon ? 0.085 : 0.12), height * 0.12, 1.9, 2.75, 7);
    const pelvics: PelvicFinRef[] = [];
    for (const side of [-1, 1]) {
      const th = Math.PI * 0.88;
      const g = new THREE.Group();
      surfacePoint(speciesId, dims, pelvS, side > 0 ? th : Math.PI * 2 - th, g.position);
      g.position.y *= 0.96;
      g.add(new THREE.Mesh(pelvGeo, softMat));
      const baseRotX = 0;
      const baseRotZ = side * (isSturgeon ? 0.95 : 0.45);
      g.rotation.set(baseRotX, side * -0.12, baseRotZ);
      root.add(g);
      pelvics.push({ group: g, side, baseRotX, baseRotZ });
    }

    // 5. Tail
    const tailSec = sampleSection(speciesId, 1);
    const tailBaseY = (tailSec.top + tailSec.bot) * 0.5 * height * 0.5;
    const tailBaseZ = -len * 0.488;
    const tailGroup = new THREE.Group();
    tailGroup.position.set(0, tailBaseY, tailBaseZ);
    const tailLen = len * WEIGHT_ALLOMETRY[speciesId].tailFrac;
    const rootHalf = (tailSec.top - tailSec.bot) * 0.25 * height * 0.94;
    const spread = isEsox ? 0.62 : speciesId === 'striped-bass' ? 0.6 : 0.52;
    const lobe = isEsox ? 0.05 : speciesId === 'striped-bass' ? 0.06 : 0.17;
    const tailGeo = buildFin({
      rays: 22,
      root: (f) => [(0.5 - f) * 2 * rootHalf, 0],
      angle: (f) =>
        isSturgeon
          ? THREE.MathUtils.lerp(0.98, 2.45, f)
          : Math.PI / 2 + (f - 0.5) * 2 * spread,
      length: (f) => {
        const e = Math.abs(f - 0.5) * 2; // 0 at the fork, 1 at the lobe edges
        if (isSturgeon) {
          return tailLen * (f < 0.5 ? 0.42 + 0.72 * Math.pow(1 - f * 2, 1.7) : 0.42 + 0.14 * Math.sin((f - 0.5) * 5));
        }
        const fork = 1 - tailFork * 1.5 * Math.pow(1 - e, 1.4);
        const round = 1 - lobe * THREE.MathUtils.smoothstep(e, 0.68, 1);
        return tailLen * 1.12 * fork * round;
      },
      curl: 0,
      ripple: width * 0.06,
      rootColor: flank.clone().lerp(dorsal, 0.4),
      tipColor: olive ? topTip : finTip,
    });
    tailGroup.add(new THREE.Mesh(tailGeo, softMat));
    if (isSturgeon) {
      // The spine continues out along the upper lobe
      const shaft = new THREE.ConeGeometry(rootHalf * 0.62, tailLen * 0.95, 10, 6);
      shaft.translate(0, tailLen * 0.475, 0);
      shaft.scale(0.55, 1, 1);
      shaft.rotateX(-0.98);
      shaft.translate(0, rootHalf * 0.42, 0);
      tailGroup.add(
        new THREE.Mesh(shaft, new THREE.MeshPhysicalMaterial({ color: '#6b6250', roughness: 0.45, clearcoat: 0.5 }))
      );
    }
    root.add(tailGroup);

    // 6. Sturgeon scutes and barbels
    let scuteMesh: THREE.Mesh | null = null;
    let scuteBasePositions: Float32Array | null = null;
    const barbels: BarbelsRef[] = [];

    if (isSturgeon) {
      const scuteData = buildSturgeonScutesGeometry(dims);
      const scuteMat = new THREE.MeshPhysicalMaterial({
        vertexColors: true,
        roughness: 0.5,
        clearcoat: 0.4,
        clearcoatRoughness: 0.35,
      });
      scuteMesh = new THREE.Mesh(scuteData.geometry, scuteMat);
      scuteBasePositions = scuteData.basePositions;
      root.add(scuteMesh);

      const barbelMat = new THREE.MeshPhysicalMaterial({
        color: '#8a7a5f',
        roughness: 0.58,
        clearcoat: 0.4,
      });
      const barbelS = 0.075;
      const belly = sampleSection('sturgeon', barbelS);
      [-0.24, -0.09, 0.09, 0.24].forEach((bx, idx) => {
        const bLen = height * (Math.abs(bx) > 0.2 ? 0.3 : 0.25);
        const curve = new THREE.CatmullRomCurve3([
          new THREE.Vector3(0, 0, 0),
          new THREE.Vector3(bx * width * 0.08, -bLen * 0.5, -bLen * 0.16),
          new THREE.Vector3(bx * width * 0.15, -bLen * 0.92, -bLen * 0.42),
        ]);
        const bGroup = new THREE.Group();
        bGroup.position.set(bx * width, belly.bot * 0.84 * height * 0.5, (0.5 - barbelS) * len);
        bGroup.add(new THREE.Mesh(new THREE.TubeGeometry(curve, 8, width * 0.013, 6, false), barbelMat));
        const baseRotX = 0.2;
        const baseRotZ = bx * 0.28;
        bGroup.rotation.set(baseRotX, 0, baseRotZ);
        root.add(bGroup);
        barbels.push({ group: bGroup, baseRotX, baseRotZ, phaseOffset: idx * 0.65 });
      });
    }

    const jawPivot = jawParts?.jaw ?? null;
    const jawMaxAngle = jawParts?.maxAngle ?? 0;
    const jawBaseRotX = 0;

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
    enableWaterOptics(root);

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
      boatsideSurgeCount: 0,
      isInitialHold: false,
    };
  }

  public initFishFight(fish: ActiveFish, fightMode: FightMode = 'arcade'): void {
    fish.fightPhaseTimer = 0;
    fish.breachCount = 0;
    fish.tailWalkPending = false;
    fish.breaching = false;
    fish.breachVy = 0;
    fish.boatsideSurgeCount = 0;
    fish.isInitialHold = false;

    if (fightMode === 'arcade') {
      fish.fightPhase = 'power-run';
      fish.fightPhaseDuration = 1.6 + Math.random() * 0.9;
      fish.breachCooldown = 1.35 + Math.random() * 1.15;
      return;
    }

    // Realistic mode: species-authentic opening fight choreography
    switch (fish.speciesId) {
      case 'sturgeon':
        // "Sunken log / cement block" benthic station-hold gripping riverbed with pectorals
        fish.fightPhase = 'station-hold';
        fish.fightPhaseDuration = 1.8 + Math.random() * 0.9;
        fish.isInitialHold = true;
        fish.breachCooldown = 99;
        break;
      case 'muskie':
        // Heavy bony jaw clamp-down dead-weight pause before erupting
        fish.fightPhase = 'station-hold';
        fish.fightPhaseDuration = 0.95 + Math.random() * 0.45;
        fish.isInitialHold = true;
        fish.breachCooldown = 2.0 + Math.random() * 1.2;
        break;
      case 'perch':
        // Immediate rapid fluttering headshakes and downward tugs
        fish.fightPhase = 'headshake';
        fish.fightPhaseDuration = 1.1 + Math.random() * 0.5;
        fish.breachCooldown = 99;
        break;
      case 'striped-bass':
        // Blistering down-current drag-peeling first run (+X downstream bias)
        fish.fightPhase = 'power-run';
        fish.runDir = 1;
        fish.fightPhaseDuration = 2.4 + Math.random() * 1.0;
        fish.breachCooldown = 99;
        break;
      case 'pickerel':
        // Explosive short ambush sprint toward shallow cover
        fish.fightPhase = 'power-run';
        fish.fightPhaseDuration = 1.2 + Math.random() * 0.5;
        fish.breachCooldown = 1.9 + Math.random() * 1.0;
        break;
      case 'smallmouth':
      default:
        // Agile opening burst priming early acrobatic leaps
        fish.fightPhase = 'power-run';
        fish.fightPhaseDuration = 1.35 + Math.random() * 0.7;
        fish.breachCooldown = 1.15 + Math.random() * 0.75;
        break;
    }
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
    fightMode?: FightMode;
    hookedFish: ActiveFish | null;
    tension: number;
    rodSidePull: number;
    rodLift?: number;
    isReeling: boolean;
    dragSetting?: number;
    dragSlipping?: boolean;
    callbacks: FishUpdateCallbacks;
  }): {
    followingCount: number;
    followingSpecies: string | null;
    curiousCount: number;
    focusFishPos: THREE.Vector3 | null;
    focusFishDist: number;
    focusFishLen: number;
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
      fightMode = 'arcade',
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
    let focusFishLen = 0;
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
          params.dragSetting ?? 0.55,
          params.dragSlipping ?? false,
          fightMode,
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
          focusFishLen = fish.bodyLen;
        }
      } else if (lureActive && lurePos && !hookedFish) {
        const dist = fish.position.distanceTo(lurePos);
        const affinity = spec.preferredLures[lureId] * biteFit(fish.speciesId, fish.lengthIn, LURES[lureId].biteIn);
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

          // Hang back with its nose 0.3-0.9 m off the lure, matching its depth so underwater cam shows BOTH cleanly
          const nose = fish.bodyLen * 0.5;
          const desiredOffset = nose + Math.max(0.3, 0.9 - fish.stateTimer * 0.18);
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
          focusFishLen = fish.bodyLen;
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
      focusFishLen,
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

  private computeRealisticJumpRoll(fish: ActiveFish): number {
    switch (fish.speciesId) {
      case 'perch':
        // Yellow Perch virtually NEVER jump
        return 0.0;
      case 'striped-bass':
        // Striped Bass are famous non-jumpers (surface boil / spent side-roll only)
        return 0.0;
      case 'sturgeon':
        // Shortnose Sturgeon stay 90%+ benthic (rare heavy surface roll instead of leaping)
        return 0.0;
      case 'pickerel':
        // Erratic low surface skittering / twisting breaches, cover-first instinct
        return 0.22;
      case 'muskie': {
        // Strong inverse size scaling: 28–38" jump frequently; 45"+ Wolastoq giants barrel-roll deep
        const sizeT = THREE.MathUtils.clamp((fish.lengthIn - 28) / 24, 0, 1);
        return 0.48 * (1 - sizeT * 0.85);
      }
      case 'smallmouth':
      default:
        // Premier aerial tail-walking acrobat (slightly fewer leaps on 18–22" heavy trophies)
        return 0.68 - THREE.MathUtils.clamp((fish.lengthIn - 18) / 6, 0, 0.42);
    }
  }

  private transitionAfterRealisticPhase(
    fish: ActiveFish,
    staminaPct: number,
    dist: number,
    callbacks: FishUpdateCallbacks
  ): void {
    // 1. Spent striped bass roll silver-side-up on the surface
    if (fish.speciesId === 'striped-bass' && staminaPct < 0.16) {
      this.setFightPhase(fish, 'surface-roll', 2.4 + Math.random() * 0.8, callbacks);
      return;
    }

    // 2. Boat-side "second wind" / "green at the boat" surges
    const maxSurges =
      fish.speciesId === 'striped-bass'
        ? 2
        : fish.speciesId === 'perch'
          ? 0
          : 1;
    const surgeTriggerDist = fish.speciesId === 'striped-bass' ? 8.5 : 7.2;
    if (
      fish.boatsideSurgeCount < maxSurges &&
      dist < surgeTriggerDist &&
      staminaPct > 0.12 &&
      fish.fightPhase !== 'boatside-surge'
    ) {
      fish.boatsideSurgeCount++;
      fish.runDir *= Math.random() > 0.4 ? -1 : 1;
      this.setFightPhase(
        fish,
        'boatside-surge',
        fish.speciesId === 'pickerel' ? 1.15 + Math.random() * 0.45 : 1.5 + Math.random() * 0.7,
        callbacks
      );
      return;
    }

    // 3. Species-specific jump roll (zero +0.18 floor!)
    const jumpChance = this.computeRealisticJumpRoll(fish);
    if (
      jumpChance > 0 &&
      fish.breachCooldown <= 0 &&
      staminaPct > 0.16 &&
      dist > 4.5 &&
      dist < 30 &&
      Math.random() < jumpChance
    ) {
      this.setFightPhase(fish, 'surface-surge', 0.7, callbacks);
      return;
    }

    // 4. Heavy surface-roll alternative for giant muskies (45"+) and shallow-lifted sturgeon
    if (fish.speciesId === 'muskie' && fish.lengthIn >= 43 && staminaPct > 0.15 && Math.random() < 0.28) {
      this.setFightPhase(fish, 'surface-roll', 1.8 + Math.random() * 0.7, callbacks);
      return;
    }
    if (fish.speciesId === 'sturgeon' && fish.position.y > -2.0 && Math.random() < 0.06) {
      this.setFightPhase(fish, 'surface-roll', 1.6 + Math.random() * 0.6, callbacks);
      return;
    }

    // 5. Authentic non-jump phase selection per species
    const roll = Math.random();
    if (fish.speciesId === 'sturgeon') {
      if (roll < 0.34) {
        this.setFightPhase(fish, 'station-hold', 1.6 + Math.random() * 0.9, callbacks);
      } else if (roll < 0.72) {
        this.setFightPhase(fish, 'deep-dive', 1.9 + Math.random() * 0.9, callbacks);
      } else {
        fish.runDir *= Math.random() > 0.45 ? -1 : 1;
        this.setFightPhase(fish, 'power-run', 2.0 + Math.random() * 1.1, callbacks);
      }
    } else if (fish.speciesId === 'perch') {
      if (roll < 0.55) {
        this.setFightPhase(fish, 'headshake', 1.1 + Math.random() * 0.5, callbacks);
      } else {
        this.setFightPhase(fish, 'deep-dive', 1.2 + Math.random() * 0.5, callbacks);
      }
    } else if (fish.speciesId === 'striped-bass') {
      if (roll < 0.45) {
        fish.runDir = Math.random() > 0.3 ? 1 : -1; // bias down-current (+X)
        this.setFightPhase(fish, 'power-run', 2.1 + Math.random() * 1.0, callbacks);
      } else if (roll < 0.75) {
        this.setFightPhase(fish, 'deep-dive', 1.8 + Math.random() * 0.8, callbacks);
      } else {
        this.setFightPhase(fish, 'headshake', 1.4 + Math.random() * 0.6, callbacks);
      }
    } else if (fish.speciesId === 'pickerel') {
      if (roll < 0.52) {
        fish.runDir *= Math.random() > 0.35 ? -1 : 1;
        this.setFightPhase(fish, 'headshake', 1.1 + Math.random() * 0.55, callbacks);
      } else {
        fish.runDir *= -1;
        this.setFightPhase(fish, 'power-run', 1.15 + Math.random() * 0.55, callbacks);
      }
    } else if (fish.speciesId === 'muskie') {
      if (roll < 0.35) {
        this.setFightPhase(fish, 'headshake', 1.5 + Math.random() * 0.7, callbacks);
      } else if (roll < 0.72) {
        this.setFightPhase(fish, 'deep-dive', 1.8 + Math.random() * 0.8, callbacks);
      } else {
        fish.runDir *= Math.random() > 0.4 ? -1 : 1;
        this.setFightPhase(fish, 'power-run', 1.5 + Math.random() * 0.8, callbacks);
      }
    } else {
      // smallmouth
      if (roll < 0.42) {
        fish.runDir *= Math.random() > 0.35 ? -1 : 1;
        this.setFightPhase(fish, 'power-run', 1.6 + Math.random() * 0.8, callbacks);
      } else if (roll < 0.74) {
        this.setFightPhase(fish, 'deep-dive', 1.5 + Math.random() * 0.7, callbacks);
      } else {
        this.setFightPhase(fish, 'headshake', 1.3 + Math.random() * 0.6, callbacks);
      }
    }
  }

  private updateFightFish(
    fish: ActiveFish,
    dt: number,
    tension: number,
    rodSidePull: number,
    rodLift: number,
    isReeling: boolean,
    dragSetting: number,
    dragSlipping: boolean,
    fightMode: FightMode,
    callbacks: FishUpdateCallbacks
  ): void {
    const spec = SPECIES[fish.speciesId];
    const boatBow = new THREE.Vector3(0, -0.5, 2.5);
    const toBoat = boatBow.clone().sub(fish.position);
    const dist = Math.hypot(toBoat.x, toBoat.z);
    const bottomY = getRiverbedHeight(fish.position.x, fish.position.z, this.spot.id);
    const staminaPct = Math.max(0, fish.stamina / fish.maxStamina);
    const isRealistic = fightMode === 'realistic';

    fish.fightPhaseTimer += dt;
    fish.breachCooldown = Math.max(0, fish.breachCooldown - dt);

    const counterFactor = rodSidePull * fish.runDir > 0.25 ? 0.56 : 1.0;
    const baseRun = spec.fightPower * (0.42 + staminaPct * 0.85) * counterFactor;
    let runStrength = baseRun;

    const awayYaw = Math.atan2(-toBoat.x, -toBoat.z);
    const towardYaw = Math.atan2(toBoat.x, toBoat.z);
    let lateralYaw = awayYaw + fish.runDir * (0.85 + Math.sin(fish.stateTimer * 1.7) * 0.25);

    const liftPump = rodLift > 0.2 ? rodLift * 0.85 : 0;
    const dragFactor = THREE.MathUtils.clamp((dragSetting - 0.12) / 0.55, 0.25, 1.35);
    let pullTowardBoat = dragSlipping
      ? -Math.max(0.8, runStrength * 1.15)
      : isReeling
        ? (1.1 + tension * 1.35) * dragFactor + liftPump - runStrength * 0.55
        : liftPump * 0.55 - runStrength * 0.72;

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
        callbacks.onSplash(fish.position.x, fish.position.z, fish.speciesId === 'pickerel' ? 1.1 : 1.55);
        callbacks.onBubbles?.(fish.position, 24, 0.75);

        if (fish.tailWalkPending && staminaPct > 0.14) {
          fish.tailWalkPending = false;
          fish.position.y = -0.14;
          fish.breachVy = fish.speciesId === 'pickerel' ? 3.2 + Math.random() * 0.6 : 4.2 + Math.random() * 0.9;
          fish.runDir *= Math.random() > 0.45 ? -1 : 1;
          callbacks.onTailWalk?.(fish);
          callbacks.onSplash(fish.position.x, fish.position.z, 1.35);
        } else {
          fish.position.y = -0.62;
          fish.breaching = false;
          if (isRealistic && fish.speciesId === 'pickerel') {
            this.setFightPhase(fish, 'headshake', 1.2 + Math.random() * 0.5, callbacks);
          } else {
            this.setFightPhase(fish, 'deep-dive', 1.8 + Math.random() * 0.8, callbacks);
          }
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
        if (isRealistic) {
          if (fish.speciesId === 'pickerel') {
            // Low erratic twisting surface skitter
            fish.breachVy = 3.7 + Math.random() * 0.9;
            fish.tailWalkPending = Math.random() < 0.28;
          } else if (fish.speciesId === 'muskie') {
            // Heavy gill-rattling leap (mid-size muskies)
            fish.breachVy = 4.9 + Math.random() * 1.0;
            fish.tailWalkPending = Math.random() < 0.18;
          } else {
            // Smallmouth premier aerial tail-walking leap
            fish.breachVy = 5.7 + Math.random() * 1.4;
            fish.tailWalkPending = Math.random() < 0.42;
          }
        } else {
          // Original Arcade leap math preserved verbatim
          fish.breachVy = 5.9 + Math.random() * 1.7;
          const canTailWalk =
            fish.speciesId === 'smallmouth' ||
            fish.speciesId === 'muskie' ||
            fish.speciesId === 'pickerel';
          fish.tailWalkPending = canTailWalk && Math.random() < 0.38;
        }
        fish.breachCount++;
        fish.breachCooldown = isRealistic
          ? 3.4 + Math.random() * 2.4
          : 2.8 + Math.random() * 2.2;
        this.setFightPhase(fish, 'breach', 2.0, callbacks);
        callbacks.onBreach(fish);
        callbacks.onSplash(fish.position.x, fish.position.z, fish.speciesId === 'pickerel' ? 1.05 : 1.45);
      }
    } else if (fish.fightPhase === 'station-hold') {
      // Realistic benthic station-hold (sturgeon) or dead-weight jaw clamp (muskie opening)
      if (rodLift > 0.25) {
        fish.fightPhaseTimer += dt * 1.2; // lifting rod breaks bottom grip 2.2× faster total
      }
      runStrength = baseRun * 0.22;
      pullTowardBoat = isReeling
        ? (rodLift > 0.25 ? 0.95 + liftPump * 0.9 : 0.25)
        : -0.08;
      const holdY =
        fish.speciesId === 'sturgeon'
          ? Math.min(-0.9, bottomY + 0.38 + liftPump * 0.6)
          : THREE.MathUtils.clamp(fish.position.y + (liftPump * 0.45 - 0.15) * dt, bottomY + 0.55, -0.95);
      fish.position.y = THREE.MathUtils.lerp(fish.position.y, holdY, Math.min(1, dt * 3.0));
      if (Math.random() < dt * 6) {
        callbacks.onBubbles?.(fish.position, 2, 0.3);
      }
      if (fish.fightPhaseTimer >= fish.fightPhaseDuration) {
        fish.isInitialHold = false;
        if (fish.speciesId === 'muskie') {
          this.setFightPhase(fish, 'headshake', 1.4 + Math.random() * 0.6, callbacks);
        } else {
          fish.runDir = Math.random() > 0.35 ? 1 : -1;
          this.setFightPhase(fish, 'power-run', 2.2 + Math.random() * 1.1, callbacks);
        }
      }
    } else if (fish.fightPhase === 'surface-roll') {
      // Heavy barrel-rolling (big muskie / sturgeon) or spent silver-flank surface roll (striped bass)
      runStrength = baseRun * (fish.speciesId === 'striped-bass' && staminaPct < 0.16 ? 0.28 : 0.65);
      pullTowardBoat *= fish.speciesId === 'striped-bass' && staminaPct < 0.16 ? 1.2 : 0.72;
      fish.position.y = THREE.MathUtils.lerp(fish.position.y, -0.24, Math.min(1, dt * 3.8));
      callbacks.onSurfaceChurn?.(fish.position.x, fish.position.z, 0.92);
      if (Math.random() < dt * 2.2) {
        callbacks.onSplash(fish.position.x, fish.position.z, 0.85);
      }
      if (fish.fightPhaseTimer >= fish.fightPhaseDuration) {
        if (fish.speciesId === 'striped-bass' && staminaPct < 0.16) {
          // Stay gently rolling near the surface until netted
          fish.fightPhaseTimer = 0;
        } else {
          this.setFightPhase(fish, 'deep-dive', 1.7 + Math.random() * 0.8, callbacks);
        }
      }
    } else if (fish.fightPhase === 'boatside-surge') {
      // Explosive "second wind" / "green at the boat" surge back away from the Lowe hull!
      runStrength = baseRun * 1.7;
      pullTowardBoat = -runStrength * 1.15;
      const surgeTargetY =
        fish.speciesId === 'pickerel'
          ? THREE.MathUtils.clamp(-0.95 + liftPump * 0.4, bottomY + 0.45, -0.55)
          : Math.min(-1.05, bottomY + 0.6);
      fish.position.y = THREE.MathUtils.lerp(fish.position.y, surgeTargetY, Math.min(1, dt * 4.5));
      if (Math.random() < dt * 16) {
        callbacks.onBubbles?.(fish.position, 4, 0.35);
      }
      if (fish.fightPhaseTimer >= fish.fightPhaseDuration) {
        if (fish.speciesId === 'pickerel') {
          this.setFightPhase(fish, 'headshake', 1.1 + Math.random() * 0.5, callbacks);
        } else {
          this.setFightPhase(fish, 'deep-dive', 1.6 + Math.random() * 0.7, callbacks);
        }
      }
    } else if (fish.fightPhase === 'deep-dive') {
      // Sound hard toward riverbed cobble & boulders; pump Rod Stick UP to break its hold!
      runStrength = baseRun * (isRealistic && fish.speciesId === 'perch' ? 0.52 : 0.95);
      if (isRealistic && fish.speciesId === 'sturgeon') {
        pullTowardBoat -= 0.72 * (rodLift > 0.25 ? 0.35 : 1.0);
      } else {
        pullTowardBoat -= 0.45 * (rodLift > 0.25 ? 0.35 : 1.0);
      }
      const diveTargetY = THREE.MathUtils.clamp(bottomY + 0.55 + liftPump * 1.35, bottomY + 0.45, -0.75);
      fish.position.y = THREE.MathUtils.lerp(fish.position.y, diveTargetY, Math.min(1, dt * 3.4));
      if (Math.random() < dt * 11) {
        callbacks.onBubbles?.(fish.position, 3, 0.32);
      }
      if (fish.fightPhaseTimer >= fish.fightPhaseDuration) {
        if (isRealistic) {
          this.transitionAfterRealisticPhase(fish, staminaPct, dist, callbacks);
        } else if (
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
      // Violent side-to-side thrashing testing rod counter-angles
      runStrength = baseRun * (isRealistic && fish.speciesId === 'perch' ? 0.52 : 1.1);
      if (Math.random() < dt * (isRealistic && fish.speciesId === 'perch' ? 3.2 : 1.9)) {
        fish.runDir *= -1;
      }
      const hsBaseY = isRealistic
        ? fish.speciesId === 'perch'
          ? Math.min(-0.9, bottomY + 0.85)
          : fish.speciesId === 'pickerel'
            ? THREE.MathUtils.clamp(-1.05, bottomY + 0.45, -0.65)
            : fish.speciesId === 'striped-bass'
              ? Math.min(-1.2, Math.max(bottomY + 0.7, -2.2))
              : -1.45
        : -1.45;
      const targetY = THREE.MathUtils.clamp(hsBaseY + liftPump * 0.9, bottomY + 0.45, -0.65);
      fish.position.y = THREE.MathUtils.lerp(fish.position.y, targetY, Math.min(1, dt * 2.8));
      if (fish.fightPhaseTimer >= fish.fightPhaseDuration) {
        if (isRealistic) {
          this.transitionAfterRealisticPhase(fish, staminaPct, dist, callbacks);
        } else if (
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
      // 'power-run': lateral sprint peeling drag off the reel!
      const speedMult = isRealistic
        ? fish.speciesId === 'striped-bass'
          ? 1.3
          : fish.speciesId === 'pickerel'
            ? 1.25
            : fish.speciesId === 'sturgeon'
              ? 0.65
              : fish.speciesId === 'perch'
                ? 0.52
                : 1.0
        : 1.0;
      runStrength = baseRun * 1.65 * speedMult;
      if (isRealistic && fish.speciesId === 'sturgeon') {
        pullTowardBoat -= 0.45 * (rodLift > 0.25 ? 0.35 : 1.0);
      }
      if (Math.random() < dt * (isRealistic && fish.speciesId === 'striped-bass' ? 0.2 : 0.45)) {
        fish.runDir *= -1;
      }
      if (Math.random() < dt * 10) {
        callbacks.onBubbles?.(fish.position, 2, 0.28);
      }
      const baseTargetY = isRealistic
        ? fish.speciesId === 'sturgeon'
          ? Math.min(-0.85, bottomY + 0.6)
          : fish.speciesId === 'perch'
            ? Math.min(-0.9, bottomY + 0.9)
            : fish.speciesId === 'striped-bass'
              ? THREE.MathUtils.clamp(-2.3 - Math.sin(fish.stateTimer * 1.1) * 0.55, bottomY + 0.65, -1.6)
              : fish.speciesId === 'pickerel'
                ? THREE.MathUtils.clamp(-1.15 - Math.sin(fish.stateTimer * 2.1) * 0.35, bottomY + 0.45, -0.72)
                : THREE.MathUtils.clamp(-1.6 - Math.sin(fish.stateTimer * 1.6) * 0.65, bottomY + 0.5, -0.7)
        : fish.speciesId === 'sturgeon'
          ? Math.min(-0.85, bottomY + 0.65)
          : dist < 8
            ? -0.95
            : THREE.MathUtils.clamp(-1.6 - Math.sin(fish.stateTimer * 1.6) * 0.65, bottomY + 0.5, -0.7);
      const targetY = THREE.MathUtils.clamp(baseTargetY + liftPump * 1.05, bottomY + 0.45, -0.68);
      fish.position.y = THREE.MathUtils.lerp(fish.position.y, targetY, Math.min(1, dt * 2.5));

      if (fish.fightPhaseTimer >= fish.fightPhaseDuration) {
        if (isRealistic) {
          this.transitionAfterRealisticPhase(fish, staminaPct, dist, callbacks);
        } else if (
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

    const hsFreqMult = isRealistic && fish.speciesId === 'striped-bass' ? 0.65 : 1.0;
    const shakeMult = fish.fightPhase === 'headshake' ? 1.6 : 1.0;
    fish.headingYaw = lerpAngle(
      fish.headingYaw,
      lateralYaw +
        Math.sin(fish.stateTimer * spec.headshakeFreq * hsFreqMult * shakeMult) *
          (fish.fightPhase === 'headshake' ? 0.52 : fish.fightPhase === 'station-hold' ? 0.08 : 0.3),
      dt * (fish.fightPhase === 'headshake' ? 11.5 : fish.fightPhase === 'station-hold' ? 3.2 : 7.5)
    );
    fish.swimPhase += dt * (fish.fightPhase === 'station-hold' ? 7 : 15 + runStrength * 6);
    this.animateBodyUndulation(
      fish,
      fish.fightPhase === 'station-hold' ? 0.55 : fish.fightPhase === 'headshake' ? 1.85 : 1.6,
      fish.fightPhase === 'station-hold' ? 0.16 : 0.85
    );

    const rig = this.rigs.get(fish.id);
    fish.mesh.position.copy(fish.position);

    let rollZ = Math.sin(fish.stateTimer * (fish.fightPhase === 'headshake' ? 14 : 8)) * 0.24;
    if (fish.breaching) {
      rollZ = Math.sin(fish.stateTimer * 22) * 0.65;
    } else if (fish.fightPhase === 'surface-roll') {
      rollZ =
        fish.speciesId === 'striped-bass' && staminaPct < 0.16
          ? 1.15 * (fish.runDir >= 0 ? 1 : -1) // Spent silver-flank side roll
          : fish.fightPhaseTimer * 5.2; // Heavy barrel-roll (muskie/sturgeon)
    } else if (isRealistic && fish.speciesId === 'perch') {
      rollZ = 0.42 * fish.runDir + Math.sin(fish.stateTimer * 16) * 0.14; // Sideways spine/gill flare drag
    }

    fish.mesh.rotation.set(
      fish.breaching
        ? -fish.breachVy * 0.14
        : fish.fightPhase === 'surface-surge'
          ? -0.45
          : fish.fightPhase === 'deep-dive'
            ? 0.36
            : fish.fightPhase === 'station-hold'
              ? 0.08
              : 0,
      fish.headingYaw + (rig ? rig.headCounterYaw : 0),
      rollZ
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
