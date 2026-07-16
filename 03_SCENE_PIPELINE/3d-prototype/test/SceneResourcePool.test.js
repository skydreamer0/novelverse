import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { SceneResourcePool, createInstancedMesh } from '../src/world/SceneResourcePool.js';
import { addGratedFloor, addHullRibs, createMaterials } from '../src/world/materials.js';
import { MothershipWorld } from '../src/world/MothershipWorld.js';

test('SceneResourcePool reuses named resources and disposes shared ownership once', () => {
  const pool = new SceneResourcePool();
  const shared = new THREE.BoxGeometry(1, 1, 1);
  let geometryFactories = 0;
  let materialFactories = 0;
  let disposeCalls = 0;
  shared.dispose = () => { disposeCalls += 1; };

  const geometry = pool.geometry('unit-box', () => {
    geometryFactories += 1;
    return shared;
  });
  const sameGeometry = pool.geometry('unit-box', () => {
    geometryFactories += 1;
    return new THREE.BoxGeometry(2, 2, 2);
  });
  const material = pool.material('shared-accidentally', () => {
    materialFactories += 1;
    return shared;
  });
  const sameMaterial = pool.material('shared-accidentally', () => {
    materialFactories += 1;
    return new THREE.MeshBasicMaterial();
  });

  assert.strictEqual(geometry, shared);
  assert.strictEqual(sameGeometry, shared);
  assert.strictEqual(material, shared);
  assert.strictEqual(sameMaterial, shared);
  assert.equal(geometryFactories, 1);
  assert.equal(materialFactories, 1);

  pool.geometry('unit-box-alias', () => shared);
  pool.material('shared-alias', () => shared);

  pool.dispose();
  pool.dispose();

  assert.equal(disposeCalls, 1);
  assert.equal(pool.geometries.size, 0);
  assert.equal(pool.materials.size, 0);
});

test('MothershipWorld batches static repetition while mutable scene targets stay independent', () => {
  const scene = new THREE.Scene();
  scene.fog = new THREE.FogExp2(0x10151a, 0.018);
  const world = new MothershipWorld(scene, { qualityTier: 'high', reducedMotion: true });
  const expectedBatches = new Map([
    ['airlock-frame-columns', 2],
    ['airlock-frame-braces', 10],
    ['airlock-door-ribs', 10],
    ['exterior-static-rails', 2],
    ['exterior-static-rail-posts', 18],
    ['far-hull-shadow-cards', 3],
    ['far-hull-armor-strips', 11],
    ['far-hull-seams', 11],
    ['far-hull-cross-ribs', 6],
    ['black-market-jars', 7],
  ]);

  for (const [name, count] of expectedBatches) {
    const batch = scene.getObjectByName(name);
    assert.equal(batch?.isInstancedMesh, true, `${name} must be one instance batch`);
    assert.equal(batch.count, count, `${name} must preserve every repeated object`);
  }

  const interactionIds = world.getInteractables().map(({ id }) => id);
  assert.deepEqual(interactionIds, [
    'cable-a',
    'cable-b',
    'cable-c',
    'joint',
    'valve',
    'terminal',
    'sulan',
    'airlock',
    'fracture',
  ]);
  world.getInteractables().forEach(({ id, object }) => {
    assert.notEqual(object.isInstancedMesh, true, `${id} must remain an independent raycast target`);
  });

  const mutableHandles = [
    world.deployment.handles.door,
    world.deployment.handles.fracture,
    world.deployment.handles.serviceTrain,
    ...world.deployment.handles.maintenancePods,
    ...world.deployment.handles.warningLights,
    ...world.deployment.handles.navigationLights,
    ...world.deployment.handles.d9PowerBand,
    world.maintenance.handles.weldSeam,
    ...world.maintenance.handles.lights,
    ...world.maintenance.handles.powerChain,
    ...world.maintenance.handles.sparkAnchors,
  ];
  mutableHandles.forEach((object) => assert.notEqual(object.isInstancedMesh, true));
  assert.equal(
    new Set(world.deployment.handles.warningLights.map(({ material }) => material)).size,
    world.deployment.handles.warningLights.length,
    'animated warning lights need independent materials',
  );
  assert.equal(
    new Set(world.deployment.handles.navigationLights.map(({ material }) => material)).size,
    world.deployment.handles.navigationLights.length,
    'animated navigation lights need independent materials',
  );
  assert.equal(
    new Set(world.deployment.handles.d9PowerBand.map(({ material }) => material)).size,
    world.deployment.handles.d9PowerBand.length,
    'D9 route state needs independent materials',
  );
  const maintenanceLights = [
    world.maintenance.handles.weldSeam,
    ...world.maintenance.handles.lights,
    ...world.maintenance.handles.powerChain,
    ...world.maintenance.handles.sparkAnchors,
  ];
  assert.equal(
    new Set(maintenanceLights.map(({ material }) => material)).size,
    maintenanceLights.length,
    'maintenance feedback lights need independent materials',
  );

  const floorBatches = [];
  scene.traverse((object) => {
    if (object.name === 'grated-floor-cross-bars') floorBatches.push(object);
  });
  assert.equal(floorBatches.length, 5);
  floorBatches.forEach(({ geometry }) => {
    assert.strictEqual(geometry, world.resourcePool.geometries.get('unit-box'));
  });

  world.dispose();
});

