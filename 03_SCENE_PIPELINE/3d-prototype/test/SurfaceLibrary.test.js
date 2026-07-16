import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {
  PMREM_ENVIRONMENT_SIGMA,
  SURFACE_PALETTE,
  SURFACE_PROFILES,
  SurfaceLibrary,
  configureShadowForProfile,
  createNoiseDataTexture,
  createOrmDataTexture,
  createRendererPolicy,
} from '../src/world/SurfaceLibrary.js';
import { createMaterials } from '../src/world/materials.js';
import { SceneResourcePool } from '../src/world/SceneResourcePool.js';

test('surface profiles preserve one palette while reducing expensive resources', () => {
  assert.deepEqual(Object.keys(SURFACE_PROFILES), ['low', 'medium', 'high']);
  for (const [tier, profile] of Object.entries(SURFACE_PROFILES)) {
    for (const key of [
      'toneMapping',
      'exposure',
      'shadows',
      'shadowType',
      'ao',
      'bloom',
      'transmission',
      'maxAnalyticLights',
      'textureSize',
      'environmentIntensity',
    ]) {
      assert.equal(Object.hasOwn(profile, key), true, `${tier} is missing ${key}`);
    }
    assert.ok(profile.maxAnalyticLights <= 4, `${tier} exceeds the active light ceiling`);
    assert.equal(Object.isFrozen(profile), true);
  }

  assert.equal(SURFACE_PROFILES.low.transmission, false);
  assert.equal(SURFACE_PROFILES.low.ao, false);
  assert.equal(SURFACE_PROFILES.low.bloom, false);
  assert.equal(SURFACE_PROFILES.low.shadows, false);
  assert.equal(SURFACE_PROFILES.high.toneMapping, 'aces');
  assert.ok(SURFACE_PROFILES.low.textureSize < SURFACE_PROFILES.high.textureSize);
  assert.ok(SURFACE_PROFILES.low.environmentIntensity <= SURFACE_PROFILES.high.environmentIntensity);
  assert.equal(Object.isFrozen(SURFACE_PALETTE), true);
});

test('PMREM environment blur stays inside the runtime sample ceiling', () => {
  assert.ok(PMREM_ENVIRONMENT_SIGMA > 0);
  assert.ok(PMREM_ENVIRONMENT_SIGMA <= 0.04);
});

test('noise textures are deterministic authored color data without DOM dependencies', () => {
  const first = createNoiseDataTexture({ size: 8, seed: 0xd9a11 });
  const same = createNoiseDataTexture({ size: 8, seed: 0xd9a11 });
  const different = createNoiseDataTexture({ size: 8, seed: 0xd9a12 });

  assert.deepEqual(first.image.data, same.image.data);
  assert.notDeepEqual(first.image.data, different.image.data);
  assert.equal(first.image.width, 8);
  assert.equal(first.image.height, 8);
  assert.equal(first.image.data instanceof Uint8Array, true);
  assert.equal(first.wrapS, THREE.RepeatWrapping);
  assert.equal(first.wrapT, THREE.RepeatWrapping);
  assert.equal(first.colorSpace, THREE.SRGBColorSpace);
  assert.ok(first.version > 0, 'needsUpdate must upload the authored texture');

  first.dispose();
  same.dispose();
  different.dispose();
});

test('ORM textures are deterministic linear data maps with packed channels', () => {
  const first = createOrmDataTexture({ size: 8, seed: 0x0a011 });
  const same = createOrmDataTexture({ size: 8, seed: 0x0a011 });
  const different = createOrmDataTexture({ size: 8, seed: 0x0a012 });

  assert.deepEqual(first.image.data, same.image.data);
  assert.notDeepEqual(first.image.data, different.image.data);
  assert.equal(first.image.width, 8);
  assert.equal(first.image.height, 8);
  assert.equal(first.wrapS, THREE.RepeatWrapping);
  assert.equal(first.wrapT, THREE.RepeatWrapping);
  assert.equal(first.colorSpace, THREE.NoColorSpace);
  assert.ok(first.version > 0);
  for (let index = 3; index < first.image.data.length; index += 4) {
    assert.equal(first.image.data[index], 255, 'ORM alpha must remain opaque');
  }

  first.dispose();
  same.dispose();
  different.dispose();
});

