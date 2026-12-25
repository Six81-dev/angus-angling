import * as THREE from 'three';
import { LureId } from '../game/types';
import { LURE_LIST } from '../game/data/lures';
import { LureRenderer } from '../game/world/LureRenderer';

/**
 * Isolated single-renderer 3D studio showcase for the Tackle Box drawer.
 * Generates crisp cached PNG thumbnails for all 5 sculpted lures on first open
 * and mounts a live interactive 360° rotatable canvas with studio PBR lighting.
 */
export class TackleBoxPreview {
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene: THREE.Scene;
  private readonly camera: THREE.PerspectiveCamera;
  private readonly pmrem: THREE.PMREMGenerator;
  private readonly envRT: THREE.WebGLRenderTarget;
  private readonly lureRenderer: LureRenderer;

  private thumbnails: Partial<Record<LureId, string>> | null = null;
  private activeLureId: LureId = 'crankbait';
  private container: HTMLElement | null = null;

  private yaw = 0.92;
  private pitch = 0.24;
  private dragging = false;
  private lastX = 0;
  private lastY = 0;
  private targetCenter = new THREE.Vector3();
  private targetDist = 0.72;
  private smoothDist = 0.72;

  private rafId: number | null = null;
  private lastTs = 0;
  private elapsed = 0;

  constructor() {
    this.renderer = new THREE.WebGLRenderer({
      alpha: true,
      antialias: true,
      preserveDrawingBuffer: true,
      powerPreference: 'default',
    });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.24;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.setClearColor(0x000000, 0);

    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(36, 16 / 9, 0.04, 15);

    // Lightweight procedural studio PMREM so clearcoated holographic paint & silver willow blades sparkle
    this.pmrem = new THREE.PMREMGenerator(this.renderer);
    const envScene = new THREE.Scene();
    envScene.background = new THREE.Color('#122026');
    const panelGeo = new THREE.PlaneGeometry(12, 8);
    const softWarm = new THREE.Mesh(
      panelGeo,
      new THREE.MeshBasicMaterial({ color: '#fff1d2', side: THREE.DoubleSide })
    );
    softWarm.position.set(5, 5, 5);
    softWarm.lookAt(0, 0, 0);
    const softAqua = new THREE.Mesh(
      panelGeo,
      new THREE.MeshBasicMaterial({ color: '#7ee6e0', side: THREE.DoubleSide })
    );
    softAqua.position.set(-6, 2, -4);
    softAqua.lookAt(0, 0, 0);
    const softBrass = new THREE.Mesh(
      panelGeo,
      new THREE.MeshBasicMaterial({ color: '#e6b25c', side: THREE.DoubleSide })
    );
    softBrass.position.set(0, -5, 4);
    softBrass.lookAt(0, 0, 0);
    envScene.add(softWarm, softAqua, softBrass);
    this.envRT = this.pmrem.fromScene(envScene, 0.04);
    this.scene.environment = this.envRT.texture;
    panelGeo.dispose();
    (softWarm.material as THREE.Material).dispose();
    (softAqua.material as THREE.Material).dispose();
    (softBrass.material as THREE.Material).dispose();

    // Warm key + cool aqua rim + golden brass bounce studio 3-point rig
    const hemi = new THREE.HemisphereLight('#e5f4f8', '#6b4d24', 0.95);
    const key = new THREE.DirectionalLight('#fff4de', 2.4);
    key.position.set(2.4, 3.2, 2.8);
    const rim = new THREE.DirectionalLight('#7be8e4', 1.65);
    rim.position.set(-2.6, 1.4, -2.5);
    const bounce = new THREE.DirectionalLight('#f0be67', 0.85);
    bounce.position.set(0.5, -2.4, 2.0);
    this.scene.add(hemi, key, rim, bounce);

    this.lureRenderer = new LureRenderer(this.scene, { previewOnly: true });

    const dom = this.renderer.domElement;
    dom.className = 'tackle-3d-canvas';
    dom.style.width = '100%';
    dom.style.height = '100%';
    dom.style.display = 'block';
    dom.style.touchAction = 'none';
    dom.style.cursor = 'grab';
    dom.addEventListener('pointerdown', this.handlePointerDown);
    window.addEventListener('pointermove', this.handlePointerMove);
    window.addEventListener('pointerup', this.handlePointerUp);
    window.addEventListener('pointercancel', this.handlePointerUp);
  }

  private fitCameraToLure(lureId: LureId, aspect: number): { center: THREE.Vector3; dist: number } {
    const box = this.lureRenderer.getLureBounds(lureId);
    const center = new THREE.Vector3();
    const size = new THREE.Vector3();
    box.getCenter(center);
    box.getSize(size);
    const maxDim = Math.max(size.x, size.y, size.z, 0.24);
    const vFov = THREE.MathUtils.degToRad(this.camera.fov);
    const hFov = 2 * Math.atan(Math.tan(vFov * 0.5) * Math.max(0.5, aspect));
    const distV = (Math.max(size.y, maxDim * 0.48) * 0.72) / Math.tan(vFov * 0.5);
    const distH = (Math.max(size.z, size.x, maxDim * 0.65) * 0.68) / Math.tan(hFov * 0.5);
    const dist = THREE.MathUtils.clamp(Math.max(distV, distH), 0.36, 1.85);
    return { center, dist };
  }

