import * as THREE from 'three';
import {
  createBoatDecalTexture,
  createMarineCarpetTexture,
} from '../utils/ProceduralTextures';
import { getWaterWaveHeight } from './Environment';

/**
 * Sculpted Red Lowe 165 Stinger aluminum Mod-V bass boat (~5.0m long, 2.1m beam).
 * Bow points toward +Z (facing the fishing river & Bill Thorpe Walking Bridge).
 * Includes metallic crimson red topsides, brushed aluminum lower hull, side decals,
 * carpeted bow/stern casting decks, Minn Kota trolling motor, bow Lowrance fishfinder,
 * starboard side console, twin bucket seats, Mercury FourStroke outboard, and flexing rod.
 */
export class LoweBoat {
  public readonly group = new THREE.Group();
  public readonly hullGroup = new THREE.Group();
  public readonly rodPivot = new THREE.Group();
  public readonly reelHandlePivot = new THREE.Group();

  private readonly rodSegments = 14;
  private rodMesh!: THREE.Mesh;
  private rodPoints: THREE.Vector3[] = [];
  private rodTipLocal = new THREE.Vector3(0.45, 2.2, 4.1);
  private rodCurveRadius = 0.022;
  private rodMat!: THREE.MeshStandardMaterial;

  private propMesh!: THREE.Group;
  private lowranceScreenCtx!: CanvasRenderingContext2D;
  private lowranceTexture!: THREE.CanvasTexture;

  private pitchVel = 0;
  private rollVel = 0;
  private swayYaw = 0;
  private rodBend = 0;
  private rodCharge = 0;
  private rodSidePull = 0;

  constructor() {
    this.buildHull();
    this.buildDecksAndLockers();
    this.buildSideConsoleAndSeats();
    this.buildTrollingMotorAndElectronics();
    this.buildMercuryOutboard();
    this.buildCastingRod();

    this.group.add(this.hullGroup);
    // Position boat slightly angled gracefully facing +Z down/across river
    this.group.position.set(0, 0.06, 0);
  }

