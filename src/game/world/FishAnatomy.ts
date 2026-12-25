import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import anatomyJson from '../data/fishAnatomy.json';
import { SpeciesId } from '../types';

/**
 * Fish anatomy: body profiles, skull, mouth, eyes and rayed fins.
 *
 * Landmarks (eye, gill edge, mouth corner) come from data/fishAnatomy.json, which
 * scripts/bake_fish_textures.py also reads, so the painted skin and the mesh agree.
 * If you move a landmark there, re-run the bake.
 *
 * Conventions: s runs 0 (snout, +Z) to 1 (tail root, -Z); theta runs 0 (back) to PI
 * (belly) and on to 2*PI around the left side. Heights are fractions of half the body
 * height, widths fractions of half the body width.
 */
export interface FishDims {
  len: number;
  height: number;
  width: number;
}

interface MouthSpec {
  s: number;
  y0: number;
  y1: number;
  jawExt: number;
  maxAngle: number;
}

interface AnatomySpec {
  profile: number[][];
  eye: { s: number; theta: number; radius: number };
  gillS: number;
  mouth: MouthSpec | null;
}

export const FISH_ANATOMY = anatomyJson as unknown as Record<SpeciesId, AnatomySpec>;

const RINGS = 60;
const HALF_SEGS = 16;
/** Column of the ring that sits on the mouth line, so the lip edge is a clean mesh edge. */
const LIP_COL = 11;
const TAU = Math.PI * 2;

const { clamp, lerp, smoothstep } = THREE.MathUtils;

interface Section {
  top: number;
  bot: number;
  half: number;
}

/** Monotone cubic (Fritsch-Carlson) tangents: smooth contours that never overshoot. */
const tangentCache = new Map<SpeciesId, number[][]>();
function profileTangents(id: SpeciesId): number[][] {
  const cached = tangentCache.get(id);
  if (cached) return cached;
  const p = FISH_ANATOMY[id].profile;
  const n = p.length;
  const out = p.map(() => [0, 0, 0, 0]);
  for (let k = 1; k <= 3; k++) {
    const d: number[] = [];
    for (let i = 0; i < n - 1; i++) d.push((p[i + 1][k] - p[i][k]) / (p[i + 1][0] - p[i][0]));
    out[0][k] = d[0];
    out[n - 1][k] = d[n - 2];
    for (let i = 1; i < n - 1; i++) {
      if (d[i - 1] * d[i] <= 0) continue;
      const h0 = p[i][0] - p[i - 1][0];
      const h1 = p[i + 1][0] - p[i][0];
      const w1 = 2 * h1 + h0;
      const w2 = h1 + 2 * h0;
      out[i][k] = (w1 + w2) / (w1 / d[i - 1] + w2 / d[i]);
    }
  }
  tangentCache.set(id, out);
  return out;
}

export function sampleSection(id: SpeciesId, s: number): Section {
  const p = FISH_ANATOMY[id].profile;
  const m = profileTangents(id);
  const x = clamp(s, 0, 1);
  let i = 0;
  while (i < p.length - 2 && x > p[i + 1][0]) i++;
  const h = p[i + 1][0] - p[i][0];
  const t = (x - p[i][0]) / h;
  const t2 = t * t;
  const t3 = t2 * t;
  const v = [1, 2, 3].map(
    (k) =>
      (2 * t3 - 3 * t2 + 1) * p[i][k] +
      (t3 - 2 * t2 + t) * h * m[i][k] +
      (-2 * t3 + 3 * t2) * p[i + 1][k] +
      (t3 - t2) * h * m[i + 1][k]
  );
  return { top: v[0], bot: v[1], half: v[2] };
}

/** Rear edge of the gill cover at a given |theta|; mirrors `gill` in the bake script. */
function gillEdge(id: SpeciesId, absTheta: number): number {
  const k = clamp(Math.abs((absTheta / Math.PI - 0.52) / 0.33), 0, 1.25);
  return FISH_ANATOMY[id].gillS - 0.075 * Math.pow(k, 2.2);
}

