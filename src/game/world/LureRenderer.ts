import * as THREE from 'three';
import { LureId } from '../types';
import { LURES } from '../data/lures';
import { createLureTexture } from '../utils/ProceduralTextures';

/**
 * Detailed 3D lure renderer with distinct real-time underwater animations
 * (wobble, spinning mirror willow blade, erratic slash, articulated tail kick, gravel hop)
 * and a dynamic catenary fluorocarbon fishing line connecting rod tip to lure eye.
 */
export class LureRenderer {
  public readonly group = new THREE.Group();
  public readonly lineMesh: THREE.Line;

  private readonly lureModels: Record<LureId, THREE.Group>;
  private activeLureId: LureId = 'crankbait';
  private spinnerBlade!: THREE.Mesh;
  private bucktailSkirt!: THREE.Mesh;
  private swimbaitTail!: THREE.Group;
  private wormSegments: THREE.Mesh[] = [];
  private siltPuffMesh!: THREE.Mesh;
  private siltPuffAge = 99;

  private linePositions: Float32Array;
  private readonly lineSegments = 22;

  constructor(scene: THREE.Scene) {
    this.lureModels = {
      crankbait: this.buildCrankbait(),
      bucktail: this.buildBucktail(),
      jerkbait: this.buildJerkbait(),
      swimbait: this.buildSwimbait(),
      'bottom-rig': this.buildBottomRig(),
    };

    Object.entries(this.lureModels).forEach(([id, model]) => {
      model.visible = id === this.activeLureId;
      this.group.add(model);
    });

    // Subtle silt puff cloud for bottom-rig hops
    this.siltPuffMesh = new THREE.Mesh(
      new THREE.SphereGeometry(0.28, 12, 10),
      new THREE.MeshBasicMaterial({
        color: '#9e8f71',
        transparent: true,
        opacity: 0.0,
        depthWrite: false,
      })
    );
    this.siltPuffMesh.scale.set(1.5, 0.55, 1.5);
    this.group.add(this.siltPuffMesh);

    scene.add(this.group);

    // Dynamic catenary fluorocarbon fishing line
    this.linePositions = new Float32Array((this.lineSegments + 1) * 3);
    const lineGeo = new THREE.BufferGeometry();
    lineGeo.setAttribute('position', new THREE.BufferAttribute(this.linePositions, 3));
    const lineMat = new THREE.LineBasicMaterial({
      color: '#dcebf2',
      transparent: true,
      opacity: 0.72,
    });
    this.lineMesh = new THREE.Line(lineGeo, lineMat);
    this.lineMesh.frustumCulled = false;
    scene.add(this.lineMesh);
  }

  private createTrebleHook(): THREE.Group {
    const g = new THREE.Group();
    const steel = new THREE.MeshStandardMaterial({
      color: '#ced6de',
      metalness: 0.92,
      roughness: 0.16,
    });
    const shank = new THREE.Mesh(new THREE.CylinderGeometry(0.005, 0.005, 0.08, 6), steel);
    shank.position.y = -0.04;
    g.add(shank);
    for (let i = 0; i < 3; i++) {
      const bend = new THREE.Mesh(
        new THREE.TorusGeometry(0.022, 0.0045, 6, 10, Math.PI * 1.15),
        steel
      );
      bend.position.y = -0.075;
      bend.rotation.y = (i * Math.PI * 2) / 3;
      bend.rotation.z = Math.PI * 0.95;
      g.add(bend);
    }
    return g;
  }

  private add3DEyes(parent: THREE.Group, x: number, y: number, z: number, r = 0.018): void {
    const goldMat = new THREE.MeshStandardMaterial({
      color: '#f5b82e',
      metalness: 0.45,
      roughness: 0.18,
    });
    const pupilMat = new THREE.MeshStandardMaterial({ color: '#0c0d10', roughness: 0.1 });
    for (const side of [-1, 1]) {
      const eye = new THREE.Mesh(new THREE.SphereGeometry(r, 10, 10), goldMat);
      eye.position.set(x * side, y, z);
      parent.add(eye);
      const pupil = new THREE.Mesh(new THREE.SphereGeometry(r * 0.58, 8, 8), pupilMat);
      pupil.position.set(x * side + side * r * 0.45, y, z);
      parent.add(pupil);
    }
  }