  private buildHull(): void {
    // 2D planform of the Lowe 165 Stinger Mod-V hull (Z = length, X = half beam)
    const hullShape = new THREE.Shape();
    hullShape.moveTo(0, 2.65); // sharp modified-V bow tip
    hullShape.bezierCurveTo(0.45, 2.52, 0.88, 2.15, 1.04, 1.35);
    hullShape.lineTo(1.06, -1.75);
    hullShape.quadraticCurveTo(1.04, -2.32, 0.94, -2.42);
    hullShape.lineTo(-0.94, -2.42);
    hullShape.quadraticCurveTo(-1.04, -2.32, -1.06, -1.75);
    hullShape.lineTo(-1.04, 1.35);
    hullShape.bezierCurveTo(-0.88, 2.15, -0.45, 2.52, 0, 2.65);

    // Metallic crimson red upper hull (Signature Lowe Stinger red!)
    const redPaint = new THREE.MeshPhysicalMaterial({
      color: '#b8141f',
      metalness: 0.54,
      roughness: 0.22,
      clearcoat: 0.92,
      clearcoatRoughness: 0.14,
    });

    const upperExtrude = new THREE.ExtrudeGeometry(hullShape, {
      depth: 0.42,
      bevelEnabled: true,
      bevelThickness: 0.04,
      bevelSize: 0.03,
      bevelSegments: 3,
      curveSegments: 22,
    });
    upperExtrude.rotateX(Math.PI / 2);
    const upperHull = new THREE.Mesh(upperExtrude, redPaint);
    upperHull.position.y = 0.56;
    upperHull.castShadow = true;
    upperHull.receiveShadow = true;
    this.hullGroup.add(upperHull);

    // Brushed raw aluminum lower V-hull band
    const aluMat = new THREE.MeshStandardMaterial({
      color: '#c9cfd6',
      metalness: 0.82,
      roughness: 0.34,
    });
    const lowerExtrude = new THREE.ExtrudeGeometry(hullShape, {
      depth: 0.24,
      bevelEnabled: true,
      bevelThickness: 0.025,
      bevelSize: 0.015,
      bevelSegments: 2,
      curveSegments: 18,
    });
    lowerExtrude.rotateX(Math.PI / 2);
    const lowerHull = new THREE.Mesh(lowerExtrude, aluMat);
    lowerHull.scale.set(0.95, 1, 0.96);
    lowerHull.position.y = 0.16;
    lowerHull.castShadow = true;
    this.hullGroup.add(lowerHull);

    // Gunwale heavy black rubber rub-rail encircling hull rim
    const railPoints = hullShape.getPoints(38).map((pt) => new THREE.Vector3(pt.x * 1.015, 0.58, pt.y * 1.01));
    railPoints.push(railPoints[0].clone());
    const railCurve = new THREE.CatmullRomCurve3(railPoints, true);
    const railGeo = new THREE.TubeGeometry(railCurve, 64, 0.045, 8, true);
    const railMat = new THREE.MeshStandardMaterial({
      color: '#17191c',
      roughness: 0.72,
      metalness: 0.15,
    });
    const rubRail = new THREE.Mesh(railGeo, railMat);
    this.hullGroup.add(rubRail);

    // "LOWE STINGER 165" decals along both hull sides
    const stbdDecal = new THREE.Mesh(
      new THREE.PlaneGeometry(3.35, 0.54),
      new THREE.MeshStandardMaterial({
        map: createBoatDecalTexture(false),
        transparent: true,
        roughness: 0.3,
        metalness: 0.35,
        depthWrite: false,
      })
    );
    stbdDecal.position.set(1.102, 0.38, -0.35);
    stbdDecal.rotation.y = Math.PI / 2;
    this.hullGroup.add(stbdDecal);

    const portDecal = new THREE.Mesh(
      new THREE.PlaneGeometry(3.35, 0.54),
      new THREE.MeshStandardMaterial({
        map: createBoatDecalTexture(true),
        transparent: true,
        roughness: 0.3,
        metalness: 0.35,
        depthWrite: false,
      })
    );
    portDecal.position.set(-1.102, 0.38, -0.35);
    portDecal.rotation.y = -Math.PI / 2;
    this.hullGroup.add(portDecal);

    // Recessed cockpit dark floor well
    const { map: carpetMap, bumpMap: carpetBump } = createMarineCarpetTexture();
    const cockpitFloor = new THREE.Mesh(
      new THREE.BoxGeometry(1.78, 0.08, 1.55),
      new THREE.MeshStandardMaterial({
        map: carpetMap,
        bumpMap: carpetBump,
        bumpScale: 0.02,
        roughness: 0.94,
      })
    );
    cockpitFloor.position.set(0, 0.25, -0.58);
    cockpitFloor.receiveShadow = true;
    this.hullGroup.add(cockpitFloor);
  }

