import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { getMarineCarpetPBR } from '../utils/AssetTextures';
import { createBoatDecalTexture } from '../utils/ProceduralTextures';
import { getWaterWaveHeight } from './Environment';
import { mergeStatic } from '../render/mergeStatic';

/** Box with a small rolled edge. Real panels catch a highlight along their edges; razor-sharp boxes don't. */
function softBox(w: number, h: number, d: number, radius = 0.01): THREE.BufferGeometry {
  return new RoundedBoxGeometry(w, h, d, 1, Math.min(radius, Math.min(w, h, d) * 0.35));
}

interface BoatMaterials {
  redPaint: THREE.MeshPhysicalMaterial;
  redAccent: THREE.MeshPhysicalMaterial;
  aluRaw: THREE.MeshStandardMaterial;
  aluAnodized: THREE.MeshStandardMaterial;
  chrome: THREE.MeshStandardMaterial;
  brushedSteel: THREE.MeshStandardMaterial;
  rubRail: THREE.MeshStandardMaterial;
  matteBlack: THREE.MeshStandardMaterial;
  glossBlack: THREE.MeshPhysicalMaterial;
  darkCharcoal: THREE.MeshStandardMaterial;
  carpet: THREE.MeshStandardMaterial;
  crimsonVinyl: THREE.MeshStandardMaterial;
  charcoalVinyl: THREE.MeshStandardMaterial;
  silverStripe: THREE.MeshStandardMaterial;
  creamGel: THREE.MeshPhysicalMaterial;
}

interface HullStation {
  u: number;
  zBase: number;
  zKeel: number;
  zSheer: number;
  halfBeamChine: number;
  halfBeamSheer: number;
  keelY: number;
  chineY: number;
  sheerY: number;
}

/**
 * Red Lowe Stinger mod-V aluminum bass boat, modeled on the real one: blunt bow with the
 * chine crease rising to the gunwale, cream starboard console, three seats abreast plus a
 * raised rear chair, Mercury outboard and a bow-mount trolling motor.
 * The bow points toward +Z, which puts starboard on -X.
 */
export class LoweBoat {
  public readonly group = new THREE.Group();
  public readonly hullGroup = new THREE.Group();
  public readonly rodPivot = new THREE.Group();
  public readonly reelHandlePivot = new THREE.Group();

  private readonly rodSegments = 18;
  private readonly rodRadialSegs = 8;
  private readonly rodLen = 2.28;
  private rodMesh!: THREE.Mesh;
  private rodPoints: THREE.Vector3[] = [];
  private rodTipLocal = new THREE.Vector3(0.45, 2.2, 4.1);
  private rodMat!: THREE.MeshStandardMaterial;

  // Dynamic Fuji ceramic line guides mounted along the flexing rod spine
  private readonly guideFractions = [0.15, 0.26, 0.37, 0.48, 0.59, 0.71, 0.84, 1.0];
  private readonly rodGuides: THREE.Group[] = [];
  private readonly rodUpVec = new THREE.Vector3(0, 1, 0);
  private readonly rodRefUp = new THREE.Vector3(0, 1, 0);
  private readonly tmpTangent = new THREE.Vector3();
  private readonly tmpSide = new THREE.Vector3();
  private readonly tmpNormal = new THREE.Vector3();
  private readonly tmpBasis = new THREE.Matrix4();

  private propMesh!: THREE.Group;
  private trollingProp!: THREE.Group;
  private lowranceScreenCtx!: CanvasRenderingContext2D;
  private lowranceTexture!: THREE.CanvasTexture;

  private pitchVel = 0;
  private rollVel = 0;
  private swayYaw = 0;
  private rodBend = 0;
  private rodCharge = 0;
  private rodSidePull = 0;
  private rodLift = 0;

  private seatParts?: {
    back: THREE.BufferGeometry;
    cushion: THREE.BufferGeometry;
    backMat: THREE.Material;
    cushionMat: THREE.Material;
    frameMat: THREE.Material;
  };

  private readonly mats: BoatMaterials;
  private readonly stations: HullStation[];

  constructor() {
    this.mats = this.createMaterials();
    this.stations = this.computeHullStations();

    this.buildHull();
    this.buildDecksAndLockers();
    this.buildSideConsoleAndSeats();
    this.buildTrollingMotorAndElectronics();
    this.buildMercuryOutboard();
    this.buildCastingRod();

    mergeStatic(this.hullGroup, [this.rodPivot, this.reelHandlePivot, this.propMesh, this.trollingProp]);
    this.group.add(this.hullGroup);
    // Sits about 0.2 m into the water, like the loaded boat does
    this.group.position.set(0, -0.07, 0);
  }

  private createMaterials(): BoatMaterials {
    const carpetPBR = getMarineCarpetPBR(3, 3);
    const vinylTex = this.createVinylTexture('#b41622', '#8f0f19');
    const charcoalVinylTex = this.createVinylTexture('#282d34', '#1a1e23');

    return {
      redPaint: new THREE.MeshPhysicalMaterial({
        color: '#bf111e',
        metalness: 0.35,
        roughness: 0.3,
        clearcoat: 0.8,
        clearcoatRoughness: 0.11,
      }),
      redAccent: new THREE.MeshPhysicalMaterial({
        color: '#d91625',
        metalness: 0.52,
        roughness: 0.22,
        clearcoat: 0.9,
        clearcoatRoughness: 0.14,
      }),
      aluRaw: new THREE.MeshStandardMaterial({
        color: '#cbd2d9',
        metalness: 0.85,
        roughness: 0.3,
      }),
      aluAnodized: new THREE.MeshStandardMaterial({
        color: '#b0b8c2',
        metalness: 0.8,
        roughness: 0.28,
      }),
      chrome: new THREE.MeshStandardMaterial({
        color: '#edf2f7',
        metalness: 0.96,
        roughness: 0.12,
      }),
      brushedSteel: new THREE.MeshStandardMaterial({
        color: '#8f99a4',
        metalness: 0.86,
        roughness: 0.27,
      }),
      rubRail: new THREE.MeshStandardMaterial({
        color: '#141619',
        roughness: 0.74,
        metalness: 0.12,
      }),
      matteBlack: new THREE.MeshStandardMaterial({
        color: '#181b20',
        roughness: 0.54,
        metalness: 0.32,
      }),
      glossBlack: new THREE.MeshPhysicalMaterial({
        color: '#0f1114',
        metalness: 0.44,
        roughness: 0.13,
        clearcoat: 1.0,
        clearcoatRoughness: 0.08,
      }),
      darkCharcoal: new THREE.MeshStandardMaterial({
        color: '#23272d',
        roughness: 0.66,
        metalness: 0.14,
      }),
      carpet: new THREE.MeshStandardMaterial({
        map: carpetPBR.map,
        normalMap: carpetPBR.normalMap,
        normalScale: new THREE.Vector2(0.85, 0.85),
        roughness: 0.95,
        metalness: 0.02,
      }),
      crimsonVinyl: new THREE.MeshPhysicalMaterial({
        map: vinylTex,
        roughness: 0.48,
        metalness: 0.05,
        clearcoat: 0.22,
        clearcoatRoughness: 0.45,
      }),
      charcoalVinyl: new THREE.MeshPhysicalMaterial({
        map: charcoalVinylTex,
        roughness: 0.54,
        metalness: 0.05,
        clearcoat: 0.18,
        clearcoatRoughness: 0.52,
      }),
      creamGel: new THREE.MeshPhysicalMaterial({
        color: '#cfcabd',
        roughness: 0.42,
        clearcoat: 0.35,
        clearcoatRoughness: 0.3,
      }),
      silverStripe: new THREE.MeshStandardMaterial({
        color: '#dde3ea',
        metalness: 0.88,
        roughness: 0.22,
      }),
    };
  }

  private computeHullStations(): HullStation[] {
    // 18 longitudinal stations clustered cleanly around the curving Mod-V bow stem
    const uList = [
      0.0, 0.06, 0.14, 0.24, 0.35, 0.46, 0.56, 0.64, 0.71,
      0.77, 0.82, 0.865, 0.905, 0.94, 0.966, 0.984, 0.994, 1.0,
    ];
    const zStern = -2.44;
    const zBowSheer = 2.66;
    const zLen = zBowSheer - zStern;

    return uList.map((u) => {
      const zBase = zStern + u * zLen;
      // Raked stem: sheer leads keel forward in the bow for classic aluminum bass boat silhouette
      const bowRake = Math.pow(Math.max(0, (u - 0.64) / 0.36), 2.0);
      const zKeel = zBase + bowRake * 0.05;
      const zSheer = zBase + (u < 0.04 ? (0.04 - u) * -0.55 : bowRake * 0.02);

      // Planform beam profile (~2.12m full beam midship, gentle stern tuck, blunt mod-V nose)
      let hb: number;
      if (u < 0.08) {
        const s = u / 0.08;
        hb = 0.97 + 0.085 * Math.sin(s * Math.PI * 0.5);
      } else if (u <= 0.56) {
        hb = 1.055;
      } else {
        const q = (u - 0.56) / 0.44;
        hb = 1.055 - 0.64 * Math.pow(q, 1.9);
      }

      // Flared Mod-V topsides (more flare in forward entry to deflect spray)
      const flare = 0.042;
      const halfBeamSheer = Math.max(0.016, hb + flare * Math.min(1, hb / 0.35));
      // Sweeping bass boat sheerline rising smoothly to bow peak
      const sheerY =
        0.55 +
        0.025 * Math.sin(Math.min(1, u / 0.6) * Math.PI * 0.5) +
        0.15 * Math.pow(Math.max(0, (u - 0.46) / 0.54), 1.85);

      // The chine climbs to the gunwale two-thirds of the way forward, so ahead of the
      // crease the bottom panel itself sweeps up to the deck
      const qChine = THREE.MathUtils.clamp((u - 0.44) / 0.4, 0, 1);
      const chineY = THREE.MathUtils.lerp(-0.01, sheerY - 0.075, Math.pow(qChine, 1.4));
      const halfBeamChine = THREE.MathUtils.lerp(hb - 0.015, halfBeamSheer, qChine * qChine);

      // Shallow V aft, sweeping up to a blunt nose
      const qKeel = Math.max(0, (u - 0.5) / 0.5);
      const keelY = -0.19 + (sheerY + 0.075) * Math.pow(qKeel, 2.2);

      return { u, zBase, zKeel, zSheer, halfBeamChine, halfBeamSheer, keelY, chineY, sheerY };
    });
  }

  private sampleBottomPoint(st: HullStation, s: number, inset = 0): THREE.Vector3 {
    // s in [-1..+1]: -1 = port chine, 0 = keel, +1 = starboard chine
    const absS = Math.abs(s);
    const sign = s < 0 ? -1 : 1;
    const xMag = Math.max(0, (st.halfBeamChine - inset) * absS);
    const x = sign * xMag;

    // Slight Mod-V pad concavity + 2 crisp longitudinal spray strakes per side
    let strakeDrop = 0;
    if (inset === 0 && st.u < 0.94) {
      const fade = 1 - Math.pow(Math.max(0, (st.u - 0.65) / 0.29), 1.8);
      const s1 = Math.max(0, 1 - Math.abs(absS - 0.42) / 0.09);
      const s2 = Math.max(0, 1 - Math.abs(absS - 0.74) / 0.085);
      strakeDrop = (s1 * 0.018 + s2 * 0.016) * fade;
    }

    const vRise = Math.pow(absS, 1.08);
    const y = THREE.MathUtils.lerp(st.keelY, st.chineY, vRise) - strakeDrop + inset * 0.35;
    const z = THREE.MathUtils.lerp(st.zKeel, st.zBase, Math.pow(absS, 0.85));
    return new THREE.Vector3(x, y, z);
  }

  private sampleTopsidePoint(
    st: HullStation,
    side: -1 | 1,
    t: number,
    inset = 0
  ): THREE.Vector3 {
    // t in [0..1]: 0 = chine, 1 = sheerline
    const hb = THREE.MathUtils.lerp(st.halfBeamChine, st.halfBeamSheer, Math.pow(t, 0.92));
    // Subtle outward bow tumblehome/belly contour
    const belly = Math.sin(t * Math.PI) * 0.022 * Math.min(1, st.halfBeamSheer / 0.45);
    const x = side * Math.max(0.004, hb + belly - inset);
    const y = THREE.MathUtils.lerp(st.chineY, st.sheerY, t);
    const z = THREE.MathUtils.lerp(st.zBase, st.zSheer, t) - (inset > 0 && st.u > 0.85 ? inset * 0.7 : 0);
    return new THREE.Vector3(x, y, z);
  }

