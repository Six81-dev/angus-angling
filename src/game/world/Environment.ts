import * as THREE from 'three';
import { SpotConfig, SpotId, WeatherPreset } from '../types';
import { SPOTS } from '../data/spots';
import {
  getBarkPBR,
  getBridgeMasonryPBR,
  getMapleCutout,
  getRiverBoulderPBR,
  getRiverbedPBR,
  getSpruceCutout,
  getWeedCutout,
} from '../utils/AssetTextures';

export interface RockCollider {
  x: number;
  y: number;
  z: number;
  rx: number;
  ry: number;
  rz: number;
  topY: number;
}

export interface WeatherLightingSpec {
  sunDir: THREE.Vector3;
  sunColor: THREE.Color;
  sunIntensity: number;
  hemiSky: THREE.Color;
  hemiGround: THREE.Color;
  hemiIntensity: number;
  skyTop: THREE.Color;
  skyHorizon: THREE.Color;
  skyBottom: THREE.Color;
  cloudTint: THREE.Color;
  cloudOpacity: number;
  fogColor: THREE.Color;
  fogDensity: number;
  exposure: number;
  godRayOpacity: number;
  beaconIntensity: number;
}

const WEATHER_SPECS: Record<WeatherPreset, () => WeatherLightingSpec> = {
  dawn: () => ({
    sunDir: new THREE.Vector3(-0.62, 0.24, 0.74).normalize(),
    sunColor: new THREE.Color('#ffd096'),
    sunIntensity: 2.8,
    hemiSky: new THREE.Color('#96b4d4'),
    hemiGround: new THREE.Color('#3b4a3e'),
    hemiIntensity: 1.05,
    skyTop: new THREE.Color('#274775'),
    skyHorizon: new THREE.Color('#f2b98a'),
    skyBottom: new THREE.Color('#6b7b82'),
    cloudTint: new THREE.Color('#ffdfb8'),
    cloudOpacity: 0.42,
    fogColor: new THREE.Color('#cfa894'),
    fogDensity: 0.0046,
    exposure: 1.08,
    godRayOpacity: 0.42,
    beaconIntensity: 1.35,
  }),
  noon: () => ({
    sunDir: new THREE.Vector3(-0.34, 0.68, 0.65).normalize(),
    sunColor: new THREE.Color('#fff5e0'),
    sunIntensity: 3.15,
    hemiSky: new THREE.Color('#b6d8f5'),
    hemiGround: new THREE.Color('#425644'),
    hemiIntensity: 1.25,
    skyTop: new THREE.Color('#1f67b0'),
    skyHorizon: new THREE.Color('#bddbf2'),
    skyBottom: new THREE.Color('#6d9096'),
    cloudTint: new THREE.Color('#ffffff'),
    cloudOpacity: 0.36,
    fogColor: new THREE.Color('#b4d0e0'),
    fogDensity: 0.0032,
    exposure: 1.06,
    godRayOpacity: 0.56,
    beaconIntensity: 0.45,
  }),
  sunset: () => ({
    sunDir: new THREE.Vector3(0.55, 0.17, 0.81).normalize(),
    sunColor: new THREE.Color('#ff9d5c'),
    sunIntensity: 2.75,
    hemiSky: new THREE.Color('#8378a6'),
    hemiGround: new THREE.Color('#3b3228'),
    hemiIntensity: 0.92,
    skyTop: new THREE.Color('#1d335c'),
    skyHorizon: new THREE.Color('#eb8657'),
    skyBottom: new THREE.Color('#4d3c3b'),
    cloudTint: new THREE.Color('#ffb58a'),
    cloudOpacity: 0.48,
    fogColor: new THREE.Color('#b97e68'),
    fogDensity: 0.0044,
    exposure: 1.08,
    godRayOpacity: 0.34,
    beaconIntensity: 1.85,
  }),
  mist: () => ({
    sunDir: new THREE.Vector3(-0.22, 0.52, 0.82).normalize(),
    sunColor: new THREE.Color('#e6eef2'),
    sunIntensity: 1.9,
    hemiSky: new THREE.Color('#b9cad1'),
    hemiGround: new THREE.Color('#3b4a44'),
    hemiIntensity: 1.32,
    skyTop: new THREE.Color('#6c8491'),
    skyHorizon: new THREE.Color('#cbd8dc'),
    skyBottom: new THREE.Color('#5a7275'),
    cloudTint: new THREE.Color('#dce6ea'),
    cloudOpacity: 0.62,
    fogColor: new THREE.Color('#bccad0'),
    fogDensity: 0.0085,
    exposure: 1.04,
    godRayOpacity: 0.25,
    beaconIntensity: 2.1,
  }),
};

/**
 * Deterministic river wave surface height (y around 0).
 * Used identically by boat buoyancy, water shader sync, navigation buoys, and surface splashes.
 */
export function getWaterWaveHeight(x: number, z: number, time: number): number {
  const w1 = Math.sin(x * 0.24 - time * 1.15 + z * 0.11) * 0.045;
  const w2 = Math.cos(z * 0.33 - time * 0.88 - x * 0.16) * 0.032;
  const w3 = Math.sin((x + z) * 0.52 - time * 1.75) * 0.016;
  return w1 + w2 + w3;
}

/**
 * Deterministic riverbed elevation (always negative underwater, rising above 0 on banks).
 * Shared across terrain mesh, boulders, weeds, lure bottom collision, fish bounds, and Lowrance sonar.
 */
export function getRiverbedHeight(x: number, z: number, spotId: SpotId): number {
  const spot = SPOTS[spotId];
  const s = spot.depthSeed;

  // River banks rise sharply beyond z < -46 (behind boat) and z > 78 (far Fredericton shore)
  const farBankDist = z - 74;
  const nearBankDist = -42 - z;
  const baseMin = spot.minDepthM;
  const baseMax = spot.maxDepthM;
  const avg = (baseMin + baseMax) * 0.5;
  const amp = (baseMax - baseMin) * 0.5;

  // Deep central shipping channel around z = 24..48
  const channelProfile = Math.exp(-Math.pow((z - 34) / 28, 2));
  let depth = baseMin + channelProfile * (baseMax - baseMin);

  // Scour holes, gravel bars, and undulating granite shelf
  const n1 = Math.sin(x * 0.055 + s) * Math.cos(z * 0.068 - s * 0.7);
  const n2 = Math.sin((x - z) * 0.11 + s * 1.9) * 0.55;
  const n3 = Math.cos(x * 0.22 + z * 0.19 - s * 2.3) * 0.22;
  depth += (n1 * 0.58 + n2 * 0.36 + n3) * (amp * 0.75 + 0.35);

  // Subtle pier scour hole near Bill Thorpe bridge piers
  if (Math.abs(z - spot.bridgeZ) < 12) {
    const pierMod = Math.abs(Math.sin((x + 12) * 0.085));
    if (pierMod < 0.28) {
      depth += 1.35 * (1 - Math.abs(z - spot.bridgeZ) / 12);
    }
  }

  depth = Math.max(1.8, Math.min(avg + amp + 1.8, depth));
  let y = -depth;

  // Far bank slopes smoothly up into wooded New Brunswick shore
  if (farBankDist > 0) {
    y = Math.max(y, -depth + Math.pow(farBankDist / 16, 1.45) * 6.5);
  } else if (z > 58) {
    const t = (z - 58) / 16;
    y = THREE.MathUtils.lerp(y, -0.8, t * t);
  }

  // Near bank behind the boat
  if (nearBankDist > 0) {
    y = Math.max(y, -depth + Math.pow(nearBankDist / 15, 1.42) * 6.2);
  } else if (z < -26) {
    const t = (-26 - z) / 16;
    y = THREE.MathUtils.lerp(y, -0.9, t * t);
  }

  return y;
}

/** Deterministic fast PRNG for repeatable shorelines and underwater structures. */
function createSeededRng(seed: number): () => number {
  let s = Math.floor(seed * 100000) >>> 0;
  if (s === 0) s = 123456789;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

/** Finds the z coordinate along a riverbank where elevation reaches targetY. */
function findBankZ(
  x: number,
  targetY: number,
  startZ: number,
  stepZ: number,
  steps: number,
  spotId: SpotId
): number {
  let z = startZ;
  for (let i = 0; i < steps; i++) {
    if (getRiverbedHeight(x, z, spotId) >= targetY) {
      return z;
    }
    z += stepZ;
  }
  return startZ + stepZ * Math.floor(steps * 0.5);
}

/** Lightweight geometry merger preserving position, normal, and uv attributes. */
function mergeSimpleGeometries(geometries: THREE.BufferGeometry[]): THREE.BufferGeometry {
  let totalVerts = 0;
  let totalIndices = 0;

  const indexed = geometries.map((g) => {
    const pos = g.getAttribute('position') as THREE.BufferAttribute;
    const norm = g.getAttribute('normal') as THREE.BufferAttribute | undefined;
    const uv = g.getAttribute('uv') as THREE.BufferAttribute | undefined;
    if (!norm) g.computeVertexNormals();
    const idx = g.getIndex();
    totalVerts += pos.count;
    totalIndices += idx ? idx.count : pos.count;
    return { g, pos, uv, idx };
  });

  const positions = new Float32Array(totalVerts * 3);
  const normals = new Float32Array(totalVerts * 3);
  const uvs = new Float32Array(totalVerts * 2);
  const indices = new Uint32Array(totalIndices);

  let vOffset = 0;
  let iOffset = 0;

  for (const item of indexed) {
    const norm = item.g.getAttribute('normal') as THREE.BufferAttribute;
    const count = item.pos.count;
    for (let i = 0; i < count; i++) {
      const vo3 = (vOffset + i) * 3;
      const vo2 = (vOffset + i) * 2;
      positions[vo3] = item.pos.getX(i);
      positions[vo3 + 1] = item.pos.getY(i);
      positions[vo3 + 2] = item.pos.getZ(i);
      normals[vo3] = norm.getX(i);
      normals[vo3 + 1] = norm.getY(i);
      normals[vo3 + 2] = norm.getZ(i);
      if (item.uv) {
        uvs[vo2] = item.uv.getX(i);
        uvs[vo2 + 1] = item.uv.getY(i);
      }
    }

    if (item.idx) {
      for (let i = 0; i < item.idx.count; i++) {
        indices[iOffset + i] = item.idx.getX(i) + vOffset;
      }
      iOffset += item.idx.count;
    } else {
      for (let i = 0; i < count; i++) {
        indices[iOffset + i] = vOffset + i;
      }
      iOffset += count;
    }

    vOffset += count;
    item.g.dispose();
  }

  const merged = new THREE.BufferGeometry();
  merged.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  merged.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  merged.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  merged.setIndex(new THREE.BufferAttribute(indices, 1));
  merged.computeBoundingSphere();
  return merged;
}

/** Creates a slightly cupped botanical card anchored at bottom-center (0, 0, 0). */
function createCuppedCard(
  width: number,
  height: number,
  cupDepth = 0.22,
  archBack = 0.14
): THREE.BufferGeometry {
  const geo = new THREE.PlaneGeometry(width, height, 2, 2);
  geo.translate(0, height * 0.5, 0);
  const pos = geo.getAttribute('position') as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const nx = x / (width * 0.5);
    const ny = y / height;
    // Soft transverse cup + subtle organic droop along the tip
    const z = -nx * nx * cupDepth - ny * ny * archBack;
    pos.setZ(i, z);
  }
  pos.needsUpdate = true;
  geo.computeVertexNormals();
  return geo;
}

/** Multi-tier crossed white spruce bough crown (zero cones!). */
function createSpruceCrownGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const tiers = [
    { y: 1.55, count: 4, yawOffset: 0.0, tilt: 1.12, w: 4.9, h: 3.8, rad: 0.12 },
    { y: 3.05, count: 4, yawOffset: Math.PI * 0.25, tilt: 0.96, w: 4.25, h: 3.55, rad: 0.1 },
    { y: 4.55, count: 4, yawOffset: 0.18, tilt: 0.8, w: 3.5, h: 3.2, rad: 0.08 },
    { y: 6.05, count: 3, yawOffset: Math.PI * 0.35, tilt: 0.6, w: 2.65, h: 2.8, rad: 0.06 },
    { y: 7.35, count: 3, yawOffset: 0.9, tilt: 0.38, w: 1.9, h: 2.45, rad: 0.04 },
  ];

  for (const t of tiers) {
    for (let k = 0; k < t.count; k++) {
      const yaw = t.yawOffset + (k * Math.PI * 2) / t.count + (k % 2 === 0 ? 0.08 : -0.07);
      const card = createCuppedCard(t.w, t.h, 0.28, 0.22);
      // Tilt card outward away from vertical trunk so wide needle spray fans out
      card.rotateX(t.tilt);
      card.translate(0, 0, t.rad);
      card.rotateY(yaw);
      card.translate(0, t.y, 0);
      parts.push(card);
    }
  }

  // Crossed pointed spire leader boughs at top
  for (let k = 0; k < 2; k++) {
    const tip = createCuppedCard(1.55, 2.5, 0.12, 0.04);
    tip.rotateY(k * Math.PI * 0.5 + 0.3);
    tip.translate(0, 8.2, 0);
    parts.push(tip);
  }

  return mergeSimpleGeometries(parts);
}

/** Lush spreading sugar maple crown made of crossed alpha-cutout branch sprays (zero icosahedrons!). */
function createMapleCrownGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];

  // Lower outer spreading skirt sprays
  for (let k = 0; k < 5; k++) {
    const yaw = (k * Math.PI * 2) / 5 + 0.15;
    const card = createCuppedCard(4.8, 4.15, 0.32, 0.25);
    card.rotateX(0.95 + (k % 2) * 0.1);
    card.translate(0, 0, 0.32);
    card.rotateY(yaw);
    card.translate(0, 4.2 + (k % 2) * 0.28, 0);
    parts.push(card);
  }

  // Mid-upper billowing sprays
  for (let k = 0; k < 4; k++) {
    const yaw = Math.PI * 0.22 + (k * Math.PI * 2) / 4;
    const card = createCuppedCard(4.6, 4.05, 0.3, 0.18);
    card.rotateX(0.56);
    card.translate(0, 0, 0.18);
    card.rotateY(yaw);
    card.translate(0, 5.5 + (k % 2) * 0.35, 0);
    parts.push(card);
  }

  // Crossed upright interior canopy cards so crown reads full from every azimuth
  for (let k = 0; k < 3; k++) {
    const card = createCuppedCard(4.3, 4.1, 0.22, 0.08);
    card.rotateX(0.18);
    card.rotateY((k * Math.PI) / 3 + 0.4);
    card.translate(0, 5.4, 0);
    parts.push(card);
  }

  return mergeSimpleGeometries(parts);
}

/** Multi-part tapered tree trunk with forked upper scaffold limbs (bottom anchored at y = 0). */
function createMapleTrunkGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const main = new THREE.CylinderGeometry(0.15, 0.44, 6.4, 7);
  main.translate(0, 3.2, 0);
  parts.push(main);

  // Subtle root flare skirt buried firmly into the bank slope
  const flare = new THREE.CylinderGeometry(0.42, 0.68, 1.3, 7);
  flare.translate(0, 0.55, 0);
  parts.push(flare);

  // Three diverging scaffold limbs rising into the maple canopy
  for (let k = 0; k < 3; k++) {
    const yaw = (k * Math.PI * 2) / 3 + 0.35;
    const limb = new THREE.CylinderGeometry(0.065, 0.14, 3.1, 5);
    limb.translate(0, 1.55, 0);
    limb.rotateZ(0.48 + (k % 2) * 0.1);
    limb.rotateY(yaw);
    limb.translate(0, 3.45 + (k % 2) * 0.25, 0);
    parts.push(limb);
  }

  return mergeSimpleGeometries(parts);
}

/** Tall tapered white spruce trunk with flared root base (bottom anchored at y = 0). */
function createSpruceTrunkGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const shaft = new THREE.CylinderGeometry(0.06, 0.38, 10.6, 7);
  shaft.translate(0, 5.3, 0);
  parts.push(shaft);

  const flare = new THREE.CylinderGeometry(0.36, 0.56, 1.2, 7);
  flare.translate(0, 0.5, 0);
  parts.push(flare);

  return mergeSimpleGeometries(parts);
}

type BoulderStyle = 'granite' | 'shale' | 'erratic';

/**
 * Creates an angular, fractured river boulder with cleavage planes, ridged craggy noise,
 * horizontal bedding strata (for shale), box-projected UVs (zero polar pinching/seams),
 * flattened bedded underside, and AO/moisture/moss vertex shading.
 */
function createSculptedBoulderGeometry(
  seed: number,
  style: BoulderStyle = 'granite',
  flattenY = 0.68
): THREE.BufferGeometry {
  const baseGeo = new THREE.IcosahedronGeometry(0.95, 3);
  const pos = baseGeo.getAttribute('position') as THREE.BufferAttribute;
  const v = new THREE.Vector3();
  const dir = new THREE.Vector3();

  // Deterministic cleavage / fracture planes that shear organic rock facets
  const planeCount = style === 'shale' ? 4 : style === 'erratic' ? 3 : 4;
  const planes: Array<{ n: THREE.Vector3; dist: number; power: number }> = [];
  for (let p = 0; p < planeCount; p++) {
    const theta = (seed * 3.17 + p * 2.13) % (Math.PI * 2);
    const phi = 0.35 + ((Math.sin(seed * 7.3 + p * 4.9) * 0.5 + 0.5) * 1.15);
    const n = new THREE.Vector3(
      Math.sin(phi) * Math.cos(theta),
      Math.cos(phi) * (style === 'shale' ? 1.4 : 0.72),
      Math.sin(phi) * Math.sin(theta)
    ).normalize();
    const dist =
      style === 'shale'
        ? 0.54 + (Math.sin(seed * 5.1 + p * 3.3) * 0.5 + 0.5) * 0.22
        : 0.62 + (Math.cos(seed * 4.7 + p * 2.8) * 0.5 + 0.5) * 0.22;
    planes.push({ n, dist, power: style === 'shale' ? 0.76 : 0.62 });
  }

  // Record relative indentation for natural crevice ambient occlusion
  const aoFactor = new Float32Array(pos.count);

  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i);
    dir.copy(v).normalize();

    // Multi-octave ridged noise for crisp crags and ledges
    const w1 = 1.0 - Math.abs(Math.sin(dir.x * 2.8 + seed) * Math.cos(dir.z * 2.5 - seed * 0.7));
    const w2 = 1.0 - Math.abs(Math.sin((dir.y + dir.x * 0.8) * 5.2 + seed * 1.9));
    const w3 = Math.cos(dir.z * 8.4 - dir.y * 6.9 + seed * 2.7);

    // Subtle horizontal bedding ledges on fractured river shale
    const strata =
      style === 'shale'
        ? Math.sin(dir.y * 13.5 + dir.x * 1.8 + seed) * 0.055
        : Math.sin(dir.y * 7.2 + seed * 0.5) * 0.022;

    let r =
      0.92 *
      (0.86 +
        w1 * (style === 'erratic' ? 0.22 : 0.16) +
        w2 * 0.095 +
        w3 * 0.04 +
        strata);

    // Apply angular rock aspect variation
    const sx = style === 'shale' ? 1.18 : style === 'erratic' ? 0.96 : 1.08;
    const sz = style === 'shale' ? 1.04 : style === 'erratic' ? 1.12 : 0.96;

    let x = dir.x * r * sx;
    let y = dir.y * r * flattenY;
    let z = dir.z * r * sz;

    // Shear against fracture cleavage planes
    const pt = v.set(x, y, z);
    let maxCut = 0;
    for (let p = 0; p < planes.length; p++) {
      const pl = planes[p];
      const d = pt.dot(pl.n);
      if (d > pl.dist) {
        const cut = (d - pl.dist) * pl.power;
        pt.addScaledVector(pl.n, -cut);
        if (cut > maxCut) maxCut = cut;
      }
    }
    x = pt.x;
    y = pt.y;
    z = pt.z;

    // Flatten underside softly so rocks bed solidly in riverbed cobble
    if (y < -0.24) {
      y = -0.24 + (y + 0.24) * 0.28;
    }

    pos.setXYZ(i, x, y, z);
    const radial = Math.hypot(x, y, z);
    aoFactor[i] = THREE.MathUtils.clamp(0.76 + (radial - 0.58) * 0.55 - maxCut * 0.32, 0.56, 1.08);
  }

  // Convert to non-indexed geometry for crisp box-projected per-triangle UVs (zero polar seam/pinching)
  baseGeo.setAttribute('aAo', new THREE.BufferAttribute(aoFactor, 1));
  const geo = baseGeo.toNonIndexed();
  baseGeo.dispose();

  geo.computeVertexNormals();

  const gPos = geo.getAttribute('position') as THREE.BufferAttribute;
  const gNorm = geo.getAttribute('normal') as THREE.BufferAttribute;
  const gAo = geo.getAttribute('aAo') as THREE.BufferAttribute;
  const uvs = new Float32Array(gPos.count * 2);
  const colors = new Float32Array(gPos.count * 3);

  const uvScale = 0.75;
  const cBottom = new THREE.Color('#32332e'); // Dark wet bedded base
  const cMid = new THREE.Color('#8c877c');    // Flecked granite stone midtone
  const cMoss = new THREE.Color('#556944');   // Olive-green submerged river moss/algae
  const tmpCol = new THREE.Color();

  for (let i = 0; i < gPos.count; i += 3) {
    // Choose dominant triangle normal axis for consistent, distortion-free triplanar box projection
    const nx = Math.abs(gNorm.getX(i) + gNorm.getX(i + 1) + gNorm.getX(i + 2));
    const ny = Math.abs(gNorm.getY(i) + gNorm.getY(i + 1) + gNorm.getY(i + 2));
    const nz = Math.abs(gNorm.getZ(i) + gNorm.getZ(i + 1) + gNorm.getZ(i + 2));

    for (let k = 0; k < 3; k++) {
      const idx = i + k;
      const px = gPos.getX(idx);
      const py = gPos.getY(idx);
      const pz = gPos.getZ(idx);

      if (ny >= nx && ny >= nz) {
        uvs[idx * 2] = px * uvScale + seed * 0.13;
        uvs[idx * 2 + 1] = pz * uvScale - seed * 0.09;
      } else if (nx >= ny && nx >= nz) {
        uvs[idx * 2] = pz * uvScale + seed * 0.11;
        uvs[idx * 2 + 1] = py * uvScale + seed * 0.07;
      } else {
        uvs[idx * 2] = px * uvScale - seed * 0.07;
        uvs[idx * 2 + 1] = py * uvScale + seed * 0.13;
      }

      const vNy = gNorm.getY(idx);
      const ao = gAo.getX(idx);
      if (vNy >= 0.0) {
        const mossMask = THREE.MathUtils.smoothstep(vNy, 0.34, 0.9);
        tmpCol.copy(cMid).lerp(cMoss, mossMask * (style === 'shale' ? 0.58 : 0.44));
      } else {
        tmpCol.copy(cMid).lerp(cBottom, Math.min(1, -vNy * 1.15));
      }
      tmpCol.multiplyScalar(ao);
      colors[idx * 3] = tmpCol.r;
      colors[idx * 3 + 1] = tmpCol.g;
      colors[idx * 3 + 2] = tmpCol.b;
    }
  }

  geo.deleteAttribute('aAo');
  geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  return geo;
}

