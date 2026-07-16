import * as THREE from 'three';
import { createInstancedMesh } from './SceneResourcePool.js';
import { SURFACE_PALETTE, SURFACE_PROFILES } from './SurfaceLibrary.js';

export function createMaterials(pool, surfaceLibrary = null) {
  const profile = surfaceLibrary?.profile ?? SURFACE_PROFILES.high;
  const palette = surfaceLibrary?.palette ?? SURFACE_PALETTE;
  const withEnvironment = (material) => {
    if ('envMapIntensity' in material) material.envMapIntensity = profile.environmentIntensity;
    return material;
  };
  const poolKeys = { hullDark: 'hull-dark', pipeCold: 'pipe-cold' };
  const structural = (key, factory) => {
    const material = pool.material(poolKeys[key] ?? key, factory);
    return surfaceLibrary?.decorateMaterial(key, material) ?? material;
  };
  return {
    hull: structural('hull', () => new THREE.MeshStandardMaterial({ color: palette.exteriorHull, roughness: 0.84, metalness: 0.72 })),
    hullDark: structural('hullDark', () => new THREE.MeshStandardMaterial({ color: palette.hullDark, roughness: 0.94, metalness: 0.58 })),
    rib: structural('rib', () => new THREE.MeshStandardMaterial({ color: palette.hullRib, roughness: 0.74, metalness: 0.78 })),
    rust: structural('rust', () => new THREE.MeshStandardMaterial({ color: palette.oxidizedSteel, roughness: 0.96, metalness: 0.42 })),
    pipe: structural('pipe', () => new THREE.MeshStandardMaterial({ color: palette.utilityPipe, roughness: 0.82, metalness: 0.66 })),
    pipeCold: structural('pipeCold', () => new THREE.MeshStandardMaterial({ color: palette.utilityPipeCold, roughness: 0.72, metalness: 0.7 })),
    grate: structural('grate', () => new THREE.MeshStandardMaterial({ color: palette.floorGrate, roughness: 0.9, metalness: 0.8 })),
    auditPaper: pool.material('audit-paper', () => new THREE.MeshStandardMaterial({ color: 0x9b8b76, roughness: 1, side: THREE.DoubleSide })),
    glass: pool.material('glass', () => withEnvironment(profile.transmission
      ? new THREE.MeshPhysicalMaterial({
        color: palette.marketGlass,
        emissive: palette.marketPurple,
        emissiveIntensity: 0.32,
        transmission: 0.38,
        transparent: true,
        opacity: 0.5,
        roughness: 0.22,
        metalness: 0,
      })
      : new THREE.MeshStandardMaterial({
        color: palette.marketGlass,
        emissive: palette.marketPurple,
        emissiveIntensity: 0.42,
        transparent: true,
        opacity: 0.62,
        roughness: 0.38,
        metalness: 0.1,
      }))),
    glassLow: pool.material('glass-low', () => withEnvironment(new THREE.MeshStandardMaterial({
      color: palette.marketGlass,
      emissive: palette.marketPurple,
      emissiveIntensity: 0.42,
      transparent: true,
      opacity: 0.62,
      roughness: 0.38,
      metalness: 0.1,
    }))),
    terminal: pool.material('terminal', () => new THREE.MeshStandardMaterial({ color: 0x061315, emissive: palette.terminalInstitutional, emissiveIntensity: 0.72, roughness: 0.34 })),
    fracture: pool.material('fracture', () => new THREE.MeshBasicMaterial({ color: 0x000103, side: THREE.DoubleSide })),
    blueArc: pool.material('blue-arc', () => new THREE.MeshBasicMaterial({ color: palette.fractureCore, transparent: true, opacity: 0.86, blending: THREE.AdditiveBlending })),
    purple: pool.material('purple', () => new THREE.MeshStandardMaterial({ color: 0x211628, emissive: palette.marketPurple, emissiveIntensity: 0.86, roughness: 0.54 })),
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
