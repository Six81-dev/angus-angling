import * as THREE from 'three';
import { SpotConfig, SpotId, WeatherPreset } from '../types';
import { SPOTS } from '../data/spots';
import {
  createRiverbedTexture,
  createStonePierTexture,
  createWoodBarkTexture,
} from '../utils/ProceduralTextures';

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
  }),
};

/**
 * Deterministic river wave surface height (y around 0).
 * Used identically by boat buoyancy, water shader sync, and surface splashes.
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

interface WeedUniforms {
  uTime: { value: number };
  uCurrent: { value: number };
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
  private weedUniforms: WeedUniforms = {
    uTime: { value: 0 },
    uCurrent: { value: 0.7 },
  };
  private bridgeGroup = new THREE.Group();
  private cathedralGroup = new THREE.Group();
  private shoreGroup = new THREE.Group();
  private siltPoints!: THREE.Points;
  private siltBasePositions!: Float32Array;
  private bubblePoints!: THREE.Points;
  private bubbleVelocities!: Float32Array;

  private currentSpot: SpotConfig = SPOTS['walking-bridge'];
  private currentWeather: WeatherPreset = 'dawn';
  private weatherSpec: WeatherLightingSpec;
  private surfaceFog: THREE.FogExp2;
  private underwaterFog: THREE.FogExp2;
  private elapsedTime = 0;
  private splashTime = 99;
  private splashAmp = 0;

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

    this.buildSkyDome();
    this.buildWaterSurface();
    this.buildRiverbed();
    this.buildUnderwaterGodRays();
    this.buildUnderwaterParticles();
    this.buildBillThorpeWalkingBridge();
    this.buildFrederictonCathedralAndSkyline();
    this.buildShorelines();

    this.group.add(this.structureGroup);
    this.group.add(this.bridgeGroup);
    this.group.add(this.cathedralGroup);
    this.group.add(this.shoreGroup);
    this.group.add(this.godRaysGroup);
    this.scene.add(this.group);

    this.applySpot(this.currentSpot.id);
    this.applyWeather('dawn');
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
      uFogColor: { value: this.weatherSpec.fogColor.clone() },
      uFogDensity: { value: this.weatherSpec.fogDensity },
      uSplashPos: { value: new THREE.Vector2(0, 16) },
      uSplashTime: { value: 99.0 },
      uSplashAmp: { value: 0.0 },
    };

    const mat = new THREE.ShaderMaterial({
      uniforms: this.waterUniforms,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      vertexShader: /* glsl */ `
        uniform float uTime;
        uniform float uCurrentSpeed;
        uniform vec2 uSplashPos;
        uniform float uSplashTime;
        uniform float uSplashAmp;
        varying vec3 vWorldPos;
        varying vec3 vNormal;

        float wave(vec2 p, float t) {
          float w = 0.0;
          w += sin(p.x * 0.24 - t * (1.0 + uCurrentSpeed * 0.25) + p.y * 0.11) * 0.045;
          w += cos(p.y * 0.33 - t * 0.88 - p.x * 0.16) * 0.032;
          w += sin((p.x + p.y) * 0.52 - t * 1.75) * 0.016;
          return w;
        }

        void main() {
          vec3 pos = position;
          float h = wave(pos.xz, uTime);

          // Expanding concentric cast/breach splash ring
          float dist = length(pos.xz - uSplashPos);
          float front = uSplashTime * 5.2;
          float ring = exp(-pow(dist - front, 2.0) * 0.45) * sin((dist - front) * 4.2);
          float decay = exp(-uSplashTime * 1.05);
          h += ring * decay * uSplashAmp * 0.14;

          pos.y += h;
          vec4 wp = modelMatrix * vec4(pos, 1.0);
          vWorldPos = wp.xyz;

          // Approximate analytic normal from neighbor samples
          float eps = 0.4;
          float hx = wave(pos.xz + vec2(eps, 0.0), uTime) - h;
          float hz = wave(pos.xz + vec2(0.0, eps), uTime) - h;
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
        uniform vec3 uFogColor;
        uniform float uFogDensity;
        uniform vec2 uSplashPos;
        uniform float uSplashTime;
        uniform float uSplashAmp;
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
          vec3 N = normalize(vNormal + vec3(-rx * 0.55, 0.0, -rz * 0.55));

          // Expanding splash foam ring
          float sDist = length(p - uSplashPos);
          float sFront = uSplashTime * 5.2;
          float splashFoam = exp(-pow(sDist - sFront, 2.0) * 1.9) * exp(-uSplashTime * 1.1) * uSplashAmp;

          // Subtle wake ring around the Lowe 165 Stinger hull
          vec2 boatCoord = vec2(p.x / 3.2, p.y / 1.45);
          float bDist = length(boatCoord);
          float hullFoam = smoothstep(0.92, 1.0, bDist) * (1.0 - smoothstep(1.0, 1.28, bDist));
          hullFoam *= 0.38 + 0.18 * sin(bDist * 22.0 - uTime * 3.4);

          if (gl_FrontFacing) {
            // ABOVE WATER: Fresnel sky reflection + solar glitter path + amber-emerald depth
            float cosTheta = max(dot(N, V), 0.0);
            float fresnel = pow(1.0 - cosTheta, 3.6);
            fresnel = clamp(0.12 + fresnel * 0.84, 0.0, 0.96);

            vec3 R = reflect(-V, N);
            vec3 skyRefl = mix(uSkyHorizon, uSkyTop, clamp(R.y * 1.6, 0.0, 1.0));
            float sunRefl = max(dot(R, normalize(uSunDir)), 0.0);
            skyRefl += uSunColor * pow(sunRefl, 12.0) * 0.38;

            vec3 waterCol = mix(uShallowColor, uDeepColor, clamp(sDist * 0.01 + (1.0 - cosTheta) * 0.5, 0.0, 1.0));
            vec3 color = mix(waterCol, skyRefl, fresnel);

            // Crisp solar glitter sparkles
            float spec = pow(sunRefl, 160.0) * 1.85 + pow(sunRefl, 32.0) * 0.35;
            color += uSunColor * spec;

            // Subtle shoreline foam near riverbanks
            float shoreFoam = smoothstep(56.0, 63.0, p.y) + smoothstep(-28.0, -34.0, p.y);
            color = mix(color, vec3(0.88, 0.93, 0.95), clamp(splashFoam * 0.72 + hullFoam * 0.65 + shoreFoam * 0.25, 0.0, 0.85));

            // Atmospheric fog match
            float camDist = length(cameraPosition - vWorldPos);
            float fogFactor = 1.0 - exp(-pow(camDist * uFogDensity, 2.0));
            color = mix(color, uFogColor, clamp(fogFactor, 0.0, 1.0));

            float alpha = clamp(0.76 + fresnel * 0.2 + splashFoam * 0.25 + hullFoam * 0.15, 0.72, 0.98);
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
            color += vec3(0.75, 0.92, 0.94) * splashFoam * 0.8;

            // Subtle underwater fog blend (seamless to horizon with zero bright sky gap)
            float camDist = length(cameraPosition - vWorldPos);
            float fogFactor = 1.0 - exp(-pow(camDist * 0.048, 2.0));
            color = mix(color, uDeepColor * 0.9, clamp(fogFactor, 0.0, 1.0));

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

    const cobbleTex = createRiverbedTexture();
    this.riverbedUniforms = {
      uMap: { value: cobbleTex },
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
        varying vec3 vWorldPos;
        varying vec3 vNormal;
        varying vec2 vUv;
        void main() {
          vUv = uv * 24.0;
          vec4 wp = modelMatrix * vec4(position, 1.0);
          vWorldPos = wp.xyz;
          vNormal = normalize(normalMatrix * normal);
          gl_Position = projectionMatrix * viewMatrix * wp;
        }
      `,
      fragmentShader: /* glsl */ `
        uniform sampler2D uMap;
        uniform float uTime;
        uniform vec3 uSunColor;
        uniform vec3 uSunDir;
        uniform vec3 uWaterTint;
        uniform vec3 uFogColor;
        uniform float uFogDensity;
        uniform float uUnderwaterMode;
        varying vec3 vWorldPos;
        varying vec3 vNormal;
        varying vec2 vUv;

        // Animated Voronoi-like sunlit river caustic pattern
        float caustic(vec2 p, float t) {
          float c1 = abs(sin(p.x * 0.95 + t * 1.15 + sin(p.y * 0.8 - t * 0.7)));
          float c2 = abs(sin(p.y * 1.18 - t * 0.92 + cos(p.x * 0.92 + t * 0.82)));
          float c3 = abs(sin((p.x + p.y) * 0.78 + t * 1.35));
          float ridge = pow(1.0 - min(c1, min(c2, c3)), 4.0);
          return ridge;
        }

        void main() {
          vec3 albedo = texture2D(uMap, vUv).rgb;
          float ndl = max(dot(normalize(vNormal), normalize(uSunDir)), 0.15);

          // Riverbank grass & granite shoreline transition when y > -0.15
          float landBlend = smoothstep(-0.3, 1.2, vWorldPos.y);
          vec3 shoreGrass = vec3(0.21, 0.28, 0.14) * (0.85 + 0.25 * sin(vWorldPos.x * 0.2) * cos(vWorldPos.z * 0.25));
          vec3 shoreBank = mix(vec3(0.42, 0.39, 0.34), shoreGrass, smoothstep(0.6, 2.2, vWorldPos.y));
          albedo = mix(albedo, shoreBank, landBlend);

          float depth = max(0.0, -vWorldPos.y);
          vec3 lit = albedo * (0.42 + ndl * 0.75) * mix(vec3(1.0), uSunColor, 0.45);

          // Underwater depth attenuation + animated bright caustics
          if (depth > 0.01) {
            float att = exp(-depth * 0.14);
            vec3 cCoord = vWorldPos * 0.48;
            float cVal = caustic(cCoord.xz + vec2(uTime * 0.22, -uTime * 0.08), uTime);
            cVal += 0.5 * caustic(cCoord.xz * 1.45 - vec2(uTime * 0.15, uTime * 0.12), uTime * 1.15);
            vec3 causticLight = uSunColor * cVal * 0.52 * att * (0.55 + uUnderwaterMode * 0.65);

            lit = mix(uWaterTint * 0.55, lit, att * 0.85 + 0.15);
            lit += causticLight * vec3(0.75, 1.0, 0.94);
          }

          float camDist = length(cameraPosition - vWorldPos);
          float fogFactor = 1.0 - exp(-pow(camDist * uFogDensity, 2.0));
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
        void main() {
          vUv = uv;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        uniform float uTime;
        uniform vec3 uColor;
        uniform float uOpacity;
        varying vec2 vUv;
        void main() {
          float horiz = sin(vUv.x * 3.14159);
          float vert = pow(vUv.y, 1.65) * smoothstep(0.0, 0.25, vUv.y);
          float shimmer = 0.65 + 0.35 * sin(vUv.x * 16.0 + uTime * 1.4) * cos(uTime * 0.7 + vUv.y * 4.0);
          float alpha = horiz * vert * shimmer * uOpacity;
          gl_FragColor = vec4(uColor * alpha, alpha);
        }
      `,
    });

    for (let i = 0; i < 18; i++) {
      const width = 2.6 + (i % 4) * 1.4;
      const height = 13.5 + (i % 3) * 2.5;
      const plane = new THREE.Mesh(new THREE.PlaneGeometry(width, height), rayMat);
      plane.position.set(
        -24 + (i * 3.1) + Math.sin(i * 2.7) * 3.5,
        -height * 0.48,
        6 + (i % 6) * 6.5 + Math.cos(i * 1.9) * 3.2
      );
      plane.rotation.z = 0.22;
      plane.rotation.y = (i * 0.73) % Math.PI;
      this.godRaysGroup.add(plane);
    }
    this.godRaysGroup.visible = false;
  }

  private buildUnderwaterParticles(): void {
    // Drifting silt motes / plankton in the water column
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
      size: 0.085,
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
      size: 0.14,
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
        this.bubbleVelocities[i * 3] = (Math.random() - 0.5) * 0.35 + this.currentSpot.currentSpeed * 0.35;
        this.bubbleVelocities[i * 3 + 1] = 0.65 + Math.random() * 0.95;
        this.bubbleVelocities[i * 3 + 2] = (Math.random() - 0.5) * 0.35;
        spawned++;
      }
    }
    pos.needsUpdate = true;
  }

  public triggerSplash(x: number, z: number, amp = 1.0): void {
    this.waterUniforms.uSplashPos.value.set(x, z);
    this.splashTime = 0.0;
    this.splashAmp = amp;
    this.spawnBubbles(new THREE.Vector3(x, -0.35, z), Math.round(14 + amp * 10), 0.7);
  }

  /**
   * Builds Fredericton's iconic Bill Thorpe Walking Bridge (Pratt steel truss spans on stone masonry piers).
   */
  private buildBillThorpeWalkingBridge(): void {
    const pierTex = createStonePierTexture();
    const stoneMat = new THREE.MeshStandardMaterial({
      map: pierTex,
      roughness: 0.92,
      metalness: 0.05,
    });
    const steelMat = new THREE.MeshStandardMaterial({
      color: '#465152',
      roughness: 0.58,
      metalness: 0.62,
    });
    const deckMat = new THREE.MeshStandardMaterial({
      color: '#5c5244',
      roughness: 0.88,
      metalness: 0.05,
    });

    const spanWidth = 26;
    const spanCount = 9;
    const startX = -((spanCount - 1) * spanWidth) / 2;
    const deckY = 7.4;
    const trussH = 5.2;

    // Walkway deck
    const deck = new THREE.Mesh(
      new THREE.BoxGeometry(spanWidth * spanCount + 12, 0.55, 5.2),
      deckMat
    );
    deck.position.set(0, deckY, 0);
    deck.castShadow = true;
    deck.receiveShadow = true;
    this.bridgeGroup.add(deck);

    // Side rails along deck
    for (const side of [-2.45, 2.45]) {
      const rail = new THREE.Mesh(
        new THREE.BoxGeometry(spanWidth * spanCount + 12, 0.25, 0.2),
        steelMat
      );
      rail.position.set(0, deckY + 1.15, side);
      this.bridgeGroup.add(rail);
    }

    for (let i = 0; i <= spanCount; i++) {
      const px = startX - spanWidth * 0.5 + i * spanWidth;

      // Stone masonry pier plunging deep below riverbed scour holes
      const pier = new THREE.Mesh(new THREE.BoxGeometry(3.4, 28.0, 7.2), stoneMat);
      pier.position.set(px, -6.5, 0);
      pier.castShadow = true;
      pier.receiveShadow = true;
      this.bridgeGroup.add(pier);

      // Cutwater nose upstream (pointed prow)
      const nose = new THREE.Mesh(new THREE.CylinderGeometry(2.6, 3.0, 28.0, 3), stoneMat);
      nose.rotation.y = Math.PI / 2;
      nose.position.set(px - 2.3, -6.5, 0);
      this.bridgeGroup.add(nose);

      // Steel truss span between piers
      if (i < spanCount) {
        const sx = px + spanWidth * 0.5;
        const panels = 5;
        const panelW = spanWidth / panels;

        for (const zSide of [-2.45, 2.45]) {
          // Top chord
          const topChord = new THREE.Mesh(
            new THREE.BoxGeometry(spanWidth - 3.6, 0.36, 0.34),
            steelMat
          );
          topChord.position.set(sx, deckY + trussH, zSide);
          this.bridgeGroup.add(topChord);

          // Vertical posts & diagonals
          for (let p = 0; p <= panels; p++) {
            const vx = sx - spanWidth * 0.5 + p * panelW;
            const post = new THREE.Mesh(
              new THREE.BoxGeometry(0.28, trussH, 0.28),
              steelMat
            );
            post.position.set(vx, deckY + trussH * 0.5, zSide);
            this.bridgeGroup.add(post);

            if (p < panels) {
              const diagLen = Math.hypot(panelW, trussH);
              const diag = new THREE.Mesh(
                new THREE.BoxGeometry(diagLen, 0.2, 0.2),
                steelMat
              );
              const angle = Math.atan2(trussH, panelW) * (p % 2 === 0 ? 1 : -1);
              diag.rotation.z = angle;
              diag.position.set(vx + panelW * 0.5, deckY + trussH * 0.5, zSide);
              this.bridgeGroup.add(diag);
            }
          }
        }

        // Overhead cross-bracing portals
        for (let p = 0; p <= panels; p++) {
          const vx = sx - spanWidth * 0.5 + p * panelW;
          const beam = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.26, 5.1), steelMat);
          beam.position.set(vx, deckY + trussH, 0);
          this.bridgeGroup.add(beam);
        }
      }
    }

    this.bridgeGroup.position.set(0, 0, this.currentSpot.bridgeZ);
  }

  /**
   * Fredericton waterfront skyline silhouette featuring Christ Church Cathedral's spire.
   */
  private buildFrederictonCathedralAndSkyline(): void {
    const stone = new THREE.MeshStandardMaterial({ color: '#8f897d', roughness: 0.85 });
    const slate = new THREE.MeshStandardMaterial({ color: '#2d3b42', roughness: 0.65 });
    const copper = new THREE.MeshStandardMaterial({
      color: '#4c7566',
      roughness: 0.5,
      metalness: 0.35,
    });
    const brick = new THREE.MeshStandardMaterial({ color: '#7a4538', roughness: 0.88 });

    // Christ Church Cathedral nave
    const nave = new THREE.Mesh(new THREE.BoxGeometry(10, 8.5, 19), stone);
    nave.position.set(0, 5.5, 0);
    this.cathedralGroup.add(nave);

    const roof = new THREE.Mesh(new THREE.ConeGeometry(8.2, 5.2, 4), slate);
    roof.rotation.y = Math.PI / 4;
    roof.scale.set(0.95, 1, 1.75);
    roof.position.set(0, 12.2, 0);
    this.cathedralGroup.add(roof);

    // Iconic Gothic tower & tall copper spire
    const tower = new THREE.Mesh(new THREE.BoxGeometry(5.2, 17, 5.2), stone);
    tower.position.set(0, 10.5, -5.5);
    this.cathedralGroup.add(tower);

    const spire = new THREE.Mesh(new THREE.ConeGeometry(2.6, 16.5, 8), copper);
    spire.position.set(0, 27.2, -5.5);
    this.cathedralGroup.add(spire);

    // Flanking historic Fredericton waterfront brick buildings
    const blocks = [
      { x: -24, z: 4, w: 12, h: 7.5, d: 8 },
      { x: -40, z: 6, w: 14, h: 9.2, d: 9 },
      { x: 22, z: 5, w: 13, h: 8.5, d: 8 },
      { x: 38, z: 4, w: 10, h: 6.5, d: 7 },
      { x: 54, z: 8, w: 16, h: 10.5, d: 10 },
    ];
    for (const b of blocks) {
      const m = new THREE.Mesh(new THREE.BoxGeometry(b.w, b.h, b.d), brick);
      m.position.set(b.x, b.h * 0.5 + 1.8, b.z);
      this.cathedralGroup.add(m);
    }

    this.cathedralGroup.position.set(
      this.currentSpot.cathedralOffsetX,
      1.6,
      this.currentSpot.cathedralOffsetZ
    );
  }

  /**
   * Instanced Acadian forest shorelines (spruce evergreens + late-summer/early-autumn maples & birches).
   */
  private buildShorelines(): void {
    const trunkGeo = new THREE.CylinderGeometry(0.18, 0.34, 4.2, 6);
    const pineGeo = new THREE.ConeGeometry(2.4, 8.2, 7);
    const crownGeo = new THREE.IcosahedronGeometry(2.9, 1);

    const trunkMat = new THREE.MeshStandardMaterial({ color: '#4f3b2b', roughness: 0.94 });
    const pineMat = new THREE.MeshStandardMaterial({ color: '#24402b', roughness: 0.88 });
    const mapleMat = new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.85 });

    const pineCount = 130;
    const mapleCount = 95;
    const trunks = new THREE.InstancedMesh(trunkGeo, trunkMat, pineCount + mapleCount);
    const pines = new THREE.InstancedMesh(pineGeo, pineMat, pineCount);
    const maples = new THREE.InstancedMesh(crownGeo, mapleMat, mapleCount);

    const dummy = new THREE.Object3D();
    const color = new THREE.Color();
    const foliagePalette = [
      '#355a2c',
      '#466b30',
      '#5b7434',
      '#9c8230',
      '#b86d28',
      '#963a2a',
      '#4e6f3b',
    ];

    let ti = 0;
    for (let i = 0; i < pineCount; i++) {
      const farSide = i % 3 !== 0;
      const x = (Math.random() - 0.5) * 280;
      const z = farSide ? 76 + Math.random() * 52 : -44 - Math.random() * 44;
      const groundY = Math.max(0.8, getRiverbedHeight(x, z, this.currentSpot.id));
      const scale = 0.78 + Math.random() * 0.95;

      dummy.position.set(x, groundY + 1.8 * scale, z);
      dummy.scale.set(scale, scale, scale);
      dummy.rotation.y = Math.random() * Math.PI * 2;
      dummy.updateMatrix();
      trunks.setMatrixAt(ti++, dummy.matrix);

      dummy.position.set(x, groundY + 6.4 * scale, z);
      dummy.scale.set(scale * (0.85 + Math.random() * 0.3), scale * 1.15, scale);
      dummy.updateMatrix();
      pines.setMatrixAt(i, dummy.matrix);
    }

    for (let i = 0; i < mapleCount; i++) {
      const farSide = i % 3 !== 0;
      const x = (Math.random() - 0.5) * 270;
      const z = farSide ? 74 + Math.random() * 42 : -43 - Math.random() * 38;
      const groundY = Math.max(0.8, getRiverbedHeight(x, z, this.currentSpot.id));
      const scale = 0.8 + Math.random() * 0.9;

      dummy.position.set(x, groundY + 1.9 * scale, z);
      dummy.scale.set(scale, scale, scale);
      dummy.rotation.y = Math.random() * Math.PI * 2;
      dummy.updateMatrix();
      trunks.setMatrixAt(ti++, dummy.matrix);

      dummy.position.set(x, groundY + 5.3 * scale, z);
      dummy.scale.set(scale * 1.18, scale * 0.9, scale * 1.12);
      dummy.updateMatrix();
      maples.setMatrixAt(i, dummy.matrix);

      color.set(foliagePalette[Math.floor(Math.random() * foliagePalette.length)]);
      maples.setColorAt(i, color);
    }

    trunks.instanceMatrix.needsUpdate = true;
    pines.instanceMatrix.needsUpdate = true;
    maples.instanceMatrix.needsUpdate = true;
    if (maples.instanceColor) maples.instanceColor.needsUpdate = true;

    this.shoreGroup.add(trunks, pines, maples);
  }

  private rebuildUnderwaterStructure(): void {
    while (this.structureGroup.children.length > 0) {
      const child = this.structureGroup.children[0];
      this.structureGroup.remove(child);
      if (child instanceof THREE.Mesh) {
        child.geometry.dispose();
        if (Array.isArray(child.material)) {
          child.material.forEach((m) => m.dispose());
        } else {
          child.material.dispose();
        }
      }
    }

    const spot = this.currentSpot;

    // 1. Update riverbed vertex heights
    const pos = this.riverbedMesh.geometry.getAttribute('position') as THREE.BufferAttribute;
    for (let i = 0; i < pos.count; i++) {
      const vx = pos.getX(i);
      const vz = pos.getZ(i);
      pos.setY(i, getRiverbedHeight(vx, vz, spot.id));
    }
    pos.needsUpdate = true;
    this.riverbedMesh.geometry.computeVertexNormals();

    // 2. Instanced submerged river boulders
    const boulderCount = Math.round(90 * spot.boulderDensity);
    const boulderGeo = new THREE.DodecahedronGeometry(0.85, 1);
    const boulderMat = new THREE.MeshStandardMaterial({
      color: '#5b564a',
      roughness: 0.92,
      metalness: 0.04,
    });
    const boulders = new THREE.InstancedMesh(boulderGeo, boulderMat, boulderCount);
    const dummy = new THREE.Object3D();
    for (let i = 0; i < boulderCount; i++) {
      const x = (Math.random() - 0.5) * 68;
      const z = -8 + Math.random() * 62;
      const y = getRiverbedHeight(x, z, spot.id);
      if (y > -0.6) continue;
      const sx = 0.55 + Math.random() * 1.45;
      const sy = 0.38 + Math.random() * 0.85;
      const sz = 0.55 + Math.random() * 1.35;
      dummy.position.set(x, y + sy * 0.35, z);
      dummy.scale.set(sx, sy, sz);
      dummy.rotation.set(Math.random() * 0.5, Math.random() * Math.PI * 2, Math.random() * 0.5);
      dummy.updateMatrix();
      boulders.setMatrixAt(i, dummy.matrix);
    }
    boulders.instanceMatrix.needsUpdate = true;
    this.structureGroup.add(boulders);

    // 3. Submerged driftwood logs
    const barkTex = createWoodBarkTexture();
    const logMat = new THREE.MeshStandardMaterial({
      map: barkTex,
      color: '#6b5c49',
      roughness: 0.95,
    });
    for (let i = 0; i < spot.logCount; i++) {
      const len = 3.2 + Math.random() * 4.2;
      const r = 0.16 + Math.random() * 0.16;
      const logGeo = new THREE.CylinderGeometry(r * 0.72, r, len, 8);
      logGeo.rotateZ(Math.PI / 2);
      const log = new THREE.Mesh(logGeo, logMat);
      const x = (Math.random() - 0.5) * 44;
      const z = 4 + Math.random() * 44;
      const y = getRiverbedHeight(x, z, spot.id);
      log.position.set(x, y + r * 0.85, z);
      log.rotation.y = Math.random() * Math.PI;
      log.rotation.z = (Math.random() - 0.5) * 0.14;
      this.structureGroup.add(log);
    }

    // 4. GLSL vertex-swaying aquatic weed beds (Vallisneria / milfoil ribbons)
    const weedCount = Math.round(280 * spot.weedDensity);
    const bladeGeo = new THREE.PlaneGeometry(0.22, 1.85, 1, 5);
    bladeGeo.translate(0, 0.925, 0);

    const weedMat = new THREE.ShaderMaterial({
      uniforms: {
        uTime: this.weedUniforms.uTime,
        uCurrent: this.weedUniforms.uCurrent,
      },
      side: THREE.DoubleSide,
      vertexShader: /* glsl */ `
        uniform float uTime;
        uniform float uCurrent;
        varying float vHeight;
        varying vec3 vColor;
        void main() {
          vHeight = uv.y;
          vec3 pos = position;
          vec4 instCenter = instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0);
          float phase = instCenter.x * 0.7 + instCenter.z * 0.5;
          float sway = pow(uv.y, 1.5);
          pos.x += (uCurrent * 0.55 + sin(uTime * 1.9 + phase) * 0.24) * sway;
          pos.z += cos(uTime * 1.45 + phase * 1.3) * 0.14 * sway;
          vColor = mix(vec3(0.08, 0.19, 0.10), vec3(0.24, 0.44, 0.20), uv.y);
          gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(pos, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        varying float vHeight;
        varying vec3 vColor;
        void main() {
          gl_FragColor = vec4(vColor, 1.0);
        }
      `,
    });

    const weeds = new THREE.InstancedMesh(bladeGeo, weedMat, weedCount);
    let wi = 0;
    for (let c = 0; c < weedCount / 4; c++) {
      const cx = (Math.random() - 0.5) * 46;
      const cz = 3 + Math.random() * 44;
      const baseDepth = getRiverbedHeight(cx, cz, spot.id);
      if (baseDepth > -0.9 || baseDepth < -8.6) continue;
      for (let b = 0; b < 4 && wi < weedCount; b++) {
        const bx = cx + (Math.random() - 0.5) * 2.2;
        const bz = cz + (Math.random() - 0.5) * 2.2;
        const by = getRiverbedHeight(bx, bz, spot.id);
        const hScale = 0.72 + Math.random() * 1.45;
        dummy.position.set(bx, by - 0.05, bz);
        dummy.scale.set(0.85 + Math.random() * 0.55, hScale, 1);
        dummy.rotation.set(0, Math.random() * Math.PI, 0);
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
    this.cathedralGroup.position.set(
      this.currentSpot.cathedralOffsetX,
      1.6,
      this.currentSpot.cathedralOffsetZ
    );

    this.waterUniforms.uCurrentSpeed.value = this.currentSpot.currentSpeed;
    this.waterUniforms.uShallowColor.value.set(this.currentSpot.waterTintSurface);
    this.waterUniforms.uDeepColor.value.set(this.currentSpot.waterTintDeep);
    this.riverbedUniforms.uWaterTint.value.set(this.currentSpot.underwaterFogHex);
    this.weedUniforms.uCurrent.value = this.currentSpot.currentSpeed;

    this.underwaterFog.color.set(this.currentSpot.underwaterFogHex);
    this.underwaterFog.density = this.currentSpot.underwaterFogDensity;

    this.rebuildUnderwaterStructure();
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
    if (submerged) {
      this.scene.fog = this.underwaterFog;
      this.scene.background = this.underwaterFog.color;
      this.riverbedUniforms.uFogColor.value.copy(this.underwaterFog.color);
      this.riverbedUniforms.uFogDensity.value = this.underwaterFog.density * 1.15;
      this.riverbedUniforms.uUnderwaterMode.value = 1.0;
      this.godRaysGroup.visible = true;
      this.godRayUniforms.uOpacity.value = this.weatherSpec.godRayOpacity * blend;
      this.siltPoints.visible = true;
    } else {
      this.scene.fog = this.surfaceFog;
      this.scene.background = this.weatherSpec.skyHorizon;
      this.riverbedUniforms.uFogColor.value.copy(this.weatherSpec.fogColor);
      this.riverbedUniforms.uFogDensity.value = this.weatherSpec.fogDensity;
      this.riverbedUniforms.uUnderwaterMode.value = 0.0;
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
    this.splashTime += dt;

    this.skyUniforms.uTime.value = this.elapsedTime;
    this.waterUniforms.uTime.value = this.elapsedTime;
    this.waterUniforms.uSplashTime.value = this.splashTime;
    this.waterUniforms.uSplashAmp.value = this.splashAmp;
    this.riverbedUniforms.uTime.value = this.elapsedTime;
    this.weedUniforms.uTime.value = this.elapsedTime;
    this.godRayUniforms.uTime.value = this.elapsedTime;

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
        const nx = bp.getX(i) + this.bubbleVelocities[i * 3] * dt + Math.sin(this.elapsedTime * 5 + i) * 0.008;
        const ny = y + this.bubbleVelocities[i * 3 + 1] * dt;
        const nz = bp.getZ(i) + this.bubbleVelocities[i * 3 + 2] * dt;
        bp.setXYZ(i, nx, ny > 0.02 ? 10 : ny, nz);
        moved = true;
      }
    }
    if (moved) bp.needsUpdate = true;
  }

  public dispose(): void {
    if (this.envRenderTarget) this.envRenderTarget.dispose();
    this.pmrem.dispose();
  }
}