export function surfacePoint(
  id: SpeciesId,
  d: FishDims,
  s: number,
  theta: number,
  out = new THREE.Vector3()
): THREE.Vector3 {
  const a = FISH_ANATOMY[id];
  const c = sampleSection(id, s);
  const sinT = Math.sin(theta);
  const cosT = Math.cos(theta);
  const absT = theta <= Math.PI ? theta : TAU - theta;
  const f = absT / Math.PI;

  const mid = (c.top + c.bot) * 0.5;
  const span = (c.top - c.bot) * 0.5;
  let x = Math.sign(sinT) * Math.pow(Math.abs(sinT), 0.92) * c.half;
  let y = mid + cosT * span;

  if (id === 'sturgeon') {
    // Five-keeled section with a flat belly
    const torso = smoothstep(s, 0.16, 0.3) * (1 - 0.6 * smoothstep(s, 0.75, 1));
    const keel =
      Math.exp(-Math.pow(absT / 0.24, 2)) * 0.12 +
      Math.exp(-Math.pow((absT - 1.48) / 0.24, 2)) * 0.07 +
      Math.exp(-Math.pow((absT - 2.3) / 0.24, 2)) * 0.1;
    x *= 1 + keel * torso;
    y = mid + (y - mid) * (1 + keel * torso);
    if (cosT < 0) y = mid + (y - mid) * (1 - 0.2 * Math.pow(-cosT, 3));
  } else {
    // Narrower back than belly
    x *= 1 - 0.13 * Math.max(0, cosT);
  }

  // Gill cover stands slightly proud of the shoulder behind it
  const inGill = smoothstep(f, 0.17, 0.3) * (1 - smoothstep(f, 0.8, 0.95));
  const dg = s - gillEdge(id, absT);
  const step = smoothstep(dg, -0.09, -0.012) * (1 - smoothstep(dg, -0.004, 0.012));
  x *= 1 + 0.055 * step * inGill;

  // Shallow orbit so the eye sits in the skull rather than on it
  const de = Math.hypot(s - a.eye.s, (f - a.eye.theta) * 1.5 * (d.height / d.len)) / a.eye.radius;
  if (de < 3) x *= 1 - 0.07 * Math.exp(-de * de * 0.9);

  return out.set(x * d.width * 0.5, y * d.height * 0.5, (0.5 - s) * d.len);
}

export function surfaceNormal(id: SpeciesId, d: FishDims, s: number, theta: number): THREE.Vector3 {
  const e = 0.004;
  const ds = surfacePoint(id, d, s - e, theta).sub(surfacePoint(id, d, s + e, theta));
  const dt = surfacePoint(id, d, s, theta + 0.03).sub(surfacePoint(id, d, s, theta - 0.03));
  return dt.cross(ds).negate().normalize();
}

/** |theta| of the mouth line at s. */
function lipTheta(id: SpeciesId, m: MouthSpec, s: number): number {
  const c = sampleSection(id, s);
  const y = m.y0 + (m.y1 - m.y0) * Math.pow(clamp(s / m.s, 0, 1.4), 1.15);
  const span = Math.max(1e-4, (c.top - c.bot) * 0.5);
  return Math.acos(clamp((y - (c.top + c.bot) * 0.5) / span, -0.98, 0.98));
}

function ringTheta(id: SpeciesId, s: number, j: number): number {
  // j: 0 = back, HALF_SEGS = belly, 2*HALF_SEGS = back again
  const jj = j <= HALF_SEGS ? j : 2 * HALF_SEGS - j;
  const m = FISH_ANATOMY[id].mouth;
  const even = (jj / HALF_SEGS) * Math.PI;
  let t = even;
  if (m) {
    const lip = lipTheta(id, m, Math.min(s, m.s));
    const fit =
      jj <= LIP_COL
        ? (jj / LIP_COL) * lip
        : lerp(lip, Math.PI, (jj - LIP_COL) / (HALF_SEGS - LIP_COL));
    t = lerp(fit, even, smoothstep(s, m.s, m.s + 0.16));
  }
  return j <= HALF_SEGS ? t : TAU - t;
}

function skinUv(s: number, theta: number): [number, number] {
  const absT = theta <= Math.PI ? theta : TAU - theta;
  return [0.01 + s * 0.98, clamp(1 - absT / Math.PI, 0.004, 0.996)];
}

function finish(pos: number[], uv: number[], idx: number[]): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  const n = g.getAttribute('normal') as THREE.BufferAttribute;
  for (let i = 0; i < n.count; i++) {
    const l = Math.hypot(n.getX(i), n.getY(i), n.getZ(i));
    if (!(l > 0.5)) n.setXYZ(i, 0, 1, 0);
  }
  return g;
}

