import * as THREE from 'three';

function getOrCreate(map, key, factory) {
  if (!map.has(key)) map.set(key, factory());
  return map.get(key);
}

export class SceneResourcePool {
  constructor() {
    this.geometries = new Map();
    this.materials = new Map();
  }

  geometry(key, factory) {
    return getOrCreate(this.geometries, key, factory);
  }

  material(key, factory) {
    return getOrCreate(this.materials, key, factory);
  }

  dispose() {
    const disposed = new Set();
    for (const resource of [...this.geometries.values(), ...this.materials.values()]) {
      if (!resource || disposed.has(resource)) continue;
      resource.dispose?.();
      disposed.add(resource);
    }
    this.geometries.clear();
    this.materials.clear();
  }
}

export function createInstancedMesh({ geometry, material, transforms }) {
  const mesh = new THREE.InstancedMesh(geometry, material, transforms.length);
  transforms.forEach((matrix, index) => mesh.setMatrixAt(index, matrix));
  mesh.instanceMatrix.needsUpdate = true;
  mesh.computeBoundingBox();
  mesh.computeBoundingSphere();
  if (transforms.length === 0) {
    mesh.boundingSphere.center.set(0, 0, 0);
    mesh.boundingSphere.radius = 0;
  }
  return mesh;
}
