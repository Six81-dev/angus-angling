import * as THREE from 'three';
import {
  FishAIState,
  LureId,
  SonarEcho,
  SpeciesId,
  SpotConfig,
} from '../types';
import { SPECIES } from '../data/species';
import { LURES } from '../data/lures';
import { createFishSkinTexture } from '../utils/ProceduralTextures';
import { getRiverbedHeight } from './Environment';

export interface ActiveFish {
  id: string;
  speciesId: SpeciesId;
  weightLb: number;
  lengthIn: number;
  mesh: THREE.Group;
  bodyMesh: THREE.Mesh;
  basePositions: Float32Array;
  tailGroup: THREE.Group;
  position: THREE.Vector3;
  velocity: THREE.Vector3;
  headingYaw: number;
  swimPhase: number;
  state: FishAIState;
  stateTimer: number;
  patrolCenter: THREE.Vector3;
  patrolRadius: number;
  targetDepthM: number;
  interest: number;
  stamina: number;
  maxStamina: number;
  breaching: boolean;
  breachVy: number;
  runDir: number;
}

export interface FishUpdateCallbacks {
  onStrike: (fish: ActiveFish) => void;
  onBreach: (fish: ActiveFish) => void;
  onSplash: (x: number, z: number, amp: number) => void;
}

/**
 * Manages 16 lifelike 3D fish patrolling the Fredericton river spot,
 * reacting to Angus's lure presentation underwater with authentic
 * follow -> strike -> fight -> breach AI behaviors.
 */
export class FishSystem {
  public readonly group = new THREE.Group();
  private fishes: ActiveFish[] = [];
  private spot: SpotConfig;
  private fishCounter = 0;
  private tempVec = new THREE.Vector3();

  constructor(scene: THREE.Scene, spot: SpotConfig) {
    this.spot = spot;
    scene.add(this.group);
    this.populateSpot(spot);
  }

  private pickSpeciesWeighted(spot: SpotConfig): SpeciesId {
    const entries = Object.entries(spot.speciesWeights) as [SpeciesId, number][];
    const total = entries.reduce((sum, [, w]) => sum + w, 0);
    let r = Math.random() * total;
    for (const [id, w] of entries) {
      r -= w;
      if (r <= 0) return id;
    }
    return 'smallmouth';
  }