/** Builds a gnarled curved submerged driftwood log with a forked side stub branch. */
function createDriftwoodGeometry(
  len: number,
  radius: number,
  rng: () => number
): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const bow = (rng() - 0.5) * 0.95;
  const arch = (rng() - 0.3) * 0.42;
  const curve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(-len * 0.5, 0.02, -bow * 0.35),
    new THREE.Vector3(-len * 0.22, arch * 0.55, bow * 0.52),
    new THREE.Vector3(len * 0.18, -arch * 0.25, bow * 0.24),
    new THREE.Vector3(len * 0.5, 0.08 + arch * 0.2, -bow * 0.45),
  ]);

  const segs = 16;
  const radSegs = 8;
  const main = new THREE.TubeGeometry(curve, segs, radius, radSegs, false);

  // Taper main log organically from root butt to weathered tip
  const mPos = main.getAttribute('position') as THREE.BufferAttribute;
  for (let s = 0; s <= segs; s++) {
    const t = s / segs;
    const center = curve.getPointAt(t);
    const gnarl = 1.0 + Math.sin(t * Math.PI * 5.0) * 0.08;
    const taper = THREE.MathUtils.lerp(1.18, 0.58, t) * gnarl;
    for (let j = 0; j <= radSegs; j++) {
      const idx = s * (radSegs + 1) + j;
      const vx = mPos.getX(idx) - center.x;
      const vy = mPos.getY(idx) - center.y;
      const vz = mPos.getZ(idx) - center.z;
      mPos.setXYZ(idx, center.x + vx * taper, center.y + vy * taper, center.z + vz * taper);
    }
  }
  mPos.needsUpdate = true;
  main.computeVertexNormals();
  parts.push(main);

  // Rounded weathered end caps
  const startCap = new THREE.SphereGeometry(radius * 1.12, 7, 5);
  const p0 = curve.getPointAt(0);
  startCap.translate(p0.x, p0.y, p0.z);
  parts.push(startCap);

  const endCap = new THREE.SphereGeometry(radius * 0.56, 7, 5);
  const p1 = curve.getPointAt(1);
  endCap.translate(p1.x, p1.y, p1.z);
  parts.push(endCap);

  // Forked side stub branch
  const forkT = 0.34 + rng() * 0.34;
  const forkOrigin = curve.getPointAt(forkT);
  const forkSide = rng() > 0.5 ? 1 : -1;
  const forkLen = 0.95 + rng() * 1.05;
  const stubCurve = new THREE.CatmullRomCurve3([
    forkOrigin.clone(),
    forkOrigin
      .clone()
      .add(new THREE.Vector3(forkLen * 0.45, 0.28 + rng() * 0.25, forkSide * forkLen * 0.42)),
    forkOrigin
      .clone()
      .add(new THREE.Vector3(forkLen * 0.85, 0.42 + rng() * 0.38, forkSide * forkLen * 0.8)),
  ]);
  const stubSegs = 8;
  const stubRadSegs = 6;
  const stub = new THREE.TubeGeometry(stubCurve, stubSegs, radius * 0.48, stubRadSegs, false);
  const sPos = stub.getAttribute('position') as THREE.BufferAttribute;
  for (let s = 0; s <= stubSegs; s++) {
    const t = s / stubSegs;
    const center = stubCurve.getPointAt(t);
    const taper = THREE.MathUtils.lerp(1.0, 0.32, t);
    for (let j = 0; j <= stubRadSegs; j++) {
      const idx = s * (stubRadSegs + 1) + j;
      sPos.setXYZ(
        idx,
        center.x + (sPos.getX(idx) - center.x) * taper,
        center.y + (sPos.getY(idx) - center.y) * taper,
        center.z + (sPos.getZ(idx) - center.z) * taper
      );
    }
  }
  sPos.needsUpdate = true;
  stub.computeVertexNormals();
  parts.push(stub);

  return mergeSimpleGeometries(parts);
}

/** Crossed alpha-cutout Vallisneria & feathery milfoil weed clump (3 arched vertical planes). */
function createWeedClumpGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  for (let k = 0; k < 3; k++) {
    const card = new THREE.PlaneGeometry(1.18, 2.15, 2, 5);
    card.translate(0, 1.075, 0);
    const pos = card.getAttribute('position') as THREE.BufferAttribute;
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      const y = pos.getY(i);
      const ny = y / 2.15;
      // Slight gentle fan curve so blades catch underwater sunlight from every angle
      const curveZ = Math.sin(ny * Math.PI * 0.85) * 0.14 + Math.abs(x) * 0.09;
      pos.setZ(i, curveZ);
    }
    pos.needsUpdate = true;
    card.computeVertexNormals();
    card.rotateY((k * Math.PI) / 3);
    parts.push(card);
  }
  return mergeSimpleGeometries(parts);
}

/** Procedural boardwalk plank canvas texture for the Bill Thorpe Walking Bridge deck. */
function createBoardwalkDeckTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#5c4e3e';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    const plankCount = 32;
    const pw = canvas.width / plankCount;
    for (let i = 0; i < plankCount; i++) {
      const shade = 72 + ((i * 37) % 28);
      const green = shade - 10;
      const blue = shade - 24;
      ctx.fillStyle = `rgb(${shade}, ${green}, ${blue})`;
      ctx.fillRect(i * pw + 1, 0, pw - 2, canvas.height);
      ctx.fillStyle = 'rgba(28, 22, 16, 0.55)';
      ctx.fillRect(i * pw, 0, 1.2, canvas.height);
      // Subtle weathered grain streaks
      ctx.fillStyle = 'rgba(210, 190, 165, 0.08)';
      ctx.fillRect(i * pw + 3, (i * 19) % 80, pw - 6, 36);
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(22, 1);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

/** Creates a pitched gable roof prism (ExtrudeGeometry) running along Z. */
function createPitchedRoofGeometry(width: number, height: number, length: number): THREE.BufferGeometry {
  const shape = new THREE.Shape();
  shape.moveTo(-width * 0.5, 0);
  shape.lineTo(0, height);
  shape.lineTo(width * 0.5, 0);
  shape.closePath();
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: length,
    bevelEnabled: false,
  });
  geo.translate(0, 0, -length * 0.5);
  geo.computeVertexNormals();
  return geo;
}

/** Creates a pointed Gothic lancet arch panel for Christ Church Cathedral windows. */
function createLancetWindowGeometry(width: number, height: number): THREE.BufferGeometry {
  const shape = new THREE.Shape();
  const hw = width * 0.5;
  const springY = height * 0.62;
  shape.moveTo(-hw, 0);
  shape.lineTo(-hw, springY);
  shape.quadraticCurveTo(-hw * 0.9, height * 0.88, 0, height);
  shape.quadraticCurveTo(hw * 0.9, height * 0.88, hw, springY);
  shape.lineTo(hw, 0);
  shape.closePath();
  return new THREE.ShapeGeometry(shape, 8);
}

interface WeedUniforms {
  uTime: { value: number };
  uCurrent: { value: number };
  uSunColor: { value: THREE.Color };
  uWaterTint: { value: THREE.Color };
  uFogColor: { value: THREE.Color };
  uFogDensity: { value: number };
  uUnderwaterMode: { value: number };
}

interface BuoyEntry {
  group: THREE.Group;
  baseX: number;
  baseZ: number;
  phase: number;
  beaconMat: THREE.MeshStandardMaterial;
}

interface OspreyEntry {
  group: THREE.Group;
  leftWing: THREE.Group;
  rightWing: THREE.Group;
  centerX: number;
  centerZ: number;
  radiusX: number;
  radiusZ: number;
  altitude: number;
  speed: number;
  phase: number;
  flapRate: number;
  flapPhase: number;
}

export class Environment {
  public readonly group = new THREE.Group();
  public readonly sunLight: THREE.DirectionalLight;
  public readonly hemiLight: THREE.HemisphereLight;
  public readonly fillLight: THREE.DirectionalLight;

  private readonly scene: THREE.Scene;
  private readonly renderer: THREE.WebGLRenderer;
  private readonly pmrem: THREE.PMREMGenerator;
  private envRenderTarget: THREE.WebGLRenderTarget | null = null;

  private skyMesh!: THREE.Mesh;
  private skyUniforms!: Record<string, THREE.IUniform>;
  private waterMesh!: THREE.Mesh;
  private waterUniforms!: Record<string, THREE.IUniform>;
  private riverbedMesh!: THREE.Mesh;
  private riverbedUniforms!: Record<string, THREE.IUniform>;
  private godRaysGroup = new THREE.Group();
  private godRayUniforms!: Record<string, THREE.IUniform>;

  private structureGroup = new THREE.Group();
  private weedUniforms: WeedUniforms;
  private foliageUniforms!: Record<string, THREE.IUniform>;

  private bridgeGroup = new THREE.Group();
  private bridgeLampMaterials: THREE.MeshStandardMaterial[] = [];
  private cathedralGroup = new THREE.Group();
  private cathedralWindowMats: THREE.MeshStandardMaterial[] = [];
  private lighthouseGroup = new THREE.Group();
  private lighthouseLanternMat!: THREE.MeshStandardMaterial;
  private shoreGroup = new THREE.Group();
  private buoysGroup = new THREE.Group();
  private buoys: BuoyEntry[] = [];
  private ospreysGroup = new THREE.Group();
  private ospreys: OspreyEntry[] = [];

  // Shared reusable geometries for deterministic shoreline rebuilds
  private spruceTrunkGeo!: THREE.BufferGeometry;
  private spruceCrownGeo!: THREE.BufferGeometry;
  private mapleTrunkGeo!: THREE.BufferGeometry;
  private mapleCrownGeo!: THREE.BufferGeometry;
  private spruceTrunkMat!: THREE.MeshStandardMaterial;
  private mapleTrunkMat!: THREE.MeshStandardMaterial;
  private spruceFoliageMat!: THREE.ShaderMaterial;
  private mapleFoliageMat!: THREE.ShaderMaterial;
  private riprapGeo!: THREE.BufferGeometry;
  private riprapMat!: THREE.MeshStandardMaterial;

  // Shared sculpted underwater geometries
  private boulderGeoA!: THREE.BufferGeometry;
  private boulderGeoB!: THREE.BufferGeometry;
  private boulderGeoC!: THREE.BufferGeometry;
  private boulderMat!: THREE.MeshStandardMaterial;
  private rockColliders: RockCollider[] = [];
  private logMat!: THREE.MeshStandardMaterial;
  private weedClumpGeo!: THREE.BufferGeometry;
  private weedMat!: THREE.ShaderMaterial;

  private siltPoints!: THREE.Points;
  private siltBasePositions!: Float32Array;
  private bubblePoints!: THREE.Points;
  private bubbleVelocities!: Float32Array;

  private splashDroplets!: THREE.Points;
  private dropletVelocities!: Float32Array;
  private dropletAges!: Float32Array;
  private dropletLifetimes!: Float32Array;
  private dropletCursor = 0;
  private foamPlumes: {
    sprite: THREE.Sprite;
    age: number;
    life: number;
    startScale: number;
    endScale: number;
    vx: number;
    vz: number;
  }[] = [];
  private foamPlumeCursor = 0;
  private surfaceFxTex!: THREE.CanvasTexture;
  private dropletTex!: THREE.CanvasTexture;
  private splashSlots: THREE.Vector4[] = [
    new THREE.Vector4(0, 16, 99, 0),
    new THREE.Vector4(0, 16, 99, 0),
    new THREE.Vector4(0, 16, 99, 0),
    new THREE.Vector4(0, 16, 99, 0),
  ];
  private splashCursor = 0;
  private fishBoilVec = new THREE.Vector4(0, 0, 0, 1.5);

  private currentSpot: SpotConfig = SPOTS['walking-bridge'];
  private currentWeather: WeatherPreset = 'dawn';
  private weatherSpec: WeatherLightingSpec;
  private surfaceFog: THREE.FogExp2;
  private underwaterFog: THREE.FogExp2;
  private elapsedTime = 0;

  constructor(scene: THREE.Scene, renderer: THREE.WebGLRenderer) {
    this.scene = scene;
    this.renderer = renderer;
    this.pmrem = new THREE.PMREMGenerator(renderer);
    this.pmrem.compileEquirectangularShader();

    this.weatherSpec = WEATHER_SPECS.dawn();
    this.surfaceFog = new THREE.FogExp2(
      this.weatherSpec.fogColor,
      this.weatherSpec.fogDensity
    );
    this.underwaterFog = new THREE.FogExp2(
      new THREE.Color(this.currentSpot.underwaterFogHex),
      this.currentSpot.underwaterFogDensity
    );
    this.scene.fog = this.surfaceFog;
    this.scene.background = this.weatherSpec.skyHorizon.clone();

    this.weedUniforms = {
      uTime: { value: 0 },
      uCurrent: { value: this.currentSpot.currentSpeed },
      uSunColor: { value: this.weatherSpec.sunColor.clone() },
      uWaterTint: { value: new THREE.Color(this.currentSpot.underwaterFogHex) },
      uFogColor: { value: this.weatherSpec.fogColor.clone() },
      uFogDensity: { value: this.weatherSpec.fogDensity },
      uUnderwaterMode: { value: 0.0 },
    };

    // Primary directional sun light
    this.sunLight = new THREE.DirectionalLight(
      this.weatherSpec.sunColor,
      this.weatherSpec.sunIntensity
    );
    this.sunLight.position.copy(this.weatherSpec.sunDir).multiplyScalar(110);
    this.sunLight.castShadow = true;
    this.sunLight.shadow.mapSize.set(2048, 2048);
    this.sunLight.shadow.camera.near = 20;
    this.sunLight.shadow.camera.far = 230;
    const d = 48;
    this.sunLight.shadow.camera.left = -d;
    this.sunLight.shadow.camera.right = d;
    this.sunLight.shadow.camera.top = d;
    this.sunLight.shadow.camera.bottom = -d;
    this.sunLight.shadow.bias = -0.0005;
    this.scene.add(this.sunLight);

    // Sky/ground hemisphere fill
    this.hemiLight = new THREE.HemisphereLight(
      this.weatherSpec.hemiSky,
      this.weatherSpec.hemiGround,
      this.weatherSpec.hemiIntensity
    );
    this.scene.add(this.hemiLight);

    // Subtle cool water bounce fill light from below-front so metallic red hull pops
    this.fillLight = new THREE.DirectionalLight('#6cb5c9', 0.48);
    this.fillLight.position.set(16, -4, -18);
    this.scene.add(this.fillLight);

    this.initSharedAssets();
    this.buildSkyDome();
    this.buildWaterSurface();
    this.buildRiverbed();
    this.buildUnderwaterGodRays();
    this.buildUnderwaterParticles();
    this.buildSurfaceFx();
    this.buildBillThorpeWalkingBridge();
    this.buildFrederictonCathedralAndSkyline();
    this.buildFrederictonLighthouse();
    this.buildNavigationBuoys();
    this.buildRiverOspreys();

    this.group.add(this.structureGroup);
    this.group.add(this.bridgeGroup);
    this.group.add(this.cathedralGroup);
    this.group.add(this.lighthouseGroup);
    this.group.add(this.shoreGroup);
    this.group.add(this.buoysGroup);
    this.group.add(this.ospreysGroup);
    this.group.add(this.godRaysGroup);
    this.scene.add(this.group);

    this.applySpot(this.currentSpot.id);
    this.applyWeather('dawn');
  }

