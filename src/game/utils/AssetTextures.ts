import * as THREE from 'three';
import { SpeciesId } from '../types';

const loader = new THREE.TextureLoader();
const imageLoader = new THREE.ImageLoader();
const cache = new Map<string, THREE.Texture>();

let transparentPlaceholderCanvas: HTMLCanvasElement | null = null;
function getTransparentPlaceholder(): HTMLCanvasElement {
  if (!transparentPlaceholderCanvas) {
    transparentPlaceholderCanvas = document.createElement('canvas');
    transparentPlaceholderCanvas.width = 1;
    transparentPlaceholderCanvas.height = 1;
    const ctx = transparentPlaceholderCanvas.getContext('2d');
    if (ctx) ctx.clearRect(0, 0, 1, 1);
  }
  return transparentPlaceholderCanvas;
}

function loadTex(
  path: string,
  opts: {
    srgb?: boolean;
    repeatX?: number;
    repeatY?: number;
    anisotropy?: number;
    clamp?: boolean;
    cutout?: boolean;
  } = {}
): THREE.Texture {
  const key = `${path}|${opts.srgb ?? true}|${opts.repeatX ?? 1}|${opts.repeatY ?? 1}|${opts.clamp ?? false}|${opts.cutout ?? false}`;
  const existing = cache.get(key);
  if (existing) return existing;

  let tex: THREE.Texture;
  if (opts.cutout) {
    tex = new THREE.Texture(getTransparentPlaceholder());
    tex.flipY = true;
    tex.needsUpdate = true;
    imageLoader.load(`./textures/${path}`, (img) => {
      // Drop the 1x1 WebGL2 immutable texStorage2D allocation before uploading the real PNG
      tex.dispose();
      tex.image = img;
      tex.needsUpdate = true;
    });
  } else {
    tex = loader.load(`./textures/${path}`, () => {
      tex.needsUpdate = true;
    });
  }
  tex.anisotropy = opts.anisotropy ?? 8;
  tex.colorSpace = opts.srgb === false ? THREE.NoColorSpace : THREE.SRGBColorSpace;
  if (opts.clamp) {
    tex.wrapS = THREE.ClampToEdgeWrapping;
    tex.wrapT = THREE.ClampToEdgeWrapping;
  } else {
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(opts.repeatX ?? 1, opts.repeatY ?? 1);
  }
  tex.needsUpdate = true;
  cache.set(key, tex);
  return tex;
}

const SPECIES_TEX_FILE: Record<SpeciesId, string> = {
  smallmouth: 'fish_smallmouth',
  muskie: 'fish_muskie',
  'striped-bass': 'fish_striped_bass',
  sturgeon: 'fish_sturgeon',
  pickerel: 'fish_pickerel',
  perch: 'fish_perch',
};

export function getFishPBR(speciesId: SpeciesId): {
  map: THREE.Texture;
  normalMap: THREE.Texture;
} {
  const base = SPECIES_TEX_FILE[speciesId];
  return {
    map: loadTex(`${base}.webp`, { srgb: true, clamp: true }),
    normalMap: loadTex(`${base}_normal.webp`, { srgb: false, clamp: true }),
  };
}

export type FinTexture = 'fin_soft' | 'fin_spiny' | 'fin_spotted';

/** Eight fin rays, tiling sideways; v runs from the fin root (0) to its edge (1). */
export function getFinTexture(kind: FinTexture): THREE.Texture {
  const tex = loadTex(`${kind}.webp`, { srgb: true, cutout: true });
  tex.wrapT = THREE.ClampToEdgeWrapping;
  return tex;
}

export function getRiverbedPBR(repeat = 14): {
  map: THREE.Texture;
  normalMap: THREE.Texture;
} {
  return {
    map: loadTex('riverbed_cobble.jpg', { srgb: true, repeatX: repeat, repeatY: repeat }),
    normalMap: loadTex('riverbed_cobble_normal.png', {
      srgb: false,
      repeatX: repeat,
      repeatY: repeat,
    }),
  };
}

export function getBridgeMasonryPBR(repeatX = 2, repeatY = 3): {
  map: THREE.Texture;
  normalMap: THREE.Texture;
} {
  return {
    map: loadTex('bridge_masonry.jpg', { srgb: true, repeatX, repeatY }),
    normalMap: loadTex('bridge_masonry_normal.png', { srgb: false, repeatX, repeatY }),
  };
}

export function getMarineCarpetPBR(repeatX = 3, repeatY = 3): {
  map: THREE.Texture;
  normalMap: THREE.Texture;
} {
  return {
    map: loadTex('marine_carpet.jpg', { srgb: true, repeatX, repeatY }),
    normalMap: loadTex('marine_carpet_normal.png', { srgb: false, repeatX, repeatY }),
  };
}

export function getBarkPBR(repeatX = 2, repeatY = 2): {
  map: THREE.Texture;
  normalMap: THREE.Texture;
} {
  return {
    map: loadTex('bark_driftwood.jpg', { srgb: true, repeatX, repeatY }),
    normalMap: loadTex('bark_driftwood_normal.png', { srgb: false, repeatX, repeatY }),
  };
}

export function getSpruceCutout(): THREE.Texture {
  return loadTex('foliage_spruce.png', { srgb: true, clamp: true, cutout: true });
}

export function getRiverBoulderPBR(repeatX = 1.8, repeatY = 1.8): {
  map: THREE.Texture;
  normalMap: THREE.Texture;
} {
  return {
    map: loadTex('river_boulder.jpg', { srgb: true, repeatX, repeatY }),
    normalMap: loadTex('river_boulder_normal.png', { srgb: false, repeatX, repeatY }),
  };
}

export function getWeedCutout(): THREE.Texture {
  return loadTex('weed_milfoil.png', { srgb: true, clamp: true, cutout: true });
}

export function getWaterNormalTexture(): THREE.Texture {
  return loadTex('water_normal.webp', { srgb: false });
}

export function getCausticsTexture(): THREE.Texture {
  return loadTex('caustics.webp', { srgb: false });
}

/** Dense, near-neutral leaf cluster; instance tints supply the season's colour. */
export function getLeafMassCutout(): THREE.Texture {
  return loadTex('foliage_leafmass.webp', { srgb: true, clamp: true, cutout: true });
}
