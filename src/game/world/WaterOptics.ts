import * as THREE from 'three';
import { getCausticsTexture } from '../utils/AssetTextures';

/**
 * Light behaviour under the river surface, shared by every submerged material: colour
 * absorption with depth, tannin-tinted scattering when seen from above, and refracted
 * caustics that play over fish, rocks, piers and the bed alike.
 */
export const waterOptics = {
  uCaustics: { value: null as THREE.Texture | null },
  uOptTime: { value: 0 },
  uOptSunDir: { value: new THREE.Vector3(0, 1, 0) },
  uOptSunColor: { value: new THREE.Color(1, 1, 1) },
  /** Light absorbed per metre, set by location. */
  uOptAbsorb: { value: new THREE.Vector3(0.27, 0.155, 0.195) },
  uOptScatter: { value: new THREE.Color('#0d363a') },
  /** 1 while the camera is below the surface (fog then handles distance). */
  uOptSubmerged: { value: 0 },
};

export const WATER_OPTICS_GLSL = /* glsl */ `
  uniform sampler2D uCaustics;
  uniform float uOptTime;
  uniform vec3 uOptSunDir;
  uniform vec3 uOptSunColor;
  uniform vec3 uOptScatter;
  uniform vec3 uOptAbsorb;
  uniform float uOptSubmerged;

  float riverCaustics(vec3 wp) {
    // Follow the refracted sun ray up to the surface so patterns line up between objects
    vec2 p = wp.xz - uOptSunDir.xz * 0.75 * wp.y;
    vec2 a = p * 0.21 + uOptTime * vec2(0.031, 0.013);
    vec2 b = mat2(0.80, 0.60, -0.60, 0.80) * p * 0.27 - uOptTime * vec2(0.022, 0.029);
    float c = texture2D(uCaustics, a).r + texture2D(uCaustics, b).r;
    return c * (0.35 + c) * 0.9;
  }

  vec3 riverOptics(vec3 lit, vec3 albedo, vec3 wp, vec3 n) {
    float depth = -wp.y;
    if (depth <= 0.0) return lit;
    vec3 EXT = uOptAbsorb;
    vec3 down = exp(-EXT * depth * 0.55);
    float up = clamp(n.y * 0.65 + 0.35, 0.0, 1.0);
    float focus = smoothstep(0.0, 0.7, depth) * exp(-depth * 0.13);
    lit = lit * mix(vec3(1.0), down, 0.8);
    lit += albedo * uOptSunColor * riverCaustics(wp) * up * focus * down * 4.2;
    if (uOptSubmerged < 0.5) {
      vec3 V = normalize(cameraPosition - wp);
      // Refraction steepens the ray, so even grazing views only see a short path
      float path = depth / max(sqrt(1.0 - (1.0 - V.y * V.y) * 0.565), 0.4);
      lit = mix(uOptScatter, lit, exp(-EXT * path * 1.15));
    }
    return lit;
  }
`;

const patched = new WeakSet<THREE.Material>();

/** Adds the river optics above to a built-in PBR material. Safe to call repeatedly. */
export function enableWaterOptics(root: THREE.Object3D): void {
  root.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (!mesh.isMesh) return;
    for (const mat of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) {
      if (!(mat as THREE.MeshStandardMaterial).isMeshStandardMaterial || patched.has(mat)) continue;
      patched.add(mat);
      mat.onBeforeCompile = (shader) => {
        Object.assign(shader.uniforms, waterOptics);
        shader.vertexShader = shader.vertexShader
          .replace('#include <common>', '#include <common>\nvarying vec3 vOptWorld;')
          .replace(
            '#include <project_vertex>',
            `#include <project_vertex>
            vec4 optW = vec4(transformed, 1.0);
            #ifdef USE_INSTANCING
              optW = instanceMatrix * optW;
            #endif
            vOptWorld = (modelMatrix * optW).xyz;`
          );
        shader.fragmentShader = shader.fragmentShader
          .replace('#include <common>', `#include <common>\nvarying vec3 vOptWorld;\n${WATER_OPTICS_GLSL}`)
          .replace(
            '#include <opaque_fragment>',
            `outgoingLight = riverOptics(outgoingLight, diffuseColor.rgb, vOptWorld, inverseTransformDirection(normal, viewMatrix));
            #include <opaque_fragment>`
          );
      };
      mat.customProgramCacheKey = () => 'river-optics';
      mat.needsUpdate = true;
    }
  });
}

export function initWaterOptics(): void {
  waterOptics.uCaustics.value = getCausticsTexture();
}
