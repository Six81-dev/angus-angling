import * as THREE from 'three';
import { createClapboard, createConcrete, createShingles, createWeatheredSteel } from './SurfaceDetail';

type Std = THREE.MeshStandardMaterial;

export interface BuildingMats {
  trim: Std;
  glass: Std;
  roof: Std;
  stone: Std;
}

const tiled = (metres: number, p: THREE.MeshStandardMaterialParameters): Std => {
  const m = new THREE.MeshStandardMaterial(p);
  m.userData.metresPerTile = metres;
  return m;
};

const box = (g: THREE.Object3D, m: THREE.Material, w: number, h: number, d: number, x: number, y: number, z: number): THREE.Mesh => {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m);
  mesh.position.set(x, y, z);
  g.add(mesh);
  return mesh;
};

/** Gable prism with its ridge along X. */
function gable(w: number, rise: number, d: number): THREE.BufferGeometry {
  const s = new THREE.Shape();
  s.moveTo(-d / 2, 0);
  s.lineTo(0, rise);
  s.lineTo(d / 2, 0);
  s.closePath();
  const g = new THREE.ExtrudeGeometry(s, { depth: w, bevelEnabled: false });
  g.translate(0, 0, -w / 2);
  g.rotateY(Math.PI / 2);
  return g;
}

export function createBuildingMats(glassEmissive = '#d89c4c'): BuildingMats {
  return {
    trim: new THREE.MeshStandardMaterial({ color: '#ddd8cb', roughness: 0.75 }),
    glass: new THREE.MeshStandardMaterial({
      color: '#1d262c',
      emissive: new THREE.Color(glassEmissive),
      emissiveIntensity: 0.3,
      roughness: 0.12,
      metalness: 0.3,
    }),
    roof: tiled(3.2, { map: createShingles(), color: '#5d5f62', roughness: 0.92, envMapIntensity: 0.5 }),
    stone: new THREE.MeshStandardMaterial({ color: '#a59d8d', roughness: 0.9 }),
  };
}

/** Sash window facing -Z: recessed pane, frame, meeting rail, sill and lintel. */
function sash(g: THREE.Object3D, m: BuildingMats, x: number, y: number, z: number, w: number, h: number): void {
  box(g, m.glass, w, h, 0.06, x, y, z + 0.02);
  for (const s of [-1, 1]) box(g, m.trim, 0.12, h + 0.12, 0.16, x + (s * w) / 2, y, z - 0.03);
  box(g, m.trim, w + 0.12, 0.12, 0.16, x, y + h / 2, z - 0.03);
  box(g, m.trim, w, 0.09, 0.12, x, y, z - 0.03);
  box(g, m.trim, 0.06, h, 0.1, x, y, z - 0.02);
  box(g, m.stone, w + 0.4, 0.14, 0.3, x, y - h / 2 - 0.08, z - 0.1);
  box(g, m.stone, w + 0.4, 0.26, 0.2, x, y + h / 2 + 0.2, z - 0.05);
}

export interface TownBlock {
  x: number;
  z: number;
  w: number;
  h: number;
  d: number;
  roof: 'gable' | 'parapet' | 'mansard';
  wall: Std;
}

