import * as THREE from 'three';
import { CameraMode } from '../types';
import { getRiverbedHeight } from '../world/Environment';
import { SpotId } from '../types';

/**
 * Orchestrates seamless transitions between above-water deck views,
 * cinematic cast tracking, the signature underwater lure-action camera,
 * dynamic fight framing, and trophy boat-side showcase.
 */
export class CameraController {
  public readonly camera: THREE.PerspectiveCamera;
  private desiredPos = new THREE.Vector3(6.8, 3.2, -5.8);
  private desiredLook = new THREE.Vector3(0, 0.9, 2.0);
  private currentLook = new THREE.Vector3(0, 0.9, 2.0);
  private smoothPos = new THREE.Vector3(6.8, 3.2, -5.8);
  private wasUnderwater = false;

  constructor(aspect: number) {
    this.camera = new THREE.PerspectiveCamera(56, aspect, 0.12, 440);
    this.camera.position.copy(this.smoothPos);
    this.camera.lookAt(this.currentLook);
  }

  public resize(aspect: number): void {
    this.camera.aspect = aspect;
    this.camera.updateProjectionMatrix();
  }

  public update(params: {
    dt: number;
    time: number;
    mode: CameraMode;
    spotId: SpotId;
    boatY: number;
    aimX: number; // -1..1 normalized mouse X
    aimY: number; // -1..1 normalized mouse Y
    lurePos: THREE.Vector3;
    fishPos: THREE.Vector3 | null;
    fishBreaching: boolean;
    onCrossSurface: (submerged: boolean) => void;
  }): { isUnderwater: boolean } {
    const { dt, time, mode, spotId, boatY, aimX, aimY, lurePos, fishPos, fishBreaching } = params;
    let lerpRate = 4.6;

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
    } else if (mode === 'castFlight') {
      // Track the lure sailing through the Fredericton river air toward splashdown
      this.desiredPos.set(
        THREE.MathUtils.clamp(lurePos.x * 0.35 + 1.4, -4, 4),
        2.85 + Math.max(0, lurePos.y * 0.25),
        Math.max(1.2, lurePos.z * 0.38 - 1.8)
      );
      this.desiredLook.copy(lurePos);
      lerpRate = 6.2;
    } else if (mode === 'underwater') {
      // SIGNATURE MECHANIC: Cinematic 3/4 front-side hero tracking angle below the surface!
      // Shows BOTH the lure's vivid wobble/flash/kick AND any stalking fish right behind it.
      const orbitAngle = -aimX * 1.15;
      const camDist = 2.08;
      const boatSideDir = new THREE.Vector3(0, 0, 2.2).sub(lurePos);
      boatSideDir.y = 0;
      if (boatSideDir.lengthSq() < 0.01) boatSideDir.set(0, 0, -1);
      boatSideDir.normalize();

      const sideVec = new THREE.Vector3(-boatSideDir.z, 0, boatSideDir.x);
      // Offset toward front-side of lure (slightly ahead toward boat + laterally out to the side)
      const camOffset = boatSideDir
        .clone()
        .multiplyScalar(Math.cos(orbitAngle) * 1.35 + 0.55)
        .add(sideVec.clone().multiplyScalar(Math.sin(orbitAngle) * 1.85 + 1.65));

      const bottomHere = getRiverbedHeight(lurePos.x + camOffset.x, lurePos.z + camOffset.z, spotId);
      const rawCamY = lurePos.y - 0.14 - aimY * 0.65;
      const clampedY = THREE.MathUtils.clamp(rawCamY, bottomHere + 0.55, -0.58);

      this.desiredPos.set(
        lurePos.x + camOffset.x * (camDist / 2.45),
        clampedY,
        lurePos.z + camOffset.z * (camDist / 2.45)
      );
      // Slight backward bias so any fish stalking behind the lure enters cleanly into frame
      this.desiredLook.set(
        lurePos.x,
        lurePos.y + 0.06,
        lurePos.z + 0.35
      );
      lerpRate = 5.2;
    } else if (mode === 'fight' && fishPos) {
      if (fishBreaching || fishPos.z < 5.8) {
        // Lift above surface seamlessly to watch the fish leap or come boat-side!
        this.desiredPos.set(
          fishPos.x * 0.32 + 2.1,
          2.3 + boatY,
          Math.max(0.8, fishPos.z - 5.4)
        );
        this.desiredLook.copy(fishPos);
        lerpRate = 6.2;
      } else {
        // Thrilling underwater fight tracking cam with safe minimum offset (>= 3.2m) to avoid near-plane slicing
        const sideSign = fishPos.x > 0 ? -1 : 1;
        const offsetX = sideSign * 3.35;
        const offsetZ = -2.85;
        const bottomAtCam = getRiverbedHeight(fishPos.x + offsetX, fishPos.z + offsetZ, spotId);
        const targetY = THREE.MathUtils.clamp(fishPos.y + 0.25, bottomAtCam + 0.65, -0.78);
        this.desiredPos.set(
          fishPos.x + offsetX,
          targetY,
          Math.max(3.6, fishPos.z + offsetZ)
        );
        this.desiredLook.copy(fishPos);
        lerpRate = 5.6;
      }
    } else if (mode === 'trophy' && fishPos) {
      // Showcase trophy fish lifted proudly beside the crimson Lowe 165 Stinger gunwale
      this.desiredPos.set(2.85, 1.85 + boatY, 4.9);
      this.desiredLook.set(0.3, 0.85, 2.55);
      lerpRate = 4.2;
    }

    const alpha = 1 - Math.exp(-dt * lerpRate);
    this.smoothPos.lerp(this.desiredPos, alpha);
    this.currentLook.lerp(this.desiredLook, alpha);

    // Subtle handheld boat/underwater drift
    this.camera.position.copy(this.smoothPos);
    this.camera.lookAt(this.currentLook);

    const isUnderwater = this.camera.position.y < -0.1;
    if (isUnderwater !== this.wasUnderwater) {
      this.wasUnderwater = isUnderwater;
      params.onCrossSurface(isUnderwater);
    }

    return { isUnderwater };
  }
}
