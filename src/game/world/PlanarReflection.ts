import * as THREE from 'three';

/** Renders the scene mirrored in the plane y = 0 into a texture for the water shader. */
export class PlanarReflection {
  public readonly target: THREE.WebGLRenderTarget;
  /** World position to reflection UV. */
  public readonly matrix = new THREE.Matrix4();
  private readonly camera = new THREE.PerspectiveCamera();
  private readonly plane = new THREE.Plane();
  private readonly clip = new THREE.Vector4();
  private readonly q = new THREE.Vector4();
  private readonly look = new THREE.Vector3();
  private readonly drawSize = new THREE.Vector2();
  private readonly bias = new THREE.Matrix4().set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1);

  constructor(type: THREE.TextureDataType = THREE.HalfFloatType) {
    this.target = new THREE.WebGLRenderTarget(16, 16, { type });
  }

  public render(
    renderer: THREE.WebGLRenderer,
    scene: THREE.Scene,
    source: THREE.PerspectiveCamera,
    hidden: THREE.Object3D[],
    scale: number
  ): void {
    renderer.getDrawingBufferSize(this.drawSize);
    if (this.drawSize.x < 2 || this.drawSize.y < 2) return;
    const w = Math.max(64, Math.round(this.drawSize.x * scale));
    const h = Math.max(64, Math.round(this.drawSize.y * scale));
    if (this.target.width !== w || this.target.height !== h) this.target.setSize(w, h);

    // Mirror the camera
    source.updateMatrixWorld();
    const cam = this.camera;
    source.getWorldDirection(this.look);
    cam.position.set(source.position.x, -source.position.y, source.position.z);
    cam.up.set(0, 1, 0).applyQuaternion(source.quaternion);
    cam.up.y *= -1;
    this.look.set(cam.position.x + this.look.x, cam.position.y - this.look.y, cam.position.z + this.look.z);
    cam.lookAt(this.look);
    cam.near = source.near;
    cam.far = source.far;
    cam.updateMatrixWorld();
    cam.projectionMatrix.copy(source.projectionMatrix);
    this.matrix.copy(this.bias).multiply(cam.projectionMatrix).multiply(cam.matrixWorldInverse);

    // Slide the near plane onto the water so nothing below it is drawn (Lengyel)
    this.plane.set(new THREE.Vector3(0, 1, 0), 0.03).applyMatrix4(cam.matrixWorldInverse);
    this.clip.set(this.plane.normal.x, this.plane.normal.y, this.plane.normal.z, this.plane.constant);
    const e = cam.projectionMatrix.elements;
    this.q.set(
      (Math.sign(this.clip.x) + e[8]) / e[0],
      (Math.sign(this.clip.y) + e[9]) / e[5],
      -1,
      (1 + e[10]) / e[14]
    );
    this.clip.multiplyScalar(2 / this.clip.dot(this.q));
    e[2] = this.clip.x;
    e[6] = this.clip.y;
    e[10] = this.clip.z + 1;
    e[14] = this.clip.w;
    cam.projectionMatrixInverse.copy(cam.projectionMatrix).invert();

    const restore = hidden.filter((o) => o.visible);
    for (const o of restore) o.visible = false;
    const prevTarget = renderer.getRenderTarget();
    const prevShadow = renderer.shadowMap.autoUpdate;
    renderer.shadowMap.autoUpdate = false;
    renderer.setRenderTarget(this.target);
    renderer.clear();
    renderer.render(scene, cam);
    renderer.setRenderTarget(prevTarget);
    renderer.shadowMap.autoUpdate = prevShadow;
    for (const o of restore) o.visible = true;
  }

  public dispose(): void {
    this.target.dispose();
  }
}