  private initSharedAssets(): void {
    // Shared foliage uniforms updated every frame & weather change
    this.foliageUniforms = {
      uTime: { value: 0 },
      uSunDir: { value: this.weatherSpec.sunDir.clone() },
      uSunColor: { value: this.weatherSpec.sunColor.clone() },
      uHemiSky: { value: this.weatherSpec.hemiSky.clone() },
      uHemiGround: { value: this.weatherSpec.hemiGround.clone() },
      uFogColor: { value: this.weatherSpec.fogColor.clone() },
      uFogDensity: { value: this.weatherSpec.fogDensity },
    };

    const makeFoliageMat = (
      map: THREE.Texture,
      alphaTest: number,
      swayScale: number,
      edgeDarken: number
    ): THREE.ShaderMaterial =>
      new THREE.ShaderMaterial({
        uniforms: {
          uMap: { value: map },
          uAlphaTest: { value: alphaTest },
          uSwayScale: { value: swayScale },
          uEdgeDarken: { value: edgeDarken },
          uTime: this.foliageUniforms.uTime,
          uSunDir: this.foliageUniforms.uSunDir,
          uSunColor: this.foliageUniforms.uSunColor,
          uHemiSky: this.foliageUniforms.uHemiSky,
          uHemiGround: this.foliageUniforms.uHemiGround,
          uFogColor: this.foliageUniforms.uFogColor,
          uFogDensity: this.foliageUniforms.uFogDensity,
        },
        side: THREE.DoubleSide,
        vertexShader: /* glsl */ `
          uniform float uTime;
          uniform float uSwayScale;
          varying vec2 vUv;
          varying vec3 vWorldPos;
          varying vec3 vWorldNormal;
          varying vec3 vTint;

          void main() {
            vUv = uv;
            #ifdef USE_INSTANCING_COLOR
              vTint = instanceColor;
            #else
              vTint = vec3(1.0);
            #endif

            vec3 pos = position;
            vec4 instOrigin = modelMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0);
            float phase = instOrigin.x * 0.21 + instOrigin.z * 0.17;
            // Anchor card bottoms to trunk while tips flutter smoothly in river breeze
            float swayWeight = pow(clamp(uv.y, 0.0, 1.0), 1.45) * clamp((pos.y - 1.2) * 0.18, 0.2, 1.2);
            float gust = sin(uTime * 1.15 + phase) + 0.45 * sin(uTime * 2.4 + phase * 1.9 + pos.x * 0.5);
            pos.x += gust * 0.16 * uSwayScale * swayWeight;
            pos.z += cos(uTime * 0.92 + phase * 1.3) * 0.09 * uSwayScale * swayWeight;

            vec4 wp = modelMatrix * instanceMatrix * vec4(pos, 1.0);
            vWorldPos = wp.xyz;
            mat3 nm = mat3(modelMatrix) * mat3(instanceMatrix);
            vWorldNormal = normalize(nm * normal);
            gl_Position = projectionMatrix * viewMatrix * wp;
          }
        `,
        fragmentShader: /* glsl */ `
          uniform sampler2D uMap;
          uniform float uAlphaTest;
          uniform float uEdgeDarken;
          uniform vec3 uSunDir;
          uniform vec3 uSunColor;
          uniform vec3 uHemiSky;
          uniform vec3 uHemiGround;
          uniform vec3 uFogColor;
          uniform float uFogDensity;
          varying vec2 vUv;
          varying vec3 vWorldPos;
          varying vec3 vWorldNormal;
          varying vec3 vTint;

          void main() {
            vec4 tex = texture2D(uMap, vUv);
            if (tex.a < uAlphaTest) discard;

            vec3 albedo = tex.rgb * vTint;
            // Trim tiny pale fringe pixels along cut-out needle/leaf silhouettes
            float alphaEdge = smoothstep(uAlphaTest, min(0.95, uAlphaTest + 0.45), tex.a);
            albedo *= mix(uEdgeDarken, 1.0, alphaEdge);

            vec3 N = normalize(vWorldNormal);
            if (!gl_FrontFacing) N = -N;
            vec3 L = normalize(uSunDir);
            vec3 V = normalize(cameraPosition - vWorldPos);

            // Soft wrap diffuse + warm backlit leaf translucency
            float wrapDiff = max((dot(N, L) + 0.55) / 1.55, 0.0);
            float backlit = pow(max(dot(-V, L), 0.0), 3.0) * (0.28 + 0.45 * vUv.y);
            vec3 hemi = mix(uHemiGround, uHemiSky, clamp(N.y * 0.5 + 0.5, 0.0, 1.0));
            // Gentle crown height occlusion so undersides stay deeper and upper tips catch sun
            float crownAO = mix(0.62, 1.12, smoothstep(0.05, 0.9, vUv.y));

            vec3 lit = albedo * crownAO * (hemi * 0.62 + uSunColor * (wrapDiff * 0.72 + backlit * 0.34));

            float camDist = length(cameraPosition - vWorldPos);
            float fogFactor = 1.0 - exp(-pow(camDist * uFogDensity, 2.0));
            lit = mix(lit, uFogColor, clamp(fogFactor, 0.0, 1.0));

            gl_FragColor = vec4(lit, 1.0);
          }
        `,
      });

    const barkTree = getBarkPBR(1, 3);
    this.spruceTrunkMat = new THREE.MeshStandardMaterial({
      map: barkTree.map,
      normalMap: barkTree.normalMap,
      normalScale: new THREE.Vector2(1.15, 1.15),
      color: '#8f7e6c',
      roughness: 0.95,
      metalness: 0.02,
    });
    this.mapleTrunkMat = new THREE.MeshStandardMaterial({
      map: barkTree.map,
      normalMap: barkTree.normalMap,
      normalScale: new THREE.Vector2(1.05, 1.05),
      color: '#9e907e',
      roughness: 0.94,
      metalness: 0.02,
    });

    this.spruceTrunkGeo = createSpruceTrunkGeometry();
    this.spruceCrownGeo = createSpruceCrownGeometry();
    this.mapleTrunkGeo = createMapleTrunkGeometry();
    this.mapleCrownGeo = createMapleCrownGeometry();

    this.spruceFoliageMat = makeFoliageMat(getSpruceCutout(), 0.35, 0.72, 0.72);
    this.mapleFoliageMat = makeFoliageMat(getMapleCutout(), 0.35, 1.25, 0.8);

    // Shared photorealistic fractured granite/shale river boulder PBR texture + normal map
    const boulderPBR = getRiverBoulderPBR(1.8, 1.8);

    // Riprap shoreline granite boulders
    this.riprapGeo = createSculptedBoulderGeometry(4.1, 'granite', 0.64);
    this.riprapMat = new THREE.MeshStandardMaterial({
      map: boulderPBR.map,
      normalMap: boulderPBR.normalMap,
      normalScale: new THREE.Vector2(1.25, 1.25),
      vertexColors: true,
      roughness: 0.84,
      metalness: 0.05,
    });

    // Underwater boulder variants (granite, fractured shale ledge, rounded erratic)
    this.boulderGeoA = createSculptedBoulderGeometry(1.7, 'granite', 0.68);
    this.boulderGeoB = createSculptedBoulderGeometry(6.4, 'shale', 0.48);
    this.boulderGeoC = createSculptedBoulderGeometry(9.2, 'erratic', 0.78);
    this.boulderMat = new THREE.MeshStandardMaterial({
      map: boulderPBR.map,
      normalMap: boulderPBR.normalMap,
      normalScale: new THREE.Vector2(1.45, 1.45),
      vertexColors: true,
      roughness: 0.56,
      metalness: 0.08,
    });

    // Submerged driftwood log PBR material
    const barkLog = getBarkPBR(3, 1);
    this.logMat = new THREE.MeshStandardMaterial({
      map: barkLog.map,
      normalMap: barkLog.normalMap,
      normalScale: new THREE.Vector2(1.25, 1.25),
      color: '#827057',
      roughness: 0.95,
      metalness: 0.03,
    });

    // Underwater Vallisneria & feathery milfoil weed beds
    this.weedClumpGeo = createWeedClumpGeometry();
    const weedTex = getWeedCutout();
    this.weedMat = new THREE.ShaderMaterial({
      uniforms: {
        uMap: { value: weedTex },
        uTime: this.weedUniforms.uTime,
        uCurrent: this.weedUniforms.uCurrent,
        uSunColor: this.weedUniforms.uSunColor,
        uWaterTint: this.weedUniforms.uWaterTint,
        uFogColor: this.weedUniforms.uFogColor,
        uFogDensity: this.weedUniforms.uFogDensity,
        uUnderwaterMode: this.weedUniforms.uUnderwaterMode,
      },
      side: THREE.DoubleSide,
      vertexShader: /* glsl */ `
        uniform float uTime;
        uniform float uCurrent;
        varying vec2 vUv;
        varying vec3 vWorldPos;
        varying float vTip;

        void main() {
          vUv = uv;
          vTip = uv.y;
          vec3 pos = position;
          vec4 instOrigin = modelMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0);
          float phase = instOrigin.x * 0.62 + instOrigin.z * 0.47;

          // Fluid traveling wave downstream with Saint John River current
          float bend = pow(uv.y, 1.45);
          float streamLean = uCurrent * 0.62 * bend;
          float waveX = sin(uTime * 1.75 + phase - uv.y * 2.1) * 0.24 * bend;
          float waveZ = cos(uTime * 1.35 + phase * 1.25 - uv.y * 1.7) * 0.16 * bend;
          pos.x += streamLean + waveX;
          pos.z += waveZ;
          // Gentle vertical arc compression when leaning heavily in current
          pos.y -= (abs(streamLean) * 0.16 + abs(waveX) * 0.08) * bend;

          vec4 wp = modelMatrix * instanceMatrix * vec4(pos, 1.0);
          vWorldPos = wp.xyz;
          gl_Position = projectionMatrix * viewMatrix * wp;
        }
      `,
      fragmentShader: /* glsl */ `
        uniform sampler2D uMap;
        uniform vec3 uSunColor;
        uniform vec3 uWaterTint;
        uniform vec3 uFogColor;
        uniform float uFogDensity;
        uniform float uUnderwaterMode;
        uniform float uTime;
        varying vec2 vUv;
        varying vec3 vWorldPos;
        varying float vTip;

        void main() {
          vec4 tex = texture2D(uMap, vUv);
          if (vUv.x < 0.02 || vUv.x > 0.98 || vUv.y > 0.98 || tex.a < 0.38) discard;

          vec3 col = tex.rgb;
          // Reduce pale fringe on delicate feathery milfoil stems
          float edgeMask = smoothstep(0.25, 0.78, tex.a);
          col *= mix(0.62, 1.0, edgeMask);

          // Richer underwater olive-emerald grading + root-to-tip sunlight shimmer
          float depth = max(0.0, -vWorldPos.y);
          float att = exp(-depth * 0.13);
          float shimmer = 0.85 + 0.28 * sin(vWorldPos.x * 1.4 + uTime * 2.1 + vWorldPos.z * 1.1);
          float rootAO = mix(0.45, 1.15, smoothstep(0.0, 0.85, vTip));

          vec3 sunlit = mix(vec3(0.42, 0.72, 0.56), uSunColor * vec3(0.76, 1.0, 0.88), 0.52);
          col = col * rootAO * sunlit * (0.48 + att * 0.65 * shimmer * (0.65 + uUnderwaterMode * 0.45));
          col = mix(uWaterTint * 0.45, col, clamp(att * 0.78 + 0.22, 0.0, 1.0));

          float camDist = length(cameraPosition - vWorldPos);
          float fogFactor = 1.0 - exp(-pow(camDist * uFogDensity, 2.0));
          col = mix(col, uFogColor, clamp(fogFactor, 0.0, 1.0));

          gl_FragColor = vec4(col, 1.0);
        }
      `,
    });
  }

  private buildSkyDome(): void {
    const geo = new THREE.SphereGeometry(280, 40, 24);
    this.skyUniforms = {
      uTopColor: { value: this.weatherSpec.skyTop.clone() },
      uHorizonColor: { value: this.weatherSpec.skyHorizon.clone() },
      uBottomColor: { value: this.weatherSpec.skyBottom.clone() },
      uSunDir: { value: this.weatherSpec.sunDir.clone() },
      uSunColor: { value: this.weatherSpec.sunColor.clone() },
      uCloudTint: { value: this.weatherSpec.cloudTint.clone() },
      uCloudOpacity: { value: this.weatherSpec.cloudOpacity },
      uTime: { value: 0 },
    };

    const mat = new THREE.ShaderMaterial({
      uniforms: this.skyUniforms,
      side: THREE.BackSide,
      depthWrite: false,
      vertexShader: /* glsl */ `
        varying vec3 vWorldDir;
        void main() {
          vec4 wp = modelMatrix * vec4(position, 1.0);
          vWorldDir = normalize(position);
          gl_Position = projectionMatrix * viewMatrix * wp;
        }
      `,
      fragmentShader: /* glsl */ `
        uniform vec3 uTopColor;
        uniform vec3 uHorizonColor;
        uniform vec3 uBottomColor;
        uniform vec3 uSunDir;
        uniform vec3 uSunColor;
        uniform vec3 uCloudTint;
        uniform float uCloudOpacity;
        uniform float uTime;
        varying vec3 vWorldDir;

        float hash(vec2 p) {
          return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
        }

        float noise(vec2 p) {
          vec2 i = floor(p);
          vec2 f = fract(p);
          f = f * f * (3.0 - 2.0 * f);
          float a = hash(i);
          float b = hash(i + vec2(1.0, 0.0));
          float c = hash(i + vec2(0.0, 1.0));
          float d = hash(i + vec2(1.0, 1.0));
          return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
        }

        float fbm(vec2 p) {
          float v = 0.0;
          float a = 0.5;
          for (int i = 0; i < 4; i++) {
            v += a * noise(p);
            p *= 2.04;
            a *= 0.5;
          }
          return v;
        }

        void main() {
          vec3 dir = normalize(vWorldDir);
          float h = dir.y;
          vec3 sky;
          if (h >= 0.0) {
            sky = mix(uHorizonColor, uTopColor, pow(clamp(h, 0.0, 1.0), 0.52));
          } else {
            sky = mix(uHorizonColor, uBottomColor, clamp(-h * 3.5, 0.0, 1.0));
          }

          // Mie solar glow & crisp sun disc
          float sunDot = max(dot(dir, normalize(uSunDir)), 0.0);
          sky += uSunColor * pow(sunDot, 7.0) * 0.32;
          sky += uSunColor * pow(sunDot, 64.0) * 0.55;
          float disc = smoothstep(0.9985, 0.9994, sunDot);
          sky = mix(sky, vec3(1.0, 0.98, 0.92) * 1.4, disc);

          // Soft drifting Atlantic clouds
          if (h > 0.025) {
            vec2 uv = dir.xz / (h + 0.22) * 1.35 + vec2(uTime * 0.008, uTime * 0.002);
            float c = fbm(uv);
            float cloudMask = smoothstep(0.46, 0.78, c) * smoothstep(0.025, 0.22, h);
            vec3 litCloud = mix(uCloudTint * 0.84, uSunColor * 1.08, pow(sunDot, 4.0) * 0.5);
            sky = mix(sky, litCloud, cloudMask * uCloudOpacity);
          }

          gl_FragColor = vec4(sky, 1.0);
        }
      `,
    });

    this.skyMesh = new THREE.Mesh(geo, mat);
    this.group.add(this.skyMesh);
  }

  private buildWaterSurface(): void {
    const geo = new THREE.PlaneGeometry(520, 420, 160, 130);
    geo.rotateX(-Math.PI / 2);

    this.waterUniforms = {
      uTime: { value: 0 },
      uCurrentSpeed: { value: this.currentSpot.currentSpeed },
      uSunDir: { value: this.weatherSpec.sunDir.clone() },
      uSunColor: { value: this.weatherSpec.sunColor.clone() },
      uSkyTop: { value: this.weatherSpec.skyTop.clone() },
      uSkyHorizon: { value: this.weatherSpec.skyHorizon.clone() },
      uShallowColor: { value: new THREE.Color(this.currentSpot.waterTintSurface) },
      uDeepColor: { value: new THREE.Color(this.currentSpot.waterTintDeep) },
      uUnderwaterFogColor: { value: new THREE.Color(this.currentSpot.underwaterFogHex) },
      uFogColor: { value: this.weatherSpec.fogColor.clone() },
      uFogDensity: { value: this.weatherSpec.fogDensity },
      uSplashes: { value: this.splashSlots },
      uFishBoil: { value: this.fishBoilVec },
      uLineWakePos: { value: new THREE.Vector2(0, 0) },
      uLineWakeDir: { value: new THREE.Vector2(0, -1) },
      uLineWakeIntensity: { value: 0.0 },
    };

    const mat = new THREE.ShaderMaterial({
      uniforms: this.waterUniforms,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      vertexShader: /* glsl */ `
        uniform float uTime;
        uniform float uCurrentSpeed;
        uniform vec4 uSplashes[4];
        uniform vec4 uFishBoil;
        varying vec3 vWorldPos;
        varying vec3 vNormal;

        float wave(vec2 p, float t) {
          float w = 0.0;
          w += sin(p.x * 0.24 - t * (1.0 + uCurrentSpeed * 0.25) + p.y * 0.11) * 0.045;
          w += cos(p.y * 0.33 - t * 0.88 - p.x * 0.16) * 0.032;
          w += sin((p.x + p.y) * 0.52 - t * 1.75) * 0.016;
          return w;
        }

        float surfaceDisturbance(vec2 p, float t) {
          float d = 0.0;
          for (int i = 0; i < 4; i++) {
            vec4 sp = uSplashes[i];
            if (sp.w > 0.005 && sp.z < 6.0) {
              float dist = length(p - sp.xy);
              float front = sp.z * 5.2;
              float env = exp(-pow(dist - front, 2.0) * 0.42);
              float trailing = exp(-pow(dist - (front - 1.35), 2.0) * 0.55) * 0.55;
              float ring = env * sin((dist - front) * 4.5) + trailing * sin((dist - front + 1.35) * 5.2);
              float decay = exp(-sp.z * 0.92);
              d += ring * decay * sp.w * 0.15;
            }
          }
          if (uFishBoil.z > 0.01) {
            float bd = length(p - uFishBoil.xy);
            float boilMask = exp(-bd * bd / max(0.25, uFishBoil.w * uFishBoil.w * 0.65));
            float chop = sin(p.x * 6.8 + t * 11.5) * cos(p.y * 7.4 - t * 10.2)
                       + sin(bd * 9.5 - t * 13.0) * 0.7;
            d += chop * boilMask * uFishBoil.z * 0.095;
          }
          return d;
        }

        void main() {
          vec3 pos = position;
          float h = wave(pos.xz, uTime) + surfaceDisturbance(pos.xz, uTime);

          pos.y += h;
          vec4 wp = modelMatrix * vec4(pos, 1.0);
          vWorldPos = wp.xyz;

          // Analytic normal including active splashes and fish boils
          float eps = 0.35;
          float hx = wave(pos.xz + vec2(eps, 0.0), uTime) + surfaceDisturbance(pos.xz + vec2(eps, 0.0), uTime) - h;
          float hz = wave(pos.xz + vec2(0.0, eps), uTime) + surfaceDisturbance(pos.xz + vec2(0.0, eps), uTime) - h;
          vNormal = normalize(vec3(-hx / eps, 1.0, -hz / eps));

          gl_Position = projectionMatrix * viewMatrix * wp;
        }
      `,
      fragmentShader: /* glsl */ `
        uniform float uTime;
        uniform float uCurrentSpeed;
        uniform vec3 uSunDir;
        uniform vec3 uSunColor;
        uniform vec3 uSkyTop;
        uniform vec3 uSkyHorizon;
        uniform vec3 uShallowColor;
        uniform vec3 uDeepColor;
        uniform vec3 uUnderwaterFogColor;
        uniform vec3 uFogColor;
        uniform float uFogDensity;
        uniform vec4 uSplashes[4];
        uniform vec4 uFishBoil;
        uniform vec2 uLineWakePos;
        uniform vec2 uLineWakeDir;
        uniform float uLineWakeIntensity;
        varying vec3 vWorldPos;
        varying vec3 vNormal;

        float rippleNoise(vec2 p) {
          float s = sin(p.x * 1.7 + uTime * (1.2 + uCurrentSpeed)) * cos(p.y * 2.1 - uTime * 0.9);
          s += sin((p.x - p.y) * 3.1 - uTime * 2.2) * 0.5;
          s += cos((p.x * 0.9 + p.y * 2.4) * 2.3 + uTime * 1.5) * 0.35;
          return s;
        }

        void main() {
          vec3 V = normalize(cameraPosition - vWorldPos);
          vec2 p = vWorldPos.xz;

          // Fine animated normal perturbation for sparkling river surface
          float e = 0.12;
          float r0 = rippleNoise(p * 0.65);
          float rx = rippleNoise((p + vec2(e, 0.0)) * 0.65) - r0;
          float rz = rippleNoise((p + vec2(0.0, e)) * 0.65) - r0;

          // Multi-splash expanding concentric foam rings
          float splashFoam = 0.0;
          float minSplashDist = 40.0;
          vec2 splashGrad = vec2(0.0);
          for (int i = 0; i < 4; i++) {
            vec4 sp = uSplashes[i];
            if (sp.w > 0.005 && sp.z < 6.0) {
              vec2 dVec = p - sp.xy;
              float sDist = length(dVec);
              minSplashDist = min(minSplashDist, sDist);
              float sFront = sp.z * 5.2;
              float sDecay = exp(-sp.z * 0.95) * sp.w;
              float outerRing = exp(-pow(sDist - sFront, 2.0) * 1.7);
              float innerRing = exp(-pow(sDist - (sFront - 1.25), 2.0) * 2.3) * 0.65;
              float centerFoam = exp(-sDist * sDist * 0.85) * exp(-sp.z * 1.85) * 0.95;
              float ringBreak = 0.68 + 0.32 * sin(r0 * 3.8 + sDist * 4.5);
              splashFoam += (outerRing + innerRing + centerFoam) * ringBreak * sDecay;
              if (sDist > 0.05) {
                splashGrad += (dVec / sDist) * (sDist - sFront) * outerRing * sDecay * 1.8;
              }
            }
          }

          // Turbulent whitewater fish boil (thrashing tail / shallow run)
          float boilFoam = 0.0;
          if (uFishBoil.z > 0.01) {
            vec2 bVec = p - uFishBoil.xy;
            float bDist2 = length(bVec);
            float bNorm = bDist2 / max(0.35, uFishBoil.w);
            float swirl = rippleNoise(p * 1.9 + vec2(uTime * 1.8, -uTime * 1.4));
            float core = exp(-bNorm * bNorm * 1.55);
            float collar = exp(-pow(bNorm - 0.92, 2.0) * 7.5) * 0.8;
            boilFoam = (core * (0.62 + 0.38 * swirl) + collar * (0.55 + 0.45 * abs(swirl))) * uFishBoil.z;
            if (bDist2 > 0.05) {
              splashGrad += (bVec / bDist2) * core * swirl * uFishBoil.z * 1.1;
            }
          }

          // Subtle crisp fishing-line V-wake arms in the water surface shader
          float lineWakeFoam = 0.0;
          if (uLineWakeIntensity > 0.01) {
            vec2 dir = normalize(uLineWakeDir);
            vec2 right = vec2(-dir.y, dir.x);
            vec2 rel = p - uLineWakePos;
            float along = dot(rel, -dir);
            if (along > -0.08 && along < 1.85) {
              float across = abs(dot(rel, right));
              float armCenter = max(0.0, along) * 0.28 + 0.02;
              float armWidth = 0.024 + max(0.0, along) * 0.022;
              float armDist = abs(across - armCenter);
              float vArm = exp(-pow(armDist / armWidth, 2.0) * 2.2);
              float innerRipple = exp(-pow(abs(across - armCenter * 0.56) / (armWidth * 0.85), 2.0) * 2.6) * 0.42;
              float apex = exp(-dot(rel, rel) * 42.0) * 0.52;
              float fade = smoothstep(-0.08, 0.05, along) * (1.0 - smoothstep(0.35, 1.8, along));
              float froth = 0.72 + 0.28 * sin(along * 14.0 - uTime * 9.0 + r0 * 2.0);
              lineWakeFoam = ((vArm + innerRipple) * fade * froth + apex) * uLineWakeIntensity;
              float sideSign = dot(rel, right) >= 0.0 ? 1.0 : -1.0;
              splashGrad += right * sideSign * vArm * fade * uLineWakeIntensity * 0.42;
            }
          }

          vec3 N = normalize(vNormal + vec3(-rx * 0.55 - splashGrad.x * 0.28, 0.0, -rz * 0.55 - splashGrad.y * 0.28));

          // Subtle wake ring around the Lowe 165 Stinger hull
          vec2 boatCoord = vec2(p.x / 3.2, p.y / 1.45);
          float bDist = length(boatCoord);
          float hullFoam = smoothstep(0.92, 1.0, bDist) * (1.0 - smoothstep(1.0, 1.28, bDist));
          hullFoam *= 0.38 + 0.18 * sin(bDist * 22.0 - uTime * 3.4);

          float totalFoam = clamp(splashFoam * 0.78 + boilFoam * 0.9 + lineWakeFoam * 0.36 + hullFoam * 0.18, 0.0, 0.95);

          if (gl_FrontFacing) {
            // ABOVE WATER: Fresnel sky reflection + solar glitter path + amber-emerald depth
            float cosTheta = max(dot(N, V), 0.0);
            float fresnel = pow(1.0 - cosTheta, 3.6);
            fresnel = clamp(0.12 + fresnel * 0.84, 0.0, 0.96);

            vec3 R = reflect(-V, N);
            vec3 skyRefl = mix(uSkyHorizon, uSkyTop, clamp(R.y * 1.6, 0.0, 1.0));
            float sunRefl = max(dot(R, normalize(uSunDir)), 0.0);
            skyRefl += uSunColor * pow(sunRefl, 12.0) * 0.38;

            vec3 waterCol = mix(uShallowColor, uDeepColor, clamp(minSplashDist * 0.01 + (1.0 - cosTheta) * 0.5, 0.0, 1.0));
            vec3 color = mix(waterCol, skyRefl, fresnel);

            // Crisp solar glitter sparkles
            float spec = pow(sunRefl, 160.0) * 1.85 + pow(sunRefl, 32.0) * 0.35;
            color += uSunColor * spec;

            // Subtle shoreline foam near riprap riverbanks, splashes, boils, & line V-wake
            float shoreFoam = smoothstep(78.0, 86.0, p.y) + smoothstep(-44.0, -52.0, p.y);
            color = mix(color, vec3(0.92, 0.96, 0.98), clamp(totalFoam + shoreFoam * 0.24, 0.0, 0.92));

            // Atmospheric fog match
            float camDist = length(cameraPosition - vWorldPos);
            float fogFactor = 1.0 - exp(-pow(camDist * uFogDensity, 2.0));
            color = mix(color, uFogColor, clamp(fogFactor, 0.0, 1.0));

            float alpha = clamp(0.76 + fresnel * 0.2 + totalFoam * 0.22 + hullFoam * 0.05, 0.72, 0.98);
            gl_FragColor = vec4(color, alpha);
          } else {
            // BELOW WATER: Authentic Snell's Window looking up through the river surface
            vec3 Nb = -N;
            float cosTheta = max(dot(Nb, V), 0.0);
            // Critical angle ~48.6 deg -> cos(48.6) ≈ 0.66
            float snellWindow = smoothstep(0.54, 0.76, cosTheta);

            vec3 skyAbove = mix(uSkyHorizon * 1.15, uSkyTop * 1.25, clamp(cosTheta, 0.0, 1.0));
            float sunUp = max(dot(-V, normalize(uSunDir)), 0.0);
            skyAbove += uSunColor * pow(sunUp, 14.0) * 0.95;

            // Total internal reflection outside Snell's window (silvery teal underside)
            vec3 tirColor = mix(uDeepColor * 1.2, uShallowColor * 1.65, 0.45 + 0.35 * sin(r0 * 1.6));
            tirColor += vec3(0.18, 0.32, 0.34) * pow(1.0 - cosTheta, 1.8);

            vec3 color = mix(tirColor, skyAbove, snellWindow);
            color += vec3(0.78, 0.94, 0.96) * clamp(splashFoam + boilFoam * 0.7 + lineWakeFoam * 0.28, 0.0, 1.0) * 0.85;

            // Seamless underwater fog blend matching exact underwater background color
            float camDist = length(cameraPosition - vWorldPos);
            float fogFactor = 1.0 - exp(-pow(camDist * 0.048, 2.0));
            color = mix(color, uUnderwaterFogColor, clamp(fogFactor, 0.0, 1.0));

            gl_FragColor = vec4(color, mix(0.99, 0.68, snellWindow * (1.0 - fogFactor)));
          }
        }
      `,
    });

    this.waterMesh = new THREE.Mesh(geo, mat);
    this.waterMesh.renderOrder = 4;
    this.group.add(this.waterMesh);
  }

