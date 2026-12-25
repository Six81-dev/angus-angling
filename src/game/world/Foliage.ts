import * as THREE from 'three';

function rngFrom(seed: number): () => number {
  let s = seed >>> 0 || 1;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

/** Collects textured cards into one geometry; `occ` is baked openness (0 deep inside, 1 at the edge). */
class CardBuilder {
  private pos: number[] = [];
  private nor: number[] = [];
  private uv: number[] = [];
  private occ: number[] = [];
  private idx: number[] = [];

  /** Bent quad strip. Shading normals come from `normalAt`, not from the card itself. */
  public card(
    m: THREE.Matrix4,
    w: number,
    h: number,
    droop: number,
    rows: number,
    normalAt: (p: THREE.Vector3, out: THREE.Vector3) => number
  ): void {
    const base = this.pos.length / 3;
    const p = new THREE.Vector3();
    const n = new THREE.Vector3();
    for (let r = 0; r <= rows; r++) {
      const t = r / rows;
      for (let c = 0; c <= 1; c++) {
        p.set((c - 0.5) * w, t * h, -droop * t * t).applyMatrix4(m);
        const o = normalAt(p, n);
        this.pos.push(p.x, p.y, p.z);
        this.nor.push(n.x, n.y, n.z);
        this.uv.push(c, t);
        this.occ.push(o);
      }
    }
    for (let r = 0; r < rows; r++) {
      const a = base + r * 2;
      this.idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
    }
  }

  public build(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nor, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    g.setAttribute('aOcc', new THREE.Float32BufferAttribute(this.occ, 1));
    g.setIndex(this.idx);
    g.computeBoundingSphere();
    return g;
  }
}

interface Lobe {
  x: number;
  y: number;
  z: number;
  r: number;
}

/**
 * Broadleaf crown: leaf clusters scattered through overlapping lobes. Normals point away
 * from the lobe centres, so the crown shades like one soft volume instead of flat cards.
 */
export function createBroadleafCrown(seed: number, lobes: Lobe[], perLobe: number, cardSize: number): THREE.BufferGeometry {
  const rng = rngFrom(seed);
  const b = new CardBuilder();
  const mid = lobes.reduce((a, l) => a.add(new THREE.Vector3(l.x, l.y, l.z)), new THREE.Vector3()).divideScalar(lobes.length);
  const reach = Math.max(...lobes.map((l) => Math.hypot(l.x - mid.x, l.y - mid.y, l.z - mid.z) + l.r));
  const dir = new THREE.Vector3();
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const roll = new THREE.Quaternion();
  const Z = new THREE.Vector3(0, 0, 1);
  for (const l of lobes) {
    const c = new THREE.Vector3(l.x, l.y, l.z);
    for (let i = 0; i < perLobe; i++) {
      // Even spread over the sphere, a few cards filling the inside
      const y = 1 - (2 * (i + 0.5)) / perLobe;
      const a = i * 2.39996 + rng() * 0.6;
      const s = Math.sqrt(1 - y * y);
      dir.set(Math.cos(a) * s, y, Math.sin(a) * s);
      const rad = l.r * (i % 5 === 0 ? 0.35 : 0.66 + rng() * 0.36);
      const at = c.clone().addScaledVector(dir, rad);
      const face = dir.clone();
      face.x += (rng() - 0.5) * 0.9;
      face.y += (rng() - 0.5) * 0.9;
      face.z += (rng() - 0.5) * 0.9;
      q.setFromUnitVectors(Z, face.normalize());
      q.multiply(roll.setFromAxisAngle(Z, rng() * Math.PI * 2));
      const size = cardSize * (0.75 + rng() * 0.55);
      const jx = (rng() - 0.5) * 0.7;
      const jy = (rng() - 0.5) * 0.7;
      const jz = (rng() - 0.5) * 0.7;
      m.compose(at, q, new THREE.Vector3(1, 1, 1)).multiply(new THREE.Matrix4().makeTranslation(0, -size / 2, 0));
      b.card(m, size, size, 0, 1, (p, n) => {
        n.copy(p).sub(c).normalize().addScaledVector(p.clone().sub(mid).normalize(), 0.8);
        // Each clump leans its own way, which breaks the crown into sunlit and shaded tufts
        n.x += jx;
        n.y += 0.18 + jy;
        n.z += jz;
        n.normalize();
        const open = THREE.MathUtils.clamp(p.distanceTo(mid) / reach, 0, 1);
        const high = THREE.MathUtils.clamp((p.y - mid.y) / reach + 0.55, 0, 1);
        return 0.25 + 0.75 * open * open * (0.45 + 0.55 * high);
      });
    }
  }
  return b.build();
}

/** Conifer: whorls of drooping boughs, tight and upswept at the tip. */
export function createConiferCrown(seed: number, height: number, baseY: number, baseRadius: number): THREE.BufferGeometry {
  const rng = rngFrom(seed);
  const b = new CardBuilder();
  const tiers = 14;
  const m = new THREE.Matrix4();
  for (let t = 0; t < tiers; t++) {
    const f = t / (tiers - 1);
    const y = baseY + Math.pow(f, 0.92) * (height - baseY - 1.1);
    const len = baseRadius * (1 - f * 0.86) * (0.92 + rng() * 0.16);
    const count = f < 0.7 ? 9 : f < 0.88 ? 7 : 5;
    const tilt = THREE.MathUtils.lerp(1.72, 0.62, Math.pow(f, 1.3));
    for (let k = 0; k < count; k++) {
      const yaw = (k / count) * Math.PI * 2 + t * 1.13 + (rng() - 0.5) * 0.35;
      const l = len * (0.84 + rng() * 0.3);
      m.makeRotationY(yaw)
        .premultiply(new THREE.Matrix4().makeTranslation(0, y + (rng() - 0.5) * 0.25, 0))
        .multiply(new THREE.Matrix4().makeRotationX(tilt + (rng() - 0.5) * 0.16))
        .multiply(new THREE.Matrix4().makeRotationY((rng() - 0.5) * 0.5));
      b.card(m, l * 1.12, l, l * 0.2, 2, (p, n) => {
        const r = Math.hypot(p.x, p.z);
        n.set(p.x, 0.55 * Math.max(r, 0.25) + 0.12, p.z).normalize();
        const edge = THREE.MathUtils.clamp(r / Math.max(0.35, len), 0, 1);
        return 0.22 + 0.78 * Math.pow(edge, 1.3) * (0.65 + 0.35 * f);
      });
    }
  }
  for (let k = 0; k < 3; k++) {
    m.makeRotationY((k * Math.PI) / 3).setPosition(0, height - 1.5, 0);
    b.card(m, 0.5, 1.6, 0, 1, (p, n) => {
      n.set(p.x, 0.6, p.z).normalize();
      return 1;
    });
  }
  return b.build();
}

/** Tapered trunk with root flare and optional scaffold limbs. */
export function createTrunk(height: number, r0: number, r1: number, limbs: number, limbY: number, limbLen: number): THREE.BufferGeometry {
  const pos: number[] = [];
  const nor: number[] = [];
  const uv: number[] = [];
  const idx: number[] = [];
  const tube = (from: THREE.Vector3, to: THREE.Vector3, a: number, b: number, bend: number, flare: boolean): void => {
    const rows = flare ? 6 : 3;
    const seg = flare ? 9 : 6;
    const axis = to.clone().sub(from);
    const side = new THREE.Vector3(axis.y, -axis.x, 0.01).normalize();
    const fwd = new THREE.Vector3().crossVectors(axis, side).normalize();
    const base = pos.length / 3;
    for (let i = 0; i <= rows; i++) {
      const t = i / rows;
      const c = from.clone().lerp(to, t).addScaledVector(new THREE.Vector3(0, 1, 0), Math.sin(t * Math.PI) * bend);
      const r = THREE.MathUtils.lerp(a, b, t) + (flare ? a * 0.75 * Math.pow(1 - t, 9) : 0);
      for (let j = 0; j <= seg; j++) {
        const th = (j / seg) * Math.PI * 2;
        const n = side.clone().multiplyScalar(Math.cos(th)).addScaledVector(fwd, Math.sin(th));
        pos.push(c.x + n.x * r, c.y + n.y * r, c.z + n.z * r);
        nor.push(n.x, n.y, n.z);
        uv.push(j / seg, t * (flare ? 1.6 : 0.6));
      }
    }
    for (let i = 0; i < rows; i++) {
      for (let j = 0; j < seg; j++) {
        const p = base + i * (seg + 1) + j;
        idx.push(p, p + 1, p + seg + 1, p + 1, p + seg + 2, p + seg + 1);
      }
    }
  };
  tube(new THREE.Vector3(0, 0, 0), new THREE.Vector3(0.12, height, -0.08), r0, r1, 0, true);
  for (let k = 0; k < limbs; k++) {
    const yaw = (k / limbs) * Math.PI * 2 + 0.4;
    const y = limbY + (k % 3) * 0.55;
    const out = limbLen * (0.8 + (k % 2) * 0.3);
    tube(
      new THREE.Vector3(0, y, 0),
      new THREE.Vector3(Math.cos(yaw) * out * 0.72, y + out * 0.85, Math.sin(yaw) * out * 0.72),
      r0 * 0.42,
      r0 * 0.1,
      -0.12,
      false
    );
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  return g;
}

/** Clump of arching blades for the river margin. */
export function createReedClump(seed: number): THREE.BufferGeometry {
  const rng = rngFrom(seed);
  const b = new CardBuilder();
  const m = new THREE.Matrix4();
  for (let i = 0; i < 15; i++) {
    const a = rng() * Math.PI * 2;
    const r = Math.sqrt(rng()) * 0.42;
    const h = 0.6 + rng() * 0.8;
    m.makeRotationY(rng() * Math.PI * 2)
      .setPosition(Math.cos(a) * r, 0, Math.sin(a) * r)
      .multiply(new THREE.Matrix4().makeRotationX((rng() - 0.35) * 0.4));
    b.card(m, 0.05 + rng() * 0.035, h, h * (0.15 + rng() * 0.35), 3, (p, n) => {
      n.set(p.x * 0.6, 0.85, p.z * 0.6).normalize();
      return THREE.MathUtils.clamp(0.35 + p.y * 0.7, 0, 1);
    });
  }
  const g = b.build();
  // Taper blades to a point by pinching each row toward its centre
  const pos = g.getAttribute('position') as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i += 2) {
    const t = ((i / 2) % 4) / 3;
    const k = Math.pow(t, 2) * 0.46;
    const ax = pos.getX(i);
    const ay = pos.getY(i);
    const az = pos.getZ(i);
    const bx = pos.getX(i + 1);
    const by = pos.getY(i + 1);
    const bz = pos.getZ(i + 1);
    pos.setXYZ(i, ax + (bx - ax) * k, ay + (by - ay) * k, az + (bz - az) * k);
    pos.setXYZ(i + 1, bx + (ax - bx) * k, by + (ay - by) * k, bz + (az - bz) * k);
  }
  return g;
}

/** Layered forested ridgelines that close off the valley beyond the modelled banks. */
export function createDistantRidges(): THREE.BufferGeometry {
  const rng = rngFrom(90210);
  const table = Array.from({ length: 512 }, () => rng());
  const n1 = (x: number): number => {
    const i = Math.floor(x);
    const f = x - i;
    const s = f * f * (3 - 2 * f);
    return table[((i % 512) + 512) % 512] * (1 - s) + table[(((i + 1) % 512) + 512) % 512] * s;
  };
  const pos: number[] = [];
  const nor: number[] = [];
  const col: number[] = [];
  const idx: number[] = [];
  const dark = new THREE.Color('#1c2a1e');
  const green = new THREE.Color('#3d5230');
  const rust = new THREE.Color('#8a4a24');
  const gold = new THREE.Color('#a5832f');
  const c = new THREE.Color();
  const SEG = 1200;
  const ROWS = 7;
  [
    { r: 214, h: 11, amp: 9, seed: 3 },
    { r: 238, h: 19, amp: 16, seed: 41 },
    { r: 262, h: 30, amp: 26, seed: 97 },
  ].forEach((L) => {
    const base = pos.length / 3;
    for (let i = 0; i <= SEG; i++) {
      const a = (i / SEG) * Math.PI * 2;
      const u = (i / SEG) * 512;
      const ux = Math.sin(a);
      const uz = Math.cos(a);
      // Lower where the river runs out of view up- and downstream
      const gap = 0.3 + 0.7 * Math.pow(Math.abs(uz), 0.7);
      const swell = n1(u * 0.03125 + L.seed) * 0.65 + n1(u * 0.125 + L.seed * 2) * 0.35;
      const crowns = n1(i * 0.43 + L.seed) * 1.6 + n1(i * 0.91 + L.seed * 3) * 1.7;
      const top = (L.h + swell * L.amp) * gap + crowns;
      for (let k = 0; k < ROWS; k++) {
        // Successive rows of treetops climbing the slope
        const bump = k === 0 || k === ROWS - 1 ? 0 : (n1(i * 0.6 + k * 77) - 0.5) * 1.6;
        const y = k === 0 ? -2 : (top * k) / (ROWS - 1) + bump;
        const r = L.r + k * 1.6;
        pos.push(ux * r, y, uz * r);
        const nx = -ux * 0.75;
        const nz = -uz * 0.75;
        const nl = Math.hypot(nx, 0.66, nz);
        nor.push(nx / nl, 0.66 / nl, nz / nl);
        const mix = n1(i * 0.55 + L.seed * 5 + k * 57.3);
        c.copy(green).lerp(dark, 0.2 + n1(i * 0.8 + k * 31.7 + L.seed) * 0.7);
        c.lerp(mix > 0.62 ? gold : rust, THREE.MathUtils.smoothstep(Math.abs(mix - 0.5), 0.14, 0.4) * 0.5);
        if (k === 0) c.multiplyScalar(0.55);
        col.push(c.r, c.g, c.b);
      }
    }
    for (let i = 0; i < SEG; i++) {
      for (let k = 0; k < ROWS - 1; k++) {
        const p = base + i * ROWS + k;
        idx.push(p, p + 1, p + ROWS, p + 1, p + ROWS + 1, p + ROWS);
      }
    }
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setIndex(idx);
  return g;
}
