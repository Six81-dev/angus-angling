import * as THREE from 'three';

function makeCanvas(n: number): { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D } {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = n;
  return { canvas, ctx: canvas.getContext('2d')! };
}

function finish(canvas: HTMLCanvasElement): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

function rngFrom(seed: number): () => number {
  let s = seed;
  return () => {
    s = (s * 16807) % 2147483647;
    return s / 2147483647;
  };
}

/** Draws a blob on all wrapped edges so the texture tiles. */
function wrapped(n: number, x: number, y: number, r: number, draw: (x: number, y: number) => void): void {
  for (const dx of [-n, 0, n]) {
    for (const dy of [-n, 0, n]) {
      if (x + dx > -r && x + dx < n + r && y + dy > -r && y + dy < n + r) draw(x + dx, y + dy);
    }
  }
}

/** Old structural paint: chalked grey-green, rust blooming through with streaks below it. */
export function createWeatheredSteel(): THREE.CanvasTexture {
  const n = 512;
  const { canvas, ctx } = makeCanvas(n);
  const rng = rngFrom(4211);
  ctx.fillStyle = '#8b9490';
  ctx.fillRect(0, 0, n, n);
  for (let i = 0; i < 260; i++) {
    const r = 12 + rng() * 60;
    const light = rng() > 0.5;
    wrapped(n, rng() * n, rng() * n, r, (x, y) => {
      const g = ctx.createRadialGradient(x, y, 0, x, y, r);
      g.addColorStop(0, light ? 'rgba(176,186,180,0.16)' : 'rgba(70,80,78,0.16)');
      g.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = g;
      ctx.fillRect(x - r, y - r, r * 2, r * 2);
    });
  }
  for (let i = 0; i < 64; i++) {
    const r = 3 + rng() * rng() * 26;
    const px = rng() * n;
    const py = rng() * n;
    const len = 20 + rng() * 110;
    wrapped(n, px, py, r + len, (x, y) => {
      const s = ctx.createLinearGradient(0, y, 0, y + len);
      s.addColorStop(0, 'rgba(120,62,30,0.38)');
      s.addColorStop(1, 'rgba(120,62,30,0)');
      ctx.fillStyle = s;
      ctx.fillRect(x - r * 0.4, y, r * 0.8, len);
      const g = ctx.createRadialGradient(x, y, 0, x, y, r);
      g.addColorStop(0, 'rgba(104,46,20,0.95)');
      g.addColorStop(0.6, 'rgba(136,72,34,0.7)');
      g.addColorStop(1, 'rgba(136,72,34,0)');
      ctx.fillStyle = g;
      ctx.fillRect(x - r, y - r, r * 2, r * 2);
    });
  }
  return finish(canvas);
}

/** Overlapping horizontal boards. One tile covers `rows` courses. */
export function createClapboard(rows = 12): THREE.CanvasTexture {
  const n = 512;
  const { canvas, ctx } = makeCanvas(n);
  const rng = rngFrom(977);
  const h = n / rows;
  for (let r = 0; r < rows; r++) {
    const v = 226 + rng() * 20;
    ctx.fillStyle = `rgb(${v},${v},${v - 4})`;
    ctx.fillRect(0, r * h, n, h);
    const g = ctx.createLinearGradient(0, r * h, 0, (r + 1) * h);
    g.addColorStop(0, 'rgba(40,44,50,0.5)');
    g.addColorStop(0.16, 'rgba(40,44,50,0.08)');
    g.addColorStop(1, 'rgba(255,255,255,0.1)');
    ctx.fillStyle = g;
    ctx.fillRect(0, r * h, n, h);
    ctx.fillStyle = 'rgba(60,60,60,0.35)';
    ctx.fillRect(rng() * n, r * h, 1.5, h);
  }
  for (let i = 0; i < 140; i++) {
    ctx.fillStyle = `rgba(110,96,74,${rng() * 0.08})`;
    ctx.fillRect(rng() * n, rng() * n, 2 + rng() * 10, 20 + rng() * 80);
  }
  return finish(canvas);
}