  private buildRiverbed(): void {
    const geo = new THREE.PlaneGeometry(340, 240, 140, 110);
    geo.rotateX(-Math.PI / 2);

    const riverbedPBR = getRiverbedPBR(18);
    this.riverbedUniforms = {
      uMap: { value: riverbedPBR.map },
      uNormalMap: { value: riverbedPBR.normalMap },
      uRepeat: { value: 18.0 },
      uTime: { value: 0 },
      uSunColor: { value: this.weatherSpec.sunColor.clone() },
      uSunDir: { value: this.weatherSpec.sunDir.clone() },
      uWaterTint: { value: new THREE.Color(this.currentSpot.underwaterFogHex) },
      uFogColor: { value: this.weatherSpec.fogColor.clone() },
      uFogDensity: { value: this.weatherSpec.fogDensity },
      uUnderwaterMode: { value: 0.0 },
    };

    const mat = new THREE.ShaderMaterial({
      uniforms: this.riverbedUniforms,
      vertexShader: /* glsl */ `
        uniform float uRepeat;
        varying vec3 vWorldPos;
        varying vec3 vWorldNormal;
        varying vec2 vUv;
        void main() {
          vUv = uv * uRepeat;
          vec4 wp = modelMatrix * vec4(position, 1.0);
          vWorldPos = wp.xyz;
          vWorldNormal = normalize(mat3(modelMatrix) * normal);
          gl_Position = projectionMatrix * viewMatrix * wp;
        }
      `,
      fragmentShader: /* glsl */ `
        uniform sampler2D uMap;
        uniform sampler2D uNormalMap;
        uniform float uTime;
        uniform vec3 uSunColor;
        uniform vec3 uSunDir;
        uniform vec3 uWaterTint;
        uniform vec3 uFogColor;
        uniform float uFogDensity;
        uniform float uUnderwaterMode;
        varying vec3 vWorldPos;
        varying vec3 vWorldNormal;
        varying vec2 vUv;

        // Multi-octave Voronoi-like sunlit river caustic pattern
        float caustic(vec2 p, float t) {
          float c1 = abs(sin(p.x * 0.95 + t * 1.15 + sin(p.y * 0.8 - t * 0.7)));
          float c2 = abs(sin(p.y * 1.18 - t * 0.92 + cos(p.x * 0.92 + t * 0.82)));
          float c3 = abs(sin((p.x + p.y) * 0.78 + t * 1.35));
          return pow(1.0 - min(c1, min(c2, c3)), 4.2);
        }

        void main() {
          // Dual-scale sampling eliminates obvious tile repetition across the wide Wolastoq riverbed
          vec2 uvMacro = vUv * 0.34 + vec2(0.19, 0.43);
          vec3 colA = texture2D(uMap, vUv).rgb;
          vec3 colB = texture2D(uMap, uvMacro).rgb;
          float macroBlend = 0.28 + 0.14 * sin(vWorldPos.x * 0.08) * cos(vWorldPos.z * 0.07);
          vec3 albedo = mix(colA, colB, macroBlend);

          // Tangent-space normal perturbation from Nano Banana cobble normal map
          vec3 baseN = normalize(vWorldNormal);
          vec3 T = normalize(vec3(1.0, 0.0, 0.0) - baseN * baseN.x);
          vec3 B = normalize(cross(baseN, T));
          vec3 n1 = texture2D(uNormalMap, vUv).xyz * 2.0 - 1.0;
          vec3 n2 = texture2D(uNormalMap, uvMacro).xyz * 2.0 - 1.0;
          vec3 nTS = normalize(mix(n1, n2, 0.32));
          float bumpStrength = 1.45;
          vec3 N = normalize(T * (nTS.x * bumpStrength) + B * (nTS.y * bumpStrength) + baseN * max(0.25, nTS.z));

          // Micro crevice ambient occlusion derived from pebble flatness/depth
          float pebbleAO = mix(0.66, 1.14, smoothstep(-0.35, 0.55, nTS.z * 0.65 + dot(colA, vec3(0.333))));

          vec3 L = normalize(uSunDir);
          vec3 V = normalize(cameraPosition - vWorldPos);
          vec3 H = normalize(L + V);

          // Shoreline transition: submerged cobble -> wet dark shoreline pebbles -> dry gravel -> mossy grass
          float h = vWorldPos.y;
          float patchNoise = sin(vWorldPos.x * 0.16 + cos(vWorldPos.z * 0.14)) * 0.5 + 0.5;
          float slope = 1.0 - clamp(baseN.y, 0.0, 1.0);

          float wetBand = smoothstep(-0.45, 0.15, h) * (1.0 - smoothstep(0.35, 1.05, h));
          float gravelBlend = smoothstep(-0.15, 0.85, h);
          float grassBlend = smoothstep(0.95 + patchNoise * 0.45, 2.75, h) * (1.0 - slope * 0.55);

          vec3 dryGravel = mix(albedo * 1.12, vec3(0.45, 0.42, 0.36), 0.38);
          vec3 mossyGrass = mix(
            vec3(0.16, 0.25, 0.11),
            vec3(0.27, 0.33, 0.14),
            0.35 + 0.65 * sin(vWorldPos.x * 0.21) * cos(vWorldPos.z * 0.24) * 0.5 + 0.5
          );
          // Hints of warm autumn duff/moss along the Fredericton bank
          mossyGrass = mix(mossyGrass, vec3(0.32, 0.28, 0.15), smoothstep(0.68, 0.96, patchNoise) * 0.32);

          albedo = mix(albedo * pebbleAO, dryGravel, gravelBlend);
          albedo = mix(albedo, mossyGrass, grassBlend);
          // Wet shoreline darkening & crisp pebble sheen
          albedo *= 1.0 - wetBand * 0.3;

          vec3 litN = normalize(mix(N, baseN, grassBlend * 0.78));
          float ndl = max(dot(litN, L), 0.0);
          float depth = max(0.0, -h);

          vec3 lit = albedo * (0.38 + ndl * 0.88) * mix(vec3(1.0), uSunColor, 0.42);

          // Crisp wet granite specular highlights on shallow submerged pebbles & shoreline stones
          float wetFactor = clamp(1.0 - grassBlend, 0.0, 1.0) * (0.4 + 0.6 * smoothstep(4.5, 0.2, depth));
          float spec = pow(max(dot(litN, H), 0.0), 46.0) * 0.42 * wetFactor;
          lit += uSunColor * spec;

          // Underwater depth attenuation + organic rotated multi-octave animated caustics
          lit *= mix(1.0, 0.72, uUnderwaterMode);
          float camDist = length(cameraPosition - vWorldPos);
          float fogFactor = 1.0 - exp(-pow(camDist * uFogDensity, 2.0));
          float fogVis = clamp(1.0 - fogFactor, 0.0, 1.0);

          if (depth > 0.01) {
            float att = exp(-depth * 0.145);
            vec2 cCoord = vWorldPos.xz * 0.44;
            mat2 rot1 = mat2(0.89, -0.45, 0.45, 0.89);
            mat2 rot2 = mat2(0.75, 0.66, -0.66, 0.75);
            float cVal = caustic(cCoord + vec2(uTime * 0.22, -uTime * 0.08), uTime);
            cVal += 0.56 * caustic((rot1 * cCoord) * 1.48 - vec2(uTime * 0.16, uTime * 0.12), uTime * 1.15);
            cVal += 0.34 * caustic((rot2 * cCoord) * 2.28 + vec2(-uTime * 0.1, uTime * 0.19), uTime * 0.84);
            float normalCatch = 0.55 + 0.82 * max(dot(litN, vec3(0.18, 0.96, 0.18)), 0.0);
            vec3 causticLight = uSunColor * cVal * 0.42 * normalCatch * att * fogVis * (0.55 + uUnderwaterMode * 0.65);

            lit = mix(uWaterTint * 0.5, lit, att * 0.84 + 0.16);
            lit += causticLight * vec3(0.76, 1.0, 0.93);
          }

          lit = mix(lit, uFogColor, clamp(fogFactor, 0.0, 1.0));

          gl_FragColor = vec4(lit, 1.0);
        }
      `,
    });

    this.riverbedMesh = new THREE.Mesh(geo, mat);
    this.riverbedMesh.receiveShadow = true;
    this.group.add(this.riverbedMesh);
  }

  private buildUnderwaterGodRays(): void {
    this.godRayUniforms = {
      uTime: { value: 0 },
      uColor: { value: new THREE.Color('#9ee8e2') },
      uOpacity: { value: 0.0 },
    };

    const rayMat = new THREE.ShaderMaterial({
      uniforms: this.godRayUniforms,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      vertexShader: /* glsl */ `
        varying vec2 vUv;
        varying vec3 vWorldPos;
        varying vec3 vWorldNormal;
        void main() {
          vUv = uv;
          vec4 wp = modelMatrix * vec4(position, 1.0);
          vWorldPos = wp.xyz;
          vWorldNormal = normalize(mat3(modelMatrix) * normal);
          gl_Position = projectionMatrix * viewMatrix * wp;
        }
      `,
      fragmentShader: /* glsl */ `
        uniform float uTime;
        uniform vec3 uColor;
        uniform float uOpacity;
        varying vec2 vUv;
        varying vec3 vWorldPos;
        varying vec3 vWorldNormal;
        void main() {
          float horiz = pow(sin(vUv.x * 3.14159), 2.4);
          float vert = smoothstep(1.0, 0.72, vUv.y) * smoothstep(0.0, 0.28, vUv.y);
          float shimmer = 0.65 + 0.35 * sin(vUv.x * 16.0 + uTime * 1.4) * cos(uTime * 0.7 + vUv.y * 4.0);
          vec3 V = normalize(cameraPosition - vWorldPos);
          float angleFade = pow(abs(dot(normalize(vWorldNormal), V)), 1.4);
          float alpha = horiz * vert * shimmer * angleFade * uOpacity;
          gl_FragColor = vec4(uColor * alpha, alpha);
        }
      `,
    });

    for (let i = 0; i < 18; i++) {
      const width = 2.6 + (i % 4) * 1.4;
      const height = 13.5 + (i % 3) * 2.5;
      const plane = new THREE.Mesh(new THREE.PlaneGeometry(width, height), rayMat);
      plane.position.set(
        -24 + i * 3.1 + Math.sin(i * 2.7) * 3.5,
        -height * 0.48,
        6 + (i % 6) * 6.5 + Math.cos(i * 1.9) * 3.2
      );
      plane.rotation.z = 0.22;
      plane.rotation.y = (i * 0.73) % Math.PI;
      this.godRaysGroup.add(plane);
    }
    this.godRaysGroup.visible = false;
  }

  private createParticleTexture(kind: 'silt' | 'bubble'): THREE.CanvasTexture {
    const size = 64;
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d')!;
    const cx = size * 0.5;
    const cy = size * 0.5;
    const r = size * 0.48;

    ctx.clearRect(0, 0, size, size);
    if (kind === 'silt') {
      const grad = ctx.createRadialGradient(cx, cy, 0, cx, cy, r);
      grad.addColorStop(0.0, 'rgba(255, 255, 255, 1.0)');
      grad.addColorStop(0.38, 'rgba(225, 248, 244, 0.65)');
      grad.addColorStop(1.0, 'rgba(200, 235, 230, 0.0)');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.fill();
    } else {
      const grad = ctx.createRadialGradient(cx - 5, cy - 5, 2, cx, cy, r);
      grad.addColorStop(0.0, 'rgba(255, 255, 255, 0.14)');
      grad.addColorStop(0.62, 'rgba(215, 248, 255, 0.26)');
      grad.addColorStop(0.84, 'rgba(235, 252, 255, 0.92)');
      grad.addColorStop(0.96, 'rgba(200, 242, 255, 0.35)');
      grad.addColorStop(1.0, 'rgba(200, 242, 255, 0.0)');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.fill();
      // Crisp specular catch-light dot
      ctx.fillStyle = 'rgba(255, 255, 255, 0.92)';
      ctx.beginPath();
      ctx.arc(cx - r * 0.34, cy - r * 0.34, r * 0.16, 0, Math.PI * 2);
      ctx.fill();
    }

    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.needsUpdate = true;
    return tex;
  }