  private buildFishMesh(speciesId: SpeciesId, lengthScaleFactor: number): {
    root: THREE.Group;
    bodyMesh: THREE.Mesh;
    basePositions: Float32Array;
    tailGroup: THREE.Group;
  } {
    const spec = SPECIES[speciesId];
    const { lengthScale, heightRatio, widthRatio, snoutRatio, tailFork } = spec.bodyAspect;
    const len = lengthScale * lengthScaleFactor;
    const height = len * heightRatio;
    const width = len * widthRatio;

    const root = new THREE.Group();
    const skinTex = createFishSkinTexture(speciesId);
    const bodyMat = new THREE.MeshPhysicalMaterial({
      map: skinTex,
      roughness: speciesId === 'sturgeon' ? 0.56 : 0.24,
      metalness: speciesId === 'striped-bass' ? 0.55 : speciesId === 'perch' ? 0.3 : 0.22,
      clearcoat: speciesId === 'sturgeon' ? 0.25 : 0.85,
      clearcoatRoughness: 0.16,
    });

    // Parametric lofted fish body oriented along Z (+Z = nose, -Z = tail peduncle)
    const bodyGeo = new THREE.SphereGeometry(0.5, 22, 14);
    const pos = bodyGeo.getAttribute('position') as THREE.BufferAttribute;
    const uv = bodyGeo.getAttribute('uv') as THREE.BufferAttribute;
    for (let i = 0; i < pos.count; i++) {
      let x = pos.getX(i);
      let y = pos.getY(i);
      let z = pos.getZ(i);

      // Taper smoothly toward caudal peduncle and rounded head/snout (avoid pinched diamond profile)
      const zNorm = z + 0.5; // 0 = tail, 1 = nose
      let profileH = 1.0;
      let profileW = 1.0;
      if (zNorm < 0.55) {
        const t = Math.max(0.0, zNorm / 0.55);
        profileH = 0.3 + Math.pow(t, 0.58) * 0.7;
        profileW = 0.24 + Math.pow(t, 0.68) * 0.76;
      } else {
        const t = Math.max(0.0, (1 - zNorm) / 0.45);
        profileH = 0.28 + Math.pow(t, 0.46 - snoutRatio * 0.14) * 0.72;
        profileW = 0.28 + Math.pow(t, 0.48) * 0.72;
      }

      // Slightly flatten sturgeon underside
      if (speciesId === 'sturgeon' && y < 0) {
        y *= 0.62;
      }

      x *= width * profileW * 2;
      y *= height * profileH * 2;
      z *= len;
      pos.setXYZ(i, x, y, z);

      // Align planar side UVs cleanly so dorsal is top, head is left (x=0 -> nose)
      uv.setXY(i, 1 - zNorm, 0.5 + (y / Math.max(0.01, height)) * 0.5);
    }
    bodyGeo.computeVertexNormals();
    const basePositions = new Float32Array((pos.array as Float32Array).length);
    basePositions.set(pos.array as Float32Array);

    const bodyMesh = new THREE.Mesh(bodyGeo, bodyMat);
    bodyMesh.castShadow = false;
    root.add(bodyMesh);

    // Translucent tinted fins
    const finMat = new THREE.MeshStandardMaterial({
      color: spec.palette.fin,
      roughness: 0.48,
      metalness: 0.1,
      transparent: true,
      opacity: 0.86,
      side: THREE.DoubleSide,
    });

    // Dorsal fin
    const dorsalGeo = new THREE.PlaneGeometry(len * 0.34, height * 0.48);
    dorsalGeo.rotateY(Math.PI / 2);
    const dorsal = new THREE.Mesh(dorsalGeo, finMat);
    dorsal.position.set(0, height * 0.56, speciesId === 'muskie' || speciesId === 'pickerel' ? -len * 0.18 : 0);
    dorsal.rotation.x = -0.25;
    root.add(dorsal);

    // Pectoral fins
    const pecGeo = new THREE.PlaneGeometry(len * 0.2, height * 0.34);
    for (const side of [-1, 1]) {
      const pec = new THREE.Mesh(pecGeo, finMat);
      pec.position.set(side * width * 0.46, -height * 0.18, len * 0.18);
      pec.rotation.y = side * 1.15;
      pec.rotation.z = side * 0.45;
      root.add(pec);
    }

    // Anal fin
    const anal = new THREE.Mesh(
      new THREE.PlaneGeometry(len * 0.16, height * 0.3).rotateY(Math.PI / 2),
      finMat
    );
    anal.position.set(0, -height * 0.42, -len * 0.22);
    root.add(anal);

    // Forked caudal tail fin pivot
    const tailGroup = new THREE.Group();
    tailGroup.position.set(0, 0, -len * 0.46);

    const tailShape = new THREE.Shape();
    const tLen = len * 0.26;
    const tH = height * 0.68;
    tailShape.moveTo(0, 0);
    tailShape.lineTo(tLen, tH);
    tailShape.lineTo(tLen * (1 - tailFork * 1.2), 0);
    tailShape.lineTo(tLen, speciesId === 'sturgeon' ? -tH * 0.58 : -tH);
    tailShape.closePath();

    const tailGeo = new THREE.ShapeGeometry(tailShape);
    tailGeo.rotateY(Math.PI / 2);
    const tail = new THREE.Mesh(tailGeo, finMat);
    tail.rotation.y = Math.PI;
    tailGroup.add(tail);
    root.add(tailGroup);

    // Realistic glossy eyes
    const eyeMat = new THREE.MeshStandardMaterial({ color: spec.palette.eye, roughness: 0.16 });
    const irisMat = new THREE.MeshStandardMaterial({ color: spec.palette.iris, roughness: 0.08 });
    const eyeR = Math.max(0.014, height * 0.1);
    for (const side of [-1, 1]) {
      const eye = new THREE.Mesh(new THREE.SphereGeometry(eyeR, 10, 8), eyeMat);
      eye.position.set(side * width * 0.38, height * 0.13, len * 0.34);
      root.add(eye);
      const pupil = new THREE.Mesh(new THREE.SphereGeometry(eyeR * 0.62, 8, 8), irisMat);
      pupil.position.set(side * (width * 0.38 + eyeR * 0.45), height * 0.13, len * 0.345);
      root.add(pupil);
    }

    // Sturgeon sensory barbels under snout
    if (speciesId === 'sturgeon') {
      const barbelMat = new THREE.MeshStandardMaterial({ color: '#8f8264', roughness: 0.7 });
      for (const bx of [-0.045, -0.018, 0.018, 0.045]) {
        const barbel = new THREE.Mesh(new THREE.CylinderGeometry(0.004, 0.002, 0.12, 5), barbelMat);
        barbel.position.set(bx * len, -height * 0.25, len * 0.39);
        barbel.rotation.x = 0.45;
        root.add(barbel);
      }
    }

    return { root, bodyMesh, basePositions, tailGroup };
  }