/** Cast concrete: formwork seams, water stains and patchy aggregate. */
export function createConcrete(): THREE.CanvasTexture {
  const n = 512;
  const { canvas, ctx } = makeCanvas(n);
  const rng = rngFrom(6133);
  ctx.fillStyle = '#b3aea4';
  ctx.fillRect(0, 0, n, n);
  for (let i = 0; i < 320; i++) {
    const r = 10 + rng() * 70;
    const dark = rng() > 0.45;
    wrapped(n, rng() * n, rng() * n, r, (x, y) => {
      const g = ctx.createRadialGradient(x, y, 0, x, y, r);
      g.addColorStop(0, dark ? 'rgba(92,88,80,0.15)' : 'rgba(214,210,200,0.15)');
      g.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = g;
      ctx.fillRect(x - r, y - r, r * 2, r * 2);
    });
  }
  for (let i = 0; i < 46; i++) {
    const w = 3 + rng() * 22;
    const len = 90 + rng() * 380;
    const x = rng() * n;
    const y = Math.floor(rng() * 2) * (n / 2);
    const g = ctx.createLinearGradient(0, y, 0, y + len);
    g.addColorStop(0, `rgba(58,54,46,${0.18 + rng() * 0.26})`);
    g.addColorStop(1, 'rgba(58,54,46,0)');
    ctx.fillStyle = g;
    ctx.fillRect(x, y, w, len);
  }
  ctx.fillStyle = 'rgba(54,50,44,0.5)';
  for (const p of [0, n / 2]) {
    ctx.fillRect(0, p, n, 2.5);
    ctx.fillRect(p, 0, 2.5, n);
  }
  return finish(canvas);
}

/** Staggered shingles or slates. */
export function createShingles(): THREE.CanvasTexture {
  const n = 512;
  const { canvas, ctx } = makeCanvas(n);
  const rng = rngFrom(313);
  const rows = 16;
  const cols = 14;
  for (let r = 0; r < rows; r++) {
    for (let c = -1; c <= cols; c++) {
      const v = 140 + rng() * 90;
      ctx.fillStyle = `rgb(${v},${v + 3},${v + 8})`;
      const x = ((c + (r % 2) * 0.5) * n) / cols;
      ctx.fillRect(x, (r * n) / rows, n / cols, n / rows);
      ctx.fillStyle = 'rgba(16,18,22,0.6)';
      ctx.fillRect(x, (r * n) / rows, 2, n / rows);
      ctx.fillRect(x, ((r + 1) * n) / rows - 4, n / cols, 4);
    }
  }
  return finish(canvas);
}

/**
 * Re-maps every textured mesh whose material carries `userData.metresPerTile` so its
 * pattern has the same real-world size on every face, whatever the part's shape.
 */
export function applyWorldUVs(root: THREE.Object3D): void {
  const a = new THREE.Vector3();
  const b = new THREE.Vector3();
  const c = new THREE.Vector3();
  const n = new THREE.Vector3();
  root.traverse((o) => {
    const mesh = o as THREE.Mesh;
    const tile = (mesh.material as THREE.Material | undefined)?.userData?.metresPerTile as number | undefined;
    if (!mesh.isMesh || !tile || (mesh as unknown as THREE.InstancedMesh).isInstancedMesh) return;
    const geo = mesh.geometry.index ? mesh.geometry.toNonIndexed() : mesh.geometry.clone();
    const pos = geo.getAttribute('position') as THREE.BufferAttribute;
    const uv = new Float32Array(pos.count * 2);
    for (let i = 0; i < pos.count; i += 3) {
      a.fromBufferAttribute(pos, i);
      b.fromBufferAttribute(pos, i + 1);
      c.fromBufferAttribute(pos, i + 2);
      n.subVectors(b, a).cross(c.clone().sub(a));
      const flatLen = Math.hypot(n.x, n.z);
      const flat = Math.abs(n.y) > flatLen * 1.6;
      [a, b, c].forEach((p, k) => {
        // Walls: run along the face, height straight up. Roofs steeper than flat follow their slope.
        const along = flat ? p.x : (p.x * -n.z + p.z * n.x) / (flatLen || 1);
        const up = flat ? p.z : (p.y * n.length()) / (flatLen || 1);
        uv[(i + k) * 2] = along / tile;
        uv[(i + k) * 2 + 1] = up / tile;
      });
    }
    geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    mesh.geometry.dispose();
    mesh.geometry = geo;
  });
}