  private buildUnderwaterParticles(): void {
    // Drifting silt motes / plankton in the water column (round soft CanvasTexture sprites)
    const siltCount = 520;
    const siltPositions = new Float32Array(siltCount * 3);
    this.siltBasePositions = new Float32Array(siltCount * 3);
    for (let i = 0; i < siltCount; i++) {
      const x = (Math.random() - 0.5) * 64;
      const y = -0.35 - Math.random() * 8.2;
      const z = -6 + Math.random() * 58;
      siltPositions[i * 3] = x;
      siltPositions[i * 3 + 1] = y;
      siltPositions[i * 3 + 2] = z;
      this.siltBasePositions[i * 3] = x;
      this.siltBasePositions[i * 3 + 1] = y;
      this.siltBasePositions[i * 3 + 2] = z;
    }

    const siltGeo = new THREE.BufferGeometry();
    siltGeo.setAttribute('position', new THREE.BufferAttribute(siltPositions, 3));
    const siltMat = new THREE.PointsMaterial({
      color: '#a8d5cf',
      map: this.createParticleTexture('silt'),
      size: 0.065,
      alphaTest: 0.02,
      transparent: true,
      opacity: 0.42,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    this.siltPoints = new THREE.Points(siltGeo, siltMat);
    this.siltPoints.visible = false;
    this.group.add(this.siltPoints);

    // Interactive rising bubble burst pool (triggered on splash, twitch, strike, bottom hop)
    const bubbleCount = 120;
    const bPos = new Float32Array(bubbleCount * 3);
    this.bubbleVelocities = new Float32Array(bubbleCount * 3);
    for (let i = 0; i < bubbleCount; i++) {
      bPos[i * 3 + 1] = 10; // hidden above water until emitted
    }
    const bGeo = new THREE.BufferGeometry();
    bGeo.setAttribute('position', new THREE.BufferAttribute(bPos, 3));
    const bMat = new THREE.PointsMaterial({
      color: '#dff8ff',
      map: this.createParticleTexture('bubble'),
      size: 0.095,
      alphaTest: 0.02,
      transparent: true,
      opacity: 0.72,
      depthWrite: false,
    });
    this.bubblePoints = new THREE.Points(bGeo, bMat);
    this.group.add(this.bubblePoints);
  }

  public spawnBubbles(origin: THREE.Vector3, count = 14, spread = 0.25): void {
    const pos = this.bubblePoints.geometry.getAttribute('position') as THREE.BufferAttribute;
    let spawned = 0;
    for (let i = 0; i < pos.count && spawned < count; i++) {
      if (pos.getY(i) > 0.05) {
        pos.setXYZ(
          i,
          origin.x + (Math.random() - 0.5) * spread,
          Math.min(-0.15, origin.y + (Math.random() - 0.5) * spread * 0.5),
          origin.z + (Math.random() - 0.5) * spread
        );
        this.bubbleVelocities[i * 3] =
          (Math.random() - 0.5) * 0.35 + this.currentSpot.currentSpeed * 0.35;
        this.bubbleVelocities[i * 3 + 1] = 0.65 + Math.random() * 0.95;
        this.bubbleVelocities[i * 3 + 2] = (Math.random() - 0.5) * 0.35;
        spawned++;
      }
    }
    pos.needsUpdate = true;
  }

  private createSoftRadialTexture(coreAlpha: number, midStop: number, ringBoost = 0): THREE.CanvasTexture {
    const size = 64;
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d')!;
    const cx = size * 0.5;
    const grad = ctx.createRadialGradient(cx, cx, 0, cx, cx, cx);
    grad.addColorStop(0, `rgba(255, 255, 255, ${coreAlpha})`);
    grad.addColorStop(midStop, `rgba(240, 249, 255, ${Math.min(1, coreAlpha * 0.68 + ringBoost)})`);
    grad.addColorStop(0.78, `rgba(220, 240, 250, ${0.22 + ringBoost * 0.5})`);
    grad.addColorStop(1, 'rgba(210, 235, 248, 0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, size, size);
    const tex = new THREE.CanvasTexture(canvas);
    tex.needsUpdate = true;
    return tex;
  }

  private buildSurfaceFx(): void {
    // Soft radial foam plume texture + crisper sunlit water droplet texture
    this.surfaceFxTex = this.createSoftRadialTexture(0.72, 0.42, 0.14);
    this.dropletTex = this.createSoftRadialTexture(0.98, 0.34, 0);

    // 140 ballistic sunlit splash droplets (gravity vy -= 12.2 * dt)
    const dropletCount = 140;
    const dPos = new Float32Array(dropletCount * 3);
    this.dropletVelocities = new Float32Array(dropletCount * 3);
    this.dropletAges = new Float32Array(dropletCount);
    this.dropletLifetimes = new Float32Array(dropletCount);
    for (let i = 0; i < dropletCount; i++) {
      dPos[i * 3 + 1] = -20; // hidden beneath riverbed until spawned
      this.dropletAges[i] = 99;
      this.dropletLifetimes[i] = 0.5;
    }
    const dGeo = new THREE.BufferGeometry();
    dGeo.setAttribute('position', new THREE.BufferAttribute(dPos, 3));
    const dMat = new THREE.PointsMaterial({
      color: '#f4fbff',
      map: this.dropletTex,
      size: 0.16,
      alphaTest: 0.04,
      transparent: true,
      opacity: 0.92,
      depthWrite: false,
      sizeAttenuation: true,
    });
    this.splashDroplets = new THREE.Points(dGeo, dMat);
    this.splashDroplets.frustumCulled = false;
    this.splashDroplets.renderOrder = 10;
    this.group.add(this.splashDroplets);

    // 24 pooled whitewater foam plume sprites
    for (let i = 0; i < 24; i++) {
      const mat = new THREE.SpriteMaterial({
        map: this.surfaceFxTex,
        color: '#f0f8fc',
        transparent: true,
        opacity: 0,
        depthWrite: false,
      });
      const sprite = new THREE.Sprite(mat);
      sprite.visible = false;
      sprite.renderOrder = 9;
      this.group.add(sprite);
      this.foamPlumes.push({
        sprite,
        age: 99,
        life: 0.85,
        startScale: 0.35,
        endScale: 1.35,
        vx: 0,
        vz: 0,
      });
    }
  }

  private spawnSplashDroplets(
    x: number,
    y: number,
    z: number,
    count: number,
    speedMin: number,
    speedMax: number,
    spreadXZ = 0.25,
    upBias = 1.0
  ): void {
    const pos = this.splashDroplets.geometry.getAttribute('position') as THREE.BufferAttribute;
    const total = pos.count;
    for (let k = 0; k < count; k++) {
      const i = this.dropletCursor++ % total;
      const angle = Math.random() * Math.PI * 2;
      const r = Math.random() * spreadXZ;
      const spd = speedMin + Math.random() * (speedMax - speedMin);
      const horiz = spd * (0.35 + Math.random() * 0.52);
      pos.setXYZ(i, x + Math.cos(angle) * r, y, z + Math.sin(angle) * r);
      this.dropletVelocities[i * 3] = Math.cos(angle) * horiz + this.currentSpot.currentSpeed * 0.15;
      this.dropletVelocities[i * 3 + 1] = spd * (0.72 + Math.random() * 0.45) * upBias;
      this.dropletVelocities[i * 3 + 2] = Math.sin(angle) * horiz;
      this.dropletAges[i] = 0;
      this.dropletLifetimes[i] = 0.45 + Math.random() * 0.65;
    }
    pos.needsUpdate = true;
  }

  private spawnFoamPlume(x: number, z: number, amp = 1.0): void {
    const plume = this.foamPlumes[this.foamPlumeCursor++ % this.foamPlumes.length];
    const angle = Math.random() * Math.PI * 2;
    const off = Math.random() * (0.28 + amp * 0.22);
    plume.sprite.position.set(x + Math.cos(angle) * off, 0.14 + Math.random() * 0.16, z + Math.sin(angle) * off);
    plume.age = 0;
    plume.life = 0.65 + Math.random() * 0.4;
    plume.startScale = 0.35 * (0.75 + amp * 0.25);
    plume.endScale = (1.15 + Math.random() * 0.35) * Math.max(0.55, amp);
    plume.vx = Math.cos(angle) * (0.2 + amp * 0.25) + this.currentSpot.currentSpeed * 0.32;
    plume.vz = Math.sin(angle) * (0.2 + amp * 0.25);
    plume.sprite.scale.set(plume.startScale, plume.startScale * 0.68, 1);
    plume.sprite.visible = true;
  }

  public triggerSplash(x: number, z: number, amp = 1.0): void {
    const clampedAmp = Math.max(0.18, Math.min(2.2, amp));
    const slot = this.splashSlots[this.splashCursor++ % this.splashSlots.length];
    slot.set(x, z, 0.0, clampedAmp);

    // Ballistic sunlit water droplets erupting upward from the entry/breach
    const dropletCount = Math.round(18 + clampedAmp * 26);
    this.spawnSplashDroplets(
      x,
      0.08,
      z,
      dropletCount,
      1.8 + clampedAmp * 1.1,
      3.8 + clampedAmp * 2.8,
      0.22 + clampedAmp * 0.16,
      1.0
    );

    // Expanding soft whitewater foam plumes
    const plumeCount = Math.round(3 + clampedAmp * 4);
    for (let i = 0; i < plumeCount; i++) {
      this.spawnFoamPlume(x, z, clampedAmp);
    }

    // Matching underwater bubble plume
    this.spawnBubbles(new THREE.Vector3(x, -0.35, z), Math.round(14 + clampedAmp * 12), 0.75);
  }

  public triggerSurfaceChurn(x: number, z: number, intensity = 0.6): void {
    const clamped = Math.max(0, Math.min(1.5, intensity));
    if (clamped < 0.04) return;
    this.fishBoilVec.x = x;
    this.fishBoilVec.y = z;
    this.fishBoilVec.z = Math.max(this.fishBoilVec.z, clamped);
    this.fishBoilVec.w = 1.15 + clamped * 0.75;

    // Intermittent spray droplets and small foam boil puffs when fish thrashes near surface
    if (Math.random() < Math.min(0.85, clamped * 0.9)) {
      this.spawnSplashDroplets(
        x,
        0.05,
        z,
        Math.round(2 + clamped * 5),
        1.1,
        2.6 + clamped * 1.7,
        0.48,
        0.85
      );
    }
    if (Math.random() < Math.min(0.45, clamped * 0.42)) {
      this.spawnFoamPlume(x, z, 0.52 + clamped * 0.42);
    }
  }

  public setLineWake(
    x: number,
    z: number,
    dirX: number,
    dirZ: number,
    intensity: number
  ): void {
    this.waterUniforms.uLineWakePos.value.set(x, z);
    const len = Math.hypot(dirX, dirZ);
    if (len > 1e-4) {
      this.waterUniforms.uLineWakeDir.value.set(dirX / len, dirZ / len);
    }
    this.waterUniforms.uLineWakeIntensity.value = Math.max(0, Math.min(0.78, intensity));
  }

  public spawnTrophyDrips(pos: THREE.Vector3, count = 4): void {
    this.spawnSplashDroplets(
      pos.x,
      pos.y - 0.08,
      pos.z,
      count,
      0.15,
      0.65,
      0.42,
      -0.35
    );
  }

  /**
   * Historic 1938 Bill Thorpe Walking Bridge (9 authentic Pratt steel through-truss spans,
   * deep masonry piers extending to y = -31m, upstream ice-breakers, and central swing span drum).
   */
  private buildBillThorpeWalkingBridge(): void {
    const pierPBR = getBridgeMasonryPBR(2, 4);
    const stoneMat = new THREE.MeshStandardMaterial({
      map: pierPBR.map,
      normalMap: pierPBR.normalMap,
      normalScale: new THREE.Vector2(1.25, 1.25),
      color: '#d4d0c8',
      roughness: 0.9,
      metalness: 0.05,
    });
    const capStoneMat = new THREE.MeshStandardMaterial({
      map: pierPBR.map,
      normalMap: pierPBR.normalMap,
      normalScale: new THREE.Vector2(0.85, 0.85),
      color: '#c2bdb4',
      roughness: 0.84,
      metalness: 0.06,
    });
    const steelMat = new THREE.MeshStandardMaterial({
      color: '#3f4b4d',
      roughness: 0.54,
      metalness: 0.66,
    });
    const darkSteelMat = new THREE.MeshStandardMaterial({
      color: '#2c3537',
      roughness: 0.58,
      metalness: 0.72,
    });
    const deckMat = new THREE.MeshStandardMaterial({
      map: createBoardwalkDeckTexture(),
      roughness: 0.88,
      metalness: 0.04,
    });
    const curbMat = new THREE.MeshStandardMaterial({
      color: '#4a4035',
      roughness: 0.9,
      metalness: 0.04,
    });

    const spanWidth = 26;
    const spanCount = 9;
    const startX = -((spanCount - 1) * spanWidth) / 2;
    const deckY = 7.4;
    const trussH = 5.4;
    const totalLen = spanWidth * spanCount + 14;
    const swingSpanIndex = Math.floor(spanCount / 2);

    // Timber boardwalk deck
    const deck = new THREE.Mesh(new THREE.BoxGeometry(totalLen, 0.52, 5.2), deckMat);
    deck.position.set(0, deckY, 0);
    deck.castShadow = true;
    deck.receiveShadow = true;
    this.bridgeGroup.add(deck);

    // Steel plate girder underside stringers & wooden curb rails
    for (const zSide of [-2.4, 2.4]) {
      const stringer = new THREE.Mesh(new THREE.BoxGeometry(totalLen, 0.62, 0.28), darkSteelMat);
      stringer.position.set(0, deckY - 0.52, zSide * 0.86);
      this.bridgeGroup.add(stringer);

      const curb = new THREE.Mesh(new THREE.BoxGeometry(totalLen, 0.22, 0.28), curbMat);
      curb.position.set(0, deckY + 0.34, zSide);
      this.bridgeGroup.add(curb);

      // Top & mid steel handrails
      const topRail = new THREE.Mesh(new THREE.BoxGeometry(totalLen, 0.14, 0.14), steelMat);
      topRail.position.set(0, deckY + 1.24, zSide);
      this.bridgeGroup.add(topRail);

      const midRail = new THREE.Mesh(new THREE.BoxGeometry(totalLen, 0.09, 0.1), steelMat);
      midRail.position.set(0, deckY + 0.78, zSide);
      this.bridgeGroup.add(midRail);
    }

    // Instanced vertical steel handrail pickets along the entire boardwalk
    const picketSpacing = 2.0;
    const picketsPerSide = Math.floor(totalLen / picketSpacing) + 1;
    const picketGeo = new THREE.BoxGeometry(0.08, 1.0, 0.08);
    const pickets = new THREE.InstancedMesh(picketGeo, steelMat, picketsPerSide * 2);
    const pDummy = new THREE.Object3D();
    let pi = 0;
    for (const zSide of [-2.4, 2.4]) {
      for (let k = 0; k < picketsPerSide; k++) {
        const px = -totalLen * 0.5 + k * picketSpacing;
        pDummy.position.set(px, deckY + 0.76, zSide);
        pDummy.rotation.set(0, 0, 0);
        pDummy.scale.set(1, 1, 1);
        pDummy.updateMatrix();
        pickets.setMatrixAt(pi++, pDummy.matrix);
      }
    }
    pickets.count = pi;
    pickets.instanceMatrix.needsUpdate = true;
    this.bridgeGroup.add(pickets);

    // Subtle vintage pedestrian lamp standards positioned over piers
    const lampMat = new THREE.MeshStandardMaterial({
      color: '#ffe8b8',
      emissive: new THREE.Color('#ffb85c'),
      emissiveIntensity: 1.15,
      roughness: 0.25,
    });
    this.bridgeLampMaterials.push(lampMat);

    // Build all 10 deep granite masonry piers (height 38m centered at y = -12 -> bottom -31m!)
    const pierGeo = new THREE.BoxGeometry(3.4, 38.0, 7.2);
    const cutwaterGeo = new THREE.CylinderGeometry(2.35, 3.05, 38.0, 3);
    const cutwaterCapGeo = new THREE.ConeGeometry(2.45, 1.15, 3);
    const capGeo = new THREE.BoxGeometry(4.15, 0.62, 8.05);
    const shoeGeo = new THREE.BoxGeometry(0.95, 0.36, 0.95);

    for (let i = 0; i <= spanCount; i++) {
      const px = startX - spanWidth * 0.5 + i * spanWidth;

      // Main masonry shaft plunging to y = -31m
      const pier = new THREE.Mesh(pierGeo, stoneMat);
      pier.position.set(px, -12.0, 0);
      pier.castShadow = true;
      pier.receiveShadow = true;
      this.bridgeGroup.add(pier);

      // Pointed triangular upstream ice-breaker cutwater facing -X into the Saint John current
      const nose = new THREE.Mesh(cutwaterGeo, stoneMat);
      nose.rotation.y = -Math.PI / 2;
      nose.position.set(px - 2.05, -12.0, 0);
      this.bridgeGroup.add(nose);

      // Sloped granite ice-breaker cap above waterline
      const noseCap = new THREE.Mesh(cutwaterCapGeo, capStoneMat);
      noseCap.rotation.y = -Math.PI / 2;
      noseCap.position.set(px - 2.05, 7.55, 0);
      this.bridgeGroup.add(noseCap);

      // Beveled granite pier cap collar
      const cap = new THREE.Mesh(capGeo, capStoneMat);
      cap.position.set(px, 6.92, 0);
      cap.castShadow = true;
      cap.receiveShadow = true;
      this.bridgeGroup.add(cap);

      // Subtle downstream buttress nose
      const tail = new THREE.Mesh(
        new THREE.CylinderGeometry(1.75, 2.15, 38.0, 6),
        stoneMat
      );
      tail.position.set(px + 1.85, -12.0, 0);
      this.bridgeGroup.add(tail);

      // Steel truss bearing shoes on cap collar
      for (const zSide of [-2.45, 2.45]) {
        const shoe = new THREE.Mesh(shoeGeo, darkSteelMat);
        shoe.position.set(px, 7.25, zSide);
        this.bridgeGroup.add(shoe);
      }

      // Vintage walkway globe lamp on upstream side of pier
      if (i % 2 === 0 && i > 0 && i < spanCount) {
        const pole = new THREE.Mesh(
          new THREE.CylinderGeometry(0.06, 0.08, 3.1, 6),
          darkSteelMat
        );
        pole.position.set(px, deckY + 1.8, -2.5);
        this.bridgeGroup.add(pole);

        const globe = new THREE.Mesh(new THREE.SphereGeometry(0.18, 8, 6), lampMat);
        globe.position.set(px, deckY + 3.45, -2.5);
        this.bridgeGroup.add(globe);
      }

      // Authentic 1938 steel Pratt through-truss span
      if (i < spanCount) {
        const isSwing = i === swingSpanIndex;
        const localTrussH = isSwing ? trussH + 1.75 : trussH;
        const sx = px + spanWidth * 0.5;
        const spanHalf = spanWidth * 0.48;
        const panels = 6;
        const panelW = (spanHalf * 2) / panels;
        const xStart = sx - spanHalf;
        const xEnd = sx + spanHalf;

        for (const zSide of [-2.45, 2.45]) {
          // Bottom chord
          const botChord = new THREE.Mesh(
            new THREE.BoxGeometry(spanHalf * 2 + 0.4, 0.28, 0.34),
            darkSteelMat
          );
          botChord.position.set(sx, deckY + 0.16, zSide);
          this.bridgeGroup.add(botChord);

          // Top chord (spans between tops of angled end portal posts)
          const topLen = spanHalf * 2 - panelW * 2;
          const topChord = new THREE.Mesh(
            new THREE.BoxGeometry(topLen + 0.3, 0.38, 0.38),
            steelMat
          );
          topChord.position.set(sx, deckY + localTrussH, zSide);
          this.bridgeGroup.add(topChord);

          // Angled end portal posts (signature trapezoidal Pratt truss silhouette)
          const endLen = Math.hypot(panelW, localTrussH);
          const endAngle = Math.atan2(localTrussH, panelW);

          const leftEndPost = new THREE.Mesh(
            new THREE.BoxGeometry(endLen, 0.36, 0.38),
            steelMat
          );
          leftEndPost.rotation.z = endAngle;
          leftEndPost.position.set(xStart + panelW * 0.5, deckY + localTrussH * 0.5, zSide);
          this.bridgeGroup.add(leftEndPost);

          const rightEndPost = new THREE.Mesh(
            new THREE.BoxGeometry(endLen, 0.36, 0.38),
            steelMat
          );
          rightEndPost.rotation.z = -endAngle;
          rightEndPost.position.set(xEnd - panelW * 0.5, deckY + localTrussH * 0.5, zSide);
          this.bridgeGroup.add(rightEndPost);

          // Interior vertical posts & Pratt tension/compression diagonal web bars
          for (let p = 1; p < panels; p++) {
            const vx = xStart + p * panelW;
            const post = new THREE.Mesh(
              new THREE.BoxGeometry(isSwing && p === 3 ? 0.42 : 0.26, localTrussH, 0.28),
              steelMat
            );
            post.position.set(vx, deckY + localTrussH * 0.5, zSide);
            this.bridgeGroup.add(post);

            if (p < panels - 1) {
              const diagLen = Math.hypot(panelW, localTrussH);
              const leftHalf = p < panels / 2;
              const angle = Math.atan2(localTrussH, panelW) * (leftHalf ? -1 : 1);

              const diag = new THREE.Mesh(
                new THREE.BoxGeometry(diagLen, 0.17, 0.18),
                steelMat
              );
              diag.rotation.z = angle;
              diag.position.set(vx + panelW * 0.5, deckY + localTrussH * 0.5, zSide);
              this.bridgeGroup.add(diag);

              // Slender Pratt counter-diagonal across the two central panels
              if (p === 2 || p === 3) {
                const counter = new THREE.Mesh(
                  new THREE.BoxGeometry(diagLen, 0.1, 0.11),
                  darkSteelMat
                );
                counter.rotation.z = -angle;
                counter.position.set(vx + panelW * 0.5, deckY + localTrussH * 0.5, zSide);
                this.bridgeGroup.add(counter);
              }
            }
          }
        }

        // Overhead transverse struts & X-bracing portal frames
        for (let p = 1; p < panels; p++) {
          const vx = xStart + p * panelW;
          const beam = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.28, 5.15), steelMat);
          beam.position.set(vx, deckY + localTrussH, 0);
          this.bridgeGroup.add(beam);

          // Portal knee-braces at each span entrance
          if (p === 1 || p === panels - 1) {
            for (const side of [-1, 1]) {
              const knee = new THREE.Mesh(new THREE.BoxGeometry(0.18, 1.55, 0.18), darkSteelMat);
              knee.rotation.x = side * 0.78;
              knee.position.set(vx, deckY + localTrussH - 0.65, side * 1.82);
              this.bridgeGroup.add(knee);
            }
          }

          // Overhead horizontal X-bracing between transverse struts
          if (p < panels - 1) {
            const xLen = Math.hypot(panelW, 4.9);
            const xAng = Math.atan2(4.9, panelW);
            for (const sign of [-1, 1]) {
              const brace = new THREE.Mesh(
                new THREE.BoxGeometry(xLen, 0.11, 0.11),
                darkSteelMat
              );
              brace.rotation.y = sign * xAng;
              brace.position.set(vx + panelW * 0.5, deckY + localTrussH + 0.08, 0);
              this.bridgeGroup.add(brace);
            }
          }
        }

        // Central swing span riveted steel turntable drum & massive pivot pier
        if (isSwing) {
          const drumPier = new THREE.Mesh(
            new THREE.CylinderGeometry(4.2, 4.85, 38.0, 14),
            stoneMat
          );
          drumPier.position.set(sx, -12.0, 0);
          drumPier.castShadow = true;
          drumPier.receiveShadow = true;
          this.bridgeGroup.add(drumPier);

          const drumCap = new THREE.Mesh(
            new THREE.CylinderGeometry(4.55, 4.4, 0.68, 14),
            capStoneMat
          );
          drumCap.position.set(sx, 6.25, 0);
          this.bridgeGroup.add(drumCap);

          // Riveted steel swing gear ring drum
          const gearDrum = new THREE.Mesh(
            new THREE.CylinderGeometry(3.85, 3.85, 1.15, 20),
            darkSteelMat
          );
          gearDrum.position.set(sx, 6.75, 0);
          this.bridgeGroup.add(gearDrum);

          // Distinctive peaked central truss crown accent over the pivot
          for (const zSide of [-2.45, 2.45]) {
            for (const dir of [-1, 1]) {
              const peakBar = new THREE.Mesh(
                new THREE.BoxGeometry(4.5, 0.28, 0.3),
                steelMat
              );
              peakBar.rotation.z = -dir * 0.38;
              peakBar.position.set(sx + dir * 2.0, deckY + localTrussH + 0.72, zSide);
              this.bridgeGroup.add(peakBar);
            }
          }
        }

        // Floor cross-beams beneath timber deck
        for (let p = 0; p <= panels; p++) {
          const vx = xStart + p * panelW;
          const floorBeam = new THREE.Mesh(
            new THREE.BoxGeometry(0.24, 0.44, 5.1),
            darkSteelMat
          );
          floorBeam.position.set(vx, deckY - 0.42, 0);
          this.bridgeGroup.add(floorBeam);
        }
      }
    }

    this.bridgeGroup.position.set(0, 0, this.currentSpot.bridgeZ);
  }

  /**
   * Iconic Fredericton Neo-Gothic Christ Church Cathedral (1853) & heritage waterfront brick skyline.
   */
  private buildFrederictonCathedralAndSkyline(): void {
    const masonry = getBridgeMasonryPBR(2, 2);
    const stone = new THREE.MeshStandardMaterial({
      map: masonry.map,
      normalMap: masonry.normalMap,
      normalScale: new THREE.Vector2(0.95, 0.95),
      color: '#ccc2b0',
      roughness: 0.86,
      metalness: 0.04,
    });
    const trimStone = new THREE.MeshStandardMaterial({
      color: '#b8ae9c',
      roughness: 0.82,
      metalness: 0.04,
    });
    const slate = new THREE.MeshStandardMaterial({
      color: '#2c3a44',
      roughness: 0.62,
      metalness: 0.14,
    });
    const copper = new THREE.MeshStandardMaterial({
      color: '#4c7c6a',
      roughness: 0.46,
      metalness: 0.38,
    });
    const gold = new THREE.MeshStandardMaterial({
      color: '#ebca6a',
      roughness: 0.24,
      metalness: 0.86,
    });
    const lancetMat = new THREE.MeshStandardMaterial({
      color: '#1b2229',
      emissive: new THREE.Color('#6a4c28'),
      emissiveIntensity: 0.45,
      roughness: 0.35,
      metalness: 0.2,
    });
    const louverMat = new THREE.MeshStandardMaterial({
      color: '#272c2f',
      roughness: 0.88,
    });
    this.cathedralWindowMats.push(lancetMat);

    // Deep foundation plinth so cathedral never floats on sloping riverbank
    const plinth = new THREE.Mesh(new THREE.BoxGeometry(14.5, 14, 24), stone);
    plinth.position.set(0, -6.5, 0);
    this.cathedralGroup.add(plinth);

    // Main nave
    const nave = new THREE.Mesh(new THREE.BoxGeometry(10.8, 9.6, 20.5), stone);
    nave.position.set(0, 4.8, 0);
    this.cathedralGroup.add(nave);

    // Steeply pitched Gothic slate gable roof
    const naveRoof = new THREE.Mesh(createPitchedRoofGeometry(12.2, 6.8, 21.4), slate);
    naveRoof.position.set(0, 9.4, 0);
    this.cathedralGroup.add(naveRoof);

    // Crossing transept wings with pitched slate roofs
    const transept = new THREE.Mesh(new THREE.BoxGeometry(15.2, 9.0, 6.4), stone);
    transept.position.set(0, 4.5, -2.5);
    this.cathedralGroup.add(transept);

    const transeptRoof = new THREE.Mesh(createPitchedRoofGeometry(7.2, 5.4, 15.8), slate);
    transeptRoof.rotation.y = Math.PI / 2;
    transeptRoof.position.set(0, 8.9, -2.5);
    this.cathedralGroup.add(transeptRoof);

    // Corner & nave bay stone buttresses + dark lancet arched windows
    const lancetGeo = createLancetWindowGeometry(1.3, 4.6);
    for (const side of [-1, 1]) {
      for (const bz of [-8.8, -5.2, 1.4, 5.0, 8.6]) {
        const buttress = new THREE.Mesh(new THREE.BoxGeometry(1.1, 8.6, 0.9), trimStone);
        buttress.position.set(side * 5.75, 4.3, bz);
        this.cathedralGroup.add(buttress);

        const cap = new THREE.Mesh(new THREE.ConeGeometry(0.68, 1.35, 4), trimStone);
        cap.rotation.y = Math.PI / 4;
        cap.position.set(side * 5.75, 9.25, bz);
        this.cathedralGroup.add(cap);
      }

      for (const wz of [-7.0, 3.2, 6.8]) {
        const win = new THREE.Mesh(lancetGeo, lancetMat);
        win.rotation.y = side > 0 ? Math.PI / 2 : -Math.PI / 2;
        win.position.set(side * 5.46, 2.8, wz);
        this.cathedralGroup.add(win);
      }
    }

    // West front great lancet window facing river
    const frontWin = new THREE.Mesh(createLancetWindowGeometry(2.8, 5.6), lancetMat);
    frontWin.rotation.y = Math.PI;
    frontWin.position.set(0, 2.9, -10.32);
    this.cathedralGroup.add(frontWin);

    // Bell tower rising from crossing with stepped corner buttresses
    const towerZ = -2.5;
    const tower = new THREE.Mesh(new THREE.BoxGeometry(5.8, 18.5, 5.8), stone);
    tower.position.set(0, 10.6, towerZ);
    this.cathedralGroup.add(tower);

    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        const tb = new THREE.Mesh(new THREE.BoxGeometry(1.15, 17.5, 1.15), trimStone);
        tb.position.set(sx * 2.85, 9.8, towerZ + sz * 2.85);
        this.cathedralGroup.add(tb);

        // 4 corner Gothic pinnacles flanking spire base
        const pinnacleShaft = new THREE.Mesh(new THREE.BoxGeometry(0.95, 2.4, 0.95), trimStone);
        pinnacleShaft.position.set(sx * 2.7, 20.6, towerZ + sz * 2.7);
        this.cathedralGroup.add(pinnacleShaft);

        const pinnacleSpire = new THREE.Mesh(new THREE.ConeGeometry(0.68, 4.2, 4), trimStone);
        pinnacleSpire.rotation.y = Math.PI / 4;
        pinnacleSpire.position.set(sx * 2.7, 23.8, towerZ + sz * 2.7);
        this.cathedralGroup.add(pinnacleSpire);
      }
    }

