import * as THREE from 'three';
import { LureId } from '../types';
import { LURES } from '../data/lures';
import { enableWaterOptics } from './WaterOptics';
import { createLureTexture } from '../utils/ProceduralTextures';

interface LoftStation {
  z: number;
  halfWidth: number;
  topY: number;
  bottomY: number;
  /** Superellipse flank exponent (1 = ellipse, <1 = flatter/faceted shad sides, >1 = fuller). */
  flankExp?: number;
  /** Subtle radial pinch inward to sculpt the operculum / gill groove crease. */
  gillPinch?: number;
}

interface SiltPuffParticle {
  sprite: THREE.Sprite;
  material: THREE.SpriteMaterial;
  velocity: THREE.Vector3;
  baseScale: number;
  maxScale: number;
  delay: number;
  life: number;
  rotSpeed: number;
  seedX: number;
  seedY: number;
  seedZ: number;
}

interface BubbleState {
  active: boolean;
  age: number;
  life: number;
  baseSize: number;
  wobblePhase: number;
  wobbleAmp: number;
}

const MAX_BUBBLES = 96;

/**
 * Macro showcase jewelry-grade 3D lure renderer with sculpted lofted bodies,
 * clearcoated holographic finishes, curved concave spinner blades, articulated
 * hardware/hooks, 4-segment undulating swimbait, 10-segment wriggling nightcrawler,
 * layered silt clouds, underwater micro-bubble cavitation trail, and a dynamic
 * catenary fluorocarbon fishing line connecting rod tip to each lure's line-tie eye.
 */
/** Relaxed curl of the worm, [pitch, yaw] per bone. */
const WORM_REST: readonly (readonly [number, number])[] = [
  [0, 0],
  [0, 0],
  [-0.04, 0.05],
  [-0.12, 0.1],
  [-0.16, 0.08],
  [-0.1, -0.06],
  [0.06, -0.16],
  [0.16, -0.18],
  [0.2, -0.08],
  [0.16, 0.1],
];

export class LureRenderer {
  public readonly group = new THREE.Group();
  public readonly lineMesh: THREE.Line | null = null;

  private readonly previewOnly: boolean;
  private readonly lureModels: Record<LureId, THREE.Group>;
  private readonly tiePoints: Record<LureId, THREE.Vector3>;
  private activeLureId: LureId = 'crankbait';

  // Crankbait articulated hooks
  private crankHooks: THREE.Group[] = [];
  private smallBlade!: THREE.Group;
  private softTails: { mesh: THREE.Object3D; phase: number; amp: number }[] = [];

  // Bucktail spinner animated assemblies
  private spinnerAssembly!: THREE.Group;
  private spinnerBladeMat!: THREE.MeshPhysicalMaterial;
  private bucktailSkirt!: THREE.Group;
  private bucktailTufts: { mesh: THREE.Object3D; baseRx: number; baseRy: number; phase: number; amp: number }[] = [];
  private bladeAngle = 0;

  // Jerkbait articulated hooks (3 treble hooks)
  private jerkHooks: THREE.Group[] = [];

  // 4-segment articulated swimbait chain
  private swimbaitSegments: THREE.Group[] = [];

  // Bottom crawler rig assemblies
  private wormSegments: THREE.Bone[] = [];
  private bottomSinkerPivot!: THREE.Group;
  private siltPuffs: SiltPuffParticle[] = [];
  private siltPuffAge = 99;

  // Shared micro-detail procedural textures (cached inside class instance)
  private readonly hammeredBumpTex: THREE.CanvasTexture;
  private readonly siltCloudTex: THREE.CanvasTexture;

  // Dynamic catenary fluorocarbon fishing line
  private linePositions: Float32Array;
  private readonly lineSegments = 24;

  // Surface fishing-line V-wake chevron mesh + rooster-tail spray pool
  private lineWakeTex!: THREE.CanvasTexture;
  private lineWakeMat!: THREE.MeshBasicMaterial;
  private lineWakeMesh!: THREE.Mesh;
  private lineSprayPoints!: THREE.Points;
  private lineSprayTex!: THREE.CanvasTexture;
  private readonly lineSprayCount = 36;
  private lineSprayVelocities = new Float32Array(36 * 3);
  private lineSprayAges = new Float32Array(36);
  private lineSprayLives = new Float32Array(36);
  private lineSprayCursor = 0;
  private lineSprayAccum = 0;
  private prevLineEntry = new THREE.Vector2();
  private hasPrevLineEntry = false;
  private smoothWakeDir = new THREE.Vector2(0, -1);
  private smoothWakeIntensity = 0;

  public lineWakeState = {
    active: false,
    x: 0,
    z: 0,
    dirX: 0,
    dirZ: -1,
    intensity: 0,
  };

  // Underwater micro-bubble cavitation trail (world space)
  private readonly bubblePoints: THREE.Points | null = null;
  private readonly bubblePositions = new Float32Array(MAX_BUBBLES * 3);
  private readonly bubbleSizes = new Float32Array(MAX_BUBBLES);
  private readonly bubbleAlphas = new Float32Array(MAX_BUBBLES);
  private readonly bubbleVelocities: THREE.Vector3[] = [];
  private readonly bubbleStates: BubbleState[] = [];
  private bubbleCursor = 0;
  private bubbleSpawnAccum = 0;
  private prevTwitchImpulse = 0;

  // Reusable math temporaries to avoid per-frame allocations
  private readonly tmpVecA = new THREE.Vector3();
  private readonly tmpVecB = new THREE.Vector3();
  private readonly tmpVecC = new THREE.Vector3();
  private readonly tmpPrevPt = new THREE.Vector3();

  constructor(scene: THREE.Scene, options?: { previewOnly?: boolean }) {
    this.previewOnly = Boolean(options?.previewOnly);
    this.hammeredBumpTex = this.createHammeredBumpTexture();
    this.siltCloudTex = this.createSiltCloudTexture();

    this.tiePoints = {
      crankbait: new THREE.Vector3(0, -0.026, 0.222),
      bucktail: new THREE.Vector3(0, 0, 0.276),
      jerkbait: new THREE.Vector3(0, -0.008, 0.238),
      swimbait: new THREE.Vector3(0, 0.065, 0.166),
      'bottom-rig': new THREE.Vector3(0, 0.024, 0.179),
      'marabou-jig': new THREE.Vector3(0, 0.056, 0.11),
      'inline-spinner': new THREE.Vector3(0, 0, 0.2),
    };

    this.lureModels = {
      crankbait: this.buildCrankbait(),
      bucktail: this.buildBucktail(),
      jerkbait: this.buildJerkbait(),
      swimbait: this.buildSwimbait(),
      'bottom-rig': this.buildBottomRig(),
      'marabou-jig': this.buildMarabouJig(),
      'inline-spinner': this.buildInlineSpinner(),
    };
    if (!this.previewOnly) this.scaleToTrueSize();

    (Object.entries(this.lureModels) as [LureId, THREE.Group][]).forEach(([id, model]) => {
      model.visible = id === this.activeLureId;
      this.group.add(model);
    });

    this.linePositions = new Float32Array((this.lineSegments + 1) * 3);
    scene.add(this.group);

    if (!this.previewOnly) {
      enableWaterOptics(this.group);
      // Layered multi-puff silt cloud plume for bottom-rig hops
      this.initSiltPuffs();

      // Dynamic catenary fluorocarbon fishing line
      const lineGeo = new THREE.BufferGeometry();
      lineGeo.setAttribute('position', new THREE.BufferAttribute(this.linePositions, 3));
      const lineMat = new THREE.LineBasicMaterial({
        color: '#eef8ff',
        transparent: true,
        opacity: 0.88,
      });
      this.lineMesh = new THREE.Line(lineGeo, lineMat);
      this.lineMesh.frustumCulled = false;
      scene.add(this.lineMesh);

      // Surface fishing-line V-wake chevron foam + rooster-tail spray
      this.initLineWake(scene);

      // Lightweight trailing underwater micro-bubble cavitation particle pool
      this.bubblePoints = this.initBubbleSystem();
      scene.add(this.bubblePoints);
    }
  }

  private initLineWake(scene: THREE.Scene): void {
    // 256×256 procedural V-wake chevron foam texture (apex at top center y=10, arms flaring down to bottom)
    const size = 256;
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d')!;
    ctx.clearRect(0, 0, size, size);

    const apexX = size * 0.5;
    const apexY = 10;

    // Soft outer diffused wake arms
    const drawArm = (side: number, spreadX: number, width: number, alpha: number) => {
      const grad = ctx.createLinearGradient(apexX, apexY, apexX + side * spreadX, size - 6);
      grad.addColorStop(0.0, `rgba(255, 255, 255, ${alpha})`);
      grad.addColorStop(0.18, `rgba(240, 250, 255, ${alpha * 0.88})`);
      grad.addColorStop(0.62, `rgba(222, 243, 252, ${alpha * 0.42})`);
      grad.addColorStop(1.0, 'rgba(210, 236, 248, 0.0)');
      ctx.strokeStyle = grad;
      ctx.lineWidth = width;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(apexX + side * 2, apexY + 2);
      ctx.quadraticCurveTo(apexX + side * spreadX * 0.46, size * 0.48, apexX + side * spreadX, size - 6);
      ctx.stroke();
    };

    drawArm(-1, 64, 6.0, 0.16);
    drawArm(1, 64, 6.0, 0.16);
    drawArm(-1, 58, 2.4, 0.58);
    drawArm(1, 58, 2.4, 0.58);
    // Subtle inner ripple
    drawArm(-1, 32, 1.8, 0.24);
    drawArm(1, 32, 1.8, 0.24);

    // Delicate glint where the thin line cuts the river surface
    const apexGrad = ctx.createRadialGradient(apexX, apexY + 2, 0, apexX, apexY + 2, 10);
    apexGrad.addColorStop(0, 'rgba(255, 255, 255, 0.62)');
    apexGrad.addColorStop(0.45, 'rgba(235, 249, 255, 0.28)');
    apexGrad.addColorStop(1, 'rgba(220, 242, 252, 0)');
    ctx.fillStyle = apexGrad;
    ctx.fillRect(apexX - 12, 0, 24, 24);

    // Fine subtle stipple along the narrow V-arms
    for (let i = 0; i < 28; i++) {
      const t = Math.random();
      const side = Math.random() > 0.5 ? 1 : -1;
      const sx = apexX + side * (t * 58 + (Math.random() - 0.5) * 6);
      const sy = apexY + t * (size - 20) + (Math.random() - 0.5) * 6;
      const r = 0.8 + Math.random() * 1.1;
      ctx.fillStyle = `rgba(255, 255, 255, ${(1 - t) * 0.22})`;
      ctx.beginPath();
      ctx.arc(sx, sy, r, 0, Math.PI * 2);
      ctx.fill();
    }

    this.lineWakeTex = new THREE.CanvasTexture(canvas);
    this.lineWakeTex.colorSpace = THREE.SRGBColorSpace;
    this.lineWakeTex.needsUpdate = true;

    const wakeGeo = new THREE.PlaneGeometry(0.68, 1.45);
    wakeGeo.rotateX(-Math.PI / 2);
    // Shift so canvas top (apex) sits at local (0, 0, 0) and wake trails along +Z
    wakeGeo.translate(0, 0, 0.725);

    this.lineWakeMat = new THREE.MeshBasicMaterial({
      map: this.lineWakeTex,
      color: '#f2fbff',
      transparent: true,
      opacity: 0,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
      side: THREE.DoubleSide,
    });
    this.lineWakeMesh = new THREE.Mesh(wakeGeo, this.lineWakeMat);
    this.lineWakeMesh.position.y = 0.05;
    this.lineWakeMesh.visible = false;
    this.lineWakeMesh.renderOrder = 8;
    scene.add(this.lineWakeMesh);

    // 36-particle micro rooster-tail spray at line-entry apex (fast slicing runs only)
    const sSize = 32;
    const sCanvas = document.createElement('canvas');
    sCanvas.width = sSize;
    sCanvas.height = sSize;
    const sCtx = sCanvas.getContext('2d')!;
    const sGrad = sCtx.createRadialGradient(16, 16, 0, 16, 16, 16);
    sGrad.addColorStop(0, 'rgba(255, 255, 255, 0.96)');
    sGrad.addColorStop(0.5, 'rgba(232, 248, 255, 0.55)');
    sGrad.addColorStop(1, 'rgba(220, 242, 252, 0)');
    sCtx.fillStyle = sGrad;
    sCtx.fillRect(0, 0, sSize, sSize);
    this.lineSprayTex = new THREE.CanvasTexture(sCanvas);
    this.lineSprayTex.needsUpdate = true;

    const sPos = new Float32Array(this.lineSprayCount * 3);
    for (let i = 0; i < this.lineSprayCount; i++) {
      sPos[i * 3 + 1] = -20;
      this.lineSprayAges[i] = 99;
      this.lineSprayLives[i] = 0.35;
    }
    const sGeo = new THREE.BufferGeometry();
    sGeo.setAttribute('position', new THREE.BufferAttribute(sPos, 3));
    const sMat = new THREE.PointsMaterial({
      color: '#f4fbff',
      map: this.lineSprayTex,
      size: 0.055,
      alphaTest: 0.04,
      transparent: true,
      opacity: 0.58,
      depthWrite: false,
    });
    this.lineSprayPoints = new THREE.Points(sGeo, sMat);
    this.lineSprayPoints.frustumCulled = false;
    this.lineSprayPoints.renderOrder = 10;
    scene.add(this.lineSprayPoints);
  }

  // ---------------------------------------------------------------------------
  // Micro-detail Procedural Textures (self-contained inside LureRenderer)
  // ---------------------------------------------------------------------------

  private createHammeredBumpTexture(): THREE.CanvasTexture {
    const size = 256;
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d')!;
    ctx.fillStyle = '#808080';
    ctx.fillRect(0, 0, size, size);

    // Deterministic hammered dimple pattern matching stamped silver willow blades
    let seed = 88421;
    const rand = (): number => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return seed / 4294967296;
    };

    for (let i = 0; i < 190; i++) {
      const cx = rand() * size;
      const cy = rand() * size;
      const r = 7 + rand() * 11;
      const g = ctx.createRadialGradient(cx - r * 0.15, cy - r * 0.15, 0.5, cx, cy, r);
      g.addColorStop(0.0, 'rgba(20, 20, 20, 0.85)');
      g.addColorStop(0.68, 'rgba(110, 110, 110, 0.45)');
      g.addColorStop(0.9, 'rgba(245, 245, 245, 0.75)');
      g.addColorStop(1.0, 'rgba(128, 128, 128, 0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.fill();
    }

    const tex = new THREE.CanvasTexture(canvas);
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(1.2, 2.0);
    tex.needsUpdate = true;
    return tex;
  }

  private createHolographicIrisTexture(baseHex: string, rimHex: string): THREE.CanvasTexture {
    const size = 128;
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d')!;
    const cx = size / 2;
    const cy = size / 2;

    const grad = ctx.createRadialGradient(cx, cy, size * 0.18, cx, cy, size * 0.5);
    grad.addColorStop(0.0, '#0a0b0e');
    grad.addColorStop(0.46, '#0a0b0e');
    grad.addColorStop(0.50, baseHex);
    grad.addColorStop(0.76, rimHex);
    grad.addColorStop(0.90, '#2a2419');
    grad.addColorStop(1.0, '#09090b');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, size, size);