/** Heritage commercial block facing the river (-Z), with a deep base for sloping ground. */
export function buildTownBlock(b: TownBlock, m: BuildingMats): THREE.Group {
  const g = new THREE.Group();
  g.position.set(b.x, 0, b.z);
  const front = -b.d / 2;
  box(g, b.wall, b.w, b.h + 8, b.d, 0, b.h / 2 - 4, 0);
  box(g, m.stone, b.w + 0.16, 9, b.d + 0.16, 0, -4, 0);
  // Brick piers and a string course break up the flat front
  const bays = Math.max(3, Math.round(b.w / 3));
  for (let i = 0; i <= bays; i++) box(g, b.wall, 0.42, b.h, 0.22, -b.w / 2 + (i / bays) * b.w * 0.97 + b.w * 0.015, b.h / 2, front - 0.09);
  const floors = Math.max(2, Math.floor(b.h / 3.4));
  const fh = b.h / floors;
  for (let f = 0; f < floors; f++) {
    if (f > 0) box(g, m.stone, b.w + 0.1, 0.16, 0.3, 0, f * fh + 0.35, front - 0.12);
    for (let i = 0; i < bays; i++) {
      const wx = -b.w / 2 + ((i + 0.5) / bays) * b.w;
      if (f === 0 && i === Math.floor(bays / 2)) {
        box(g, m.trim, 1.5, 2.6, 0.24, wx, 1.75, front - 0.06);
        box(g, m.glass, 1.05, 1.9, 0.1, wx, 1.6, front - 0.17);
        box(g, m.stone, 2.1, 0.22, 0.9, wx, 3.15, front - 0.4);
        continue;
      }
      sash(g, m, wx, f * fh + fh * 0.58, front - 0.02, 1.15, Math.min(2.1, fh * 0.56));
    }
  }
  if (b.roof === 'parapet') {
    box(g, m.trim, b.w + 0.7, 0.35, b.d + 0.7, 0, b.h + 0.1, 0);
    for (let i = 0; i < b.w / 0.8; i++) box(g, m.trim, 0.2, 0.34, 0.3, -b.w / 2 + 0.4 + i * 0.8, b.h - 0.2, front - 0.2);
    box(g, b.wall, b.w + 0.1, 0.8, 0.35, 0, b.h + 0.65, front + 0.1);
  } else if (b.roof === 'mansard') {
    const top = new THREE.Mesh(new THREE.CylinderGeometry(0.82, 1, 2.9, 4, 1), m.roof);
    top.geometry.rotateY(Math.PI / 4);
    top.scale.set((b.w + 0.5) / Math.SQRT2, 1, (b.d + 0.5) / Math.SQRT2);
    top.position.y = b.h + 1.6;
    g.add(top);
    box(g, m.trim, b.w + 0.7, 0.3, b.d + 0.7, 0, b.h + 0.1, 0);
    for (let i = 0; i < bays; i += 1) {
      const wx = -b.w / 2 + ((i + 0.5) / bays) * b.w;
      box(g, m.trim, 1.3, 1.9, 1, wx, b.h + 1.35, front + 0.25);
      box(g, m.glass, 0.85, 1.3, 0.1, wx, b.h + 1.3, front - 0.27);
      const cap = new THREE.Mesh(gable(1.4, 0.55, 1.6), m.roof);
      cap.rotation.y = Math.PI / 2;
      cap.position.set(wx, b.h + 2.3, front + 0.4);
      g.add(cap);
    }
  } else {
    const roof = new THREE.Mesh(gable(b.w + 0.8, b.d * 0.42, b.d + 0.9), m.roof);
    roof.position.y = b.h;
    g.add(roof);
    box(g, m.trim, b.w + 0.9, 0.24, 0.24, 0, b.h, front - 0.42);
  }
  for (const s of [-1, 1]) {
    box(g, b.wall, 0.9, 3.4, 0.9, s * b.w * 0.36, b.h + (b.roof === 'parapet' ? 1 : 2.6), b.d * 0.12);
    box(g, m.stone, 1.1, 0.24, 1.1, s * b.w * 0.36, b.h + (b.roof === 'parapet' ? 2.75 : 4.35), b.d * 0.12);
  }
  return g;
}