/** Welds normals across the duplicated seam along the back. */
function weldSeam(g: THREE.BufferGeometry, rows: number, stride: number): void {
  const n = g.getAttribute('normal') as THREE.BufferAttribute;
  const v = new THREE.Vector3();
  for (let i = 0; i < rows; i++) {
    const a = i * stride;
    const b = a + stride - 1;
    v.set(0, n.getY(a) + n.getY(b), n.getZ(a) + n.getZ(b));
    if (v.lengthSq() < 1e-8) continue;
    v.normalize();
    n.setXYZ(a, v.x, v.y, v.z);
    n.setXYZ(b, v.x, v.y, v.z);
  }
}

/** Skin from snout to tail root, open below the lip line where the lower jaw fits. */
export function buildBody(id: SpeciesId, d: FishDims): THREE.BufferGeometry {
  const m = FISH_ANATOMY[id].mouth;
  const stride = HALF_SEGS * 2 + 1;
  const pos: number[] = [];
  const uv: number[] = [];
  const idx: number[] = [];
  const p = new THREE.Vector3();

  // Half of the rings go into the head, and one lands exactly on the mouth corner.
  const rings: number[] = [];
  for (let i = 0; i <= RINGS; i++) {
    const t = i / RINGS;
    rings.push(t < 0.5 ? 0.36 * Math.pow(t * 2, 1.25) : 0.36 + 0.64 * (t - 0.5) * 2);
  }
  let corner = -1;
  if (m) {
    corner = rings.reduce((best, s, i) => (Math.abs(s - m.s) < Math.abs(rings[best] - m.s) ? i : best), 0);
    rings[corner] = m.s;
  }

  for (const s of rings) {
    for (let j = 0; j < stride; j++) {
      const th = ringTheta(id, s, j);
      surfacePoint(id, d, s, th, p);
      pos.push(p.x, p.y, p.z);
      uv.push(...skinUv(s, th));
    }
  }
  for (let i = 0; i < RINGS; i++) {
    for (let j = 0; j < stride - 1; j++) {
      if (i < corner && j >= LIP_COL && j < stride - 1 - LIP_COL) continue;
      const a = i * stride + j;
      const b = a + stride;
      idx.push(a, a + 1, b, a + 1, b + 1, b);
    }
  }

  // Snout cap: closes the skull only down to the lip
  const cap = (ring: number, s: number, front: boolean): void => {
    const base = ring * stride;
    const last = stride - 1;
    const lipA = surfacePoint(id, d, s, ringTheta(id, s, front && m ? LIP_COL : HALF_SEGS / 2));
    const center = pos.length / 3;
    pos.push(0, lipA.y, lipA.z + (front ? 0.002 : -0.002) * d.len);
    uv.push(...skinUv(s, Math.PI * 0.4));
    for (let j = 0; j < last; j++) {
      if (front && m && j >= LIP_COL && j < last - LIP_COL) continue;
      if (front) idx.push(center, base + j + 1, base + j);
      else idx.push(center, base + j, base + j + 1);
    }
  };
  cap(0, 0, true);
  cap(RINGS, 1, false);

  const g = finish(pos, uv, idx);
  weldSeam(g, RINGS + 1, stride);
  return g;
}

