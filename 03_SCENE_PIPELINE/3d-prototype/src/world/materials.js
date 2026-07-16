import * as THREE from 'three';
import { createInstancedMesh } from './SceneResourcePool.js';

export function createMaterials(pool) {
  return {
    hull: pool.material('hull', () => new THREE.MeshStandardMaterial({ color: 0x343d42, roughness: 0.82, metalness: 0.74 })),
    hullDark: pool.material('hull-dark', () => new THREE.MeshStandardMaterial({ color: 0x11171a, roughness: 0.92, metalness: 0.62 })),
    rib: pool.material('rib', () => new THREE.MeshStandardMaterial({ color: 0x596166, roughness: 0.7, metalness: 0.8 })),
    rust: pool.material('rust', () => new THREE.MeshStandardMaterial({ color: 0x4d2d1d, roughness: 0.94, metalness: 0.48 })),
    pipe: pool.material('pipe', () => new THREE.MeshStandardMaterial({ color: 0x6b5b43, roughness: 0.78, metalness: 0.7 })),
    pipeCold: pool.material('pipe-cold', () => new THREE.MeshStandardMaterial({ color: 0x344d58, roughness: 0.68, metalness: 0.74 })),
    grate: pool.material('grate', () => new THREE.MeshStandardMaterial({ color: 0x20272a, roughness: 0.88, metalness: 0.84 })),
    auditPaper: pool.material('audit-paper', () => new THREE.MeshStandardMaterial({ color: 0x9b8b76, roughness: 1, side: THREE.DoubleSide })),
    glass: pool.material('glass', () => new THREE.MeshPhysicalMaterial({ color: 0x77999b, transmission: 0.45, transparent: true, opacity: 0.44, roughness: 0.18, metalness: 0 })),
    glassLow: pool.material('glass-low', () => new THREE.MeshStandardMaterial({ color: 0x5b777a, transparent: true, opacity: 0.58, roughness: 0.34, metalness: 0.12 })),
    terminal: pool.material('terminal', () => new THREE.MeshStandardMaterial({ color: 0x071417, emissive: 0x0b5360, emissiveIntensity: 1.4, roughness: 0.3 })),
    fracture: pool.material('fracture', () => new THREE.MeshBasicMaterial({ color: 0x000103, side: THREE.DoubleSide })),
    blueArc: pool.material('blue-arc', () => new THREE.MeshBasicMaterial({ color: 0xa8eaff, transparent: true, opacity: 0.86, blending: THREE.AdditiveBlending })),
    purple: pool.material('purple', () => new THREE.MeshStandardMaterial({ color: 0x25182f, emissive: 0x4a175c, emissiveIntensity: 1.4, roughness: 0.48 })),
  };
}

export function addGratedFloor(group, zCenter, length, material, pool) {
  const geometry = pool.geometry('unit-box', () => new THREE.BoxGeometry(1, 1, 1));
  const crossBarTransforms = [];
  for (let z = zCenter - length / 2; z <= zCenter + length / 2; z += 1.2) {
    const matrix = new THREE.Matrix4().makeScale(8.5, 0.08, 0.12);
    matrix.setPosition(0, 0, z);
    crossBarTransforms.push(matrix);
  }
  const railTransforms = [];
  for (const x of [-4.1, -2, 0, 2, 4.1]) {
    const matrix = new THREE.Matrix4().makeScale(0.1, 0.1, length);
    matrix.setPosition(x, -0.02, zCenter);
    railTransforms.push(matrix);
  }
  const crossBars = createInstancedMesh({ geometry, material, transforms: crossBarTransforms });
  crossBars.name = 'grated-floor-cross-bars';
  const longitudinalRails = createInstancedMesh({ geometry, material, transforms: railTransforms });
  longitudinalRails.name = 'grated-floor-longitudinal-rails';
  group.add(crossBars, longitudinalRails);
  return { crossBars, longitudinalRails };
}

export function addHullRibs(group, zStart, zEnd, material, spacing = 5, pool) {
  const geometry = pool.geometry('hull-rib-half-torus', () => (
    new THREE.TorusGeometry(5.2, 0.18, 8, 28, Math.PI)
  ));
  const transforms = [];
  for (let z = zStart; z >= zEnd; z -= spacing) {
    transforms.push(new THREE.Matrix4().makeTranslation(0, 0.1, z));
  }
  const ribs = createInstancedMesh({ geometry, material, transforms });
  ribs.name = 'hull-ribs';
  group.add(ribs);
  return ribs;
}

export function statusLight(color, intensity = 1.6, pool) {
  const mat = new THREE.MeshStandardMaterial({ color, emissive: color, emissiveIntensity: intensity });
  const geometry = pool.geometry('status-light-box', () => new THREE.BoxGeometry(0.18, 0.18, 0.08));
  return new THREE.Mesh(geometry, mat);
}