/** Riverside farm for the Nashwaak flats: house with a verandah, gambrel barn, silo and fence. */
export function buildFarm(): THREE.Group {
  const g = new THREE.Group();
  const m = createBuildingMats();
  const clap = createClapboard();
  const white = tiled(2, { map: clap, color: '#efece2', roughness: 0.8 });
  const red = tiled(2, { map: clap, color: '#8c2f22', roughness: 0.9 });
  const tin = tiled(3, { map: createWeatheredSteel(), color: '#b9bec0', roughness: 0.6, metalness: 0.3 });
  const wood = new THREE.MeshStandardMaterial({ color: '#85796a', roughness: 0.95 });

  const house = new THREE.Group();
  box(house, m.stone, 10.2, 6, 7.2, 0, -2.6, 0);
  box(house, white, 10, 6, 7, 0, 3, 0);
  const hr = new THREE.Mesh(gable(10.8, 3.6, 8), m.roof);
  hr.position.y = 6;
  house.add(hr);
  const dormer = new THREE.Mesh(gable(2.4, 1.6, 3.4), m.roof);
  dormer.rotation.y = Math.PI / 2;
  dormer.position.set(0, 7.4, -2);
  house.add(dormer);
  box(house, white, 2.1, 1.8, 2.6, 0, 6.7, -2.2);
  sash(house, m, 0, 6.9, -3.52, 0.9, 1.1);
  for (const x of [-3.4, -1.6, 1.6, 3.4]) sash(house, m, x, 4.7, -3.52, 0.95, 1.5);
  for (const x of [-3.4, 3.4]) sash(house, m, x, 1.75, -3.52, 0.95, 1.6);
  box(house, m.trim, 1.3, 2.3, 0.2, 0, 1.3, -3.55);
  box(house, red, 1, 2, 0.12, 0, 1.2, -3.68);
  // Verandah
  const vr = box(house, m.roof, 10.4, 0.16, 2.6, 0, 3.15, -4.7);
  vr.rotation.x = -0.2;
  box(house, wood, 10.2, 0.2, 2.4, 0, 0.1, -4.7);
  for (let i = 0; i < 6; i++) box(house, m.trim, 0.16, 2.8, 0.16, -4.9 + i * 1.96, 1.5, -5.75);
  box(house, m.trim, 10, 0.08, 0.08, 0, 1.05, -5.75);
  box(house, m.stone, 0.9, 4, 0.9, -3.8, 8.6, 0.6);
  g.add(house);

  const barn = new THREE.Group();
  barn.position.set(27, 0, 4);
  barn.rotation.y = -0.25;
  const profile = new THREE.Shape();
  [[-6, -5], [-6, 5.4], [-4.3, 8.6], [0, 10.6], [4.3, 8.6], [6, 5.4], [6, -5]].forEach(([x, y], i) =>
    i ? profile.lineTo(x, y) : profile.moveTo(x, y)
  );
  const bg = new THREE.ExtrudeGeometry(profile, { depth: 17, bevelEnabled: false });
  bg.translate(0, 0, -8.5);
  barn.add(new THREE.Mesh(bg, red));
  for (const s of [-1, 1]) {
    const lower = box(barn, tin, 3.85, 0.14, 17.8, s * 5.25, 7, 0);
    lower.rotation.z = -s * 1.08;
    const upper = box(barn, tin, 4.85, 0.14, 17.8, s * 2.15, 9.68, 0);
    upper.rotation.z = -s * 0.435;
  }
  for (const s of [-1, 1]) {
    box(barn, m.trim, 0.2, 4.2, 0.12, s * 2.1, 2.1, -8.58);
    const x = box(barn, m.trim, 0.18, 5.3, 0.1, s * 1.05, 2.1, -8.6);
    x.rotation.z = s * 0.46;
  }
  box(barn, m.trim, 4.4, 0.2, 0.12, 0, 4.2, -8.58);
  box(barn, m.trim, 1.6, 1.6, 0.1, 0, 7.2, -8.56);
  box(barn, m.glass, 1.25, 1.25, 0.14, 0, 7.2, -8.58);
  g.add(barn);

  const concrete = tiled(5, { map: createConcrete(), color: '#cfcabe', roughness: 0.9 });
  const silo = new THREE.Mesh(new THREE.CylinderGeometry(2.3, 2.3, 18, 28), concrete);
  silo.position.set(36.5, 5, 9);
  const dome = new THREE.Mesh(new THREE.SphereGeometry(2.38, 28, 12, 0, Math.PI * 2, 0, Math.PI / 2), tin);
  dome.position.set(36.5, 14, 9);
  g.add(silo, dome);
  return g;
}

export interface Dam {
  group: THREE.Group;
  /** Falling water; scroll its texture offset to animate. */
  water: THREE.MeshStandardMaterial;
}