    // Louvered belfry arches on all 4 faces
    for (let f = 0; f < 4; f++) {
      const belfry = new THREE.Group();
      belfry.position.set(0, 16.0, towerZ);
      belfry.rotation.y = f * (Math.PI / 2);

      const frame = new THREE.Mesh(createLancetWindowGeometry(2.1, 3.6), louverMat);
      frame.position.set(0, -1.6, 2.94);
      belfry.add(frame);

      for (let s = 0; s < 5; s++) {
        const slat = new THREE.Mesh(new THREE.BoxGeometry(1.75, 0.14, 0.16), trimStone);
        slat.position.set(0, -1.25 + s * 0.56, 2.98);
        belfry.add(slat);
      }
      this.cathedralGroup.add(belfry);
    }

    // Molded stone cornice parapet
    const cornice = new THREE.Mesh(new THREE.BoxGeometry(6.5, 0.9, 6.5), trimStone);
    cornice.position.set(0, 19.8, towerZ);
    this.cathedralGroup.add(cornice);

    // Tall oxidized-copper octagonal spire crowned with a delicate gold cross
    const spire = new THREE.Mesh(new THREE.ConeGeometry(2.85, 20.5, 8), copper);
    spire.position.set(0, 30.2, towerZ);
    this.cathedralGroup.add(spire);

    // Tiny lucarne dormer spirelets around copper spire base
    for (let f = 0; f < 4; f++) {
      const dormer = new THREE.Mesh(new THREE.ConeGeometry(0.45, 2.8, 4), copper);
      dormer.position.set(
        Math.sin(f * Math.PI * 0.5) * 2.15,
        22.0,
        towerZ + Math.cos(f * Math.PI * 0.5) * 2.15
      );
      this.cathedralGroup.add(dormer);
    }

    // Gold orb & cross finial
    const orb = new THREE.Mesh(new THREE.SphereGeometry(0.32, 8, 6), gold);
    orb.position.set(0, 40.6, towerZ);
    this.cathedralGroup.add(orb);

    const crossVert = new THREE.Mesh(new THREE.BoxGeometry(0.16, 2.5, 0.16), gold);
    crossVert.position.set(0, 41.8, towerZ);
    this.cathedralGroup.add(crossVert);

    const crossBar = new THREE.Mesh(new THREE.BoxGeometry(1.3, 0.15, 0.15), gold);
    crossBar.position.set(0, 42.15, towerZ);
    this.cathedralGroup.add(crossBar);

    // Flanking historic Fredericton waterfront brick buildings with pitched roofs & warm windows
    const brickPalette = ['#7d4639', '#6e3d32', '#8c5342', '#734a3c', '#854e3c'];
    const winStripMat = new THREE.MeshStandardMaterial({
      color: '#2d261f',
      emissive: new THREE.Color('#d89c4c'),
      emissiveIntensity: 0.35,
      roughness: 0.4,
    });
    this.cathedralWindowMats.push(winStripMat);

