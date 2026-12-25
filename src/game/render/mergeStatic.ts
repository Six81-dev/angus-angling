import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

/**
 * Collapses the unmoving meshes under `root` into one mesh per material, cutting draw
 * calls without changing the picture. Anything under `keep` (animated parts) is left alone.
 */
export function mergeStatic(root: THREE.Object3D, keep: THREE.Object3D[] = []): void {
  root.updateWorldMatrix(true, true);
  const toRoot = root.matrixWorld.clone().invert();
  const skip = new Set(keep);
  const groups = new Map<string, { mat: THREE.Material; sample: THREE.Mesh; meshes: THREE.Mesh[] }>();

  const visit = (o: THREE.Object3D): void => {
    if (skip.has(o) || !o.visible) return;
    const m = o as THREE.Mesh;
    if (
      m.isMesh &&
      !(m as unknown as THREE.InstancedMesh).isInstancedMesh &&
      !Array.isArray(m.material) &&
      m.children.length === 0
    ) {
      const key = [
        m.material.uuid,
        m.castShadow,
        m.receiveShadow,
        m.renderOrder,
        Boolean(m.geometry.getAttribute('color')),
      ].join('|');
      const g = groups.get(key) ?? { mat: m.material, sample: m, meshes: [] };
      g.meshes.push(m);
      groups.set(key, g);
    }
    for (const c of o.children) visit(c);
  };
  visit(root);

  const local = new THREE.Matrix4();
  for (const { mat, sample, meshes } of groups.values()) {
    if (meshes.length < 2) continue;
    const parts = meshes.map((m) => {
      const src = m.geometry;
      const g = new THREE.BufferGeometry();
      for (const name of ['position', 'normal', 'uv', 'color']) {
        const a = src.getAttribute(name);
        if (a) g.setAttribute(name, a.clone());
      }
      const n = g.getAttribute('position').count;
      if (!g.getAttribute('normal')) g.computeVertexNormals();
      if (!g.getAttribute('uv')) g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(n * 2), 2));
      const idx = src.getIndex()
        ? Array.from(src.getIndex()!.array as ArrayLike<number>)
        : Array.from({ length: n }, (_, i) => i);
      local.multiplyMatrices(toRoot, m.matrixWorld);
      if (local.determinant() < 0) {
        for (let i = 0; i < idx.length; i += 3) [idx[i], idx[i + 1]] = [idx[i + 1], idx[i]];
      }
      g.setIndex(idx);
      g.applyMatrix4(local);
      return g;
    });
    const merged = mergeGeometries(parts);
    parts.forEach((p) => p.dispose());
    if (!merged) continue;
    const mesh = new THREE.Mesh(merged, mat);
    mesh.castShadow = sample.castShadow;
    mesh.receiveShadow = sample.receiveShadow;
    mesh.renderOrder = sample.renderOrder;
    for (const m of meshes) m.removeFromParent();
    root.add(mesh);
  }
}