/** Mactaquac generating station: gated spillway, powerhouse with gantry crane, rock-fill flanks, pylons. */
export function buildDam(ripple: THREE.Texture): Dam {
  const g = new THREE.Group();
  const concrete = tiled(9, { map: createConcrete(), color: '#cdc8bc', roughness: 0.93 });
  const wet = tiled(7, { map: createConcrete(), color: '#77766d', roughness: 0.5 });
  const steel = tiled(4, { map: createWeatheredSteel(), color: '#c3cac8', roughness: 0.6, metalness: 0.3 });
  const crane = new THREE.MeshStandardMaterial({ color: '#c99a2c', roughness: 0.55, metalness: 0.2 });
  const glass = createBuildingMats('#cfe0e6').glass;
  const rock = tiled(7, { map: createConcrete(), color: '#a89e8e', roughness: 1 });

  const flow = ripple.clone();
  flow.wrapS = flow.wrapT = THREE.RepeatWrapping;
  flow.repeat.set(2.2, 0.9);
  flow.needsUpdate = true;
  const water = new THREE.MeshStandardMaterial({
    color: '#e6f1f0',
    roughness: 0.55,
    normalMap: flow,
    normalScale: new THREE.Vector2(1.6, 1.6),
    bumpScale: 1,
    emissive: new THREE.Color('#9fb8b8'),
    emissiveIntensity: 0.16,
  });

  // Spillway: five gates between tall piers, chute easing out at the bottom
  const H = 21;
  const bay = 9.4;
  const chute = new THREE.Shape();
  chute.moveTo(5, -8);
  chute.lineTo(5, H - 8);
  chute.quadraticCurveTo(2, H - 8.2, 0, H - 11);
  chute.quadraticCurveTo(-5.5, 3, -13, 0.4);
  chute.lineTo(-13, -8);
  chute.closePath();
  for (let i = 0; i < 5; i++) {
    const x = -8 - i * bay;
    const cg = new THREE.ExtrudeGeometry(chute, { depth: bay - 1.8, bevelEnabled: false, curveSegments: 20 });
    cg.rotateY(-Math.PI / 2);
    const slab = new THREE.Mesh(cg, wet);
    slab.position.set(x + (bay - 1.8) / 2, 0, 0);
    g.add(slab);
    const open = i === 1 || i === 2 || i === 4;
    if (open) {
      const pts = chute.getPoints(20).filter((p) => p.y > -1 && p.x < 5);
      const pos: number[] = [];
      const uv: number[] = [];
      const idx: number[] = [];
      let run = 0;
      pts.forEach((p, k) => {
        if (k) run += p.distanceTo(pts[k - 1]);
        const lift = 0.45 + run * 0.02;
        for (const s of [-1, 1]) {
          pos.push(x + s * (bay - 2.1) * 0.5, p.y + lift, p.x - lift * 0.6);
          uv.push(s * 0.5 + 0.5, run / 12);
        }
        if (k) {
          const a = k * 2 - 2;
          idx.push(a, a + 2, a + 1, a + 1, a + 2, a + 3);
        }
      });
      const wg = new THREE.BufferGeometry();
      wg.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      wg.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
      wg.setIndex(idx);
      wg.computeVertexNormals();
      const sheet = new THREE.Mesh(wg, water);
      (sheet.material as THREE.Material).side = THREE.DoubleSide;
      g.add(sheet);
    }
    box(g, steel, bay - 1.9, 6.6, 0.5, x, H - (open ? 2.4 : 5.2), 1.6);
    for (let r = 0; r < 4; r++) box(g, steel, bay - 1.9, 0.24, 0.8, x, H - (open ? 5 : 7.8) + r * 1.7, 1.35);
  }
  for (let i = 0; i <= 5; i++) {
    const x = -8 + bay / 2 - i * bay;
    box(g, concrete, 1.9, H + 14, 9, x, H / 2 - 5, 1);
    const nose = new THREE.Mesh(new THREE.CylinderGeometry(0.95, 0.95, H + 14, 16), concrete);
    nose.position.set(x, H / 2 - 5, -3.5);
    g.add(nose);
    box(g, concrete, 1.7, 7, 10, x, 0, -8);
    box(g, steel, 0.5, 4.6, 0.5, x, H + 4.2, 0);
  }
  box(g, concrete, bay * 5 + 4, 1.3, 7, -8 - bay * 2, H + 2.4, 1.6);
  box(g, steel, bay * 5 + 2, 0.8, 1.6, -8 - bay * 2, H + 6.8, 0);
  for (let i = 0; i < 47; i++) box(g, steel, 0.08, 1.1, 0.08, -2.8 - i * 1.05, H + 3.6, -1.8);
  box(g, steel, 48.6, 0.1, 0.1, -27, H + 4.1, -1.8);

  // Powerhouse
  const ph = new THREE.Group();
  ph.position.set(25, 0, -4);
  box(ph, concrete, 54, 26, 15, 0, 1, 2);
  box(ph, concrete, 54.6, 1, 16, 0, 14.4, 2);
  for (let i = 0; i < 12; i++) {
    const x = -24.6 + i * 4.5;
    box(ph, concrete, 1, 15, 1, x, 6.5, -5.8);
    if (i < 11) {
      box(ph, glass, 2.9, 5.2, 0.2, x + 2.25, 10, -5.55);
      for (const k of [-1, 0, 1]) box(ph, steel, 0.1, 5.2, 0.3, x + 2.25 + k * 0.95, 10, -5.62);
      box(ph, steel, 2.9, 0.12, 0.3, x + 2.25, 10, -5.62);
    }
  }
  // Draft tube outlets at the waterline
  for (let i = 0; i < 6; i++) {
    box(ph, wet, 1.6, 8, 7, -25 + i * 10, -0.6, -8.6);
    if (i < 5) box(ph, new THREE.MeshStandardMaterial({ color: '#0f1413', roughness: 0.9 }), 8.4, 3, 0.4, -20 + i * 10, 0.9, -5.7);
  }
  box(ph, concrete, 54, 0.8, 7.4, 0, 3.8, -8.8);
  // Gantry crane straddling the deck
  for (const s of [-1, 1]) {
    for (const z of [-3, 6]) box(ph, crane, 0.8, 9, 0.8, 8 + s * 5, 19.4, z);
    box(ph, crane, 0.7, 0.9, 10, 8 + s * 5, 23.6, 1.5);
  }
  for (const z of [-3, 6]) box(ph, crane, 11.4, 1.3, 0.9, 8, 24.3, z);
  box(ph, crane, 3, 2, 3.4, 9.5, 25.8, 1.5);
  g.add(ph);

  // Rock-fill embankments running into both banks
  const fill = new THREE.Shape();
  fill.moveTo(26, -8);
  fill.lineTo(4, H + 1);
  fill.lineTo(-3, H + 1);
  fill.lineTo(-30, -8);
  fill.closePath();
  for (const [x0, len] of [[52, 66], [-126, 70]] as const) {
    const fg = new THREE.ExtrudeGeometry(fill, { depth: len, steps: Math.round(len / 3), bevelEnabled: false });
    fg.rotateY(Math.PI / 2);
    const p = fg.getAttribute('position') as THREE.BufferAttribute;
    for (let i = 0; i < p.count; i++) {
      const wob = Math.sin(p.getX(i) * 1.7 + p.getY(i) * 0.9) * 0.7 + Math.sin(p.getX(i) * 0.6) * 0.5;
      if (p.getY(i) < H) p.setY(i, p.getY(i) + wob * 0.5);
    }
    fg.scale(1, 1, -1);
    const idx = fg.getIndex();
    if (!idx) {
      for (let i = 0; i < p.count; i += 3) {
        const [x, y, z] = [p.getX(i), p.getY(i), p.getZ(i)];
        p.setXYZ(i, p.getX(i + 1), p.getY(i + 1), p.getZ(i + 1));
        p.setXYZ(i + 1, x, y, z);
      }
    }
    fg.computeVertexNormals();
    const m = new THREE.Mesh(fg, rock);
    m.position.set(x0, 0, 0);
    g.add(m);
  }

  // Transmission pylons marching away from the station
  for (let i = 0; i < 4; i++) {
    const p = new THREE.Group();
    p.position.set(30 + i * 24, 10 + i, 26 + i * 12);
    const Ht = 27;
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        const leg = box(p, steel, 0.26, Ht, 0.26, sx * 1.35, Ht / 2, sz * 1.35);
        leg.rotation.z = sx * 0.075;
        leg.rotation.x = -sz * 0.075;
      }
    }
    for (let k = 0; k < 7; k++) {
      for (const s of [-1, 1]) {
        const br = box(p, steel, 0.14, 4.9, 0.14, 0, 2.2 + k * 3.6, -1.7 + k * 0.2);
        br.rotation.z = s * (0.85 - k * 0.07);
      }
    }
    for (const [y, w] of [[18, 12], [22, 9.5], [26, 7]]) box(p, steel, w, 0.35, 0.4, 0, y, 0);
    g.add(p);
  }
  return { group: g, water };
}