  private buildCrankbait(): THREE.Group {
    const g = new THREE.Group();
    const tex = createLureTexture('crankbait');
    const bodyMat = new THREE.MeshPhysicalMaterial({
      map: tex,
      metalness: 0.25,
      roughness: 0.18,
      clearcoat: 1.0,
      clearcoatRoughness: 0.08,
    });

    // Plump perch-profile crankbait body (nose points +Z, tail -Z)
    const body = new THREE.Mesh(new THREE.SphereGeometry(0.075, 18, 14), bodyMat);
    body.scale.set(0.68, 1.05, 2.2);
    g.add(body);

    // Clear polycarbonate deep-diving lip
    const lip = new THREE.Mesh(
      new THREE.BoxGeometry(0.095, 0.012, 0.18),
      new THREE.MeshPhysicalMaterial({
        color: '#e6f2fa',
        transparent: true,
        opacity: 0.58,
        roughness: 0.08,
      })
    );
    lip.position.set(0, -0.052, 0.2);
    lip.rotation.x = 0.58;
    g.add(lip);

    this.add3DEyes(g, 0.045, 0.025, 0.11, 0.019);

    const h1 = this.createTrebleHook();
    h1.position.set(0, -0.075, 0.02);
    g.add(h1);
    const h2 = this.createTrebleHook();
    h2.position.set(0, -0.03, -0.16);
    h2.rotation.x = -0.35;
    g.add(h2);

    g.scale.setScalar(1.38); // Slightly hero-scaled for crisp underwater readability
    return g;
  }

  private buildBucktail(): THREE.Group {
    const g = new THREE.Group();
    const chrome = new THREE.MeshStandardMaterial({
      color: '#f2f7fb',
      metalness: 0.98,
      roughness: 0.08,
      emissive: '#334155',
      emissiveIntensity: 0.2,
    });
    const wire = new THREE.Mesh(
      new THREE.CylinderGeometry(0.006, 0.006, 0.42, 6),
      chrome
    );
    wire.rotation.x = Math.PI / 2;
    g.add(wire);

    // Brass weighted body beads
    const brass = new THREE.MeshStandardMaterial({
      color: '#d9a441',
      metalness: 0.88,
      roughness: 0.2,
    });
    for (let i = 0; i < 3; i++) {
      const bead = new THREE.Mesh(new THREE.SphereGeometry(0.028, 12, 10), brass);
      bead.position.z = 0.06 - i * 0.05;
      g.add(bead);
    }

    // Hammered silver willow spinner blade (spins around wire!)
    const bladeGeo = new THREE.SphereGeometry(0.068, 12, 10);
    bladeGeo.scale(0.14, 0.85, 1.85);
    bladeGeo.translate(0, 0.095, 0);
    this.spinnerBlade = new THREE.Mesh(bladeGeo, chrome);
    this.spinnerBlade.position.z = 0.14;
    this.spinnerBlade.rotation.x = -0.32;
    g.add(this.spinnerBlade);

    // Hand-tied white & crimson bucktail skirt
    const skirtMat = new THREE.MeshStandardMaterial({
      color: '#f1f5f9',
      roughness: 0.9,
      side: THREE.DoubleSide,
    });
    const skirtGeo = new THREE.ConeGeometry(0.085, 0.28, 14, 1, true);
    skirtGeo.rotateX(Math.PI / 2);
    skirtGeo.translate(0, 0, -0.14);
    this.bucktailSkirt = new THREE.Mesh(skirtGeo, skirtMat);
    this.bucktailSkirt.position.z = -0.06;
    g.add(this.bucktailSkirt);

    // Crimson thread collar
    const collar = new THREE.Mesh(
      new THREE.CylinderGeometry(0.032, 0.034, 0.05, 10),
      new THREE.MeshStandardMaterial({ color: '#c92a2a', roughness: 0.5 })
    );
    collar.rotation.x = Math.PI / 2;
    collar.position.z = -0.06;
    g.add(collar);

    const h = this.createTrebleHook();
    h.position.set(0, -0.01, -0.2);
    g.add(h);

    g.scale.setScalar(1.38);
    return g;
  }

