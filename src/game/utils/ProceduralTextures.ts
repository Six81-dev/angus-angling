import * as THREE from 'three';
import { LureId, SpeciesId } from '../types';
import { SPECIES } from '../data/species';
import { LURES } from '../data/lures';

const textureCache = new Map<string, THREE.CanvasTexture>();

function makeCanvas(width: number, height: number): {
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
} {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d')!;
  return { canvas, ctx };
}

function finalizeTexture(
  key: string,
  canvas: HTMLCanvasElement,
  repeatX = 1,
  repeatY = 1,
  isColor = true
): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = repeatX > 1 ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping;
  tex.wrapT = repeatY > 1 ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping;
  tex.repeat.set(repeatX, repeatY);
  tex.anisotropy = 4;
  if (isColor) {
    tex.colorSpace = THREE.SRGBColorSpace;
  }
  tex.needsUpdate = true;
  textureCache.set(key, tex);
  return tex;
}

function seededRandom(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

/**
 * Hull side graphics for the red Lowe 165 Stinger aluminum bass boat.
 * Designed to sit cleanly over metallic crimson red topside paint.
 */
export function createBoatDecalTexture(flipped = false): THREE.CanvasTexture {
  const key = `boat-decal-${flipped ? 'port' : 'stbd'}`;
  const cached = textureCache.get(key);
  if (cached) return cached;

  const { canvas, ctx } = makeCanvas(1024, 256);
  ctx.clearRect(0, 0, 1024, 256);

  // Sweeping metallic charcoal + silver racing stripe
  const grad = ctx.createLinearGradient(60, 0, 960, 0);
  grad.addColorStop(0, 'rgba(20,24,28,0)');
  grad.addColorStop(0.12, 'rgba(18,21,26,0.92)');
  grad.addColorStop(0.75, 'rgba(26,30,36,0.95)');
  grad.addColorStop(1, 'rgba(20,24,28,0.12)');

  ctx.save();
  if (flipped) {
    // Keep text readable from port side (right-to-left geometry mapping handles orientation)
  }

  ctx.beginPath();
  ctx.moveTo(40, 152);
  ctx.lineTo(980, 96);
  ctx.lineTo(940, 142);
  ctx.lineTo(90, 186);
  ctx.closePath();
  ctx.fillStyle = grad;
  ctx.fill();

  // Crisp brushed silver pinstripe above & below
  ctx.beginPath();
  ctx.moveTo(75, 144);
  ctx.lineTo(985, 86);
  ctx.lineWidth = 4;
  ctx.strokeStyle = 'rgba(235, 240, 246, 0.92)';
  ctx.stroke();

  ctx.beginPath();
  ctx.moveTo(115, 192);
  ctx.lineTo(930, 148);
  ctx.lineWidth = 2.5;
  ctx.strokeStyle = 'rgba(218, 224, 232, 0.72)';
  ctx.stroke();

  // "LOWE" wordmark
  ctx.font = 'italic 900 72px "Outfit", sans-serif';
  ctx.fillStyle = '#f2f5f8';
  ctx.strokeStyle = '#121519';
  ctx.lineWidth = 5;
  ctx.letterSpacing = '6px';
  ctx.strokeText('LOWE', 180, 134);
  ctx.fillText('LOWE', 180, 134);

  // "STINGER 165" model badge
  ctx.font = 'italic 700 32px "Outfit", sans-serif';
  ctx.fillStyle = '#e5e9ef';
  ctx.strokeStyle = '#111417';
  ctx.lineWidth = 3;
  ctx.strokeText('STINGER 165', 470, 128);
  ctx.fillText('STINGER 165', 470, 128);

  // Small crimson accent chevron near stern
  ctx.beginPath();
  ctx.moveTo(735, 102);
  ctx.lineTo(790, 102);
  ctx.lineTo(765, 126);
  ctx.lineTo(710, 126);
  ctx.closePath();
  ctx.fillStyle = '#e03131';
  ctx.fill();

  // Subtle metallic bevel tag
  ctx.font = '600 18px "JetBrains Mono", monospace';
  ctx.fillStyle = 'rgba(220,226,235,0.88)';
  ctx.fillText('MOD-V ALL-WELDED', 476, 159);

  ctx.restore();
  return finalizeTexture(key, canvas, 1, 1, true);
}

/**
 * Charcoal marine woven carpet for the Lowe 165 Stinger casting decks.
 */
export function createMarineCarpetTexture(): {
  map: THREE.CanvasTexture;
  bumpMap: THREE.CanvasTexture;
} {
  const cachedMap = textureCache.get('marine-carpet-map');
  const cachedBump = textureCache.get('marine-carpet-bump');
  if (cachedMap && cachedBump) {
    return { map: cachedMap, bumpMap: cachedBump };
  }

  const size = 256;
  const { canvas: cMap, ctx: mCtx } = makeCanvas(size, size);
  const { canvas: cBump, ctx: bCtx } = makeCanvas(size, size);
  const rand = seededRandom(4421);

  mCtx.fillStyle = '#363a40';
  mCtx.fillRect(0, 0, size, size);
  bCtx.fillStyle = '#808080';
  bCtx.fillRect(0, 0, size, size);

  for (let y = 0; y < size; y += 2) {
    for (let x = 0; x < size; x += 2) {
      const weave = ((x + y) % 4 === 0 ? 1 : -1) * 7;
      const noise = (rand() - 0.5) * 18;
      const base = Math.max(24, Math.min(92, Math.round(58 + weave + noise)));
      mCtx.fillStyle = `rgb(${base}, ${base + 2}, ${base + 5})`;
      mCtx.fillRect(x, y, 2, 2);

      const bv = Math.max(0, Math.min(255, Math.round(128 + weave * 5 + noise * 3)));
      bCtx.fillStyle = `rgb(${bv},${bv},${bv})`;
      bCtx.fillRect(x, y, 2, 2);
    }
  }

  return {
    map: finalizeTexture('marine-carpet-map', cMap, 4, 4, true),
    bumpMap: finalizeTexture('marine-carpet-bump', cBump, 4, 4, false),
  };
}

/**
 * Multi-layered Saint John River cobble, granite gravel, and silt texture.
 */
export function createRiverbedTexture(): THREE.CanvasTexture {
  const key = 'riverbed-cobble';
  const cached = textureCache.get(key);
  if (cached) return cached;

  const size = 512;
  const { canvas, ctx } = makeCanvas(size, size);
  const rand = seededRandom(9917);

  ctx.fillStyle = '#4e4839';
  ctx.fillRect(0, 0, size, size);

  // Organic sandy silt patches
  for (let i = 0; i < 65; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const r = 24 + rand() * 58;
    const g = ctx.createRadialGradient(x, y, 2, x, y, r);
    const tone = rand() > 0.5 ? '98,89,67' : '64,60,46';
    g.addColorStop(0, `rgba(${tone},0.35)`);
    g.addColorStop(1, `rgba(${tone},0)`);
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }

  // Dense river pebbles & granite stones wrapped across edges
  const stoneColors = [
    '#5e5a4f',
    '#6c6556',
    '#4c4a42',
    '#79705d',
    '#423e34',
    '#6f6152',
    '#555952',
    '#857963',
  ];

  for (let i = 0; i < 520; i++) {
    const cx = rand() * size;
    const cy = rand() * size;
    const rx = 5 + rand() * 17;
    const ry = rx * (0.55 + rand() * 0.42);
    const rot = rand() * Math.PI;
    const color = stoneColors[Math.floor(rand() * stoneColors.length)];

    for (const ox of [-size, 0, size]) {
      for (const oy of [-size, 0, size]) {
        const px = cx + ox;
        const py = cy + oy;
        if (px + rx < 0 || px - rx > size || py + ry < 0 || py - ry > size) {
          continue;
        }
        ctx.save();
        ctx.translate(px, py);
        ctx.rotate(rot);

        // Subtle crevice shadow
        ctx.fillStyle = 'rgba(20,18,14,0.48)';
        ctx.beginPath();
        ctx.ellipse(2, 2.5, rx, ry, 0, 0, Math.PI * 2);
        ctx.fill();

        // Stone base
        const sg = ctx.createRadialGradient(-rx * 0.25, -ry * 0.25, 1, 0, 0, rx);
        sg.addColorStop(0, '#a39982');
        sg.addColorStop(0.28, color);
        sg.addColorStop(1, '#2f2c24');
        ctx.fillStyle = sg;
        ctx.beginPath();
        ctx.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }
    }
  }

  return finalizeTexture(key, canvas, 14, 14, true);
}

/**
 * High-resolution procedural fish skin texture with dorsal-to-belly gradient,
 * species-authentic bars/stripes/chain-link markings/scutes, and shimmering scales.
 */
export function createFishSkinTexture(speciesId: SpeciesId): THREE.CanvasTexture {
  const key = `fish-skin-${speciesId}`;
  const cached = textureCache.get(key);
  if (cached) return cached;

  const spec = SPECIES[speciesId];
  const { palette } = spec;
  const w = 512;
  const h = 256;
  const { canvas, ctx } = makeCanvas(w, h);
  const rand = seededRandom(
    speciesId.split('').reduce((acc, ch) => acc * 31 + ch.charCodeAt(0), 7)
  );

  // Dorsal -> flank -> belly vertical gradient
  const grad = ctx.createLinearGradient(0, 0, 0, h);
  grad.addColorStop(0.0, palette.dorsal);
  grad.addColorStop(0.26, palette.dorsal);
  grad.addColorStop(0.56, palette.flank);
  grad.addColorStop(0.82, palette.belly);
  grad.addColorStop(1.0, palette.belly);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, h);

  // Subtle lateral metallic sheen
  const sheen = ctx.createLinearGradient(0, h * 0.35, 0, h * 0.72);
  sheen.addColorStop(0, 'rgba(255,255,255,0)');
  sheen.addColorStop(0.5, 'rgba(255,255,255,0.22)');
  sheen.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = sheen;
  ctx.fillRect(0, 0, w, h);

  // Species markings
  ctx.save();
  if (speciesId === 'smallmouth') {
    // Classic vertical bronze tiger bars
    ctx.fillStyle = palette.marking;
    for (let i = 0; i < 11; i++) {
      const bx = 95 + i * 33 + (rand() - 0.5) * 6;
      const bw = 11 + rand() * 8;
      ctx.globalAlpha = 0.42 + rand() * 0.22;
      ctx.beginPath();
      ctx.moveTo(bx, 18);
      ctx.quadraticCurveTo(bx + (rand() - 0.5) * 14, h * 0.44, bx + 4, h * 0.68);
      ctx.lineTo(bx + bw, h * 0.62);
      ctx.quadraticCurveTo(bx + bw + 6, h * 0.38, bx + bw + 3, 18);
      ctx.closePath();
      ctx.fill();
    }
    // Radiating cheek bars
    ctx.globalAlpha = 0.5;
    ctx.strokeStyle = palette.marking;
    ctx.lineWidth = 4;
    for (let c = 0; c < 3; c++) {
      ctx.beginPath();
      ctx.moveTo(46, 98 + c * 14);
      ctx.lineTo(94, 108 + c * 20);
      ctx.stroke();
    }
  } else if (speciesId === 'muskie') {
    // Dark olive vertical bars & spots on silvery olive flank
    ctx.fillStyle = palette.marking;
    for (let i = 0; i < 15; i++) {
      const bx = 98 + i * 26 + (rand() - 0.5) * 6;
      const bw = 7 + rand() * 7;
      ctx.globalAlpha = 0.48 + rand() * 0.22;
      ctx.beginPath();
      ctx.moveTo(bx, 12);
      ctx.quadraticCurveTo(bx - 5, h * 0.46, bx + 6, h * 0.72);
      ctx.lineTo(bx + bw + 2, h * 0.68);
      ctx.quadraticCurveTo(bx + bw - 4, h * 0.42, bx + bw + 5, 12);
      ctx.closePath();
      ctx.fill();
    }
    // Subtle dark dorsal speckles
    for (let s = 0; s < 55; s++) {
      ctx.globalAlpha = 0.35;
      ctx.beginPath();
      ctx.ellipse(
        110 + rand() * 380,
        24 + rand() * 140,
        4 + rand() * 5,
        2 + rand() * 3,
        rand() * 0.4,
        0,
        Math.PI * 2
      );
      ctx.fill();
    }
  } else if (speciesId === 'striped-bass') {
    // Crisp dark horizontal lateral stripes
    ctx.strokeStyle = palette.marking;
    for (let s = 0; s < 7; s++) {
      const sy = 52 + s * 20;
      ctx.globalAlpha = s < 5 ? 0.78 : 0.45;
      ctx.lineWidth = s === 2 || s === 3 ? 6 : 4.5;
      ctx.beginPath();
      ctx.moveTo(86, sy);
      for (let x = 100; x <= w; x += 28) {
        const dy = Math.sin(x * 0.04 + s) * 1.8;
        ctx.lineTo(x, sy + dy);
      }
      ctx.stroke();
    }
  } else if (speciesId === 'sturgeon') {
    // Armored rows of pale diamond bony scutes
    const rows = [34, 118, 178];
    rows.forEach((ry, idx) => {
      const count = idx === 1 ? 14 : 11;
      for (let i = 0; i < count; i++) {
        const sx = 98 + i * (375 / count);
        ctx.globalAlpha = 0.82;
        ctx.fillStyle = '#332e24';
        ctx.beginPath();
        ctx.moveTo(sx - 10, ry);
        ctx.lineTo(sx, ry - 9);
        ctx.lineTo(sx + 10, ry);
        ctx.lineTo(sx, ry + 8);
        ctx.closePath();
        ctx.fill();

        ctx.fillStyle = '#d3c8aa';
        ctx.beginPath();
        ctx.moveTo(sx - 6, ry);
        ctx.lineTo(sx, ry - 5);
        ctx.lineTo(sx + 6, ry);
        ctx.lineTo(sx, ry + 4);
        ctx.closePath();
        ctx.fill();
      }
    });
  } else if (speciesId === 'pickerel') {
    // Classic dark chain-link reticulation
    ctx.strokeStyle = palette.marking;
    ctx.lineWidth = 4;
    ctx.globalAlpha = 0.58;
    for (let i = 0; i < 12; i++) {
      const cx = 102 + i * 33;
      const cy = h * 0.44 + (i % 2 === 0 ? -12 : 12);
      ctx.beginPath();
      ctx.ellipse(cx, cy, 19, 32, 0.2, 0, Math.PI * 2);
      ctx.stroke();
      ctx.beginPath();
      ctx.ellipse(cx + 10, cy + 28, 16, 20, -0.25, 0, Math.PI * 2);
      ctx.stroke();
    }
    // Signature dark teardrop under eye
    ctx.fillStyle = '#151f10';
    ctx.globalAlpha = 0.85;
    ctx.fillRect(54, 118, 9, 54);
  } else if (speciesId === 'perch') {
    // Bold golden yellow with 7 dark charcoal saddle bars
    ctx.fillStyle = palette.marking;
    for (let i = 0; i < 7; i++) {
      const bx = 110 + i * 52;
      const bw = 22 + rand() * 8;
      ctx.globalAlpha = 0.72;
      ctx.beginPath();
      ctx.moveTo(bx, 0);
      ctx.lineTo(bx + bw * 0.55, h * 0.68);
      ctx.lineTo(bx + bw * 0.72, h * 0.64);
      ctx.lineTo(bx + bw, 0);
      ctx.closePath();
      ctx.fill();
    }
  }
  ctx.restore();

  // Delicate overlapping scale lattice
  ctx.save();
  ctx.strokeStyle = 'rgba(255,255,255,0.14)';
  ctx.lineWidth = 1;
  const scaleW = speciesId === 'sturgeon' ? 22 : 14;
  const scaleH = speciesId === 'sturgeon' ? 18 : 11;
  for (let row = 0; row < h / scaleH + 1; row++) {
    for (let col = 0; col < w / scaleW + 1; col++) {
      const sx = col * scaleW + (row % 2 === 0 ? 0 : scaleW * 0.5);
      const sy = row * scaleH;
      if (sx < 86 && speciesId !== 'sturgeon') continue;
      ctx.beginPath();
      ctx.arc(sx, sy, scaleH * 0.58, -Math.PI * 0.45, Math.PI * 0.45);
      ctx.stroke();
    }
  }
  ctx.restore();

  // Subtle operculum / gill cover curve
  ctx.save();
  ctx.strokeStyle = 'rgba(15,18,14,0.52)';
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.arc(62, h * 0.48, 38, -Math.PI * 0.36, Math.PI * 0.38);
  ctx.stroke();
  ctx.restore();

  return finalizeTexture(key, canvas, 1, 1, true);
}