/**
 * The Green: stone river wall with a coping, riverside path, benches and lamp standards.
 * `wallZ` and `groundY` follow the bank so everything sits on the lawn.
 */
export function buildPark(
  wallZ: (x: number) => number,
  groundY: (x: number, z: number) => number,
  masonry: THREE.Texture,
  lampMat: THREE.Material
): THREE.Group {
  const g = new THREE.Group();
  const wall = tiled(3, { map: masonry, color: '#cbc4b4', roughness: 0.92 });
  const coping = new THREE.MeshStandardMaterial({ color: '#b9b2a2', roughness: 0.85 });
  const gravel = new THREE.MeshStandardMaterial({ color: '#a4957c', roughness: 1 });
  const iron = new THREE.MeshStandardMaterial({ color: '#1f2624', roughness: 0.55, metalness: 0.5 });
  const slat = new THREE.MeshStandardMaterial({ color: '#7c4d2a', roughness: 0.75 });

  const pos: number[] = [];
  const idx: number[] = [];
  const step = 4;
  let n = 0;
  for (let x = -96; x <= 96; x += step) {
    const z = wallZ(x);
    const z2 = wallZ(x + step);
    const top = 1.75;
    const yaw = -Math.atan2(z2 - z, step);
    const len = Math.hypot(step, z2 - z) + 0.12;
    const seg = box(g, wall, len, 4.2, 0.8, x + step / 2, top - 2.1, (z + z2) / 2);
    seg.rotation.y = yaw;
    const cap = box(g, coping, len, 0.2, 1.05, x + step / 2, top + 0.08, (z + z2) / 2);
    cap.rotation.y = yaw;
    // Path ribbon draped over the lawn
    for (const off of [6.4, 9]) {
      const pz = z + off;
      pos.push(x, groundY(x, pz) + 0.14, pz);
    }
    if (n++) {
      const a = (n - 2) * 2;
      idx.push(a, a + 1, a + 2, a + 2, a + 1, a + 3);
    }
  }
  const pg = new THREE.BufferGeometry();
  pg.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  pg.setIndex(idx);
  pg.computeVertexNormals();
  g.add(new THREE.Mesh(pg, gravel));

  for (let x = -84; x <= 84; x += 14) {
    const z = wallZ(x) + 5.3;
    const y = groundY(x, z);
    const lamp = new THREE.Group();
    lamp.position.set(x, y, z);
    const post = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.1, 3.7, 10), iron);
    post.position.y = 1.8;
    const base = new THREE.Mesh(new THREE.CylinderGeometry(0.17, 0.22, 0.6, 10), iron);
    base.position.y = 0.25;
    const globe = new THREE.Mesh(new THREE.SphereGeometry(0.26, 16, 12), lampMat);
    globe.position.y = 3.9;
    const hat = new THREE.Mesh(new THREE.ConeGeometry(0.24, 0.22, 12), iron);
    hat.position.y = 4.2;
    lamp.add(post, base, globe, hat);
    g.add(lamp);

    const bench = new THREE.Group();
    const bz = wallZ(x + 7) + 5.4;
    bench.position.set(x + 7, groundY(x + 7, bz), bz);
    for (let k = 0; k < 4; k++) box(bench, slat, 2.1, 0.05, 0.11, 0, 0.48, -0.2 + k * 0.14);
    for (let k = 0; k < 3; k++) box(bench, slat, 2.1, 0.11, 0.05, 0, 0.66 + k * 0.16, 0.32);
    for (const s of [-0.9, 0.9]) {
      box(bench, iron, 0.07, 0.5, 0.5, s, 0.24, 0.02);
      box(bench, iron, 0.07, 0.62, 0.07, s, 0.78, 0.33);
    }
    g.add(bench);
  }
  return g;
}