/** Hinged lower jaw cut from the same surface as the skull, so it closes seamlessly. */
export function buildJaw(
  id: SpeciesId,
  d: FishDims,
  skin: THREE.Material,
  lining: THREE.Material
): { jaw: THREE.Group; skull: THREE.Object3D; maxAngle: number } | null {
  const m = FISH_ANATOMY[id].mouth;
  if (!m) return null;

  const hinge = surfacePoint(id, d, m.s, lipTheta(id, m, m.s));
  hinge.x = 0;
  const ext = m.jawExt * m.s * d.len; // slight underbite
  const cols = 2 * (HALF_SEGS - LIP_COL);
  const rows = 14;
  const back = m.s + 0.045; // tucks inside the throat so no gap opens when the jaw drops
  const p = new THREE.Vector3();

  const pos: number[] = [];
  const uv: number[] = [];
  const idx: number[] = [];
  for (let i = 0; i <= rows; i++) {
    const s = back * Math.pow(i / rows, 1.2);
    const over = smoothstep(s, m.s * 0.9, back);
    const lip = lipTheta(id, m, s);
    for (let j = 0; j <= cols; j++) {
      const th = lerp(lip, TAU - lip, j / cols);
      surfacePoint(id, d, s, th, p);
      p.x *= 1 - 0.09 * over;
      p.y = lerp(p.y, hinge.y, 0.1 * over);
      p.z += ext * (1 - s / back);
      pos.push(p.x - hinge.x, p.y - hinge.y, p.z - hinge.z);
      uv.push(...skinUv(s, th));
    }
  }
  const st = cols + 1;
  for (let i = 0; i < rows; i++) {
    for (let j = 0; j < cols; j++) {
      const a = i * st + j;
      const b = a + st;
      idx.push(a, a + 1, b, a + 1, b + 1, b);
    }
  }
  // Chin tip
  const c = pos.length / 3;
  pos.push(0, pos[1], pos[2] + 0.002 * d.len);
  uv.push(...skinUv(0, Math.PI * 0.6));
  for (let j = 0; j < cols; j++) idx.push(c, j + 1, j);
  const jawSkin = finish(pos, uv, idx);

  // Mouth lining: a vaulted palate above, a tongue floor below, a dark throat behind
  const vault = (dir: 1 | -1, offset: THREE.Vector3, ext: number): THREE.BufferGeometry => {
    const vp: number[] = [];
    const vu: number[] = [];
    const vi: number[] = [];
    const vc: number[] = [];
    const n = 10;
    for (let i = 0; i <= rows; i++) {
      const s = back * Math.pow(i / rows, 1.2);
      const rim = surfacePoint(id, d, s, lipTheta(id, m, s), p).clone();
      const sec = sampleSection(id, s);
      const room = (dir > 0 ? sec.top * d.height * 0.5 - rim.y : rim.y - sec.bot * d.height * 0.5) * 0.62;
      const inset = 1 - 0.1 * smoothstep(s, m.s * 0.85, back);
      for (let j = 0; j <= n; j++) {
        const t = (j / n) * 2 - 1;
        vp.push(
          t * Math.abs(rim.x) * 0.985 * inset - offset.x,
          rim.y + dir * room * (1 - Math.pow(Math.abs(t), 3)) - offset.y,
          rim.z + ext * (1 - s / back) - offset.z
        );
        vu.push(0, 0);
        // Darkens toward the throat and away from the lips
        const k = (1 - 0.8 * smoothstep(s / back, 0.15, 0.95)) * (0.55 + 0.45 * Math.pow(Math.abs(t), 4));
        vc.push(k, k * 0.92, k * 0.9);
      }
    }
    for (let i = 0; i < rows; i++) {
      for (let j = 0; j < n; j++) {
        const a = i * (n + 1) + j;
        const b = a + n + 1;
        vi.push(a, b, a + 1, a + 1, b, b + 1);
      }
    }
    // Throat wall
    const last = rows * (n + 1);
    const k = vp.length / 3;
    vp.push(0, vp[last * 3 + 1], vp[last * 3 + 2]);
    vu.push(0, 0);
    vc.push(0.05, 0.03, 0.03);
    for (let j = 0; j < n; j++) vi.push(k, last + j, last + j + 1);
    const g = finish(vp, vu, vi);
    g.setAttribute('color', new THREE.Float32BufferAttribute(vc, 3));
    return g;
  };
  const jaw = new THREE.Group();
  jaw.position.copy(hinge);
  jaw.add(new THREE.Mesh(jawSkin, skin));
  jaw.add(new THREE.Mesh(vault(-1, hinge, ext), lining));

  if (id === 'muskie' || id === 'pickerel') {
    const teeth: THREE.BufferGeometry[] = [];
    for (let i = 0; i < 9; i++) {
      const s = 0.008 + (i / 8) * m.s * 0.72;
      const rim = surfacePoint(id, d, s, lipTheta(id, m, s), p).clone().sub(hinge);
      const size = d.height * (0.028 + 0.028 * Math.abs(Math.sin(i * 1.7)));
      for (const side of [-1, 1]) {
        const cone = new THREE.ConeGeometry(size * 0.2, size, 5);
        cone.rotateX(-0.25);
        cone.translate(side * Math.abs(rim.x) * 0.88, rim.y + size * 0.15, rim.z + ext * (1 - s / back));
        teeth.push(cone);
      }
    }
    const merged = mergeGeometries(teeth);
    teeth.forEach((t) => t.dispose());
    jaw.add(
      new THREE.Mesh(merged, new THREE.MeshStandardMaterial({ color: '#d9d2bb', roughness: 0.3 }))
    );
  }

  return {
    jaw,
    skull: new THREE.Mesh(vault(1, new THREE.Vector3(), 0), lining),
    maxAngle: m.maxAngle,
  };
}