/**
 * Detailed painted lure finish textures.
 */
export function createLureTexture(lureId: LureId): THREE.CanvasTexture {
  const key = `lure-tex-${lureId}`;
  const cached = textureCache.get(key);
  if (cached) return cached;

  const spec = LURES[lureId];
  const { canvas, ctx } = makeCanvas(256, 128);

  const grad = ctx.createLinearGradient(0, 0, 0, 128);
  if (lureId === 'crankbait') {
    grad.addColorStop(0, '#3a541a');
    grad.addColorStop(0.35, '#a8cf29');
    grad.addColorStop(0.72, '#d9ef4c');
    grad.addColorStop(1, '#f0711a');
  } else if (lureId === 'jerkbait') {
    grad.addColorStop(0, '#1e4b8a');
    grad.addColorStop(0.38, '#9cb8d4');
    grad.addColorStop(0.65, '#eef3f8');
    grad.addColorStop(1, '#dce5ed');
  } else if (lureId === 'swimbait') {
    grad.addColorStop(0, '#4f6578');
    grad.addColorStop(0.42, '#cfdbe3');
    grad.addColorStop(0.75, '#f2f6f9');
    grad.addColorStop(1, '#e1e8ed');
  } else if (lureId === 'bucktail') {
    grad.addColorStop(0, '#c92a2a');
    grad.addColorStop(0.5, '#f1f3f5');
    grad.addColorStop(1, '#dee2e6');
  } else {
    grad.addColorStop(0, '#5a3225');
    grad.addColorStop(0.5, '#8a5240');
    grad.addColorStop(1, '#683b2c');
  }

  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 256, 128);

  if (lureId === 'crankbait') {
    // Bold perch bars
    ctx.fillStyle = 'rgba(28, 36, 12, 0.72)';
    for (let i = 0; i < 6; i++) {
      ctx.beginPath();
      ctx.moveTo(45 + i * 34, 0);
      ctx.lineTo(54 + i * 34, 72);
      ctx.lineTo(66 + i * 34, 0);
      ctx.closePath();
      ctx.fill();
    }
  } else if (lureId === 'jerkbait' || lureId === 'swimbait') {
    // Foil scale crosshatch + kill spot
    ctx.strokeStyle = 'rgba(255,255,255,0.28)';
    ctx.lineWidth = 1.5;
    for (let x = -64; x < 320; x += 14) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x + 64, 128);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(x + 64, 0);
      ctx.lineTo(x, 128);
      ctx.stroke();
    }
    ctx.fillStyle = 'rgba(20, 32, 48, 0.65)';
    ctx.beginPath();
    ctx.arc(62, 56, 8, 0, Math.PI * 2);
    ctx.fill();
  } else if (lureId === 'bottom-rig') {
    // Worm clitellum & segments
    ctx.fillStyle = 'rgba(182, 118, 92, 0.65)';
    ctx.fillRect(92, 0, 26, 128);
    ctx.strokeStyle = 'rgba(42, 20, 14, 0.45)';
    ctx.lineWidth = 2;
    for (let x = 0; x < 256; x += 9) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, 128);
      ctx.stroke();
    }
  } else {
    ctx.fillStyle = spec.accentColor;
    ctx.globalAlpha = 0.25;
    ctx.fillRect(0, 0, 256, 32);
    ctx.globalAlpha = 1;
  }

  return finalizeTexture(key, canvas, 1, 1, true);
}