    // Subtle radial foil starburst streaks for holographic shimmer
    ctx.save();
    ctx.translate(cx, cy);
    for (let i = 0; i < 36; i++) {
      ctx.rotate((Math.PI * 2) / 36);
      ctx.fillStyle = i % 2 === 0 ? 'rgba(255,255,255,0.28)' : 'rgba(255,220,140,0.14)';
      ctx.beginPath();
      ctx.moveTo(32, -1.5);
      ctx.lineTo(54, -0.5);
      ctx.lineTo(54, 1.5);
      ctx.lineTo(32, 1.5);
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();

    // Faint specular catch-light etched into iris ring
    ctx.fillStyle = 'rgba(255, 255, 255, 0.55)';
    ctx.beginPath();
    ctx.ellipse(cx - 14, cy - 16, 10, 5, -0.65, 0, Math.PI * 2);
    ctx.fill();

    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.needsUpdate = true;
    return tex;
  }

  private createSiltCloudTexture(): THREE.CanvasTexture {
    const size = 128;
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d')!;
    const cx = size / 2;
    const cy = size / 2;

    const grad = ctx.createRadialGradient(cx, cy, 4, cx, cy, size * 0.48);
    grad.addColorStop(0.0, 'rgba(255,255,255,0.92)');
    grad.addColorStop(0.45, 'rgba(240,235,220,0.52)');
    grad.addColorStop(0.8, 'rgba(210,200,180,0.16)');
    grad.addColorStop(1.0, 'rgba(200,190,170,0.0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, size, size);

    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.needsUpdate = true;
    return tex;
  }

  // ---------------------------------------------------------------------------
  // Shared Sculpting & Precision Tackle Hardware Helpers
  // ---------------------------------------------------------------------------

  /**
   * Builds a sealed lofted fish-body BufferGeometry oriented nose (+Z) -> tail (-Z),
   * with independent dorsal/belly contours, laterally flattened flanks, optional gill
   * groove crease, and seamless continuous UVs matching ProceduralTextures.createLureTexture().
   */
  private createLoftedBodyGeometry(stations: LoftStation[], radialSegments = 32): THREE.BufferGeometry {
    const numStations = stations.length;
    const cols = radialSegments + 1;
    const positions: number[] = [];
    const uvs: number[] = [];
    const indices: number[] = [];

    const zStart = stations[0].z;
    const zEnd = stations[numStations - 1].z;
    const totalLen = Math.max(0.0001, zStart - zEnd);

    for (let i = 0; i < numStations; i++) {
      const s = stations[i];
      const u = THREE.MathUtils.clamp((zStart - s.z) / totalLen, 0, 1);
      const midY = (s.topY + s.bottomY) * 0.5;
      const halfY = Math.max(0.0005, (s.topY - s.bottomY) * 0.5);
      const hw = Math.max(0.0005, s.halfWidth);
      const exp = s.flankExp ?? 0.92;
      const pinch = s.gillPinch ?? 0;

      for (let j = 0; j <= radialSegments; j++) {
        const theta = (j / radialSegments) * Math.PI * 2;
        const sinT = Math.sin(theta);
        const cosT = Math.cos(theta);

        // Superellipse shaping gives sleek flat sides & crisp dorsal/belly tapers
        const sx = Math.sign(sinT) * Math.pow(Math.abs(sinT), exp);
        const sy = Math.sign(cosT) * Math.pow(Math.abs(cosT), exp * 0.94 + 0.06);

        // Subtle operculum gill groove crease concentrated along the cheek flanks
        const flankMask = Math.pow(Math.abs(sinT), 1.6);
        const pinchScale = 1 - pinch * flankMask;

        const x = hw * sx * pinchScale;
        const y = midY + halfY * sy * (1 - pinch * 0.14 * flankMask);
        const z = s.z - pinch * 0.006 * flankMask * Math.max(0, cosT + 0.35);

        positions.push(x, y, z);

        // Symmetric v = 1 at dorsal (+Y, theta=0/2PI), v = 0 at belly (-Y, theta=PI)
        const angleFromTop = theta <= Math.PI ? theta : Math.PI * 2 - theta;
        const v = 1 - angleFromTop / Math.PI;
        uvs.push(u, v);
      }
    }

    // Quad strip faces with verified outward CCW winding
    for (let i = 0; i < numStations - 1; i++) {
      for (let j = 0; j < radialSegments; j++) {
        const a = i * cols + j;
        const d = a + 1;
        const b = a + cols;
        const c = b + 1;
        indices.push(a, d, c);
        indices.push(a, c, b);
      }
    }

    // Seal nose (+Z) cap
    const s0 = stations[0];
    const noseCenterIdx = positions.length / 3;
    positions.push(0, (s0.topY + s0.bottomY) * 0.5, s0.z + 0.002);
    uvs.push(0, 0.5);
    for (let j = 0; j < radialSegments; j++) {
      indices.push(noseCenterIdx, j + 1, j);
    }

    // Seal tail (-Z) cap
    const sLast = stations[numStations - 1];
    const tailBase = (numStations - 1) * cols;
    const tailCenterIdx = positions.length / 3;
    positions.push(0, (sLast.topY + sLast.bottomY) * 0.5, sLast.z - 0.002);
    uvs.push(1, 0.5);
    for (let j = 0; j < radialSegments; j++) {
      indices.push(tailCenterIdx, tailBase + j, tailBase + j + 1);
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    geo.setIndex(indices);
    geo.computeVertexNormals();
    return geo;
  }

  /**
   * Curved, cupped hydrodynamic diving bill with real polycarbonate thickness
   * and a molded center keel rib underneath.
   */
  private createCurvedBill(options: {
    rootY: number;
    rootZ: number;
    tipY: number;
    tipZ: number;
    rootHalfW: number;
    maxHalfW: number;
    thickness: number;
    cupDepth: number;
    keelDepth: number;
    mat: THREE.Material;
  }): THREE.Group {
    const billGroup = new THREE.Group();
    const { rootY, rootZ, tipY, tipZ, rootHalfW, maxHalfW, thickness, cupDepth, keelDepth, mat } = options;

    const uSteps = 12; // root -> tip
    const vSteps = 12; // left -> right
    const topPos: number[] = [];
    const botPos: number[] = [];
    const cols = vSteps + 1;

    const dx = tipZ - rootZ;
    const dy = tipY - rootY;
    const len = Math.hypot(dx, dy);
    // Upward normal perpendicular to the sloped bill plane
    const nY = dx / len;
    const nZ = -dy / len;

    for (let iu = 0; iu <= uSteps; iu++) {
      const u = iu / uSteps;
      // Smooth rounded teardrop paddle planform
      const widthCurve =
        u < 0.72
          ? THREE.MathUtils.lerp(rootHalfW, maxHalfW, Math.sin((u / 0.72) * Math.PI * 0.5))
          : maxHalfW * Math.sqrt(Math.max(0.04, 1 - Math.pow((u - 0.72) / 0.28, 2)));

      const baseZ = THREE.MathUtils.lerp(rootZ, tipZ, u);
      const baseY = THREE.MathUtils.lerp(rootY, tipY, u);
      // Slight longitudinal spoon scoop curve
      const spoon = Math.sin(u * Math.PI) * cupDepth * 0.65;
      const edgeTaper = 1 - Math.pow(u, 3) * 0.28;

      for (let iv = 0; iv <= vSteps; iv++) {
        const t = (iv / vSteps) * 2 - 1; // -1 .. +1
        const x = t * widthCurve;
        // Concave cup curves edges slightly upward (+normal) relative to center
        const cup = t * t * cupDepth * (0.35 + 0.65 * Math.sin(u * Math.PI * 0.85)) - spoon;
        const rimThin = 1 - Math.pow(Math.abs(t), 4) * 0.25;
        const halfT = thickness * 0.5 * edgeTaper * rimThin;

        const cy = baseY + nY * cup;
        const cz = baseZ + nZ * cup;

        topPos.push(x, cy + nY * halfT, cz + nZ * halfT);
        botPos.push(x, cy - nY * halfT, cz - nZ * halfT);
      }
    }

    const totalVertsPerSide = (uSteps + 1) * cols;
    const positions = new Float32Array((totalVertsPerSide * 2) * 3);
    positions.set(topPos, 0);
    positions.set(botPos, totalVertsPerSide * 3);

    const indices: number[] = [];
    // Top face
    for (let iu = 0; iu < uSteps; iu++) {
      for (let iv = 0; iv < vSteps; iv++) {
        const a = iu * cols + iv;
        const b = a + 1;
        const c = a + cols;
        const d = c + 1;
        indices.push(a, c, b);
        indices.push(b, c, d);
      }
    }
    // Bottom face (reversed winding)
    for (let iu = 0; iu < uSteps; iu++) {
      for (let iv = 0; iv < vSteps; iv++) {
        const a = totalVertsPerSide + iu * cols + iv;
        const b = a + 1;
        const c = a + cols;
        const d = c + 1;
        indices.push(a, b, c);
        indices.push(b, d, c);
      }
    }
    // Side rims (left, right, tip, root)
    for (let iu = 0; iu < uSteps; iu++) {
      // Left edge (iv = 0)
      const tl0 = iu * cols;
      const tl1 = (iu + 1) * cols;
      const bl0 = totalVertsPerSide + tl0;
      const bl1 = totalVertsPerSide + tl1;
      indices.push(tl0, bl0, tl1);
      indices.push(tl1, bl0, bl1);

      // Right edge (iv = vSteps)
      const tr0 = iu * cols + vSteps;
      const tr1 = (iu + 1) * cols + vSteps;
      const br0 = totalVertsPerSide + tr0;
      const br1 = totalVertsPerSide + tr1;
      indices.push(tr0, tr1, br0);
      indices.push(tr1, br1, br0);
    }
    // Tip & root caps
    for (let iv = 0; iv < vSteps; iv++) {
      // Tip (iu = uSteps)
      const tt0 = uSteps * cols + iv;
      const tt1 = tt0 + 1;
      const bt0 = totalVertsPerSide + tt0;
      const bt1 = bt0 + 1;
      indices.push(tt0, bt0, tt1);
      indices.push(tt1, bt0, bt1);

      // Root (iu = 0)
      const tr0 = iv;
      const tr1 = iv + 1;
      const br0 = totalVertsPerSide + tr0;
      const br1 = totalVertsPerSide + tr1;
      indices.push(tr0, tr1, br0);
      indices.push(tr1, br1, br0);
    }

    const billGeo = new THREE.BufferGeometry();
    billGeo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    billGeo.setIndex(indices);
    billGeo.computeVertexNormals();
    const billMesh = new THREE.Mesh(billGeo, mat);
    billGroup.add(billMesh);

    // Molded center keel rib running underneath the diving bill
    const keelPts: THREE.Vector3[] = [];
    for (let i = 0; i <= 8; i++) {
      const u = (i / 8) * 0.88;
      const ky = THREE.MathUtils.lerp(rootY, tipY, u);
      const kz = THREE.MathUtils.lerp(rootZ, tipZ, u);
      const spoon = Math.sin(u * Math.PI) * cupDepth * 0.65;
      const depth = keelDepth * (1 - u * 0.68);
      keelPts.push(new THREE.Vector3(0, ky - nY * (spoon + thickness * 0.45 + depth * 0.5), kz - nZ * (spoon + thickness * 0.45 + depth * 0.5)));
    }
    const keelGeo = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(keelPts), 14, keelDepth * 0.46, 6, false);
    const keelMesh = new THREE.Mesh(keelGeo, mat);
    keelMesh.scale.set(0.62, 1.0, 1.0);
    billGroup.add(keelMesh);

    return billGroup;
  }

  /**
   * Double-coiled machined stainless steel split ring.
   */
  private createSplitRing(radius: number, wireRadius: number, mat: THREE.Material): THREE.Group {
    const g = new THREE.Group();
    const r1 = new THREE.Mesh(new THREE.TorusGeometry(radius, wireRadius, 8, 20), mat);
    r1.position.x = -wireRadius * 0.48;
    r1.rotation.y = Math.PI / 2;
    g.add(r1);
    const r2 = new THREE.Mesh(new THREE.TorusGeometry(radius * 0.99, wireRadius * 0.95, 8, 20, Math.PI * 1.88), mat);
    r2.position.x = wireRadius * 0.48;
    r2.rotation.y = Math.PI / 2;
    r2.rotation.z = 0.25;
    g.add(r2);
    return g;
  }

  /**
   * Embedded stainless steel wire eye-loop hanger.
   */
  private createWireLoop(radius: number, wireRadius: number, mat: THREE.Material): THREE.Mesh {
    const loop = new THREE.Mesh(new THREE.TorusGeometry(radius, wireRadius, 8, 16), mat);
    loop.rotation.y = Math.PI / 2;
    return loop;
  }

  /**
   * Hyper-detailed forged articulated treble hook pivoted at its top eye ring (0,0,0),
   * complete with brazed collar, 3 CatmullRomCurve3 J-bends, razor needle tips, and micro-barbs.
   */
  private createTrebleHook(scale = 1, mat?: THREE.Material): THREE.Group {
    const g = new THREE.Group();
    const steel =
      mat ??
      new THREE.MeshPhysicalMaterial({
        color: '#dde5ec',
        metalness: 0.97,
        roughness: 0.13,
        clearcoat: 0.5,
      });

    // Top eye ring (pivot origin)
    const eye = new THREE.Mesh(new THREE.TorusGeometry(0.011, 0.0026, 7, 14), steel);
    eye.rotation.y = Math.PI / 2;
    g.add(eye);

    // Tapered forged shank
    const shank = new THREE.Mesh(new THREE.CylinderGeometry(0.0034, 0.0046, 0.068, 8), steel);
    shank.position.y = -0.042;
    g.add(shank);

    // Tiny brazed junction collar where the 3 bends flare out
    const collar = new THREE.Mesh(new THREE.SphereGeometry(0.0056, 8, 8), steel);
    collar.scale.set(1, 1.35, 1);
    collar.position.y = -0.072;
    g.add(collar);

    // 3 forged curved J-bends with needle points & inward micro-barbs
    const bendCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0, -0.068, 0),
      new THREE.Vector3(0.004, -0.088, 0),
      new THREE.Vector3(0.016, -0.098, 0),
      new THREE.Vector3(0.030, -0.092, 0),
      new THREE.Vector3(0.033, -0.075, 0),
      new THREE.Vector3(0.029, -0.056, 0),
    ]);
    const bendGeo = new THREE.TubeGeometry(bendCurve, 14, 0.0031, 7, false);
    const pointGeo = new THREE.ConeGeometry(0.0032, 0.014, 6);
    const barbGeo = new THREE.ConeGeometry(0.0018, 0.0085, 5);

    for (let i = 0; i < 3; i++) {
      const arm = new THREE.Group();
      arm.rotation.y = (i * Math.PI * 2) / 3 + Math.PI / 6;

      const bend = new THREE.Mesh(bendGeo, steel);
      arm.add(bend);

      // Needle-sharp hook point aimed upward/slightly inward
      const tip = new THREE.Mesh(pointGeo, steel);
      tip.position.set(0.0282, -0.050, 0);
      tip.rotation.z = 0.22;
      arm.add(tip);

      // Subtle inward-facing micro-barb right below point
      const barb = new THREE.Mesh(barbGeo, steel);
      barb.position.set(0.0258, -0.062, 0);
      barb.rotation.z = Math.PI - 0.62;
      arm.add(barb);

      g.add(arm);
    }

    g.scale.setScalar(scale);
    return g;
  }

  /**
   * Recessed 3D holographic layered lure eyes (dark bezel + starburst iris disc + domed clear lens).
   */
  private add3DEyes(
    parent: THREE.Group,
    x: number,
    y: number,
    z: number,
    r: number,
    irisTex: THREE.CanvasTexture,
    yawAngle = 0.24
  ): void {
    const socketMat = new THREE.MeshStandardMaterial({
      color: '#11161c',
      roughness: 0.45,
      metalness: 0.35,
    });
    // One epoxy-domed cap with the foil printed under a glossy clearcoat
    const domeMat = new THREE.MeshPhysicalMaterial({
      map: irisTex,
      metalness: 0.25,
      roughness: 0.3,
      clearcoat: 1.0,
      clearcoatRoughness: 0.03,
    });
    const capR = r * 1.12;
    const capAngle = Math.asin(r / capR);
    const domeGeo = new THREE.SphereGeometry(capR, 28, 10, 0, Math.PI * 2, 0, capAngle);
    domeGeo.rotateX(Math.PI / 2);
    domeGeo.translate(0, 0, -capR * Math.cos(capAngle));
    const dp = domeGeo.getAttribute('position') as THREE.BufferAttribute;
    const duv = domeGeo.getAttribute('uv') as THREE.BufferAttribute;
    for (let i = 0; i < dp.count; i++) {
      duv.setXY(i, 0.5 + (dp.getX(i) / r) * 0.5, 0.5 + (dp.getY(i) / r) * 0.5);
    }

    for (const side of [-1, 1]) {
      const eyeGroup = new THREE.Group();
      eyeGroup.position.set(x * side, y, z);
      // Orient eye normal outward (+Z of eyeGroup points away from head flank)
      eyeGroup.rotation.y = side * (Math.PI * 0.5 - yawAngle);

      // Recessed dark bezel socket
      const bezel = new THREE.Mesh(new THREE.TorusGeometry(r * 1.02, r * 0.14, 8, 20), socketMat);
      bezel.position.z = -r * 0.06;
      eyeGroup.add(bezel);

      const dome = new THREE.Mesh(domeGeo, domeMat);
      dome.scale.z = 0.7;
      eyeGroup.add(dome);

      parent.add(eyeGroup);
    }
  }

  /**
   * Curved concave stamped willow spinner blade with tapered lance tip and pinhole root.
   */
  private createWillowBladeGeometry(length: number, maxWidth: number, cupDepth: number): THREE.BufferGeometry {
    const uSteps = 18; // root -> tip
    const vSteps = 10; // left -> right
    const positions: number[] = [];
    const uvs: number[] = [];
    const indices: number[] = [];
    const cols = vSteps + 1;

    for (let iu = 0; iu <= uSteps; iu++) {
      const u = iu / uSteps;
      // Sleek elongated willow silhouette (rounded base, wider lower-mid belly, sharp lance tip)
      const widthEnv = Math.sin(Math.pow(u, 0.72) * Math.PI) * (0.98 + 0.12 * (1 - u));
      const halfW = maxWidth * 0.5 * Math.max(0.02, widthEnv);
      const z = -u * length;
      // Longitudinal dish curvature (spoon profile)
      const longCup = Math.sin(u * Math.PI) * cupDepth * 0.95;

      for (let iv = 0; iv <= vSteps; iv++) {
        const v = iv / vSteps;
        const t = v * 2 - 1; // -1 .. +1
        const x = t * halfW;
        // Concave transverse spoon cup curving inward toward shaft axis
        const transCup = (1 - t * t) * cupDepth * widthEnv;
        const y = longCup + transCup * 0.85;

        positions.push(x, y, z);
        uvs.push(v, u);
      }
    }

    for (let iu = 0; iu < uSteps; iu++) {
      for (let iv = 0; iv < vSteps; iv++) {
        const a = iu * cols + iv;
        const b = a + 1;
        const c = a + cols;
        const d = c + 1;
        indices.push(a, c, b);
        indices.push(b, c, d);
      }
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    geo.setIndex(indices);
    geo.computeVertexNormals();
    return geo;
  }

  /**
   * Sculpted curved tapered tuft for realistic layered bucktail hair & flashabou strands.
   */
  private createBucktailTuftGeometry(length: number, width: number, curveDrop: number, twist: number): THREE.BufferGeometry {
    const segs = 7;
    const positions: number[] = [];
    const indices: number[] = [];

    for (let i = 0; i <= segs; i++) {
      const u = i / segs;
      const z = -u * length;
      const arch = Math.sin(u * Math.PI * 0.85) * curveDrop;
      const halfW = width * 0.5 * Math.sin(Math.pow(u, 0.45) * Math.PI * 0.95 + 0.08) * (1 - u * 0.82);
      const ang = u * twist;
      const cx = Math.cos(ang);
      const sx = Math.sin(ang);

      positions.push(-halfW * cx, arch - halfW * sx, z);
      positions.push(halfW * cx, arch + halfW * sx, z);
    }

    for (let i = 0; i < segs; i++) {
      const a = i * 2;
      indices.push(a, a + 2, a + 1);
      indices.push(a + 1, a + 2, a + 3);
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geo.setIndex(indices);
    geo.computeVertexNormals();
    return geo;
  }

  /**
   * A clump of separate fine hairs in one mesh, running back along -Z. Hairs taper, fan out,
   * and vary in length and shade, so layered clumps read as real hair instead of flat strips.
   */
  private createHairClump(o: {
    length: number;
    count: number;
    spread: number;
    arch: number;
    width?: number;
    wave?: number;
    seed?: number;
  }): THREE.BufferGeometry {
    const segs = 6;
    const width = o.width ?? 0.0036;
    let seed = (o.seed ?? 1) * 7919;
    const rand = (): number => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return seed / 4294967296;
    };
    const pos: number[] = [];
    const nor: number[] = [];
    const col: number[] = [];
    const idx: number[] = [];
    for (let s = 0; s < o.count; s++) {
      const len = o.length * (0.68 + rand() * 0.34);
      const dx = (rand() - 0.5) * 2 * o.spread;
      const dy = (rand() - 0.5) * 2 * o.spread;
      const rootX = (rand() - 0.5) * 0.014;
      const rootY = (rand() - 0.5) * 0.008;
      const roll = rand() * Math.PI;
      const phase = rand() * Math.PI * 2;
      const shade = 0.78 + rand() * 0.22;
      const n = new THREE.Vector3((rand() - 0.5) * 1.6, 1, (rand() - 0.5) * 0.7).normalize();
      const base = pos.length / 3;
      for (let i = 0; i <= segs; i++) {
        const u = i / segs;
        const wave = Math.sin(u * 5 + phase) * (o.wave ?? 0.003) * u;
        const x = rootX + dx * u * u + wave;
        const y = rootY + dy * u * u + Math.sin(u * Math.PI * 0.85) * o.arch + wave * 0.6;
        const hw = width * 0.5 * (1 - 0.88 * u * u);
        for (const side of [-1, 1]) {
          pos.push(x + Math.cos(roll) * hw * side, y + Math.sin(roll) * hw * side, -u * len);
          nor.push(n.x, n.y, n.z);
          // Darker in the packed roots, brighter toward the tips
          const c = shade * (0.62 + 0.38 * Math.min(1, u * 1.8));
          col.push(c, c, c);
        }
        if (i < segs) {
          const a = base + i * 2;
          // Both windings, for single-sided materials: the back must keep the same soft normal
          idx.push(a, a + 2, a + 1, a + 1, a + 2, a + 3);
          idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
        }
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
    geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    geo.setIndex(idx);
    return geo;
  }

  // ---------------------------------------------------------------------------
  // 1. Deep-Diver Crankbait (Chartreuse Perch)
  // ---------------------------------------------------------------------------

  private buildCrankbait(): THREE.Group {
    const g = new THREE.Group();
    const tex = createLureTexture('crankbait');
    const bodyMat = new THREE.MeshPhysicalMaterial({
      map: tex,
      metalness: 0.30,
      roughness: 0.14,
      clearcoat: 1.0,
      clearcoatRoughness: 0.06,
      iridescence: 0.32,
      iridescenceIOR: 1.42,
      reflectivity: 1.0,
    });
    const steelMat = new THREE.MeshPhysicalMaterial({
      color: '#dce4ec',
      metalness: 0.96,
      roughness: 0.13,
      clearcoat: 0.5,
    });

    // Sculpted lofted teardrop perch body with hunched shoulders & gill groove crease
    const bodyStations: LoftStation[] = [
      { z: 0.168, halfWidth: 0.008, topY: 0.006, bottomY: -0.018, flankExp: 0.9 },
      { z: 0.156, halfWidth: 0.024, topY: 0.026, bottomY: -0.032, flankExp: 0.88 },
      { z: 0.138, halfWidth: 0.036, topY: 0.044, bottomY: -0.045, flankExp: 0.86 },
      { z: 0.115, halfWidth: 0.045, topY: 0.060, bottomY: -0.056, flankExp: 0.84 },
      { z: 0.092, halfWidth: 0.051, topY: 0.072, bottomY: -0.065, flankExp: 0.82, gillPinch: 0.085 },
      { z: 0.082, halfWidth: 0.052, topY: 0.077, bottomY: -0.068, flankExp: 0.81, gillPinch: 0.115 },
      { z: 0.068, halfWidth: 0.054, topY: 0.083, bottomY: -0.072, flankExp: 0.80, gillPinch: 0.025 },
      { z: 0.040, halfWidth: 0.054, topY: 0.087, bottomY: -0.074, flankExp: 0.78 },
      { z: 0.008, halfWidth: 0.050, topY: 0.082, bottomY: -0.070, flankExp: 0.78 },
      { z: -0.028, halfWidth: 0.043, topY: 0.071, bottomY: -0.060, flankExp: 0.80 },
      { z: -0.066, halfWidth: 0.035, topY: 0.056, bottomY: -0.046, flankExp: 0.82 },
      { z: -0.104, halfWidth: 0.026, topY: 0.040, bottomY: -0.032, flankExp: 0.85 },
      { z: -0.138, halfWidth: 0.018, topY: 0.026, bottomY: -0.020, flankExp: 0.88 },
      { z: -0.162, halfWidth: 0.012, topY: 0.016, bottomY: -0.012, flankExp: 0.90 },
      { z: -0.178, halfWidth: 0.006, topY: 0.010, bottomY: -0.007, flankExp: 0.92 },
    ];
    const body = new THREE.Mesh(this.createLoftedBodyGeometry(bodyStations, 34), bodyMat);
    g.add(body);

    // Subtle crisp dark-olive gill contour accent ridge hugging the operculum crease
    const gillMat = new THREE.MeshPhysicalMaterial({
      color: '#2e4414',
      metalness: 0.35,
      roughness: 0.22,
      clearcoat: 1.0,
    });
    for (const side of [-1, 1]) {
      const gillCurve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(side * 0.041, 0.052, 0.095),
        new THREE.Vector3(side * 0.049, 0.018, 0.079),
        new THREE.Vector3(side * 0.046, -0.022, 0.083),
        new THREE.Vector3(side * 0.033, -0.052, 0.099),
      ]);
      const gillRidge = new THREE.Mesh(new THREE.TubeGeometry(gillCurve, 12, 0.0022, 6, false), gillMat);
      g.add(gillRidge);
    }

    // Recessed 3D holographic layered gold perch eyes
    const irisTex = this.createHolographicIrisTexture('#f59f00', '#ffe066');
    this.add3DEyes(g, 0.038, 0.023, 0.125, 0.0205, irisTex, 0.32);

    // Subtle inlaid brass belly ballast dot (signature jewelry craftsmanship touch)
    const ballastDot = new THREE.Mesh(
      new THREE.CylinderGeometry(0.011, 0.011, 0.006, 16),
      new THREE.MeshStandardMaterial({ color: '#d4a33a', metalness: 0.92, roughness: 0.18 })
    );
    ballastDot.position.set(0, -0.072, 0.056);
    g.add(ballastDot);

    // Cupped curved translucent deep-diving bill with molded center keel rib
    const lipMat = new THREE.MeshPhysicalMaterial({
      color: '#e6f5ff',
      transparent: true,
      opacity: 0.46,
      roughness: 0.05,
      metalness: 0.05,
      clearcoat: 1.0,
      clearcoatRoughness: 0.03,
      ior: 1.54,
      reflectivity: 1.0,
      depthWrite: false,
    });
    const bill = this.createCurvedBill({
      rootY: -0.022,
      rootZ: 0.142,
      tipY: -0.118,
      tipZ: 0.348,
      rootHalfW: 0.034,
      maxHalfW: 0.054,
      thickness: 0.011,
      cupDepth: 0.012,
      keelDepth: 0.011,
      mat: lipMat,
    });
    g.add(bill);

    // Embedded stainless steel line-tie wire & twisted loop exiting bill top
    const wireStem = new THREE.Mesh(new THREE.CylinderGeometry(0.0028, 0.0028, 0.075, 8), steelMat);
    wireStem.position.set(0, -0.031, 0.172);
    wireStem.rotation.x = Math.PI * 0.5 + 0.42;
    g.add(wireStem);

    const tieLoop = this.createWireLoop(0.012, 0.0028, steelMat);
    tieLoop.position.set(0, -0.032, 0.214);
    tieLoop.rotation.x = -0.35;
    g.add(tieLoop);

    // Belly hanger wire loop + stainless split ring + articulated treble hook #1
    const bellyLoop = this.createWireLoop(0.010, 0.0025, steelMat);
    bellyLoop.position.set(0, -0.073, 0.004);
    g.add(bellyLoop);

    const bellyRing = this.createSplitRing(0.012, 0.0022, steelMat);
    bellyRing.position.set(0, -0.086, 0.004);
    bellyRing.rotation.z = 0.08;
    g.add(bellyRing);

    const h1 = this.createTrebleHook(1.06, steelMat);
    h1.position.set(0, -0.095, 0.004);
    g.add(h1);

    // Tail hanger wire loop + stainless split ring + articulated treble hook #2
    const tailLoop = this.createWireLoop(0.010, 0.0025, steelMat);
    tailLoop.position.set(0, 0.001, -0.180);
    g.add(tailLoop);

    const tailRing = this.createSplitRing(0.012, 0.0022, steelMat);
    tailRing.position.set(0, -0.004, -0.194);
    tailRing.rotation.x = Math.PI * 0.42;
    g.add(tailRing);

    const h2 = this.createTrebleHook(1.0, steelMat);
    h2.position.set(0, -0.011, -0.200);
    h2.rotation.x = -0.22;
    g.add(h2);

    this.crankHooks = [h1, h2];
    g.scale.setScalar(0.9);
    return g;
  }

  // ---------------------------------------------------------------------------
  // 2. Wolastoq Bucktail Spinner (White & Silver Willow)
  // ---------------------------------------------------------------------------

  private buildBucktail(): THREE.Group {
    const g = new THREE.Group();

    const stainlessMat = new THREE.MeshPhysicalMaterial({
      color: '#e5ecf2',
      metalness: 0.98,
      roughness: 0.11,
      clearcoat: 0.6,
    });
    const brassMat = new THREE.MeshPhysicalMaterial({
      color: '#e0ad42',
      metalness: 0.93,
      roughness: 0.16,
      clearcoat: 0.45,
    });
    const crimsonGlassMat = new THREE.MeshPhysicalMaterial({
      color: '#d91627',
      emissive: '#a6111e',
      emissiveIntensity: 0.34,
      metalness: 0.08,
      roughness: 0.04,
      clearcoat: 1.0,
      clearcoatRoughness: 0.02,
      transparent: true,
      opacity: 0.92,
      ior: 1.54,
    });
    this.spinnerBladeMat = new THREE.MeshPhysicalMaterial({
      color: '#f8fafc',
      metalness: 1.0,
      roughness: 0.08,
      clearcoat: 0.9,
      clearcoatRoughness: 0.05,
      emissive: '#8fa3b8',
      emissiveMap: this.hammeredBumpTex, // keeps the dimples visible during the flash
      emissiveIntensity: 0.22,
      bumpMap: this.hammeredBumpTex,
      bumpScale: 1.6,
      side: THREE.DoubleSide,
    });

    // Main stainless steel through-wire shaft
    const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.0052, 0.0052, 0.475, 10), stainlessMat);
    shaft.rotation.x = Math.PI / 2;
    shaft.position.z = 0.022;
    g.add(shaft);

    // Front twisted wire R-bend eye loop + helical coil wrap
    const frontEye = new THREE.Mesh(new THREE.TorusGeometry(0.014, 0.0044, 8, 18), stainlessMat);
    frontEye.rotation.y = Math.PI / 2;
    frontEye.position.set(0, 0, 0.264);
    g.add(frontEye);

    const wrapPts: THREE.Vector3[] = [];
    for (let i = 0; i <= 28; i++) {
      const t = i / 28;
      const angle = t * Math.PI * 2 * 4.5;
      wrapPts.push(new THREE.Vector3(Math.cos(angle) * 0.0076, Math.sin(angle) * 0.0076, 0.244 - t * 0.036));
    }
    const frontWrap = new THREE.Mesh(
      new THREE.TubeGeometry(new THREE.CatmullRomCurve3(wrapPts), 36, 0.0032, 6, false),
      stainlessMat
    );
    g.add(frontWrap);

    // Rear twisted wire loop collar
    const rearWrapPts: THREE.Vector3[] = [];
    for (let i = 0; i <= 16; i++) {
      const t = i / 16;
      const angle = t * Math.PI * 2 * 2.5;
      rearWrapPts.push(new THREE.Vector3(Math.cos(angle) * 0.007, Math.sin(angle) * 0.007, -0.180 - t * 0.022));
    }
    const rearWrap = new THREE.Mesh(
      new THREE.TubeGeometry(new THREE.CatmullRomCurve3(rearWrapPts), 22, 0.0028, 6, false),
      stainlessMat
    );
    g.add(rearWrap);

    // Stacked lathe-turned machined brass & crimson glass attractor beads
    const frontSpacer = new THREE.Mesh(new THREE.SphereGeometry(0.014, 16, 12), brassMat);
    frontSpacer.scale.set(1, 1, 0.72);
    frontSpacer.position.z = 0.168;
    g.add(frontSpacer);

    const clevisBearing = new THREE.Mesh(new THREE.SphereGeometry(0.012, 14, 10), brassMat);
    clevisBearing.position.z = 0.116;
    g.add(clevisBearing);

    // Crimson glass attractor bead
    const redBead = new THREE.Mesh(new THREE.SphereGeometry(0.025, 20, 16), crimsonGlassMat);
    redBead.scale.set(1, 1, 0.90);
    redBead.position.z = 0.088;
    g.add(redBead);

    // Lathe-turned ribbed machined brass weight body (3 stepped grooves)
    const bodyProfile = [
      new THREE.Vector2(0.008, -0.044),
      new THREE.Vector2(0.022, -0.042),
      new THREE.Vector2(0.027, -0.032),
      new THREE.Vector2(0.021, -0.026),
      new THREE.Vector2(0.031, -0.016),
      new THREE.Vector2(0.032, -0.003),
      new THREE.Vector2(0.023, 0.004),
      new THREE.Vector2(0.031, 0.014),
      new THREE.Vector2(0.030, 0.027),
      new THREE.Vector2(0.020, 0.035),
      new THREE.Vector2(0.023, 0.041),
      new THREE.Vector2(0.012, 0.045),
      new THREE.Vector2(0.008, 0.046),
    ];
    const brassBodyGeo = new THREE.LatheGeometry(bodyProfile, 30);
    brassBodyGeo.rotateX(Math.PI / 2);
    const brassBody = new THREE.Mesh(brassBodyGeo, brassMat);
    brassBody.position.z = 0.018;
    g.add(brassBody);

    // Spinning U-clevis yoke + curved concave hammered silver willow blade
    this.spinnerAssembly = new THREE.Group();
    this.spinnerAssembly.position.z = 0.142;

    const clevisCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0, 0.002, -0.012),
      new THREE.Vector3(0, 0.022, -0.010),
      new THREE.Vector3(0, 0.030, 0.0),
      new THREE.Vector3(0, 0.022, 0.010),
      new THREE.Vector3(0, 0.002, 0.012),
    ]);
    const clevis = new THREE.Mesh(new THREE.TubeGeometry(clevisCurve, 18, 0.0044, 8, false), stainlessMat);
    clevis.scale.set(0.65, 1.0, 1.0);
    this.spinnerAssembly.add(clevis);

    // Clevis pinhole grommet collars riding on the shaft
    for (const zOff of [-0.012, 0.012]) {
      const grommet = new THREE.Mesh(new THREE.TorusGeometry(0.0072, 0.0024, 6, 14), stainlessMat);
      grommet.position.z = zOff;
      this.spinnerAssembly.add(grommet);
    }

    // True curved concave hammered silver willow blade flared out clear of beads
    const bladeGeo = this.createWillowBladeGeometry(0.245, 0.094, 0.018);
    const blade = new THREE.Mesh(bladeGeo, this.spinnerBladeMat);
    blade.position.set(0, 0.030, -0.004);
    blade.rotation.x = 0.42;
    blade.rotation.z = 0.14;
    this.spinnerAssembly.add(blade);

    g.add(this.spinnerAssembly);

    // Glossy crimson lacquered hand-tied thread collar
    const collarProfile = [
      new THREE.Vector2(0.008, -0.028),
      new THREE.Vector2(0.032, -0.024),
      new THREE.Vector2(0.034, -0.010),
      new THREE.Vector2(0.031, 0.002),
      new THREE.Vector2(0.033, 0.012),
      new THREE.Vector2(0.026, 0.024),
      new THREE.Vector2(0.010, 0.028),
    ];
    const collarGeo = new THREE.LatheGeometry(collarProfile, 24);
    collarGeo.rotateX(Math.PI / 2);
    const collarMat = new THREE.MeshPhysicalMaterial({
      color: '#b91c1c',
      roughness: 0.18,
      metalness: 0.08,
      clearcoat: 1.0,
      clearcoatRoughness: 0.08,
    });
    const collar = new THREE.Mesh(collarGeo, collarMat);
    collar.position.z = -0.056;
    g.add(collar);

    // Multi-layered flowing white & crimson bucktail hair skirt + shimmering flashabou tinsel
    this.bucktailSkirt = new THREE.Group();
    this.bucktailSkirt.position.z = -0.072;
    this.bucktailTufts = [];

    const whiteHairMat = new THREE.MeshStandardMaterial({
      vertexColors: true,
      color: '#f8fafc',
      roughness: 0.72,
      metalness: 0.04,
    });
    const pearlHairMat = new THREE.MeshStandardMaterial({
      vertexColors: true,
      color: '#e6edf4',
      roughness: 0.68,
      metalness: 0.08,
    });
    const crimsonHairMat = new THREE.MeshStandardMaterial({
      vertexColors: true,
      color: '#c92a2a',
      roughness: 0.65,
      metalness: 0.05,
    });
    const flashSilverMat = new THREE.MeshPhysicalMaterial({
      color: '#ffffff',
      emissive: '#94a3b8',
      emissiveIntensity: 0.25,
      metalness: 1.0,
      roughness: 0.04,
      iridescence: 1.0,
      iridescenceIOR: 1.6,
      side: THREE.DoubleSide,
    });
    const flashBlueMat = new THREE.MeshPhysicalMaterial({
      color: '#93c5fd',
      emissive: '#38bdf8',
      emissiveIntensity: 0.22,
      metalness: 1.0,
      roughness: 0.06,
      iridescence: 1.0,
      side: THREE.DoubleSide,
    });

    const outerTuftGeos = [1, 2, 3].map((seed) =>
      this.createHairClump({ length: 0.3, count: 22, spread: 0.032, arch: 0.02, width: 0.0046, seed })
    );
    const innerTuftGeos = [4, 5].map((seed) =>
      this.createHairClump({ length: 0.24, count: 20, spread: 0.026, arch: 0.014, width: 0.0046, seed })
    );
    const flashStrandGeo = this.createBucktailTuftGeometry(0.325, 0.005, 0.028, 2.6);

    // Outer white bucktail veil (22 tufts)
    for (let i = 0; i < 22; i++) {
      const a = (i / 22) * Math.PI * 2;
      const flare = 0.28 + (i % 2) * 0.05;
      const pivot = new THREE.Group();
      pivot.rotation.z = a;
      const holder = new THREE.Mesh(outerTuftGeos[i % 3], i % 3 === 0 ? pearlHairMat : whiteHairMat);
      holder.position.y = 0.022;
      holder.rotation.x = flare;
      pivot.add(holder);
      this.bucktailSkirt.add(pivot);
      this.bucktailTufts.push({ mesh: holder, baseRx: flare, baseRy: 0, phase: i * 0.72, amp: 0.055 });
    }

    // Inner dense off-white volume (14 tufts)
    for (let i = 0; i < 14; i++) {
      const a = (i / 14) * Math.PI * 2 + 0.22;
      const pivot = new THREE.Group();
      pivot.rotation.z = a;
      const flare = 0.14 + (i % 3) * 0.04;
      const holder = new THREE.Mesh(innerTuftGeos[i % 2], pearlHairMat);
      holder.position.y = 0.014;
      holder.rotation.x = flare;
      pivot.add(holder);
      this.bucktailSkirt.add(pivot);
      this.bucktailTufts.push({ mesh: holder, baseRx: flare, baseRy: 0, phase: i * 1.05 + 1.2, amp: 0.04 });
    }

    // Crimson throat & bleeding-gill accent tufts (10 tufts along lower & side ring)
    for (let i = 0; i < 10; i++) {
      const a = Math.PI * 0.9 + (i / 9) * Math.PI * 1.2;
      const pivot = new THREE.Group();
      pivot.rotation.z = a;
      const flare = 0.31 + (i % 2) * 0.04;
      const holder = new THREE.Mesh(innerTuftGeos[i % 2], crimsonHairMat);
      holder.position.y = 0.025;
      holder.rotation.x = flare;
      holder.scale.set(0.95, 1.0, 0.92);
      pivot.add(holder);
      this.bucktailSkirt.add(pivot);
      this.bucktailTufts.push({ mesh: holder, baseRx: flare, baseRy: 0, phase: i * 0.9 + 2.4, amp: 0.065 });
    }

    // Shimmering metallic flashabou tinsel strands (16 strands)
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * Math.PI * 2 + 0.1;
      const pivot = new THREE.Group();
      pivot.rotation.z = a;
      const flare = 0.22 + (i % 3) * 0.06;
      const strand = new THREE.Mesh(flashStrandGeo, i % 4 === 0 ? flashBlueMat : flashSilverMat);
      strand.position.y = 0.020;
      strand.rotation.x = flare;
      pivot.add(strand);
      this.bucktailSkirt.add(pivot);
      this.bucktailTufts.push({ mesh: strand, baseRx: flare, baseRy: 0.1, phase: i * 1.35 + 0.6, amp: 0.095 });
    }

    g.add(this.bucktailSkirt);

    // Rear split ring & concealed treble hook nestled inside skirt tail
    const rearRing = this.createSplitRing(0.011, 0.0022, stainlessMat);
    rearRing.position.set(0, 0, -0.214);
    g.add(rearRing);

    const h = this.createTrebleHook(1.95, stainlessMat);
    h.position.set(0, -0.003, -0.226);
    h.rotation.x = Math.PI / 2 - 0.12;
    g.add(h);

    g.scale.setScalar(0.9);
    return g;
  }

  // ---------------------------------------------------------------------------
  // 3. Suspending Jerkbait (Shad Chrome-Blue)
  // ---------------------------------------------------------------------------

  private buildJerkbait(): THREE.Group {
    const g = new THREE.Group();
    const tex = createLureTexture('jerkbait');
    const bodyMat = new THREE.MeshPhysicalMaterial({
      map: tex,
      metalness: 0.72,
      roughness: 0.11,
      clearcoat: 1.0,
      clearcoatRoughness: 0.05,
      iridescence: 0.52,
      iridescenceIOR: 1.5,
      sheen: 0.35,
      sheenColor: new THREE.Color('#7dd3fc'),
    });
    const steelMat = new THREE.MeshPhysicalMaterial({
      color: '#e2e8f0',
      metalness: 0.97,
      roughness: 0.12,
      clearcoat: 0.55,
    });

    // Sleek multi-faceted shad minnow foil-wrapped body
    const bodyStations: LoftStation[] = [
      { z: 0.218, halfWidth: 0.006, topY: 0.006, bottomY: -0.012, flankExp: 0.78 },
      { z: 0.200, halfWidth: 0.018, topY: 0.021, bottomY: -0.024, flankExp: 0.72 },
      { z: 0.175, halfWidth: 0.026, topY: 0.034, bottomY: -0.034, flankExp: 0.68 },
      { z: 0.145, halfWidth: 0.032, topY: 0.044, bottomY: -0.042, flankExp: 0.65 },
      { z: 0.120, halfWidth: 0.034, topY: 0.050, bottomY: -0.046, flankExp: 0.64, gillPinch: 0.11 },
      { z: 0.106, halfWidth: 0.035, topY: 0.053, bottomY: -0.049, flankExp: 0.63, gillPinch: 0.04 },
      { z: 0.072, halfWidth: 0.036, topY: 0.056, bottomY: -0.052, flankExp: 0.62 },
      { z: 0.024, halfWidth: 0.033, topY: 0.053, bottomY: -0.049, flankExp: 0.62 },
      { z: -0.032, halfWidth: 0.029, topY: 0.047, bottomY: -0.042, flankExp: 0.65 },
      { z: -0.088, halfWidth: 0.024, topY: 0.038, bottomY: -0.033, flankExp: 0.68 },
      { z: -0.142, halfWidth: 0.018, topY: 0.027, bottomY: -0.023, flankExp: 0.72 },
      { z: -0.188, halfWidth: 0.012, topY: 0.018, bottomY: -0.015, flankExp: 0.78 },
      { z: -0.224, halfWidth: 0.005, topY: 0.010, bottomY: -0.008, flankExp: 0.84 },
    ];
    const body = new THREE.Mesh(this.createLoftedBodyGeometry(bodyStations, 32), bodyMat);
    g.add(body);

    // Raised lateral chrome gill plate contour & faint lateral ridge
    const chromeTrim = new THREE.MeshPhysicalMaterial({
      color: '#cbd5e1',
      metalness: 0.96,
      roughness: 0.10,
      clearcoat: 1.0,
    });
    for (const side of [-1, 1]) {
      const gillCurve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(side * 0.027, 0.036, 0.132),
        new THREE.Vector3(side * 0.033, 0.012, 0.114),
        new THREE.Vector3(side * 0.031, -0.016, 0.118),
        new THREE.Vector3(side * 0.021, -0.036, 0.136),
      ]);
      g.add(new THREE.Mesh(new THREE.TubeGeometry(gillCurve, 12, 0.0020, 6, false), chromeTrim));

      // Subtle dorsal-flank facet highlight ridge running back to tail
      const latCurve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(side * 0.034, 0.012, 0.108),
        new THREE.Vector3(side * 0.035, 0.010, 0.018),
        new THREE.Vector3(side * 0.024, 0.006, -0.088),
        new THREE.Vector3(side * 0.011, 0.002, -0.195),
      ]);
      const latLine = new THREE.Mesh(new THREE.TubeGeometry(latCurve, 14, 0.0012, 5, false), chromeTrim);
      g.add(latLine);
    }

    // Holographic 3D layered silver-blue shad eyes
    const irisTex = this.createHolographicIrisTexture('#bae6fd', '#e2e8f0');
    this.add3DEyes(g, 0.027, 0.014, 0.162, 0.0165, irisTex, 0.28);

    // Angled polycarbonate twitch bill with subtle cup & center keel rib
    const lipMat = new THREE.MeshPhysicalMaterial({
      color: '#e8f4fc',
      transparent: true,
      opacity: 0.48,
      roughness: 0.05,
      metalness: 0.05,
      clearcoat: 1.0,
      clearcoatRoughness: 0.03,
      ior: 1.54,
      depthWrite: false,
    });
    const bill = this.createCurvedBill({
      rootY: -0.018,
      rootZ: 0.200,
      tipY: -0.070,
      tipZ: 0.300,
      rootHalfW: 0.024,
      maxHalfW: 0.034,
      thickness: 0.009,
      cupDepth: 0.007,
      keelDepth: 0.007,
      mat: lipMat,
    });
    g.add(bill);

    // Nose stainless wire line-tie loop
    const noseRing = this.createWireLoop(0.011, 0.0024, steelMat);
    noseRing.position.set(0, -0.008, 0.228);
    g.add(noseRing);

    // 3 stainless split rings & 3 articulated treble hooks along belly & tail
    const hookDefs = [
      { y: -0.050, z: 0.072, rx: 0.0, scale: 0.90 },
      { y: -0.044, z: -0.058, rx: 0.0, scale: 0.88 },
      { y: 0.0, z: -0.228, rx: -0.25, scale: 0.86 },
    ];
    this.jerkHooks = [];

    hookDefs.forEach((def, idx) => {
      const loop = this.createWireLoop(0.0085, 0.0022, steelMat);
      loop.position.set(0, def.y, def.z);
      g.add(loop);

      const ring = this.createSplitRing(0.010, 0.0020, steelMat);
      ring.position.set(0, def.y - (idx === 2 ? 0.004 : 0.011), def.z - (idx === 2 ? 0.011 : 0));
      if (idx === 2) ring.rotation.x = Math.PI * 0.42;
      g.add(ring);

      const hk = this.createTrebleHook(def.scale, steelMat);
      hk.position.set(0, def.y - (idx === 2 ? 0.010 : 0.018), def.z - (idx === 2 ? 0.016 : 0));
      hk.rotation.x = def.rx;
      g.add(hk);
      this.jerkHooks.push(hk);
    });

    g.scale.setScalar(0.9);
    return g;
  }

  // ---------------------------------------------------------------------------
  // 4. Paddle-Tail Swimbait (Gaspereau Pearl) — 4-Segment Articulated Chain
  // ---------------------------------------------------------------------------

  private buildSwimbait(): THREE.Group {
    const g = new THREE.Group();
    const tex = createLureTexture('swimbait');
    const softMat = new THREE.MeshPhysicalMaterial({
      map: tex,
      roughness: 0.24,
      metalness: 0.16,
      clearcoat: 0.78,
      clearcoatRoughness: 0.16,
      iridescence: 0.26,
      iridescenceIOR: 1.38,
      sheen: 0.45,
      sheenColor: new THREE.Color('#dbeafe'),
    });
    const jigMat = new THREE.MeshPhysicalMaterial({
      color: '#a3b1bd',
      metalness: 0.80,
      roughness: 0.20,
      clearcoat: 0.92,
      clearcoatRoughness: 0.08,
    });
    const blackNickelMat = new THREE.MeshPhysicalMaterial({
      color: '#2c333d',
      metalness: 0.95,
      roughness: 0.14,
      clearcoat: 0.55,
    });

    // Sculpted painted lead shad jighead
    const headStations: LoftStation[] = [
      { z: 0.198, halfWidth: 0.008, topY: 0.008, bottomY: -0.016, flankExp: 0.90 },
      { z: 0.184, halfWidth: 0.025, topY: 0.026, bottomY: -0.032, flankExp: 0.85 },
      { z: 0.160, halfWidth: 0.038, topY: 0.042, bottomY: -0.044, flankExp: 0.80 },
      { z: 0.132, halfWidth: 0.044, topY: 0.052, bottomY: -0.049, flankExp: 0.76, gillPinch: 0.07 },
      { z: 0.110, halfWidth: 0.043, topY: 0.054, bottomY: -0.050, flankExp: 0.76 },
    ];
    const headMesh = new THREE.Mesh(this.createLoftedBodyGeometry(headStations, 28), jigMat);
    g.add(headMesh);

    // 3D holographic layered shad eyes
    const irisTex = this.createHolographicIrisTexture('#fde68a', '#f1f5f9');
    this.add3DEyes(g, 0.036, 0.012, 0.156, 0.0175, irisTex, 0.34);

    // Top dorsal stainless line-tie eye loop
    const eyeLoop = this.createWireLoop(0.012, 0.0028, blackNickelMat);
    eyeLoop.position.set(0, 0.056, 0.160);
    eyeLoop.rotation.x = 0.55;
    g.add(eyeLoop);

    // Short stainless wire baitkeeper collar barb tucked beneath jighead
    const keeper = new THREE.Mesh(
      new THREE.CylinderGeometry(0.0025, 0.0038, 0.055, 6),
      blackNickelMat
    );
    keeper.rotation.x = Math.PI * 0.5 + 0.18;
    keeper.position.set(0, -0.038, 0.095);
    g.add(keeper);

    // Sharp upturned black-nickel jig hook exiting dorsal back of Segment 0
    const jigHookCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0, 0.012, 0.112),
      new THREE.Vector3(0, 0.018, 0.032),
      new THREE.Vector3(0, 0.048, -0.002),
      new THREE.Vector3(0, 0.088, 0.008),
      new THREE.Vector3(0, 0.102, 0.036),
      new THREE.Vector3(0, 0.098, 0.062),
    ]);
    const jigHook = new THREE.Mesh(new THREE.TubeGeometry(jigHookCurve, 22, 0.0046, 8, false), blackNickelMat);
    g.add(jigHook);

    const jigPoint = new THREE.Mesh(new THREE.ConeGeometry(0.0048, 0.018, 7), blackNickelMat);
    jigPoint.position.set(0, 0.095, 0.070);
    jigPoint.rotation.x = Math.PI * 0.56;
    g.add(jigPoint);

    const jigBarb = new THREE.Mesh(new THREE.ConeGeometry(0.0025, 0.010, 6), blackNickelMat);
    jigBarb.position.set(0, 0.090, 0.056);
    jigBarb.rotation.x = -Math.PI * 0.72;
    g.add(jigBarb);

    // ---- 4-segment chained gaspereau soft-plastic body ----
    // Segment 0: Front torso seated flush behind jighead
    const seg0 = new THREE.Group();
    seg0.position.set(0, 0, 0.112);
    const s0Geo = this.createLoftedBodyGeometry(
      [
        { z: 0.010, halfWidth: 0.038, topY: 0.046, bottomY: -0.043, flankExp: 0.8 },
        { z: -0.004, halfWidth: 0.0445, topY: 0.056, bottomY: -0.052, flankExp: 0.75 },
        { z: -0.025, halfWidth: 0.045, topY: 0.059, bottomY: -0.055, flankExp: 0.74 },
        { z: -0.070, halfWidth: 0.041, topY: 0.056, bottomY: -0.052, flankExp: 0.76 },
        { z: -0.106, halfWidth: 0.036, topY: 0.049, bottomY: -0.044, flankExp: 0.78 },
        { z: -0.118, halfWidth: 0.028, topY: 0.038, bottomY: -0.034, flankExp: 0.85 },
      ],
      28
    );
    seg0.add(new THREE.Mesh(s0Geo, softMat));
    g.add(seg0);

    // Segment 1: Tapered mid-torso with subtle dorsal fin ridge
    const seg1 = new THREE.Group();
    seg1.position.set(0, 0, -0.100);
    const s1Geo = this.createLoftedBodyGeometry(
      [
        { z: 0.016, halfWidth: 0.029, topY: 0.039, bottomY: -0.035, flankExp: 0.84 },
        { z: 0.002, halfWidth: 0.035, topY: 0.047, bottomY: -0.042, flankExp: 0.78 },
        { z: -0.040, halfWidth: 0.029, topY: 0.040, bottomY: -0.034, flankExp: 0.80 },
        { z: -0.082, halfWidth: 0.021, topY: 0.029, bottomY: -0.024, flankExp: 0.82 },
        { z: -0.102, halfWidth: 0.016, topY: 0.022, bottomY: -0.018, flankExp: 0.85 },
      ],
      24
    );
    seg1.add(new THREE.Mesh(s1Geo, softMat));

    // Soft sculpted dorsal fin crest on mid-torso
    const finShape = new THREE.Shape();
    finShape.moveTo(0, 0);
    finShape.quadraticCurveTo(-0.02, 0.028, -0.072, 0.014);
    finShape.lineTo(-0.078, 0);
    finShape.closePath();
    const dorsalGeo = new THREE.ExtrudeGeometry(finShape, {
      depth: 0.006,
      bevelEnabled: true,
      bevelThickness: 0.002,
      bevelSize: 0.002,
      bevelSegments: 2,
    });
    dorsalGeo.rotateY(Math.PI / 2);
    dorsalGeo.translate(-0.003, 0.034, 0.018);
    seg1.add(new THREE.Mesh(dorsalGeo, softMat));
    seg0.add(seg1);

    // Segment 2: Slim ribbed tail wrist (7 crisp soft-plastic flex-ribs)
    const seg2 = new THREE.Group();
    seg2.position.set(0, 0, -0.090);
    const s2Geo = this.createLoftedBodyGeometry(
      [
        { z: 0.012, halfWidth: 0.015, topY: 0.021, bottomY: -0.017, flankExp: 0.86 },
        { z: -0.022, halfWidth: 0.013, topY: 0.018, bottomY: -0.015, flankExp: 0.88 },
        { z: -0.062, halfWidth: 0.010, topY: 0.015, bottomY: -0.013, flankExp: 0.90 },
        { z: -0.104, halfWidth: 0.009, topY: 0.013, bottomY: -0.012, flankExp: 0.92 },
      ],
      20
    );
    seg2.add(new THREE.Mesh(s2Geo, softMat));

    // Molded corrugated ribs around the slender peduncle
    for (let r = 0; r < 7; r++) {
      const f = r / 6;
      const zPos = -0.004 - f * 0.088;
      const rad = THREE.MathUtils.lerp(0.0165, 0.0108, f);
      const rib = new THREE.Mesh(new THREE.TorusGeometry(rad, 0.0032, 7, 18), softMat);
      rib.position.z = zPos;
      rib.scale.set(0.82, 1.24, 0.9);
      seg2.add(rib);
    }
    seg1.add(seg2);

    // Segment 3: Wide angled ribbed boot/paddle tail
    const seg3 = new THREE.Group();
    seg3.position.set(0, 0, -0.098);

    // Thick rounded boot set across the flow, with a molded neck running into it
    const paddleGeo = new THREE.SphereGeometry(1, 28, 20);
    const pp = paddleGeo.getAttribute('position') as THREE.BufferAttribute;
    for (let i = 0; i < pp.count; i++) {
      const y = pp.getY(i);
      const wide = 0.036 * (1 - 0.22 * y); // broader at the bottom
      const cup = 0.008 * (pp.getX(i) ** 2 + y * y); // edges curl back
      pp.setXYZ(i, pp.getX(i) * wide, y * 0.05, pp.getZ(i) * 0.0085 - cup);
    }
    paddleGeo.computeVertexNormals();
    const paddle = new THREE.Mesh(paddleGeo, softMat);
    paddle.position.set(0, -0.016, -0.03);
    paddle.rotation.x = 0.5;
    seg3.add(paddle);
    const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.0095, 0.02, 0.036, 18), softMat);
    neck.rotation.x = Math.PI / 2 + 0.12;
    neck.scale.x = 0.8;
    neck.position.set(0, -0.003, -0.016);
    seg3.add(neck);

    seg2.add(seg3);

    this.swimbaitSegments = [seg0, seg1, seg2, seg3];
    g.scale.setScalar(0.9);
    return g;
  }

  // ---------------------------------------------------------------------------
  // 5. Heavy Bottom Crawler (Nightcrawler & Bell Sinker)
  // ---------------------------------------------------------------------------

  private buildBottomRig(): THREE.Group {
    const g = new THREE.Group();

    const brassMat = new THREE.MeshPhysicalMaterial({
      color: '#d4a33e',
      metalness: 0.91,
      roughness: 0.18,
      clearcoat: 0.45,
    });
    const darkMetalMat = new THREE.MeshPhysicalMaterial({
      color: '#2b313a',
      metalness: 0.94,
      roughness: 0.20,
    });
    const rubyGlassMat = new THREE.MeshPhysicalMaterial({
      color: '#e11d48',
      emissive: '#ef4444',
      emissiveIntensity: 0.36,
      metalness: 0.08,
      roughness: 0.04,
      clearcoat: 1.0,
      clearcoatRoughness: 0.02,
      transparent: true,
      opacity: 0.90,
      ior: 1.56,
    });

    const wormMat = new THREE.MeshPhysicalMaterial({
      vertexColors: true,
      roughness: 0.42,
      clearcoat: 0.7,
      clearcoatRoughness: 0.22,
    });

    // Top barrel swivel linking main line -> clacker bead -> sinker drop & leader
    const swivelBarrel = new THREE.Mesh(
      new THREE.LatheGeometry(
        [
          new THREE.Vector2(0.004, -0.015),
          new THREE.Vector2(0.008, -0.012),
          new THREE.Vector2(0.010, 0),
          new THREE.Vector2(0.008, 0.012),
          new THREE.Vector2(0.004, 0.015),
        ],
        16
      ),
      darkMetalMat
    );
    swivelBarrel.position.set(0, 0.020, 0.156);
    swivelBarrel.rotation.x = Math.PI * 0.42;
    g.add(swivelBarrel);

    const topEye = this.createWireLoop(0.008, 0.0022, darkMetalMat);
    topEye.position.set(0, 0.024, 0.172);
    g.add(topEye);

    // Faceted glowing ruby red glass clacker bead sitting ahead of swivel
    const clackerBead = new THREE.Mesh(new THREE.SphereGeometry(0.0135, 20, 16), rubyGlassMat);
    clackerBead.position.set(0, 0.014, 0.128);
    g.add(clackerBead);

    // Pendulum lathe-turned brass bell sinker dangling beneath swivel
    this.bottomSinkerPivot = new THREE.Group();
    this.bottomSinkerPivot.position.set(0, 0.014, 0.146);

    const dropWire = new THREE.Mesh(new THREE.CylinderGeometry(0.0024, 0.0024, 0.048, 8), darkMetalMat);
    dropWire.position.y = -0.024;
    this.bottomSinkerPivot.add(dropWire);

    const sinkerEye = new THREE.Mesh(new THREE.TorusGeometry(0.0085, 0.0024, 7, 14), brassMat);
    sinkerEye.position.y = -0.046;
    sinkerEye.rotation.y = Math.PI / 2;
    this.bottomSinkerPivot.add(sinkerEye);

    // Authentic flared lathe-turned brass bell sinker with turned neck groove & concave base
    const bellProfile = [
      new THREE.Vector2(0.001, -0.088),
      new THREE.Vector2(0.026, -0.089),
      new THREE.Vector2(0.044, -0.098),
      new THREE.Vector2(0.047, -0.095),
      new THREE.Vector2(0.041, -0.072),
      new THREE.Vector2(0.031, -0.042),
      new THREE.Vector2(0.022, -0.022),
      new THREE.Vector2(0.020, -0.012),
      new THREE.Vector2(0.014, -0.006),
      new THREE.Vector2(0.016, 0.000),
      new THREE.Vector2(0.008, 0.005),
      new THREE.Vector2(0.001, 0.006),
    ];
    const bellMesh = new THREE.Mesh(new THREE.LatheGeometry(bellProfile, 30), brassMat);
    bellMesh.position.y = -0.053;
    // About half an inch tall beside a 3.5 inch worm
    bellMesh.scale.set(0.46, 0.6, 0.46);
    this.bottomSinkerPivot.add(bellMesh);

    g.add(this.bottomSinkerPivot);

    // Dark braided fluorocarbon/spectra leader running swivel -> clacker bead -> hook eye
    const leaderCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0, 0.018, 0.148),
      new THREE.Vector3(0, 0.014, 0.126),
      new THREE.Vector3(0, 0.009, 0.088),
      new THREE.Vector3(0, 0.012, 0.052),
    ]);
    const leaderMat = new THREE.MeshStandardMaterial({
      color: '#2e3830',
      roughness: 0.85,
      metalness: 0.05,
    });
    g.add(new THREE.Mesh(new THREE.TubeGeometry(leaderCurve, 14, 0.0024, 6, false), leaderMat));

    // Hook: eye ahead of the worm's head, shank hidden inside it, bend and point out below
    const baitEye = this.createWireLoop(0.0075, 0.0022, darkMetalMat);
    baitEye.position.set(0, 0.011, 0.058);
    g.add(baitEye);
    const baitCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0, 0.011, 0.052),
      new THREE.Vector3(0, 0.01, 0.0),
      new THREE.Vector3(0, 0.006, -0.042),
      new THREE.Vector3(0, -0.012, -0.066),
      new THREE.Vector3(0, -0.038, -0.066),
      new THREE.Vector3(0, -0.053, -0.044),
      new THREE.Vector3(0, -0.05, -0.014),
    ]);
    g.add(new THREE.Mesh(new THREE.TubeGeometry(baitCurve, 40, 0.0034, 8, false), darkMetalMat));
    const baitTip = new THREE.Mesh(new THREE.ConeGeometry(0.0035, 0.02, 8), darkMetalMat);
    baitTip.position.set(0, -0.0475, -0.005);
    baitTip.rotation.x = Math.PI / 2 - 0.2;
    g.add(baitTip);
    const barb = new THREE.Mesh(new THREE.ConeGeometry(0.0018, 0.012, 6), darkMetalMat);
    barb.position.set(0, -0.0445, -0.021);
    barb.rotation.x = -Math.PI / 2 - 0.5;
    g.add(barb);

    this.buildWorm(g, wormMat);

    g.scale.setScalar(0.9);
    return g;
  }

  // ---------------------------------------------------------------------------
  // Layered Multi-Puff Animated Silt Clouds
  // ---------------------------------------------------------------------------

  private initSiltPuffs(): void {
    const colors = ['#a89778', '#8d7e63', '#b8a888', '#7d6e54', '#9e8f71'];
    this.siltPuffs = [];

    for (let i = 0; i < 9; i++) {
      const mat = new THREE.SpriteMaterial({
        color: colors[i % colors.length],
        map: this.siltCloudTex,
        transparent: true,
        opacity: 0,
        depthWrite: false,
      });
      const sprite = new THREE.Sprite(mat);
      sprite.visible = false;
      this.group.add(sprite);

      const angle = (i / 9) * Math.PI * 2 + 0.3;
      const spread = 0.05 + (i % 3) * 0.05;
      this.siltPuffs.push({
        sprite,
        material: mat,
        velocity: new THREE.Vector3(
          Math.cos(angle) * spread,
          0.06 + (i % 3) * 0.055,
          Math.sin(angle) * spread * 0.7 - 0.18 - (i % 2) * 0.14
        ),
        baseScale: 0.08 + (i % 3) * 0.03,
        maxScale: 0.3 + (i % 4) * 0.08,
        delay: (i % 3) * 0.09,
        life: 1.35 + (i % 4) * 0.25,
        rotSpeed: (i % 2 === 0 ? 1 : -1) * (0.35 + (i % 3) * 0.22),
        seedX: Math.cos(angle) * 0.03,
        seedY: -0.03 + (i % 2) * 0.01,
        seedZ: 0.05 + Math.sin(angle) * 0.03,
      });
    }
  }

  /**
   * Models are sculpted large for detail. In the river they shrink to their real length,
   * on the same 1.25x scale as the fish.
   */
  private scaleToTrueSize(): void {
    for (const [id, model] of Object.entries(this.lureModels) as [LureId, THREE.Group][]) {
      model.updateMatrixWorld(true); // the worm is measured through its bones
      const size = new THREE.Box3().setFromObject(model).getSize(new THREE.Vector3());
      model.scale.multiplyScalar((LURES[id].lengthIn * 0.0254 * 1.25) / size.z);
    }
  }

  /** One continuous ringed nightcrawler, bent by a chain of ten bones. */
  private buildWorm(parent: THREE.Group, mat: THREE.Material): void {
    const boneCount = 10;
    const step = 0.0396;
    const length = step * boneCount;
    const rings = 64;
    const rows = rings * 4;
    const cols = 18;

    // Radius along the body, head to tail
    const radius = (u: number): number => {
      const head = Math.sqrt(Math.min(1, u / 0.045));
      const tail = Math.sqrt(Math.max(0, Math.min(1, (1 - u) / 0.09)));
      return (0.0215 - u * 0.0085) * (0.6 + 0.4 * head) * Math.sqrt(head) * tail;
    };
    const bump = (u: number, a: number, b: number): number =>
      THREE.MathUtils.smoothstep(u, a, a + 0.018) * (1 - THREE.MathUtils.smoothstep(u, b - 0.018, b));

    const back = new THREE.Color('#5e2a2b');
    const belly = new THREE.Color('#b87a70');
    const band = new THREE.Color('#b5705f');
    const c = new THREE.Color();
    const pos: number[] = [];
    const col: number[] = [];
    const skinIndex: number[] = [];
    const skinWeight: number[] = [];
    const idx: number[] = [];
    for (let i = 0; i <= rows; i++) {
      const u = i / rows;
      const saddle = bump(u, 0.27, 0.4);
      const groove = Math.pow(0.5 - 0.5 * Math.cos((i / 4) * Math.PI * 2), 2);
      const ringDepth = 0.04 * (1 - saddle * 0.75);
      const r = radius(u) * (1 + saddle * 0.1) * (1 - ringDepth * groove);
      // Real worms flatten toward the tail
      const flat = 0.94 - 0.24 * THREE.MathUtils.smoothstep(u, 0.7, 1);
      const f = THREE.MathUtils.clamp(u * boneCount - 0.5, 0, boneCount - 1);
      const b0 = Math.floor(f);
      const b1 = Math.min(boneCount - 1, b0 + 1);
      for (let j = 0; j <= cols; j++) {
        const a = (j / cols) * Math.PI * 2;
        const up = Math.sin(a);
        pos.push(Math.cos(a) * r, up * r * flat, -u * length);
        c.copy(belly).lerp(back, THREE.MathUtils.smoothstep(up, -0.75, 0.55));
        c.lerp(band, saddle * 0.7);
        c.multiplyScalar((1 - groove * 0.15) * (u < 0.06 ? 0.85 : 1));
        col.push(c.r, c.g, c.b);
        skinIndex.push(b0, b1, 0, 0);
        skinWeight.push(1 - (f - b0), f - b0, 0, 0);
        if (i < rows && j < cols) {
          const k = i * (cols + 1) + j;
          idx.push(k, k + cols + 1, k + 1, k + 1, k + cols + 1, k + cols + 2);
        }
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    geo.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(skinIndex, 4));
    geo.setAttribute('skinWeight', new THREE.Float32BufferAttribute(skinWeight, 4));
    geo.setIndex(idx);
    geo.computeVertexNormals();

    this.wormSegments = [];
    for (let i = 0; i < boneCount; i++) {
      const bone = new THREE.Bone();
      if (i > 0) {
        bone.position.z = -step;
        this.wormSegments[i - 1].add(bone);
      }
      this.wormSegments.push(bone);
    }
    const worm = new THREE.SkinnedMesh(geo, mat);
    worm.position.set(0, 0.01, 0.046);
    worm.frustumCulled = false; // bends outside its rest bounds
    worm.add(this.wormSegments[0]);
    parent.add(worm);
    parent.updateMatrixWorld(true);
    worm.bind(new THREE.Skeleton(this.wormSegments));
    this.wormSegments.forEach((bone, i) => bone.rotation.set(WORM_REST[i][0], WORM_REST[i][1], 0));
  }

  private buildMarabouJig(): THREE.Group {
    const g = new THREE.Group();
    const lead = new THREE.MeshPhysicalMaterial({ color: '#6f7a34', roughness: 0.28, metalness: 0.1, clearcoat: 1, clearcoatRoughness: 0.08 });
    const hookMat = new THREE.MeshPhysicalMaterial({ color: '#8c7a4a', metalness: 0.95, roughness: 0.22 });
    const thread = new THREE.MeshStandardMaterial({ color: '#b5862a', roughness: 0.6 });

    const head = new THREE.Mesh(new THREE.SphereGeometry(0.037, 28, 20), lead);
    head.scale.set(0.92, 1, 1.05);
    head.position.z = 0.105;
    g.add(head);
    this.add3DEyes(g, 0.0295, 0.006, 0.12, 0.0125, this.createHolographicIrisTexture('#f6e08a', '#d9a93a'), 0.5);

    const eye = this.createWireLoop(0.012, 0.0032, hookMat);
    eye.position.set(0, 0.046, 0.11);
    g.add(eye);
    const hookCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0, 0, 0.08),
      new THREE.Vector3(0, -0.004, -0.06),
      new THREE.Vector3(0, 0.002, -0.125),
      new THREE.Vector3(0, 0.035, -0.158),
      new THREE.Vector3(0, 0.074, -0.142),
      new THREE.Vector3(0, 0.088, -0.095),
    ]);
    g.add(new THREE.Mesh(new THREE.TubeGeometry(hookCurve, 36, 0.0042, 8, false), hookMat));
    const point = new THREE.Mesh(new THREE.ConeGeometry(0.0045, 0.026, 8), hookMat);
    point.position.set(0, 0.0905, -0.083);
    point.rotation.x = Math.PI / 2 - 0.15;
    g.add(point);

    // Chenille body: soft overlapping rings
    const chenille = new THREE.MeshStandardMaterial({ color: '#c79a35', roughness: 0.95 });
    for (let i = 0; i < 9; i++) {
      const ring = new THREE.Mesh(new THREE.TorusGeometry(0.017, 0.0115, 8, 18), chenille);
      ring.position.z = 0.052 - i * 0.0125;
      g.add(ring);
    }
    const collar = new THREE.Mesh(new THREE.CylinderGeometry(0.021, 0.024, 0.014, 18), thread);
    collar.rotation.x = Math.PI / 2;
    collar.position.z = 0.062;
    g.add(collar);

    const olive = new THREE.MeshStandardMaterial({ vertexColors: true, color: '#7f8a45', roughness: 0.9 });
    const dun = new THREE.MeshStandardMaterial({ vertexColors: true, color: '#b0b06c', roughness: 0.9 });
    const plumes = [11, 12, 13].map((seed) =>
      this.createHairClump({ length: 0.21, count: 22, spread: 0.03, arch: 0.014, width: 0.0032, wave: 0.007, seed })
    );
    const hackle = this.createHairClump({ length: 0.09, count: 4, spread: 0.014, arch: 0.012, width: 0.0028, seed: 14 });
    for (let i = 0; i < 26; i++) {
      const pivot = new THREE.Group();
      pivot.rotation.z = i * 2.4;
      pivot.position.z = -0.045;
      const m = new THREE.Mesh(plumes[i % 3], i % 4 ? olive : dun);
      m.position.y = 0.006 + (i % 4) * 0.006;
      m.scale.set(0.8 + (i % 3) * 0.2, 1, 0.75 + (i % 5) * 0.08);
      pivot.add(m);
      g.add(pivot);
      this.softTails.push({ mesh: m, phase: i * 0.9, amp: 0.13 });
    }
    for (let i = 0; i < 20; i++) {
      const pivot = new THREE.Group();
      pivot.rotation.z = (i / 20) * Math.PI * 2;
      pivot.position.z = 0.058;
      const m = new THREE.Mesh(hackle, dun);
      m.position.y = 0.02;
      m.rotation.x = 0.75;
      pivot.add(m);
      g.add(pivot);
    }
    return g;
  }

  private buildInlineSpinner(): THREE.Group {
    const g = new THREE.Group();
    const steel = new THREE.MeshPhysicalMaterial({ color: '#dfe5ea', metalness: 0.97, roughness: 0.14 });
    const gold = new THREE.MeshPhysicalMaterial({
      color: '#dba63a',
      metalness: 1,
      roughness: 0.17,
      clearcoat: 0.6,
      bumpMap: this.hammeredBumpTex,
      bumpScale: 1.0,
      side: THREE.DoubleSide,
    });
    const brass = new THREE.MeshPhysicalMaterial({ color: '#c98f35', metalness: 0.95, roughness: 0.2, clearcoat: 0.4 });
    const red = new THREE.MeshPhysicalMaterial({ color: '#a51d1d', roughness: 0.12, clearcoat: 1 });

    const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.0038, 0.0038, 0.33, 10), steel);
    shaft.rotation.x = Math.PI / 2;
    shaft.position.z = 0.025;
    g.add(shaft);
    const eye = this.createWireLoop(0.011, 0.0034, steel);
    eye.position.z = 0.2;
    g.add(eye);

    // Bell and stacked body, turned from brass
    const body = new THREE.LatheGeometry(
      [[0.004, -0.09], [0.013, -0.084], [0.019, -0.06], [0.015, -0.048], [0.021, -0.036], [0.022, -0.012], [0.016, 0], [0.019, 0.012], [0.017, 0.03], [0.009, 0.042], [0.004, 0.044]].map(
        ([x, y]) => new THREE.Vector2(x, y)
      ),
      28
    );
    body.rotateX(Math.PI / 2);
    g.add(new THREE.Mesh(body, brass));
    for (const [z, r, m] of [[0.06, 0.013, red], [0.082, 0.0095, brass]] as const) {
      const bead = new THREE.Mesh(new THREE.SphereGeometry(r, 18, 14), m);
      bead.position.z = z;
      g.add(bead);
    }

    // French blade: a rounded oval, cupped, riding a folded clevis
    this.smallBlade = new THREE.Group();
    this.smallBlade.position.z = 0.112;
    const bladeGeo = new THREE.SphereGeometry(1, 28, 14, 0, Math.PI * 2, 0, Math.PI * 0.5);
    const bp = bladeGeo.getAttribute('position') as THREE.BufferAttribute;
    for (let i = 0; i < bp.count; i++) {
      const x = bp.getX(i);
      const z = bp.getZ(i);
      const taper = 1 - 0.28 * z;
      bp.setXYZ(i, x * 0.036 * taper, bp.getY(i) * 0.013, z * 0.062 - 0.062);
    }
    bladeGeo.computeVertexNormals();
    const blade = new THREE.Mesh(bladeGeo, gold);
    blade.position.y = 0.012;
    blade.rotation.x = 0.62;
    this.smallBlade.add(blade);
    const clevis = new THREE.Mesh(new THREE.TorusGeometry(0.0085, 0.0026, 8, 18), steel);
    clevis.rotation.y = Math.PI / 2;
    clevis.position.y = 0.007;
    this.smallBlade.add(clevis);
    g.add(this.smallBlade);

    const hook = this.createTrebleHook(0.72, steel);
    hook.rotation.x = Math.PI / 2;
    hook.position.z = -0.142;
    g.add(hook);
    const hair = this.createHairClump({ length: 0.15, count: 9, spread: 0.02, arch: 0.01, width: 0.003, seed: 15 });
    const rust = new THREE.MeshStandardMaterial({ vertexColors: true, color: '#a85a30', roughness: 0.85 });
    const tip = new THREE.MeshStandardMaterial({ vertexColors: true, color: '#3a2f29', roughness: 0.85 });
    for (let i = 0; i < 24; i++) {
      const pivot = new THREE.Group();
      pivot.rotation.z = i * 2.4;
      pivot.position.z = -0.165;
      const m = new THREE.Mesh(hair, i % 4 === 0 ? tip : rust);
      m.rotation.x = 0.1 + (i % 3) * 0.05;
      m.position.y = 0.005;
      pivot.add(m);
      g.add(pivot);
      const sway = new THREE.Group();
      sway.add(pivot);
      g.add(sway);
      this.softTails.push({ mesh: sway, phase: i * 0.8, amp: 0.02 });
    }
    return g;
  }

  // ---------------------------------------------------------------------------
  // Underwater Micro-Bubble Cavitation Particle Pool
  // ---------------------------------------------------------------------------

  private initBubbleSystem(): THREE.Points {
    for (let i = 0; i < MAX_BUBBLES; i++) {
      this.bubblePositions[i * 3] = 0;
      this.bubblePositions[i * 3 + 1] = -999;
      this.bubblePositions[i * 3 + 2] = 0;
      this.bubbleSizes[i] = 0;
      this.bubbleAlphas[i] = 0;
      this.bubbleVelocities.push(new THREE.Vector3());
      this.bubbleStates.push({
        active: false,
        age: 99,
        life: 1,
        baseSize: 0.04,
        wobblePhase: i * 1.13,
        wobbleAmp: 0.1,
      });
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(this.bubblePositions, 3));
    geo.setAttribute('aSize', new THREE.BufferAttribute(this.bubbleSizes, 1));
    geo.setAttribute('aAlpha', new THREE.BufferAttribute(this.bubbleAlphas, 1));

    const mat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      uniforms: {},
      vertexShader: `
        attribute float aSize;
        attribute float aAlpha;
        varying float vAlpha;
        void main() {
          vAlpha = aAlpha;
          vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
          gl_PointSize = clamp(aSize * (250.0 / max(0.35, -mvPos.z)), 1.0, 26.0);
          gl_Position = projectionMatrix * mvPos;
        }
      `,
      fragmentShader: `
        varying float vAlpha;
        void main() {
          vec2 uv = gl_PointCoord - 0.5;
          float d = length(uv);
          if (d > 0.5) discard;
          // Crisp Fresnel bubble rim + tiny specular catch-light dot
          float rim = smoothstep(0.24, 0.44, d) * (1.0 - smoothstep(0.45, 0.50, d));
          float core = (1.0 - smoothstep(0.0, 0.46, d)) * 0.16;
          float glint = (1.0 - smoothstep(0.02, 0.14, length(uv - vec2(-0.14, -0.15)))) * 0.85;
          float alpha = clamp((rim * 0.72 + core + glint) * vAlpha, 0.0, 1.0);
          vec3 col = mix(vec3(0.76, 0.93, 0.99), vec3(1.0), glint * 0.9 + rim * 0.35);
          gl_FragColor = vec4(col, alpha);
        }
      `,
    });

    const pts = new THREE.Points(geo, mat);
    pts.frustumCulled = false;
    return pts;
  }

  private spawnBubble(worldPos: THREE.Vector3, speedScale: number, sizeScale = 1): void {
    const idx = this.bubbleCursor;
    this.bubbleCursor = (this.bubbleCursor + 1) % MAX_BUBBLES;

    const st = this.bubbleStates[idx];
    st.active = true;
    st.age = 0;
    st.life = 0.55 + Math.random() * 0.65;
    st.baseSize = (0.004 + Math.random() * 0.008) * sizeScale;
    st.wobblePhase = Math.random() * Math.PI * 2;
    st.wobbleAmp = 0.03 + Math.random() * 0.05;

    this.bubblePositions[idx * 3] = worldPos.x + (Math.random() - 0.5) * 0.015;
    this.bubblePositions[idx * 3 + 1] = worldPos.y + (Math.random() - 0.5) * 0.01;
    this.bubblePositions[idx * 3 + 2] = worldPos.z + (Math.random() - 0.5) * 0.015;

    this.bubbleVelocities[idx].set(
      (Math.random() - 0.5) * 0.22 * speedScale,
      0.24 + Math.random() * 0.28 + speedScale * 0.12,
      (Math.random() - 0.5) * 0.22 * speedScale
    );
    this.bubbleSizes[idx] = st.baseSize;
    this.bubbleAlphas[idx] = 0.82;
  }

  private updateBubbles(dt: number, time: number): void {
    let dirty = false;
    for (let i = 0; i < MAX_BUBBLES; i++) {
      const st = this.bubbleStates[i];
      if (!st.active) continue;
      dirty = true;
      st.age += dt;
      if (st.age >= st.life) {
        st.active = false;
        this.bubbleAlphas[i] = 0;
        this.bubbleSizes[i] = 0;
        this.bubblePositions[i * 3 + 1] = -999;
        continue;
      }

      const p = st.age / st.life;
      const vel = this.bubbleVelocities[i];
      // Drag horizontal velocity rapidly while rising steadily upward
      vel.x *= Math.max(0, 1 - dt * 2.8);
      vel.z *= Math.max(0, 1 - dt * 2.8);

      const wobble = Math.sin(time * 9.0 + st.wobblePhase) * st.wobbleAmp * dt;
      this.bubblePositions[i * 3] += vel.x * dt + wobble;
      this.bubblePositions[i * 3 + 1] += vel.y * dt;
      this.bubblePositions[i * 3 + 2] += vel.z * dt + wobble * 0.7;

      // Subtle expansion as pressure drops slightly while fading out cleanly
      this.bubbleSizes[i] = st.baseSize * (0.75 + p * 0.85);
      this.bubbleAlphas[i] = Math.sin(Math.min(1, p * 4.5) * Math.PI * 0.5) * (1 - p) * 0.78;
    }

    if (dirty && this.bubblePoints) {
      (this.bubblePoints.geometry.getAttribute('position') as THREE.BufferAttribute).needsUpdate = true;
      (this.bubblePoints.geometry.getAttribute('aSize') as THREE.BufferAttribute).needsUpdate = true;
      (this.bubblePoints.geometry.getAttribute('aAlpha') as THREE.BufferAttribute).needsUpdate = true;
    }
  }

  // ---------------------------------------------------------------------------
  // Public API
  // ---------------------------------------------------------------------------

  public setLure(lureId: LureId): void {
    this.activeLureId = lureId;
    (Object.entries(this.lureModels) as [LureId, THREE.Group][]).forEach(([id, model]) => {
      model.visible = id === lureId;
    });
  }

  public getLureBounds(lureId: LureId): THREE.Box3 {
    const prevVisible = this.group.visible;
    const prevLure = this.activeLureId;
    this.group.position.set(0, 0, 0);
    this.group.rotation.set(0, 0, 0);
    this.setLure(lureId);
    const model = this.lureModels[lureId];
    model.rotation.set(0, 0, 0);
    this.group.visible = true;
    this.group.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(model);
    this.setLure(prevLure);
    this.group.visible = prevVisible;
    return box;
  }

  public updatePreview(dtRaw: number, time: number, lureId: LureId): void {
    const dt = Math.min(0.05, Math.max(0.0, dtRaw));
    if (this.activeLureId !== lureId) this.setLure(lureId);
    this.group.visible = true;
    this.group.position.set(0, 0, 0);
    this.group.rotation.set(0, 0, 0);

    const model = this.lureModels[lureId];
    const spec = LURES[lureId];
    model.rotation.set(0, 0, 0);

    if (spec.actionStyle === 'wobble') {
      const sway = Math.sin(time * 2.8) * 0.14;
      this.crankHooks[0].rotation.z = sway;
      this.crankHooks[0].rotation.x = Math.cos(time * 2.2) * 0.06;
      this.crankHooks[1].rotation.z = Math.sin(time * 2.8 - 0.8) * 0.18;
      this.crankHooks[1].rotation.x = -0.14;
    } else if (spec.actionStyle === 'flash') {
      this.bladeAngle += dt * 11.5;
      this.spinnerAssembly.rotation.z = this.bladeAngle;
      const strobe = Math.pow(Math.abs(Math.cos(this.bladeAngle * 2.0)), 6.0);
      this.spinnerBladeMat.emissiveIntensity = 0.24 + strobe * 0.55;
      const pulse = 1.0 + Math.sin(time * 4.5) * 0.08;
      this.bucktailSkirt.scale.set(pulse, pulse, 1.06);
      for (let i = 0; i < this.bucktailTufts.length; i++) {
        const item = this.bucktailTufts[i];
        const wave = Math.sin(time * 6.5 + item.phase);
        item.mesh.rotation.x = item.baseRx * 0.85 + wave * item.amp * 0.65;
        item.mesh.rotation.y = Math.cos(time * 5.0 + item.phase) * item.amp * 0.4;
      }
    } else if (spec.actionStyle === 'slash') {
      for (let i = 0; i < this.jerkHooks.length; i++) {
        const lag = i * 0.65 + 0.45;
        this.jerkHooks[i].rotation.z = Math.sin(time * 2.9 - lag) * 0.12;
        this.jerkHooks[i].rotation.x = (i === 2 ? -0.18 : 0) + Math.cos(time * 2.4 - lag) * 0.05;
      }
    } else if (spec.actionStyle === 'kick') {
      const freq = 4.8;
      this.swimbaitSegments[0].rotation.y = Math.sin(time * freq - 0.35) * 0.08;
      this.swimbaitSegments[1].rotation.y = Math.sin(time * freq - 1.15) * 0.18;
      this.swimbaitSegments[2].rotation.y = Math.sin(time * freq - 2.05) * 0.28;
      this.swimbaitSegments[3].rotation.y = Math.sin(time * freq - 2.85) * 0.38;
      this.swimbaitSegments[3].rotation.z = Math.cos(time * freq - 2.85) * 0.08;
    } else if (spec.actionStyle === 'hop') {
      this.bottomSinkerPivot.rotation.x = -0.14 + Math.sin(time * 2.8) * 0.07;
      this.bottomSinkerPivot.rotation.z = Math.cos(time * 2.1) * 0.08;
      for (let i = 0; i < this.wormSegments.length; i++) {
        const seg = this.wormSegments[i];
        const phase = time * 4.6 - i * 0.68;
        const ramp = 0.04 + (i / this.wormSegments.length) * 0.14;
        seg.rotation.y = WORM_REST[i][1] + Math.sin(phase) * ramp;
        seg.rotation.x = WORM_REST[i][0] + Math.cos(phase * 0.72 + 0.5) * ramp * 0.4;
      }
    }
    this.group.updateMatrixWorld(true);
  }

  public triggerSiltPuff(): void {
    this.siltPuffAge = 0;
  }

  public update(params: {
    dt: number;
    time: number;
    position: THREE.Vector3;
    headingYaw: number;
    retrieveSpeed: number;
    twitchImpulse: number;
    isSubmerged: boolean;
    rodTip: THREE.Vector3;
    lineTightness: number;
    currentSpeed?: number;
  }): void {
    const dt = Math.min(0.05, Math.max(0.0, params.dt));
    const t = params.time;
    const speed = params.retrieveSpeed;
    const twitch = params.twitchImpulse;

    this.group.position.copy(params.position);
    const model = this.lureModels[this.activeLureId];
    const spec = LURES[this.activeLureId];

    // Baseline orientation (nose points along headingYaw)
    this.group.rotation.set(0, params.headingYaw, 0);
    model.rotation.set(0, 0, 0);

    if (params.isSubmerged) {
      if (spec.actionStyle === 'wobble') {
        // Deep-diver crankbait: tight nose-down shaking wobble + swaying treble hooks
        const freq = 14 + speed * 14;
        const amp = 0.09 + speed * 0.27 + twitch * 0.24;
        model.rotation.x = 0.28 + speed * 0.26;
        model.rotation.y = Math.sin(t * freq) * amp;
        model.rotation.z = Math.cos(t * freq) * amp * 0.85;

        const hookSway = Math.sin(t * freq - 0.85) * (0.12 + speed * 0.34 + twitch * 0.38);
        this.crankHooks[0].rotation.z = hookSway;
        this.crankHooks[0].rotation.x = Math.cos(t * freq - 0.5) * 0.14 * speed;
        this.crankHooks[1].rotation.z = Math.sin(t * freq - 1.55) * (0.18 + speed * 0.42 + twitch * 0.44);
        this.crankHooks[1].rotation.x = -0.22 - speed * 0.18;
      } else if (spec.actionStyle === 'flash') {
        // Bucktail spinner: high-RPM curved silver willow strobe + breathing layered bucktail
        const rpmDelta = dt * (18 + speed * 40 + twitch * 24);
        this.bladeAngle += rpmDelta;
        this.spinnerAssembly.rotation.z = this.bladeAngle;
        // Strobe glint intensifies whenever the concave face aligns with light/camera angles
        const strobe = Math.pow(Math.abs(Math.cos(this.bladeAngle * 2.0)), 6.0);
        this.spinnerBladeMat.emissiveIntensity = 0.1 + strobe * (0.75 + speed * 0.7);

        const pulse = 1.0 + Math.sin(t * (7 + speed * 6)) * 0.11 - speed * 0.24;
        this.bucktailSkirt.scale.set(pulse, pulse, 1.0 + speed * 0.18);
        model.rotation.z = Math.sin(t * 6.5) * 0.07;
        model.rotation.x = 0.04 + (1 - speed) * 0.06;

        // Delicate fluid ripple through individual bucktail tufts & flashabou strands
        for (let i = 0; i < this.bucktailTufts.length; i++) {
          const item = this.bucktailTufts[i];
          const wave = Math.sin(t * (10 + speed * 12) + item.phase);
          item.mesh.rotation.x = item.baseRx * (1.0 - speed * 0.34) + wave * item.amp;
          item.mesh.rotation.y = Math.cos(t * 7.5 + item.phase) * item.amp * 0.55;
        }
      } else if (spec.actionStyle === 'slash') {
        // Suspending jerkbait: crisp darting sideways slash & belly roll + trailing treble sway
        model.rotation.y = Math.sin(t * 16) * (0.05 + twitch * 0.72);
        model.rotation.z = Math.sin(t * 12) * (0.04 + twitch * 0.65);
        model.rotation.x = 0.05 + twitch * 0.12;

        for (let i = 0; i < this.jerkHooks.length; i++) {
          const lag = i * 0.65 + 0.55;
          this.jerkHooks[i].rotation.z = Math.sin(t * 12 - lag) * (0.09 + twitch * 0.45 + speed * 0.16);
          this.jerkHooks[i].rotation.x = (i === 2 ? -0.25 : 0) + Math.cos(t * 14 - lag) * 0.08 * (0.3 + twitch);
        }
      } else if (spec.actionStyle === 'kick') {
        // 4-segment articulated swimbait: chained sinusoidal gaspereau swimming wave
        const freq = 7.5 + speed * 11.5;
        const ampScale = 0.48 + speed * 0.85 + twitch * 0.35;
        model.rotation.z = Math.sin(t * freq * 0.5) * (0.08 + speed * 0.16);
        model.rotation.y = Math.sin(t * freq) * 0.05 * ampScale;

        this.swimbaitSegments[0].rotation.y = Math.sin(t * freq - 0.35) * 0.08 * ampScale;
        this.swimbaitSegments[1].rotation.y = Math.sin(t * freq - 1.15) * 0.19 * ampScale;
        this.swimbaitSegments[2].rotation.y = Math.sin(t * freq - 2.05) * 0.32 * ampScale;
        this.swimbaitSegments[3].rotation.y = Math.sin(t * freq - 2.85) * 0.44 * ampScale;
        this.swimbaitSegments[3].rotation.z = Math.cos(t * freq - 2.85) * 0.12 * ampScale;
      } else if (spec.actionStyle === 'hop') {
        // Bottom crawler: pendulum brass sinker sway + chained 10-segment sinusoidal wriggle
        this.bottomSinkerPivot.rotation.x = -0.10 - speed * 0.45 - twitch * 0.38 + Math.sin(t * 4.5) * 0.05;
        this.bottomSinkerPivot.rotation.z = Math.sin(t * 3.8) * 0.08;

        const wFreq = 6.2 + speed * 5.0 + twitch * 6.0;
        for (let i = 0; i < this.wormSegments.length; i++) {
          const seg = this.wormSegments[i];
          const phase = t * wFreq - i * 0.68;
          const ramp = 0.04 + (i / this.wormSegments.length) * (0.14 + twitch * 0.10);
          seg.rotation.y = WORM_REST[i][1] + Math.sin(phase) * ramp;
          seg.rotation.x = WORM_REST[i][0] + Math.cos(phase * 0.72 + 0.5) * ramp * 0.48;
        }
      }
    }

    this.smallBlade.rotation.z = this.bladeAngle * 1.3;
    for (const s of this.softTails) {
      s.mesh.rotation.x = Math.sin(t * (5 + speed * 9) + s.phase) * s.amp * (0.6 + twitch * 1.6);
      s.mesh.rotation.y = Math.cos(t * 4.2 + s.phase * 1.7) * s.amp * 0.8;
    }

    // Update world matrices so line tie & bubble emitters align accurately to the sculpted model
    this.group.updateMatrixWorld(true);

    // Emit subtle underwater cavitation micro-bubbles while submerged
    if (params.isSubmerged && dt > 0) {
      const twitchBurst = twitch > 0.35 && this.prevTwitchImpulse <= 0.35;
      if (spec.actionStyle === 'flash') {
        const rate = 7 + speed * 26;
        this.bubbleSpawnAccum += dt * rate;
        while (this.bubbleSpawnAccum >= 1) {
          this.bubbleSpawnAccum -= 1;
          this.tmpVecA.set(
            Math.cos(this.bladeAngle) * 0.11,
            Math.sin(this.bladeAngle) * 0.11,
            0.05
          );
          model.localToWorld(this.tmpVecA);
          this.spawnBubble(this.tmpVecA, 0.7 + speed, 0.85);
        }
      } else if (spec.actionStyle === 'wobble' && speed > 0.08) {
        this.bubbleSpawnAccum += dt * (4 + speed * 14);
        while (this.bubbleSpawnAccum >= 1) {
          this.bubbleSpawnAccum -= 1;
          const side = Math.random() > 0.5 ? 0.055 : -0.055;
          this.tmpVecA.set(side, -0.095, 0.28);
          model.localToWorld(this.tmpVecA);
          this.spawnBubble(this.tmpVecA, 0.5 + speed * 0.8, 0.82);
        }
      } else if (spec.actionStyle === 'slash' && (twitchBurst || twitch > 0.22)) {
        const burstCount = twitchBurst ? 7 : 1;
        this.bubbleSpawnAccum += twitchBurst ? 0 : dt * twitch * 14;
        const count = twitchBurst ? burstCount : this.bubbleSpawnAccum >= 1 ? Math.floor(this.bubbleSpawnAccum) : 0;
        if (!twitchBurst) this.bubbleSpawnAccum -= count;
        for (let b = 0; b < count; b++) {
          this.tmpVecA.set((Math.random() - 0.5) * 0.06, -0.05, 0.25);
          model.localToWorld(this.tmpVecA);
          this.spawnBubble(this.tmpVecA, 1.35, 0.95);
        }
      } else if (spec.actionStyle === 'kick' && speed > 0.12) {
        this.bubbleSpawnAccum += dt * (2.5 + speed * 9);
        while (this.bubbleSpawnAccum >= 1) {
          this.bubbleSpawnAccum -= 1;
          this.tmpVecA.set(0, 0, -0.05);
          this.swimbaitSegments[3].localToWorld(this.tmpVecA);
          this.spawnBubble(this.tmpVecA, 0.45 + speed * 0.6, 0.72);
        }
      } else if (spec.actionStyle === 'hop' && (this.siltPuffAge < 0.45 || twitchBurst)) {
        this.bubbleSpawnAccum += dt * 7;
        if (twitchBurst || this.bubbleSpawnAccum >= 1) {
          this.bubbleSpawnAccum = 0;
          this.tmpVecA.set((Math.random() - 0.5) * 0.08, -0.10, 0.15);
          model.localToWorld(this.tmpVecA);
          this.spawnBubble(this.tmpVecA, 0.4, 0.76);
        }
      }
    }
    this.prevTwitchImpulse = twitch;
    this.updateBubbles(dt, t);

    // Animate layered multi-puff silt cloud plume
    this.siltPuffAge += dt;
    for (let i = 0; i < this.siltPuffs.length; i++) {
      const puff = this.siltPuffs[i];
      const localAge = this.siltPuffAge - puff.delay;
      if (localAge >= 0 && localAge < puff.life) {
        const p = localAge / puff.life;
        const easeOut = 1 - Math.pow(1 - p, 2.2);
        puff.sprite.visible = true;
        const s = THREE.MathUtils.lerp(puff.baseScale, puff.maxScale, easeOut);
        puff.sprite.scale.set(s * 1.4, s * 0.72, 1);
        puff.sprite.position.set(
          puff.seedX + puff.velocity.x * easeOut * 1.4,
          puff.seedY + puff.velocity.y * easeOut * 1.5,
          puff.seedZ + puff.velocity.z * easeOut * 1.8
        );
        puff.material.rotation += dt * puff.rotSpeed;
        const fadeIn = Math.min(1, p * 6.5);
        puff.material.opacity = fadeIn * (1 - p) * 0.36;
      } else {
        puff.sprite.visible = false;
        puff.material.opacity = 0;
      }
    }

    if (this.previewOnly || !this.lineMesh) return;

    // Update catenary fishing line connecting rod tip directly to active lure's nose line-tie loop
    const posAttr = this.lineMesh.geometry.getAttribute('position') as THREE.BufferAttribute;
    this.tmpVecB.copy(this.tiePoints[this.activeLureId]);
    model.localToWorld(this.tmpVecB);

    const start = params.rodTip;
    const end = this.tmpVecB;
    const sag = (1 - Math.min(1, params.lineTightness)) * 0.85;

    let entryFound = false;
    let entryX = 0;
    let entryZ = 0;

    for (let i = 0; i <= this.lineSegments; i++) {
      const u = i / this.lineSegments;
      this.tmpVecC.lerpVectors(start, end, u);
      this.tmpVecC.y -= Math.sin(u * Math.PI) * sag;
      posAttr.setXYZ(i, this.tmpVecC.x, this.tmpVecC.y, this.tmpVecC.z);

      if (i > 0 && !entryFound) {
        const prevY = this.tmpPrevPt.y;
        const currY = this.tmpVecC.y;
        if (prevY >= 0 && currY < 0) {
          const frac = prevY / Math.max(1e-5, prevY - currY);
          entryX = THREE.MathUtils.lerp(this.tmpPrevPt.x, this.tmpVecC.x, frac);
          entryZ = THREE.MathUtils.lerp(this.tmpPrevPt.z, this.tmpVecC.z, frac);
          entryFound = true;
        }
      }
      this.tmpPrevPt.copy(this.tmpVecC);
    }
    posAttr.needsUpdate = true;

    // Update fishing-line surface V-wake chevron mesh, shader wakeState, and rooster-tail spray
    const currentSpd = params.currentSpeed ?? 0;
    if (entryFound && params.isSubmerged && params.lineTightness > 0.1) {
      let vx = -currentSpd * 0.55;
      let vz = 0;
      if (this.hasPrevLineEntry && dt > 0.001) {
        vx = (entryX - this.prevLineEntry.x) / dt - currentSpd * 0.55;
        vz = (entryZ - this.prevLineEntry.y) / dt;
      }
      this.prevLineEntry.set(entryX, entryZ);
      this.hasPrevLineEntry = true;

      const sliceSpeed = Math.hypot(vx, vz);
      const lineLenDist = Math.hypot(entryX, entryZ);
      const isValidSurface = lineLenDist > 1.2 && lineLenDist < 90;

      if (isValidSurface) {
        if (sliceSpeed > 0.18) {
          const tx = vx / sliceSpeed;
          const tz = vz / sliceSpeed;
          const blend = Math.min(1, dt * 8.5);
          this.smoothWakeDir.x = THREE.MathUtils.lerp(this.smoothWakeDir.x, tx, blend);
          this.smoothWakeDir.y = THREE.MathUtils.lerp(this.smoothWakeDir.y, tz, blend);
          const norm = this.smoothWakeDir.length();
          if (norm > 1e-4) this.smoothWakeDir.divideScalar(norm);
        }

        // Subtle intensity scaled to thin fishing line slicing through the surface
        const targetIntensity = Math.min(
          0.78,
          Math.max(
            params.retrieveSpeed * 0.42 * params.lineTightness,
            Math.min(0.78, Math.max(0, sliceSpeed - 0.28) * 0.26) * (0.4 + 0.6 * params.lineTightness),
            twitch * 0.42
          )
        );
        this.smoothWakeIntensity = THREE.MathUtils.lerp(
          this.smoothWakeIntensity,
          targetIntensity,
          Math.min(1, dt * 9.0)
        );

        const active = this.smoothWakeIntensity > 0.04;
        this.lineWakeState.active = active;
        this.lineWakeState.x = entryX;
        this.lineWakeState.z = entryZ;
        this.lineWakeState.dirX = this.smoothWakeDir.x;
        this.lineWakeState.dirZ = this.smoothWakeDir.y;
        this.lineWakeState.intensity = this.smoothWakeIntensity;

        this.lineWakeMesh.visible = active && this.group.visible;
        if (this.lineWakeMesh.visible) {
          this.lineWakeMesh.position.set(entryX, 0.055, entryZ);
          this.lineWakeMesh.rotation.y = Math.atan2(-this.smoothWakeDir.x, -this.smoothWakeDir.y);
          const scaleW = 0.45 + this.smoothWakeIntensity * 0.48;
          const scaleL = 0.48 + this.smoothWakeIntensity * 0.62;
          this.lineWakeMesh.scale.set(scaleW, 1, scaleL);
          this.lineWakeMat.opacity = Math.min(0.46, this.smoothWakeIntensity * 0.48);
        }

        // Delicate micro-spray only during fast slicing runs
        if (this.group.visible && sliceSpeed > 2.4) {
          const rate = 4 + this.smoothWakeIntensity * 10;
          this.lineSprayAccum += dt * rate;
          const spAttr = this.lineSprayPoints.geometry.getAttribute('position') as THREE.BufferAttribute;
          let sDirty = false;
          while (this.lineSprayAccum >= 1) {
            this.lineSprayAccum -= 1;
            const i = this.lineSprayCursor++ % this.lineSprayCount;
            const side = Math.random() > 0.5 ? 1 : -1;
            const rx = -this.smoothWakeDir.y * side;
            const rz = this.smoothWakeDir.x * side;
            spAttr.setXYZ(i, entryX + rx * 0.03, 0.04, entryZ + rz * 0.03);
            const spread = 0.16 + Math.random() * 0.26;
            this.lineSprayVelocities[i * 3] = -this.smoothWakeDir.x * (0.2 + Math.random() * 0.4) + rx * spread;
            this.lineSprayVelocities[i * 3 + 1] = 0.35 + Math.random() * 0.55;
            this.lineSprayVelocities[i * 3 + 2] = -this.smoothWakeDir.y * (0.2 + Math.random() * 0.4) + rz * spread;
            this.lineSprayAges[i] = 0;
            this.lineSprayLives[i] = 0.2 + Math.random() * 0.18;
            sDirty = true;
          }
          if (sDirty) spAttr.needsUpdate = true;
        }
      } else {
        this.fadeOutLineWake(dt);
      }
    } else {
      this.hasPrevLineEntry = false;
      this.fadeOutLineWake(dt);
    }

    // Advance rooster-tail line spray droplets
    const spPos = this.lineSprayPoints.geometry.getAttribute('position') as THREE.BufferAttribute;
    let sprayMoved = false;
    for (let i = 0; i < this.lineSprayCount; i++) {
      if (this.lineSprayAges[i] < this.lineSprayLives[i]) {
        this.lineSprayAges[i] += dt;
        const idx = i * 3;
        this.lineSprayVelocities[idx + 1] -= 10.5 * dt;
        const nx = spPos.getX(i) + this.lineSprayVelocities[idx] * dt;
        const ny = spPos.getY(i) + this.lineSprayVelocities[idx + 1] * dt;
        const nz = spPos.getZ(i) + this.lineSprayVelocities[idx + 2] * dt;
        if (this.lineSprayAges[i] >= this.lineSprayLives[i] || ny < -0.05) {
          spPos.setY(i, -20);
          this.lineSprayAges[i] = 99;
        } else {
          spPos.setXYZ(i, nx, ny, nz);
        }
        sprayMoved = true;
      }
    }
    if (sprayMoved) spPos.needsUpdate = true;
  }

  private fadeOutLineWake(dt: number): void {
    this.smoothWakeIntensity = Math.max(0, this.smoothWakeIntensity - dt * 4.5);
    this.lineWakeState.intensity = this.smoothWakeIntensity;
    this.lineWakeState.active = this.smoothWakeIntensity > 0.04;
    if (this.lineWakeState.active && this.group.visible) {
      this.lineWakeMat.opacity = Math.min(0.46, this.smoothWakeIntensity * 0.48);
    } else {
      this.lineWakeMesh.visible = false;
      this.lineWakeMat.opacity = 0;
    }
  }

  public setVisible(visible: boolean): void {
    this.group.visible = visible;
    if (this.lineMesh) this.lineMesh.visible = visible;
    if (this.bubblePoints) this.bubblePoints.visible = visible;
    if (!this.previewOnly) {
      this.lineSprayPoints.visible = visible;
      if (!visible) {
        this.lineWakeMesh.visible = false;
        this.lineWakeMat.opacity = 0;
        this.smoothWakeIntensity = 0;
        this.hasPrevLineEntry = false;
        this.lineWakeState.active = false;
        this.lineWakeState.intensity = 0;
      }
    }
  }
}