  public populateSpot(spot: SpotConfig): void {
    this.spot = spot;
    this.fishes.forEach((f) => this.group.remove(f.mesh));
    this.fishes = [];

    const count = 16;
    for (let i = 0; i < count; i++) {
      // Guarantee at least one of each Triple Crown species at Walking Bridge so players can spot them
      let speciesId: SpeciesId;
      if (spot.id === 'walking-bridge' && i < 3) {
        speciesId = (['muskie', 'striped-bass', 'sturgeon'] as SpeciesId[])[i];
      } else {
        speciesId = this.pickSpeciesWeighted(spot);
      }
      this.fishes.push(this.spawnFish(speciesId, i));
    }
  }

  private spawnFish(speciesId: SpeciesId, slotIndex: number): ActiveFish {
    const spec = SPECIES[speciesId];
    // Slightly favor nice quality fish with occasional trophy giants
    const sizeRoll = Math.pow(Math.random(), 0.78);
    const weightLb = Number(
      (spec.minWeightLb + sizeRoll * (spec.maxWeightLb - spec.minWeightLb)).toFixed(1)
    );
    const lengthIn = Number(
      (spec.minLengthIn + sizeRoll * (spec.maxLengthIn - spec.minLengthIn)).toFixed(1)
    );
    const sizeScale = 0.8 + sizeRoll * 0.48;

    const { root, bodyMesh, basePositions, tailGroup } = this.buildFishMesh(speciesId, sizeScale);

    // Spread patrolling fish across the castable river arc in front of the boat
    const spreadX = (Math.random() - 0.5) * 32;
    const spreadZ = 9 + ((slotIndex % 6) * 5.2) + Math.random() * 6;
    const bottomY = getRiverbedHeight(spreadX, spreadZ, this.spot.id);
    const waterDepth = Math.max(2.0, -bottomY);

    let targetDepthM = THREE.MathUtils.clamp(
      spec.depthBandM[0] + Math.random() * (spec.depthBandM[1] - spec.depthBandM[0]),
      0.85,
      Math.max(1.1, waterDepth - 0.55)
    );
    if (speciesId === 'sturgeon') {
      targetDepthM = Math.max(1.4, waterDepth - 0.55 - Math.random() * 0.65);
    }

    const pos = new THREE.Vector3(spreadX, -targetDepthM, spreadZ);
    root.position.copy(pos);
    this.group.add(root);

    const maxStamina = spec.staminaBase * (0.85 + sizeRoll * 0.5);
    return {
      id: `fish-${++this.fishCounter}`,
      speciesId,
      weightLb,
      lengthIn,
      mesh: root,
      bodyMesh,
      basePositions,
      tailGroup,
      position: pos,
      velocity: new THREE.Vector3(),
      headingYaw: Math.random() * Math.PI * 2,
      swimPhase: Math.random() * Math.PI * 2,
      state: 'patrol',
      stateTimer: 0,
      patrolCenter: new THREE.Vector3(spreadX, -targetDepthM, spreadZ),
      patrolRadius: 6 + Math.random() * 7,
      targetDepthM,
      interest: 0,
      stamina: maxStamina,
      maxStamina,
      breaching: false,
      breachVy: 0,
      runDir: Math.random() > 0.5 ? 1 : -1,
    };
  }

  public respawnFish(fish: ActiveFish): void {
    this.group.remove(fish.mesh);
    const idx = this.fishes.indexOf(fish);
    if (idx >= 0) {
      this.fishes[idx] = this.spawnFish(this.pickSpeciesWeighted(this.spot), idx);
    }
  }

  public resetNonFightFish(): void {
    for (const f of this.fishes) {
      if (f.state === 'curious' || f.state === 'follow' || f.state === 'strike') {
        f.state = 'patrol';
        f.interest = 0;
        f.stateTimer = 0;
      }
    }
  }