const eyeTexCache = new Map<string, THREE.CanvasTexture>();

/** Metallic fibrous iris with a gold inner ring and a slightly teardrop pupil. */
function eyeTexture(iris: string, pupil: string): THREE.CanvasTexture {
  const key = `${iris}|${pupil}`;
  const hit = eyeTexCache.get(key);
  if (hit) return hit;
  const n = 256;
  const cv = document.createElement('canvas');
  cv.width = cv.height = n;
  const ctx = cv.getContext('2d')!;
  const base = new THREE.Color(iris);
  const css = (mul: number): string =>
    `rgb(${[base.r, base.g, base.b]
      .map((v) => Math.round(255 * Math.pow(clamp(v * mul, 0, 1), 1 / 2.2)))
      .join(',')})`;
  const h = n / 2;
  const g = ctx.createRadialGradient(h, h, h * 0.4, h, h, h);
  g.addColorStop(0, css(0.8));
  g.addColorStop(0.35, css(0.42));
  g.addColorStop(0.7, css(0.2));
  g.addColorStop(0.9, css(0.05));
  g.addColorStop(1, '#0b0a08');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, n, n);
  let seed = 17;
  const rnd = (): number => {
    seed = (seed * 16807) % 2147483647;
    return seed / 2147483647;
  };
  for (let i = 0; i < 260; i++) {
    const a = rnd() * TAU;
    const r0 = h * (0.5 + rnd() * 0.15);
    const r1 = h * (0.7 + rnd() * 0.24);
    ctx.strokeStyle = rnd() > 0.5 ? 'rgba(255,225,160,0.12)' : 'rgba(10,6,2,0.2)';
    ctx.lineWidth = 0.8 + rnd() * 2;
    ctx.beginPath();
    ctx.moveTo(h + Math.cos(a) * r0, h + Math.sin(a) * r0);
    ctx.lineTo(h + Math.cos(a) * r1, h + Math.sin(a) * r1);
    ctx.stroke();
  }
  const pr = h * 0.47;
  ctx.fillStyle = pupil;
  ctx.strokeStyle = 'rgba(226,190,104,0.85)';
  ctx.lineWidth = 5;
  ctx.beginPath();
  ctx.moveTo(h + pr * 1.22, h);
  ctx.quadraticCurveTo(h + pr * 0.85, h + pr, h, h + pr);
  ctx.arc(h, h, pr, Math.PI / 2, -Math.PI / 2);
  ctx.quadraticCurveTo(h + pr * 0.85, h - pr, h + pr * 1.22, h);
  ctx.closePath();
  ctx.stroke();
  ctx.fill();
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  eyeTexCache.set(key, tex);
  return tex;
}

