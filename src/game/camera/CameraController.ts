import * as THREE from 'three';
import { CameraMode, FishFightPhase, SpotId } from '../types';
import { getRiverbedHeight } from '../world/Environment';

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = THREE.MathUtils.clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

/**
 * AAA Spring-Arm Camera Director orchestrating seamless transitions between
 * bow deck casting, cast flight, zero-drift underwater lure tracking with
 * dynamic retrieve & fish-proximity pullback, cinematic strike/breach framing,
 * fight side hysteresis, dynamic FOV, and trauma shake.
 */
export class CameraController {
  public readonly camera: THREE.PerspectiveCamera;
  private desiredPos = new THREE.Vector3(6.8, 3.2, -5.8);
  private desiredLook = new THREE.Vector3(0, 0.9, 2.0);
  private currentLook = new THREE.Vector3(0, 0.9, 2.0);
  private smoothPos = new THREE.Vector3(6.8, 3.2, -5.8);
  private wasUnderwater = false;

  // Spring-arm anchoring state (zero lure drift on burn retrieve)
  private lureAnchor = new THREE.Vector3(0, -1.5, 16);
  private smoothOffset = new THREE.Vector3(1.4, -0.15, -1.6);
  private prevMode: CameraMode = 'title';
  private currentFov = 56;
  private trauma = 0;
  private fightSideSign = 1;
  private surfaceCamHold = 0;

  // Scratch vectors (zero per-frame GC allocation)
  private tmpVecA = new THREE.Vector3();
  private tmpVecB = new THREE.Vector3();
  private tmpVecC = new THREE.Vector3();

  constructor(aspect: number) {
    this.camera = new THREE.PerspectiveCamera(56, aspect, 0.12, 440);
    this.camera.position.copy(this.smoothPos);
    this.camera.lookAt(this.currentLook);
  }

  public resize(aspect: number): void {
    this.camera.aspect = aspect;
    this.camera.updateProjectionMatrix();
  }

  public addTrauma(amount: number): void {
    this.trauma = Math.min(1.0, Math.max(0, this.trauma + amount));
  }