/**
 * Weathered granite masonry texture for the historic Bill Thorpe Walking Bridge piers.
 */
export function createStonePierTexture(): THREE.CanvasTexture {
  const key = 'stone-pier';
  const cached = textureCache.get(key);
  if (cached) return cached;

  const { canvas, ctx } = makeCanvas(256, 256);
  const rand = seededRandom(3081);

  ctx.fillStyle = '#6b6760';
  ctx.fillRect(0, 0, 256, 256);

  const rowH = 32;
  for (let r = 0; r < 8; r++) {
    const offset = r % 2 === 0 ? 0 : 28;
    for (let x = -32; x < 288; x += 64) {
      const shade = 86 + Math.floor(rand() * 38);
      const warm = Math.floor(rand() * 10);
      ctx.fillStyle = `rgb(${shade + warm},${shade + warm - 3},${shade - 6})`;
      ctx.fillRect(x + offset + 2, r * rowH + 2, 60, rowH - 4);
      ctx.fillStyle = 'rgba(255,255,255,0.06)';
      ctx.fillRect(x + offset + 2, r * rowH + 2, 60, 4);
    }
  }

  // Waterline moss darkening gradient
  const moss = ctx.createLinearGradient(0, 145, 0, 256);
  moss.addColorStop(0, 'rgba(32, 42, 26, 0)');
  moss.addColorStop(1, 'rgba(26, 38, 22, 0.72)');
  ctx.fillStyle = moss;
  ctx.fillRect(0, 145, 256, 111);

  return finalizeTexture(key, canvas, 2, 2, true);
}

/**
 * Bark texture for submerged driftwood logs and shoreline trunks.
 */
export function createWoodBarkTexture(): THREE.CanvasTexture {
  const key = 'wood-bark';
  const cached = textureCache.get(key);
  if (cached) return cached;

  const { canvas, ctx } = makeCanvas(256, 256);
  const rand = seededRandom(6123);

  ctx.fillStyle = '#473a2d';
  ctx.fillRect(0, 0, 256, 256);

  for (let i = 0; i < 120; i++) {
    const x = rand() * 256;
    const w = 2 + rand() * 6;
    const shade = 45 + Math.floor(rand() * 44);
    ctx.fillStyle = `rgb(${shade + 12},${shade + 3},${shade - 6})`;
    ctx.fillRect(x, 0, w, 256);
  }

  return finalizeTexture(key, canvas, 2, 1, true);
}