  public getThumbnails(): Record<LureId, string> {
    if (this.thumbnails) {
      return this.thumbnails as Record<LureId, string>;
    }
    const out: Partial<Record<LureId, string>> = {};
    const tw = 260;
    const th = 150;
    const aspect = tw / th;
    this.renderer.setSize(tw, th, false);
    this.camera.aspect = aspect;
    this.camera.updateProjectionMatrix();

    for (const spec of LURE_LIST) {
      this.lureRenderer.updatePreview(0.016, 1.15, spec.id);
      const { center, dist } = this.fitCameraToLure(spec.id, aspect);
      const yaw = spec.id === 'bucktail' ? 1.12 : 1.02;
      const pitch = 0.22;
      this.camera.position.set(
        center.x + Math.sin(yaw) * Math.cos(pitch) * dist,
        center.y + Math.sin(pitch) * dist,
        center.z + Math.cos(yaw) * Math.cos(pitch) * dist
      );
      this.camera.lookAt(center);
      this.renderer.render(this.scene, this.camera);
      try {
        out[spec.id] = this.renderer.domElement.toDataURL('image/png');
      } catch {
        out[spec.id] = '';
      }
    }

    this.thumbnails = out;
    this.lureRenderer.setLure(this.activeLureId);
    return out as Record<LureId, string>;
  }

  public mount(container: HTMLElement, lureId: LureId): void {
    this.container = container;
    if (this.renderer.domElement.parentElement !== container) {
      container.innerHTML = '';
      container.appendChild(this.renderer.domElement);
    }
    this.resizeToContainer();
    this.setLure(lureId, true);
    if (this.rafId === null) {
      this.lastTs = performance.now();
      this.rafId = requestAnimationFrame(this.tick);
    }
  }

  public setLure(lureId: LureId, snap = false): void {
    this.activeLureId = lureId;
    this.lureRenderer.setLure(lureId);
    const aspect = Math.max(0.5, this.camera.aspect);
    const fit = this.fitCameraToLure(lureId, aspect);
    this.targetCenter.copy(fit.center);
    this.targetDist = fit.dist;
    if (snap) {
      this.smoothDist = fit.dist;
      this.yaw = lureId === 'bucktail' ? 1.12 : 0.96;
      this.pitch = 0.22;
    }
  }

  private resizeToContainer(): void {
    if (!this.container) return;
    const rect = this.container.getBoundingClientRect();
    const w = Math.max(180, Math.round(rect.width || 320));
    const h = Math.max(110, Math.round(rect.height || 180));
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  private tick = (ts: number): void => {
    this.rafId = requestAnimationFrame(this.tick);
    const dt = Math.min(0.05, Math.max(0.001, (ts - this.lastTs) / 1000));
    this.lastTs = ts;
    this.elapsed += dt;

    if (!this.container || !this.container.isConnected) {
      this.pause();
      return;
    }

    if (!this.dragging) {
      this.yaw += dt * 0.58;
    }
    this.smoothDist = THREE.MathUtils.lerp(this.smoothDist, this.targetDist, Math.min(1, dt * 8));

    this.lureRenderer.updatePreview(dt, this.elapsed, this.activeLureId);

    const cx = this.targetCenter.x + Math.sin(this.yaw) * Math.cos(this.pitch) * this.smoothDist;
    const cy = this.targetCenter.y + Math.sin(this.pitch) * this.smoothDist;
    const cz = this.targetCenter.z + Math.cos(this.yaw) * Math.cos(this.pitch) * this.smoothDist;
    this.camera.position.set(cx, cy, cz);
    this.camera.lookAt(this.targetCenter);

    this.renderer.render(this.scene, this.camera);
  };

  private handlePointerDown = (e: PointerEvent): void => {
    e.stopPropagation();
    this.dragging = true;
    this.lastX = e.clientX;
    this.lastY = e.clientY;
    this.renderer.domElement.style.cursor = 'grabbing';
  };

  private handlePointerMove = (e: PointerEvent): void => {
    if (!this.dragging) return;
    const dx = e.clientX - this.lastX;
    const dy = e.clientY - this.lastY;
    this.lastX = e.clientX;
    this.lastY = e.clientY;
    this.yaw -= dx * 0.013;
    this.pitch = THREE.MathUtils.clamp(this.pitch + dy * 0.009, -0.58, 0.72);
  };

  private handlePointerUp = (): void => {
    if (!this.dragging) return;
    this.dragging = false;
    this.renderer.domElement.style.cursor = 'grab';
  };

  public pause(): void {
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    this.dragging = false;
  }

  public dispose(): void {
    this.pause();
    const dom = this.renderer.domElement;
    dom.removeEventListener('pointerdown', this.handlePointerDown);
    window.removeEventListener('pointermove', this.handlePointerMove);
    window.removeEventListener('pointerup', this.handlePointerUp);
    window.removeEventListener('pointercancel', this.handlePointerUp);
    this.envRT.dispose();
    this.pmrem.dispose();
    this.renderer.dispose();
  }
}