test('low-tier black-market jars avoid transmission without changing the batch contract', () => {
  const scene = new THREE.Scene();
  scene.fog = new THREE.FogExp2(0x10151a, 0.018);
  const world = new MothershipWorld(scene, { qualityTier: 'low', reducedMotion: true });
  const jars = scene.getObjectByName('black-market-jars');

  assert.equal(jars.isInstancedMesh, true);
  assert.equal(jars.count, 7);
  assert.equal(jars.material.isMeshPhysicalMaterial, undefined);
  assert.equal(jars.material.transmission, undefined);

  world.dispose();
});

test('createInstancedMesh applies complete transforms and computes culling bounds', () => {
  const transforms = [
    new THREE.Matrix4().makeTranslation(-3, 1, 2),
    new THREE.Matrix4().compose(
      new THREE.Vector3(5, 2, -4),
      new THREE.Quaternion().setFromEuler(new THREE.Euler(0.2, 0.4, 0.1)),
      new THREE.Vector3(2, 0.5, 1.5),
    ),
  ];
  const mesh = createInstancedMesh({
    geometry: new THREE.BoxGeometry(1, 1, 1),
    material: new THREE.MeshBasicMaterial(),
    transforms,
  });

  assert.equal(mesh.isInstancedMesh, true);
  assert.equal(mesh.count, transforms.length);
  const actual = new THREE.Matrix4();
  transforms.forEach((expected, index) => {
    mesh.getMatrixAt(index, actual);
    actual.toArray().forEach((value, component) => {
      assert.ok(Math.abs(value - expected.elements[component]) < 1e-6);
    });
  });
  assert.ok(mesh.instanceMatrix.version > 0);
  assert.ok(mesh.boundingBox instanceof THREE.Box3);
  assert.ok(mesh.boundingSphere instanceof THREE.Sphere);
  assert.ok(mesh.boundingSphere.radius > 0);
});

test('createInstancedMesh accepts an empty transform list', () => {
  const mesh = createInstancedMesh({
    geometry: new THREE.BoxGeometry(1, 1, 1),
    material: new THREE.MeshBasicMaterial(),
    transforms: [],
  });

  assert.equal(mesh.isInstancedMesh, true);
  assert.equal(mesh.count, 0);
  assert.ok(mesh.boundingBox instanceof THREE.Box3);
  assert.equal(mesh.boundingBox.isEmpty(), true);
  assert.ok(mesh.boundingSphere instanceof THREE.Sphere);
  assert.equal(mesh.boundingSphere.radius, 0);
});