  private buildJerkbait(): THREE.Group {
    const g = new THREE.Group();
    const tex = createLureTexture('jerkbait');
    const bodyMat = new THREE.MeshPhysicalMaterial({
      map: tex,
      metalness: 0.62,
      roughness: 0.14,
      clearcoat: 1.0,
    });

    const body = new THREE.Mesh(new THREE.SphereGeometry(0.055, 18, 12), bodyMat);
    body.scale.set(0.65, 0.88, 3.6);
    g.add(body);

    const lip = new THREE.Mesh(
      new THREE.BoxGeometry(0.068, 0.01, 0.1),
      new THREE.MeshPhysicalMaterial({
        color: '#e6f2fa',
        transparent: true,
        opacity: 0.6,
        roughness: 0.08,
      })
    );
    lip.position.set(0, -0.032, 0.21);
    lip.rotation.x = 0.52;
    g.add(lip);

    this.add3DEyes(g, 0.032, 0.016, 0.145, 0.015);

    const h1 = this.createTrebleHook();
    h1.position.set(0, -0.05, 0.04);
    g.add(h1);
    const h2 = this.createTrebleHook();
    h2.position.set(0, -0.042, -0.14);
    g.add(h2);

    g.scale.setScalar(1.38);
    return g;
  }

  private buildSwimbait(): THREE.Group {
    const g = new THREE.Group();
    const tex = createLureTexture('swimbait');
    const bodyMat = new THREE.MeshPhysicalMaterial({
      map: tex,
      roughness: 0.28,
      metalness: 0.18,
      clearcoat: 0.72,
    });

    // Forward soft-plastic body
    const front = new THREE.Mesh(new THREE.SphereGeometry(0.068, 16, 12), bodyMat);
    front.scale.set(0.68, 0.92, 2.25);
    front.position.z = 0.04;
    g.add(front);

    // Weighted jighead
    const head = new THREE.Mesh(
      new THREE.SphereGeometry(0.052, 12, 10),
      new THREE.MeshStandardMaterial({ color: '#9aa5b1', metalness: 0.85, roughness: 0.24 })
    );
    head.position.z = 0.17;
    g.add(head);

    this.add3DEyes(g, 0.042, 0.015, 0.175, 0.016);

    // Articulated kicking paddle tail
    this.swimbaitTail = new THREE.Group();
    this.swimbaitTail.position.z = -0.09;
    const rear = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.042, 0.19, 10), bodyMat);
    rear.rotation.x = Math.PI / 2;
    rear.position.z = -0.08;
    this.swimbaitTail.add(rear);

    const paddle = new THREE.Mesh(new THREE.BoxGeometry(0.016, 0.13, 0.075), bodyMat);
    paddle.position.z = -0.18;
    paddle.rotation.y = 0.35;
    this.swimbaitTail.add(paddle);
    g.add(this.swimbaitTail);

    const hook = new THREE.Mesh(
      new THREE.TorusGeometry(0.036, 0.006, 6, 12, Math.PI * 1.1),
      new THREE.MeshStandardMaterial({ color: '#d0d7de', metalness: 0.9, roughness: 0.18 })
    );
    hook.position.set(0, 0.04, 0.05);
    hook.rotation.y = Math.PI / 2;
    g.add(hook);

    g.scale.setScalar(1.4);
    return g;
  }

  private buildBottomRig(): THREE.Group {
    const g = new THREE.Group();
    const brass = new THREE.MeshStandardMaterial({
      color: '#c9a145',
      metalness: 0.86,
      roughness: 0.24,
    });
    const wormTex = createLureTexture('bottom-rig');
    const wormMat = new THREE.MeshStandardMaterial({
      map: wormTex,
      roughness: 0.42,
      metalness: 0.06,
    });

    // Heavy brass bell sinker dangling just below leader
    const sinker = new THREE.Mesh(new THREE.ConeGeometry(0.048, 0.11, 10), brass);
    sinker.position.set(0, -0.09, 0.14);
    g.add(sinker);

    // Wriggling segmented nightcrawler trailing on leader
    this.wormSegments = [];
    for (let i = 0; i < 6; i++) {
      const r = i === 0 ? 0.022 : 0.024 - i * 0.002;
      const seg = new THREE.Mesh(new THREE.SphereGeometry(r, 10, 8), wormMat);
      seg.scale.set(0.95, 0.85, 1.85);
      seg.position.set(0, 0.01, 0.02 - i * 0.055);
      g.add(seg);
      this.wormSegments.push(seg);
    }

    const hook = this.createTrebleHook();
    hook.scale.setScalar(0.75);
    hook.position.set(0, -0.01, 0.02);
    g.add(hook);

    g.scale.setScalar(1.48);
    return g;
  }

  public setLure(lureId: LureId): void {
    this.activeLureId = lureId;
    Object.entries(this.lureModels).forEach(([id, model]) => {
      model.visible = id === lureId;
    });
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
  }): void {
    this.group.position.copy(params.position);
    const model = this.lureModels[this.activeLureId];
    const spec = LURES[this.activeLureId];
    const speed = params.retrieveSpeed;
    const t = params.time;

    // Reset baseline orientation (nose pointing back toward boat along -Z relative to cast)
    this.group.rotation.set(0, params.headingYaw, 0);
    model.rotation.set(0, 0, 0);

    if (params.isSubmerged) {
      if (spec.actionStyle === 'wobble') {
        // Deep-diver crankbait: tight nose-down shaking wobble on reel
        const freq = 14 + speed * 14;
        const amp = 0.1 + speed * 0.28 + params.twitchImpulse * 0.25;
        model.rotation.x = 0.28 + speed * 0.25;
        model.rotation.y = Math.sin(t * freq) * amp;
        model.rotation.z = Math.cos(t * freq) * amp * 0.85;
      } else if (spec.actionStyle === 'flash') {
        // Bucktail spinner: high-RPM silver willow blade & breathing skirt
        this.spinnerBlade.rotation.z += params.dt * (18 + speed * 38 + params.twitchImpulse * 22);
        const pulse = 1.0 + Math.sin(t * (7 + speed * 6)) * 0.12 - speed * 0.22;
        this.bucktailSkirt.scale.set(pulse, pulse, 1.0 + speed * 0.18);
        model.rotation.z = Math.sin(t * 6) * 0.08;
      } else if (spec.actionStyle === 'slash') {
        // Suspending jerkbait: crisp sideways dart & belly roll on twitch
        const slash = params.twitchImpulse;
        model.rotation.y = Math.sin(t * 16) * (0.06 + slash * 0.72);
        model.rotation.z = Math.sin(t * 12) * (0.05 + slash * 0.65);
        model.rotation.x = 0.06 + slash * 0.12;
      } else if (spec.actionStyle === 'kick') {
        // Paddle-tail swimbait: hypnotic rolling body & kicking tail
        const freq = 8 + speed * 12;
        this.swimbaitTail.rotation.y = Math.sin(t * freq) * (0.28 + speed * 0.42);
        model.rotation.z = Math.sin(t * freq * 0.5) * (0.1 + speed * 0.18);
      } else if (spec.actionStyle === 'hop') {
        // Bottom crawler: gentle wriggling segments in river current
        this.wormSegments.forEach((seg, idx) => {
          seg.position.x = Math.sin(t * 7.5 - idx * 0.8) * (0.015 + idx * 0.012);
          seg.position.y = 0.01 + Math.cos(t * 5.2 - idx * 0.6) * 0.008;
        });
      }
    }

    // Animate silt puff cloud
    this.siltPuffAge += params.dt;
    const puffMat = this.siltPuffMesh.material as THREE.MeshBasicMaterial;
    if (this.siltPuffAge < 1.6) {
      const p = this.siltPuffAge / 1.6;
      const s = 0.6 + p * 2.4;
      this.siltPuffMesh.scale.set(s * 1.4, s * 0.5, s * 1.4);
      this.siltPuffMesh.position.set(0, -0.05 + p * 0.12, -p * 0.35);
      puffMat.opacity = (1 - p) * 0.46;
    } else {
      puffMat.opacity = 0;
    }

    // Update catenary fishing line from rod tip -> lure eye
    const posAttr = this.lineMesh.geometry.getAttribute('position') as THREE.BufferAttribute;
    const start = params.rodTip;
    const end = params.position;
    const sag = (1 - Math.min(1, params.lineTightness)) * 0.85;

    for (let i = 0; i <= this.lineSegments; i++) {
      const u = i / this.lineSegments;
      const x = THREE.MathUtils.lerp(start.x, end.x, u);
      const z = THREE.MathUtils.lerp(start.z, end.z, u);
      let y = THREE.MathUtils.lerp(start.y, end.y, u);
      // Catenary belly bow (more pronounced when slack)
      y -= Math.sin(u * Math.PI) * sag;
      posAttr.setXYZ(i, x, y, z);
    }
    posAttr.needsUpdate = true;
  }

  public setVisible(visible: boolean): void {
    this.group.visible = visible;
    this.lineMesh.visible = visible;
  }
}