    const blocks = [
      { x: -24, z: 5, w: 12.5, h: 8.2, d: 8.4 },
      { x: -41, z: 7, w: 14.2, h: 9.8, d: 9.2 },
      { x: 23, z: 5, w: 13.0, h: 8.6, d: 8.2 },
      { x: 39, z: 4, w: 10.6, h: 7.1, d: 7.4 },
      { x: 56, z: 8, w: 15.8, h: 10.6, d: 10.2 },
    ];
    blocks.forEach((b, idx) => {
      const bm = new THREE.MeshStandardMaterial({
        color: brickPalette[idx % brickPalette.length],
        roughness: 0.88,
      });
      // Deep base so flanking buildings always ground cleanly into sloped bank
      const body = new THREE.Mesh(new THREE.BoxGeometry(b.w, b.h + 8, b.d), bm);
      body.position.set(b.x, b.h * 0.5 - 4.0, b.z);
      this.cathedralGroup.add(body);

      const roof = new THREE.Mesh(createPitchedRoofGeometry(b.d + 0.8, 3.0, b.w + 0.6), slate);
      roof.rotation.y = Math.PI / 2;
      roof.position.set(b.x, b.h, b.z);
      this.cathedralGroup.add(roof);

      // Subtle glowing window rows facing the river
      for (const rowY of [b.h * 0.42, b.h * 0.72]) {
        const cols = Math.max(2, Math.floor(b.w / 3.2));
        for (let c = 0; c < cols; c++) {
          const wx = b.x - b.w * 0.35 + (cols === 1 ? 0 : (c / (cols - 1)) * b.w * 0.7);
          const pane = new THREE.Mesh(new THREE.PlaneGeometry(1.1, 1.45), winStripMat);
          pane.rotation.y = Math.PI;
          pane.position.set(wx, rowY, b.z - b.d * 0.51);
          this.cathedralGroup.add(pane);
        }
      }
    });
  }

  /**
   * Iconic Fredericton Lighthouse on the Green: white octagonal tapered timber tower
   * with red lantern gallery cap near the waterfront.
   */
  private buildFrederictonLighthouse(): void {
    const stonePlinthMat = new THREE.MeshStandardMaterial({
      color: '#7c776e',
      roughness: 0.92,
    });
    const whiteTimberMat = new THREE.MeshStandardMaterial({
      color: '#f0ece2',
      roughness: 0.72,
      metalness: 0.04,
    });
    const redCapMat = new THREE.MeshStandardMaterial({
      color: '#a32823',
      roughness: 0.48,
      metalness: 0.22,
    });
    const railMat = new THREE.MeshStandardMaterial({
      color: '#2d3336',
      roughness: 0.62,
      metalness: 0.55,
    });
    this.lighthouseLanternMat = new THREE.MeshStandardMaterial({
      color: '#fff2cc',
      emissive: new THREE.Color('#ffbe5e'),
      emissiveIntensity: 1.5,
      roughness: 0.18,
    });

    // Deep granite plinth embedded firmly into bank
    const plinth = new THREE.Mesh(new THREE.CylinderGeometry(2.35, 2.75, 4.4, 8), stonePlinthMat);
    plinth.position.set(0, -1.6, 0);
    this.lighthouseGroup.add(plinth);

    // Tapered white octagonal timber tower
    const tower = new THREE.Mesh(new THREE.CylinderGeometry(1.18, 2.02, 11.4, 8), whiteTimberMat);
    tower.position.set(0, 6.2, 0);
    tower.castShadow = true;
    tower.receiveShadow = true;
    this.lighthouseGroup.add(tower);

    // Small gable doorway facing water
    const porch = new THREE.Mesh(new THREE.BoxGeometry(1.5, 2.3, 1.3), whiteTimberMat);
    porch.position.set(0, 1.65, -2.05);
    this.lighthouseGroup.add(porch);

    const porchRoof = new THREE.Mesh(createPitchedRoofGeometry(1.85, 0.75, 1.55), redCapMat);
    porchRoof.position.set(0, 2.8, -2.05);
    this.lighthouseGroup.add(porchRoof);

    const door = new THREE.Mesh(new THREE.PlaneGeometry(0.75, 1.6), redCapMat);
    door.rotation.y = Math.PI;
    door.position.set(0, 1.45, -2.72);
    this.lighthouseGroup.add(door);

    // Red gallery deck floor & dark octagonal perimeter railing
    const gallery = new THREE.Mesh(new THREE.CylinderGeometry(1.82, 1.32, 0.42, 8), redCapMat);
    gallery.position.set(0, 12.0, 0);
    this.lighthouseGroup.add(gallery);

    const railRing = new THREE.Mesh(new THREE.TorusGeometry(1.66, 0.055, 6, 8), railMat);
    railRing.rotation.x = Math.PI / 2;
    railRing.rotation.z = Math.PI / 8;
    railRing.position.set(0, 12.88, 0);
    this.lighthouseGroup.add(railRing);

    for (let k = 0; k < 8; k++) {
      const ang = (k * Math.PI) / 4;
      const post = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 0.88, 5), railMat);
      post.position.set(Math.sin(ang) * 1.66, 12.5, Math.cos(ang) * 1.66);
      this.lighthouseGroup.add(post);
    }

    // Glowing glass lantern room
    const lantern = new THREE.Mesh(
      new THREE.CylinderGeometry(0.95, 0.95, 1.65, 8),
      this.lighthouseLanternMat
    );
    lantern.position.set(0, 13.0, 0);
    this.lighthouseGroup.add(lantern);

    // Iconic red conical cupola cap & brass lightning spire
    const cupola = new THREE.Mesh(new THREE.ConeGeometry(1.42, 1.95, 8), redCapMat);
    cupola.position.set(0, 14.78, 0);
    this.lighthouseGroup.add(cupola);

    const finial = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.05, 1.15, 6), railMat);
    finial.position.set(0, 16.2, 0);
    this.lighthouseGroup.add(finial);
  }

  /** Builds 2 authentic bobbing red/green Saint John River navigation channel buoys. */
  private buildNavigationBuoys(): void {
    const configs = [
      { x: -24, z: 30, color: '#c42e27', beacon: '#ff5247', isStarboard: true, phase: 0.4 },
      { x: 26, z: 38, color: '#1d7847', beacon: '#42f58d', isStarboard: false, phase: 2.3 },
    ];

    const whiteBandMat = new THREE.MeshStandardMaterial({
      color: '#f2f2ee',
      roughness: 0.55,
    });

    for (const cfg of configs) {
      const g = new THREE.Group();
      const bodyMat = new THREE.MeshStandardMaterial({
        color: cfg.color,
        roughness: 0.45,
        metalness: 0.35,
      });
      const beaconMat = new THREE.MeshStandardMaterial({
        color: cfg.beacon,
        emissive: new THREE.Color(cfg.beacon),
        emissiveIntensity: 1.4,
        roughness: 0.2,
      });

      // Submerged ballast skirt & wide buoyant float hull
      const floatBase = new THREE.Mesh(new THREE.CylinderGeometry(0.68, 0.52, 0.95, 12), bodyMat);
      floatBase.position.y = 0.05;
      g.add(floatBase);

      // Reflective white waterline collar band
      const band = new THREE.Mesh(new THREE.CylinderGeometry(0.7, 0.69, 0.16, 12), whiteBandMat);
      band.position.y = 0.32;
      g.add(band);

      // Starboard red nun top cone vs port green can flat cylinder
      if (cfg.isStarboard) {
        const cone = new THREE.Mesh(new THREE.ConeGeometry(0.56, 1.35, 10), bodyMat);
        cone.position.y = 1.18;
        g.add(cone);
      } else {
        const cage = new THREE.Mesh(new THREE.CylinderGeometry(0.46, 0.52, 1.15, 10), bodyMat);
        cage.position.y = 1.08;
        g.add(cage);
      }

      // Top beacon mast & glowing LED cap
      const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.07, 0.58, 6), bodyMat);
      mast.position.y = cfg.isStarboard ? 1.98 : 1.88;
      g.add(mast);

      const beacon = new THREE.Mesh(new THREE.SphereGeometry(0.14, 8, 6), beaconMat);
      beacon.position.y = cfg.isStarboard ? 2.32 : 2.22;
      g.add(beacon);

      g.position.set(cfg.x, 0, cfg.z);
      this.buoysGroup.add(g);
      this.buoys.push({
        group: g,
        baseX: cfg.x,
        baseZ: cfg.z,
        phase: cfg.phase,
        beaconMat,
      });
    }
  }

  /** Builds 4 sculpted gliding river ospreys with hinged arched wings soaring above the valley. */
  private buildRiverOspreys(): void {
    const darkBrown = new THREE.MeshStandardMaterial({ color: '#3b2f24', roughness: 0.85 });
    const whiteUnder = new THREE.MeshStandardMaterial({ color: '#ece9e1', roughness: 0.82 });
    const beakMat = new THREE.MeshStandardMaterial({ color: '#242220', roughness: 0.6 });

    const makeWingHalf = (side: number): THREE.Group => {
      const pivot = new THREE.Group();
      // Inner cambered arm wing
      const inner = new THREE.Mesh(new THREE.BoxGeometry(1.15, 0.08, 0.44), darkBrown);
      inner.position.set(side * 0.58, 0.08, 0.04);
      inner.rotation.z = side * 0.14;
      inner.rotation.y = side * 0.16;
      pivot.add(inner);

      const innerLight = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.04, 0.36), whiteUnder);
      innerLight.position.set(side * 0.56, 0.03, 0.04);
      innerLight.rotation.z = side * 0.14;
      innerLight.rotation.y = side * 0.16;
      pivot.add(innerLight);

      // Iconic crooked osprey outer primary hand wing swept slightly back
      const outer = new THREE.Mesh(new THREE.BoxGeometry(1.05, 0.06, 0.3), darkBrown);
      outer.position.set(side * 1.56, 0.08, -0.18);
      outer.rotation.z = -side * 0.16;
      outer.rotation.y = -side * 0.32;
      pivot.add(outer);

      // Feathered primary wingtip taper
      const tip = new THREE.Mesh(new THREE.BoxGeometry(0.45, 0.04, 0.16), darkBrown);
      tip.position.set(side * 2.18, -0.02, -0.38);
      tip.rotation.z = -side * 0.22;
      tip.rotation.y = -side * 0.42;
      pivot.add(tip);

      return pivot;
    };

    const flightSpecs = [
      { cx: -14, cz: 50, rx: 32, rz: 18, alt: 22.5, speed: 0.16, phase: 0.2, rate: 4.1 },
      { cx: 18, cz: 58, rx: 38, rz: 22, alt: 26.0, speed: -0.13, phase: 2.1, rate: 3.7 },
      { cx: -32, cz: 66, rx: 28, rz: 16, alt: 28.5, speed: 0.15, phase: 4.0, rate: 4.4 },
      { cx: 34, cz: 46, rx: 26, rz: 15, alt: 20.5, speed: -0.17, phase: 5.2, rate: 3.9 },
    ];

    flightSpecs.forEach((fs, idx) => {
      const bird = new THREE.Group();
      // Fuselage body (+Z forward)
      const body = new THREE.Mesh(new THREE.SphereGeometry(0.22, 8, 6), whiteUnder);
      body.scale.set(0.95, 0.72, 2.25);
      bird.add(body);

      const back = new THREE.Mesh(new THREE.SphereGeometry(0.2, 8, 6), darkBrown);
      back.scale.set(0.92, 0.48, 2.0);
      back.position.set(0, 0.08, -0.02);
      bird.add(back);

      // Head & hooked dark beak
      const head = new THREE.Mesh(new THREE.SphereGeometry(0.14, 7, 6), whiteUnder);
      head.position.set(0, 0.06, 0.56);
      bird.add(head);

      const beak = new THREE.Mesh(new THREE.ConeGeometry(0.055, 0.18, 5), beakMat);
      beak.rotation.x = Math.PI * 0.52;
      beak.position.set(0, 0.03, 0.72);
      bird.add(beak);

      // Fan tail
      const tail = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.04, 0.42), darkBrown);
      tail.position.set(0, 0.02, -0.56);
      bird.add(tail);

      const leftWing = makeWingHalf(-1);
      const rightWing = makeWingHalf(1);
      bird.add(leftWing, rightWing);

      bird.scale.setScalar(1.08 + (idx % 2) * 0.18);
      this.ospreysGroup.add(bird);
      this.ospreys.push({
        group: bird,
        leftWing,
        rightWing,
        centerX: fs.cx,
        centerZ: fs.cz,
        radiusX: fs.rx,
        radiusZ: fs.rz,
        altitude: fs.alt,
        speed: fs.speed,
        phase: fs.phase,
        flapRate: fs.rate,
        flapPhase: idx * 1.6,
      });
    });
  }

  /**
   * Rebuilds Acadian forest shorelines (white spruce + early-autumn sugar maples with Nano Banana
   * alpha-cutout crowns & GLSL wind sway) plus shoreline granite riprap rocks aligned to the active spot.
   */
  private rebuildShorelines(): void {
    while (this.shoreGroup.children.length > 0) {
      this.shoreGroup.remove(this.shoreGroup.children[0]);
    }

    const spot = this.currentSpot;
    const rng = createSeededRng(spot.depthSeed + 11.7);

    const spruceMax = 140;
    const mapleMax = 108;
    const spruceTrunks = new THREE.InstancedMesh(this.spruceTrunkGeo, this.spruceTrunkMat, spruceMax);
    const spruceCrowns = new THREE.InstancedMesh(this.spruceCrownGeo, this.spruceFoliageMat, spruceMax);
    const mapleTrunks = new THREE.InstancedMesh(this.mapleTrunkGeo, this.mapleTrunkMat, mapleMax);
    const mapleCrowns = new THREE.InstancedMesh(this.mapleCrownGeo, this.mapleFoliageMat, mapleMax);

    const dummy = new THREE.Object3D();
    const color = new THREE.Color();

    // Subtle instance tint variations preserving natural Nano Banana foliage colors
    const sprucePalette = ['#d8e6d2', '#bfd4be', '#a6c4a9', '#c8dcbf', '#9db8a2', '#d2e2cc'];
    const maplePalette = [
      '#ffffff', // natural green/amber/crimson spray
      '#d5e8b6', // deep late-summer green
      '#edf0ba', // warm sunlit gold-green
      '#ffe4aa', // golden amber
      '#ffcca2', // rich copper-orange
      '#f8b7a2', // hints of scarlet crimson
      '#dde6c4', // woodland olive green
    ];

    const cathX = spot.cathedralOffsetX;
    const cathZ = spot.cathedralOffsetZ;
    const lhX = THREE.MathUtils.clamp(cathX + 46, -56, 56);
    const lhZ = findBankZ(lhX, 1.4, 76, 0.5, 42, spot.id);

    const isClearSightline = (x: number, z: number): boolean => {
      // Keep trees off the Bill Thorpe Walking Bridge deck
      if (Math.abs(z - spot.bridgeZ) < 6.8 && Math.abs(x) < 126) return false;
      // Keep historic cathedral lawn & front river view crisp
      if (Math.abs(x - cathX) < 16 && z < cathZ + 6 && z > cathZ - 26) return false;
      // Keep Lighthouse on the Green shoreline clear
      if (Math.hypot(x - lhX, z - lhZ) < 8.5) return false;
      return true;
    };

    let si = 0;
    for (let attempt = 0; attempt < spruceMax * 5 && si < spruceMax; attempt++) {
      const farSide = rng() > 0.28;
      const x = (rng() - 0.5) * 284;
      const z = farSide ? 82 + rng() * 56 : -46 - rng() * 48;
      const rawY = getRiverbedHeight(x, z, spot.id);
      if (rawY < 0.75) continue;
      if (!isClearSightline(x, z)) continue;

      const scale = 0.8 + rng() * 0.92;
      const yaw = rng() * Math.PI * 2;
      const leanX = (rng() - 0.5) * 0.05;
      const leanZ = (rng() - 0.5) * 0.05;

      // Root trunk firmly INTO bank slope (y = groundY - 0.8)
      dummy.position.set(x, rawY - 0.8, z);
      dummy.rotation.set(leanX, yaw, leanZ);
      dummy.scale.set(scale * (0.9 + rng() * 0.2), scale, scale * (0.9 + rng() * 0.2));
      dummy.updateMatrix();
      spruceTrunks.setMatrixAt(si, dummy.matrix);
      spruceCrowns.setMatrixAt(si, dummy.matrix);

      color.set(sprucePalette[Math.floor(rng() * sprucePalette.length)]);
      spruceCrowns.setColorAt(si, color);
      si++;
    }
    spruceTrunks.count = si;
    spruceCrowns.count = si;
    spruceTrunks.instanceMatrix.needsUpdate = true;
    spruceCrowns.instanceMatrix.needsUpdate = true;
    if (spruceCrowns.instanceColor) spruceCrowns.instanceColor.needsUpdate = true;

    let mi = 0;
    for (let attempt = 0; attempt < mapleMax * 5 && mi < mapleMax; attempt++) {
      const farSide = rng() > 0.3;
      const x = (rng() - 0.5) * 276;
      const z = farSide ? 80 + rng() * 46 : -45 - rng() * 42;
      const rawY = getRiverbedHeight(x, z, spot.id);
      if (rawY < 0.65) continue;
      if (!isClearSightline(x, z)) continue;

      const scale = 0.82 + rng() * 0.88;
      const yaw = rng() * Math.PI * 2;
      const leanX = (rng() - 0.5) * 0.07;
      const leanZ = (rng() - 0.5) * 0.07;

      // Root trunk firmly INTO bank slope (y = groundY - 0.8)
      dummy.position.set(x, rawY - 0.8, z);
      dummy.rotation.set(leanX, yaw, leanZ);
      dummy.scale.set(scale * (0.95 + rng() * 0.2), scale, scale * (0.95 + rng() * 0.2));
      dummy.updateMatrix();
      mapleTrunks.setMatrixAt(mi, dummy.matrix);
      mapleCrowns.setMatrixAt(mi, dummy.matrix);

      color.set(maplePalette[Math.floor(rng() * maplePalette.length)]);
      mapleCrowns.setColorAt(mi, color);
      mi++;
    }
    mapleTrunks.count = mi;
    mapleCrowns.count = mi;
    mapleTrunks.instanceMatrix.needsUpdate = true;
    mapleCrowns.instanceMatrix.needsUpdate = true;
    if (mapleCrowns.instanceColor) mapleCrowns.instanceColor.needsUpdate = true;

    // Shoreline granite riprap rocks lining both banks along the waterline
    const riprapCount = 150;
    const riprap = new THREE.InstancedMesh(this.riprapGeo, this.riprapMat, riprapCount);
    let ri = 0;
    for (let i = 0; i < riprapCount; i++) {
      const farSide = i < riprapCount * 0.65;
      const x = (rng() - 0.5) * 235;
      const waterZ = farSide
        ? findBankZ(x, 0.1, 76, 0.5, 36, spot.id)
        : findBankZ(x, 0.1, -44, -0.5, 36, spot.id);
      const z = waterZ + (rng() - 0.5) * 3.8;
      const y = getRiverbedHeight(x, z, spot.id);
      const sx = 0.65 + rng() * 1.45;
      const sy = 0.45 + rng() * 0.85;
      const sz = 0.6 + rng() * 1.3;
      dummy.position.set(x, y + sy * 0.12 - 0.15, z);
      dummy.rotation.set((rng() - 0.5) * 0.35, rng() * Math.PI * 2, (rng() - 0.5) * 0.35);
      dummy.scale.set(sx, sy, sz);
      dummy.updateMatrix();
      riprap.setMatrixAt(ri, dummy.matrix);

      const tint = 0.82 + rng() * 0.28;
      color.setRGB(tint, tint * 0.98, tint * 0.93);
      riprap.setColorAt(ri, color);
      ri++;
    }
    riprap.count = ri;
    riprap.instanceMatrix.needsUpdate = true;
    if (riprap.instanceColor) riprap.instanceColor.needsUpdate = true;

    this.shoreGroup.add(spruceTrunks, spruceCrowns, mapleTrunks, mapleCrowns, riprap);
  }

  private rebuildUnderwaterStructure(): void {
    // Only dispose non-shared per-spot driftwood geometries
    while (this.structureGroup.children.length > 0) {
      const child = this.structureGroup.children[0];
      this.structureGroup.remove(child);
      if (child instanceof THREE.Mesh && child.userData.disposeGeometry === true) {
        child.geometry.dispose();
      }
    }

    const spot = this.currentSpot;
    const rng = createSeededRng(spot.depthSeed + 4.3);

    // 1. Update riverbed vertex heights
    const pos = this.riverbedMesh.geometry.getAttribute('position') as THREE.BufferAttribute;
    for (let i = 0; i < pos.count; i++) {
      const vx = pos.getX(i);
      const vz = pos.getZ(i);
      pos.setY(i, getRiverbedHeight(vx, vz, spot.id));
    }
    pos.needsUpdate = true;
    this.riverbedMesh.geometry.computeVertexNormals();

    // 2. Sculpted fractured river boulders (3 archetypes: granite, shale ledge, erratic) + companion cobble clusters
    this.rockColliders.length = 0;
    const totalBoulders = Math.round(110 * spot.boulderDensity);
    const companionCount = 40;
    const countA = Math.ceil(totalBoulders * 0.36);
    const countB = Math.ceil(totalBoulders * 0.34) + Math.ceil(companionCount * 0.5);
    const countC = totalBoulders - Math.ceil(totalBoulders * 0.36) - Math.ceil(totalBoulders * 0.34) + Math.floor(companionCount * 0.5);
    const bouldersA = new THREE.InstancedMesh(this.boulderGeoA, this.boulderMat, Math.max(1, countA));
    const bouldersB = new THREE.InstancedMesh(this.boulderGeoB, this.boulderMat, Math.max(1, countB));
    const bouldersC = new THREE.InstancedMesh(this.boulderGeoC, this.boulderMat, Math.max(1, countC));
    const dummy = new THREE.Object3D();
    const color = new THREE.Color();

    let biA = 0;
    let biB = 0;
    let biC = 0;
    const placedLarge: Array<{ x: number; z: number; sx: number; sz: number }> = [];

    for (let i = 0; i < totalBoulders; i++) {
      const x = (rng() - 0.5) * 68;
      const z = -8 + rng() * 62;
      const y = getRiverbedHeight(x, z, spot.id);
      if (y > -0.6) continue;
      const sx = 0.58 + rng() * 1.48;
      const sy = 0.44 + rng() * 0.86;
      const sz = 0.58 + rng() * 1.42;
      const cy = y + sy * 0.26;
      dummy.position.set(x, cy, z);
      dummy.scale.set(sx, sy, sz);
      dummy.rotation.set((rng() - 0.5) * 0.32, rng() * Math.PI * 2, (rng() - 0.5) * 0.32);
      dummy.updateMatrix();

      const tint = 0.78 + rng() * 0.36;
      color.setRGB(tint, tint * 0.99, tint * 0.93);

      const mod = i % 3;
      let flattenY = 0.68;
      if (mod === 0 && biA < countA) {
        bouldersA.setMatrixAt(biA, dummy.matrix);
        bouldersA.setColorAt(biA, color);
        biA++;
        flattenY = 0.68;
      } else if (mod === 1 && biB < countB) {
        bouldersB.setMatrixAt(biB, dummy.matrix);
        bouldersB.setColorAt(biB, color);
        biB++;
        flattenY = 0.48;
      } else if (biC < countC) {
        bouldersC.setMatrixAt(biC, dummy.matrix);
        bouldersC.setColorAt(biC, color);
        biC++;
        flattenY = 0.78;
      } else if (biA < countA) {
        bouldersA.setMatrixAt(biA, dummy.matrix);
        bouldersA.setColorAt(biA, color);
        biA++;
        flattenY = 0.68;
      } else if (biB < countB) {
        bouldersB.setMatrixAt(biB, dummy.matrix);
        bouldersB.setColorAt(biB, color);
        biB++;
        flattenY = 0.48;
      } else {
        continue;
      }

      const rx = sx * 0.88;
      const ry = sy * flattenY * 0.84;
      const rz = sz * 0.88;
      this.rockColliders.push({ x, y: cy, z, rx, ry, rz, topY: cy + ry });
      if (sx > 1.05 || sz > 1.05) {
        placedLarge.push({ x, z, sx, sz });
      }
    }

    // Companion smaller cobble stones clustered tightly around larger boulder bases
    if (placedLarge.length > 0) {
      for (let c = 0; c < companionCount; c++) {
        const parent = placedLarge[Math.floor(rng() * placedLarge.length)];
        const angle = rng() * Math.PI * 2;
        const dist = (parent.sx + parent.sz) * 0.36 + 0.18 + rng() * 0.62;
        const cx = parent.x + Math.cos(angle) * dist;
        const cz = parent.z + Math.sin(angle) * dist;
        const cyBed = getRiverbedHeight(cx, cz, spot.id);
        if (cyBed > -0.55) continue;
        const sx = 0.24 + rng() * 0.36;
        const sy = 0.2 + rng() * 0.28;
        const sz = 0.24 + rng() * 0.34;
        const cy = cyBed + sy * 0.24;
        dummy.position.set(cx, cy, cz);
        dummy.scale.set(sx, sy, sz);
        dummy.rotation.set((rng() - 0.5) * 0.45, rng() * Math.PI * 2, (rng() - 0.5) * 0.45);
        dummy.updateMatrix();
        const tint = 0.72 + rng() * 0.34;
        color.setRGB(tint, tint * 0.98, tint * 0.92);

        if (c % 2 === 0 && biB < countB) {
          bouldersB.setMatrixAt(biB, dummy.matrix);
          bouldersB.setColorAt(biB, color);
          biB++;
        } else if (biC < countC) {
          bouldersC.setMatrixAt(biC, dummy.matrix);
          bouldersC.setColorAt(biC, color);
          biC++;
        }
      }
    }

    bouldersA.count = biA;
    bouldersB.count = biB;
    bouldersC.count = biC;
    bouldersA.instanceMatrix.needsUpdate = true;
    bouldersB.instanceMatrix.needsUpdate = true;
    bouldersC.instanceMatrix.needsUpdate = true;
    if (bouldersA.instanceColor) bouldersA.instanceColor.needsUpdate = true;
    if (bouldersB.instanceColor) bouldersB.instanceColor.needsUpdate = true;
    if (bouldersC.instanceColor) bouldersC.instanceColor.needsUpdate = true;
    this.structureGroup.add(bouldersA, bouldersB, bouldersC);

    // 3. Gnarly curved submerged driftwood logs with forked side stub branches
    for (let i = 0; i < spot.logCount; i++) {
      const len = 3.4 + rng() * 4.2;
      const r = 0.16 + rng() * 0.15;
      const logGeo = createDriftwoodGeometry(len, r, rng);
      const log = new THREE.Mesh(logGeo, this.logMat);
      log.userData.disposeGeometry = true;

      const x = (rng() - 0.5) * 44;
      const z = 4 + rng() * 44;
      const yaw = rng() * Math.PI;
      const dx = Math.cos(yaw) * len * 0.4;
      const dz = -Math.sin(yaw) * len * 0.4;
      const yL = getRiverbedHeight(x - dx, z - dz, spot.id);
      const yR = getRiverbedHeight(x + dx, z + dz, spot.id);
      const yC = (yL + yR) * 0.5;
      const slopeAngle = Math.atan2(yR - yL, len * 0.8);

      log.position.set(x, yC + r * 0.72, z);
      log.rotation.y = yaw;
      log.rotation.z = slopeAngle;
      log.rotation.x = (rng() - 0.5) * 0.18;
      this.structureGroup.add(log);
    }

    // 4. Lush crossed alpha-cutout Nano Banana Vallisneria & feathery milfoil weed beds
    const clumpCount = Math.max(24, Math.round(115 * spot.weedDensity));
    const weeds = new THREE.InstancedMesh(this.weedClumpGeo, this.weedMat, clumpCount);
    let wi = 0;
    const bedCount = Math.max(6, Math.ceil(clumpCount / 5));
    for (let c = 0; c < bedCount && wi < clumpCount; c++) {
      const cx = (rng() - 0.5) * 48;
      const cz = 3 + rng() * 46;
      const baseDepth = getRiverbedHeight(cx, cz, spot.id);
      if (baseDepth > -0.9 || baseDepth < -8.8) continue;

      const inBed = 3 + Math.floor(rng() * 4);
      for (let b = 0; b < inBed && wi < clumpCount; b++) {
        const bx = cx + (rng() - 0.5) * 3.1;
        const bz = cz + (rng() - 0.5) * 3.1;
        const by = getRiverbedHeight(bx, bz, spot.id);
        if (by > -0.85 || by < -9.0) continue;
        const hScale = 0.68 + rng() * 1.15;
        const wScale = 0.78 + rng() * 0.72;
        dummy.position.set(bx, by - 0.08, bz);
        dummy.scale.set(wScale, hScale, wScale);
        dummy.rotation.set(0, rng() * Math.PI * 2, 0);
        dummy.updateMatrix();
        weeds.setMatrixAt(wi++, dummy.matrix);
      }
    }
    weeds.count = wi;
    weeds.instanceMatrix.needsUpdate = true;
    this.structureGroup.add(weeds);
  }

  public applySpot(spotId: SpotId): void {
    this.currentSpot = SPOTS[spotId];
    this.bridgeGroup.position.set(0, 0, this.currentSpot.bridgeZ);

    // Seat Christ Church Cathedral & historic skyline firmly on the active spot's far riverbank
    const cathX = this.currentSpot.cathedralOffsetX;
    const cathZ = this.currentSpot.cathedralOffsetZ;
    const cathGroundY = Math.max(1.2, getRiverbedHeight(cathX, cathZ, spotId) - 0.8);
    this.cathedralGroup.position.set(cathX, cathGroundY, cathZ);

    // Seat Fredericton Lighthouse on the Green cleanly on the waterfront bluff near y = 1.4m
    const lhX = THREE.MathUtils.clamp(cathX + 46, -56, 56);
    const lhZ = findBankZ(lhX, 1.4, 76, 0.5, 42, spotId);
    const lhY = Math.max(0.55, getRiverbedHeight(lhX, lhZ, spotId) - 0.35);
    this.lighthouseGroup.position.set(lhX, lhY, lhZ);

    this.waterUniforms.uCurrentSpeed.value = this.currentSpot.currentSpeed;
    this.waterUniforms.uShallowColor.value.set(this.currentSpot.waterTintSurface);
    this.waterUniforms.uDeepColor.value.set(this.currentSpot.waterTintDeep);
    this.waterUniforms.uUnderwaterFogColor.value.set(this.currentSpot.underwaterFogHex);
    this.riverbedUniforms.uWaterTint.value.set(this.currentSpot.underwaterFogHex);
    this.weedUniforms.uCurrent.value = this.currentSpot.currentSpeed;
    this.weedUniforms.uWaterTint.value.set(this.currentSpot.underwaterFogHex);

    this.underwaterFog.color.set(this.currentSpot.underwaterFogHex);
    this.underwaterFog.density = this.currentSpot.underwaterFogDensity;

    this.rebuildUnderwaterStructure();
    this.rebuildShorelines();
  }

  public applyWeather(preset: WeatherPreset): void {
    this.currentWeather = preset;
    this.weatherSpec = WEATHER_SPECS[preset]();
    const w = this.weatherSpec;

    this.sunLight.position.copy(w.sunDir).multiplyScalar(110);
    this.sunLight.color.copy(w.sunColor);
    this.sunLight.intensity = w.sunIntensity;
    this.hemiLight.color.copy(w.hemiSky);
    this.hemiLight.groundColor.copy(w.hemiGround);
    this.hemiLight.intensity = w.hemiIntensity;

    this.skyUniforms.uTopColor.value.copy(w.skyTop);
    this.skyUniforms.uHorizonColor.value.copy(w.skyHorizon);
    this.skyUniforms.uBottomColor.value.copy(w.skyBottom);
    this.skyUniforms.uSunDir.value.copy(w.sunDir);
    this.skyUniforms.uSunColor.value.copy(w.sunColor);
    this.skyUniforms.uCloudTint.value.copy(w.cloudTint);
    this.skyUniforms.uCloudOpacity.value = w.cloudOpacity;

    this.waterUniforms.uSunDir.value.copy(w.sunDir);
    this.waterUniforms.uSunColor.value.copy(w.sunColor);
    this.waterUniforms.uSkyTop.value.copy(w.skyTop);
    this.waterUniforms.uSkyHorizon.value.copy(w.skyHorizon);
    this.waterUniforms.uFogColor.value.copy(w.fogColor);
    this.waterUniforms.uFogDensity.value = w.fogDensity;

    this.riverbedUniforms.uSunColor.value.copy(w.sunColor);
    this.riverbedUniforms.uSunDir.value.copy(w.sunDir);
    this.riverbedUniforms.uFogColor.value.copy(w.fogColor);
    this.riverbedUniforms.uFogDensity.value = w.fogDensity;

    this.foliageUniforms.uSunDir.value.copy(w.sunDir);
    this.foliageUniforms.uSunColor.value.copy(w.sunColor);
    this.foliageUniforms.uHemiSky.value.copy(w.hemiSky);
    this.foliageUniforms.uHemiGround.value.copy(w.hemiGround);
    this.foliageUniforms.uFogColor.value.copy(w.fogColor);
    this.foliageUniforms.uFogDensity.value = w.fogDensity;

    this.weedUniforms.uSunColor.value.copy(w.sunColor);
    this.weedUniforms.uFogColor.value.copy(w.fogColor);
    this.weedUniforms.uFogDensity.value = w.fogDensity;

    // Tune landmark lamps & window warmth to weather mood
    if (this.lighthouseLanternMat) {
      this.lighthouseLanternMat.emissiveIntensity = w.beaconIntensity * 1.15;
    }
    for (const lm of this.bridgeLampMaterials) {
      lm.emissiveIntensity = w.beaconIntensity * 0.95;
    }
    for (const wm of this.cathedralWindowMats) {
      wm.emissiveIntensity = w.beaconIntensity * 0.35;
    }

    this.surfaceFog.color.copy(w.fogColor);
    this.surfaceFog.density = w.fogDensity;
    this.renderer.toneMappingExposure = w.exposure;

    this.rebuildEnvironmentMap();
  }

  /**
   * Generates a lightweight procedural PMREM environment map matching the current sky & river
   * so the metallic crimson Lowe hull, chrome hardware, spinner blades, and wet fish scales reflect realistically.
   */
  private rebuildEnvironmentMap(): void {
    const envScene = new THREE.Scene();
    const w = this.weatherSpec;
    const domeGeo = new THREE.SphereGeometry(20, 16, 12);
    const domeMat = new THREE.ShaderMaterial({
      side: THREE.BackSide,
      uniforms: {
        uTop: { value: w.skyTop },
        uHoriz: { value: w.skyHorizon },
        uBot: { value: new THREE.Color('#133034') },
        uSunDir: { value: w.sunDir },
        uSunCol: { value: w.sunColor },
      },
      vertexShader: `varying vec3 vDir; void main(){ vDir = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
      fragmentShader: `
        uniform vec3 uTop; uniform vec3 uHoriz; uniform vec3 uBot; uniform vec3 uSunDir; uniform vec3 uSunCol;
        varying vec3 vDir;
        void main() {
          vec3 d = normalize(vDir);
          vec3 c = d.y >= 0.0 ? mix(uHoriz, uTop, pow(d.y, 0.5)) : mix(uHoriz, uBot, clamp(-d.y * 2.5, 0.0, 1.0));
          float s = max(dot(d, normalize(uSunDir)), 0.0);
          c += uSunCol * (pow(s, 18.0) * 1.4 + pow(s, 120.0) * 3.0);
          gl_FragColor = vec4(c, 1.0);
        }
      `,
    });
    const dome = new THREE.Mesh(domeGeo, domeMat);
    envScene.add(dome);

    if (this.envRenderTarget) {
      this.envRenderTarget.dispose();
    }
    this.envRenderTarget = this.pmrem.fromScene(envScene, 0.02);
    this.scene.environment = this.envRenderTarget.texture;
    domeGeo.dispose();
    domeMat.dispose();
  }

  public setUnderwaterState(submerged: boolean, blend = submerged ? 1 : 0): void {
    this.skyMesh.visible = !submerged;
    this.waterMesh.renderOrder = submerged ? 1 : 4;
    if (submerged) {
      this.scene.fog = this.underwaterFog;
      this.scene.background = this.underwaterFog.color;
      this.riverbedUniforms.uFogColor.value.copy(this.underwaterFog.color);
      this.riverbedUniforms.uFogDensity.value = this.underwaterFog.density * 1.32;
      this.riverbedUniforms.uUnderwaterMode.value = 1.0;
      this.weedUniforms.uFogColor.value.copy(this.underwaterFog.color);
      this.weedUniforms.uFogDensity.value = this.underwaterFog.density * 1.32;
      this.weedUniforms.uUnderwaterMode.value = 1.0;
      this.godRaysGroup.visible = true;
      this.godRayUniforms.uOpacity.value = this.weatherSpec.godRayOpacity * blend * 0.65;
      this.siltPoints.visible = true;
    } else {
      this.scene.fog = this.surfaceFog;
      this.scene.background = this.weatherSpec.skyHorizon;
      this.riverbedUniforms.uFogColor.value.copy(this.weatherSpec.fogColor);
      this.riverbedUniforms.uFogDensity.value = this.weatherSpec.fogDensity;
      this.riverbedUniforms.uUnderwaterMode.value = 0.0;
      this.weedUniforms.uFogColor.value.copy(this.weatherSpec.fogColor);
      this.weedUniforms.uFogDensity.value = this.weatherSpec.fogDensity;
      this.weedUniforms.uUnderwaterMode.value = 0.0;
      this.godRaysGroup.visible = false;
      this.siltPoints.visible = false;
    }
  }

  public getSpot(): SpotConfig {
    return this.currentSpot;
  }

  public getWeather(): WeatherPreset {
    return this.currentWeather;
  }

  public update(dt: number, cameraPos: THREE.Vector3): void {
    this.elapsedTime += dt;

    // Advance 4-slot splash ring buffer
    for (let i = 0; i < this.splashSlots.length; i++) {
      const slot = this.splashSlots[i];
      if (slot.w > 0.001) {
        slot.z += dt;
        if (slot.z > 6.0) slot.w = 0.0;
      }
    }

    // Decay turbulent fish boil smoothly
    if (this.fishBoilVec.z > 0.001) {
      this.fishBoilVec.z = Math.max(0, this.fishBoilVec.z - dt * 1.45);
    }

    this.skyUniforms.uTime.value = this.elapsedTime;
    this.waterUniforms.uTime.value = this.elapsedTime;
    this.riverbedUniforms.uTime.value = this.elapsedTime;
    this.weedUniforms.uTime.value = this.elapsedTime;
    this.foliageUniforms.uTime.value = this.elapsedTime;
    this.godRayUniforms.uTime.value = this.elapsedTime;

    // Bobbing red/green navigation buoys synced to deterministic wave height & slope
    for (const buoy of this.buoys) {
      const h = getWaterWaveHeight(buoy.baseX, buoy.baseZ, this.elapsedTime);
      const hx = getWaterWaveHeight(buoy.baseX + 0.5, buoy.baseZ, this.elapsedTime) - h;
      const hz = getWaterWaveHeight(buoy.baseX, buoy.baseZ + 0.5, this.elapsedTime) - h;
      buoy.group.position.y = h - 0.08 + Math.sin(this.elapsedTime * 1.4 + buoy.phase) * 0.04;
      buoy.group.rotation.z = -hx * 0.85 + Math.sin(this.elapsedTime * 1.1 + buoy.phase) * 0.05;
      buoy.group.rotation.x = hz * 0.85 + Math.cos(this.elapsedTime * 0.9 + buoy.phase) * 0.04;
      const pulse = 0.55 + 0.45 * Math.pow(Math.max(0, Math.sin(this.elapsedTime * 2.1 + buoy.phase)), 4);
      buoy.beaconMat.emissiveIntensity = this.weatherSpec.beaconIntensity * (0.45 + pulse * 1.25);
    }

    // Animated gliding & gently flapping river ospreys circling above the Saint John River valley
    for (const osprey of this.ospreys) {
      const t = this.elapsedTime * osprey.speed + osprey.phase;
      const x = osprey.centerX + Math.cos(t) * osprey.radiusX;
      const z = osprey.centerZ + Math.sin(t) * osprey.radiusZ;
      const vx = -Math.sin(t) * osprey.radiusX * osprey.speed;
      const vz = Math.cos(t) * osprey.radiusZ * osprey.speed;
      const bob = Math.sin(this.elapsedTime * 0.75 + osprey.phase) * 1.15;

      osprey.group.position.set(x, osprey.altitude + bob, z);
      osprey.group.rotation.y = Math.atan2(vx, vz);
      // Graceful inward banking angle proportional to turning direction
      osprey.group.rotation.z = osprey.speed > 0 ? 0.24 : -0.24;

      // Alternate gentle wing-flaps with smooth soaring glide phases
      const glideCycle = Math.sin(this.elapsedTime * 0.48 + osprey.phase);
      const flapAmp = glideCycle > 0.15 ? 0.34 : 0.05;
      const flap = Math.sin(this.elapsedTime * osprey.flapRate + osprey.flapPhase) * flapAmp + 0.05;
      osprey.leftWing.rotation.z = -flap;
      osprey.rightWing.rotation.z = flap;
    }

    // Subtle rotating lantern pulse on Fredericton Lighthouse on the Green
    if (this.lighthouseLanternMat) {
      const sweep = 0.8 + 0.35 * Math.sin(this.elapsedTime * 1.8);
      this.lighthouseLanternMat.emissiveIntensity = this.weatherSpec.beaconIntensity * sweep * 1.15;
    }

    // Keep god rays drifting gently near the camera horizontally when submerged
    if (this.godRaysGroup.visible) {
      this.godRaysGroup.position.x = cameraPos.x * 0.45;
      this.godRaysGroup.position.z = (cameraPos.z - 18) * 0.45;
    }

    // Drift underwater silt particles downstream with the Saint John current
    if (this.siltPoints.visible) {
      const sp = this.siltPoints.geometry.getAttribute('position') as THREE.BufferAttribute;
      for (let i = 0; i < sp.count; i++) {
        let x = sp.getX(i) + this.currentSpot.currentSpeed * dt * 0.55;
        if (x > 32) x = -32;
        const baseY = this.siltBasePositions[i * 3 + 1];
        const y = baseY + Math.sin(this.elapsedTime * 0.9 + i * 0.7) * 0.14;
        sp.setXY(i, x, y);
      }
      sp.needsUpdate = true;
    }

    // Advance rising bubble particles
    const bp = this.bubblePoints.geometry.getAttribute('position') as THREE.BufferAttribute;
    let moved = false;
    for (let i = 0; i < bp.count; i++) {
      const y = bp.getY(i);
      if (y < 0.05) {
        const nx =
          bp.getX(i) +
          this.bubbleVelocities[i * 3] * dt +
          Math.sin(this.elapsedTime * 5 + i) * 0.008;
        const ny = y + this.bubbleVelocities[i * 3 + 1] * dt;
        const nz = bp.getZ(i) + this.bubbleVelocities[i * 3 + 2] * dt;
        bp.setXYZ(i, nx, ny > 0.02 ? 10 : ny, nz);
        moved = true;
      }
    }
    if (moved) bp.needsUpdate = true;

    // Advance ballistic sunlit splash droplets
    const dp = this.splashDroplets.geometry.getAttribute('position') as THREE.BufferAttribute;
    let dMoved = false;
    for (let i = 0; i < dp.count; i++) {
      if (this.dropletAges[i] < this.dropletLifetimes[i]) {
        this.dropletAges[i] += dt;
        const idx = i * 3;
        this.dropletVelocities[idx + 1] -= 12.2 * dt;
        const nx = dp.getX(i) + this.dropletVelocities[idx] * dt;
        const ny = dp.getY(i) + this.dropletVelocities[idx + 1] * dt;
        const nz = dp.getZ(i) + this.dropletVelocities[idx + 2] * dt;
        if (this.dropletAges[i] >= this.dropletLifetimes[i] || ny < -0.15) {
          dp.setY(i, -20);
          this.dropletAges[i] = 99;
        } else {
          dp.setXYZ(i, nx, ny, nz);
        }
        dMoved = true;
      }
    }
    if (dMoved) dp.needsUpdate = true;

    // Advance whitewater foam plumes
    for (let i = 0; i < this.foamPlumes.length; i++) {
      const p = this.foamPlumes[i];
      if (!p.sprite.visible) continue;
      p.age += dt;
      if (p.age >= p.life) {
        p.sprite.visible = false;
        (p.sprite.material as THREE.SpriteMaterial).opacity = 0;
        continue;
      }
      const t = p.age / p.life;
      const easeOut = 1 - Math.pow(1 - t, 2);
      const scale = p.startScale + (p.endScale - p.startScale) * easeOut;
      p.sprite.position.x += p.vx * dt;
      p.sprite.position.z += p.vz * dt;
      p.sprite.position.y = Math.max(0.06, p.sprite.position.y - dt * 0.14);
      p.sprite.scale.set(scale, scale * 0.68, 1);
      (p.sprite.material as THREE.SpriteMaterial).opacity =
        Math.sin(Math.min(1, t * 4.5) * Math.PI * 0.5) * (1 - t) * 0.72;
    }
  }

  public resolveLureRockCollision(
    lurePos: THREE.Vector3,
    lureRadius = 0.17
  ): { hit: boolean; normal: THREE.Vector3; impactDepth: number; rockTopY: number } {
    const outNormal = new THREE.Vector3(0, 1, 0);
    let hit = false;
    let maxDepth = 0;
    let hitTopY = lurePos.y;

    for (let i = 0; i < this.rockColliders.length; i++) {
      const r = this.rockColliders[i];
      const ex = r.rx + lureRadius;
      const ey = r.ry + lureRadius;
      const ez = r.rz + lureRadius;

      const dx = lurePos.x - r.x;
      if (Math.abs(dx) > ex) continue;
      const dz = lurePos.z - r.z;
      if (Math.abs(dz) > ez) continue;
      const dy = lurePos.y - r.y;
      if (Math.abs(dy) > ey) continue;

      const nx = dx / ex;
      const ny = dy / ey;
      const nz = dz / ez;
      const qSq = nx * nx + ny * ny + nz * nz;
      if (qSq < 1.0) {
        const q = Math.sqrt(Math.max(1e-6, qSq));
        const invQ = 1.0 / q;

        // Project lure cleanly out onto the ellipsoid surface
        let px = r.x + dx * invQ;
        let py = r.y + dy * invQ;
        let pz = r.z + dz * invQ;

        // Surface gradient normal of the ellipsoid
        const gx = dx / (ex * ex);
        const gy = dy / (ey * ey);
        const gz = dz / (ez * ez);
        const gLen = Math.hypot(gx, gy, gz) || 1;
        let nnx = gx / gLen;
        let nny = gy / gLen;
        let nnz = gz / gLen;

        // Gentle upward bias so lures climb cleanly over rocks instead of pinning underneath
        if (nny > -0.25) {
          nny = Math.max(nny, 0.28);
          const nLen = Math.hypot(nnx, nny, nnz) || 1;
          nnx /= nLen;
          nny /= nLen;
          nnz /= nLen;
          py = Math.max(py, r.y + (r.ry + lureRadius) * 0.12);
        }

        const depth = (1.0 - q) * Math.min(ex, ey, ez);
        lurePos.set(px, py, pz);
        hit = true;
        if (depth >= maxDepth) {
          maxDepth = depth;
          outNormal.set(nnx, nny, nnz);
          hitTopY = r.topY;
        }
      }
    }

    return { hit, normal: outNormal, impactDepth: maxDepth, rockTopY: hitTopY };
  }

  public dispose(): void {
    if (this.envRenderTarget) this.envRenderTarget.dispose();
    this.pmrem.dispose();

    this.splashDroplets.geometry.dispose();
    (this.splashDroplets.material as THREE.Material).dispose();
    for (const p of this.foamPlumes) {
      (p.sprite.material as THREE.SpriteMaterial).dispose();
    }
    this.surfaceFxTex.dispose();
    this.dropletTex.dispose();

    const sharedGeos = [
      this.spruceTrunkGeo,
      this.spruceCrownGeo,
      this.mapleTrunkGeo,
      this.mapleCrownGeo,
      this.riprapGeo,
      this.boulderGeoA,
      this.boulderGeoB,
      this.boulderGeoC,
      this.weedClumpGeo,
    ];
    for (const g of sharedGeos) g.dispose();

    const sharedMats = [
      this.spruceTrunkMat,
      this.mapleTrunkMat,
      this.spruceFoliageMat,
      this.mapleFoliageMat,
      this.riprapMat,
      this.boulderMat,
      this.logMat,
      this.weedMat,
    ];
    for (const m of sharedMats) m.dispose();
  }
}