/** Shallow corneal domes set into the orbits, each facing along the local skin normal. */
export function buildEyes(
  id: SpeciesId,
  d: FishDims,
  iris: string,
  pupil: string,
  lidMat: THREE.Material
): THREE.Group {
  const out = new THREE.Group();
  const e = FISH_ANATOMY[id].eye;
  const r = e.radius * d.len;

  // Spherical cap facing +Z with planar UVs
  const R = r * 1.18;
  const capAngle = Math.asin(r / R);
  const geo = new THREE.SphereGeometry(R, 28, 12, 0, TAU, 0, capAngle);
  geo.rotateX(Math.PI / 2);
  geo.translate(0, 0, -R * Math.cos(capAngle));
  const gp = geo.getAttribute('position') as THREE.BufferAttribute;
  const guv = geo.getAttribute('uv') as THREE.BufferAttribute;
  for (let i = 0; i < gp.count; i++) {
    guv.setXY(i, 0.5 + (gp.getX(i) / r) * 0.5, 0.5 + (gp.getY(i) / r) * 0.5);
  }
  const eyeMat = new THREE.MeshPhysicalMaterial({
    map: eyeTexture(iris, pupil),
    roughness: 0.3,
    metalness: 0.15,
    clearcoat: 1,
    clearcoatRoughness: 0.03,
  });
  const lidGeo = new THREE.TorusGeometry(r * 1.0, r * 0.13, 8, 28);

  for (const side of [1, -1]) {
    const theta = side > 0 ? e.theta * Math.PI : TAU - e.theta * Math.PI;
    const p = surfacePoint(id, d, e.s, theta);
    const n = surfaceNormal(id, d, e.s, theta);
    if (n.x * side < 0) n.negate();
    // Real eyes look mostly sideways, not up along the sloping skull
    n.y *= 0.45;
    n.normalize();
    const g = new THREE.Group();
    g.position.copy(p).addScaledVector(n, r * 0.02);
    const fwd = new THREE.Vector3(0, 0, 1).addScaledVector(n, -n.z).normalize();
    const up = new THREE.Vector3().crossVectors(n, fwd);
    if (up.y < 0) up.negate();
    // Texture +X is the pupil's pointed end: aim it at the snout on both sides
    const eye = new THREE.Mesh(geo, eyeMat);
    eye.setRotationFromMatrix(
      new THREE.Matrix4().makeBasis(new THREE.Vector3().crossVectors(up, n), up, n)
    );
    if (side > 0) eye.rotateZ(Math.PI);
    g.add(eye);
    const lid = new THREE.Mesh(lidGeo, lidMat);
    lid.quaternion.copy(eye.quaternion);
    lid.position.addScaledVector(n, -r * 0.05);
    g.add(lid);
    out.add(g);
  }
  return out;
}

export interface FinSpec {
  /** Number of rays across the fin (drives texture repeat). */
  rays: number;
  /** Root position in the fin's local Y-Z plane at f in [0, 1]. */
  root: (f: number) => [y: number, z: number];
  /** Ray direction in radians: 0 points up (+Y), PI/2 points to the tail (-Z). */
  angle: (f: number) => number;
  length: (f: number) => number;
  /** Extra backward curl of each ray toward its tip, radians. */
  curl?: number;
  /** Sideways ripple of the free edge, in world units. */
  ripple?: number;
  /** Spiny fins dip between spines. */
  scallop?: number;
  rootColor: THREE.Color;
  tipColor: THREE.Color;
  /** Optional per-vertex tint, e.g. a dark blotch or a pale leading edge. */
  tint?: (f: number, t: number, c: THREE.Color) => void;
}

/** Fin built ray by ray from a root line, so rays fan naturally and never stretch. */
export function buildFin(spec: FinSpec): THREE.BufferGeometry {
  const spans = spec.scallop ? spec.rays * 4 : Math.max(18, spec.rays);
  const steps = 7;
  const pos: number[] = [];
  const uv: number[] = [];
  const col: number[] = [];
  const idx: number[] = [];
  const c = new THREE.Color();
  for (let i = 0; i <= spans; i++) {
    const f = i / spans;
    const [y0, z0] = spec.root(f);
    // Spine tips sit at half-integer ray coordinates, matching the texture
    const between = 0.5 + 0.5 * Math.cos(f * spec.rays * TAU);
    const L = spec.length(f) * (1 - (spec.scallop ?? 0) * between);
    let y = y0;
    let z = z0;
    for (let k = 0; k <= steps; k++) {
      const t = k / steps;
      if (k > 0) {
        const a = spec.angle(f) + (spec.curl ?? 0) * (t - 0.5 / steps);
        y += (Math.cos(a) * L) / steps;
        z -= (Math.sin(a) * L) / steps;
      }
      const wave = Math.sin(f * 7 + 0.6) * (spec.ripple ?? 0) * t * t;
      pos.push(wave, y, z);
      uv.push((f * spec.rays) / 8, t);
      c.copy(spec.rootColor).lerp(spec.tipColor, Math.pow(t, 0.7));
      spec.tint?.(f, t, c);
      col.push(c.r, c.g, c.b);
    }
  }
  const st = steps + 1;
  for (let i = 0; i < spans; i++) {
    for (let k = 0; k < steps; k++) {
      const a = i * st + k;
      idx.push(a, a + st, a + 1, a + 1, a + st, a + st + 1);
    }
  }
  const g = finish(pos, uv, idx);
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  return g;
}