  private animateBodyUndulation(fish: ActiveFish, speed: number, thrash: number): void {
    const pos = fish.bodyMesh.geometry.getAttribute('position') as THREE.BufferAttribute;
    const base = fish.basePositions;
    const amp = (0.045 + speed * 0.025 + thrash * 0.095);
    const phase = fish.swimPhase;
    const spec = SPECIES[fish.speciesId];
    const len = spec.bodyAspect.lengthScale;

    for (let i = 0; i < pos.count; i++) {
      const bx = base[i * 3];
      const by = base[i * 3 + 1];
      const bz = base[i * 3 + 2];
      // Rear half flexes smoothly in an S-curve
      const t = Math.max(0, 0.48 - bz / Math.max(0.4, len));
      const flex = Math.sin(phase - t * 4.8) * amp * (t * 2.2);
      pos.setXYZ(i, bx + flex, by, bz);
    }
    pos.needsUpdate = true;

    fish.tailGroup.rotation.y = Math.sin(phase - 2.3) * (0.34 + thrash * 0.42);
  }

  public update(params: {
    dt: number;
    lurePos: THREE.Vector3 | null;
    lureId: LureId;
    lureActive: boolean;
    retrieveSpeed: number;
    twitchImpulse: number;
    hookedFish: ActiveFish | null;
    tension: number;
    rodSidePull: number;
    isReeling: boolean;
    callbacks: FishUpdateCallbacks;
  }): {
    followingCount: number;
    followingSpecies: string | null;
    curiousCount: number;
  } {
    const { dt, lurePos, lureId, lureActive, retrieveSpeed, twitchImpulse, hookedFish, callbacks } = params;
    const lureSpec = LURES[lureId];
    let followingCount = 0;
    let followingSpecies: string | null = null;
    let curiousCount = 0;
    let hasActiveFollower = false;

    for (const f of this.fishes) {
      if (f.state === 'follow' || f.state === 'strike') {
        hasActiveFollower = true;
      }
    }

    for (const fish of this.fishes) {
      const spec = SPECIES[fish.speciesId];
      fish.stateTimer += dt;

      if (fish === hookedFish && fish.state === 'fight') {
        this.updateFightFish(fish, dt, params.tension, params.rodSidePull, params.isReeling, callbacks);
        continue;
      }

      const bottomY = getRiverbedHeight(fish.position.x, fish.position.z, this.spot.id);
      const minY = Math.min(-0.6, bottomY + 0.42);
      const maxY = -0.58;

      if (fish.state === 'spooked') {
        const speed = spec.speedMs * 1.6;
        fish.position.x += Math.sin(fish.headingYaw) * speed * dt;
        fish.position.z += Math.cos(fish.headingYaw) * speed * dt;
        fish.swimPhase += dt * 15;
        this.animateBodyUndulation(fish, 1.5, 0.25);
        if (fish.stateTimer > 3.8) {
          fish.state = 'patrol';
          fish.stateTimer = 0;
          fish.interest = 0;
        }
      } else if (lureActive && lurePos && !hookedFish) {
        const dist = fish.position.distanceTo(lurePos);
        const affinity = spec.preferredLures[lureId];
        const attractRange = 13.5 * affinity;

        if (fish.state === 'patrol') {
          if (dist < attractRange && !hasActiveFollower) {
            const speedFit =
              retrieveSpeed >= lureSpec.optimalRetrieveSpeed[0] - 0.15 &&
              retrieveSpeed <= lureSpec.optimalRetrieveSpeed[1] + 0.2
                ? 1.45
                : 0.9;
            const stimulus =
              affinity *
              speedFit *
              (0.6 + retrieveSpeed * 0.65 + twitchImpulse * 0.95) *
              spec.aggression;
            fish.interest += stimulus * dt * 1.35;
            if (fish.interest > 0.55) {
              fish.state = 'curious';
              fish.stateTimer = 0;
            }
          } else {
            fish.interest = Math.max(0, fish.interest - dt * 0.25);
          }
          this.stepPatrol(fish, dt, spec.speedMs * 0.48, minY, maxY);
        } else if (fish.state === 'curious') {
          curiousCount++;
          // Turn and swim smoothly toward the moving lure
          this.tempVec.copy(lurePos).sub(fish.position);
          const targetYaw = Math.atan2(this.tempVec.x, this.tempVec.z);
          fish.headingYaw = lerpAngle(fish.headingYaw, targetYaw, dt * 3.8);

          const approachSpeed = spec.speedMs * 0.92;
          fish.position.add(this.tempVec.normalize().multiplyScalar(approachSpeed * dt));
          fish.position.y = THREE.MathUtils.clamp(fish.position.y, minY, maxY);
          fish.swimPhase += dt * 9.5;
          this.animateBodyUndulation(fish, 0.9, 0.06);

          if (dist < 2.8) {
            fish.state = 'follow';
            fish.stateTimer = 0;
            hasActiveFollower = true;
          } else if (dist > attractRange + 6 || fish.stateTimer > 8.5) {
            fish.state = 'patrol';
            fish.interest = 0;
          }
        } else if (fish.state === 'follow') {
          followingCount++;
          followingSpecies = spec.name;

          // Dramatic cinematic stalking trail just behind the lure!
          this.tempVec.copy(lurePos).sub(fish.position);
          const flatDist = Math.hypot(this.tempVec.x, this.tempVec.z);
          const targetYaw = Math.atan2(this.tempVec.x, this.tempVec.z);
          fish.headingYaw = lerpAngle(fish.headingYaw, targetYaw, dt * 5.2);

          // Hold 0.8–1.4m behind lure matching its depth so underwater cam shows BOTH clearly
          const desiredOffset = Math.max(0.55, 1.35 - fish.stateTimer * 0.22);
          const moveSpeed = flatDist > desiredOffset ? spec.speedMs * 1.15 : spec.speedMs * 0.45;
          if (flatDist > 0.35) {
            fish.position.x += Math.sin(targetYaw) * moveSpeed * dt;
            fish.position.z += Math.cos(targetYaw) * moveSpeed * dt;
          }
          fish.position.y = THREE.MathUtils.lerp(
            fish.position.y,
            THREE.MathUtils.clamp(lurePos.y - 0.04, minY, maxY),
            dt * 3.2
          );

          fish.swimPhase += dt * (10 + retrieveSpeed * 6);
          this.animateBodyUndulation(fish, 1.0, 0.14);

          // Strike trigger (responsive & thrilling — twitches or steady retrieve provoke the lunge!)
          const strikeChancePerSec =
            (0.45 + twitchImpulse * 1.65 + (retrieveSpeed > 0.2 ? 0.32 : 0)) *
            affinity *
            spec.aggression;
          if (
            fish.stateTimer > 0.85 &&
            dist < 2.2 &&
            (Math.random() < strikeChancePerSec * dt || fish.stateTimer > 3.6)
          ) {
            fish.state = 'strike';
            fish.stateTimer = 0;
            callbacks.onStrike(fish);
          } else if (dist > 7.5) {
            fish.state = 'patrol';
            fish.interest = 0;
          }
        }
      } else {
        if (fish.state !== 'patrol') {
          fish.state = 'patrol';
          fish.interest = 0;
        }
        this.stepPatrol(fish, dt, spec.speedMs * 0.44, minY, maxY);
      }

      fish.mesh.position.copy(fish.position);
      fish.mesh.rotation.set(0, fish.headingYaw, 0);
    }

    return { followingCount, followingSpecies, curiousCount };
  }