test('one library decorates pooled structural materials but leaves UI and emissives clean', () => {
  const pool = new SceneResourcePool();
  const library = new SurfaceLibrary('high');
  const materials = createMaterials(pool, library);
  const sameMaterials = createMaterials(pool, library);

  for (const key of ['hull', 'hullDark', 'rib', 'rust', 'pipe', 'pipeCold', 'grate']) {
    assert.strictEqual(materials[key].map, library.grimeTexture, `${key} must share one grime texture`);
    assert.strictEqual(materials[key].roughnessMap, library.ormTexture, `${key} must share one ORM texture`);
    assert.strictEqual(materials[key].metalnessMap, library.ormTexture, `${key} must share one ORM texture`);
    assert.strictEqual(sameMaterials[key], materials[key], `${key} must retain its pooled identity`);
    assert.equal(materials[key].envMapIntensity, library.profile.environmentIntensity);
  }
  for (const key of ['auditPaper', 'terminal', 'fracture', 'blueArc']) {
    assert.equal(materials[key].map, null, `${key} must not receive hull grime`);
    assert.equal(materials[key].roughnessMap ?? null, null, `${key} must not receive packed hull data`);
  }
  assert.equal(materials.hull.color.getHex(), SURFACE_PALETTE.exteriorHull);
  assert.equal(materials.terminal.emissive.getHex(), SURFACE_PALETTE.terminalInstitutional);
  assert.equal(materials.blueArc.color.getHex(), SURFACE_PALETTE.fractureCore);
  assert.equal(materials.glass.envMapIntensity, library.profile.environmentIntensity);

  pool.dispose();
  library.dispose();
});

test('low-tier library replaces transmission while retaining semantic glass color', () => {
  const pool = new SceneResourcePool();
  const library = new SurfaceLibrary('low');
  const materials = createMaterials(pool, library);

  assert.equal(materials.glass.isMeshPhysicalMaterial, undefined);
  assert.equal(materials.glass.transmission, undefined);
  assert.equal(materials.glass.color.getHex(), SURFACE_PALETTE.marketGlass);

  pool.dispose();
  library.dispose();
});

test('library owns data and PMREM resources exactly once and disposes idempotently', () => {
  const library = new SurfaceLibrary('medium');
  const disposeCounts = new Map();
  for (const texture of [library.grimeTexture, library.ormTexture]) {
    const dispose = texture.dispose.bind(texture);
    disposeCounts.set(texture, 0);
    texture.dispose = () => {
      disposeCounts.set(texture, disposeCounts.get(texture) + 1);
      dispose();
    };
  }
  const environmentTarget = {
    texture: new THREE.Texture(),
    disposeCalls: 0,
    dispose() { this.disposeCalls += 1; },
  };

  assert.strictEqual(library.ownEnvironmentTarget(environmentTarget), environmentTarget.texture);
  assert.strictEqual(library.ownEnvironmentTarget(environmentTarget), environmentTarget.texture);
  library.dispose();
  library.dispose();

  disposeCounts.forEach((count) => assert.equal(count, 1));
  assert.equal(environmentTarget.disposeCalls, 1);
  assert.equal(library.environment, null);
  assert.equal(library.createEnvironment(null), null, 'headless use must have an explicit no-op path');
});

test('renderer policy is a pure profile translation and shadow bounds stay constrained', () => {
  const high = createRendererPolicy(SURFACE_PROFILES.high);
  const low = createRendererPolicy(SURFACE_PROFILES.low);

  assert.deepEqual(high, {
    outputColorSpace: THREE.SRGBColorSpace,
    toneMapping: THREE.ACESFilmicToneMapping,
    toneMappingExposure: SURFACE_PROFILES.high.exposure,
    shadowMapType: THREE.PCFSoftShadowMap,
  });
  assert.equal(low.outputColorSpace, THREE.SRGBColorSpace);
  assert.equal(low.toneMapping, THREE.ACESFilmicToneMapping);
  assert.equal(low.shadowMapType, THREE.PCFSoftShadowMap);
  assert.notStrictEqual(high, createRendererPolicy(SURFACE_PROFILES.high));

  const highLight = new THREE.SpotLight();
  configureShadowForProfile(highLight, SURFACE_PROFILES.high, {
    mapSize: 2048,
    near: 0.4,
    far: 48,
  });
  assert.equal(highLight.castShadow, true);
  assert.equal(highLight.shadow.mapSize.width, 1024);
  assert.equal(highLight.shadow.mapSize.height, 1024);
  assert.equal(highLight.shadow.camera.near, 0.4);
  assert.equal(highLight.shadow.camera.far, 48);

  const lowLight = new THREE.SpotLight();
  configureShadowForProfile(lowLight, SURFACE_PROFILES.low);
  assert.equal(lowLight.castShadow, false);
});