test('materials and primitive repetition share resources through one pool', () => {
  const pool = new SceneResourcePool();
  const materials = createMaterials(pool);
  const sameMaterials = createMaterials(pool);
  const root = new THREE.Group();

  for (const key of Object.keys(materials)) {
    assert.strictEqual(sameMaterials[key], materials[key], `material ${key} was not pooled`);
  }

  const floor = addGratedFloor(root, 0, 12, materials.grate, pool);
  const ribs = addHullRibs(root, 5, -5, materials.rib, 5, pool);

  assert.equal(floor.crossBars.isInstancedMesh, true);
  assert.equal(floor.longitudinalRails.isInstancedMesh, true);
  assert.equal(floor.longitudinalRails.count, 5);
  assert.equal(ribs.isInstancedMesh, true);
  assert.equal(root.children.length, 3);
});

test('MothershipWorld idempotently disposes pooled and explicitly owned resources', () => {
  const scene = new THREE.Scene();
  scene.fog = new THREE.FogExp2(0x10151a, 0.018);
  const world = new MothershipWorld(scene, { qualityTier: 'low', reducedMotion: true });
  const environmentTarget = {
    texture: new THREE.Texture(),
    dispose() {},
  };
  scene.environment = world.surfaceLibrary.ownEnvironmentTarget(environmentTarget);
  const resources = new Set([
    ...world.resourcePool.geometries.values(),
    ...world.resourcePool.materials.values(),
    ...world.surfaceLibrary.ownedResources,
  ]);
  world.sceneObjects.forEach((root) => {
    root.traverse?.((object) => {
      if (object.geometry) resources.add(object.geometry);
      const materials = Array.isArray(object.material) ? object.material : [object.material];
      materials.filter(Boolean).forEach((material) => resources.add(material));
    });
  });
  const disposalCounts = new Map();
  resources.forEach((resource) => {
    const dispose = resource.dispose.bind(resource);
    disposalCounts.set(resource, 0);
    resource.dispose = () => {
      disposalCounts.set(resource, disposalCounts.get(resource) + 1);
      dispose();
    };
  });

  world.dispose();
  world.dispose();

  disposalCounts.forEach((count, resource) => {
    assert.equal(count, 1, `${resource.type ?? 'environment target'} must be disposed exactly once`);
  });
  assert.equal(scene.environment, null);
  assert.equal(Object.hasOwn(scene, 'environmentIntensity'), false);
  assert.equal(world.surfaceLibrary.disposed, true);
  assert.equal(world.sceneObjects.every(({ parent }) => parent === null), true);
  assert.equal(world.interactables.length, 0);
  assert.equal(world.resourcePool.geometries.size, 0);
  assert.equal(world.resourcePool.materials.size, 0);
});

test('world uses supported material environment intensity without decorating excluded beacons', () => {
  const scene = new THREE.Scene();
  scene.fog = new THREE.FogExp2(0x10151a, 0.018);
  const world = new MothershipWorld(scene, { qualityTier: 'high', reducedMotion: true });
  const cable = world.deployment.handles.umbilicals.children[0];
  const beacon = world.deployment.handles.navigationLights[0];

  assert.equal(cable.material.envMapIntensity, world.surfaceProfile.environmentIntensity);
  assert.strictEqual(cable.material.map, world.surfaceLibrary.grimeTexture);
  assert.equal(beacon.material.envMapIntensity, world.surfaceProfile.environmentIntensity);
  assert.equal(beacon.material.map, null, 'status beacons must not receive structural grime');
  assert.equal(world.materials.auditPaper.map, null);
  assert.equal(world.materials.blueArc.map, null);

  const environmentTarget = { texture: new THREE.Texture(), dispose() {} };
  scene.environment = world.surfaceLibrary.ownEnvironmentTarget(environmentTarget);
  world.dispose();

  assert.equal(scene.environment, null);
  assert.equal(Object.hasOwn(scene, 'environmentIntensity'), false);
});