  private stepPatrol(
    fish: ActiveFish,
    dt: number,
    speed: number,
    minY: number,
    maxY: number
  ): void {
    const toCenter = this.tempVec.copy(fish.patrolCenter).sub(fish.position);
    toCenter.y = 0;
    const distFromHome = toCenter.length();
    if (distFromHome > fish.patrolRadius) {
      const homeYaw = Math.atan2(toCenter.x, toCenter.z);
      fish.headingYaw = lerpAngle(fish.headingYaw, homeYaw, dt * 1.2);
    } else {
      fish.headingYaw += Math.sin(fish.swimPhase * 0.17 + fish.patrolRadius) * dt * 0.45;
    }

    fish.position.x += Math.sin(fish.headingYaw) * speed * dt;
    fish.position.z += Math.cos(fish.headingYaw) * speed * dt;
    // Gentle current drift correction
    fish.position.y = THREE.MathUtils.lerp(
      fish.position.y,
      THREE.MathUtils.clamp(-fish.targetDepthM, minY, maxY),
      dt * 0.8
    );

    fish.swimPhase += dt * (4.6 + speed * 2.1);
    this.animateBodyUndulation(fish, 0.45, 0.0);
  }

  private updateFightFish(
    fish: ActiveFish,
    dt: number,
    tension: number,
    rodSidePull: number,
    isReeling: boolean,
    callbacks: FishUpdateCallbacks
  ): void {
    const spec = SPECIES[fish.speciesId];
    const boatBow = new THREE.Vector3(0, -0.5, 2.5);
    const toBoat = boatBow.clone().sub(fish.position);
    const dist = Math.hypot(toBoat.x, toBoat.z);

    // Periodic direction reversals & aggressive headshakes
    if (Math.random() < dt * 0.65) {
      fish.runDir *= -1;
    }

    const staminaPct = Math.max(0, fish.stamina / fish.maxStamina);
    const runStrength = spec.fightPower * (0.42 + staminaPct * 0.85);

    // Lateral arcing dart + outward pull when fish has stamina
    const awayYaw = Math.atan2(-toBoat.x, -toBoat.z);
    const lateralYaw = awayYaw + fish.runDir * (0.85 + Math.sin(fish.stateTimer * 1.7) * 0.25);

    // Reeling brings fish inward once player holds healthy tension
    const pullTowardBoat = isReeling ? 1.85 + tension * 1.45 - runStrength * 0.55 : -runStrength * 0.85;
    const towardYaw = Math.atan2(toBoat.x, toBoat.z);

    fish.position.x += (Math.sin(lateralYaw) * runStrength * 1.35 + Math.sin(towardYaw) * pullTowardBoat - rodSidePull * 1.4) * dt;
    fish.position.z += (Math.cos(lateralYaw) * runStrength * 1.35 + Math.cos(towardYaw) * pullTowardBoat) * dt;
    fish.position.z = Math.max(2.9, Math.min(44, fish.position.z));

    // Aerial breach jumps for Smallmouth Bass, Muskie & Pickerel!
    if (fish.breaching) {
      fish.breachVy -= 11.2 * dt;
      fish.position.y += fish.breachVy * dt;
      if (fish.position.y <= -0.75 && fish.breachVy < 0) {
        fish.position.y = -0.75;
        fish.breaching = false;
        callbacks.onSplash(fish.position.x, fish.position.z, 1.35);
      }
    } else {
      const bottomY = getRiverbedHeight(fish.position.x, fish.position.z, this.spot.id);
      const targetY =
        fish.speciesId === 'sturgeon'
          ? Math.min(-0.85, bottomY + 0.65)
          : dist < 8
            ? -0.95
            : THREE.MathUtils.clamp(-1.8 - Math.sin(fish.stateTimer * 1.6) * 0.75, bottomY + 0.5, -0.7);
      fish.position.y = THREE.MathUtils.lerp(fish.position.y, targetY, dt * 2.2);

      // Chance to explode out of the river surface!
      if (
        staminaPct > 0.25 &&
        dist > 6 &&
        dist < 28 &&
        Math.random() < spec.jumpPropensity * 0.14 * dt
      ) {
        fish.breaching = true;
        fish.breachVy = 5.4 + Math.random() * 1.4;
        callbacks.onBreach(fish);
        callbacks.onSplash(fish.position.x, fish.position.z, 1.25);
      }
    }

    fish.headingYaw = lerpAngle(
      fish.headingYaw,
      lateralYaw + Math.sin(fish.stateTimer * spec.headshakeFreq) * 0.3,
      dt * 7.5
    );
    fish.swimPhase += dt * (15 + runStrength * 6);
    this.animateBodyUndulation(fish, 1.6, 0.85);

    fish.mesh.position.copy(fish.position);
    fish.mesh.rotation.set(
      fish.breaching ? -fish.breachVy * 0.12 : 0,
      fish.headingYaw,
      fish.breaching ? Math.sin(fish.stateTimer * 14) * 0.45 : Math.sin(fish.stateTimer * 8) * 0.22
    );
  }

  public getSonarEchoes(): SonarEcho[] {
    return this.fishes.map((f) => {
      const dist = Math.hypot(f.position.x, Math.max(0, f.position.z - 2.0));
      return {
        id: f.id,
        distanceM: dist,
        depthM: Math.max(0.3, -f.position.y),
        size: SPECIES[f.speciesId].bodyAspect.lengthScale,
        speciesId: f.speciesId,
        state: f.state,
      };
    });
  }
}

function lerpAngle(current: number, target: number, alpha: number): number {
  let diff = ((target - current + Math.PI) % (Math.PI * 2)) - Math.PI;
  if (diff < -Math.PI) diff += Math.PI * 2;
  return current + diff * Math.min(1, alpha);
}