  public update(params: {
    dt: number;
    time: number;
    mode: CameraMode;
    spotId: SpotId;
    boatY: number;
    aimX: number; // -1..1 normalized mouse/stick X
    aimY: number; // -1..1 normalized mouse/stick Y
    lurePos: THREE.Vector3;
    lureVel?: THREE.Vector3;
    isReeling?: boolean;
    retrieveSpeed?: number;
    nearbyFishPos?: THREE.Vector3 | null;
    nearbyFishDist?: number;
    nearbyFishLen?: number;
    isStrike?: boolean;
    fishPos: THREE.Vector3 | null;
    fishBodyLen?: number;
    fishStamina?: number;
    fishBreaching: boolean;
    fishFightPhase?: FishFightPhase | null;
    tension?: number;
    onCrossSurface: (submerged: boolean) => void;
  }): { isUnderwater: boolean } {
    const {
      dt,
      time,
      mode,
      spotId,
      boatY,
      aimX,
      aimY,
      lurePos,
      lureVel,
      isReeling = false,
      retrieveSpeed = 0.5,
      nearbyFishPos = null,
      nearbyFishDist = 99,
      nearbyFishLen = 0.5,
      isStrike = false,
      fishPos,
      fishBodyLen = 0.8,
      fishBreaching,
      fishFightPhase = null,
      tension = 0.4,
    } = params;

    const aspect = Math.max(0.42, this.camera.aspect);
    const portraitBoost = aspect < 1.15 ? THREE.MathUtils.clamp(1.12 / aspect, 1.0, 1.62) : 1.0;
    const baseFov = aspect < 0.85 ? 62 : 56;

    let lerpRate = 4.6;
    let targetFov = baseFov;
    let useSpringArm = false;

    if (mode !== 'fight') {
      this.surfaceCamHold = 0;
    } else if (fishBreaching) {
      this.surfaceCamHold = 0.72;
    } else if (this.surfaceCamHold > 0) {
      this.surfaceCamHold = Math.max(0, this.surfaceCamHold - dt);
    }

    if (mode === 'title') {
      // Hero orbital showcase framing the red Lowe 165 Stinger & Bill Thorpe Walking Bridge
      const angle = Math.PI + 0.62 + Math.sin(time * 0.14) * 0.42;
      const radius = 8.4;
      this.desiredPos.set(
        Math.sin(angle) * radius,
        2.65 + Math.sin(time * 0.25) * 0.28,
        Math.cos(angle) * radius
      );
      this.desiredLook.set(0, 0.65, 2.8);
      lerpRate = 2.4;
      targetFov = baseFov - 2;
    } else if (mode === 'boat') {
      // First-person bow casting deck framing red Lowe bow, elevated Lowrance HDS-9, trolling motor & Fuji-guided rod
      // (+Z bow means -X is screen right)
      this.desiredPos.set(
        0.04 - aimX * 0.24,
        2.36 + boatY + aimY * 0.08,
        -0.55
      );
      this.desiredLook.set(
        -aimX * 13.5,
        -1.35 - aimY * 3.2,
        14.6
      );
      lerpRate = 5.5;
      targetFov = baseFov;
    } else if (mode === 'castFlight') {
      // Track the lure sailing through the Fredericton river air toward splashdown
      this.desiredPos.set(
        THREE.MathUtils.clamp(lurePos.x * 0.35 + 1.4, -4, 4),
        2.85 + Math.max(0, lurePos.y * 0.25),
        Math.max(1.2, lurePos.z * 0.38 - 1.8)
      );
      this.desiredLook.copy(lurePos);
      lerpRate = 7.5;
      targetFov = baseFov + 3;
    } else if (mode === 'underwater') {
      // AAA Spring-Arm Underwater Camera: tightly anchored to lure so it NEVER exits frame,
      // with smooth pullback while reeling or when fish approach, plus gentle look lead.
      useSpringArm = true;
      if (this.prevMode !== 'underwater') {
        this.lureAnchor.copy(lurePos);
        this.smoothOffset.copy(this.smoothPos).sub(lurePos);
        if (this.smoothOffset.length() > 6.5 || this.smoothOffset.y > 0.6) {
          this.smoothOffset.set(0.75, -0.14, -1.0);
        }
      }

      const anchorAlpha = 1 - Math.exp(-dt * 26.0);
      this.lureAnchor.lerp(lurePos, anchorAlpha);

      const orbitAngle = -aimX * 1.05;
      const boatSideDir = this.tmpVecA.set(0, 0, 2.2).sub(lurePos);
      boatSideDir.y = 0;
      if (boatSideDir.lengthSq() < 0.01) boatSideDir.set(0, 0, -1);
      boatSideDir.normalize();

      const sideVec = this.tmpVecB.set(-boatSideDir.z, 0, boatSideDir.x);
      const rawDir = this.tmpVecC
        .copy(boatSideDir)
        .multiplyScalar(Math.cos(orbitAngle) * 0.62 + 0.38)
        .addScaledVector(sideVec, Math.sin(orbitAngle) * 0.72 + 0.68);
      if (rawDir.lengthSq() < 0.001) rawDir.set(0.65, 0, -0.75);
      rawDir.normalize();

      // Dynamic pullback: room to watch lure wobble while reeling + room for stalking fish!
      // Close enough to watch a true-to-size lure work, easing back as a fish comes in
      const baseDist = 0.68;
      const reelPullback = isReeling ? 0.12 + retrieveSpeed * 0.2 : 0;
      const proxT = nearbyFishPos && nearbyFishDist < 7.0 ? smoothstep(7.0, 1.6, nearbyFishDist) : 0;
      const proximityPullback = proxT * (0.12 + nearbyFishLen * 0.7 + Math.min(0.35, nearbyFishDist * 0.1));
      const strikeScale = isStrike ? 0.86 : 1.0;
      const targetDist = (baseDist + reelPullback + proximityPullback) * portraitBoost * strikeScale;

      const offsetY = THREE.MathUtils.clamp(-0.05 - aimY * 0.4, -0.75, 0.4);
      const desiredOffset = this.tmpVecA.set(
        rawDir.x * targetDist,
        offsetY,
        rawDir.z * targetDist
      );

      const offsetAlpha = 1 - Math.exp(-dt * 4.8);
      this.smoothOffset.lerp(desiredOffset, offsetAlpha);
      this.smoothPos.copy(this.lureAnchor).add(this.smoothOffset);

      const bottomHere = getRiverbedHeight(this.smoothPos.x, this.smoothPos.z, spotId);
      this.smoothPos.y = THREE.MathUtils.clamp(this.smoothPos.y, bottomHere + 0.32, -0.3);

      // Lead slightly along lure velocity so fast retrieves stay dead-center in the frame
      this.desiredLook.copy(lurePos);
      if (lureVel) {
        this.desiredLook.addScaledVector(lureVel, 0.08);
      }
      this.desiredLook.y += 0.015;

      // Gently weight framing toward approaching/striking fish while keeping lure locked in safe zone
      if (nearbyFishPos && proxT > 0.01) {
        const blend = isStrike ? 0.42 : Math.min(0.32, proxT * 0.34);
        const shiftX = THREE.MathUtils.clamp((nearbyFishPos.x - this.desiredLook.x) * blend, -0.45, 0.45);
        const shiftY = THREE.MathUtils.clamp((nearbyFishPos.y - this.desiredLook.y) * blend, -0.25, 0.25);
        const shiftZ = THREE.MathUtils.clamp((nearbyFishPos.z - this.desiredLook.z) * blend, -0.45, 0.45);
        this.desiredLook.x += shiftX;
        this.desiredLook.y += shiftY;
        this.desiredLook.z += shiftZ;
      }

      const lookAlpha = 1 - Math.exp(-dt * 22.0);
      this.currentLook.lerp(this.desiredLook, lookAlpha);

      targetFov =
        baseFov -
        9 +
        (isReeling ? 3.5 + retrieveSpeed * 2.5 : 0) +
        proxT * 2.5 -
        (isStrike ? 6.5 : 0);
    } else if (mode === 'fight' && fishPos) {
      // Hysteresis prevents side-flipping whip pans when fish cross x = 0
      if (fishPos.x > 1.8) this.fightSideSign = -1;
      else if (fishPos.x < -1.8) this.fightSideSign = 1;

      const distToBow = Math.hypot(fishPos.x, Math.max(0, fishPos.z - 2.4));
      const isJumpCloseup =
        fishBreaching ||
        this.surfaceCamHold > 0 ||
        (fishFightPhase === 'surface-surge' && fishPos.y > -0.65);

      if (isJumpCloseup) {
        // Priority 1: Dramatic zoom-in closeup action shot whenever the fish goes to jump at ANY distance!
        const closeupDist =
          THREE.MathUtils.clamp(1.65 + fishBodyLen * 1.45, 2.2, 3.9) *
          Math.min(1.32, portraitBoost);
        this.desiredPos.set(
          fishPos.x + this.fightSideSign * closeupDist * 0.72,
          Math.max(0.42, fishPos.y * 0.45 + 0.48) + boatY * 0.2,
          Math.max(2.6, fishPos.z - closeupDist * 0.7)
        );
        this.desiredLook.set(
          fishPos.x,
          Math.max(0.18, fishPos.y + 0.14),
          fishPos.z
        );
        const lookAlpha = 1 - Math.exp(-dt * 20.0);
        this.currentLook.lerp(this.desiredLook, lookAlpha);
        const posAlpha = 1 - Math.exp(-dt * 9.5);
        this.smoothPos.lerp(this.desiredPos, posAlpha);
        useSpringArm = true;
        targetFov = fishBreaching ? baseFov - 13 : baseFov - 7;
      } else if (distToBow < 7.8) {
        // Priority 2: Bow deck fight view strictly once the fish is close to the boat (~25 ft)
        const deckCamX = THREE.MathUtils.clamp(
          -fishPos.x * 0.14 + this.fightSideSign * 0.48,
          -1.5,
          1.5
        );
        this.desiredPos.set(deckCamX, 2.26 + boatY, 0.15);
        this.desiredLook.set(
          fishPos.x,
          Math.max(-0.45, fishPos.y),
          fishPos.z
        );
        lerpRate = 6.2;
        targetFov = baseFov - 2;
        if (tension > 0.72 || fishFightPhase === 'power-run') {
          this.trauma = Math.max(
            this.trauma,
            tension > 0.72 ? (tension - 0.72) * 0.42 : 0.12
          );
        }
      } else {
        // Priority 3: Anchored underwater fight spring-arm scaled to fish body length & active fight phase
        useSpringArm = true;
        if (this.prevMode !== 'fight') {
          this.lureAnchor.copy(fishPos);
          this.smoothOffset.copy(this.smoothPos).sub(fishPos);
        }
        // Plunge swiftly back below the surface right after a surface breach hold ends
        if (this.smoothPos.y > -0.15) {
          this.smoothOffset.y = Math.min(this.smoothOffset.y, -0.45);
        }
        const anchorAlpha = 1 - Math.exp(-dt * 16.0);
        this.lureAnchor.lerp(fishPos, anchorAlpha);

        const phaseDistMult = fishFightPhase === 'deep-dive' ? 1.12 : 1.0;
        const phaseOffsetY =
          fishFightPhase === 'surface-surge'
            ? -0.55
            : fishFightPhase === 'deep-dive'
              ? 0.55
              : 0.28;

        const fightDist =
          Math.max(3.35, 2.75 + fishBodyLen * 1.45) *
          Math.min(1.42, portraitBoost) *
          phaseDistMult;
        const desiredOffset = this.tmpVecA.set(
          this.fightSideSign * fightDist * 0.76,
          phaseOffsetY,
          -fightDist * 0.65
        );
        const offsetAlpha = 1 - Math.exp(-dt * (this.smoothPos.y > -0.15 ? 7.8 : 4.2));
        this.smoothOffset.lerp(desiredOffset, offsetAlpha);
        this.smoothPos.copy(this.lureAnchor).add(this.smoothOffset);
        this.smoothPos.z = Math.max(3.4, this.smoothPos.z);

        const bottomAtCam = getRiverbedHeight(this.smoothPos.x, this.smoothPos.z, spotId);
        this.smoothPos.y = THREE.MathUtils.clamp(this.smoothPos.y, bottomAtCam + 0.65, -0.72);

        this.desiredLook.copy(fishPos);
        const lookAlpha = 1 - Math.exp(-dt * 16.0);
        this.currentLook.lerp(this.desiredLook, lookAlpha);

        targetFov =
          baseFov +
          tension * 6.0 +
          (fishFightPhase === 'power-run' ? 4.5 : 0);
        // Subtle drag-scream rumble when pushing critical tension or blistering power run
        if (tension > 0.72 || fishFightPhase === 'power-run') {
          this.trauma = Math.max(
            this.trauma,
            tension > 0.72 ? (tension - 0.72) * 0.5 : 0.14
          );
        }
      }
    } else if (mode === 'trophy' && fishPos) {
      // Hero 360° trophy showcase framing the gleaming fish in the upper 55% above the bottom plaque
      const showcaseDist =
        THREE.MathUtils.clamp(fishBodyLen * 1.38 + 0.55, 0.95, 2.45) *
        Math.min(1.36, portraitBoost);
      this.desiredPos.set(
        fishPos.x + 0.15,
        fishPos.y + 0.12 + boatY * 0.25,
        fishPos.z + showcaseDist
      );
      this.desiredLook.set(
        fishPos.x,
        fishPos.y - showcaseDist * (aspect < 0.85 ? 0.2 : 0.15),
        fishPos.z
      );
      lerpRate = 4.6;
      targetFov = aspect < 0.85 ? 50 : 44;
    }

    if (!useSpringArm) {
      const alpha = 1 - Math.exp(-dt * lerpRate);
      this.smoothPos.lerp(this.desiredPos, alpha);
      this.currentLook.lerp(this.desiredLook, alpha);
    }

    this.prevMode = mode;

    // Smooth dynamic FOV transitions
    const fovAlpha = 1 - Math.exp(-dt * 5.5);
    this.currentFov = THREE.MathUtils.lerp(this.currentFov, targetFov, fovAlpha);
    if (Math.abs(this.camera.fov - this.currentFov) > 0.02) {
      this.camera.fov = this.currentFov;
      this.camera.updateProjectionMatrix();
    }

    // Decaying trauma shake (strike thump, hookset impact, breach splash, high-tension rumble)
    this.trauma = Math.max(0, this.trauma - dt * 1.65);
    const shake = this.trauma * this.trauma;
    const shakeX = shake * (Math.sin(time * 43.0) * 0.14 + Math.sin(time * 71.0) * 0.06);
    const shakeY = shake * (Math.cos(time * 39.0) * 0.11 + Math.sin(time * 63.0) * 0.05);
    const shakeLookX = shake * Math.sin(time * 51.0) * 0.18;
    const shakeLookY = shake * Math.cos(time * 47.0) * 0.14;

    this.camera.position.set(
      this.smoothPos.x + shakeX,
      this.smoothPos.y + shakeY,
      this.smoothPos.z
    );
    this.camera.lookAt(
      this.currentLook.x + shakeLookX,
      this.currentLook.y + shakeLookY,
      this.currentLook.z
    );

    const isUnderwater = this.camera.position.y < -0.1;
    if (isUnderwater !== this.wasUnderwater) {
      this.wasUnderwater = isUnderwater;
      params.onCrossSurface(isUnderwater);
    }

    return { isUnderwater };
  }
}