  private buildLoftedSurface(
    grid: THREE.Vector3[][],
    flipWinding: boolean,
    uCoords?: number[][],
    vCoords?: number[][]
  ): THREE.BufferGeometry {
    const rows = grid.length;
    const cols = grid[0].length;
    const positions: number[] = [];
    const uvs: number[] = [];
    const indices: number[] = [];

    for (let i = 0; i < rows; i++) {
      for (let j = 0; j < cols; j++) {
        const p = grid[i][j];
        positions.push(p.x, p.y, p.z);
        const uu = uCoords ? uCoords[i][j] : i / Math.max(1, rows - 1);
        const vv = vCoords ? vCoords[i][j] : j / Math.max(1, cols - 1);
        uvs.push(uu, vv);
      }
    }

    for (let i = 0; i < rows - 1; i++) {
      for (let j = 0; j < cols - 1; j++) {
        const a = i * cols + j;
        const b = i * cols + (j + 1);
        const c = (i + 1) * cols + (j + 1);
        const d = (i + 1) * cols + j;
        if (!flipWinding) {
          indices.push(a, b, d, b, c, d);
        } else {
          indices.push(a, d, b, b, d, c);
        }
      }
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    geo.setIndex(indices);
    geo.computeVertexNormals();
    return geo;
  }

  private innerHalfBeamAtZ(z: number): number {
    // Interpolate inner sheer/deck half-beam at any Z for watertight decks & splashwell
    const wallThick = 0.048;
    const st = this.stations;
    if (z <= st[0].zBase) return st[0].halfBeamSheer - wallThick;
    if (z >= st[st.length - 1].zBase) return Math.max(0.02, st[st.length - 1].halfBeamSheer - wallThick);
    for (let i = 0; i < st.length - 1; i++) {
      if (z >= st[i].zBase && z <= st[i + 1].zBase) {
        const t = (z - st[i].zBase) / Math.max(0.0001, st[i + 1].zBase - st[i].zBase);
        const hb = THREE.MathUtils.lerp(st[i].halfBeamSheer, st[i + 1].halfBeamSheer, t);
        return Math.max(0.02, hb - wallThick);
      }
    }
    return 0.98;
  }

  private sheerYAtZ(z: number): number {
    const st = this.stations;
    if (z <= st[0].zBase) return st[0].sheerY;
    if (z >= st[st.length - 1].zBase) return st[st.length - 1].sheerY;
    for (let i = 0; i < st.length - 1; i++) {
      if (z >= st[i].zBase && z <= st[i + 1].zBase) {
        const t = (z - st[i].zBase) / Math.max(0.0001, st[i + 1].zBase - st[i].zBase);
        return THREE.MathUtils.lerp(st[i].sheerY, st[i + 1].sheerY, t);
      }
    }
    return 0.58;
  }

  private buildHull(): void {
    // 18 cross-section points split cleanly across materials:
    //   Lower aluminum hull: 10 pts (-1..+1 with sharp spray strakes)
    //   Port red topside: 4 pts (chine -> sheer)
    //   Stbd red topside: 4 pts (chine -> sheer)
    const bottomS = [-1.0, -0.78, -0.66, -0.45, -0.34, 0.34, 0.45, 0.66, 0.78, 1.0];
    // Include keel cleanly right at index 5
    const bottomCoords = [-1.0, -0.76, -0.68, -0.44, -0.18, 0.0, 0.18, 0.44, 0.72, 1.0];
    void bottomS;

    const lowerOuterGrid: THREE.Vector3[][] = [];
    const portTopGrid: THREE.Vector3[][] = [];
    const stbdTopGrid: THREE.Vector3[][] = [];
    const portInnerGrid: THREE.Vector3[][] = [];
    const stbdInnerGrid: THREE.Vector3[][] = [];

    const topTs = [0.0, 0.32, 0.68, 1.0];
    const wallInset = 0.048;

    for (const st of this.stations) {
      lowerOuterGrid.push(bottomCoords.map((s) => this.sampleBottomPoint(st, s, 0)));
      // Walk port topside top->bottom so winding matches outer normal (-X)
      portTopGrid.push(topTs.slice().reverse().map((t) => this.sampleTopsidePoint(st, -1, t, 0)));
      // Walk stbd topside bottom->top so winding matches outer normal (+X)
      stbdTopGrid.push(topTs.map((t) => this.sampleTopsidePoint(st, 1, t, 0)));

      // Inner hull walls down to cockpit deck level (y = 0.22)
      portInnerGrid.push(
        topTs
          .slice()
          .reverse()
          .map((t) => {
            const p = this.sampleTopsidePoint(st, -1, t, wallInset);
            p.y = Math.max(0.22, p.y);
            return p;
          })
      );
      stbdInnerGrid.push(
        topTs.map((t) => {
          const p = this.sampleTopsidePoint(st, 1, t, wallInset);
          p.y = Math.max(0.22, p.y);
          return p;
        })
      );
    }

    const lowerHullMesh = new THREE.Mesh(
      this.buildLoftedSurface(lowerOuterGrid, false),
      this.mats.redPaint
    );
    lowerHullMesh.castShadow = true;
    lowerHullMesh.receiveShadow = true;
    this.hullGroup.add(lowerHullMesh);

    const portTopMesh = new THREE.Mesh(
      this.buildLoftedSurface(portTopGrid, false),
      this.mats.redPaint
    );
    portTopMesh.castShadow = true;
    portTopMesh.receiveShadow = true;
    this.hullGroup.add(portTopMesh);

    const stbdTopMesh = new THREE.Mesh(
      this.buildLoftedSurface(stbdTopGrid, false),
      this.mats.redPaint
    );
    stbdTopMesh.castShadow = true;
    stbdTopMesh.receiveShadow = true;
    this.hullGroup.add(stbdTopMesh);

    // Inner walls facing inward (flipped winding)
    const portInnerMesh = new THREE.Mesh(
      this.buildLoftedSurface(portInnerGrid, true),
      this.mats.redPaint
    );
    portInnerMesh.receiveShadow = true;
    this.hullGroup.add(portInnerMesh);

    const stbdInnerMesh = new THREE.Mesh(
      this.buildLoftedSurface(stbdInnerGrid, true),
      this.mats.redPaint
    );
    stbdInnerMesh.receiveShadow = true;
    this.hullGroup.add(stbdInnerMesh);

    // Welded seam along both chines
    for (const side of [-1, 1] as const) {
      const chinePts = this.stations.map((st) => this.sampleTopsidePoint(st, side, 0.04, -0.008));
      const chineCurve = new THREE.CatmullRomCurve3(chinePts);
      const chineTrim = new THREE.Mesh(
        new THREE.TubeGeometry(chineCurve, 60, 0.008, 6, false),
        this.mats.redPaint
      );
      this.hullGroup.add(chineTrim);
    }

    // Sloped aluminum transom closing stern cleanly
    const stern = this.stations[0];
    const transomShape = new THREE.Shape();
    transomShape.moveTo(0, stern.keelY);
    transomShape.lineTo(stern.halfBeamChine, stern.chineY);
    transomShape.lineTo(stern.halfBeamSheer, stern.sheerY);
    transomShape.lineTo(-stern.halfBeamSheer, stern.sheerY);
    transomShape.lineTo(-stern.halfBeamChine, stern.chineY);
    transomShape.closePath();

    const transomGeo = new THREE.ExtrudeGeometry(transomShape, {
      depth: 0.11,
      bevelEnabled: true,
      bevelThickness: 0.015,
      bevelSize: 0.012,
      bevelSegments: 2,
    });
    const transomMesh = new THREE.Mesh(transomGeo, this.mats.redPaint);
    transomMesh.position.set(0, 0, stern.zBase - 0.055);
    transomMesh.rotation.x = -0.08; // authentic outboard transom aft rake
    transomMesh.castShadow = true;
    transomMesh.receiveShadow = true;
    this.hullGroup.add(transomMesh);

    // Red stern outer fascia panel above waterline flanking the motor pad
    const sternRedBand = new THREE.Mesh(
      softBox(stern.halfBeamSheer * 1.98, 0.28, 0.04),
      this.mats.redPaint
    );
    sternRedBand.position.set(0, 0.36, stern.zBase - 0.068);
    sternRedBand.rotation.x = -0.08;
    this.hullGroup.add(sternRedBand);

    // Heavy black transom cap plate & tie-down U-bolts
    const transomCap = new THREE.Mesh(
      softBox(stern.halfBeamSheer * 2.01, 0.045, 0.14),
      this.mats.rubRail
    );
    transomCap.position.set(0, stern.sheerY + 0.005, stern.zBase - 0.015);
    this.hullGroup.add(transomCap);

    // Flat nose plate closing the blunt bow
    const nose = this.stations[this.stations.length - 1];
    const noseRing = [
      ...bottomCoords.map((s) => this.sampleBottomPoint(nose, s, 0)),
      this.sampleTopsidePoint(nose, 1, 1, 0),
      this.sampleTopsidePoint(nose, -1, 1, 0),
    ];
    const noseGeo = new THREE.BufferGeometry().setFromPoints(noseRing);
    const noseIdx: number[] = [];
    for (let i = 1; i < noseRing.length - 1; i++) noseIdx.push(0, i, i + 1);
    noseGeo.setIndex(noseIdx);
    noseGeo.computeVertexNormals();
    this.hullGroup.add(new THREE.Mesh(noseGeo, this.mats.redPaint));

    // Winch eye low on the stem
    const stem = this.stations.reduce((a, b) => (Math.abs(b.u - 0.9) < Math.abs(a.u - 0.9) ? b : a));
    const bowEye = new THREE.Mesh(new THREE.TorusGeometry(0.034, 0.009, 10, 24), this.mats.chrome);
    bowEye.rotation.y = Math.PI / 2;
    bowEye.position.set(0, stem.keelY - 0.03, stem.zKeel + 0.01);
    this.hullGroup.add(bowEye);

    // Rolled gunwale cap & heavy black rubber rub-rail with stainless insert
    const sheerLoopPts: THREE.Vector3[] = [];
    for (let i = 0; i < this.stations.length; i++) {
      sheerLoopPts.push(this.sampleTopsidePoint(this.stations[i], -1, 1.0, 0.02));
    }
    for (let i = this.stations.length - 1; i >= 0; i--) {
      sheerLoopPts.push(this.sampleTopsidePoint(this.stations[i], 1, 1.0, 0.02));
    }
    const capCurve = new THREE.CatmullRomCurve3(sheerLoopPts, true);
    const gunwaleCap = new THREE.Mesh(
      new THREE.TubeGeometry(capCurve, 72, 0.036, 8, true),
      this.mats.redPaint
    );
    this.hullGroup.add(gunwaleCap);
    // Black rub rail down each side only; the bow ahead of it is bare painted metal
    for (const side of [-1, 1] as const) {
      const pts = this.stations
        .filter((st) => st.u <= 0.78)
        .map((st) => {
          const q = this.sampleTopsidePoint(st, side, 1.0, -0.02);
          q.y -= 0.03;
          return q;
        });
      const curve = new THREE.CatmullRomCurve3(pts);
      const rail = new THREE.Mesh(new THREE.TubeGeometry(curve, 60, 0.028, 12, false), this.mats.rubRail);
      rail.castShadow = true;
      this.hullGroup.add(rail);
      for (const end of [pts[0], pts[pts.length - 1]]) {
        const endCap = new THREE.Mesh(new THREE.SphereGeometry(0.028, 12, 8), this.mats.rubRail);
        endCap.position.copy(end);
        this.hullGroup.add(endCap);
      }
    }

    // Curved flush hull side decal plates following red topside hull curvature
    this.buildCurvedHullDecal(false);
    this.buildCurvedHullDecal(true);

    // Recessed stern splashwell behind rear casting deck (z: -2.42..-2.02)
    this.buildSplashwell();
  }

  private buildCurvedHullDecal(isPort: boolean): void {
    const side: -1 | 1 = isPort ? -1 : 1;
    // A constant-height band under the gunwale: stripes forward, LOWE badge near the stern
    const decalStations = this.stations.filter((st) => st.u >= 0.05 && st.u <= 0.78);
    const grid: THREE.Vector3[][] = [];
    const uCoords: number[][] = [];
    const vCoords: number[][] = [];
    const rows = [0, 0.25, 0.5, 0.75, 1];
    const zMin = decalStations[0].zBase;
    const zMax = decalStations[decalStations.length - 1].zBase;
    for (const st of decalStations) {
      const frac = (st.zBase - zMin) / (zMax - zMin);
      const pts: THREE.Vector3[] = [];
      const us: number[] = [];
      const vs: number[] = [];
      for (const r of isPort ? [...rows].reverse() : rows) {
        const y = st.sheerY - 0.42 + r * 0.35;
        const t = THREE.MathUtils.clamp((y - st.chineY) / (st.sheerY - st.chineY), 0.02, 0.98);
        pts.push(this.sampleTopsidePoint(st, side, t, -0.006));
        us.push(isPort ? frac : 1 - frac);
        vs.push((THREE.MathUtils.lerp(st.chineY, st.sheerY, t) - st.sheerY + 0.42) / 0.35);
      }
      grid.push(pts);
      uCoords.push(us);
      vCoords.push(vs);
    }

    const decalGeo = this.buildLoftedSurface(grid, false, uCoords, vCoords);
    const decalMat = new THREE.MeshStandardMaterial({
      map: createBoatDecalTexture(isPort),
      transparent: true,
      roughness: 0.25,
      metalness: 0.4,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
    });
    const decalMesh = new THREE.Mesh(decalGeo, decalMat);
    this.hullGroup.add(decalMesh);
  }

  private buildSplashwell(): void {
    // Dropped aluminum self-bailing splashwell box centered at stern transom
    const wellFloor = new THREE.Mesh(
      softBox(1.12, 0.04, 0.44),
      this.mats.aluAnodized
    );
    wellFloor.position.set(0, 0.34, -2.22);
    wellFloor.receiveShadow = true;
    this.hullGroup.add(wellFloor);

    // Front bulkhead separating splashwell from rear casting deck
    const frontWall = new THREE.Mesh(
      softBox(1.12, 0.26, 0.045),
      this.mats.aluAnodized
    );
    frontWall.position.set(0, 0.47, -2.02);
    this.hullGroup.add(frontWall);

    // Side splashwell knees / walls
    for (const sx of [-0.56, 0.56]) {
      const knee = new THREE.Mesh(
        softBox(0.045, 0.26, 0.44),
        this.mats.aluAnodized
      );
      knee.position.set(sx, 0.47, -2.22);
      this.hullGroup.add(knee);

      // Painted rear corner gunwale pods flanking the splashwell
      const podW = 0.42;
      const pod = new THREE.Mesh(
        softBox(podW, 0.22, 0.4),
        this.mats.redPaint
      );
      pod.position.set(sx + (sx > 0 ? podW * 0.5 : -podW * 0.5), 0.48, -2.22);
      pod.receiveShadow = true;
      this.hullGroup.add(pod);
    }

    // Dual aluminum drain scuppers + rigging boot hose entering starboard splashwell wall
    for (const dx of [-0.26, 0.26]) {
      const scupper = new THREE.Mesh(
        new THREE.CylinderGeometry(0.022, 0.022, 0.06, 10),
        this.mats.rubRail
      );
      scupper.rotation.x = Math.PI / 2;
      scupper.position.set(dx, 0.38, -2.43);
      this.hullGroup.add(scupper);
    }

    const riggingCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0.42, 0.42, -2.04),
      new THREE.Vector3(0.32, 0.46, -2.24),
      new THREE.Vector3(0.14, 0.52, -2.44),
      new THREE.Vector3(0.08, 0.58, -2.56),
    ]);
    const riggingTube = new THREE.Mesh(
      new THREE.TubeGeometry(riggingCurve, 18, 0.024, 8, false),
      this.mats.rubRail
    );
    this.hullGroup.add(riggingTube);

    // Stern aluminum reinforcement knee & tie-down rings
    for (const tx of [-0.72, 0.72]) {
      const ring = new THREE.Mesh(
        new THREE.TorusGeometry(0.026, 0.006, 6, 12),
        this.mats.chrome
      );
      ring.position.set(tx, 0.44, -2.49);
      this.hullGroup.add(ring);
    }
  }

  private buildDecksAndLockers(): void {
    // --- Raised Bow Casting Deck (where Angus stands!) ---
    const bowShape = new THREE.Shape();
    const bowSamples = 14;
    bowShape.moveTo(-this.innerHalfBeamAtZ(0.22), 0.22);
    for (let i = 0; i <= bowSamples; i++) {
      const z = THREE.MathUtils.lerp(0.22, 2.02, i / bowSamples);
      bowShape.lineTo(this.innerHalfBeamAtZ(z) - 0.03, z);
    }
    for (let i = bowSamples; i >= 0; i--) {
      const z = THREE.MathUtils.lerp(0.22, 2.02, i / bowSamples);
      bowShape.lineTo(-this.innerHalfBeamAtZ(z) + 0.03, z);
    }
    bowShape.closePath();

    const bowDeckGeo = new THREE.ExtrudeGeometry(bowShape, {
      depth: 0.03, // thin deck: the hull narrows below it, so a deep slab would poke through the bow
      bevelEnabled: true,
      bevelThickness: 0.014,
      bevelSize: 0.012,
      bevelSegments: 2,
    });
    bowDeckGeo.rotateX(Math.PI / 2);
    // Planar top-down UVs for crisp uniform woven marine carpet scale
    this.applyPlanarDeckUVs(bowDeckGeo, 0.72);
    const bowDeck = new THREE.Mesh(bowDeckGeo, this.mats.carpet);
    bowDeck.position.y = 0.62;
    bowDeck.receiveShadow = true;
    bowDeck.castShadow = true;
    this.hullGroup.add(bowDeck);

    // Carpeted riser closing the step down into the cockpit
    const bowRiser = new THREE.Mesh(
      softBox(this.innerHalfBeamAtZ(0.22) * 1.96, 0.35, 0.03),
      this.mats.carpet
    );
    bowRiser.position.set(0, 0.42, 0.225);
    bowRiser.receiveShadow = true;
    this.hullGroup.add(bowRiser);

    // Molded aluminum bow step bulkhead edge trimming the transition into cockpit
    const bowLip = new THREE.Mesh(
      softBox(this.innerHalfBeamAtZ(0.22) * 1.98, 0.036, 0.04),
      this.mats.matteBlack
    );
    bowLip.position.set(0, 0.615, 0.21);
    this.hullGroup.add(bowLip);

    // Small integrated step-up box with hinge leading from cockpit onto bow deck
    const stepBox = new THREE.Mesh(
      softBox(0.46, 0.19, 0.26),
      this.mats.carpet
    );
    stepBox.position.set(-0.04, 0.35, 0.08);
    stepBox.castShadow = true;
    stepBox.receiveShadow = true;
    this.hullGroup.add(stepBox);
    const stepTrim = new THREE.Mesh(
      softBox(0.47, 0.02, 0.27),
      this.mats.matteBlack
    );
    stepTrim.position.set(-0.04, 0.445, 0.08);
    this.hullGroup.add(stepTrim);

    // --- Cockpit Floor ---
    const cockpitFloor = new THREE.Mesh(
      softBox(1.94, 0.08, 1.56),
      this.mats.carpet
    );
    cockpitFloor.position.set(0, 0.25, -0.54);
    cockpitFloor.receiveShadow = true;
    this.hullGroup.add(cockpitFloor);

    // Center cockpit aluminum floor drain plate
    const drain = new THREE.Mesh(
      new THREE.CylinderGeometry(0.042, 0.042, 0.012, 16),
      this.mats.brushedSteel
    );
    drain.position.set(0, 0.292, -0.35);
    this.hullGroup.add(drain);

    // --- Rear Casting Deck (wraparound behind bucket seats, flanking splashwell) ---
    const rearDeck = new THREE.Mesh(
      softBox(1.94, 0.32, 0.78),
      this.mats.carpet
    );
    rearDeck.position.set(0, 0.44, -1.65);
    rearDeck.receiveShadow = true;
    rearDeck.castShadow = true;
    this.hullGroup.add(rearDeck);

    const rearLip = new THREE.Mesh(
      softBox(1.94, 0.03, 0.035),
      this.mats.matteBlack
    );
    rearLip.position.set(0, 0.598, -1.27);
    this.hullGroup.add(rearLip);

    // --- Red bow cap following the sheer across the blunt nose ---
    const capGrid: THREE.Vector3[][] = [];
    for (let i = 0; i <= 10; i++) {
      const z = THREE.MathUtils.lerp(1.98, 2.7, i / 10);
      const half = this.innerHalfBeamAtZ(z) + 0.05;
      const row: THREE.Vector3[] = [];
      for (let j = 0; j <= 12; j++) {
        const f = (j / 12) * 2 - 1;
        row.push(new THREE.Vector3(-f * half, this.sheerYAtZ(z) + 0.022 + 0.02 * (1 - f * f), z));
      }
      capGrid.push(row);
    }
    const bowCap = new THREE.Mesh(this.buildLoftedSurface(capGrid, false), this.mats.redPaint);
    bowCap.receiveShadow = true;
    this.hullGroup.add(bowCap);

    const capTrim = new THREE.Mesh(
      softBox(this.innerHalfBeamAtZ(1.98) * 2 + 0.04, 0.09, 0.03),
      this.mats.redPaint
    );
    capTrim.position.set(0, this.sheerYAtZ(1.98) - 0.018, 1.98);
    this.hullGroup.add(capTrim);

    // --- Bow & Rear Deck Lockers with Raised Trim & Chrome D-Ring Pull Latches ---
    const lockers = [
      { x: -0.62, z: 0.9, w: 0.48, d: 1.12, latchZ: -0.4 },
      { x: 0.62, z: 0.9, w: 0.48, d: 1.12, latchZ: -0.4 },
      { x: 0, z: 0.86, w: 0.62, d: 0.96, latchZ: -0.34 },
      { x: 0, z: 1.56, w: 0.68, d: 0.38, latchZ: -0.26 },
      // Rear casting deck livewells + battery hatch
      { x: -0.58, z: -1.65, w: 0.56, d: 0.56, latchZ: 0.35 },
      { x: 0.0, z: -1.65, w: 0.52, d: 0.56, latchZ: 0.35 },
      { x: 0.58, z: -1.65, w: 0.56, d: 0.56, latchZ: 0.35 },
    ];
    for (const l of lockers) {
      const deckY = l.z < 0 ? 0.6 : 0.628;
      // Recessed black rubber seam frame
      const seam = new THREE.Mesh(
        softBox(l.w, 0.012, l.d),
        this.mats.rubRail
      );
      seam.position.set(l.x, deckY, l.z);
      this.hullGroup.add(seam);

      const lid = new THREE.Mesh(
        softBox(l.w - 0.036, 0.018, l.d - 0.036),
        this.mats.carpet
      );
      lid.position.set(l.x, deckY + 0.004, l.z);
      lid.receiveShadow = true;
      this.hullGroup.add(lid);

      // Chrome recessed D-ring pull latch
      const latch = this.createDRingLatch();
      latch.position.set(l.x, deckY + 0.015, l.z + l.d * l.latchZ);
      this.hullGroup.add(latch);
    }

    // --- Stainless Horned Cleats (2 Bow, 2 Stern) ---
    for (const pos of [
      { x: -this.innerHalfBeamAtZ(1.38) - 0.03, z: 1.38, y: this.sheerYAtZ(1.38) + 0.018, ry: 0.14 },
      { x: this.innerHalfBeamAtZ(1.38) + 0.03, z: 1.38, y: this.sheerYAtZ(1.38) + 0.018, ry: -0.14 },
      { x: -0.95, z: -2.02, y: this.sheerYAtZ(-2.02) + 0.02, ry: 0 },
      { x: 0.95, z: -2.02, y: this.sheerYAtZ(-2.02) + 0.02, ry: 0 },
    ]) {
      const cleat = this.createStainlessCleat();
      cleat.position.set(pos.x, pos.y, pos.z);
      cleat.rotation.y = pos.ry;
      this.hullGroup.add(cleat);
    }

    // --- LED Bow Navigation Lamp (bow is +Z, so port is +X) ---
    const navGroup = new THREE.Group();
    navGroup.position.set(0, 0.76, 2.54);
    const navBody = new THREE.Mesh(
      new THREE.CylinderGeometry(0.048, 0.062, 0.044, 12),
      this.mats.chrome
    );
    navBody.scale.set(1.25, 1, 1.05);
    navGroup.add(navBody);

    const portLens = new THREE.Mesh(
      softBox(0.036, 0.018, 0.036),
      new THREE.MeshStandardMaterial({
        color: '#ff2b2b',
        emissive: '#ff1e1e',
        emissiveIntensity: 1.5,
      })
    );
    portLens.position.set(0.036, 0.004, 0.032);
    portLens.rotation.y = 0.35;
    navGroup.add(portLens);

    const stbdLens = new THREE.Mesh(
      softBox(0.036, 0.018, 0.036),
      new THREE.MeshStandardMaterial({
        color: '#19e66b',
        emissive: '#10d45a',
        emissiveIntensity: 1.5,
      })
    );
    stbdLens.position.set(-0.036, 0.004, 0.032);
    stbdLens.rotation.y = -0.35;
    navGroup.add(stbdLens);
    this.hullGroup.add(navGroup);

    // --- Stern Navigation Anchor Light Pole ---
    const baseSocket = new THREE.Mesh(
      new THREE.CylinderGeometry(0.032, 0.038, 0.02, 12),
      this.mats.chrome
    );
    baseSocket.position.set(0.84, 0.6, -2.26);
    this.hullGroup.add(baseSocket);

    const lightPole = new THREE.Mesh(
      new THREE.CylinderGeometry(0.01, 0.011, 0.78, 10),
      this.mats.chrome
    );
    lightPole.position.set(0.84, 0.99, -2.26);
    this.hullGroup.add(lightPole);

    const lampBase = new THREE.Mesh(
      new THREE.CylinderGeometry(0.024, 0.016, 0.032, 12),
      this.mats.matteBlack
    );
    lampBase.position.set(0.84, 1.38, -2.26);
    this.hullGroup.add(lampBase);

    const lamp = new THREE.Mesh(
      new THREE.CylinderGeometry(0.026, 0.026, 0.055, 14),
      new THREE.MeshStandardMaterial({
        color: '#fff6d6',
        emissive: '#ffcf7a',
        emissiveIntensity: 1.65,
      })
    );
    lamp.position.set(0.84, 1.42, -2.26);
    this.hullGroup.add(lamp);

    const lampCap = new THREE.Mesh(
      new THREE.CylinderGeometry(0.03, 0.028, 0.014, 14),
      this.mats.matteBlack
    );
    lampCap.position.set(0.84, 1.45, -2.26);
    this.hullGroup.add(lampCap);

    // --- Recessed Stainless Drink Holders ---
    for (const dp of [
      { x: -0.78, y: 0.635, z: 0.36 },
      { x: 0.16, y: 0.635, z: 0.34 },
      { x: -0.82, y: 0.606, z: -1.42 },
    ]) {
      this.hullGroup.add(this.createDrinkHolder(dp.x, dp.y, dp.z));
    }

    // --- 2 Strapped Multi-Guide Spare Rods on Port Gunwale ---
    this.buildSpareRods();
  }

  private applyPlanarDeckUVs(geo: THREE.BufferGeometry, scale = 0.65): void {
    const pos = geo.getAttribute('position');
    const uv = geo.getAttribute('uv');
    for (let i = 0; i < pos.count; i++) {
      uv.setXY(i, pos.getX(i) * scale, pos.getZ(i) * scale);
    }
    uv.needsUpdate = true;
  }

  private createDRingLatch(): THREE.Group {
    const g = new THREE.Group();
    const bezel = new THREE.Mesh(
      new THREE.CylinderGeometry(0.034, 0.036, 0.012, 16),
      this.mats.matteBlack
    );
    g.add(bezel);
    const cup = new THREE.Mesh(
      new THREE.CylinderGeometry(0.027, 0.027, 0.014, 16),
      this.mats.chrome
    );
    cup.position.y = 0.002;
    g.add(cup);
    const ring = new THREE.Mesh(
      new THREE.TorusGeometry(0.015, 0.0032, 6, 12, Math.PI),
      this.mats.chrome
    );
    ring.rotation.x = Math.PI / 2;
    ring.position.set(0, 0.011, 0.004);
    g.add(ring);
    return g;
  }

  private createStainlessCleat(): THREE.Group {
    const g = new THREE.Group();
    const base = new THREE.Mesh(
      softBox(0.042, 0.012, 0.1),
      this.mats.chrome
    );
    g.add(base);
    for (const pz of [-0.026, 0.026]) {
      const post = new THREE.Mesh(
        new THREE.CylinderGeometry(0.009, 0.011, 0.028, 8),
        this.mats.chrome
      );
      post.position.set(0, 0.018, pz);
      g.add(post);
    }
    const horn = new THREE.Mesh(
      new THREE.CylinderGeometry(0.011, 0.008, 0.175, 10),
      this.mats.chrome
    );
    horn.rotation.x = Math.PI / 2;
    horn.scale.set(1.2, 1, 0.72);
    horn.position.y = 0.034;
    g.add(horn);
    return g;
  }

  private createDrinkHolder(x: number, y: number, z: number): THREE.Group {
    const g = new THREE.Group();
    g.position.set(x, y, z);
    const well = new THREE.Mesh(
      new THREE.CylinderGeometry(0.045, 0.042, 0.018, 16),
      this.mats.rubRail
    );
    g.add(well);
    const rim = new THREE.Mesh(
      new THREE.TorusGeometry(0.048, 0.006, 8, 20),
      this.mats.chrome
    );
    rim.rotation.x = Math.PI / 2;
    rim.position.y = 0.009;
    g.add(rim);
    return g;
  }

  private buildSpareRods(): void {
    const corkMat = new THREE.MeshStandardMaterial({
      map: this.createCorkTexture(),
      roughness: 0.9,
    });
    const rodOffsets = [
      { x: -0.82, y: 0.652, ry: 0.17, zShift: 0 },
      { x: -0.74, y: 0.652, ry: 0.185, zShift: -0.08 },
    ];
    for (const ro of rodOffsets) {
      const rg = new THREE.Group();
      rg.position.set(ro.x, ro.y, 0.56 + ro.zShift);
      rg.rotation.y = ro.ry;

      // Cork butt
      const butt = new THREE.Mesh(
        new THREE.CylinderGeometry(0.015, 0.013, 0.3, 8),
        corkMat
      );
      butt.rotation.x = Math.PI / 2;
      rg.add(butt);

      // Compact baitcaster reel sitting on spare rod
      const miniReel = new THREE.Mesh(
        softBox(0.042, 0.036, 0.046),
        this.mats.matteBlack
      );
      miniReel.position.set(0, 0.028, 0.16);
      rg.add(miniReel);

      // Tapered graphite blank running forward along port gunwale
      const blank = new THREE.Mesh(
        new THREE.CylinderGeometry(0.0025, 0.0095, 1.9, 6),
        this.mats.matteBlack
      );
      blank.rotation.x = Math.PI / 2;
      blank.position.set(0, 0.008, 1.05);
      rg.add(blank);

      // 5 tiny line guides along each spare rod
      for (let gIdx = 0; gIdx < 5; gIdx++) {
        const gz = 0.58 + gIdx * 0.31;
        const gr = 0.011 - gIdx * 0.0014;
        const ring = new THREE.Mesh(
          new THREE.TorusGeometry(gr, 0.0016, 5, 10),
          this.mats.chrome
        );
        ring.position.set(0, 0.018 + gr * 0.4, gz);
        rg.add(ring);
      }

      this.hullGroup.add(rg);
    }

    // Velcro rubberized rod-keeper strap across both spare rods
    const strap = new THREE.Mesh(
      softBox(0.24, 0.018, 0.032),
      this.mats.rubRail
    );
    strap.position.set(-0.77, 0.665, 1.18);
    this.hullGroup.add(strap);
  }

  private buildSideConsoleAndSeats(): void {
    // --- Sculpted Starboard Side Console ---
    const consoleGroup = new THREE.Group();
    consoleGroup.position.set(-0.58, 0.28, -0.24); // bow is +Z, so starboard is -X

    // Side profile extruded for sleek angled bass-boat helm silhouette
    const sideProfile = new THREE.Shape();
    sideProfile.moveTo(-0.34, 0.0); // lower aft base (toward captain)
    sideProfile.lineTo(-0.34, 0.48); // leg recess
    sideProfile.lineTo(-0.18, 0.56); // angled dash lower edge
    sideProfile.lineTo(-0.22, 0.78); // dash brow
    sideProfile.lineTo(0.06, 0.86); // instrument hood crest
    sideProfile.lineTo(0.32, 0.74); // forward nose slope
    sideProfile.lineTo(0.34, 0.0); // front base
    sideProfile.closePath();

    const shellGeo = new THREE.ExtrudeGeometry(sideProfile, {
      depth: 0.62,
      bevelEnabled: true,
      bevelThickness: 0.045,
      bevelSize: 0.045,
      bevelSegments: 6,
    });
    // Orient shape so profile X runs along boat Z, depth runs along boat X
    shellGeo.rotateY(-Math.PI / 2);
    shellGeo.translate(0.31, 0, 0);

    const shell = new THREE.Mesh(shellGeo, this.mats.creamGel);
    shell.castShadow = true;
    shell.receiveShadow = true;
    consoleGroup.add(shell);

    // Matte black dash panel recess facing captain (-Z)
    const dashPanel = new THREE.Mesh(
      softBox(0.56, 0.28, 0.04),
      this.mats.matteBlack
    );
    dashPanel.position.set(0, 0.64, -0.25);
    dashPanel.rotation.x = 0.22;
    consoleGroup.add(dashPanel);

    // 4 Recessed Analog Marine Dials (RPM, MPH, FUEL, TRIM)
    const gauges = [
      { x: -0.17, y: 0.69, r: 0.056, label: 'RPM', min: '0', max: '7', accent: '#38bdf8', val: 0.34, red: 0.8 },
      { x: -0.02, y: 0.69, r: 0.056, label: 'MPH', min: '0', max: '50', accent: '#f8fafc', val: 0.12, red: 0.9 },
      { x: 0.12, y: 0.71, r: 0.036, label: 'FUEL', min: 'E', max: 'F', accent: '#4ade80', val: 0.78, red: 0.0 },
      { x: 0.21, y: 0.71, r: 0.036, label: 'TRIM', min: 'DN', max: 'UP', accent: '#fbbf24', val: 0.45, red: 0.0 },
    ];
    for (const g of gauges) {
      const gg = new THREE.Group();
      gg.position.set(g.x, g.y, -0.27);
      gg.rotation.x = 0.22;

      const bezel = new THREE.Mesh(
        new THREE.CylinderGeometry(g.r + 0.008, g.r + 0.01, 0.024, 20),
        this.mats.chrome
      );
      bezel.rotation.x = Math.PI / 2;
      gg.add(bezel);

      const faceTex = this.createGaugeFaceTexture(g.label, g.min, g.max, g.accent, g.val, g.red);
      const face = new THREE.Mesh(
        new THREE.CircleGeometry(g.r, 20),
        new THREE.MeshBasicMaterial({ map: faceTex })
      );
      face.position.z = -0.013;
      face.rotation.y = Math.PI;
      gg.add(face);
      consoleGroup.add(gg);
    }

    // Backlit marine toggle switches row
    for (let i = 0; i < 5; i++) {
      const sw = new THREE.Mesh(
        softBox(0.022, 0.034, 0.018),
        new THREE.MeshStandardMaterial({
          color: i === 0 ? '#ef4444' : '#334155',
          emissive: i === 0 ? '#ef4444' : '#0ea5e9',
          emissiveIntensity: i < 2 ? 0.55 : 0.18,
        })
      );
      sw.position.set(-0.22 + i * 0.044, 0.555, -0.24);
      sw.rotation.x = 0.22;
      consoleGroup.add(sw);
    }

    // Curved Wrap-Around Smoked Acrylic Windscreen with Aluminum Trim Frame
    const screenMat = new THREE.MeshPhysicalMaterial({
      color: '#16252f',
      transparent: true,
      opacity: 0.34,
      roughness: 0.07,
      metalness: 0.15,
      clearcoat: 1.0,
      clearcoatRoughness: 0.05,
      side: THREE.DoubleSide,
    });
    const wsCols = 14;
    const wsGrid: THREE.Vector3[][] = [];
    const wsTopPts: THREE.Vector3[] = [];
    const wsBotPts: THREE.Vector3[] = [];
    for (let i = 0; i <= wsCols; i++) {
      const s = i / wsCols;
      const ang = THREE.MathUtils.lerp(-Math.PI * 0.48, Math.PI * 0.48, s);
      const bx = Math.sin(ang) * 0.34;
      const bz = Math.cos(ang) * 0.26 + 0.02;
      const height = 0.36 - Math.pow(Math.abs(ang), 2) * 0.11;
      const botPt = new THREE.Vector3(bx, 0.8, bz);
      const topPt = new THREE.Vector3(bx * 0.88, 0.8 + height, bz - 0.14);
      wsBotPts.push(botPt);
      wsTopPts.push(topPt);
      wsGrid.push([botPt, topPt]);
    }
    const wsMesh = new THREE.Mesh(this.buildLoftedSurface(wsGrid, false), screenMat);
    consoleGroup.add(wsMesh);

    const topTrim = new THREE.Mesh(
      new THREE.TubeGeometry(new THREE.CatmullRomCurve3(wsTopPts), 40, 0.017, 10, false),
      this.mats.matteBlack
    );
    consoleGroup.add(topTrim);

    const botTrim = new THREE.Mesh(
      new THREE.TubeGeometry(new THREE.CatmullRomCurve3(wsBotPts), 24, 0.014, 6, false),
      this.mats.rubRail
    );
    consoleGroup.add(botTrim);

    // 3-Spoke Stainless & Rubber Steering Wheel on Tilt Helm
    const helm = new THREE.Group();
    helm.position.set(-0.02, 0.56, -0.38);
    helm.rotation.x = 0.32;
    const column = new THREE.Mesh(
      new THREE.CylinderGeometry(0.042, 0.056, 0.14, 14),
      this.mats.matteBlack
    );
    column.rotation.x = Math.PI / 2;
    column.position.z = 0.06;
    helm.add(column);

    const hub = new THREE.Mesh(
      new THREE.CylinderGeometry(0.036, 0.038, 0.048, 16),
      this.mats.chrome
    );
    hub.rotation.x = Math.PI / 2;
    helm.add(hub);

    const rim = new THREE.Mesh(
      new THREE.TorusGeometry(0.145, 0.018, 10, 24),
      this.mats.rubRail
    );
    helm.add(rim);

    for (let s = 0; s < 3; s++) {
      const a = Math.PI / 2 + (s * Math.PI * 2) / 3;
      const spoke = new THREE.Mesh(
        softBox(0.026, 0.125, 0.012),
        this.mats.aluAnodized
      );
      spoke.position.set(Math.cos(a) * 0.072, Math.sin(a) * 0.072, -0.004);
      spoke.rotation.z = a - Math.PI / 2;
      helm.add(spoke);
    }
    consoleGroup.add(helm);

    // Stainless Grab Handle on Inboard Side of Console
    const grabPts = [
      new THREE.Vector3(0.34, 0.48, 0.18),
      new THREE.Vector3(0.39, 0.62, 0.14),
      new THREE.Vector3(0.39, 0.72, -0.08),
      new THREE.Vector3(0.34, 0.68, -0.18),
    ];
    const grabHandle = new THREE.Mesh(
      new THREE.TubeGeometry(new THREE.CatmullRomCurve3(grabPts), 16, 0.011, 8, false),
      this.mats.chrome
    );
    consoleGroup.add(grabHandle);

    // Console Cupholder
    consoleGroup.add(this.createDrinkHolder(-0.22, 0.85, 0.06));

    // Compact Secondary Console Fishfinder on Swivel Base
    const miniFF = new THREE.Group();
    miniFF.position.set(0.26, 0.9, -0.1);
    miniFF.rotation.set(-0.25, 0.32, 0);
    const miniBody = new THREE.Mesh(
      softBox(0.18, 0.13, 0.04),
      this.mats.matteBlack
    );
    miniFF.add(miniBody);
    const miniScreen = new THREE.Mesh(
      new THREE.PlaneGeometry(0.145, 0.095),
      new THREE.MeshBasicMaterial({ map: this.createMiniConsoleSonarTexture() })
    );
    miniScreen.position.z = -0.022;
    miniScreen.rotation.y = Math.PI;
    miniFF.add(miniScreen);
    const miniArm = new THREE.Mesh(
      new THREE.CylinderGeometry(0.016, 0.02, 0.1, 10),
      this.mats.matteBlack
    );
    miniArm.position.set(0.24, 0.82, -0.06);
    consoleGroup.add(miniArm);
    consoleGroup.add(miniFF);

    // --- Captain Angus Framed Medallion Plaque on Starboard Console ---
    const badgeLoader = new THREE.TextureLoader();
    const badgeTex = badgeLoader.load('./textures/angus_caricature.png');
    badgeTex.colorSpace = THREE.SRGBColorSpace;
    badgeTex.anisotropy = 8;

    const plaqueBezel = new THREE.Mesh(
      new THREE.CylinderGeometry(0.145, 0.15, 0.022, 32),
      this.mats.chrome
    );
    plaqueBezel.rotation.z = Math.PI / 2;
    plaqueBezel.position.set(-0.385, 0.56, -0.02);
    consoleGroup.add(plaqueBezel);

    const plaqueFace = new THREE.Mesh(
      new THREE.CircleGeometry(0.132, 32),
      new THREE.MeshBasicMaterial({ map: badgeTex, transparent: true })
    );
    plaqueFace.rotation.y = -Math.PI / 2;
    plaqueFace.position.set(-0.398, 0.56, -0.02);
    consoleGroup.add(plaqueFace);

    this.hullGroup.add(consoleGroup);

    // --- Mercury Chrome Side-Mount Throttle Binnacle ---
    this.buildThrottleBinnacle();

    // Three seats abreast, plus the raised fishing chair on the rear deck
    for (const x of [-0.56, 0, 0.56]) this.buildSeat(x, 0.29, -0.96);
    this.buildSeat(0.1, 0.61, -1.62, 0.34);
  }

  private buildThrottleBinnacle(): void {
    const g = new THREE.Group();
    g.position.set(-0.92, 0.56, -0.66);
    g.scale.x = -1;

    const plate = new THREE.Mesh(
      softBox(0.045, 0.16, 0.24),
      this.mats.chrome
    );
    g.add(plate);

    const arm = new THREE.Mesh(
      softBox(0.024, 0.22, 0.036),
      this.mats.chrome
    );
    arm.position.set(-0.04, 0.11, 0.02);
    arm.rotation.x = 0.24;
    g.add(arm);

    const grip = new THREE.Mesh(
      new THREE.CylinderGeometry(0.022, 0.022, 0.11, 12),
      this.mats.rubRail
    );
    grip.rotation.z = Math.PI / 2;
    grip.position.set(-0.08, 0.21, 0.05);
    g.add(grip);

    // Red power trim rocker switch
    const rocker = new THREE.Mesh(
      softBox(0.026, 0.018, 0.018),
      this.mats.redAccent
    );
    rocker.position.set(-0.11, 0.222, 0.064);
    g.add(rocker);

    this.hullGroup.add(g);
  }

  /** Upholstery panel painted to match the real boat: white, silver, black bolsters, red flashes. */
  private createSeatTexture(kind: 'back' | 'cushion'): THREE.CanvasTexture {
    const n = 512;
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = n;
    const ctx = canvas.getContext('2d')!;
    ctx.fillStyle = '#17191d';
    ctx.fillRect(0, 0, n, n);
    // Symmetric panel: half-width at the top, shoulder and base
    const panel = (color: string, top: number, shoulder: number, base: number, y0: number): void => {
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.moveTo(256 - top, y0);
      ctx.quadraticCurveTo(256 - shoulder, y0 + 60, 256 - shoulder, 230);
      ctx.quadraticCurveTo(256 - shoulder + 8, 400, 256 - base, n);
      ctx.lineTo(256 + base, n);
      ctx.quadraticCurveTo(256 + shoulder - 8, 400, 256 + shoulder, 230);
      ctx.quadraticCurveTo(256 + shoulder, y0 + 60, 256 + top, y0);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = 'rgba(40,40,44,0.45)';
      ctx.lineWidth = 3;
      ctx.stroke();
    };
    if (kind === 'back') {
      panel('#a9abad', 190, 200, 214, -10);
      panel('#e6e4de', 176, 150, 150, -10);
      for (const side of [-1, 1]) {
        ctx.fillStyle = '#b3192a';
        ctx.beginPath();
        ctx.moveTo(256 + side * 172, 40);
        ctx.quadraticCurveTo(256 + side * 214, 150, 256 + side * 158, 300);
        ctx.quadraticCurveTo(256 + side * 172, 170, 256 + side * 140, 62);
        ctx.closePath();
        ctx.fill();
      }
      // Paler arched insert in the lower back, with a centre seam
      ctx.fillStyle = '#d3d4d3';
      ctx.beginPath();
      ctx.moveTo(130, n);
      ctx.lineTo(130, 290);
      ctx.quadraticCurveTo(256, 170, 382, 290);
      ctx.lineTo(382, n);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = 'rgba(70,70,74,0.5)';
      ctx.lineWidth = 3;
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(256, 236);
      ctx.lineTo(256, n);
      ctx.stroke();
    } else {
      ctx.fillStyle = '#a9abad';
      ctx.fillRect(34, 0, 444, n);
      ctx.fillStyle = '#e6e4de';
      ctx.fillRect(128, 0, 256, n);
      ctx.strokeStyle = 'rgba(40,40,44,0.45)';
      ctx.lineWidth = 3;
      for (const x of [34, 128, 384, 478]) ctx.strokeRect(x, -5, 0.1, n + 10);
    }
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 8;
    return tex;
  }

  /** Stuffed cushion in the X-Y plane facing +Z; the art maps to the front, the back stays black. */
  private createPillow(w: number, h: number, d: number, taper = 0): THREE.BufferGeometry {
    const geo = new THREE.SphereGeometry(1, 28, 18);
    geo.rotateX(Math.PI / 2);
    const pos = geo.getAttribute('position') as THREE.BufferAttribute;
    const uv = geo.getAttribute('uv') as THREE.BufferAttribute;
    const pw = (v: number, e: number): number => Math.sign(v) * Math.pow(Math.abs(v), e);
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      const y = pos.getY(i);
      const z = pos.getZ(i);
      const r = Math.hypot(x, y) || 1e-6;
      const flat = Math.pow(r, 0.55); // broad face, tight rolled edge
      const px = pw(x / r, 0.55) * flat;
      const py = pw(y / r, 0.55) * flat;
      pos.setXYZ(i, px * w * 0.5 * (1 - taper * Math.max(0, py) ** 2), py * h * 0.5, pw(z, 0.8) * d * 0.5);
      if (z >= -0.02) uv.setXY(i, 0.5 + px * 0.5, 0.5 + py * 0.5);
      else uv.setXY(i, 0.005, 0.5);
    }
    geo.computeVertexNormals();
    return geo;
  }

  private buildSeat(x: number, y: number, z: number, pedestal = 0): void {
    if (!this.seatParts) {
      const mat = (kind: 'back' | 'cushion'): THREE.MeshPhysicalMaterial =>
        new THREE.MeshPhysicalMaterial({
          map: this.createSeatTexture(kind),
          roughness: 0.52,
          clearcoat: 0.18,
          clearcoatRoughness: 0.5,
        });
      const cushion = this.createPillow(0.47, 0.46, 0.13);
      cushion.rotateX(-Math.PI / 2);
      this.seatParts = {
        back: this.createPillow(0.47, 0.54, 0.13, 0.16),
        cushion,
        backMat: mat('back'),
        cushionMat: mat('cushion'),
        frameMat: new THREE.MeshStandardMaterial({ color: '#d5d2c8', roughness: 0.5 }),
      };
    }
    const parts = this.seatParts;
    const g = new THREE.Group();
    g.position.set(x, y, z);

    if (pedestal > 0) {
      const plate = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.115, 0.016, 24), this.mats.brushedSteel);
      const post = new THREE.Mesh(new THREE.CylinderGeometry(0.024, 0.028, pedestal, 18), this.mats.chrome);
      post.position.y = pedestal * 0.5;
      post.castShadow = true;
      g.add(plate, post);
    } else {
      const box = new THREE.Mesh(softBox(0.42, 0.12, 0.4, 0.015), this.mats.carpet);
      box.position.y = 0.06;
      g.add(box);
    }
    const base = pedestal > 0 ? pedestal : 0.12;
    const pan = new THREE.Mesh(softBox(0.4, 0.03, 0.4, 0.01), parts.frameMat);
    pan.position.y = base + 0.012;
    const cushion = new THREE.Mesh(parts.cushion, parts.cushionMat);
    cushion.position.set(0, base + 0.08, 0.03);
    cushion.castShadow = true;
    const back = new THREE.Mesh(parts.back, parts.backMat);
    back.position.set(0, base + 0.37, -0.215);
    back.rotation.x = -0.16;
    back.castShadow = true;
    g.add(pan, cushion, back);
    for (const side of [-1, 1]) {
      const hinge = new THREE.Mesh(softBox(0.018, 0.2, 0.055, 0.006), parts.frameMat);
      hinge.position.set(side * 0.232, base + 0.12, -0.17);
      hinge.rotation.x = -0.3;
      g.add(hinge);
    }
    this.hullGroup.add(g);
  }

  private buildTrollingMotorAndElectronics(): void {
    // --- Detailed Bow Minn Kota Trolling Motor (Starboard Bow Cap) ---
    const tmGroup = new THREE.Group();
    tmGroup.position.set(0.36, 0.72, 2.24);
    tmGroup.rotation.y = -0.18;

    // Anodized aluminum bolted base plate
    const basePlate = new THREE.Mesh(
      softBox(0.18, 0.024, 0.72),
      this.mats.aluAnodized
    );
    basePlate.castShadow = true;
    tmGroup.add(basePlate);

    // Hex mounting bolts
    for (const bx of [-0.065, 0.065]) {
      for (const bz of [-0.28, 0, 0.28]) {
        const bolt = new THREE.Mesh(
          new THREE.CylinderGeometry(0.008, 0.008, 0.032, 6),
          this.mats.chrome
        );
        bolt.position.set(bx, 0.008, bz);
        tmGroup.add(bolt);
      }
    }

    // Scissor-arm stow bracket rails & cross pins
    for (const rx of [-0.068, 0.068]) {
      const lowerRail = new THREE.Mesh(
        softBox(0.024, 0.045, 0.64),
        this.mats.matteBlack
      );
      lowerRail.position.set(rx, 0.042, 0.04);
      tmGroup.add(lowerRail);

      const upperArm = new THREE.Mesh(
        softBox(0.022, 0.036, 0.56),
        this.mats.matteBlack
      );
      upperArm.position.set(rx, 0.095, 0.14);
      upperArm.rotation.x = 0.08;
      tmGroup.add(upperArm);
    }

    for (const pz of [-0.14, 0.18, 0.34]) {
      const pin = new THREE.Mesh(
        new THREE.CylinderGeometry(0.008, 0.008, 0.17, 10),
        this.mats.chrome
      );
      pin.rotation.z = Math.PI / 2;
      pin.position.set(0, 0.085, pz);
      tmGroup.add(pin);
    }

    // Stow pull-rope & T-handle
    const ropePts = [
      new THREE.Vector3(0, 0.1, 0.32),
      new THREE.Vector3(-0.04, 0.12, 0.1),
      new THREE.Vector3(-0.09, 0.08, -0.18),
    ];
    const rope = new THREE.Mesh(
      new THREE.TubeGeometry(new THREE.CatmullRomCurve3(ropePts), 14, 0.005, 6, false),
      this.mats.silverStripe
    );
    tmGroup.add(rope);
    const tHandle = new THREE.Mesh(
      new THREE.CylinderGeometry(0.014, 0.014, 0.1, 10),
      this.mats.rubRail
    );
    tHandle.rotation.z = Math.PI / 2;
    tHandle.position.set(-0.09, 0.075, -0.2);
    tmGroup.add(tHandle);

    // Deployed composite shaft dropping cleanly into water
    const shaft = new THREE.Mesh(
      new THREE.CylinderGeometry(0.019, 0.019, 1.56, 18),
      this.mats.chrome
    );
    shaft.position.set(0, -0.34, 0.36);
    shaft.castShadow = true;
    tmGroup.add(shaft);

    // Sculpted composite control head
    const head = new THREE.Group();
    head.position.set(0, 0.44, 0.36);
    head.rotation.y = 0.24;

    const headBodyGeo = new THREE.CylinderGeometry(0.11, 0.095, 0.12, 16);
    headBodyGeo.scale(1.0, 1, 1.38);
    const headBody = new THREE.Mesh(headBodyGeo, this.mats.matteBlack);
    headBody.castShadow = true;
    head.add(headBody);

    const headCap = new THREE.Mesh(
      new THREE.CylinderGeometry(0.092, 0.108, 0.028, 16),
      this.mats.darkCharcoal
    );
    headCap.scale.set(1.0, 1, 1.32);
    headCap.position.y = 0.068;
    head.add(headCap);

    // Glowing directional arrow on top compass dome
    const arrow = new THREE.Mesh(
      new THREE.ConeGeometry(0.036, 0.11, 4),
      new THREE.MeshStandardMaterial({
        color: '#ffe066',
        emissive: '#f59f00',
        emissiveIntensity: 0.9,
      })
    );
    arrow.rotation.x = Math.PI / 2;
    arrow.scale.set(1, 1, 0.35);
    arrow.position.set(0, 0.088, 0.025);
    head.add(arrow);
    tmGroup.add(head);

    // Coiled black helical power cable looping from head down to bow plug
    const coilPts: THREE.Vector3[] = [];
    for (let i = 0; i <= 48; i++) {
      const t = i / 48;
      const cx = THREE.MathUtils.lerp(0.04, -0.14, t) + Math.cos(t * Math.PI * 10) * 0.032;
      const cy = THREE.MathUtils.lerp(0.38, -0.02, Math.pow(t, 0.85)) + Math.sin(t * Math.PI * 10) * 0.024;
      const cz = THREE.MathUtils.lerp(0.32, -0.32, t);
      coilPts.push(new THREE.Vector3(cx, cy, cz));
    }
    const coilCable = new THREE.Mesh(
      new THREE.TubeGeometry(new THREE.CatmullRomCurve3(coilPts), 64, 0.0085, 6, false),
      this.mats.rubRail
    );
    tmGroup.add(coilCable);

    // Submerged streamlined lower torpedo pod, skeg & 2-blade prop
    const podPts = [
      new THREE.Vector2(0.0, -0.18),
      new THREE.Vector2(0.032, -0.15),
      new THREE.Vector2(0.056, -0.1),
      new THREE.Vector2(0.056, 0.1),
      new THREE.Vector2(0.032, 0.16),
      new THREE.Vector2(0.0, 0.19),
    ];
    const podGeo = new THREE.LatheGeometry(podPts, 14);
    podGeo.rotateX(Math.PI / 2);
    const pod = new THREE.Mesh(podGeo, this.mats.matteBlack);
    pod.position.set(0, -1.08, 0.36);
    tmGroup.add(pod);

    const tmSkeg = new THREE.Mesh(
      softBox(0.012, 0.12, 0.13),
      this.mats.matteBlack
    );
    tmSkeg.position.set(0, -1.16, 0.33);
    tmGroup.add(tmSkeg);

    this.trollingProp = new THREE.Group();
    this.trollingProp.position.set(0, -1.08, 0.17);
    // Three broad weedless blades
    const bladeGeo = new THREE.SphereGeometry(1, 18, 12);
    bladeGeo.scale(0.038, 0.072, 0.006);
    bladeGeo.translate(0.008, 0.088, 0);
    for (let i = 0; i < 3; i++) {
      const arm = new THREE.Group();
      arm.rotation.z = (i * Math.PI * 2) / 3 + 0.4;
      const b = new THREE.Mesh(bladeGeo, this.mats.rubRail);
      b.rotation.y = 0.5;
      arm.add(b);
      this.trollingProp.add(arm);
    }
    const propNut = new THREE.Mesh(new THREE.SphereGeometry(0.026, 14, 10), this.mats.matteBlack);
    this.trollingProp.add(propNut);
    tmGroup.add(this.trollingProp);

    this.hullGroup.add(tmGroup);

    // --- Recessed Trolling Motor Footwell Tray & Pedal ---
    const trayGroup = new THREE.Group();
    trayGroup.position.set(0.04, 0.628, 1.98);
    const trayRim = new THREE.Mesh(
      softBox(0.34, 0.022, 0.46),
      this.mats.rubRail
    );
    trayGroup.add(trayRim);
    const trayWell = new THREE.Mesh(
      softBox(0.28, 0.028, 0.4),
      this.mats.darkCharcoal
    );
    trayWell.position.y = 0.002;
    trayGroup.add(trayWell);

    // Tilted heel-toe foot pedal + rotary speed dial
    const pedal = new THREE.Mesh(
      softBox(0.18, 0.038, 0.28),
      this.mats.matteBlack
    );
    pedal.position.set(0, 0.036, -0.02);
    pedal.rotation.x = 0.16;
    trayGroup.add(pedal);

    const speedDial = new THREE.Mesh(
      new THREE.CylinderGeometry(0.028, 0.03, 0.024, 14),
      this.mats.aluAnodized
    );
    speedDial.position.set(0.075, 0.056, 0.13);
    trayGroup.add(speedDial);

    const momBtn = new THREE.Mesh(
      new THREE.CylinderGeometry(0.018, 0.018, 0.016, 12),
      this.mats.redAccent
    );
    momBtn.position.set(-0.06, 0.054, -0.08);
    trayGroup.add(momBtn);
    this.hullGroup.add(trayGroup);

    // --- Elevated Angled Bow Lowrance HDS-9 on Articulated RAM Arm ---
    this.buildBowLowrance();
  }

  private buildBowLowrance(): void {
    const screenCanvas = document.createElement('canvas');
    screenCanvas.width = 512;
    screenCanvas.height = 320;
    this.lowranceScreenCtx = screenCanvas.getContext('2d')!;
    this.lowranceTexture = new THREE.CanvasTexture(screenCanvas);
    this.lowranceTexture.colorSpace = THREE.SRGBColorSpace;
    this.lowranceTexture.anisotropy = 4;
    this.updateLowranceDisplay(18.4);

    // Articulated RAM mount rising from bow deck to (-0.36, 1.02, 1.88)
    const base = new THREE.Mesh(
      new THREE.CylinderGeometry(0.058, 0.066, 0.022, 16),
      this.mats.matteBlack
    );
    base.position.set(-0.36, 0.638, 1.94);
    this.hullGroup.add(base);

    const lowerBall = new THREE.Mesh(
      new THREE.SphereGeometry(0.028, 12, 12),
      this.mats.rubRail
    );
    lowerBall.position.set(-0.36, 0.67, 1.94);
    this.hullGroup.add(lowerBall);

    const arm = new THREE.Mesh(
      new THREE.CylinderGeometry(0.024, 0.024, 0.28, 12),
      this.mats.matteBlack
    );
    arm.position.set(-0.36, 0.8, 1.91);
    arm.rotation.x = -0.2;
    arm.castShadow = true;
    this.hullGroup.add(arm);

    const wingKnob = new THREE.Mesh(
      softBox(0.088, 0.024, 0.024),
      this.mats.chrome
    );
    wingKnob.position.set(-0.4, 0.8, 1.91);
    wingKnob.rotation.z = 0.2;
    this.hullGroup.add(wingKnob);

    const upperBall = new THREE.Mesh(
      new THREE.SphereGeometry(0.028, 12, 12),
      this.mats.rubRail
    );
    upperBall.position.set(-0.36, 0.93, 1.88);
    this.hullGroup.add(upperBall);

    // Elevated HDS-9 Head Unit centered at requested coordinates, aimed cleanly at Angus's camera
    const ffHead = new THREE.Group();
    ffHead.position.set(-0.36, 1.02, 1.88);
    // Point local +Z screen directly toward Angus's bow camera at (0.06, 2.38, -0.42)
    ffHead.lookAt(0.06, 2.38, -0.42);

    // U-shaped gimbal cradle around the unit
    const gimbalBase = new THREE.Mesh(
      softBox(0.41, 0.026, 0.075),
      this.mats.matteBlack
    );
    gimbalBase.position.set(0, -0.145, -0.01);
    ffHead.add(gimbalBase);
    for (const gx of [-0.2, 0.2]) {
      const ear = new THREE.Mesh(
        softBox(0.018, 0.16, 0.055),
        this.mats.matteBlack
      );
      ear.position.set(gx, -0.075, -0.01);
      ffHead.add(ear);

      const knob = new THREE.Mesh(
        new THREE.CylinderGeometry(0.024, 0.024, 0.024, 12),
        this.mats.darkCharcoal
      );
      knob.rotation.z = Math.PI / 2;
      knob.position.set(gx + (gx > 0 ? 0.018 : -0.018), 0, -0.01);
      ffHead.add(knob);
    }

    // Main ruggedized HDS-9 chassis + bezel
    const body = new THREE.Mesh(
      softBox(0.38, 0.245, 0.064),
      this.mats.matteBlack
    );
    body.castShadow = true;
    ffHead.add(body);

    const bezelTrim = new THREE.Mesh(
      softBox(0.39, 0.255, 0.02),
      this.mats.rubRail
    );
    bezelTrim.position.z = 0.026;
    ffHead.add(bezelTrim);

    // Glowing HDS-9 live sonar display (slightly shifted left to leave keypad bezel on right)
    const screen = new THREE.Mesh(
      new THREE.PlaneGeometry(0.31, 0.195),
      new THREE.MeshBasicMaterial({ map: this.lowranceTexture })
    );
    screen.position.set(-0.022, 0.005, 0.0375);
    ffHead.add(screen);

    // Right-side tactile micro keypad buttons
    for (let i = 0; i < 4; i++) {
      const btn = new THREE.Mesh(
        softBox(0.028, 0.022, 0.008),
        new THREE.MeshStandardMaterial({
          color: i === 3 ? '#ef4444' : '#2a333e',
          emissive: i === 3 ? '#dc2626' : '#38bdf8',
          emissiveIntensity: i === 3 ? 0.75 : 0.35,
        })
      );
      btn.position.set(0.16, 0.072 - i * 0.044, 0.037);
      ffHead.add(btn);
    }

    // Subtle silver logo bar below display
    const logoBar = new THREE.Mesh(
      softBox(0.11, 0.012, 0.006),
      this.mats.silverStripe
    );
    logoBar.position.set(-0.022, -0.108, 0.038);
    ffHead.add(logoBar);

    this.hullGroup.add(ffHead);
  }

  public updateLowranceDisplay(depthFt: number): void {
    const ctx = this.lowranceScreenCtx;
    const w = 512;
    const h = 320;
    const now = performance.now() * 0.001;

    // Deep marine sonar gradient background
    const bg = ctx.createLinearGradient(0, 0, 0, h);
    bg.addColorStop(0, '#041224');
    bg.addColorStop(0.55, '#07223e');
    bg.addColorStop(1, '#092c4d');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, w, h);

    // Subtle horizontal range grid & depth ticks
    ctx.strokeStyle = 'rgba(125,211,252,0.22)';
    ctx.lineWidth = 1.5;
    ctx.font = 'bold 16px monospace';
    ctx.fillStyle = 'rgba(186,230,253,0.85)';
    const maxScale = Math.max(25, Math.ceil((depthFt + 8) / 10) * 10);
    for (let i = 1; i <= 4; i++) {
      const y = (i / 5) * h;
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(w - 52, y);
      ctx.stroke();
      ctx.fillText(`${Math.round((i / 5) * maxScale)}ft`, w - 48, y + 5);
    }

    // Multi-band riverbed contour (bright hard-bottom yellow/orange fading to brown)
    const contourPts: number[] = [];
    for (let x = 0; x <= w; x += 8) {
      const y = 212 + Math.sin(x * 0.022 + now * 0.9) * 18 + Math.cos(x * 0.055) * 6;
      contourPts.push(y);
    }

    // Deep silt fill
    ctx.fillStyle = '#4a2511';
    ctx.beginPath();
    ctx.moveTo(0, h);
    contourPts.forEach((y, idx) => ctx.lineTo(idx * 8, y + 18));
    ctx.lineTo(w, h);
    ctx.closePath();
    ctx.fill();

    // Hard-bottom orange band
    ctx.fillStyle = '#d97706';
    ctx.beginPath();
    ctx.moveTo(0, h);
    contourPts.forEach((y, idx) => ctx.lineTo(idx * 8, y + 6));
    ctx.lineTo(w, h);
    ctx.closePath();
    ctx.fill();

    // Crisp bright yellow bottom echo line
    ctx.strokeStyle = '#fde047';
    ctx.lineWidth = 6;
    ctx.beginPath();
    contourPts.forEach((y, idx) => {
      if (idx === 0) ctx.moveTo(0, y);
      else ctx.lineTo(idx * 8, y);
    });
    ctx.stroke();

    // Classic glowing fish target sonar arches suspended in the water column
    const arches = [
      { cx: 195 + Math.sin(now * 0.5) * 12, cy: 146, r: 24, lw: 7 },
      { cx: 315 + Math.cos(now * 0.4) * 18, cy: 168, r: 30, lw: 8 },
      { cx: 392, cy: 128, r: 16, lw: 5 },
    ];
    for (const a of arches) {
      ctx.strokeStyle = '#ef4444';
      ctx.lineWidth = a.lw + 4;
      ctx.beginPath();
      ctx.arc(a.cx, a.cy, a.r, Math.PI * 1.15, Math.PI * 1.85);
      ctx.stroke();

      ctx.strokeStyle = '#fde047';
      ctx.lineWidth = a.lw * 0.7;
      ctx.beginPath();
      ctx.arc(a.cx, a.cy, a.r, Math.PI * 1.18, Math.PI * 1.82);
      ctx.stroke();
    }

    // Top HUD telemetry bar
    ctx.fillStyle = 'rgba(4,16,30,0.78)';
    ctx.fillRect(0, 0, w, 46);
    ctx.fillStyle = '#38bdf8';
    ctx.font = 'bold 18px monospace';
    ctx.fillText('LOWRANCE HDS-9 LIVE · WOLASTOQ', 14, 29);

    ctx.fillStyle = '#4ade80';
    ctx.font = 'bold 16px monospace';
    ctx.fillText('64.2°F   12.8V', w - 150, 29);

    // Bold high-contrast depth readout card
    ctx.fillStyle = 'rgba(3,12,24,0.72)';
    ctx.fillRect(14, 58, 178, 72);
    ctx.fillStyle = '#f8fafc';
    ctx.font = 'bold 50px monospace';
    ctx.fillText(`${depthFt.toFixed(1)}`, 24, 110);
    ctx.fillStyle = '#7dd3fc';
    ctx.font = 'bold 20px monospace';
    ctx.fillText('FT', 146, 110);

    this.lowranceTexture.needsUpdate = true;
  }

  private buildMercuryOutboard(): void {
    const motor = new THREE.Group();
    motor.position.set(0, 0.56, -2.52);

    // --- Transom Clamp Bracket & Dual Hydraulic Tilt/Trim Rams ---
    const bracket = new THREE.Mesh(
      softBox(0.32, 0.24, 0.14),
      this.mats.darkCharcoal
    );
    bracket.position.set(0, -0.06, -0.02);
    motor.add(bracket);

    for (const rx of [-0.095, 0.095]) {
      const ramBarrel = new THREE.Mesh(
        new THREE.CylinderGeometry(0.024, 0.024, 0.22, 10),
        this.mats.matteBlack
      );
      ramBarrel.position.set(rx, -0.14, -0.1);
      ramBarrel.rotation.x = 0.24;
      motor.add(ramBarrel);

      const ramRod = new THREE.Mesh(
        new THREE.CylinderGeometry(0.011, 0.011, 0.16, 10),
        this.mats.chrome
      );
      ramRod.position.set(rx, -0.03, -0.075);
      ramRod.rotation.x = 0.24;
      motor.add(ramRod);
    }

    // --- Lofted Aerodynamic Mercury 60 ELPT FourStroke Cowling ---
    const cowlRings = [
      { y: 0.08, wx: 0.19, zFront: 0.08, zBack: -0.44 },
      { y: 0.18, wx: 0.23, zFront: 0.11, zBack: -0.5 },
      { y: 0.34, wx: 0.255, zFront: 0.12, zBack: -0.54 },
      { y: 0.5, wx: 0.248, zFront: 0.09, zBack: -0.53 },
      { y: 0.64, wx: 0.215, zFront: 0.04, zBack: -0.48 },
      { y: 0.72, wx: 0.175, zFront: -0.02, zBack: -0.4 },
      { y: 0.755, wx: 0.11, zFront: -0.07, zBack: -0.3 },
    ];
    const perimSegs = 20;
    const cowlGrid: THREE.Vector3[][] = [];
    for (const r of cowlRings) {
      const ring: THREE.Vector3[] = [];
      const zCenter = (r.zFront + r.zBack) * 0.5;
      const hz = (r.zFront - r.zBack) * 0.5;
      for (let j = 0; j <= perimSegs; j++) {
        const ang = (j / perimSegs) * Math.PI * 2;
        const sx = Math.sin(ang);
        const cz = Math.cos(ang);
        // Squircle superellipse exponent gives Mercury's sculpted crisp-chiseled look
        const px = Math.sign(sx) * Math.pow(Math.abs(sx), 0.74) * r.wx;
        const pz = zCenter + Math.sign(cz) * Math.pow(Math.abs(cz), 0.78) * hz;
        ring.push(new THREE.Vector3(px, r.y, pz));
      }
      cowlGrid.push(ring);
    }
    const cowlMesh = new THREE.Mesh(
      this.buildLoftedSurface(cowlGrid, false),
      this.mats.glossBlack
    );
    cowlMesh.castShadow = true;
    cowlMesh.receiveShadow = true;
    motor.add(cowlMesh);

    // Flat top cap closing the aerodynamic cowl smoothly
    const topCap = new THREE.Mesh(
      new THREE.CylinderGeometry(0.11, 0.135, 0.026, 16),
      this.mats.glossBlack
    );
    topCap.scale.set(1.0, 1, 1.38);
    topCap.position.set(0, 0.752, -0.185);
    motor.add(topCap);

    // Recessed side air intake vents & rear exhaust louvers
    for (const side of [-1, 1] as const) {
      const vent = new THREE.Mesh(
        softBox(0.022, 0.08, 0.16),
        this.mats.darkCharcoal
      );
      vent.position.set(side * 0.228, 0.59, -0.34);
      vent.rotation.z = side * 0.22;
      motor.add(vent);
    }
    for (let i = 0; i < 3; i++) {
      const louver = new THREE.Mesh(
        softBox(0.16, 0.018, 0.018),
        this.mats.darkCharcoal
      );
      louver.position.set(0, 0.56 - i * 0.036, -0.52);
      motor.add(louver);
    }

    // Crisp procedural Canvas2D Mercury decal panels ("MERCURY 60 FourStroke")
    const mercTex = this.createMercuryDecalTexture();
    const mercDecalMat = new THREE.MeshStandardMaterial({
      map: mercTex,
      roughness: 0.18,
      metalness: 0.35,
      transparent: true,
      polygonOffset: true,
      polygonOffsetFactor: -1,
    });
    for (const side of [-1, 1] as const) {
      const panel = new THREE.Mesh(new THREE.PlaneGeometry(0.56, 0.32), mercDecalMat);
      panel.position.set(side * 0.258, 0.39, -0.22);
      panel.rotation.y = side > 0 ? Math.PI / 2 : -Math.PI / 2;
      motor.add(panel);
    }

    // Rear '60' crimson badge plate
    const rearBadge = new THREE.Mesh(
      softBox(0.16, 0.075, 0.018),
      this.mats.redAccent
    );
    rearBadge.position.set(0, 0.42, -0.542);
    motor.add(rearBadge);

    // Lower chaps apron hugging midsection below cowl seam
    const chaps = new THREE.Mesh(
      new THREE.CylinderGeometry(0.16, 0.135, 0.16, 14),
      this.mats.glossBlack
    );
    chaps.scale.set(1.05, 1, 1.48);
    chaps.position.set(0, 0.02, -0.2);
    motor.add(chaps);

    // --- Tapered Midsection Exhaust Housing ---
    const leg = new THREE.Mesh(
      new THREE.CylinderGeometry(0.095, 0.072, 0.64, 12),
      this.mats.matteBlack
    );
    leg.scale.set(0.95, 1, 1.75);
    leg.position.set(0, -0.32, -0.19);
    leg.castShadow = true;
    motor.add(leg);

    // --- Hydrodynamic Torpedo Gearcase, Anti-Cavitation Plate & Swept Skeg ---
    const antiCav = new THREE.Mesh(
      softBox(0.24, 0.018, 0.38),
      this.mats.matteBlack
    );
    antiCav.position.set(0, -0.54, -0.23);
    motor.add(antiCav);

    const gearcasePts = [
      new THREE.Vector2(0.0, 0.22),
      new THREE.Vector2(0.046, 0.16),
      new THREE.Vector2(0.074, 0.08),
      new THREE.Vector2(0.074, -0.18),
      new THREE.Vector2(0.068, -0.24),
      new THREE.Vector2(0.0, -0.24),
    ];
    const gcGeo = new THREE.LatheGeometry(gearcasePts, 16);
    gcGeo.rotateX(Math.PI / 2);
    const gearcase = new THREE.Mesh(gcGeo, this.mats.matteBlack);
    gearcase.position.set(0, -0.66, -0.18);
    motor.add(gearcase);

    // Swept beveled skeg fin
    const skegShape = new THREE.Shape();
    skegShape.moveTo(0.12, 0);
    skegShape.lineTo(-0.08, -0.19);
    skegShape.lineTo(-0.2, -0.19);
    skegShape.lineTo(-0.16, 0);
    skegShape.closePath();
    const skegGeo = new THREE.ExtrudeGeometry(skegShape, {
      depth: 0.016,
      bevelEnabled: true,
      bevelThickness: 0.004,
      bevelSize: 0.004,
      bevelSegments: 1,
    });
    skegGeo.rotateY(-Math.PI / 2);
    const skeg = new THREE.Mesh(skegGeo, this.mats.matteBlack);
    skeg.position.set(0.008, -0.71, -0.18);
    motor.add(skeg);

    // --- Twisted 3-Blade Stainless Propeller ---
    this.propMesh = new THREE.Group();
    this.propMesh.position.set(0, -0.66, -0.44);
    const hub = new THREE.Mesh(
      new THREE.CylinderGeometry(0.056, 0.046, 0.1, 14),
      this.mats.chrome
    );
    hub.rotation.x = Math.PI / 2;
    this.propMesh.add(hub);

    const bladeShape = new THREE.Shape();
    bladeShape.moveTo(0, 0);
    bladeShape.quadraticCurveTo(0.068, 0.045, 0.056, 0.13);
    bladeShape.quadraticCurveTo(0.018, 0.185, -0.025, 0.16);
    bladeShape.quadraticCurveTo(-0.055, 0.09, -0.012, 0);
    bladeShape.closePath();
    const bladeGeo = new THREE.ExtrudeGeometry(bladeShape, {
      depth: 0.008,
      bevelEnabled: true,
      bevelThickness: 0.002,
      bevelSize: 0.002,
      bevelSegments: 1,
    });
    bladeGeo.translate(0, 0.02, -0.004);
    // Twist blade subtly along radial axis for true hydrofoil pitch
    const bp = bladeGeo.getAttribute('position');
    for (let i = 0; i < bp.count; i++) {
      const x = bp.getX(i);
      const y = bp.getY(i);
      const z = bp.getZ(i);
      const twist = Math.min(1, y / 0.18) * 0.58;
      const cos = Math.cos(twist);
      const sin = Math.sin(twist);
      bp.setXYZ(i, x * cos - z * sin, y, x * sin + z * cos);
    }
    bladeGeo.computeVertexNormals();

    for (let i = 0; i < 3; i++) {
      const bladePivot = new THREE.Group();
      bladePivot.rotation.z = (i * Math.PI * 2) / 3;
      const blade = new THREE.Mesh(bladeGeo, this.mats.chrome);
      bladePivot.add(blade);
      this.propMesh.add(bladePivot);
    }
    motor.add(this.propMesh);

    this.hullGroup.add(motor);
  }

  private buildCastingRod(): void {
    // Positioned at Angus's right hand on the raised bow deck
    this.rodPivot.position.set(0.36, 1.38, 1.56);

    const corkMat = new THREE.MeshStandardMaterial({
      map: this.createCorkTexture(),
      roughness: 0.88,
    });
    const evaMat = new THREE.MeshStandardMaterial({
      color: '#191b1f',
      roughness: 0.82,
      metalness: 0.05,
    });
    const goldMat = new THREE.MeshStandardMaterial({
      color: '#d4a644',
      metalness: 0.88,
      roughness: 0.22,
    });
    const braidMat = new THREE.MeshStandardMaterial({
      map: this.createBraidSpoolTexture(),
      roughness: 0.65,
    });

    // --- Split-Grip Cork + Black EVA Butt with Reel-Seat Trigger ---
    const buttCap = new THREE.Mesh(
      new THREE.CylinderGeometry(0.017, 0.015, 0.028, 12),
      this.mats.matteBlack
    );
    buttCap.rotation.x = Math.PI / 2;
    buttCap.position.set(0, 0, -0.3);
    this.rodPivot.add(buttCap);

    const buttRing = new THREE.Mesh(
      new THREE.TorusGeometry(0.016, 0.0025, 6, 14),
      this.mats.redAccent
    );
    buttRing.position.set(0, 0, -0.285);
    this.rodPivot.add(buttRing);

    // Flared natural cork rear split-grip
    const rearGrip = new THREE.Mesh(
      new THREE.CylinderGeometry(0.015, 0.019, 0.14, 12),
      corkMat
    );
    rearGrip.rotation.x = Math.PI / 2;
    rearGrip.position.set(0, 0, -0.215);
    this.rodPivot.add(rearGrip);

    // Contoured matte-black EVA main reel-seat palm grip
    const mainGrip = new THREE.Mesh(
      new THREE.CylinderGeometry(0.017, 0.0155, 0.15, 12),
      evaMat
    );
    mainGrip.rotation.x = Math.PI / 2;
    mainGrip.position.set(0, 0, 0.04);
    this.rodPivot.add(mainGrip);

    // Exposed carbon reel-seat hood & red locking nut
    const seatHood = new THREE.Mesh(
      new THREE.CylinderGeometry(0.0185, 0.0175, 0.075, 12),
      this.mats.matteBlack
    );
    seatHood.rotation.x = Math.PI / 2;
    seatHood.position.set(0, 0, 0.14);
    this.rodPivot.add(seatHood);

    const lockNut = new THREE.Mesh(
      new THREE.TorusGeometry(0.0185, 0.0032, 6, 14),
      this.mats.redAccent
    );
    lockNut.position.set(0, 0, 0.178);
    this.rodPivot.add(lockNut);

    // Ergonomic downward casting reel-seat trigger
    const trigger = new THREE.Mesh(
      softBox(0.01, 0.038, 0.018),
      this.mats.matteBlack
    );
    trigger.position.set(0, -0.026, 0.095);
    trigger.rotation.x = 0.25;
    this.rodPivot.add(trigger);

    // Cork foregrip ring
    const foreGrip = new THREE.Mesh(
      new THREE.CylinderGeometry(0.015, 0.018, 0.055, 12),
      corkMat
    );
    foreGrip.rotation.x = Math.PI / 2;
    foreGrip.position.set(0, 0, 0.205);
    this.rodPivot.add(foreGrip);

    // --- Sculpted Matte-Carbon Baitcasting Reel ---
    const reelGroup = new THREE.Group();
    reelGroup.position.set(0, 0.042, 0.115);

    // Reel mounting foot
    const reelFoot = new THREE.Mesh(
      softBox(0.022, 0.018, 0.068),
      this.mats.matteBlack
    );
    reelFoot.position.set(0, -0.028, 0);
    reelGroup.add(reelFoot);

    // Contoured gear-side (right) & palm-side (left) plates
    for (const sx of [-0.03, 0.03]) {
      const plate = new THREE.Mesh(
        new THREE.CylinderGeometry(0.032, 0.03, 0.022, 16),
        this.mats.matteBlack
      );
      plate.rotation.z = Math.PI / 2;
      plate.scale.set(1, 1.18, 1);
      plate.position.set(sx, 0, 0);
      reelGroup.add(plate);
    }

    // Crimson anodized accent trim ring on palm sideplate
    const palmAccent = new THREE.Mesh(
      new THREE.TorusGeometry(0.028, 0.0038, 6, 16),
      this.mats.redAccent
    );
    palmAccent.rotation.y = Math.PI / 2;
    palmAccent.position.set(-0.041, 0, 0);
    reelGroup.add(palmAccent);

    // Visible braided-line spool nestled inside frame
    const spool = new THREE.Mesh(
      new THREE.CylinderGeometry(0.025, 0.025, 0.038, 16),
      braidMat
    );
    spool.rotation.z = Math.PI / 2;
    reelGroup.add(spool);

    // Spool crimson flange lips
    for (const sx of [-0.019, 0.019]) {
      const flange = new THREE.Mesh(
        new THREE.TorusGeometry(0.026, 0.0022, 6, 16),
        this.mats.redAccent
      );
      flange.rotation.y = Math.PI / 2;
      flange.position.x = sx;
      reelGroup.add(flange);
    }

    // Chrome thumb bar behind spool
    const thumbBar = new THREE.Mesh(
      softBox(0.038, 0.008, 0.018),
      this.mats.chrome
    );
    thumbBar.position.set(0, 0.006, -0.028);
    reelGroup.add(thumbBar);

    // Level-wind aperture bar & oval ceramic line guide in front of spool
    const lwBar = new THREE.Mesh(
      new THREE.CylinderGeometry(0.0028, 0.0028, 0.056, 8),
      this.mats.chrome
    );
    lwBar.rotation.z = Math.PI / 2;
    lwBar.position.set(0, 0.008, 0.032);
    reelGroup.add(lwBar);
    const lwEye = new THREE.Mesh(
      new THREE.TorusGeometry(0.007, 0.0018, 6, 12),
      this.mats.chrome
    );
    lwEye.position.set(0, 0.008, 0.036);
    reelGroup.add(lwEye);

    // Machined gold/crimson star drag wheel right beside crank arm
    const starDrag = new THREE.Group();
    starDrag.position.set(0.044, 0, 0);
    const dragHub = new THREE.Mesh(
      new THREE.CylinderGeometry(0.012, 0.012, 0.009, 12),
      goldMat
    );
    dragHub.rotation.z = Math.PI / 2;
    starDrag.add(dragHub);
    for (let i = 0; i < 6; i++) {
      const ray = new THREE.Mesh(
        softBox(0.005, 0.026, 0.006),
        goldMat
      );
      ray.rotation.x = (i * Math.PI) / 3;
      ray.position.y = Math.cos((i * Math.PI) / 3) * 0.013;
      ray.position.z = Math.sin((i * Math.PI) / 3) * 0.013;
      starDrag.add(ray);
    }
    reelGroup.add(starDrag);

    // Knurled spool tension knob
    const tensionKnob = new THREE.Mesh(
      new THREE.CylinderGeometry(0.009, 0.009, 0.016, 10),
      this.mats.redAccent
    );
    tensionKnob.rotation.z = Math.PI / 2;
    tensionKnob.position.set(0.045, 0.002, 0.02);
    reelGroup.add(tensionKnob);

    this.rodPivot.add(reelGroup);

    // Curved twin-paddle crank handle attached to public reelHandlePivot
    this.reelHandlePivot.position.set(0.056, 0.042, 0.115);
    const crankArm = new THREE.Mesh(
      softBox(0.009, 0.096, 0.016),
      this.mats.matteBlack
    );
    this.reelHandlePivot.add(crankArm);
    const crankNut = new THREE.Mesh(
      new THREE.CylinderGeometry(0.008, 0.008, 0.012, 6),
      goldMat
    );
    crankNut.rotation.z = Math.PI / 2;
    crankNut.position.x = 0.004;
    this.reelHandlePivot.add(crankNut);
    for (const ky of [-0.044, 0.044]) {
      const knob = new THREE.Mesh(
        softBox(0.028, 0.014, 0.022),
        evaMat
      );
      knob.position.set(0.016, ky, 0);
      this.reelHandlePivot.add(knob);
    }
    this.rodPivot.add(this.reelHandlePivot);

    // --- Tapered 18-Segment Flexing Graphite Blank (in-place vertex updates = zero GC!) ---
    this.rodMat = new THREE.MeshStandardMaterial({
      color: '#1b2025',
      metalness: 0.56,
      roughness: 0.25,
    });
    for (let i = 0; i <= this.rodSegments; i++) {
      this.rodPoints.push(new THREE.Vector3(0, 0, (i / this.rodSegments) * this.rodLen));
    }

    const rodGeo = this.createTaperedRodBufferGeometry();
    this.rodMesh = new THREE.Mesh(rodGeo, this.rodMat);
    this.rodPivot.add(this.rodMesh);

    // --- 8 Stainless Ceramic Fuji Line Guides Dynamically Following the Blank ---
    const ceramicMat = new THREE.MeshStandardMaterial({
      color: '#15181c',
      roughness: 0.22,
      metalness: 0.5,
    });
    for (let i = 0; i < this.guideFractions.length; i++) {
      const frac = this.guideFractions[i];
      const radius = THREE.MathUtils.lerp(0.014, 0.0052, frac);
      const legHeight = THREE.MathUtils.lerp(0.036, 0.009, frac);
      const guide = new THREE.Group();

      // Ceramic SiC inner ring
      const ceramicRing = new THREE.Mesh(
        new THREE.TorusGeometry(radius * 0.85, Math.max(0.001, radius * 0.14), 6, 12),
        ceramicMat
      );
      ceramicRing.position.y = legHeight;
      guide.add(ceramicRing);

      // Stainless outer frame ring
      const outerFrame = new THREE.Mesh(
        new THREE.TorusGeometry(radius, Math.max(0.0011, radius * 0.14), 6, 12),
        this.mats.chrome
      );
      outerFrame.position.y = legHeight;
      guide.add(outerFrame);

      // Support legs connecting ring down to graphite blank
      const leg = new THREE.Mesh(
        softBox(Math.max(0.0022, radius * 0.18), legHeight, Math.max(0.003, radius * 0.25)),
        this.mats.chrome
      );
      leg.position.set(0, legHeight * 0.5, -radius * 0.22);
      leg.rotation.x = 0.22;
      guide.add(leg);

      this.rodGuides.push(guide);
      this.rodPivot.add(guide);
    }

    this.updateRodBlankAndGuides();
    this.hullGroup.add(this.rodPivot);
  }

  private createTaperedRodBufferGeometry(): THREE.BufferGeometry {
    const rings = this.rodSegments + 1;
    const cols = this.rodRadialSegs + 1;
    const positions = new Float32Array(rings * cols * 3);
    const indices: number[] = [];

    for (let i = 0; i < this.rodSegments; i++) {
      for (let j = 0; j < this.rodRadialSegs; j++) {
        const a = i * cols + j;
        const b = a + 1;
        const c = (i + 1) * cols + j + 1;
        const d = (i + 1) * cols + j;
        indices.push(a, b, d, b, c, d);
      }
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geo.setIndex(indices);
    return geo;
  }

  private updateRodBlankAndGuides(): void {
    const posAttr = this.rodMesh.geometry.getAttribute('position') as THREE.BufferAttribute;
    const cols = this.rodRadialSegs + 1;

    for (let i = 0; i <= this.rodSegments; i++) {
      const t = i / this.rodSegments;
      const p = this.rodPoints[i];
      if (i === 0) {
        this.tmpTangent.subVectors(this.rodPoints[1], this.rodPoints[0]);
      } else if (i === this.rodSegments) {
        this.tmpTangent.subVectors(this.rodPoints[i], this.rodPoints[i - 1]);
      } else {
        this.tmpTangent.subVectors(this.rodPoints[i + 1], this.rodPoints[i - 1]);
      }
      this.tmpTangent.normalize();

      this.tmpSide.crossVectors(this.rodRefUp, this.tmpTangent);
      if (this.tmpSide.lengthSq() < 0.0001) this.tmpSide.set(1, 0, 0);
      this.tmpSide.normalize();
      this.tmpNormal.crossVectors(this.tmpTangent, this.tmpSide).normalize();

      // Authentic graphite bass-rod blank taper (butt 13.5mm -> fast tip 2.8mm)
      const r = THREE.MathUtils.lerp(0.0135, 0.0028, Math.pow(t, 0.72));
      for (let j = 0; j < cols; j++) {
        const ang = (j / this.rodRadialSegs) * Math.PI * 2;
        const cx = Math.cos(ang) * r;
        const sy = Math.sin(ang) * r;
        const idx = i * cols + j;
        posAttr.setXYZ(
          idx,
          p.x + this.tmpSide.x * cx + this.tmpNormal.x * sy,
          p.y + this.tmpSide.y * cx + this.tmpNormal.y * sy,
          p.z + this.tmpSide.z * cx + this.tmpNormal.z * sy
        );
      }
    }
    posAttr.needsUpdate = true;
    this.rodMesh.geometry.computeVertexNormals();

    // Dynamically position & orient all 8 Fuji line guides along flexing spine
    for (let g = 0; g < this.guideFractions.length; g++) {
      const f = this.guideFractions[g] * this.rodSegments;
      const idx0 = Math.min(this.rodSegments - 1, Math.floor(f));
      const idx1 = idx0 + 1;
      const alpha = f - idx0;
      const guide = this.rodGuides[g];

      guide.position.lerpVectors(this.rodPoints[idx0], this.rodPoints[idx1], alpha);
      this.tmpTangent.subVectors(this.rodPoints[idx1], this.rodPoints[idx0]).normalize();
      this.tmpSide.crossVectors(this.rodUpVec, this.tmpTangent);
      if (this.tmpSide.lengthSq() < 0.0001) this.tmpSide.set(1, 0, 0);
      this.tmpSide.normalize();
      this.tmpNormal.crossVectors(this.tmpTangent, this.tmpSide).normalize();

      this.tmpBasis.makeBasis(this.tmpSide, this.tmpNormal, this.tmpTangent);
      guide.quaternion.setFromRotationMatrix(this.tmpBasis);
    }
  }

  public setRodState(params: {
    aimYaw: number;
    charge: number;
    bend: number;
    sidePull: number;
    rodLift?: number;
    isReeling: boolean;
    dt: number;
  }): void {
    this.rodCharge = THREE.MathUtils.lerp(this.rodCharge, params.charge, Math.min(1, params.dt * 12));
    this.rodBend = THREE.MathUtils.lerp(this.rodBend, params.bend, Math.min(1, params.dt * 14));
    this.rodSidePull = THREE.MathUtils.lerp(
      this.rodSidePull,
      params.sidePull,
      Math.min(1, params.dt * 10)
    );
    this.rodLift = THREE.MathUtils.lerp(
      this.rodLift,
      params.rodLift ?? 0,
      Math.min(1, params.dt * 10)
    );

    // Rod aims smoothly toward cast direction, swings laterally with right thumb stick, and pumps up/down
    // (+Z forward means -X and negative Y rotation swing the rod tip to screen right)
    this.rodPivot.rotation.y = -(params.aimYaw * 0.65 + this.rodSidePull * 0.58);
    this.rodPivot.rotation.x = -0.34 - this.rodCharge * 0.65 - this.rodBend * 0.16 - this.rodLift * 0.34;

    // Update flexing 18-segment graphite spline & Fuji guide transforms in-place
    for (let i = 0; i <= this.rodSegments; i++) {
      const t = i / this.rodSegments;
      const flex = t * t * (0.95 * this.rodBend + 0.12 * this.rodCharge + Math.max(0, this.rodLift) * 0.14);
      const droopY = -flex * 0.78;
      const swayX = -flex * this.rodSidePull * 0.48;
      this.rodPoints[i].set(swayX, droopY, t * this.rodLen - flex * 0.18);
    }

    this.updateRodBlankAndGuides();
    this.rodTipLocal.copy(this.rodPoints[this.rodSegments]);

    if (params.isReeling) {
      this.reelHandlePivot.rotation.x += params.dt * 14.5;
    }
  }

  public getRodTipWorldPosition(out = new THREE.Vector3()): THREE.Vector3 {
    out.copy(this.rodTipLocal);
    this.rodPivot.updateWorldMatrix(true, false);
    return out.applyMatrix4(this.rodPivot.matrixWorld);
  }

  public impulseSway(roll: number, pitch: number): void {
    this.rollVel += roll;
    this.pitchVel += pitch;
  }

  public update(dt: number, elapsedTime: number): void {
    // Realistic wave-driven boat buoyancy sampled at 4 corners
    const f = getWaterWaveHeight(0, 2.2, elapsedTime);
    const b = getWaterWaveHeight(0, -2.2, elapsedTime);
    const l = getWaterWaveHeight(-1.0, 0, elapsedTime);
    const r = getWaterWaveHeight(1.0, 0, elapsedTime);
    const avg = (f + b + l + r) * 0.25;

    // Damped spring reactions
    this.pitchVel *= Math.exp(-dt * 3.8);
    this.rollVel *= Math.exp(-dt * 3.8);
    this.swayYaw = Math.sin(elapsedTime * 0.24) * 0.018;

    this.hullGroup.position.y = avg + 0.04;
    this.hullGroup.rotation.x = (b - f) * 0.18 + this.pitchVel * 0.04;
    this.hullGroup.rotation.z = (r - l) * 0.28 + this.rollVel * 0.045;
    this.hullGroup.rotation.y = this.swayYaw;

    // Subtle idle spin on outboard & trolling motor props
    this.propMesh.rotation.z += dt * 0.65;
    this.trollingProp.rotation.z += dt * 1.1;
  }

  // --- Procedural Canvas2D Textures for Crisp Micro-Detail ---

  private createGaugeFaceTexture(
    label: string,
    minLabel: string,
    maxLabel: string,
    accentHex: string,
    valueFrac: number,
    redlineStart: number
  ): THREE.CanvasTexture {
    const canvas = document.createElement('canvas');
    canvas.width = 128;
    canvas.height = 128;
    const ctx = canvas.getContext('2d')!;

    ctx.fillStyle = '#090e14';
    ctx.fillRect(0, 0, 128, 128);

    const cx = 64;
    const cy = 64;
    const startAng = Math.PI * 0.78;
    const endAng = Math.PI * 2.22;

    // Dial ring & optional redline band
    ctx.strokeStyle = 'rgba(203,213,225,0.45)';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.arc(cx, cy, 50, startAng, endAng);
    ctx.stroke();

    if (redlineStart > 0) {
      ctx.strokeStyle = '#ef4444';
      ctx.lineWidth = 6;
      ctx.beginPath();
      ctx.arc(cx, cy, 49, THREE.MathUtils.lerp(startAng, endAng, redlineStart), endAng);
      ctx.stroke();
    }

    // Crisp graduation ticks
    for (let i = 0; i <= 10; i++) {
      const a = THREE.MathUtils.lerp(startAng, endAng, i / 10);
      const inner = i % 2 === 0 ? 39 : 44;
      ctx.strokeStyle = i >= redlineStart * 10 && redlineStart > 0 ? '#f87171' : '#e2e8f0';
      ctx.lineWidth = i % 2 === 0 ? 2.5 : 1.5;
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(a) * inner, cy + Math.sin(a) * inner);
      ctx.lineTo(cx + Math.cos(a) * 51, cy + Math.sin(a) * 51);
      ctx.stroke();
    }

    ctx.fillStyle = accentHex;
    ctx.font = 'bold 16px monospace';
    ctx.textAlign = 'center';
    ctx.fillText(label, cx, 96);

    ctx.fillStyle = '#94a3b8';
    ctx.font = 'bold 12px monospace';
    ctx.fillText(minLabel, 33, 102);
    ctx.fillText(maxLabel, 95, 102);

    // High-contrast orange/red needle
    const needleAng = THREE.MathUtils.lerp(startAng, endAng, valueFrac);
    ctx.strokeStyle = '#f97316';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.lineTo(cx + Math.cos(needleAng) * 41, cy + Math.sin(needleAng) * 41);
    ctx.stroke();

    ctx.fillStyle = '#cbd5e1';
    ctx.beginPath();
    ctx.arc(cx, cy, 7, 0, Math.PI * 2);
    ctx.fill();

    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  }

  private createMiniConsoleSonarTexture(): THREE.CanvasTexture {
    const canvas = document.createElement('canvas');
    canvas.width = 160;
    canvas.height = 100;
    const ctx = canvas.getContext('2d')!;
    ctx.fillStyle = '#061a2e';
    ctx.fillRect(0, 0, 160, 100);
    ctx.strokeStyle = '#fde047';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(0, 72);
    ctx.quadraticCurveTo(80, 56, 160, 74);
    ctx.stroke();
    ctx.fillStyle = '#b45309';
    ctx.beginPath();
    ctx.moveTo(0, 100);
    ctx.lineTo(0, 74);
    ctx.quadraticCurveTo(80, 58, 160, 76);
    ctx.lineTo(160, 100);
    ctx.fill();
    ctx.fillStyle = '#e0f2fe';
    ctx.font = 'bold 20px monospace';
    ctx.fillText('18.4ft', 8, 28);
    ctx.fillStyle = '#38bdf8';
    ctx.font = '10px monospace';
    ctx.fillText('GPS / SONAR', 8, 44);
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  }

  private createMercuryDecalTexture(): THREE.CanvasTexture {
    const canvas = document.createElement('canvas');
    canvas.width = 512;
    canvas.height = 256;
    const ctx = canvas.getContext('2d')!;
    ctx.clearRect(0, 0, 512, 256);

    // Swept silver & crimson Mercury racing slash
    ctx.fillStyle = '#d91e2a';
    ctx.beginPath();
    ctx.moveTo(22, 162);
    ctx.lineTo(486, 86);
    ctx.lineTo(470, 114);
    ctx.lineTo(42, 180);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = '#e5e7eb';
    ctx.beginPath();
    ctx.moveTo(16, 148);
    ctx.lineTo(494, 70);
    ctx.lineTo(488, 82);
    ctx.lineTo(24, 158);
    ctx.closePath();
    ctx.fill();

    // Bold "MERCURY" wordmark
    ctx.fillStyle = '#f8fafc';
    ctx.font = 'italic 900 54px sans-serif';
    ctx.fillText('MERCURY', 42, 112);

    // Large silver "60" horsepower badge
    ctx.fillStyle = '#e2e8f0';
    ctx.font = 'italic 900 72px sans-serif';
    ctx.fillText('60', 340, 198);

    // Subtitle
    ctx.fillStyle = '#cbd5e1';
    ctx.font = 'italic 700 22px sans-serif';
    ctx.fillText('FourStroke', 56, 204);

    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 4;
    return tex;
  }

  private createVinylTexture(baseHex: string, stitchHex: string): THREE.CanvasTexture {
    const canvas = document.createElement('canvas');
    canvas.width = 128;
    canvas.height = 128;
    const ctx = canvas.getContext('2d')!;
    ctx.fillStyle = baseHex;
    ctx.fillRect(0, 0, 128, 128);

    // Subtle diamond stitching grid for realistic marine upholstery
    ctx.strokeStyle = stitchHex;
    ctx.lineWidth = 1.5;
    ctx.setLineDash([4, 3]);
    for (let x = -128; x < 256; x += 32) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x + 128, 128);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(x + 128, 0);
      ctx.lineTo(x, 128);
      ctx.stroke();
    }
    const tex = new THREE.CanvasTexture(canvas);
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(2, 2);
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  }

  private createCorkTexture(): THREE.CanvasTexture {
    const canvas = document.createElement('canvas');
    canvas.width = 128;
    canvas.height = 128;
    const ctx = canvas.getContext('2d')!;
    ctx.fillStyle = '#c29d6d';
    ctx.fillRect(0, 0, 128, 128);
    for (let i = 0; i < 220; i++) {
      const x = (i * 47) % 128;
      const y = (i * 73) % 128;
      const w = 3 + (i % 6);
      const h = 2 + (i % 4);
      ctx.fillStyle = i % 3 === 0 ? '#8c6943' : i % 2 === 0 ? '#a88154' : '#d6b687';
      ctx.fillRect(x, y, w, h);
    }
    const tex = new THREE.CanvasTexture(canvas);
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  }

  private createBraidSpoolTexture(): THREE.CanvasTexture {
    const canvas = document.createElement('canvas');
    canvas.width = 128;
    canvas.height = 64;
    const ctx = canvas.getContext('2d')!;
    ctx.fillStyle = '#4e6334';
    ctx.fillRect(0, 0, 128, 64);
    ctx.strokeStyle = 'rgba(186,214,122,0.52)';
    ctx.lineWidth = 2;
    for (let y = 0; y < 64; y += 4) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(128, y + 3);
      ctx.stroke();
    }
    const tex = new THREE.CanvasTexture(canvas);
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  }
}