  private buildDecksAndLockers(): void {
    const { map: carpetMap, bumpMap: carpetBump } = createMarineCarpetTexture();
    const carpetMat = new THREE.MeshStandardMaterial({
      map: carpetMap,
      bumpMap: carpetBump,
      bumpScale: 0.02,
      roughness: 0.95,
      metalness: 0.02,
    });
    const chromeMat = new THREE.MeshStandardMaterial({
      color: '#e6ebf0',
      metalness: 0.94,
      roughness: 0.14,
    });
    const trimMat = new THREE.MeshStandardMaterial({
      color: '#1b1d21',
      roughness: 0.68,
    });

    // Raised bow casting deck (where Angus stands!)
    const bowShape = new THREE.Shape();
    bowShape.moveTo(0, 2.5);
    bowShape.bezierCurveTo(0.42, 2.38, 0.82, 2.02, 0.95, 1.32);
    bowShape.lineTo(0.96, 0.15);
    bowShape.lineTo(-0.96, 0.15);
    bowShape.lineTo(-0.95, 1.32);
    bowShape.bezierCurveTo(-0.82, 2.02, -0.42, 2.38, 0, 2.5);
    const bowDeckGeo = new THREE.ExtrudeGeometry(bowShape, {
      depth: 0.12,
      bevelEnabled: false,
      curveSegments: 16,
    });
    bowDeckGeo.rotateX(Math.PI / 2);
    const bowDeck = new THREE.Mesh(bowDeckGeo, carpetMat);
    bowDeck.position.y = 0.62;
    bowDeck.receiveShadow = true;
    this.hullGroup.add(bowDeck);

    // Metallic crimson red bow cap trim plate
    const bowCap = new THREE.Mesh(
      new THREE.CylinderGeometry(0.18, 0.45, 0.08, 12),
      new THREE.MeshPhysicalMaterial({
        color: '#b8141f',
        metalness: 0.56,
        roughness: 0.22,
        clearcoat: 0.9,
      })
    );
    bowCap.scale.set(1.4, 1, 0.8);
    bowCap.position.set(0, 0.61, 2.32);
    this.hullGroup.add(bowCap);

    // Bow storage locker seams & chrome pull latches
    const lockers = [
      { x: -0.46, z: 0.86, w: 0.64, d: 1.02 },
      { x: 0.46, z: 0.86, w: 0.64, d: 1.02 },
      { x: 0, z: 1.68, w: 0.72, d: 0.42 },
    ];
    for (const l of lockers) {
      const seam = new THREE.Mesh(new THREE.BoxGeometry(l.w, 0.012, l.d), trimMat);
      seam.position.set(l.x, 0.624, l.z);
      this.hullGroup.add(seam);

      const lid = new THREE.Mesh(
        new THREE.BoxGeometry(l.w - 0.04, 0.018, l.d - 0.04),
        carpetMat
      );
      lid.position.set(l.x, 0.626, l.z);
      lid.receiveShadow = true;
      this.hullGroup.add(lid);

      const latch = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.032, 0.015, 12), chromeMat);
      latch.position.set(l.x, 0.64, l.z - l.d * 0.36);
      this.hullGroup.add(latch);
    }

    // Recessed trolling motor foot-pedal tray
    const tray = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.03, 0.46), trimMat);
    tray.position.set(0, 0.625, 2.02);
    this.hullGroup.add(tray);

    // Bow casting pedestal seat (subtle low lean-butt seat slightly port so view stays clean)
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.03, 0.56, 10), chromeMat);
    pole.position.set(-0.32, 0.88, 1.32);
    this.hullGroup.add(pole);

    const leanSeat = new THREE.Mesh(
      new THREE.BoxGeometry(0.36, 0.1, 0.24),
      new THREE.MeshStandardMaterial({ color: '#2b2e33', roughness: 0.68 })
    );
    leanSeat.position.set(-0.32, 1.18, 1.32);
    leanSeat.castShadow = true;
    this.hullGroup.add(leanSeat);

    const seatStripe = new THREE.Mesh(
      new THREE.BoxGeometry(0.37, 0.04, 0.25),
      new THREE.MeshStandardMaterial({ color: '#b8141f', roughness: 0.5 })
    );
    seatStripe.position.set(-0.32, 1.19, 1.32);
    this.hullGroup.add(seatStripe);

    // Rear casting deck & dual aerated livewell hatches
    const rearDeck = new THREE.Mesh(new THREE.BoxGeometry(1.94, 0.28, 1.24), carpetMat);
    rearDeck.position.set(0, 0.48, -1.78);
    rearDeck.receiveShadow = true;
    this.hullGroup.add(rearDeck);

    for (const rx of [-0.46, 0.46]) {
      const latch = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.032, 0.015, 12), chromeMat);
      latch.position.set(rx, 0.63, -1.42);
      this.hullGroup.add(latch);
    }

    // Stainless bow cleats
    for (const cx of [-0.94, 0.94]) {
      const cleat = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.04, 0.16), chromeMat);
      cleat.position.set(cx, 0.64, 1.38);
      this.hullGroup.add(cleat);
    }

    // Stern navigation anchor light
    const lightPole = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.72, 8), chromeMat);
    lightPole.position.set(0.82, 0.95, -2.25);
    this.hullGroup.add(lightPole);

    const lamp = new THREE.Mesh(
      new THREE.SphereGeometry(0.035, 10, 10),
      new THREE.MeshStandardMaterial({
        color: '#fff6d6',
        emissive: '#ffcf7a',
        emissiveIntensity: 1.4,
      })
    );
    lamp.position.set(0.82, 1.33, -2.25);
    this.hullGroup.add(lamp);

    // Red/green bow navigation lamp
    const bowNav = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.05, 0.08), chromeMat);
    bowNav.position.set(0, 0.67, 2.52);
    this.hullGroup.add(bowNav);

    // Spare rod strapped down along port gunwale
    const spareRod = new THREE.Mesh(
      new THREE.CylinderGeometry(0.006, 0.014, 1.95, 6),
      new THREE.MeshStandardMaterial({ color: '#1b1d20', metalness: 0.4, roughness: 0.4 })
    );
    spareRod.rotation.x = Math.PI / 2;
    spareRod.position.set(-0.78, 0.65, 1.05);
    this.hullGroup.add(spareRod);
  }

  private buildSideConsoleAndSeats(): void {
    const consoleMat = new THREE.MeshPhysicalMaterial({
      color: '#20242a',
      roughness: 0.36,
      metalness: 0.28,
      clearcoat: 0.4,
    });
    const redTrim = new THREE.MeshStandardMaterial({
      color: '#b8141f',
      metalness: 0.45,
      roughness: 0.32,
    });

    // Starboard side console
    const consoleBox = new THREE.Mesh(new THREE.BoxGeometry(0.68, 0.56, 0.68), consoleMat);
    consoleBox.position.set(0.56, 0.82, -0.32);
    consoleBox.castShadow = true;
    this.hullGroup.add(consoleBox);

    // Red accent stripe on console face
    const accent = new THREE.Mesh(new THREE.BoxGeometry(0.69, 0.07, 0.7), redTrim);
    accent.position.set(0.56, 0.94, -0.32);
    this.hullGroup.add(accent);

    // Smoked curved acrylic windscreen
    const glass = new THREE.Mesh(
      new THREE.BoxGeometry(0.64, 0.32, 0.04),
      new THREE.MeshPhysicalMaterial({
        color: '#1f2d36',
        transparent: true,
        opacity: 0.62,
        roughness: 0.08,
        metalness: 0.1,
      })
    );
    glass.position.set(0.56, 1.24, -0.1);
    glass.rotation.x = -0.38;
    this.hullGroup.add(glass);

    // Steering wheel
    const wheel = new THREE.Mesh(
      new THREE.TorusGeometry(0.14, 0.018, 8, 18),
      new THREE.MeshStandardMaterial({ color: '#141619', roughness: 0.55 })
    );
    wheel.position.set(0.56, 0.88, -0.68);
    wheel.rotation.x = 0.28;
    this.hullGroup.add(wheel);

    // Backlit marine gauges
    const gaugeMat = new THREE.MeshStandardMaterial({
      color: '#0e161a',
      emissive: '#38bdf8',
      emissiveIntensity: 0.45,
    });
    for (const gx of [0.43, 0.56, 0.69]) {
      const g = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.045, 0.02, 12), gaugeMat);
      g.rotation.x = Math.PI / 2 - 0.2;
      g.position.set(gx, 0.98, -0.66);
      this.hullGroup.add(g);
    }

    // Twin red & charcoal Lowe bucket seats
    const seatBaseMat = new THREE.MeshStandardMaterial({ color: '#272b30', roughness: 0.66 });
    for (const sx of [-0.52, 0.52]) {
      const cushion = new THREE.Mesh(new THREE.BoxGeometry(0.52, 0.12, 0.46), seatBaseMat);
      cushion.position.set(sx, 0.52, -1.04);
      cushion.castShadow = true;
      this.hullGroup.add(cushion);

      const back = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.48, 0.12), seatBaseMat);
      back.position.set(sx, 0.8, -1.24);
      back.rotation.x = -0.14;
      back.castShadow = true;
      this.hullGroup.add(back);

      const bolster = new THREE.Mesh(new THREE.BoxGeometry(0.52, 0.22, 0.04), redTrim);
      bolster.position.set(sx, 0.84, -1.17);
      bolster.rotation.x = -0.14;
      this.hullGroup.add(bolster);
    }
  }

  private buildTrollingMotorAndElectronics(): void {
    const blackMetal = new THREE.MeshStandardMaterial({
      color: '#17191c',
      metalness: 0.65,
      roughness: 0.34,
    });
    const chrome = new THREE.MeshStandardMaterial({
      color: '#dce2e8',
      metalness: 0.9,
      roughness: 0.18,
    });

    // Minn Kota bow trolling motor mount (starboard bow nose)
    const mount = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.09, 0.72), blackMetal);
    mount.position.set(0.32, 0.67, 2.22);
    mount.rotation.y = -0.22;
    this.hullGroup.add(mount);

    // Deployed black shaft dropping straight into water
    const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, 1.55, 10), blackMetal);
    shaft.position.set(0.42, 0.34, 2.52);
    this.hullGroup.add(shaft);

    // Motor control head
    const head = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.11, 0.32), blackMetal);
    head.position.set(0.42, 1.12, 2.52);
    head.rotation.y = 0.25;
    this.hullGroup.add(head);

    // Directional arrow glow on trolling motor head
    const arrow = new THREE.Mesh(
      new THREE.ConeGeometry(0.045, 0.11, 4),
      new THREE.MeshStandardMaterial({
        color: '#ffdf6b',
        emissive: '#f59f00',
        emissiveIntensity: 0.7,
      })
    );
    arrow.rotation.x = Math.PI / 2;
    arrow.position.set(0.42, 1.18, 2.6);
    this.hullGroup.add(arrow);

    // Submerged lower motor pod
    const pod = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.055, 0.34, 10), blackMetal);
    pod.rotation.x = Math.PI / 2;
    pod.position.set(0.42, -0.36, 2.52);
    this.hullGroup.add(pod);

    // Bow Lowrance fishfinder on gimbal mount (visible in bow casting deck view!)
    const screenCanvas = document.createElement('canvas');
    screenCanvas.width = 256;
    screenCanvas.height = 160;
    this.lowranceScreenCtx = screenCanvas.getContext('2d')!;
    this.lowranceTexture = new THREE.CanvasTexture(screenCanvas);
    this.updateLowranceDisplay(18.4);

    const gimbal = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.16, 0.12), chrome);
    gimbal.position.set(-0.34, 0.72, 2.04);
    this.hullGroup.add(gimbal);

    const ffBody = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.22, 0.055), blackMetal);
    ffBody.position.set(-0.34, 0.84, 2.02);
    ffBody.rotation.x = -0.35;
    ffBody.rotation.y = 0.28;
    this.hullGroup.add(ffBody);

    const ffScreen = new THREE.Mesh(
      new THREE.PlaneGeometry(0.27, 0.175),
      new THREE.MeshBasicMaterial({ map: this.lowranceTexture })
    );
    ffScreen.position.set(0, 0, -0.029);
    ffScreen.rotation.y = Math.PI;
    ffBody.add(ffScreen);
  }

  public updateLowranceDisplay(depthFt: number): void {
    const ctx = this.lowranceScreenCtx;
    ctx.fillStyle = '#071b2e';
    ctx.fillRect(0, 0, 256, 160);
    ctx.strokeStyle = 'rgba(72,187,255,0.22)';
    ctx.lineWidth = 1;
    for (let y = 32; y < 160; y += 32) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(256, y);
      ctx.stroke();
    }
    // Riverbed contour band
    ctx.fillStyle = '#b4742a';
    ctx.beginPath();
    ctx.moveTo(0, 160);
    for (let x = 0; x <= 256; x += 16) {
      const y = 112 + Math.sin(x * 0.06 + performance.now() * 0.001) * 14;
      ctx.lineTo(x, y);
    }
    ctx.lineTo(256, 160);
    ctx.closePath();
    ctx.fill();

    // Depth readout
    ctx.fillStyle = '#e6f7ff';
    ctx.font = 'bold 28px monospace';
    ctx.fillText(`${depthFt.toFixed(1)} ft`, 14, 34);
    ctx.fillStyle = '#7dd3fc';
    ctx.font = '13px monospace';
    ctx.fillText('LOWRANCE · WOLASTOQ', 14, 52);

    // Subtle sonar arch
    ctx.strokeStyle = '#ffdf4d';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.arc(165, 86, 14, Math.PI * 1.15, Math.PI * 1.85);
    ctx.stroke();

    this.lowranceTexture.needsUpdate = true;
  }

  private buildMercuryOutboard(): void {
    const glossBlack = new THREE.MeshPhysicalMaterial({
      color: '#111316',
      metalness: 0.42,
      roughness: 0.14,
      clearcoat: 1.0,
      clearcoatRoughness: 0.08,
    });
    const redAccent = new THREE.MeshStandardMaterial({
      color: '#d91e2a',
      metalness: 0.35,
      roughness: 0.25,
    });
    const metal = new THREE.MeshStandardMaterial({
      color: '#2a2e33',
      metalness: 0.72,
      roughness: 0.32,
    });

    const motor = new THREE.Group();
    motor.position.set(0, 0.56, -2.58);

    // Cowling
    const cowl = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.56, 0.66), glossBlack);
    cowl.position.set(0, 0.38, -0.14);
    cowl.castShadow = true;
    motor.add(cowl);

    const cowlTop = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.12, 0.58), glossBlack);
    cowlTop.position.set(0, 0.68, -0.12);
    motor.add(cowlTop);

    // Mercury red stripe wrap
    const stripe = new THREE.Mesh(new THREE.BoxGeometry(0.48, 0.09, 0.56), redAccent);
    stripe.position.set(0, 0.4, -0.15);
    motor.add(stripe);

    // Mid-section leg & lower unit
    const leg = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.76, 0.3), metal);
    leg.position.set(0, -0.22, -0.08);
    motor.add(leg);

    const lowerUnit = new THREE.Mesh(new THREE.CylinderGeometry(0.085, 0.055, 0.42, 10), metal);
    lowerUnit.rotation.x = Math.PI / 2;
    lowerUnit.position.set(0, -0.58, -0.14);
    motor.add(lowerUnit);

    // 3-blade propeller
    this.propMesh = new THREE.Group();
    this.propMesh.position.set(0, -0.58, -0.36);
    for (let i = 0; i < 3; i++) {
      const blade = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.22, 0.02), metal);
      blade.rotation.z = (i * Math.PI * 2) / 3;
      blade.position.set(
        Math.sin((i * Math.PI * 2) / 3) * 0.1,
        Math.cos((i * Math.PI * 2) / 3) * 0.1,
        0
      );
      this.propMesh.add(blade);
    }
    motor.add(this.propMesh);

    this.hullGroup.add(motor);
  }

  private buildCastingRod(): void {
    // Positioned at the angler's right hand standing on the raised bow deck
    this.rodPivot.position.set(0.36, 1.38, 1.56);

    // Cork split-grip handle
    const corkMat = new THREE.MeshStandardMaterial({ color: '#b89464', roughness: 0.92 });
    const grip = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.02, 0.38, 10), corkMat);
    grip.rotation.x = Math.PI / 2;
    grip.position.set(0, 0, -0.06);
    this.rodPivot.add(grip);

    // Baitcasting reel body
    const reelMat = new THREE.MeshStandardMaterial({
      color: '#21262c',
      metalness: 0.78,
      roughness: 0.24,
    });
    const reel = new THREE.Mesh(new THREE.CylinderGeometry(0.036, 0.036, 0.072, 12), reelMat);
    reel.rotation.z = Math.PI / 2;
    reel.position.set(0, 0.044, 0.11);
    this.rodPivot.add(reel);

    const redAccent = new THREE.Mesh(
      new THREE.TorusGeometry(0.036, 0.005, 6, 14),
      new THREE.MeshStandardMaterial({ color: '#d91e2a', metalness: 0.6, roughness: 0.25 })
    );
    redAccent.rotation.y = Math.PI / 2;
    redAccent.position.set(-0.034, 0.044, 0.11);
    this.rodPivot.add(redAccent);

    // Spinning baitcaster handle
    this.reelHandlePivot.position.set(0.048, 0.044, 0.11);
    const crankArm = new THREE.Mesh(new THREE.BoxGeometry(0.012, 0.082, 0.016), reelMat);
    this.reelHandlePivot.add(crankArm);
    const knob = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.036, 8), corkMat);
    knob.rotation.z = Math.PI / 2;
    knob.position.set(0.016, 0.038, 0);
    this.reelHandlePivot.add(knob);
    this.rodPivot.add(this.reelHandlePivot);

    // Dynamically curved graphite blank
    this.rodMat = new THREE.MeshStandardMaterial({
      color: '#1b2024',
      metalness: 0.52,
      roughness: 0.28,
    });
    for (let i = 0; i <= this.rodSegments; i++) {
      this.rodPoints.push(new THREE.Vector3(0, 0, (i / this.rodSegments) * 2.25));
    }
    const curve = new THREE.CatmullRomCurve3(this.rodPoints);
    const geo = new THREE.TubeGeometry(curve, 18, this.rodCurveRadius, 6, false);
    this.rodMesh = new THREE.Mesh(geo, this.rodMat);
    this.rodPivot.add(this.rodMesh);

    this.hullGroup.add(this.rodPivot);
  }

  public setRodState(params: {
    aimYaw: number;
    charge: number;
    bend: number;
    sidePull: number;
    isReeling: boolean;
    dt: number;
  }): void {
    this.rodCharge = THREE.MathUtils.lerp(this.rodCharge, params.charge, Math.min(1, params.dt * 12));
    this.rodBend = THREE.MathUtils.lerp(this.rodBend, params.bend, Math.min(1, params.dt * 14));
    this.rodSidePull = THREE.MathUtils.lerp(
      this.rodSidePull,
      params.sidePull,
      Math.min(1, params.dt * 8)
    );

    // Rod aims smoothly toward cast direction & pulls back while charging cast
    this.rodPivot.rotation.y = params.aimYaw * 0.72 + this.rodSidePull * 0.35;
    this.rodPivot.rotation.x = -0.34 - this.rodCharge * 0.65 - this.rodBend * 0.16;

    // Update flexing graphite spline geometry
    const rodLen = 2.28;
    for (let i = 0; i <= this.rodSegments; i++) {
      const t = i / this.rodSegments;
      const flex = t * t * (0.95 * this.rodBend + 0.12 * this.rodCharge);
      const droopY = -flex * 0.78;
      const swayX = flex * this.rodSidePull * 0.36;
      this.rodPoints[i].set(swayX, droopY, t * rodLen - flex * 0.18);
    }

    const curve = new THREE.CatmullRomCurve3(this.rodPoints);
    const oldGeo = this.rodMesh.geometry;
    this.rodMesh.geometry = new THREE.TubeGeometry(curve, 16, this.rodCurveRadius * 0.65, 6, false);
    oldGeo.dispose();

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

    // Subtle idle spin on outboard prop
    this.propMesh.rotation.z += dt * 0.65;
  }
}
